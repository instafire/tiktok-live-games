/* Block Jury — the chat is the jury. Viewers rate contestants 1-10, the top 4
   advance to 1-vs-1 duels, and one champion takes the crown. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '035-block-jury',
    lobbyMs: 8000,          // lobby length. TEST-FRIENDLY default; real stream: 60000.
    ratingMsPerContestant: 8000, // time each contestant spends on the stand.
                            // TEST-FRIENDLY default; real stream: 20000.
    duelMs: 15000,          // quarter-final duel length. TEST-FRIENDLY; real: 60000.
    finalMs: 20000,         // final duel length. TEST-FRIENDLY; real: 90000.
    overtimeMs: 5000,       // sudden-death overtime on a tied duel. TEST-FRIENDLY; real: 15000.
    crowningMs: 10000,      // crowning ceremony length
    intermissionMs: 8000,   // pause between games. Real stream: 15000.
    contestantCap: 8,       // max contestants per game
    advanceCount: 4,        // top N by average advance to the bracket
    likesPerComebackVote: 20, // every N likes = +1 vote to the duelist with fewer votes
    giftVotes: { small: 3, medium: 10, large: 25 }, // gift tier -> duel votes
    shareVotes: 1,          // share: +1 vote to the sharer's highest-rated contestant
    followVotes: 2,         // follow: +2 votes to the current underdog
    allowSelfRating: false, // contestants may not rate themselves
    championDefends: true,  // the reigning champion auto-enters the next game
    commentCooldownMs: 2000 // per-viewer cooldown on rating/vote comments
  };

  // ------------------------------------------------------------ state
  function freshState() {
    return {
      phase: 'lobby',           // lobby | rating | qf1 | qf2 | final | overtime | crowning | intermission
      phaseEndsAt: Date.now() + SETTINGS.lobbyMs,
      contestants: [],          // {name, photoUrl, ratings:{viewer:score}, cheer, joinedAt}
      ratingIdx: 0,
      seeds: [],                // contestant names, best first
      bracket: { qf1: null, qf2: null, final: null, bye: null },
      duel: null,               // {kind, a, b, votesA, votesB, voters:{name:'A'|'B'}, overtimeFor}
      pendingDuel: null,        // duel awaiting overtime resolution
      champion: null,           // this game's champion (once crowned)
      reigningChampion: null,   // champion carried into the next game
      gamesCompleted: 0,
      totalComments: 0, totalLikes: 0, totalGifts: 0
    };
  }
  var state = freshState();
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var topBoard = TikLive.leaderboard(5);
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    // Every N likes = +1 comeback vote to the duelist with fewer votes.
    if (!state.duel || (state.phase !== 'qf1' && state.phase !== 'qf2' && state.phase !== 'final' && state.phase !== 'overtime')) return;
    var d = state.duel;
    d.likeBank = (d.likeBank || 0) + batch;
    while (d.likeBank >= SETTINGS.likesPerComebackVote) {
      d.likeBank -= SETTINGS.likesPerComebackVote;
      var under = underdog();
      if (!under) break;
      if (under === 'A') d.votesA++; else d.votesB++;
      feed.push({ viewer: null, text: '❤️ ' + SETTINGS.likesPerComebackVote + ' likes — comeback vote for ' + (under === 'A' ? d.a : d.b) + '!' });
    }
    renderHud();
  });

  var phaseNameEl = document.getElementById('bj-phase-name');
  var countdownEl = document.getElementById('bj-countdown');
  var champNameEl = document.getElementById('bj-champ-name');
  var standEl = document.getElementById('bj-stand');
  var duelEl = document.getElementById('bj-duel');
  var gavelEl = document.getElementById('bj-gavel');
  var crownOverlayEl = document.getElementById('bj-crown-overlay');
  document.getElementById('bj-top').appendChild(topBoard.root);
  document.getElementById('bj-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function contestant(name) {
    for (var i = 0; i < state.contestants.length; i++) if (state.contestants[i].name === name) return state.contestants[i];
    return null;
  }
  function avgOf(c) {
    var vals = Object.keys(c.ratings).map(function (k) { return c.ratings[k]; });
    if (!vals.length) return 0;
    return vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
  }
  function ratingCount(c) { return Object.keys(c.ratings).length; }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function setPhase(phase, ms) {
    state.phase = phase;
    state.phaseEndsAt = now() + ms;
    renderHud();
  }
  function underdog() {
    if (!state.duel) return null;
    var d = state.duel;
    if (d.votesA < d.votesB) return 'A';
    if (d.votesB < d.votesA) return 'B';
    // Tied: the underdog is the one with the lower rating average.
    var ca = contestant(d.a), cb = contestant(d.b);
    var aa = ca ? avgOf(ca) : 0, ab = cb ? avgOf(cb) : 0;
    if (aa < ab) return 'A';
    if (ab < aa) return 'B';
    return 'B';
  }
  function highestRatedBy(viewerName) {
    var best = null, bestScore = -1;
    state.contestants.forEach(function (c) {
      var s = c.ratings[viewerName];
      if (s != null && s > bestScore) { bestScore = s; best = c.name; }
    });
    return best;
  }
  function save() {
    store.save({
      phase: state.phase,
      contestants: state.contestants.map(function (c) { return { name: c.name, avg: Math.round(avgOf(c) * 10) / 10, count: ratingCount(c) }; }),
      champion: state.champion, reigningChampion: state.reigningChampion,
      gamesCompleted: state.gamesCompleted,
      totalComments: state.totalComments, totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var labels = {
      lobby: 'LOBBY', rating: 'RATING', qf1: 'QUARTER-FINAL 1', qf2: 'QUARTER-FINAL 2',
      final: 'FINAL', overtime: 'SUDDEN DEATH', crowning: 'CROWNING', intermission: 'INTERMISSION'
    };
    phaseNameEl.textContent = labels[state.phase] || state.phase.toUpperCase();
    countdownEl.textContent = fmtTime(state.phaseEndsAt - now());
    champNameEl.textContent = state.reigningChampion ? '👑 ' + state.reigningChampion : '— none yet —';
    // Stand panel.
    var onStand = state.phase === 'rating' ? state.contestants[state.ratingIdx] : null;
    document.getElementById('bj-stand-name').textContent = onStand ? onStand.name : (state.phase === 'lobby' ? 'Waiting for contestants…' : '—');
    document.getElementById('bj-stand-avatar').innerHTML = onStand
      ? TikLive.avatarHTML({ name: onStand.name, photoUrl: onStand.photoUrl, color: TikLive.colorFor(onStand.name) }, 120)
      : '<span style="font-size:100px">🎤</span>';
    if (onStand) {
      var avg = avgOf(onStand), cnt = ratingCount(onStand);
      document.getElementById('bj-stand-avg').textContent = cnt ? '⭐ ' + avg.toFixed(1) + ' / 10' : '⭐ no ratings yet';
      document.getElementById('bj-stand-count').textContent = cnt + ' rating' + (cnt === 1 ? '' : 's');
      var dist = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      Object.keys(onStand.ratings).forEach(function (k) { dist[onStand.ratings[k] - 1]++; });
      var maxD = Math.max.apply(null, dist.concat([1]));
      var barsHtml = '';
      for (var i = 0; i < 10; i++) {
        barsHtml += '<div class="bj-bar-row"><span>' + (i + 1) + '</span><span class="bj-bar-track"><span class="bj-bar-fill" style="width:' + Math.round(dist[i] / maxD * 100) + '%"></span></span><span>' + dist[i] + '</span></div>';
      }
      document.getElementById('bj-stand-bars').innerHTML = barsHtml;
      document.getElementById('bj-stand-cheer').textContent = '👏 Cheers: ' + onStand.cheer;
    } else {
      document.getElementById('bj-stand-avg').textContent = '—';
      document.getElementById('bj-stand-count').textContent = '';
      document.getElementById('bj-stand-bars').innerHTML = '';
      document.getElementById('bj-stand-cheer').textContent = '';
    }
    // Duel panel.
    var inDuel = state.duel && (state.phase === 'qf1' || state.phase === 'qf2' || state.phase === 'final' || state.phase === 'overtime');
    duelEl.classList.toggle('hidden', !inDuel);
    standEl.classList.toggle('bj-dim', !!inDuel);
    if (inDuel) {
      var d = state.duel;
      [['a', d.a, d.votesA], ['b', d.b, d.votesB]].forEach(function (side) {
        var letter = side[0], name = side[1], votes = side[2];
        var card = document.getElementById('bj-duelist-' + letter);
        var c = contestant(name);
        card.querySelector('.bj-duel-avatar').innerHTML = TikLive.avatarHTML({ name: name, photoUrl: c ? c.photoUrl : '', color: TikLive.colorFor(name) }, 96);
        card.querySelector('.bj-duel-name').textContent = name;
        card.querySelector('.bj-duel-avg').textContent = 'rating avg ' + (c ? avgOf(c).toFixed(1) : '—');
        card.querySelector('.bj-duel-votes').textContent = votes + ' votes';
      });
      var total = d.votesA + d.votesB;
      var pctA = total ? Math.round(d.votesA / total * 100) : 50;
      document.getElementById('bj-vote-a').style.width = pctA + '%';
      document.getElementById('bj-vote-b').style.width = (100 - pctA) + '%';
      document.getElementById('bj-pct-a').textContent = 'A ' + pctA + '% (' + d.votesA + ')';
      document.getElementById('bj-pct-b').textContent = 'B ' + (100 - pctA) + '% (' + d.votesB + ')';
      document.getElementById('bj-duel-note').textContent = state.phase === 'overtime'
        ? '⏱ SUDDEN DEATH — likes only! Every 20 likes = +1 vote to the trailer.'
        : '💬 Comment A or B (or their name) to vote — switching allowed!';
    }
    // Bracket tree.
    var b = state.bracket;
    function line(label, match) {
      if (!match) return '<div class="bj-bracket-row"><span class="bj-bracket-label">' + label + '</span><span>—</span></div>';
      var w = match.winner ? ' 🏆 ' + match.winner : '';
      return '<div class="bj-bracket-row"><span class="bj-bracket-label">' + label + '</span><span>' + match.a + ' vs ' + match.b + w + '</span></div>';
    }
    var tree = '';
    if (b.bye) tree += '<div class="bj-bracket-row"><span class="bj-bracket-label">BYE → FINAL</span><span>' + b.bye + '</span></div>';
    tree += line('QF 1', b.qf1) + line('QF 2', b.qf2) + line('FINAL', b.final);
    if (state.champion) tree += '<div class="bj-bracket-row bj-champ-row"><span class="bj-bracket-label">👑 CHAMPION</span><span>' + state.champion + '</span></div>';
    document.getElementById('bj-bracket-tree').innerHTML = tree;
    // Status line.
    var status = document.getElementById('bj-status');
    if (state.phase === 'lobby') status.textContent = '💬 Type ME or JOIN to enter — ' + state.contestants.length + '/' + SETTINGS.contestantCap + ' contestants in!';
    else if (state.phase === 'rating' && onStand) status.textContent = '💬 Rate ' + onStand.name + ' 1–10 in the comments — one rating each, a new number replaces your old one!';
    else if (inDuel) status.textContent = '⚔️ ' + d.a + ' vs ' + d.b + ' — comment A or B to vote!';
    else if (state.phase === 'crowning') status.textContent = '👑 ' + (state.champion || '') + ' takes the crown!';
    else if (state.phase === 'intermission') status.textContent = '🎉 Next game starting soon — type ME to enter!';
    // Top rated board.
    var rows = state.contestants.slice().sort(function (x, y) { return avgOf(y) - avgOf(x) || ratingCount(y) - ratingCount(x); })
      .slice(0, 5).map(function (c) {
        return { name: c.name, photoUrl: c.photoUrl, value: Math.round(avgOf(c) * 10) / 10, color: TikLive.colorFor(c.name) };
      });
    topBoard.render(rows);
  }

  // ------------------------------------------------------------ phase flow
  function startRating() {
    state.ratingIdx = 0;
    setPhase('rating', SETTINGS.ratingMsPerContestant);
    var c = state.contestants[0];
    feed.push({ viewer: null, text: '🎤 Rating phase! First on the stand: ' + c.name + ' — chat, rate 1–10!' });
    TikLive.audio.beep(660, 150);
    save();
  }
  function buildBracket() {
    var ranked = state.contestants.slice().sort(function (a, b) {
      return avgOf(b) - avgOf(a) || ratingCount(b) - ratingCount(a);
    });
    var adv = ranked.slice(0, Math.min(SETTINGS.advanceCount, ranked.length));
    state.seeds = adv.map(function (c) { return c.name; });
    feed.push({ viewer: null, text: '⭐ Top ' + adv.length + ' advance: ' + state.seeds.join(', ') + '!' });
    if (adv.length < 2) {
      feed.push({ viewer: null, text: 'Not enough rated contestants — back to the lobby!' });
      newGame(false);
      return;
    }
    if (adv.length === 2) {
      state.bracket = { qf1: null, qf2: null, final: { a: adv[0].name, b: adv[1].name, winner: null }, bye: null };
      startDuel('final', adv[0].name, adv[1].name);
    } else if (adv.length === 3) {
      state.bracket = { qf1: null, qf2: { a: adv[1].name, b: adv[2].name, winner: null }, final: null, bye: adv[0].name };
      startDuel('qf2', adv[1].name, adv[2].name);
    } else {
      state.bracket = {
        qf1: { a: adv[0].name, b: adv[3].name, winner: null },
        qf2: { a: adv[1].name, b: adv[2].name, winner: null },
        final: null, bye: null
      };
      startDuel('qf1', adv[0].name, adv[3].name);
    }
    save();
  }
  function startDuel(kind, a, b) {
    state.duel = { kind: kind, a: a, b: b, votesA: 0, votesB: 0, voters: {}, likeBank: 0, overtimeFor: null };
    var ms = kind === 'final' ? SETTINGS.finalMs : SETTINGS.duelMs;
    setPhase(kind, ms);
    feed.push({ viewer: null, text: '⚔️ ' + (kind === 'final' ? 'FINAL' : kind.toUpperCase()) + ': A = ' + a + ' vs B = ' + b + ' — vote A or B!' });
    TikLive.audio.beep(440, 150);
    renderHud();
  }
  function duelWinner(d) {
    if (d.votesA > d.votesB) return d.a;
    if (d.votesB > d.votesA) return d.b;
    return null; // tie
  }
  function resolveDuel(d) {
    var winner = duelWinner(d);
    if (!winner) {
      // Tie -> sudden-death overtime, likes only.
      state.pendingDuel = d;
      setPhase('overtime', SETTINGS.overtimeMs);
      feed.push({ viewer: null, text: '⏱ TIE! ' + d.votesA + '–' + d.votesB + ' — sudden-death overtime, likes only!' });
      TikLive.audio.beep(330, 200);
      return;
    }
    finishDuel(d, winner);
  }
  function finishDuel(d, winner) {
    var loser = winner === d.a ? d.b : d.a;
    if (d.kind === 'qf1') {
      state.bracket.qf1.winner = winner;
      feed.push({ viewer: null, text: '⚔️ ' + winner + ' wins QF 1 over ' + loser + '!' });
      startDuel('qf2', state.bracket.qf2.a, state.bracket.qf2.b);
    } else if (d.kind === 'qf2') {
      state.bracket.qf2.winner = winner;
      feed.push({ viewer: null, text: '⚔️ ' + winner + ' wins QF 2 over ' + loser + '!' });
      var other = state.bracket.bye || state.bracket.qf1.winner;
      state.bracket.final = { a: other, b: winner, winner: null };
      startDuel('final', other, winner);
    } else {
      state.bracket.final.winner = winner;
      crown(winner);
    }
    renderHud(); save();
  }
  function crown(winner) {
    state.champion = winner;
    state.reigningChampion = winner;
    state.gamesCompleted++;
    document.getElementById('bj-crown-sub').textContent =
      winner + ' survived the jury and the bracket — the crown is theirs! Next game they defend it.';
    crownOverlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    setPhase('crowning', SETTINGS.crowningMs);
    feed.push({ viewer: null, text: '👑 ' + winner + ' is the BLOCK JURY CHAMPION!' });
    save();
  }
  function newGame(keepChampion) {
    var champ = keepChampion ? state.reigningChampion : null;
    var games = state.gamesCompleted;
    state = freshState();
    state.gamesCompleted = games;
    state.reigningChampion = champ;
    if (SETTINGS.championDefends && champ) {
      state.contestants.push({ name: champ, photoUrl: '', ratings: {}, cheer: 0, joinedAt: Date.now() });
      feed.push({ viewer: null, text: '👑 Defending champion ' + champ + ' auto-enters the next game!' });
    }
    crownOverlayEl.classList.add('hidden');
    setPhase('lobby', SETTINGS.lobbyMs);
    feed.push({ viewer: null, text: '🎤 New game! Type ME or JOIN to enter the contestant pool (max ' + SETTINGS.contestantCap + ')!' });
    save();
  }
  function advancePhase() {
    if (state.phase === 'lobby') {
      if (state.contestants.length < 2) {
        setPhase('lobby', SETTINGS.lobbyMs);
        feed.push({ viewer: null, text: '⏳ Still waiting for contestants — need at least 2 to start! Type ME!' });
      } else {
        startRating();
      }
    } else if (state.phase === 'rating') {
      if (state.ratingIdx < state.contestants.length - 1) {
        state.ratingIdx++;
        setPhase('rating', SETTINGS.ratingMsPerContestant);
        feed.push({ viewer: null, text: '🎤 Next on the stand: ' + state.contestants[state.ratingIdx].name + ' — rate 1–10!' });
        TikLive.audio.beep(660, 150);
      } else {
        buildBracket();
      }
    } else if (state.phase === 'qf1' || state.phase === 'qf2' || state.phase === 'final') {
      if (state.duel) resolveDuel(state.duel);
    } else if (state.phase === 'overtime') {
      var d = state.pendingDuel;
      state.pendingDuel = null;
      var winner = duelWinner(d);
      if (!winner) {
        // Still tied: higher rating-phase average wins.
        var ca = contestant(d.a), cb = contestant(d.b);
        winner = avgOf(ca) >= avgOf(cb) ? d.a : d.b;
        feed.push({ viewer: null, text: '⏱ Still tied after overtime — higher rating average wins: ' + winner + '!' });
      }
      state.duel = d;
      finishDuel(d, winner);
    } else if (state.phase === 'crowning') {
      setPhase('intermission', SETTINGS.intermissionMs);
      crownOverlayEl.classList.add('hidden');
    } else if (state.phase === 'intermission') {
      newGame(true);
    }
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = (ev.text || '').trim();
    var upper = text.toUpperCase();
    if (upper === 'ME' || upper === 'JOIN') {
      if (state.phase !== 'lobby') {
        feed.push({ viewer: ev.viewer, text: 'entries are closed — the ' + state.phase + ' is running!' });
        return;
      }
      if (contestant(ev.viewer.name)) {
        // Typing ME again withdraws before the bracket starts.
        state.contestants = state.contestants.filter(function (c) { return c.name !== ev.viewer.name; });
        feed.push({ viewer: ev.viewer, text: 'withdrew from the contestant pool.' });
        renderHud(); save();
        return;
      }
      if (state.contestants.length >= SETTINGS.contestantCap) {
        feed.push({ viewer: ev.viewer, text: 'the contestant pool is full (' + SETTINGS.contestantCap + ')!' });
        return;
      }
      queueFx.push({
        run: function () {
          state.contestants.push({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', ratings: {}, cheer: 0, joinedAt: Date.now() });
          feed.push({ viewer: ev.viewer, text: 'entered the contestant pool! (' + state.contestants.length + '/' + SETTINGS.contestantCap + ')' });
          TikLive.audio.pop();
          renderHud(); save();
        }
      });
      return;
    }
    var rating = /^\s*(10|[1-9])\s*$/.exec(text);
    if (rating && state.phase === 'rating') {
      if (!cooldowns.check('rate:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
      var onStand = state.contestants[state.ratingIdx];
      if (!onStand) return;
      if (!SETTINGS.allowSelfRating && ev.viewer.name === onStand.name) {
        feed.push({ viewer: ev.viewer, text: 'self-rating is off — you cannot rate yourself!' });
        return;
      }
      var score = Number(rating[1]);
      var replaced = onStand.ratings[ev.viewer.name] != null;
      onStand.ratings[ev.viewer.name] = score;
      feed.push({ viewer: ev.viewer, text: 'rated ' + onStand.name + ' ' + score + '/10' + (replaced ? ' (replaces their old rating)' : '') + ' — avg now ' + avgOf(onStand).toFixed(1) });
      renderHud(); save();
      return;
    }
    if ((state.phase === 'qf1' || state.phase === 'qf2' || state.phase === 'final') && state.duel) {
      if (!cooldowns.check('vote:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
      var d = state.duel;
      var choice = null;
      if (upper === 'A') choice = 'A';
      else if (upper === 'B') choice = 'B';
      else {
        var norm = text.toLowerCase();
        if (norm === d.a.toLowerCase() || norm.indexOf(d.a.toLowerCase()) === 0) choice = 'A';
        else if (norm === d.b.toLowerCase() || norm.indexOf(d.b.toLowerCase()) === 0) choice = 'B';
      }
      if (choice) {
        var prev = d.voters[ev.viewer.name];
        if (prev === choice) return;
        if (prev === 'A') d.votesA--;
        if (prev === 'B') d.votesB--;
        d.voters[ev.viewer.name] = choice;
        if (choice === 'A') d.votesA++; else d.votesB++;
        feed.push({ viewer: ev.viewer, text: 'voted ' + choice + ' (' + (choice === 'A' ? d.a : d.b) + ')' + (prev ? ' — switched from ' + prev : '') + '! ' + d.votesA + '–' + d.votesB });
        renderHud(); save();
      }
      return;
    }
    if (state.phase === 'overtime') {
      feed.push({ viewer: ev.viewer, text: 'sudden death — comments do not count, likes only!' });
    }
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var votes = SETTINGS.giftVotes[ev.tier] || 0;
    queueFx.push({
      run: function () {
        if ((state.phase === 'qf1' || state.phase === 'qf2' || state.phase === 'final') && state.duel) {
          var d = state.duel;
          var side = d.voters[ev.viewer.name] || underdog();
          if (side === 'A') d.votesA += votes; else d.votesB += votes;
          if (ev.tier === 'large') {
            gavelEl.classList.remove('hidden');
            document.getElementById('bj-gavel-text').textContent =
              '🔨 JURY BRIBE! ' + ev.viewer.name + ' slams the golden gavel — +' + votes + ' votes for ' + (side === 'A' ? d.a : d.b) + '!';
            TikLive.audio.fanfare();
            setTimeout(function () { gavelEl.classList.add('hidden'); }, 3000);
          } else {
            feed.push({ viewer: ev.viewer, text: '🎁 gift — +' + votes + ' votes for ' + (side === 'A' ? d.a : d.b) + '!' });
            TikLive.audio.chaChing();
          }
          renderHud(); save();
        } else if (state.phase === 'rating') {
          var onStand = state.contestants[state.ratingIdx];
          if (onStand) {
            var cheer = ev.tier === 'large' ? 5 : ev.tier === 'medium' ? 3 : 1;
            onStand.cheer += cheer;
            feed.push({ viewer: ev.viewer, text: '🎁 gift — +' + cheer + ' cheers for ' + onStand.name + ' on the stand!' });
            TikLive.audio.chaChing();
            renderHud(); save();
          }
        } else {
          feed.push({ viewer: ev.viewer, text: '🎁 gift — the jury notes it! (gifts count during duels)' });
        }
      }
    });
  });
  TikLive.on('share', function (ev) {
    queueFx.push({
      run: function () {
        if ((state.phase === 'qf1' || state.phase === 'qf2' || state.phase === 'final') && state.duel) {
          var d = state.duel;
          var fav = highestRatedBy(ev.viewer.name);
          var side = null;
          if (fav === d.a) side = 'A';
          else if (fav === d.b) side = 'B';
          else side = underdog();
          if (side === 'A') d.votesA += SETTINGS.shareVotes; else d.votesB += SETTINGS.shareVotes;
          feed.push({ viewer: ev.viewer, text: '🔁 shared — +' + SETTINGS.shareVotes + ' vote for ' + (side === 'A' ? d.a : d.b) + '!' });
        } else if (state.phase === 'rating') {
          var onStand = state.contestants[state.ratingIdx];
          if (onStand) { onStand.cheer += SETTINGS.shareVotes; feed.push({ viewer: ev.viewer, text: '🔁 shared — +' + SETTINGS.shareVotes + ' cheer for ' + onStand.name + '!' }); }
        } else {
          feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE!' });
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    queueFx.push({
      run: function () {
        if ((state.phase === 'qf1' || state.phase === 'qf2' || state.phase === 'final') && state.duel) {
          var d = state.duel;
          var side = underdog();
          if (side === 'A') d.votesA += SETTINGS.followVotes; else d.votesB += SETTINGS.followVotes;
          feed.push({ viewer: ev.viewer, text: '➕ followed — +' + SETTINGS.followVotes + ' votes to the underdog ' + (side === 'A' ? d.a : d.b) + '!' });
        } else if (state.phase === 'rating') {
          var onStand = state.contestants[state.ratingIdx];
          if (onStand) { onStand.cheer += SETTINGS.followVotes; feed.push({ viewer: ev.viewer, text: '➕ followed — +' + SETTINGS.followVotes + ' cheers for ' + onStand.name + '!' }); }
        } else {
          feed.push({ viewer: ev.viewer, text: '➕ followed!' });
        }
        TikLive.audio.pop();
        renderHud(); save();
      }
    });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the courtroom — type ME to enter the contest!' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the phase timer
    if (now() >= state.phaseEndsAt) advancePhase();
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  renderHud();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'ME' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'JOIN' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'ME' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'ME' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: '9' }, delayMs: 7000 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: '7' }, delayMs: 2500 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: '8' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '10' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: '6' }, delayMs: 4000 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: '6' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: '10' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: '5' }, delayMs: 6000 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: '5' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: '4' }, delayMs: 5000 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'A' }, delayMs: 8000 },
    { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: 'B' }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 20 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Leo', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'follow', viewer: { name: 'Kai', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'B' }, delayMs: 2000 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'Noah' }, delayMs: 1000 },
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        remainingMs: Math.max(0, state.phaseEndsAt - now()),
        contestants: state.contestants.map(function (c) {
          return { name: c.name, avg: Math.round(avgOf(c) * 10) / 10, count: ratingCount(c), cheer: c.cheer };
        }),
        stand: state.phase === 'rating' && state.contestants[state.ratingIdx] ? state.contestants[state.ratingIdx].name : null,
        seeds: state.seeds.slice(),
        bracket: {
          qf1: state.bracket.qf1 ? { a: state.bracket.qf1.a, b: state.bracket.qf1.b, winner: state.bracket.qf1.winner } : null,
          qf2: state.bracket.qf2 ? { a: state.bracket.qf2.a, b: state.bracket.qf2.b, winner: state.bracket.qf2.winner } : null,
          final: state.bracket.final ? { a: state.bracket.final.a, b: state.bracket.final.b, winner: state.bracket.final.winner } : null,
          bye: state.bracket.bye
        },
        duel: state.duel ? { kind: state.duel.kind, a: state.duel.a, b: state.duel.b, votesA: state.duel.votesA, votesB: state.duel.votesB } : null,
        champion: state.champion, reigningChampion: state.reigningChampion,
        gamesCompleted: state.gamesCompleted,
        totalComments: state.totalComments, totalLikes: state.totalLikes, totalGifts: state.totalGifts
      };
    },
    reset: function () {
      state = freshState();
      crownOverlayEl.classList.add('hidden');
      gavelEl.classList.add('hidden');
      store.clear();
      setPhase('lobby', SETTINGS.lobbyMs);
      renderHud();
    }
  });
})();
