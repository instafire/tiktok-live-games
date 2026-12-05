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
    // Presentation: outside rating, the stand panel profiles the top seed
    // instead of sitting empty during duels/crowning.
    var profile = onStand || ((state.phase !== 'lobby' && state.contestants.length)
      ? state.contestants.slice().sort(function (x, y) { return avgOf(y) - avgOf(x) || ratingCount(y) - ratingCount(x); })[0]
      : null);
    document.getElementById('bj-stand-name').textContent = onStand ? onStand.name
      : profile ? '⭐ ' + profile.name + ' · top seed'
      : (state.phase === 'lobby' ? 'Waiting for contestants…' : '—');
    document.getElementById('bj-stand-avatar').innerHTML = onStand
      ? TikLive.avatarHTML({ name: onStand.name, photoUrl: onStand.photoUrl, color: TikLive.colorFor(onStand.name) }, 120)
      : '<span style="font-size:100px">🎤</span>';
    if (profile) {
      var avg = avgOf(profile), cnt = ratingCount(profile);
      document.getElementById('bj-stand-avg').textContent = cnt ? '⭐ ' + avg.toFixed(1) + ' / 10' : '⭐ no ratings yet';
      document.getElementById('bj-stand-count').textContent = cnt + ' rating' + (cnt === 1 ? '' : 's');
      var dist = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      Object.keys(profile.ratings).forEach(function (k) { dist[profile.ratings[k] - 1]++; });
      var maxD = Math.max.apply(null, dist.concat([1]));
      var barsHtml = '';
      for (var i = 0; i < 10; i++) {
        barsHtml += '<div class="bj-bar-row"><span>' + (i + 1) + '</span><span class="bj-bar-track"><span class="bj-bar-fill" style="width:' + Math.round(dist[i] / maxD * 100) + '%"></span></span><span>' + dist[i] + '</span></div>';
      }
      document.getElementById('bj-stand-bars').innerHTML = barsHtml;
      document.getElementById('bj-stand-cheer').textContent = '👏 Cheers: ' + profile.cheer;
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

  // ------------------------------------------------------------ canvas scene
  // Presentation only: a grand courtroom drawn from live state. Event FX are
  // derived by polling state snapshots, so mechanics/handlers stay untouched.
  var bjCanvas = document.getElementById('bj-canvas');
  var bx = bjCanvas.getContext('2d');
  var BJW = 1020, BJH = 940;
  var bjParts = [], bjPops = [], bjLastFrame = Date.now();
  var bjGavelUntil = 0, bjSnap = null;

  function bjHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function bjLook(name) {
    var h = bjHash(name || '?');
    var skins = ['#ffe0bd', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#6b4423'];
    var hairs = ['#2b2118', '#4a2f1d', '#7a4a21', '#b07d3c', '#d9b36c', '#9333ea', '#0ea5e9', '#e11d48', '#e5e7eb'];
    var hue = h % 360;
    return {
      skin: skins[h % skins.length],
      hair: hairs[(h >> 3) % hairs.length],
      hairStyle: (h >> 5) % 7,
      outfit: (h >> 7) % 4,
      accessory: (h >> 9) % 4,
      hue: hue,
      main: 'hsl(' + hue + ',68%,50%)',
      dark: 'hsl(' + hue + ',68%,34%)',
      light: 'hsl(' + hue + ',85%,70%)',
      pants: 'hsl(' + ((hue + 210) % 360) + ',38%,26%)'
    };
  }
  function rr(x, y, w, h, r) {
    bx.beginPath();
    bx.moveTo(x + r, y); bx.lineTo(x + w - r, y); bx.quadraticCurveTo(x + w, y, x + w, y + r);
    bx.lineTo(x + w, y + h - r); bx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    bx.lineTo(x + r, y + h); bx.quadraticCurveTo(x, y + h, x, y + h - r);
    bx.lineTo(x, y + r); bx.quadraticCurveTo(x, y, x + r, y); bx.closePath();
  }
  function circ(x, y, r, fill) { bx.beginPath(); bx.arc(x, y, r, 0, Math.PI * 2); bx.fillStyle = fill; bx.fill(); }
  function ell(x, y, rx, ry, fill) { bx.beginPath(); bx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); bx.fillStyle = fill; bx.fill(); }
  function line(x1, y1, x2, y2, w, color) {
    bx.beginPath(); bx.moveTo(x1, y1); bx.lineTo(x2, y2);
    bx.lineWidth = w; bx.strokeStyle = color; bx.lineCap = 'round'; bx.stroke();
  }
  function starPath(x, y, r, rot) {
    bx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = (rot || -Math.PI / 2) + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r;
      var px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (i === 0) bx.moveTo(px, py); else bx.lineTo(px, py);
    }
    bx.closePath();
  }
  function heartPath(x, y, s) {
    bx.beginPath();
    bx.moveTo(x, y + s * 0.9);
    bx.bezierCurveTo(x - s * 1.3, y, x - s * 0.7, y - s * 1.1, x, y - s * 0.35);
    bx.bezierCurveTo(x + s * 0.7, y - s * 1.1, x + s * 1.3, y, x, y + s * 0.9);
    bx.closePath();
  }

  // Detailed chibi person: face, hair, outfit, pose, expression, idle motion.
  function drawPerson(x, ground, h, name, o) {
    o = o || {};
    var now = Date.now(), look = o.look || bjLook(name);
    var bob = Math.sin(now / 420 + (bjHash(name) % 10)) * h * 0.008;
    if (o.pose === 'armsUp' || o.pose === 'clap') bob -= Math.abs(Math.sin(now / 260 + (bjHash(name) % 7))) * h * (0.02 + (window.__p2look ? window.__p2look.excite * 0.02 : 0)); // pass-2 celebration bounce scales with gift excitement
    var gy = ground + bob;
    var headR = h * 0.205, headY = gy - h + headR;
    var shoulderY = headY + headR * 1.02, hipY = gy - h * 0.36;
    var torsoW = h * 0.30, flip = o.flip || 1;
    ell(x, ground + 6, h * 0.24, h * 0.035, 'rgba(0,0,0,.38)');
    bx.save();
    if (o.alpha != null) bx.globalAlpha = o.alpha;
    // Long hair behind body.
    if (look.hairStyle === 1 && !o.wig) {
      bx.fillStyle = look.hair;
      rr(x - headR * 1.08, headY - headR * 0.7, headR * 2.16, h * 0.52, headR * 0.9); bx.fill();
    }
    // Legs + shoes (dress = skin legs, robe = hidden by bench anyway).
    var legW = h * 0.085, hipOff = h * 0.085;
    if (!o.robe) {
      [-1, 1].forEach(function (s) {
        var lx = x + s * hipOff;
        if (look.outfit === 1) { // dress legs
          line(lx, hipY + h * 0.10, lx + s * h * 0.012, gy - h * 0.045, legW * 0.72, look.skin);
          ell(lx + s * h * 0.012 + flip * h * 0.02, gy - h * 0.018, h * 0.055, h * 0.028, look.dark);
        } else {
          bx.fillStyle = look.pants;
          rr(lx - legW / 2, hipY - 4, legW, gy - hipY - h * 0.035, legW * 0.4); bx.fill();
          bx.fillStyle = 'rgba(255,255,255,.14)';
          bx.fillRect(lx - legW / 2, hipY + h * 0.16, legW, 3);
          ell(lx + flip * h * 0.022, gy - h * 0.02, h * 0.062, h * 0.032, '#1f2430');
          ell(lx + flip * h * 0.022, gy - h * 0.032, h * 0.058, h * 0.02, '#f8fafc');
        }
      });
    }
    // Arms (behind torso for the far arm).
    var shL = { x: x - torsoW * 0.52, y: shoulderY + h * 0.03 };
    var shR = { x: x + torsoW * 0.52, y: shoulderY + h * 0.03 };
    var sway = Math.sin(now / 500 + (bjHash(name) % 9)) * h * 0.02;
    var handL = { x: shL.x - h * 0.07, y: hipY + h * 0.06 + sway };
    var handR = { x: shR.x + h * 0.07, y: hipY + h * 0.06 - sway };
    if (o.pose === 'wave') handR = { x: shR.x + h * 0.16 + Math.sin(now / 160) * h * 0.045, y: headY - headR * 0.55 };
    if (o.pose === 'armsUp') {
      handL = { x: shL.x - h * 0.17, y: headY - headR * 0.75 };
      handR = { x: shR.x + h * 0.17, y: headY - headR * 0.75 };
    }
    if (o.pose === 'point') {
      var ph = flip > 0 ? handR : handL, ps = flip > 0 ? shR : shL;
      ph.x = ps.x + flip * h * 0.30; ph.y = shoulderY + h * 0.02 + Math.sin(now / 300) * 4;
    }
    if (o.pose === 'worried') {
      handL = { x: x - headR * 0.78, y: headY + headR * 0.55 };
      handR = { x: x + headR * 0.78, y: headY + headR * 0.55 };
    }
    if (o.pose === 'clap') {
      var cl = Math.abs(Math.sin(now / 150)) * h * 0.05;
      handL = { x: x - h * 0.045 - cl, y: shoulderY + h * 0.17 };
      handR = { x: x + h * 0.045 + cl, y: shoulderY + h * 0.17 };
    }
    if (o.pose === 'judge') {
      var slam = o.gavel || 0;
      handR = { x: shR.x + h * 0.20, y: shoulderY - h * 0.10 + slam * h * 0.16 };
      handL = { x: shL.x - h * 0.10, y: hipY + h * 0.02 };
    }
    var sleeve = o.robe ? '#17141f' : look.main;
    function arm(sh, hand) {
      var elbow = { x: (sh.x + hand.x) / 2 + (hand.x > x ? 1 : -1) * h * 0.03, y: (sh.y + hand.y) / 2 + h * 0.045 };
      line(sh.x, sh.y, elbow.x, elbow.y, h * 0.085, sleeve);
      line(elbow.x, elbow.y, hand.x, hand.y, h * 0.07, sleeve);
      circ(hand.x, hand.y, h * 0.042, look.skin);
      circ(hand.x - h * 0.012, hand.y - h * 0.012, h * 0.016, 'rgba(255,255,255,.35)');
    }
    arm(shL, handL);
    // Torso by outfit.
    var tw = torsoW;
    if (o.robe) {
      bx.fillStyle = '#1b1726';
      bx.beginPath();
      bx.moveTo(x - tw * 0.62, hipY + h * 0.10); bx.lineTo(x - tw * 0.52, shoulderY);
      bx.quadraticCurveTo(x, shoulderY - h * 0.05, x + tw * 0.52, shoulderY);
      bx.lineTo(x + tw * 0.62, hipY + h * 0.10); bx.closePath(); bx.fill();
      bx.fillStyle = '#f8fafc'; // jabot
      bx.beginPath(); bx.moveTo(x - h * 0.045, shoulderY + 2); bx.lineTo(x + h * 0.045, shoulderY + 2);
      bx.lineTo(x, shoulderY + h * 0.20); bx.closePath(); bx.fill();
      bx.strokeStyle = '#facc15'; bx.lineWidth = 4;
      bx.beginPath(); bx.arc(x, shoulderY + h * 0.05, h * 0.085, 0.25, Math.PI - 0.25); bx.stroke();
      circ(x, shoulderY + h * 0.135, h * 0.026, '#facc15');
    } else if (look.outfit === 1) { // dress
      bx.fillStyle = look.main;
      bx.beginPath();
      bx.moveTo(x - tw * 0.42, shoulderY); bx.lineTo(x + tw * 0.42, shoulderY);
      bx.lineTo(x + tw * 0.34, hipY - h * 0.04); bx.lineTo(x + tw * 0.78, hipY + h * 0.17);
      bx.quadraticCurveTo(x, hipY + h * 0.23, x - tw * 0.78, hipY + h * 0.17);
      bx.lineTo(x - tw * 0.34, hipY - h * 0.04); bx.closePath(); bx.fill();
      bx.fillStyle = look.light;
      for (var d = 0; d < 7; d++) circ(x - tw * 0.4 + (d % 4) * tw * 0.27, hipY + h * (0.02 + Math.floor(d / 4) * 0.09), h * 0.016, 'rgba(255,255,255,.75)');
      bx.fillStyle = '#facc15'; bx.fillRect(x - tw * 0.36, hipY - h * 0.055, tw * 0.72, h * 0.032);
      ell(x, shoulderY + h * 0.015, tw * 0.20, h * 0.035, look.skin);
    } else if (look.outfit === 2) { // hoodie
      ell(x, shoulderY - h * 0.01, tw * 0.42, h * 0.07, look.dark);
      bx.fillStyle = look.main;
      rr(x - tw * 0.54, shoulderY - h * 0.01, tw * 1.08, hipY - shoulderY + h * 0.07, h * 0.07); bx.fill();
      bx.fillStyle = look.dark;
      rr(x - tw * 0.30, hipY - h * 0.045, tw * 0.60, h * 0.085, h * 0.03); bx.fill();
      line(x - h * 0.035, shoulderY + h * 0.05, x - h * 0.045, shoulderY + h * 0.16, 5, '#fff');
      line(x + h * 0.035, shoulderY + h * 0.05, x + h * 0.045, shoulderY + h * 0.16, 5, '#fff');
      starPath(x, shoulderY + h * 0.13, h * 0.045); bx.fillStyle = '#fff'; bx.fill();
      bx.fillStyle = 'rgba(255,255,255,.85)';
      bx.fillRect(x - tw * 0.54, hipY + h * 0.035, tw * 1.08, h * 0.022);
    } else if (look.outfit === 3) { // blazer + tee
      bx.fillStyle = '#f8fafc';
      rr(x - tw * 0.46, shoulderY, tw * 0.92, hipY - shoulderY + h * 0.06, h * 0.05); bx.fill();
      bx.fillStyle = look.dark;
      bx.beginPath(); bx.moveTo(x - tw * 0.56, shoulderY - 2); bx.lineTo(x - tw * 0.10, shoulderY + h * 0.06);
      bx.lineTo(x - tw * 0.16, hipY + h * 0.07); bx.lineTo(x - tw * 0.56, hipY + h * 0.07); bx.closePath(); bx.fill();
      bx.beginPath(); bx.moveTo(x + tw * 0.56, shoulderY - 2); bx.lineTo(x + tw * 0.10, shoulderY + h * 0.06);
      bx.lineTo(x + tw * 0.16, hipY + h * 0.07); bx.lineTo(x + tw * 0.56, hipY + h * 0.07); bx.closePath(); bx.fill();
      bx.fillStyle = look.main;
      bx.font = '900 ' + Math.round(h * 0.13) + 'px system-ui, sans-serif';
      bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.fillText((name || '?').charAt(0).toUpperCase(), x, shoulderY + h * 0.17);
    } else { // suit
      bx.fillStyle = look.dark;
      bx.beginPath();
      bx.moveTo(x - tw * 0.56, hipY + h * 0.07); bx.lineTo(x - tw * 0.50, shoulderY);
      bx.quadraticCurveTo(x, shoulderY - h * 0.045, x + tw * 0.50, shoulderY);
      bx.lineTo(x + tw * 0.56, hipY + h * 0.07); bx.closePath(); bx.fill();
      bx.fillStyle = '#f8fafc';
      bx.beginPath(); bx.moveTo(x - tw * 0.20, shoulderY + 2); bx.lineTo(x + tw * 0.20, shoulderY + 2);
      bx.lineTo(x, hipY + h * 0.02); bx.closePath(); bx.fill();
      bx.fillStyle = look.main; // tie
      bx.beginPath(); bx.moveTo(x - h * 0.028, shoulderY + h * 0.03); bx.lineTo(x + h * 0.028, shoulderY + h * 0.03);
      bx.lineTo(x + h * 0.018, shoulderY + h * 0.20); bx.lineTo(x, shoulderY + h * 0.25);
      bx.lineTo(x - h * 0.018, shoulderY + h * 0.20); bx.closePath(); bx.fill();
      bx.strokeStyle = 'rgba(0,0,0,.35)'; bx.lineWidth = 3;
      bx.beginPath(); bx.moveTo(x - tw * 0.20, shoulderY + 2); bx.lineTo(x - tw * 0.34, shoulderY + h * 0.13); bx.stroke();
      bx.beginPath(); bx.moveTo(x + tw * 0.20, shoulderY + 2); bx.lineTo(x + tw * 0.34, shoulderY + h * 0.13); bx.stroke();
      bx.fillStyle = '#fde68a'; bx.fillRect(x + tw * 0.30, shoulderY + h * 0.10, h * 0.045, h * 0.03);
      circ(x - tw * 0.30, hipY - h * 0.02, 4, '#facc15'); circ(x + tw * 0.30, hipY - h * 0.02, 4, '#facc15');
    }
    arm(shR, handR);
    if (o.pose === 'judge') { // gavel in raised hand
      var ga = -0.7 + (o.gavel || 0) * 1.15;
      bx.save(); bx.translate(handR.x, handR.y); bx.rotate(ga);
      bx.fillStyle = '#92400e'; rr(-5, -h * 0.17, 10, h * 0.19, 5); bx.fill();
      bx.fillStyle = '#b45309'; rr(-h * 0.075, -h * 0.235, h * 0.15, h * 0.075, 8); bx.fill();
      bx.fillStyle = '#facc15'; bx.fillRect(-h * 0.075, -h * 0.205, h * 0.15, 6);
      bx.restore();
    }
    // Neck, ears, head.
    bx.fillStyle = look.skin;
    bx.fillRect(x - headR * 0.22, headY + headR * 0.72, headR * 0.44, headR * 0.42);
    circ(x - headR * 0.98, headY + headR * 0.08, headR * 0.20, look.skin);
    circ(x + headR * 0.98, headY + headR * 0.08, headR * 0.20, look.skin);
    if (look.accessory === 2 && !o.robe) { circ(x - headR * 0.98, headY + headR * 0.34, 5, '#facc15'); circ(x + headR * 0.98, headY + headR * 0.34, 5, '#facc15'); }
    circ(x, headY, headR, look.skin);
    ell(x - headR * 0.34, headY - headR * 0.42, headR * 0.42, headR * 0.24, 'rgba(255,255,255,.20)');
    // Beard for bald style.
    if (look.hairStyle === 6 && !o.wig) {
      bx.fillStyle = look.hair;
      bx.beginPath(); bx.arc(x, headY + headR * 0.30, headR * 0.82, 0.15 * Math.PI, 0.85 * Math.PI);
      bx.quadraticCurveTo(x, headY + headR * 0.62, x - headR * 0.78, headY + headR * 0.52); bx.closePath(); bx.fill();
      ell(x, headY + headR * 0.48, headR * 0.34, headR * 0.24, look.skin);
    }
    // Face.
    var expr = o.expr || 'happy';
    var blink = ((now / 2700 + (bjHash(name) % 13) / 13) % 1) < 0.035;
    var eyeY = headY - headR * 0.05, eyeDX = headR * 0.38;
    [-1, 1].forEach(function (s) {
      var ex = x + s * eyeDX;
      if (blink || expr === 'wow') {
        if (blink) line(ex - headR * 0.13, eyeY, ex + headR * 0.13, eyeY, 5, '#26221f');
      }
      if (!blink) {
        ell(ex, eyeY, headR * 0.17, headR * (expr === 'wow' ? 0.23 : 0.20), '#fff');
        var p2lx = flip * headR * 0.03 + (window.__p2look ? window.__p2look.x * headR * 0.05 : 0); // pass-2 look-at rival/judge
        circ(ex + p2lx, eyeY + 2, headR * 0.095, '#3b2a1a');
        circ(ex + p2lx, eyeY + 2, headR * 0.05, '#14100c');
        circ(ex + p2lx - 4, eyeY - 4, headR * 0.032, '#fff');
        bx.strokeStyle = '#26221f'; bx.lineWidth = 4;
        bx.beginPath(); bx.arc(ex, eyeY - 2, headR * 0.17, Math.PI * 1.12, Math.PI * 1.88); bx.stroke();
      }
      // Brows by expression.
      var browY = eyeY - headR * 0.34, tilt = expr === 'worried' ? -s * headR * 0.10 : expr === 'stern' ? s * headR * 0.09 : 0;
      if (expr === 'wow') browY -= headR * 0.08;
      line(ex - headR * 0.16, browY - tilt, ex + headR * 0.16, browY + tilt, Math.max(4, headR * 0.07), o.wig ? '#e5e7eb' : look.hair);
    });
    line(x, headY + headR * 0.10, x - headR * 0.05, headY + headR * 0.30, 4, 'rgba(120,72,40,.55)');
    ell(x - headR * 0.62, headY + headR * 0.34, headR * 0.20, headR * 0.12, 'rgba(244,114,182,.45)');
    ell(x + headR * 0.62, headY + headR * 0.34, headR * 0.20, headR * 0.12, 'rgba(244,114,182,.45)');
    var mouthY = headY + headR * 0.52;
    if (expr === 'happy' || expr === 'armsUp') {
      bx.fillStyle = '#7f1d2d';
      bx.beginPath(); bx.arc(x, mouthY - headR * 0.06, headR * 0.30, 0.08 * Math.PI, 0.92 * Math.PI); bx.closePath(); bx.fill();
      bx.fillStyle = '#fff'; bx.fillRect(x - headR * 0.24, mouthY - headR * 0.055, headR * 0.48, headR * 0.10);
      ell(x, mouthY + headR * 0.15, headR * 0.15, headR * 0.08, '#f472b6');
    } else if (expr === 'confident') {
      bx.strokeStyle = '#7f1d2d'; bx.lineWidth = Math.max(4, headR * 0.06); bx.lineCap = 'round';
      bx.beginPath(); bx.arc(x + headR * 0.06, mouthY - headR * 0.16, headR * 0.30, 0.15 * Math.PI, 0.72 * Math.PI); bx.stroke();
    } else if (expr === 'worried') {
      bx.strokeStyle = '#7f1d2d'; bx.lineWidth = Math.max(4, headR * 0.055); bx.lineCap = 'round';
      bx.beginPath();
      for (var wv = 0; wv <= 4; wv++) {
        var wx = x - headR * 0.24 + wv * headR * 0.12, wy = mouthY + (wv % 2 ? -headR * 0.05 : headR * 0.05);
        if (wv === 0) bx.moveTo(wx, wy); else bx.lineTo(wx, wy);
      }
      bx.stroke();
      var sweatY = headY - headR * 0.55 + ((now / 7 + bjHash(name) % 40) % 46);
      ell(x + headR * 1.02, sweatY, 7, 11, 'rgba(125,211,252,.9)');
    } else if (expr === 'wow') {
      ell(x, mouthY + headR * 0.05, headR * 0.16, headR * 0.21, '#7f1d2d');
      ell(x, mouthY + headR * 0.15, headR * 0.09, headR * 0.07, '#f472b6');
    } else if (expr === 'stern') {
      line(x - headR * 0.20, mouthY + headR * 0.04, x + headR * 0.20, mouthY + headR * 0.04, Math.max(4, headR * 0.06), '#7f1d2d');
    } else {
      bx.strokeStyle = '#7f1d2d'; bx.lineWidth = Math.max(4, headR * 0.06); bx.lineCap = 'round';
      bx.beginPath(); bx.arc(x, mouthY - headR * 0.14, headR * 0.26, 0.18 * Math.PI, 0.82 * Math.PI); bx.stroke();
    }
    if (look.accessory === 0 && !o.robe || o.glasses) { // glasses
      bx.strokeStyle = '#1f2430'; bx.lineWidth = Math.max(3, headR * 0.045);
      [-1, 1].forEach(function (s) { bx.beginPath(); bx.arc(x + s * eyeDX, eyeY, headR * 0.27, 0, Math.PI * 2); bx.stroke(); });
      line(x - eyeDX + headR * 0.27, eyeY, x + eyeDX - headR * 0.27, eyeY, 4, '#1f2430');
    }
    if (look.accessory === 1 && !o.robe && look.outfit !== 1) { // bowtie
      bx.fillStyle = '#e11d48';
      bx.beginPath(); bx.moveTo(x, shoulderY + h * 0.015); bx.lineTo(x - h * 0.055, shoulderY - h * 0.02);
      bx.lineTo(x - h * 0.055, shoulderY + h * 0.05); bx.closePath(); bx.fill();
      bx.beginPath(); bx.moveTo(x, shoulderY + h * 0.015); bx.lineTo(x + h * 0.055, shoulderY - h * 0.02);
      bx.lineTo(x + h * 0.055, shoulderY + h * 0.05); bx.closePath(); bx.fill();
      circ(x, shoulderY + h * 0.015, h * 0.018, '#9f1239');
    }
    // Hair / wig / crown on top.
    if (o.wig) {
      bx.fillStyle = '#f1f5f9';
      bx.beginPath(); bx.arc(x, headY - headR * 0.12, headR * 1.04, Math.PI, Math.PI * 2); bx.closePath(); bx.fill();
      for (var cI = 0; cI < 5; cI++) {
        circ(x - headR * 0.92, headY - headR * 0.35 + cI * headR * 0.34, headR * 0.24, '#e2e8f0');
        circ(x + headR * 0.92, headY - headR * 0.35 + cI * headR * 0.34, headR * 0.24, '#e2e8f0');
      }
      for (var tI = 0; tI < 4; tI++) circ(x - headR * 0.6 + tI * headR * 0.4, headY - headR * 0.88, headR * 0.26, '#f8fafc');
    } else if (look.hairStyle === 0) {
      bx.fillStyle = look.hair;
      bx.beginPath(); bx.arc(x, headY - headR * 0.30, headR * 1.02, Math.PI * 0.98, Math.PI * 2.02);
      bx.quadraticCurveTo(x + headR * 0.4, headY - headR * 0.62, x, headY - headR * 0.52);
      bx.quadraticCurveTo(x - headR * 0.55, headY - headR * 0.70, x - headR * 1.02, headY - headR * 0.30);
      bx.closePath(); bx.fill();
    } else if (look.hairStyle === 1) {
      bx.fillStyle = look.hair;
      bx.beginPath(); bx.arc(x, headY - headR * 0.10, headR * 1.05, Math.PI * 0.95, Math.PI * 2.05);
      bx.quadraticCurveTo(x, headY - headR * 0.30, x - headR * 1.05, headY - headR * 0.10); bx.closePath(); bx.fill();
      circ(x + headR * 0.72, headY - headR * 0.72, headR * 0.14, '#f472b6'); // hair flower
      circ(x + headR * 0.72, headY - headR * 0.72, headR * 0.06, '#fde68a');
    } else if (look.hairStyle === 2) {
      bx.fillStyle = look.hair;
      bx.beginPath(); bx.arc(x, headY - headR * 0.18, headR * 1.0, Math.PI, Math.PI * 2); bx.closePath(); bx.fill();
      circ(x, headY - headR * 1.18, headR * 0.42, look.hair);
      circ(x - headR * 0.14, headY - headR * 1.30, headR * 0.16, 'rgba(255,255,255,.25)');
      bx.strokeStyle = '#facc15'; bx.lineWidth = 5;
      bx.beginPath(); bx.arc(x, headY - headR * 1.18, headR * 0.42, Math.PI * 1.1, Math.PI * 1.7); bx.stroke();
    } else if (look.hairStyle === 3) {
      for (var aI = 0; aI < 11; aI++) {
        var aa = Math.PI + aI * Math.PI / 10;
        circ(x + Math.cos(aa) * headR * 0.82, headY - headR * 0.28 + Math.sin(aa) * headR * 0.72, headR * 0.40, look.hair);
      }
      circ(x, headY - headR * 0.95, headR * 0.48, look.hair);
    } else if (look.hairStyle === 4) {
      bx.fillStyle = look.hair;
      for (var mI = 0; mI < 5; mI++) {
        var mx = x - headR * 0.55 + mI * headR * 0.27;
        bx.beginPath(); bx.moveTo(mx - headR * 0.15, headY - headR * 0.72);
        bx.lineTo(mx + headR * 0.05, headY - headR * (1.35 - Math.abs(mI - 2) * 0.14));
        bx.lineTo(mx + headR * 0.20, headY - headR * 0.72); bx.closePath(); bx.fill();
      }
      bx.beginPath(); bx.arc(x, headY - headR * 0.30, headR * 0.98, Math.PI * 1.05, Math.PI * 1.95); bx.closePath(); bx.fill();
    } else if (look.hairStyle === 5) {
      bx.fillStyle = look.hair;
      bx.beginPath(); bx.ellipse(x - headR * 0.95, headY + headR * 0.55, headR * 0.26, headR * 0.85, 0.25, 0, Math.PI * 2); bx.fill();
      bx.fillStyle = look.main;
      bx.beginPath(); bx.arc(x, headY - headR * 0.22, headR * 1.04, Math.PI, Math.PI * 2); bx.closePath(); bx.fill();
      ell(x + flip * headR * 0.95, headY - headR * 0.26, headR * 0.46, headR * 0.13, look.dark);
      circ(x, headY - headR * 1.22, headR * 0.13, '#f8fafc');
      bx.fillStyle = '#fff'; bx.font = '900 ' + Math.round(headR * 0.5) + 'px system-ui, sans-serif';
      bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.fillText((name || '?').charAt(0).toUpperCase(), x, headY - headR * 0.68);
    }
    if (o.crown) {
      var cy = headY - headR * 1.28 + Math.sin(now / 300) * 4;
      bx.fillStyle = '#facc15'; bx.strokeStyle = '#b45309'; bx.lineWidth = 3;
      bx.beginPath();
      bx.moveTo(x - headR * 0.72, cy + headR * 0.34);
      bx.lineTo(x - headR * 0.78, cy - headR * 0.28); bx.lineTo(x - headR * 0.36, cy + headR * 0.05);
      bx.lineTo(x, cy - headR * 0.52); bx.lineTo(x + headR * 0.36, cy + headR * 0.05);
      bx.lineTo(x + headR * 0.78, cy - headR * 0.28); bx.lineTo(x + headR * 0.72, cy + headR * 0.34);
      bx.closePath(); bx.fill(); bx.stroke();
      circ(x - headR * 0.4, cy + headR * 0.16, headR * 0.10, '#e11d48');
      circ(x, cy + headR * 0.10, headR * 0.12, '#38bdf8');
      circ(x + headR * 0.4, cy + headR * 0.16, headR * 0.10, '#34d399');
    }
    bx.restore();
    return { headY: headY, headR: headR, handL: handL, handR: handR };
  }

  function namePlate(x, y, name, sub, color, big) {
    var label = name.length > 14 ? name.slice(0, 13) + '…' : name;
    bx.font = '900 ' + (big ? 40 : 30) + 'px system-ui, sans-serif';
    var w = Math.max(bx.measureText(label).width + 44, sub ? 190 : 150);
    bx.save();
    bx.shadowColor = 'rgba(0,0,0,.5)'; bx.shadowBlur = 10; bx.shadowOffsetY = 4;
    rr(x - w / 2, y, w, sub ? (big ? 86 : 70) : (big ? 58 : 46), 18);
    bx.fillStyle = 'rgba(12,8,28,.88)'; bx.fill();
    bx.shadowBlur = 0; bx.lineWidth = 3; bx.strokeStyle = color; bx.stroke();
    bx.fillStyle = '#fff'; bx.textAlign = 'center'; bx.textBaseline = 'middle';
    bx.fillText(label, x, y + (big ? 30 : 24));
    if (sub) {
      bx.font = '800 ' + (big ? 28 : 23) + 'px system-ui, sans-serif';
      bx.fillStyle = '#fde68a';
      bx.fillText(sub, x, y + (big ? 66 : 53));
    }
    bx.restore();
  }
  function bjBurst(x, y, kind, n, colors) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 230;
      bjParts.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 170,
        life: 1100 + Math.random() * 700, maxLife: 1600, kind: kind,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: 5 + Math.random() * 8, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 9
      });
    }
  }
  function bjPop(x, y, text, color) {
    bjPops.push({ x: x, y: y, text: text, color: color || '#fde68a', life: 1500, maxLife: 1500 });
  }

  function drawCourtroom(now) {
    // Wall + paneling.
    var wall = bx.createLinearGradient(0, 0, 0, 560);
    wall.addColorStop(0, '#2a1748'); wall.addColorStop(0.6, '#3d2158'); wall.addColorStop(1, '#4a2a3a');
    bx.fillStyle = wall; bx.fillRect(0, 0, BJW, 560);
    bx.fillStyle = 'rgba(0,0,0,.22)';
    for (var p = 0; p < 6; p++) bx.fillRect(28 + p * 168, 150, 132, 360);
    bx.strokeStyle = 'rgba(250,204,21,.20)'; bx.lineWidth = 3;
    for (var p2 = 0; p2 < 6; p2++) bx.strokeRect(28 + p2 * 168, 150, 132, 360);
    // Arched windows with night sky.
    [150, 870].forEach(function (wx) {
      bx.save();
      bx.beginPath();
      bx.moveTo(wx - 72, 430); bx.lineTo(wx - 72, 210); bx.arc(wx, 210, 72, Math.PI, 0); bx.lineTo(wx + 72, 430); bx.closePath();
      bx.clip();
      var sky = bx.createLinearGradient(0, 130, 0, 430);
      sky.addColorStop(0, '#0b1e4b'); sky.addColorStop(1, '#274b8f');
      bx.fillStyle = sky; bx.fillRect(wx - 72, 130, 144, 300);
      for (var s = 0; s < 22; s++) circ(wx - 60 + (s * 37) % 120, 155 + (s * 53) % 240, 2.2, 'rgba(255,255,255,.85)');
      circ(wx + 34, 190, 24, '#fef9c3'); circ(wx + 24, 182, 20, '#16305f');
      bx.fillStyle = 'rgba(6,10,30,.85)';
      bx.fillRect(wx - 72, 368, 44, 62); bx.fillRect(wx - 18, 344, 38, 86); bx.fillRect(wx + 30, 378, 42, 52);
      bx.fillStyle = '#fde68a';
      for (var wn = 0; wn < 9; wn++) bx.fillRect(wx - 60 + (wn % 3) * 44, 360 + Math.floor(wn / 3) * 22, 8, 10);
      bx.restore();
      bx.strokeStyle = '#8a5a2b'; bx.lineWidth = 10;
      bx.beginPath(); bx.moveTo(wx - 72, 430); bx.lineTo(wx - 72, 210); bx.arc(wx, 210, 72, Math.PI, 0); bx.lineTo(wx + 72, 430); bx.stroke();
      line(wx, 140, wx, 430, 6, '#8a5a2b'); line(wx - 72, 300, wx + 72, 300, 6, '#8a5a2b');
    });
    // Columns + sconces.
    [36, 984].forEach(function (cx) {
      var cg = bx.createLinearGradient(cx - 26, 0, cx + 26, 0);
      cg.addColorStop(0, '#5b3a6e'); cg.addColorStop(0.5, '#8b6aa8'); cg.addColorStop(1, '#4a2c5c');
      bx.fillStyle = cg; bx.fillRect(cx - 26, 90, 52, 470);
      bx.fillStyle = '#facc15'; bx.fillRect(cx - 34, 78, 68, 20); bx.fillRect(cx - 34, 548, 68, 20);
      var flick = 0.75 + 0.25 * Math.sin(now / 240 + cx);
      var glow = bx.createRadialGradient(cx, 250, 4, cx, 250, 86);
      glow.addColorStop(0, 'rgba(253,224,71,' + (0.55 * flick).toFixed(2) + ')'); glow.addColorStop(1, 'rgba(253,224,71,0)');
      bx.fillStyle = glow; bx.beginPath(); bx.arc(cx, 250, 86, 0, Math.PI * 2); bx.fill();
      ell(cx, 250, 13, 20, '#fde68a'); bx.fillStyle = '#92400e'; bx.fillRect(cx - 4, 268, 8, 26);
    });
    // Velvet valance.
    bx.fillStyle = '#7f1d3a';
    bx.fillRect(0, 0, BJW, 44);
    for (var v = 0; v < 9; v++) { bx.beginPath(); bx.arc(58 + v * 114, 44, 57, 0, Math.PI); bx.fill(); }
    bx.strokeStyle = '#facc15'; bx.lineWidth = 5;
    for (var v2 = 0; v2 < 9; v2++) { bx.beginPath(); bx.arc(58 + v2 * 114, 44, 57, 0.08 * Math.PI, 0.92 * Math.PI); bx.stroke(); }
    for (var v3 = 0; v3 < 9; v3++) circ(58 + v3 * 114, 98, 7, '#facc15');
    // Scales emblem + banner.
    var tilt = Math.sin(now / 1600) * 0.07;
    bx.save(); bx.translate(510, 118);
    line(0, -34, 0, 44, 9, '#facc15');
    circ(0, -42, 11, '#fde68a');
    bx.save(); bx.rotate(tilt); line(-104, -26, 104, -26, 8, '#facc15'); bx.restore();
    [-104, 104].forEach(function (sx, i) {
      var sy = -26 + (i === 0 ? -1 : 1) * Math.sin(tilt) * 104;
      line(sx, sy, sx - 30, sy + 42, 4, '#fde68a'); line(sx, sy, sx + 30, sy + 42, 4, '#fde68a');
      bx.fillStyle = '#f59e0b';
      bx.beginPath(); bx.arc(sx, sy + 42, 34, 0.1 * Math.PI, 0.9 * Math.PI); bx.closePath(); bx.fill();
    });
    bx.fillStyle = '#92400e'; rr(-42, 42, 84, 14, 6); bx.fill();
    bx.restore();
    // Floor: perspective planks + carpet.
    var fl = bx.createLinearGradient(0, 520, 0, BJH);
    fl.addColorStop(0, '#5b3a24'); fl.addColorStop(1, '#2e1c12');
    bx.fillStyle = fl; bx.fillRect(0, 520, BJW, BJH - 520);
    bx.strokeStyle = 'rgba(0,0,0,.35)'; bx.lineWidth = 3;
    for (var fI = -5; fI <= 5; fI++) { bx.beginPath(); bx.moveTo(510 + fI * 62, 520); bx.lineTo(510 + fI * 190, BJH); bx.stroke(); }
    for (var fJ = 0; fJ < 6; fJ++) {
      var fy = 548 + fJ * fJ * 13 + fJ * 34;
      bx.beginPath(); bx.moveTo(0, fy); bx.lineTo(BJW, fy); bx.stroke();
    }
    bx.fillStyle = '#8f1239';
    bx.beginPath(); bx.moveTo(392, 530); bx.lineTo(628, 530); bx.lineTo(790, BJH); bx.lineTo(230, BJH); bx.closePath(); bx.fill();
    bx.strokeStyle = '#facc15'; bx.lineWidth = 5;
    bx.beginPath(); bx.moveTo(404, 534); bx.lineTo(616, 534); bx.lineTo(766, BJH); bx.lineTo(254, BJH); bx.closePath(); bx.stroke();
    bx.fillStyle = 'rgba(255,255,255,.07)';
    bx.beginPath(); bx.moveTo(492, 530); bx.lineTo(528, 530); bx.lineTo(560, BJH); bx.lineTo(460, BJH); bx.closePath(); bx.fill();
    bx.fillStyle = 'rgba(250,204,21,.35)';
    for (var cs = 0; cs < 7; cs++) { starPath(510 + (cs % 2 ? 58 : -58), 600 + cs * 48, 13); bx.fill(); }
    // Spotlight cones.
    [[250, 300], [770, 300]].forEach(function (sp) {
      var cone = bx.createLinearGradient(0, 90, 0, 900);
      cone.addColorStop(0, 'rgba(254,249,195,.20)'); cone.addColorStop(1, 'rgba(254,249,195,0)');
      bx.fillStyle = cone;
      bx.beginPath(); bx.moveTo(sp[0], 96); bx.lineTo(sp[1] - 190, 910); bx.lineTo(sp[1] + 190, 910); bx.closePath(); bx.fill();
      circ(sp[0], 92, 15, '#fef9c3'); bx.fillStyle = '#1f2430'; rr(sp[0] - 20, 70, 40, 24, 7); bx.fill();
    });
  }

  function drawJudgeAndJury(now) {
    var gavel = now < bjGavelUntil ? Math.abs(Math.sin((bjGavelUntil - now) / 90)) : 0.12 + 0.08 * Math.sin(now / 900);
    var judgeExpr = state.phase === 'crowning' ? 'happy' : (now < bjGavelUntil ? 'wow' : 'stern');
    drawPerson(510, 512, 330, 'Judge Mya', { pose: 'judge', expr: judgeExpr, robe: true, wig: true, glasses: true, gavel: gavel });
    // Bench front.
    var bg = bx.createLinearGradient(0, 408, 0, 548);
    bg.addColorStop(0, '#7c4a21'); bg.addColorStop(0.5, '#5f3717'); bg.addColorStop(1, '#40240e');
    bx.fillStyle = bg; rr(300, 408, 420, 140, 14); bx.fill();
    bx.fillStyle = '#8a5a2b'; rr(286, 392, 448, 30, 12); bx.fill();
    bx.strokeStyle = 'rgba(250,204,21,.55)'; bx.lineWidth = 3;
    [330, 448, 566].forEach(function (px) { bx.strokeRect(px, 442, 104, 78); });
    bx.fillStyle = '#facc15'; rr(430, 452, 160, 38, 10); bx.fill();
    bx.fillStyle = '#451a03'; bx.font = '900 25px system-ui, sans-serif';
    bx.textAlign = 'center'; bx.textBaseline = 'middle';
    bx.fillText('JUDGE', 510, 472);
    // Law books + lamp + papers on bench.
    ['#b91c1c', '#1d4ed8', '#047857'].forEach(function (bc, i) {
      bx.fillStyle = bc; rr(322 + i * 30, 352 - (i % 2) * 8, 26, 44 + (i % 2) * 8, 4); bx.fill();
      bx.fillStyle = '#fde68a'; bx.fillRect(322 + i * 30, 362 - (i % 2) * 8, 26, 5);
    });
    line(676, 392, 660, 348, 7, '#92400e');
    bx.fillStyle = '#047857';
    bx.beginPath(); bx.moveTo(628, 348); bx.lineTo(692, 348); bx.lineTo(678, 322); bx.lineTo(642, 322); bx.closePath(); bx.fill();
    ell(660, 352, 34, 8, 'rgba(253,224,71,.55)');
    bx.fillStyle = '#f8fafc'; rr(596, 384, 52, 12, 3); bx.fill(); rr(602, 376, 52, 12, 3); bx.fill();
    // Jury boxes, 3 jurors a side with paddles.
    var paddleText = state.phase === 'rating' ? bjLastRatingText() : state.phase === 'lobby' ? 'ME?' :
      (state.phase === 'crowning' || state.phase === 'intermission') ? '👑' : 'A/B';
    [-1, 1].forEach(function (side) {
      var boxX = side < 0 ? 18 : 752;
      for (var j = 0; j < 3; j++) {
        var jx = boxX + 46 + j * 82, jName = ['Ana','Ben','Cleo','Dev','Esme','Finn'][side < 0 ? j : j + 3];
        var excited = state.phase === 'crowning' || now < bjGavelUntil;
        drawPerson(jx, 516, 188, jName, { pose: excited ? 'clap' : 'stand', expr: excited ? 'happy' : 'neutral' });
        // Paddle.
        var px = jx + (j % 2 ? 34 : -34), py = 366 + Math.sin(now / 380 + j * 2 + side) * 6;
        line(jx + (j % 2 ? 22 : -22), 438, px, py + 26, 6, '#92400e');
        circ(px, py, 27, '#fffbeb');
        bx.lineWidth = 4; bx.strokeStyle = '#f59e0b'; bx.beginPath(); bx.arc(px, py, 27, 0, Math.PI * 2); bx.stroke();
        bx.fillStyle = '#92400e'; bx.font = '900 ' + (paddleText.length > 2 ? 19 : 24) + 'px system-ui, sans-serif';
        bx.textAlign = 'center'; bx.textBaseline = 'middle';
        bx.fillText(paddleText, px, py + 1);
      }
      var jg = bx.createLinearGradient(0, 478, 0, 560);
      jg.addColorStop(0, '#6d421e'); jg.addColorStop(1, '#40240e');
      bx.fillStyle = jg; rr(boxX, 478, 250, 82, 12); bx.fill();
      bx.fillStyle = '#8a5a2b'; rr(boxX - 6, 466, 262, 24, 10); bx.fill();
      bx.fillStyle = '#fde68a'; bx.font = '900 21px system-ui, sans-serif';
      bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.fillText('JURY', boxX + 125, 522);
    });
  }
  function bjLastRatingText() {
    var c = state.contestants[state.ratingIdx];
    if (!c) return '1-10';
    var vals = Object.keys(c.ratings).map(function (k) { return c.ratings[k]; });
    return vals.length ? String(vals[vals.length - 1]) : '1-10';
  }

  function podium(x, ground, w, color, letter) {
    var pg = bx.createLinearGradient(0, ground - 76, 0, ground + 34);
    pg.addColorStop(0, color); pg.addColorStop(1, 'rgba(10,6,24,.92)');
    bx.fillStyle = pg;
    bx.beginPath();
    bx.moveTo(x - w / 2, ground + 34); bx.lineTo(x - w * 0.40, ground - 76);
    bx.lineTo(x + w * 0.40, ground - 76); bx.lineTo(x + w / 2, ground + 34); bx.closePath(); bx.fill();
    bx.lineWidth = 3; bx.strokeStyle = 'rgba(250,204,21,.7)'; bx.stroke();
    ell(x, ground - 76, w * 0.40, 15, 'rgba(255,255,255,.28)');
    if (letter) {
      circ(x, ground - 76, 31, '#fffbeb');
      bx.lineWidth = 4; bx.strokeStyle = '#f59e0b'; bx.beginPath(); bx.arc(x, ground - 76, 31, 0, Math.PI * 2); bx.stroke();
      bx.fillStyle = '#92400e'; bx.font = '900 36px system-ui, sans-serif';
      bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.fillText(letter, x, ground - 74);
    }
  }
  function micStand(x, ground, hgt) {
    line(x, ground, x, ground - hgt, 7, '#1f2430');
    line(x - 34, ground, x + 34, ground, 8, '#1f2430');
    bx.save(); bx.translate(x + 14, ground - hgt - 16); bx.rotate(0.55);
    bx.fillStyle = '#374151'; rr(-11, -34, 22, 52, 11); bx.fill();
    bx.fillStyle = '#9ca3af'; rr(-11, -34, 22, 24, 11); bx.fill();
    bx.strokeStyle = 'rgba(0,0,0,.4)'; bx.lineWidth = 2;
    for (var i = 0; i < 3; i++) { bx.beginPath(); bx.moveTo(-11, -26 + i * 8); bx.lineTo(11, -26 + i * 8); bx.stroke(); }
    bx.fillStyle = '#facc15'; bx.fillRect(-11, -8, 22, 6);
    bx.restore();
  }
  function voteBubble(x, y, votes, color, leading) {
    var pulse = leading ? 1 + Math.sin(Date.now() / 220) * 0.05 : 1;
    bx.save(); bx.translate(x, y); bx.scale(pulse, pulse);
    bx.shadowColor = color; bx.shadowBlur = leading ? 26 : 8;
    rr(-86, -46, 172, 92, 26); bx.fillStyle = 'rgba(12,8,28,.92)'; bx.fill();
    bx.shadowBlur = 0; bx.lineWidth = 4; bx.strokeStyle = color; bx.stroke();
    bx.fillStyle = '#fff'; bx.font = '900 52px system-ui, sans-serif';
    bx.textAlign = 'center'; bx.textBaseline = 'middle';
    bx.fillText(String(votes), 0, -10);
    bx.font = '900 21px system-ui, sans-serif'; bx.fillStyle = '#fde68a';
    bx.fillText(leading ? '★ VOTES ★' : 'VOTES', 0, 28);
    bx.restore();
  }

  function drawActors(now) {
    var phase = state.phase;
    if (phase === 'rating' && state.contestants[state.ratingIdx]) {
      var hero = state.contestants[state.ratingIdx];
      // Other contestants watch from the back row.
      var others = state.contestants.filter(function (c) { return c !== hero; });
      others.forEach(function (c, i) {
        var ox = others.length === 1 ? 180 : 150 + i * (720 / Math.max(1, others.length - 1));
        if (Math.abs(ox - 510) < 150) ox += ox < 510 ? -120 : 120;
        drawPerson(ox, 700, 240, c.name, { pose: i % 2 ? 'clap' : 'stand', expr: 'happy' });
        namePlate(ox, 706, c.name, ratingCount(c) ? '⭐ ' + avgOf(c).toFixed(1) : null, bjLook(c.name).main, false);
      });
      ell(510, 806, 230, 32, 'rgba(253,224,71,.20)');
      drawPerson(510, 800, 500, hero.name, { pose: 'wave', expr: 'happy' });
      podium(510, 800, 300, 'hsl(43,80%,42%)', '🎤');
      micStand(668, 806, 280);
      namePlate(510, 824, hero.name, '🎤 RATE 1–10', '#facc15', true);
      var avg = avgOf(hero), cnt = ratingCount(hero);
      bx.save(); bx.translate(742, 430 + Math.sin(now / 340) * 7); bx.rotate(Math.sin(now / 500) * 0.06);
      starPath(0, 0, 74); bx.fillStyle = '#facc15'; bx.fill();
      bx.lineWidth = 4; bx.strokeStyle = '#b45309'; bx.stroke();
      bx.fillStyle = '#451a03'; bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.font = '900 40px system-ui, sans-serif';
      bx.fillText(cnt ? avg.toFixed(1) : '?', 0, -8);
      bx.font = '900 19px system-ui, sans-serif';
      bx.fillText(cnt ? cnt + ' RATINGS' : 'RATE 1-10', 0, 26);
      bx.restore();
      if (hero.cheer > 0) bjPopCheer(hero.cheer);
    } else if (state.duel && (phase === 'qf1' || phase === 'qf2' || phase === 'final' || phase === 'overtime')) {
      var d = state.duel;
      var leadA = d.votesA > d.votesB, leadB = d.votesB > d.votesA;
      [[d.a, 272, '#38bdf8', 'A', d.votesA, leadA, 1], [d.b, 748, '#fb7185', 'B', d.votesB, leadB, -1]].forEach(function (side) {
        var name = side[0], x = side[1], color = side[2], letter = side[3], votes = side[4], leading = side[5], flip = side[6];
        var trailing = (letter === 'A' && leadB) || (letter === 'B' && leadA);
        ell(x, 806, 205, 30, leading ? 'rgba(253,224,71,.26)' : 'rgba(255,255,255,.10)');
        if (leading) {
          bx.strokeStyle = 'rgba(250,204,21,.8)'; bx.lineWidth = 5;
          bx.beginPath(); bx.ellipse(x, 806, 205 + Math.sin(now / 240) * 8, 34, 0, 0, Math.PI * 2); bx.stroke();
        }
        drawPerson(x, 800, 470, name, {
          pose: leading ? 'armsUp' : trailing ? 'worried' : 'point',
          expr: leading ? 'happy' : trailing ? 'worried' : 'confident', flip: flip
        });
        podium(x, 800, 290, letter === 'A' ? 'hsl(199,85%,38%)' : 'hsl(350,80%,42%)', letter);
        namePlate(x, 824, name, '⭐ avg ' + (contestant(name) ? avgOf(contestant(name)).toFixed(1) : '—'), color, true);
        voteBubble(x, 262, votes, color, leading);
      });
      var vsPulse = 1 + Math.sin(now / 260) * 0.07;
      bx.save(); bx.translate(510, 545); bx.scale(vsPulse, vsPulse);
      starPath(0, 0, 76, now / 2400); bx.fillStyle = '#e11d48'; bx.fill();
      bx.lineWidth = 4; bx.strokeStyle = '#fde68a'; bx.stroke();
      bx.fillStyle = '#fff'; bx.font = '900 52px system-ui, sans-serif';
      bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.fillText('VS', 0, 2);
      bx.restore();
      if (phase === 'overtime') {
        bx.fillStyle = '#fbbf24'; bx.font = '900 40px system-ui, sans-serif';
        bx.textAlign = 'center';
        bx.fillText('⏱ SUDDEN DEATH — LIKES ONLY!', 510, 650);
      }
    } else if ((phase === 'crowning' || phase === 'intermission') && state.champion) {
      var champ = state.champion;
      state.contestants.filter(function (c) { return c.name !== champ; }).slice(0, 6).forEach(function (c, i) {
        var ox = i < 3 ? 130 + i * 105 : 680 + (i - 3) * 105;
        drawPerson(ox, 758, 282, c.name, { pose: 'clap', expr: 'happy' });
        namePlate(ox, 764, c.name, null, bjLook(c.name).main, false);
      });
      ell(510, 806, 240, 34, 'rgba(253,224,71,.30)');
      drawPerson(510, 800, 510, champ, { pose: 'armsUp', expr: 'happy', crown: true });
      podium(510, 800, 310, 'hsl(43,85%,40%)', '👑');
      namePlate(510, 824, champ, '👑 CHAMPION', '#facc15', true);
      if (Math.random() < 0.35) bjBurst(180 + Math.random() * 660, 260 + Math.random() * 160, 'confetti', 5,
        ['#facc15', '#f472b6', '#38bdf8', '#34d399', '#fb7185']);
    } else {
      // Lobby / waiting: contestants line the carpet.
      var list = state.contestants;
      if (!list.length) {
        [300, 510, 720].forEach(function (sx, i) {
          drawPerson(sx, 838, 400, 'Mystery' + i, { pose: 'stand', expr: 'neutral', alpha: 0.34,
            look: { skin: '#94a3b8', hair: '#64748b', hairStyle: 0, outfit: 0, accessory: 3, hue: 220,
              main: '#64748b', dark: '#475569', light: '#cbd5e1', pants: '#334155' } });
          bx.fillStyle = '#fde68a'; bx.font = '900 74px system-ui, sans-serif';
          bx.textAlign = 'center'; bx.textBaseline = 'middle';
          bx.fillText('?', sx, 520 + Math.sin(now / 400 + i * 2) * 8);
        });
        micStand(510, 876, 300);
        bx.save();
        rr(510 - 252, 600, 504, 64, 20); bx.fillStyle = 'rgba(12,8,28,.9)'; bx.fill();
        bx.lineWidth = 3; bx.strokeStyle = '#facc15'; bx.stroke();
        bx.fillStyle = '#fff'; bx.font = '900 34px system-ui, sans-serif';
        bx.textAlign = 'center'; bx.textBaseline = 'middle';
        bx.fillText('💬 TYPE  ME  TO ENTER!', 510, 633);
        bx.restore();
      } else {
        var n = list.length, hh = n <= 4 ? 440 : n <= 6 ? 372 : 318;
        list.forEach(function (c, i) {
          var cx = n === 1 ? 510 : 150 + i * (720 / (n - 1));
          var ground = 818 - (i % 2) * 24;
          if (state.reigningChampion === c.name) ell(cx, ground + 4, 120, 22, 'rgba(253,224,71,.28)');
          drawPerson(cx, ground, hh, c.name, {
            pose: i % 3 === 0 ? 'wave' : i % 3 === 1 ? 'armsUp' : 'stand',
            expr: 'happy', crown: state.reigningChampion === c.name
          });
          namePlate(cx, ground + 14, c.name, state.reigningChampion === c.name ? '👑 DEFENDING' : null, bjLook(c.name).main, n <= 5);
        });
        micStand(510, 896, 190);
      }
    }
    // Audience foreground silhouettes (depth) — heads, hands, phones.
    bx.fillStyle = 'rgba(8,5,18,.92)';
    for (var aI = 0; aI < 9; aI++) {
      var ax = 40 + aI * 118 + Math.sin(now / 520 + aI * 1.7) * 5;
      var ay = 950 + (aI % 2) * 14;
      bx.beginPath(); bx.arc(ax, ay, 44, Math.PI, Math.PI * 2); bx.fill();
      bx.fillRect(ax - 52, ay - 4, 104, 40);
      if (aI === 1 || aI === 7) {
        line(ax + 40, ay - 6, ax + 54, ay - 50 + Math.sin(now / 300 + aI) * 6, 15, 'rgba(8,5,18,.92)');
        bx.fillStyle = '#bae6fd'; rr(ax + 42, ay - 88 + Math.sin(now / 300 + aI) * 6, 26, 42, 5); bx.fill();
        bx.fillStyle = 'rgba(8,5,18,.92)';
      }
      if (aI % 3 === 2) line(ax - 42, ay - 4, ax - 62, ay - 58 + Math.cos(now / 340 + aI) * 8, 15, 'rgba(8,5,18,.92)');
    }
  }
  var bjCheerShown = 0;
  function bjPopCheer(cheer) {
    if (cheer !== bjCheerShown) { bjCheerShown = cheer; }
    bx.fillStyle = '#fbcfe8'; bx.font = '900 30px system-ui, sans-serif';
    bx.textAlign = 'center';
    bx.fillText('👏 ' + cheer + ' cheers', 510, 250);
  }

  function bjPollFx() {
    var ratingTotal = 0, cheerTotal = 0;
    state.contestants.forEach(function (c) { ratingTotal += ratingCount(c); cheerTotal += c.cheer; });
    var snap = {
      phase: state.phase, names: state.contestants.map(function (c) { return c.name; }).join('|'),
      ratingTotal: ratingTotal, cheerTotal: cheerTotal,
      votesA: state.duel ? state.duel.votesA : 0, votesB: state.duel ? state.duel.votesB : 0,
      champion: state.champion, gifts: state.totalGifts, likes: state.totalLikes
    };
    if (bjSnap) {
      if (snap.names !== bjSnap.names && snap.names.length > bjSnap.names.length) {
        bjBurst(510, 700, 'spark', 22, ['#facc15', '#f472b6', '#7dd3fc', '#fff']);
        bjPop(510, 560, '🎤 NEW CONTESTANT!', '#fde68a');
      }
      if (snap.ratingTotal > bjSnap.ratingTotal) {
        var hero = state.contestants[state.ratingIdx];
        bjBurst(510, 470, 'star', 16, ['#facc15', '#fde68a', '#fff']);
        bjPop(510, 252, '⭐ ' + bjLastRatingText() + ' / 10' + (hero ? ' for ' + hero.name : ''), '#fde68a');
      }
      if (snap.cheerTotal > bjSnap.cheerTotal) {
        bjBurst(510, 560, 'heart', 12, ['#f472b6', '#fb7185', '#fbcfe8']);
        bjPop(510, 300, '👏 CHEERS!', '#fbcfe8');
      }
      [['votesA', 272, '#7dd3fc'], ['votesB', 748, '#fda4af']].forEach(function (s) {
        var diff = snap[s[0]] - bjSnap[s[0]];
        if (diff > 0 && state.duel) {
          bjBurst(s[1], 430, diff >= 20 ? 'coin' : 'heart', diff >= 20 ? 34 : 14,
            diff >= 20 ? ['#facc15', '#f59e0b', '#fde68a'] : ['#f472b6', '#fb7185', '#fff']);
          bjPop(s[1], 188, '+' + diff + (diff >= 20 ? ' JURY BRIBE! 🔨' : ' VOTE' + (diff > 1 ? 'S' : '')), s[2]);
          if (diff >= 20) bjGavelUntil = Date.now() + 1400;
        }
      });
      if (snap.likes > bjSnap.likes && state.duel) {
        bjBurst(510, 640, 'heart', Math.min(10, snap.likes - bjSnap.likes), ['#fb7185', '#f472b6']);
      }
      if (snap.phase !== bjSnap.phase) {
        bjGavelUntil = Date.now() + 900;
        if (snap.phase === 'rating' || snap.phase === 'qf1' || snap.phase === 'final') {
          bjBurst(510, 420, 'confetti', 30, ['#facc15', '#f472b6', '#38bdf8', '#34d399']);
        }
      }
      if (snap.champion && snap.champion !== bjSnap.champion) {
        bjBurst(510, 380, 'confetti', 70, ['#facc15', '#f472b6', '#38bdf8', '#34d399', '#fb7185', '#fff']);
        bjPop(510, 220, '👑 ' + snap.champion + '!', '#fde68a');
      }
    }
    bjSnap = snap;
  }

  function bjDraw() {
    var now = Date.now();
    var dt = Math.min(0.05, (now - bjLastFrame) / 1000);
    bjLastFrame = now;
    bjPollFx();
    bx.clearRect(0, 0, BJW, BJH);
    drawCourtroom(now);
    drawJudgeAndJury(now);
    drawActors(now);
    // Ambient dust sparkles.
    for (var s = 0; s < 26; s++) {
      var sx = (s * 173 + now / 90 * (1 + s % 3)) % BJW;
      var sy = 140 + ((s * 211 + now / 130) % 760);
      bx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(now / 700 + s));
      circ(sx, sy, 2.6, '#fde68a');
    }
    bx.globalAlpha = 1;
    // Particles.
    for (var i = bjParts.length - 1; i >= 0; i--) {
      var p = bjParts[i];
      p.life -= dt * 1000; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 330 * dt; p.rot += p.vr * dt;
      if (p.life <= 0) { bjParts.splice(i, 1); continue; }
      bx.save(); bx.globalAlpha = Math.max(0, Math.min(1, p.life / 500));
      bx.translate(p.x, p.y); bx.rotate(p.rot); bx.fillStyle = p.color;
      if (p.kind === 'heart') { heartPath(0, 0, p.size); bx.fill(); }
      else if (p.kind === 'star') { starPath(0, 0, p.size + 3); bx.fill(); }
      else if (p.kind === 'coin') {
        circ(0, 0, p.size * 0.8, '#facc15');
        bx.strokeStyle = '#b45309'; bx.lineWidth = 2; bx.beginPath(); bx.arc(0, 0, p.size * 0.8, 0, Math.PI * 2); bx.stroke();
        bx.fillStyle = '#92400e'; bx.font = '900 ' + Math.round(p.size) + 'px system-ui, sans-serif';
        bx.textAlign = 'center'; bx.textBaseline = 'middle'; bx.fillText('$', 0, 1);
      } else if (p.kind === 'confetti') bx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      else circ(0, 0, p.size * 0.45, p.color);
      bx.restore();
    }
    bx.globalAlpha = 1;
    // Popups.
    for (var j = bjPops.length - 1; j >= 0; j--) {
      var pop = bjPops[j];
      pop.life -= dt * 1000; pop.y -= 46 * dt;
      if (pop.life <= 0) { bjPops.splice(j, 1); continue; }
      bx.save();
      bx.globalAlpha = Math.max(0, Math.min(1, pop.life / 450));
      bx.font = '900 38px system-ui, sans-serif';
      var pw = bx.measureText(pop.text).width + 44;
      rr(pop.x - pw / 2, pop.y - 32, pw, 64, 20);
      bx.fillStyle = 'rgba(12,8,28,.88)'; bx.fill();
      bx.lineWidth = 3; bx.strokeStyle = pop.color; bx.stroke();
      bx.fillStyle = pop.color; bx.textAlign = 'center'; bx.textBaseline = 'middle';
      bx.fillText(pop.text, pop.x, pop.y + 2);
      bx.restore();
    }
    bx.globalAlpha = 1;
    requestAnimationFrame(bjDraw);
  }
  requestAnimationFrame(bjDraw);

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

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#bj-canvas-wrap', cta: '#bj-cta', accent: '#7c3aed', accent2: '#fbbf24',
  shape: 'star', colors: ['#fbbf24','#a78bfa','#fde68a','#f472b6','#ffffff'],
  grav: 0.14, drift: 0.6, rise: -0.6, heroLabel: '⚖️ DUEL VOTES', prefix: '', suffix: '',
  combo: '🔨 JURY ROAR', scale: [349,440,523,659,698,880,1047,1319], leaderVerb: 'leads the duel',
  labels: { like: 'COMEBACK VOTES', share: '🔁 +1 VOTE', follow: '➕ +2 UNDERDOG',
    giftSmall: '🗳️ +3 VOTES', giftMedium: '🗳️ +10 VOTES', giftLarge: '🔨 +25 JURY BRIBE!' },
  prompts: ['💬 Type ME or JOIN to enter the bracket!', '💬 Rate the contestant 1–10!',
    '💬 Comment A or B to vote in the duel!', '🎁 Big gift = +25 jury bribe 🔨'],
  attract: ['💬 Type ME to enter as a contestant', '⭐ Chat rates each contestant 1–10',
    '⚔️ Top 4 duel — comment A or B to vote', '👑 Winner takes the crown and defends it next game'],
  focal: function (ev) { var t = (ev.text || '').trim().toUpperCase();
    if (t === 'A') return [0.26, 0.5]; if (t === 'B') return [0.74, 0.5]; return [0.5, 0.36]; },
  commentLabel: function (ev) { var t = (ev.text || '').trim().toUpperCase();
    if (t === 'ME' || t === 'JOIN') return '🎤 ENTERED!';
    if (t === 'A' || t === 'B') return '🗳️ VOTE ' + t;
    if (/^(10|[1-9])$/.test(t)) return '⭐ RATED ' + t;
    return null; },
  hero: function (s) { if (s.duel) { var gap = Math.abs(s.duel.votesA - s.duel.votesB);
      return { v: s.duel.votesA + s.duel.votesB, danger: gap <= 2,
        sub: '@' + s.duel.a + ' ' + s.duel.votesA + ' — ' + s.duel.votesB + ' @' + s.duel.b + (gap <= 2 ? ' · TOO CLOSE!' : '') }; }
    return { v: s.contestants.length, danger: false,
      sub: s.stand ? '🎤 On the stand: @' + s.stand : (s.champion ? '👑 Champion: @' + s.champion : 'Waiting for contestants — type ME!') }; },
  leader: function (s) { if (!s.duel || s.duel.votesA === s.duel.votesB) return null;
    return '@' + (s.duel.votesA > s.duel.votesB ? s.duel.a : s.duel.b); },
  tension: function (s) { if (s.duel) { var gap = Math.abs(s.duel.votesA - s.duel.votesB);
      if (gap <= 3 && s.duel.votesA + s.duel.votesB >= 6) return '😱 ' + gap + ' vote' + (gap === 1 ? '' : 's') + ' in it — swing it!';
      if (s.phase === 'final') return '🏆 THE FINAL — every vote counts!'; }
    if (s.phase === 'rating' && s.remainingMs < 6000 && s.stand) return '⭐ Last ratings for @' + s.stand + '!';
    return null; },
  ended: function (p, s) { return p.phase !== 'crowning' && s.phase === 'crowning'; },
  recap: function (s) { return { title: '👑 @' + (s.champion || '—') + ' TAKES THE CROWN!',
    lines: ['🎮 Games completed: ' + s.gamesCompleted,
      '⭐ Contestants rated: ' + s.contestants.length,
      '🗳️ Total votes cast this game: ' + s.totalComments] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

