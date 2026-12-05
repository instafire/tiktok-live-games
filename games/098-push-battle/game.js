/* Push Battle — head-to-head shove match. Viewers comment A or B to
   join a side; every comment, like batch, gift, share and follow
   pushes their champion toward the rival's edge. Shove the other
   champ off the platform to take the round; best of 3 takes the
   match. On-screen prompt: "Comment A or B to push!" */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '098-push-battle',
    // Join keywords stated on the source page: type A or B.
    teamA: { key: 'a', name: 'RED', emoji: '🔴', champ: '🦍' },
    teamB: { key: 'b', name: 'BLUE', emoji: '🔵', champ: '🦏' },
    allowSwitch: false,           // first A/B locks your side per match
    edgeUnits: 32,                // TEST-SHORTENED (real stream: 100) —
                                  // push this far and their champ falls
    roundMs: 25000,               // TEST-SHORTENED (real: 90000)
    recapMs: 2000,                // TEST-SHORTENED (real: 10000 recap)
    matchCeremonyMs: 2600,        // TEST-SHORTENED (real: 20000)
    suddenDeathMs: 8000,          // TEST-SHORTENED (real: 15000)
    roundsToWin: 2,               // best of 3
    // Magnitudes are suggested defaults (not stated on the page).
    commentPush: 1,               // any comment from a joined viewer
    commentCooldownMs: 1200,      // TEST-SHORTENED (real: 2000)
    likesPerPush: 10,             // 10 likes = 1 push unit, batched 1s
    likeCapPerBatch: 5,           // anti like-bot cap; excess carries over
    giftPush: { small: 3, medium: 8, large: 20 },
    sharePush: 5,                 // once per viewer per round
    followPush: 5,                // joins a side with a burst
    decayPerSec: 0.25,            // push meter relaxes toward centre
    // Unjoined/unsided gifters, sharers, followers and likers back
    // the trailing side (and join it, except likers). Flip to 'A'/'B'
    // to always back that side instead. A paid gift never drops.
    autoBackSide: 'trailing',     // 'trailing' | 'A' | 'B'
    autoPushMs: 2500,             // empty room: champs lean alternately
                                  // so rounds resolve (0 = off)
    autoPushCap: 10,              // auto-lean alone never reaches the edge
    calloutAfterMs: 8000,         // TEST-SHORTENED (real: 30000)
    pushersShown: 6,              // per side rail; rest counted as +N
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'push',            // push -> sudden -> roundend -> push …
      pos: 0,                   // + = A shoving B right, - = B shoving A
      round: 1, matchNumber: 1,
      scores: { A: 0, B: 0 },
      matchWins: { A: 0, B: 0 },  // persisted
      sides: {},                // name -> 'A' | 'B'
      viewers: {},
      pushed: { A: {}, B: {} }, // name -> units this round
      power: { A: 0, B: 0 },
      lastActor: { A: null, B: null },
      shareUsed: {}, followUsed: {},
      pendingLikes: { A: 0, B: 0 },
      likeCarryUnits: { A: 0, B: 0 },
      pendingPushes: [],        // pushes banked during round-end
      roundEndsAt: 0, phaseEndsAt: 0, roundStartedAt: Date.now(),
      lastAutoPushAt: 0, autoDir: 1, lastLikeProcessAt: Date.now(),
      roundWinner: null,        // {side, round, how}
      lastEvent: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var boardA = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var boardB = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var powerA = TikLive.progressBar('🔴 A PUSH POWER');
  var powerB = TikLive.progressBar('🔵 B PUSH POWER');
  var giftQueue = TikLive.createQueue({ minGapMs: 200 });
  var $ = function (id) { return document.getElementById(id); };
  $('pb-feed').appendChild(feed.root);
  $('pb-board-a').appendChild(boardA.root);
  $('pb-board-b').appendChild(boardB.root);
  $('pb-power-a').appendChild(powerA.root);
  $('pb-power-b').appendChild(powerB.root);

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function team(side) { return side === 'A' ? SETTINGS.teamA : SETTINGS.teamB; }
  function sideCount(side) {
    return Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === side;
    }).length;
  }
  function rememberViewer(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(ev.viewer.name) };
    return state.viewers[ev.viewer.name];
  }
  function setMoment(t) { $('pb-moment').textContent = t; }
  function setLast(viewer, html) {
    $('pb-last').innerHTML = (viewer ? TikLive.avatarHTML(viewer, 52) : '') +
      '<span>' + html + '</span>';
  }
  function burst(emoji) {
    var fx = $('pb-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'pb-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function trailingSide() {
    if (SETTINGS.autoBackSide === 'A' || SETTINGS.autoBackSide === 'B') {
      return SETTINGS.autoBackSide;
    }
    if (state.pos > 0) return 'B';
    if (state.pos < 0) return 'A';
    return sideCount('A') <= sideCount('B') ? 'A' : 'B';
  }
  function joinSide(ev, side, quiet) {
    rememberViewer(ev);
    var name = ev.viewer.name;
    var previous = state.sides[name];
    if (previous && previous !== side && !SETTINGS.allowSwitch) {
      if (!quiet) feed.push({ viewer: ev.viewer, text: '🔒 locked to team ' +
        previous + ' this match — push for ' + previous + '!' });
      return previous;
    }
    state.sides[name] = side;
    if (!quiet && previous !== side) {
      feed.push({ viewer: ev.viewer, text: team(side).emoji + ' joins team ' + side +
        ' (' + team(side).name + ')!' + (previous ? ' (switched sides)' : '') });
    }
    return side;
  }
  function ensureSide(ev) {
    return state.sides[ev.viewer.name] || joinSide(ev, trailingSide(), true);
  }

  // ------------------------------------------------------------ the push funnel
  function push(side, units, actorViewer, label) {
    if (state.phase === 'roundend') {
      // Banked, never dropped — fires when the next round starts.
      state.pendingPushes.push({ side: side, units: units,
        actor: actorViewer, label: label });
      return 0;
    }
    state.pos += side === 'A' ? units : -units;
    state.power[side] += units;
    if (actorViewer) {
      rememberViewer({ viewer: actorViewer });
      state.pushed[side][actorViewer.name] =
        (state.pushed[side][actorViewer.name] || 0) + units;
      state.lastActor[side] = state.viewers[actorViewer.name];
    }
    state.lastEvent = { actor: actorViewer ? actorViewer.name : 'AI champs',
      side: side, units: units, label: label, pos: Math.round(state.pos * 10) / 10 };
    var champ = $(side === 'A' ? 'pb-champ-a' : 'pb-champ-b');
    champ.classList.remove('lunge-a', 'lunge-b');
    void champ.offsetWidth;
    champ.classList.add(side === 'A' ? 'lunge-a' : 'lunge-b');
    renderAll();
    if (state.phase === 'sudden' && units >= 1) {
      winRound(side, 'sudden');
    } else if (state.pos >= SETTINGS.edgeUnits) {
      winRound('A', 'edge');
    } else if (state.pos <= -SETTINGS.edgeUnits) {
      winRound('B', 'edge');
    }
    return units;
  }

  // ------------------------------------------------------------ round flow
  function topPusher(side) {
    var names = Object.keys(state.pushed[side]).sort(function (a, b) {
      return state.pushed[side][b] - state.pushed[side][a];
    });
    return names.length ? { name: names[0], units: state.pushed[side][names[0]] } : null;
  }
  function winRound(side, how) {
    if (state.phase === 'roundend') return;
    state.phase = 'roundend';
    state.scores[side]++;
    state.roundWinner = { side: side, round: state.round, how: how };
    var matchWon = state.scores[side] >= SETTINGS.roundsToWin;
    if (matchWon) state.matchWins[side]++;
    state.phaseEndsAt = now() + (matchWon ? SETTINGS.matchCeremonyMs : SETTINGS.recapMs);
    var loser = side === 'A' ? 'B' : 'A';
    if (how === 'edge') {
      $(loser === 'A' ? 'pb-champ-a' : 'pb-champ-b').classList.add('falling');
    }
    var hero = topPusher(side);
    var heroViewer = hero && state.viewers[hero.name] ? state.viewers[hero.name] : null;
    $('pb-ceremony-emoji').textContent = matchWon ? '🏆👑🎉' : '🏆💥🎉';
    $('pb-ceremony-title').textContent = team(side).emoji + ' TEAM ' + side +
      (matchWon ? ' WINS THE MATCH!' : ' WINS THE ROUND!');
    $('pb-ceremony-face').innerHTML = heroViewer ? TikLive.avatarHTML(heroViewer, 190) : '';
    var howText = how === 'edge'
      ? team(loser).champ + ' Team ' + loser + '\'s champ was shoved off the edge into the lava!'
      : how === 'sudden'
        ? '⚡ Sudden death — the first shove took it!'
        : '⏰ Buzzer! Team ' + side + ' had more push power when time ran out.';
    $('pb-ceremony-sub').textContent = howText + ' Round ' + state.round +
      ' score — 🔴 A ' + state.scores.A + ' · 🔵 B ' + state.scores.B + '.' +
      (hero ? ' MVP: ' + hero.name + ' (' + hero.units + ' push units).' : '') +
      (matchWon ? ' New battle next — comment A or B to push!' : ' Next round soon!');
    var ranked = Object.keys(state.pushed[side]).sort(function (a, b) {
      return state.pushed[side][b] - state.pushed[side][a];
    }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('pb-ceremony-stand').innerHTML = ranked.map(function (n, i) {
      return '<div class="pb-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="pb-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[n] ? TikLive.avatarHTML(state.viewers[n], 60) : '') +
        '<span class="pb-stand-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="pb-stand-kg">' + team(side).emoji + ' ' +
        state.pushed[side][n] + ' units</span></div>';
    }).join('');
    $('pb-ceremony').classList.remove('hidden');
    setLast(heroViewer, team(side).emoji + ' <b>Team ' + side + '</b> wins round ' +
      state.round + (matchWon ? ' and the MATCH! 🏆' : '!') +
      ' Score 🔴 A ' + state.scores.A + ' · 🔵 B ' + state.scores.B);
    setMoment(team(side).emoji + ' TEAM ' + side + ' TAKES IT!!');
    feed.push({ viewer: heroViewer, text: team(side).emoji + ' Team ' + side +
      ' wins round ' + state.round + (matchWon ? ' and the MATCH!' : '!') });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function nextRound() {
    var matchOver = state.scores.A >= SETTINGS.roundsToWin ||
      state.scores.B >= SETTINGS.roundsToWin;
    var keep = {
      round: matchOver ? 1 : state.round + 1,
      matchNumber: matchOver ? state.matchNumber + 1 : state.matchNumber,
      scores: matchOver ? { A: 0, B: 0 } : state.scores,
      matchWins: state.matchWins, sides: state.sides, viewers: state.viewers,
      roundWinner: state.roundWinner, pendingPushes: state.pendingPushes,
      totals: { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins }
    };
    state = freshState();
    state.round = keep.round;
    state.matchNumber = keep.matchNumber;
    state.scores = keep.scores;
    state.matchWins = keep.matchWins;
    state.sides = keep.sides;
    state.viewers = keep.viewers;
    state.roundWinner = keep.roundWinner;
    state.pendingPushes = keep.pendingPushes;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    state.roundEndsAt = now() + SETTINGS.roundMs;
    $('pb-ceremony').classList.add('hidden');
    $('pb-champ-a').classList.remove('falling');
    $('pb-champ-b').classList.remove('falling');
    setLast(null, '💥 ' + (matchOver ? 'New battle' : 'Round ' + state.round) +
      ' — meters reset. Comment <b>A</b> or <b>B</b> to push!');
    setMoment('💪 Round ' + state.round + ' — 🔴 A ' + state.scores.A +
      ' · 🔵 B ' + state.scores.B + '. Shove them off!');
    feed.push({ viewer: null, text: '💥 Round ' + state.round + ' begins — comment A or B to push!' });
    renderAll(); save();
    var queued = state.pendingPushes.splice(0, state.pendingPushes.length);
    queued.forEach(function (p, idx) {
      setTimeout(function () { push(p.side, p.units, p.actor, p.label); },
        400 + idx * 350);
    });
  }
  function startSuddenDeath() {
    state.phase = 'sudden';
    state.phaseEndsAt = now() + SETTINGS.suddenDeathMs;
    setMoment('⚡ SUDDEN DEATH — first shove wins the round!');
    feed.push({ viewer: null, text: '⚡ Tied at the buzzer — SUDDEN DEATH! First shove wins!' });
    TikLive.audio.beep(1047, 220);
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('pb-count-a').textContent = sideCount('A');
    $('pb-count-b').textContent = sideCount('B');
    var remain = state.phase === 'push' ? state.roundEndsAt - now()
      : state.phaseEndsAt - now();
    var timer = $('pb-timer');
    timer.textContent = fmtClock(remain);
    timer.className = 'pb-hud-v' + (remain < 10000 && state.phase !== 'roundend' ? ' low' : '');
    $('pb-round').textContent = state.round + ' · ' + state.scores.A + '–' + state.scores.B;
    var frac = Math.max(-1, Math.min(1, state.pos / SETTINGS.edgeUnits));
    var markerPct = 50 + frac * 48;
    $('pb-meter-marker').style.left = markerPct + '%';
    var fill = $('pb-meter-fill');
    fill.style.left = Math.min(50, markerPct) + '%';
    fill.style.width = Math.abs(markerPct - 50) + '%';
    var maxPower = Math.max(state.power.A, state.power.B, 40);
    powerA.set(state.power.A, maxPower);
    powerB.set(state.power.B, maxPower);
    var banner = $('pb-banner');
    banner.className = state.phase === 'sudden' ? 'sudden'
      : state.phase === 'roundend' ? 'roundend' : '';
    banner.textContent = state.phase === 'push'
      ? '💥 Comment A or B to push! (' + Math.abs(Math.round(state.pos)) +
        '/' + SETTINGS.edgeUnits + ' to the edge)'
      : state.phase === 'sudden'
        ? '⚡ SUDDEN DEATH — first shove wins! ' + fmtClock(remain)
        : '🏆 ROUND OVER — recap!';
    var a = sideCount('A'), b = sideCount('B');
    var callout = $('pb-callout');
    if (state.phase === 'push' &&
        now() - state.roundStartedAt > SETTINGS.calloutAfterMs &&
        ((a === 0 && b > 0) || (b === 0 && a > 0))) {
      callout.textContent = a === 0
        ? '🔴 Team A needs you — comment A!' : '🔵 Team B needs you — comment B!';
      callout.classList.remove('hidden');
    } else {
      callout.classList.add('hidden');
    }
  }
  function renderArena() {
    var frac = Math.max(-1.15, Math.min(1.15, state.pos / SETTINGS.edgeUnits));
    var clash = 50 + frac * 36; // % across the arena
    $('pb-clash').style.left = clash + '%';
    $('pb-clash').textContent = state.phase === 'roundend' ? '🏆'
      : Math.abs(frac) > 0.75 ? '😱' : '💥';
    $('pb-champ-a').style.left = (clash - 23) + '%';
    $('pb-champ-b').style.left = (clash + 2) + '%';
    document.querySelector('#pb-champ-a .pb-champ-face').innerHTML =
      state.lastActor.A ? TikLive.avatarHTML(state.lastActor.A, 62) : '';
    document.querySelector('#pb-champ-b .pb-champ-face').innerHTML =
      state.lastActor.B ? TikLive.avatarHTML(state.lastActor.B, 62) : '';
    document.querySelector('#pb-champ-a .pb-champ-name').textContent =
      '🔴 A ' + (state.lastActor.A ? state.lastActor.A.name : 'CHAMP');
    document.querySelector('#pb-champ-b .pb-champ-name').textContent =
      '🔵 B ' + (state.lastActor.B ? state.lastActor.B.name : 'CHAMP');
    function rail(side) {
      var members = Object.keys(state.sides).filter(function (n) {
        return state.sides[n] === side;
      }).sort(function (x, y) {
        return (state.pushed[side][y] || 0) - (state.pushed[side][x] || 0);
      });
      var shown = members.slice(0, SETTINGS.pushersShown);
      var html = shown.map(function (n) {
        return '<div class="pb-pusher">' +
          (state.viewers[n] ? TikLive.avatarHTML(state.viewers[n], 38) : '') +
          '<span class="pb-pusher-name">' + TikLive.escapeHtml(n) + '</span>' +
          '<span>' + team(side).champ + '</span></div>';
      }).join('');
      if (members.length > shown.length) {
        html += '<div class="pb-pusher more">+' + (members.length - shown.length) + ' more</div>';
      }
      return html;
    }
    var railA = $('pb-pushers-a'), railB = $('pb-pushers-b');
    railA.innerHTML = rail('A');
    railB.innerHTML = rail('B');
    railA.style.left = Math.max(1, clash - 40) + '%';
    railB.style.left = Math.min(76, clash + 25) + '%';
  }
  function renderBoards() {
    function rows(side) {
      return Object.keys(state.pushed[side]).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: state.pushed[side][n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    boardA.render(rows('A'));
    boardB.render(rows('B'));
  }
  function renderAll() { renderHud(); renderArena(); renderBoards(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, matchNumber: state.matchNumber,
      scores: state.scores, matchWins: state.matchWins,
      roundWinner: state.roundWinner });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.matchWins = saved.matchWins || { A: 0, B: 0 };
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    rememberViewer(ev);
    var text = String(ev.text || '').trim().toLowerCase();
    var m = text.match(/^([ab])\b/);
    var side = null;
    if (m) side = joinSide(ev, m[1].toUpperCase());
    else side = state.sides[ev.viewer.name] || null;
    if (!side) {
      feed.push({ viewer: ev.viewer, text: '💥 comment A or B to push!' });
      setMoment('💥 ' + ev.viewer.name + ' — comment A or B to push!');
      return;
    }
    if (!state.cooldowns.check('push:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      renderAll();
      return;
    }
    push(side, SETTINGS.commentPush, ev.viewer, 'comment');
    setMoment(team(side).emoji + ' ' + ev.viewer.name + ' shoves for team ' + side +
      ' — meter ' + Math.round(state.pos) + '!');
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    rememberViewer(ev);
    var side = state.sides[ev.viewer.name] || trailingSide();
    state.pendingLikes[side] += n;
  });
  function processLikes() {
    ['A', 'B'].forEach(function (side) {
      var units = Math.floor(state.pendingLikes[side] / SETTINGS.likesPerPush) +
        state.likeCarryUnits[side];
      state.pendingLikes[side] = state.pendingLikes[side] % SETTINGS.likesPerPush;
      var applied = Math.min(units, SETTINGS.likeCapPerBatch);
      state.likeCarryUnits[side] = units - applied; // excess carries, never drops
      if (applied > 0) {
        push(side, applied, null, 'likes');
        feed.push({ viewer: null, text: '❤️ likes shove team ' + side +
          ' +' + applied + '!' });
      }
    });
  }
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var side = ensureSide(ev);
    var tier = TikLive.tier(ev.coins);
    var units = SETTINGS.giftPush[tier];
    // Gift shoves queue at most one per 200ms so a flood stays readable.
    giftQueue.push({ run: function () {
      push(side, units, ev.viewer, 'gift-' + tier);
      feed.push({ viewer: ev.viewer, text: '🎁 ' + tier + ' gift — ' +
        team(side).emoji + ' team ' + side + ' shoves +' + units + '!' });
      setLast(state.viewers[ev.viewer.name], '🎁 <b>' +
        TikLive.escapeHtml(ev.viewer.name) + '</b> lunges for ' + team(side).emoji +
        ' <b>team ' + side + '</b> — +' + units + ' push!');
      setMoment(team(side).champ + ' ' + ev.viewer.name + '\'s ' + tier +
        ' gift — team ' + side + ' +' + units + '!');
      if (tier === 'large') {
        var stage = $('stage');
        stage.classList.remove('shake');
        void stage.offsetWidth;
        stage.classList.add('shake');
        TikLive.audio.fanfare();
        burst('💥');
      } else {
        TikLive.audio.thud();
      }
      renderAll(); save();
    } });
  });
  TikLive.on('share', function (ev) {
    rememberViewer(ev);
    if (state.shareUsed[ev.viewer.name]) {
      feed.push({ viewer: ev.viewer, text: '🔁 shared again — burst already used this round!' });
      return;
    }
    state.shareUsed[ev.viewer.name] = true;
    state.totalShares++;
    var side = ensureSide(ev);
    push(side, SETTINGS.sharePush, ev.viewer, 'share');
    feed.push({ viewer: ev.viewer, text: '🔁 shared — ' + team(side).emoji +
      ' team ' + side + ' burst +' + SETTINGS.sharePush + '!' });
    setMoment('🔁 ' + ev.viewer.name + ' shares — team ' + side + ' +' +
      SETTINGS.sharePush + '!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    rememberViewer(ev);
    state.totalFollows++;
    var side = ensureSide(ev);
    if (state.followUsed[ev.viewer.name]) {
      feed.push({ viewer: ev.viewer, text: '➕ followed — already pushing for team ' + side + '!' });
      return;
    }
    state.followUsed[ev.viewer.name] = true;
    push(side, SETTINGS.followPush, ev.viewer, 'follow');
    feed.push({ viewer: ev.viewer, text: '➕ followed and joined ' + team(side).emoji +
      ' team ' + side + ' — burst +' + SETTINGS.followPush + '!' });
    setMoment('➕ ' + ev.viewer.name + ' follows — team ' + side + ' +' +
      SETTINGS.followPush + '!');
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '✨ arrived — comment A or B to push! 💥' });
    burst('✨');
  });

  // Streamer controls: A/B keys or clicking a champ shove that side,
  // R resets the match. Streamer input always pre-empts the auto-lean.
  document.addEventListener('keydown', function (e) {
    var k = String(e.key || '').toLowerCase();
    if (k === 'a') push('A', 1, { name: 'Streamer', photoUrl: '' }, 'streamer');
    if (k === 'b') push('B', 1, { name: 'Streamer', photoUrl: '' }, 'streamer');
    if (k === 'r') resetMatch();
  });
  $('pb-champ-a').addEventListener('click', function () {
    push('A', 1, { name: 'Streamer', photoUrl: '' }, 'streamer');
  });
  $('pb-champ-b').addEventListener('click', function () {
    push('B', 1, { name: 'Streamer', photoUrl: '' }, 'streamer');
  });
  function resetMatch() {
    var matchWins = state.matchWins;
    state = freshState();
    state.matchWins = matchWins;
    state.roundEndsAt = now() + SETTINGS.roundMs;
    $('pb-ceremony').classList.add('hidden');
    $('pb-champ-a').classList.remove('falling');
    $('pb-champ-b').classList.remove('falling');
    setLast(null, '💥 The champions lock horns — comment <b>A</b> or <b>B</b> to push!');
    setMoment('💪 Type A or B — every comment and gift shoves your champion!');
    renderAll();
  }

  // ------------------------------------------------------------ loops
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: meters and timers freeze
      state.roundEndsAt += dt; state.phaseEndsAt += dt;
      state.roundStartedAt += dt; state.lastAutoPushAt += dt;
      state.lastLikeProcessAt += dt;
      return;
    }
    if (t - state.lastLikeProcessAt >= 1000) {
      state.lastLikeProcessAt = t;
      processLikes();
    }
    if (state.phase === 'push') {
      // Decay relaxes the meter toward centre.
      if (state.pos !== 0 && SETTINGS.decayPerSec) {
        var d = SETTINGS.decayPerSec * dt / 1000;
        state.pos = Math.abs(state.pos) <= d ? 0
          : state.pos - Math.sign(state.pos) * d;
      }
      // Empty-room baseline: champs lean alternately so an unattended
      // round still resolves at the buzzer / sudden death. Stops the
      // moment anyone joins; gifts never trigger it.
      if (SETTINGS.autoPushMs && !Object.keys(state.sides).length &&
          t - state.lastAutoPushAt >= SETTINGS.autoPushMs) {
        state.lastAutoPushAt = t;
        var dir = state.autoDir;
        state.autoDir = -state.autoDir;
        if (Math.abs(state.pos + dir) <= SETTINGS.autoPushCap) {
          push(dir > 0 ? 'A' : 'B', 1, null, 'auto-lean');
          setMoment('💪 The champs lean on their own — comment A or B to push!');
        }
      }
      if (t >= state.roundEndsAt) {
        if (Math.abs(state.pos) >= 1) winRound(state.pos > 0 ? 'A' : 'B', 'buzzer');
        else startSuddenDeath();
        return;
      }
    } else if (state.phase === 'sudden') {
      if (SETTINGS.autoPushMs && !Object.keys(state.sides).length &&
          t - state.lastAutoPushAt >= SETTINGS.autoPushMs) {
        state.lastAutoPushAt = t;
        push(state.autoDir > 0 ? 'A' : 'B', 1, null, 'auto-lean');
        return;
      }
      if (t >= state.phaseEndsAt) {
        if (state.pos !== 0) winRound(state.pos > 0 ? 'A' : 'B', 'sudden');
        else { // still deadlocked: extend sudden death
          state.phaseEndsAt = t + SETTINGS.suddenDeathMs;
          feed.push({ viewer: null, text: '⚡ Still deadlocked — sudden death continues!' });
        }
        return;
      }
    } else if (state.phase === 'roundend' && t >= state.phaseEndsAt) {
      nextRound();
      return;
    }
    renderHud();
    renderArena();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  state.roundEndsAt = now() + SETTINGS.roundMs;
  renderAll();
  feed.push({ viewer: null, text: '💥 Welcome to Push Battle! Comment A or B to push!' });


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var pbC = $('pb-canvas'), pbX = pbC.getContext('2d');
  var PBW = 1032, PBH = 960, pbT0 = Date.now();
  var pbParts = [], pbFloats = [], pbRings = [], pbPrev = null, pbImgs = {};
  var pbDisp = 0, pbLungeA = 0, pbLungeB = 0, pbFallT = 0, pbShake = 0, pbLastMs = 0, pbDt = 0.016;
  var pbStars = [], pbClouds = [], pbEmbers = [];
  for (var psi = 0; psi < 90; psi++) pbStars.push({ x: (psi * 167) % 1032, y: (psi * 89) % 380, r: 1.3 + (psi % 3), ph: psi * 0.8 });
  for (var pci = 0; pci < 6; pci++) pbClouds.push({ x: (pci * 211) % 1150 - 60, y: 96 + (pci * 53) % 150, s: 0.6 + (pci % 3) * 0.3, v: 5 + (pci % 3) * 3 });
  for (var pei = 0; pei < 42; pei++) pbEmbers.push({ x: (pei * 137) % 1032, y: (pei * 211) % 960, v: 22 + (pei % 5) * 9, ph: pei * 1.3, s: 2 + (pei % 3) * 1.6 });
  var PB_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var PB_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  function pbHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function pbRR(x, y, w, h, r) { pbX.beginPath(); pbX.moveTo(x + r, y); pbX.arcTo(x + w, y, x + w, y + h, r); pbX.arcTo(x + w, y + h, x, y + h, r); pbX.arcTo(x, y + h, x, y, r); pbX.arcTo(x, y, x + w, y, r); pbX.closePath(); }
  function pbCirc(x, y, r, c) { pbX.fillStyle = c; pbX.beginPath(); pbX.arc(x, y, r, 0, 7); pbX.fill(); }
  function pbEll(x, y, rx, ry, c, rot) { pbX.fillStyle = c; pbX.beginPath(); pbX.ellipse(x, y, rx, ry, rot || 0, 0, 7); pbX.fill(); }
  function pbLine(x1, y1, x2, y2, c, w) { pbX.strokeStyle = c; pbX.lineWidth = w; pbX.lineCap = 'round'; pbX.beginPath(); pbX.moveTo(x1, y1); pbX.lineTo(x2, y2); pbX.stroke(); }
  function pbPoly(pts, c) { pbX.fillStyle = c; pbX.beginPath(); pbX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) pbX.lineTo(pts[i][0], pts[i][1]); pbX.closePath(); pbX.fill(); }
  function pbShade(hex, f) { var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    return 'rgb(' + Math.min(255, Math.round(((n >> 16) & 255) * f)) + ',' + Math.min(255, Math.round(((n >> 8) & 255) * f)) + ',' + Math.min(255, Math.round((n & 255) * f)) + ')'; }
  function pbSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) pbParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10, life: 1, decay: 0.009 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, rect: Math.random() < 0.45 });
    if (pbParts.length > 620) pbParts.splice(0, pbParts.length - 620);
  }
  function pbDrawParts() {
    for (var i = pbParts.length - 1; i >= 0; i--) { var p = pbParts[i];
      p.x += p.vx * pbDt; p.y += p.vy * pbDt; p.vy += p.g * pbDt; p.rot += p.vr * pbDt * 60; p.life -= p.decay * pbDt * 60;
      if (p.life <= 0) { pbParts.splice(i, 1); continue; }
      pbX.save(); pbX.globalAlpha = Math.min(1, p.life * 1.6); pbX.translate(p.x, p.y); pbX.rotate(p.rot); pbX.fillStyle = p.c;
      if (p.rect) pbX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      else { pbX.beginPath(); pbX.arc(0, 0, p.s / 2, 0, 7); pbX.fill(); }
      pbX.restore(); }
    pbX.globalAlpha = 1;
  }
  function pbFloat(x, y, text, color, size) { pbFloats.push({ x: x, y: y, text: text, color: color, size: size || 40, life: 1 }); if (pbFloats.length > 3) pbFloats.splice(0, pbFloats.length - 3); }
  function pbDrawFloats() {
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    for (var i = pbFloats.length - 1; i >= 0; i--) { var f = pbFloats[i];
      f.y -= 69 * pbDt; f.life -= 0.9 * pbDt;
      if (f.life <= 0) { pbFloats.splice(i, 1); continue; }
      pbX.save(); pbX.globalAlpha = Math.min(1, f.life * 1.8);
      pbX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      pbX.lineWidth = 8; pbX.strokeStyle = 'rgba(40,10,2,.92)'; pbX.strokeText(f.text, f.x, f.y);
      pbX.fillStyle = f.color; pbX.fillText(f.text, f.x, f.y); pbX.restore(); }
    pbX.globalAlpha = 1;
  }
  function pbPhoto(url) { if (!url) return null;
    if (!pbImgs[url]) { var im = new Image(); im.src = url; pbImgs[url] = im; }
    var i2 = pbImgs[url]; return (i2.complete && i2.naturalWidth) ? i2 : null; }
  function pbAvatar(x, y, r, viewer, ring) {
    var img = viewer ? pbPhoto(viewer.photoUrl) : null;
    pbCirc(x, y, r + 3.5, ring || '#fde047');
    if (img) { pbX.save(); pbX.beginPath(); pbX.arc(x, y, r, 0, 7); pbX.clip(); pbX.drawImage(img, x - r, y - r, r * 2, r * 2); pbX.restore(); }
    else { pbCirc(x, y, r, viewer && viewer.color ? viewer.color : '#78716c');
      pbX.fillStyle = '#fff'; pbX.font = '900 ' + Math.round(r * 1.05) + 'px system-ui, sans-serif';
      pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.fillText(viewer ? String(viewer.name).charAt(0).toUpperCase() : '?', x, y + 1); }
  }
  function pbPill(cx, cy, text, font, bg, fg, border) {
    pbX.font = font; var w = pbX.measureText(text).width + 32;
    pbRR(cx - w / 2, cy - 19, w, 38, 19); pbX.fillStyle = bg; pbX.fill();
    if (border) { pbX.strokeStyle = border; pbX.lineWidth = 3.5; pbX.stroke(); }
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle'; pbX.fillStyle = fg; pbX.fillText(text, cx, cy + 1);
    return w;
  }
  function pbStar(x, y, r, c, rot) {
    pbX.save(); pbX.translate(x, y); pbX.rotate(rot || 0); pbX.fillStyle = c; pbX.beginPath();
    for (var i = 0; i < 16; i++) { var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / 8;
      if (i === 0) pbX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else pbX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    pbX.closePath(); pbX.fill(); pbX.restore();
  }
  function pbFace(x, y, r, skin, mood, t, seed) {
    pbCirc(x - r, y + r * 0.1, r * 0.24, skin); pbCirc(x + r, y + r * 0.1, r * 0.24, skin);
    pbCirc(x, y, r, skin);
    pbEll(x - r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.5)');
    pbEll(x + r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.5)');
    var blink = ((t + seed * 0.37) % 3.1) < 0.12;
    if (mood === 'cheer' || blink) {
      pbX.strokeStyle = '#1f2937'; pbX.lineWidth = Math.max(2.4, r * 0.11); pbX.lineCap = 'round';
      [-1, 1].forEach(function (s) { pbX.beginPath(); pbX.arc(x + s * r * 0.38, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); pbX.stroke(); });
    } else if (mood === 'scared') {
      [-1, 1].forEach(function (s) { pbCirc(x + s * r * 0.38, y - r * 0.14, r * 0.21, '#fff'); pbCirc(x + s * r * 0.38, y - r * 0.1, r * 0.09, '#1f2937'); });
      pbLine(x - r * 0.58, y - r * 0.5, x - r * 0.18, y - r * 0.38, '#1f2937', Math.max(2.6, r * 0.12));
      pbLine(x + r * 0.58, y - r * 0.5, x + r * 0.18, y - r * 0.38, '#1f2937', Math.max(2.6, r * 0.12));
    } else {
      pbCirc(x - r * 0.38, y - r * 0.12, r * 0.13, '#1f2937'); pbCirc(x + r * 0.38, y - r * 0.12, r * 0.13, '#1f2937');
      pbCirc(x - r * 0.34, y - r * 0.17, r * 0.045, '#fff'); pbCirc(x + r * 0.42, y - r * 0.17, r * 0.045, '#fff');
      pbLine(x - r * 0.58, y - r * 0.44, x - r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
      pbLine(x + r * 0.58, y - r * 0.44, x + r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
    }
    pbEll(x, y + r * 0.14, r * 0.1, r * 0.14, pbShade(skin, 0.86));
    pbX.strokeStyle = '#7c2d12'; pbX.lineWidth = Math.max(2.4, r * 0.11); pbX.lineCap = 'round';
    if (mood === 'cheer') {
      pbX.fillStyle = '#7c2d12'; pbX.beginPath(); pbX.arc(x, y + r * 0.34, r * 0.34, 0.08 * Math.PI, 0.92 * Math.PI); pbX.closePath(); pbX.fill();
      pbEll(x, y + r * 0.56, r * 0.18, r * 0.1, '#f472b6');
      pbX.fillStyle = '#fff'; pbX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'scared') { pbEll(x, y + r * 0.52, r * 0.2, r * 0.26, '#7c2d12'); }
    else {
      pbRR(x - r * 0.3, y + r * 0.36, r * 0.6, r * 0.24, r * 0.08); pbX.fillStyle = '#fff'; pbX.fill();
      pbX.strokeStyle = '#7c2d12'; pbX.lineWidth = Math.max(2, r * 0.08); pbX.stroke();
      pbLine(x - r * 0.1, y + r * 0.36, x - r * 0.1, y + r * 0.6, '#d6d3d1', 2.4);
      pbLine(x + r * 0.1, y + r * 0.36, x + r * 0.1, y + r * 0.6, '#d6d3d1', 2.4);
    }
  }
  function pbHair(x, y, r, hair, seed) {
    var style = seed % 4; pbX.fillStyle = hair;
    if (style === 0) { pbX.beginPath(); pbX.arc(x, y - r * 0.16, r * 1.02, Math.PI * 0.95, Math.PI * 2.05); pbX.closePath(); pbX.fill(); }
    else if (style === 1) { for (var i = -2; i <= 2; i++) pbCirc(x + i * r * 0.42, y - r * (0.78 - Math.abs(i) * 0.1), r * 0.4, hair); }
    else if (style === 2) { pbX.beginPath(); pbX.arc(x, y - r * 0.2, r * 1.04, Math.PI * 0.9, Math.PI * 2.1); pbX.closePath(); pbX.fill();
      pbEll(x - r * 1.02, y + r * 0.35, r * 0.3, r * 0.72, hair); pbEll(x + r * 1.02, y + r * 0.35, r * 0.3, r * 0.72, hair); }
    else { pbPoly([[x - r, y - r * 0.35], [x - r * 0.3, y - r * 1.45], [x + r * 0.15, y - r * 0.8], [x + r * 0.55, y - r * 1.3], [x + r, y - r * 0.35]], hair); }
  }
  function pbPusher(x, y, s, viewer, side, t, mood) {
    var h = pbHash(viewer.name);
    var skin = PB_SKINS[h % PB_SKINS.length], hair = PB_HAIR[(h >> 3) % PB_HAIR.length];
    var shirt = side === 'A' ? '#dc2626' : '#2563eb';
    var dir = side === 'A' ? 1 : -1;
    var strain = Math.sin(t * 6 + h) * 3 * s;
    var bx = x + dir * strain;
    pbEll(x, y + 4, 34 * s, 8 * s, 'rgba(0,0,0,.3)');
    pbLine(bx - 8 * s, y - 46 * s, bx - dir * 24 * s, y - 4 * s, '#334155', 15 * s);
    pbLine(bx + 10 * s, y - 46 * s, bx + dir * 20 * s, y - 4 * s, '#1e293b', 15 * s);
    pbEll(bx - dir * 28 * s, y - 2 * s, 13 * s, 6 * s, '#f8fafc');
    pbEll(bx + dir * 24 * s, y - 2 * s, 13 * s, 6 * s, '#f8fafc');
    pbX.save(); pbX.translate(bx, y - 46 * s); pbX.rotate(dir * 0.24);
    pbRR(-24 * s, -58 * s, 48 * s, 62 * s, 14 * s); pbX.fillStyle = shirt; pbX.fill();
    pbX.fillStyle = 'rgba(255,255,255,.9)'; pbX.font = '900 ' + Math.round(30 * s) + 'px system-ui, sans-serif';
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle'; pbX.fillText(side, 0, -28 * s);
    pbX.fillStyle = 'rgba(0,0,0,.22)'; pbX.fillRect(-24 * s, -12 * s, 48 * s, 9 * s);
    pbX.restore();
    var ay = y - 92 * s + Math.sin(t * 6 + h) * 2.5 * s;
    pbLine(bx + dir * 12 * s, y - 96 * s, bx + dir * 52 * s, ay, shirt, 14 * s);
    pbLine(bx + dir * 8 * s, y - 80 * s, bx + dir * 48 * s, ay + 16 * s, pbShade(shirt, 0.8), 13 * s);
    pbCirc(bx + dir * 55 * s, ay, 9 * s, skin);
    pbCirc(bx + dir * 51 * s, ay + 16 * s, 8.5 * s, skin);
    var hx = bx + dir * 14 * s, hy = y - 128 * s;
    pbFace(hx, hy, 23 * s, skin, mood, t, h % 7);
    pbHair(hx, hy, 23 * s, hair, h);
    pbX.strokeStyle = shirt; pbX.lineWidth = 8 * s;
    pbX.beginPath(); pbX.arc(hx, hy - 4 * s, 23 * s, Math.PI * 1.08, Math.PI * 1.92); pbX.stroke();
    pbLine(hx - dir * 22 * s, hy - 12 * s, hx - dir * 38 * s, hy + 4 * s + Math.sin(t * 7 + h) * 4 * s, shirt, 6 * s);
    if (mood === 'push' && ((t * 1.4 + h * 0.13) % 1) < 0.4) {
      pbEll(hx + dir * 26 * s, hy - 16 * s, 4 * s, 6.5 * s, 'rgba(125,211,252,.95)', 0.4);
    }
  }
  function pbGorilla(x, y, t, mood, lean, lunge) {
    var breathe = Math.sin(t * 2.6) * 4;
    var hop = mood === 'cheer' ? Math.abs(Math.sin(t * 7)) * 26 : 0;
    var by = y - hop;
    pbEll(x, y + 8, 118, 20, 'rgba(0,0,0,.38)');
    pbX.save(); pbX.translate(x, by); pbX.rotate(lean);
    var fur = '#44403c', furD = '#292524', skinG = '#a8a29e';
    pbLine(-52, -96, -84, -14, furD, 52); pbLine(38, -96, 74, -14, fur, 54);
    pbEll(-92, -8, 34, 15, furD); pbEll(84, -8, 36, 15, fur);
    [-104, -88, -72].forEach(function (tx) { pbCirc(tx, -14, 8, skinG); });
    [68, 86, 104].forEach(function (tx) { pbCirc(tx, -14, 8.5, skinG); });
    pbRR(-86, -150, 168, 66, 26); pbX.fillStyle = '#b91c1c'; pbX.fill();
    pbX.fillStyle = '#f8fafc'; pbX.fillRect(-86, -150, 168, 13);
    pbX.fillStyle = '#fbbf24'; pbX.fillRect(-86, -96, 168, 9);
    pbX.fillStyle = '#fff'; pbX.font = '900 34px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText('A', 0, -104);
    var tg = pbX.createRadialGradient(-24, -268 + breathe, 30, 0, -212, 168);
    tg.addColorStop(0, '#57534e'); tg.addColorStop(0.65, fur); tg.addColorStop(1, furD);
    pbEll(0, -218 + breathe * 0.4, 100, 102, tg);
    pbEll(-40, -256 + breathe, 42, 34, '#6b6660'); pbEll(42, -256 + breathe, 42, 34, '#6b6660');
    pbEll(-40, -246 + breathe, 27, 20, '#8a8580'); pbEll(42, -246 + breathe, 27, 20, '#8a8580');
    pbEll(2, -176 + breathe * 0.5, 50, 38, '#6b6660');
    pbLine(2, -196 + breathe * 0.5, 2, -146, 'rgba(41,37,36,.55)', 5);
    for (var i = 0; i < 9; i++) { var a = -2.6 + i * 0.34;
      pbLine(Math.cos(a) * 96, -212 + Math.sin(a) * 104, Math.cos(a) * 116, -212 + Math.sin(a) * 124, furD, 9); }
    if (mood === 'cheer') {
      pbLine(-88, -268, -152, -368 + Math.sin(t * 7) * 14, furD, 46);
      pbCirc(-156, -376 + Math.sin(t * 7) * 14, 27, furD);
      [-14, 0, 14].forEach(function (o) { pbCirc(-156 + o, -392 + Math.sin(t * 7) * 14, 9, skinG); });
    } else {
      pbLine(-88, -262, -128, -128, furD, 48);
      pbLine(-128, -128, -116, -22, furD, 42);
      pbEll(-112, -14, 30, 17, furD);
      [-128, -110, -92].forEach(function (tx) { pbCirc(tx, -20, 9, skinG); });
    }
    var shove = lunge * 34 + Math.sin(t * 5.2) * 5;
    if (mood === 'cheer') {
      pbLine(88, -268, 154, -372 - Math.cos(t * 7) * 14, fur, 48);
      pbCirc(158, -380 - Math.cos(t * 7) * 14, 28, fur);
      [-14, 0, 14].forEach(function (o) { pbCirc(158 + o, -396 - Math.cos(t * 7) * 14, 9.5, skinG); });
    } else if (mood === 'dizzy') {
      pbLine(88, -262, 140, -180 + Math.sin(t * 9) * 22, fur, 46);
      pbCirc(146, -172 + Math.sin(t * 9) * 22, 26, fur);
    } else {
      pbLine(84, -264, 142 + shove, -232, fur, 50);
      pbLine(142 + shove, -232, 176 + shove, -196, fur, 44);
      pbCirc(182 + shove, -192, 29, fur);
      [-16, 0, 16].forEach(function (o) { pbCirc(196 + shove, -192 + o, 10, skinG); });
      pbLine(150 + shove, -220, 162 + shove, -204, '#dc2626', 17);
    }
    var hx = 26, hy = -348 + breathe;
    pbCirc(hx - 52, hy - 6, 19, furD); pbCirc(hx + 54, hy - 6, 19, furD);
    pbCirc(hx - 52, hy - 6, 9, skinG); pbCirc(hx + 54, hy - 6, 9, skinG);
    pbEll(hx, hy, 62, 58, fur);
    pbEll(hx, hy - 34, 40, 26, furD);
    pbEll(hx + 8, hy + 16, 44, 38, skinG);
    pbEll(hx + 10, hy + 34, 34, 22, '#d6d3d1');
    pbEll(hx - 2, hy + 26, 8, 6, '#57534e'); pbEll(hx + 24, hy + 26, 8, 6, '#57534e');
    pbRR(hx - 40, hy - 30, 88, 20, 10); pbX.fillStyle = furD; pbX.fill();
    if (mood === 'dizzy') {
      [-18, 26].forEach(function (o) { var ex = hx + o, ey = hy - 2;
        pbLine(ex - 9, ey - 9, ex + 9, ey + 9, '#1c1917', 5); pbLine(ex + 9, ey - 9, ex - 9, ey + 9, '#1c1917', 5); });
    } else if (mood === 'cheer') {
      pbX.strokeStyle = '#1c1917'; pbX.lineWidth = 5.5; pbX.lineCap = 'round';
      [-18, 26].forEach(function (o) { pbX.beginPath(); pbX.arc(hx + o, hy + 2, 11, Math.PI * 1.1, Math.PI * 1.9); pbX.stroke(); });
    } else if (mood === 'scared') {
      [-18, 26].forEach(function (o) { pbCirc(hx + o, hy - 2, 12, '#fff'); pbCirc(hx + o - 3, hy - 2, 5.5, '#1c1917'); });
    } else {
      [-18, 26].forEach(function (o) { pbCirc(hx + o, hy - 2, 8.5, '#1c1917'); pbCirc(hx + o + 3, hy - 5, 2.8, '#fff'); });
      pbLine(hx - 38, hy - 20, hx - 4, hy - 10, '#1c1917', 7);
      pbLine(hx + 48, hy - 20, hx + 14, hy - 10, '#1c1917', 7);
    }
    if (mood === 'cheer') {
      pbX.fillStyle = '#450a0a'; pbX.beginPath(); pbX.arc(hx + 10, hy + 38, 24, 0.05 * Math.PI, 0.95 * Math.PI); pbX.closePath(); pbX.fill();
      pbX.fillStyle = '#fff'; pbX.fillRect(hx - 10, hy + 38, 40, 9);
      pbEll(hx + 10, hy + 56, 13, 7, '#f472b6');
    } else if (mood === 'scared' || mood === 'dizzy') {
      pbEll(hx + 10, hy + 46, 13, 16, '#450a0a');
    } else {
      pbRR(hx - 16, hy + 38, 52, 17, 7); pbX.fillStyle = '#fff'; pbX.fill();
      pbX.strokeStyle = '#57534e'; pbX.lineWidth = 3; pbX.stroke();
      pbPoly([[hx - 12, hy + 55], [hx - 4, hy + 55], [hx - 8, hy + 68]], '#fff');
      pbPoly([[hx + 24, hy + 55], [hx + 32, hy + 55], [hx + 28, hy + 68]], '#fff');
      pbLine(hx + 2, hy + 38, hx + 2, hy + 55, '#d6d3d1', 3);
      pbLine(hx + 18, hy + 38, hx + 18, hy + 55, '#d6d3d1', 3);
    }
    pbX.strokeStyle = '#dc2626'; pbX.lineWidth = 17;
    pbX.beginPath(); pbX.arc(hx, hy - 16, 60, Math.PI * 1.12, Math.PI * 1.88); pbX.stroke();
    pbCirc(hx + 4, hy - 74, 11, '#f8fafc');
    pbX.fillStyle = '#dc2626'; pbX.font = '900 15px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText('A', hx + 4, hy - 73);
    var flut = Math.sin(t * 8) * 9;
    pbLine(hx - 56, hy - 44, hx - 96, hy - 30 + flut, '#dc2626', 11);
    pbLine(hx - 54, hy - 32, hx - 88, hy - 6 - flut, '#b91c1c', 10);
    pbX.restore();
    if (mood === 'push' && ((t * 1.6) % 1) < 0.45) {
      pbEll(x + 96, by - 392, 6, 9, 'rgba(125,211,252,.95)', 0.4);
      pbEll(x - 40, by - 404, 5, 8, 'rgba(125,211,252,.9)', -0.4);
    }
  }
  function pbRhino(x, y, t, mood, lean, lunge) {
    var breathe = Math.sin(t * 2.3 + 2) * 3.5;
    var hop = mood === 'cheer' ? Math.abs(Math.sin(t * 7 + 1)) * 22 : 0;
    var by = y - hop;
    var stamp = mood === 'push' ? Math.max(0, Math.sin(t * 7)) * 10 : 0;
    pbEll(x, y + 8, 132, 20, 'rgba(0,0,0,.38)');
    pbX.save(); pbX.translate(x, by); pbX.rotate(lean);
    var hide = '#7d8fa3', hideD = '#5b6b7d', hideL = '#a7b8c9';
    var tw = Math.sin(t * 6) * 12;
    pbLine(118, -238, 152, -168 + tw, hideD, 13);
    pbEll(154, -156 + tw, 11, 20, '#334155');
    pbLine(78, -110, 88, -16, hideD, 46); pbLine(34, -110, 30, -16, hide, 48);
    pbLine(-52, -110, -60, -16 - stamp, hide, 50); pbLine(-96, -110, -104, -16, hideD, 46);
    [[88, -10], [30, -10], [-60, -10 - stamp], [-104, -10]].forEach(function (f) {
      pbEll(f[0] - 4, f[1], 27, 14, '#475569');
      [-16, 0, 16].forEach(function (o) { pbEll(f[0] - 4 + o, f[1] + 6, 8, 6, '#e2e8f0'); });
    });
    var bg = pbX.createRadialGradient(-30, -292 + breathe, 36, 6, -226, 190);
    bg.addColorStop(0, hideL); bg.addColorStop(0.6, hide); bg.addColorStop(1, hideD);
    pbEll(6, -226 + breathe * 0.4, 138, 104, bg);
    pbEll(16, -182 + breathe * 0.5, 104, 62, hideL);
    pbX.strokeStyle = 'rgba(51,65,85,.5)'; pbX.lineWidth = 5; pbX.lineCap = 'round';
    [-70, -18, 40].forEach(function (o) { pbX.beginPath(); pbX.arc(o, -232, 84, -0.9, 0.9); pbX.stroke(); });
    [[-40, -288], [30, -306], [76, -262], [-88, -244]].forEach(function (s2) { pbEll(s2[0], s2[1], 15, 10, 'rgba(91,107,125,.55)'); });
    pbEll(-78, -306 + breathe, 58, 44, hide);
    pbX.beginPath(); pbX.moveTo(44, -204); pbX.quadraticCurveTo(112, -222, 136, -168);
    pbX.quadraticCurveTo(142, -122, 118, -104); pbX.lineTo(52, -104);
    pbX.quadraticCurveTo(36, -156, 44, -204); pbX.closePath(); pbX.fillStyle = '#1d4ed8'; pbX.fill();
    pbX.strokeStyle = '#f8fafc'; pbX.lineWidth = 9; pbX.beginPath();
    pbX.moveTo(46, -200); pbX.quadraticCurveTo(110, -218, 134, -168); pbX.stroke();
    pbX.strokeStyle = '#38bdf8'; pbX.lineWidth = 8; pbX.beginPath();
    pbX.moveTo(52, -112); pbX.lineTo(120, -112); pbX.stroke();
    pbX.fillStyle = '#fff'; pbX.font = '900 38px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText('B', 92, -152);
    var shove = lunge * 30 + Math.sin(t * 5.2 + 1) * 5;
    var hx = -148 - (mood === 'push' ? shove * 0.5 : 0), hy = -252 + breathe + (mood === 'cheer' ? -34 : 0);
    pbEll(hx + 52, hy - 58, 15, 26, hideD, 0.5); pbEll(hx + 52, hy - 58, 8, 16, '#f9a8d4', 0.5);
    pbEll(hx + 22, hy - 68, 14, 24, hide, 0.25); pbEll(hx + 22, hy - 68, 7, 14, '#f9a8d4', 0.25);
    pbEll(hx + 16, hy - 6, 62, 56, hide);
    pbEll(hx - 34, hy + 22, 52, 40, hideL);
    pbEll(hx - 62, hy + 34, 30, 26, hide);
    pbEll(hx - 74, hy + 26, 9, 7, '#334155');
    if (mood === 'push' && ((t * 1.3) % 1) < 0.5) {
      pbEll(hx - 104, hy + 34, 15, 10, 'rgba(226,232,240,.75)');
      pbEll(hx - 128, hy + 26, 20, 13, 'rgba(226,232,240,.5)');
    }
    var hg = pbX.createLinearGradient(hx - 60, hy - 110, hx - 30, hy);
    hg.addColorStop(0, '#f8fafc'); hg.addColorStop(1, '#94a3b8');
    pbPoly([[hx - 70, hy - 2], [hx - 30, hy - 10], [hx - 62, hy - 136]], hg);
    pbLine(hx - 60, hy - 44, hx - 40, hy - 42, 'rgba(100,116,139,.7)', 3.5);
    pbLine(hx - 59, hy - 76, hx - 46, hy - 74, 'rgba(100,116,139,.7)', 3.5);
    pbPoly([[hx - 14, hy - 34], [hx + 12, hy - 36], [hx - 6, hy - 92]], hg);
    if (mood === 'dizzy') {
      pbLine(hx + 8, hy - 26, hx + 26, hy - 8, '#1e293b', 5);
      pbLine(hx + 26, hy - 26, hx + 8, hy - 8, '#1e293b', 5);
    } else if (mood === 'cheer') {
      pbX.strokeStyle = '#1e293b'; pbX.lineWidth = 5.5; pbX.lineCap = 'round';
      pbX.beginPath(); pbX.arc(hx + 17, hy - 12, 11, Math.PI * 1.1, Math.PI * 1.9); pbX.stroke();
    } else if (mood === 'scared') {
      pbCirc(hx + 17, hy - 17, 13, '#fff'); pbCirc(hx + 21, hy - 17, 6, '#1e293b');
    } else {
      pbCirc(hx + 17, hy - 17, 9, '#1e293b'); pbCirc(hx + 14, hy - 20, 3, '#fff');
      pbLine(hx - 2, hy - 38, hx + 34, hy - 28, '#334155', 8);
    }
    if (mood === 'cheer') {
      pbX.fillStyle = '#450a0a'; pbX.beginPath(); pbX.arc(hx - 44, hy + 44, 20, 0.05 * Math.PI, 0.95 * Math.PI); pbX.closePath(); pbX.fill();
      pbX.fillStyle = '#fff'; pbX.fillRect(hx - 60, hy + 44, 32, 8);
    } else if (mood === 'scared' || mood === 'dizzy') pbEll(hx - 46, hy + 52, 12, 15, '#450a0a');
    else {
      pbRR(hx - 66, hy + 42, 44, 15, 7); pbX.fillStyle = '#fff'; pbX.fill();
      pbX.strokeStyle = '#64748b'; pbX.lineWidth = 3; pbX.stroke();
      pbLine(hx - 50, hy + 42, hx - 50, hy + 57, '#cbd5e1', 3);
      pbLine(hx - 36, hy + 42, hx - 36, hy + 57, '#cbd5e1', 3);
    }
    pbX.strokeStyle = '#2563eb'; pbX.lineWidth = 16;
    pbX.beginPath(); pbX.arc(hx + 18, hy - 26, 56, Math.PI * 1.24, Math.PI * 1.82); pbX.stroke();
    pbCirc(hx + 14, hy - 78, 11, '#f8fafc');
    pbX.fillStyle = '#2563eb'; pbX.font = '900 15px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText('B', hx + 14, hy - 77);
    var flut = Math.sin(t * 8 + 2) * 9;
    pbLine(hx + 66, hy - 52, hx + 112, hy - 38 + flut, '#2563eb', 11);
    pbLine(hx + 68, hy - 38, hx + 106, hy - 12 - flut, '#1d4ed8', 10);
    pbX.restore();
    if (mood === 'push' && ((t * 1.6 + 0.5) % 1) < 0.45) {
      pbEll(x - 60, by - 398, 6, 9, 'rgba(125,211,252,.95)', -0.4);
    }
  }
  function pbVolcano(x, y, s, t, seed) {
    pbPoly([[x - 190 * s, y], [x - 44 * s, y - 252 * s], [x + 44 * s, y - 252 * s], [x + 190 * s, y]], '#3b2f4a');
    pbPoly([[x - 44 * s, y - 252 * s], [x + 44 * s, y - 252 * s], [x + 66 * s, y - 206 * s], [x - 66 * s, y - 206 * s]], '#57436b');
    pbEll(x, y - 252 * s, 46 * s, 13 * s, '#f97316');
    pbEll(x, y - 254 * s, 28 * s, 8 * s, '#facc15');
    for (var i = -1; i <= 1; i++) {
      pbX.strokeStyle = i === 0 ? '#f97316' : 'rgba(234,88,12,.8)'; pbX.lineWidth = (i === 0 ? 13 : 8) * s; pbX.lineCap = 'round';
      pbX.beginPath(); pbX.moveTo(x + i * 26 * s, y - 244 * s);
      pbX.quadraticCurveTo(x + i * 62 * s, y - 150 * s, x + i * 92 * s, y - 26 * s); pbX.stroke();
    }
    for (var p = 0; p < 4; p++) { var ph = (t * 0.14 + p * 0.27 + seed) % 1;
      pbEll(x + Math.sin(ph * 9 + seed) * 26 * s + ph * 60 * s, y - 268 * s - ph * 130 * s,
        (20 + ph * 44) * s, (14 + ph * 28) * s, 'rgba(148,163,184,' + (0.5 - ph * 0.42) + ')'); }
    if (Math.random() < 0.1) pbSpawn(x, y - 258 * s, 1, ['#f97316', '#facc15'], 90, 130, 8, 300);
  }
  function pbCrowd(x, y, side, t, count) {
    pbPoly([[x - 126, y + 66], [x - 112, y], [x + 112, y], [x + 126, y + 66]], '#292524');
    pbPoly([[x - 112, y], [x + 112, y], [x + 118, y + 22], [x - 118, y + 22]], '#44403c');
    var shirt = side === 'A' ? '#dc2626' : '#2563eb';
    for (var i = 0; i < count; i++) {
      var cx = x - 78 + i * 39, bounce = Math.abs(Math.sin(t * 4.4 + i * 1.3 + (side === 'B' ? 2 : 0))) * 9;
      var cy = y - 2 - bounce, h = pbHash(side + 'crowd' + i);
      pbRR(cx - 15, cy - 34, 30, 36, 9); pbX.fillStyle = i % 3 === 2 ? '#f8fafc' : shirt; pbX.fill();
      pbFace(cx, cy - 48, 15, PB_SKINS[h % PB_SKINS.length], 'cheer', t, i);
      pbHair(cx, cy - 48, 15, PB_HAIR[(h >> 3) % PB_HAIR.length], h);
      var wave = Math.sin(t * 7 + i * 2) * 8;
      pbLine(cx - 14, cy - 28, cx - 28, cy - 52 + wave, i % 3 === 2 ? '#e2e8f0' : shirt, 9);
      pbLine(cx + 14, cy - 28, cx + 28, cy - 52 - wave, i % 3 === 2 ? '#e2e8f0' : shirt, 9);
    }
    pbLine(x - 96, y + 30, x + 96, y + 30, '#d6d3d1', 4);
    pbRR(x - 62, y + 30, 124, 34, 8); pbX.fillStyle = shirt; pbX.fill();
    pbX.strokeStyle = '#fff'; pbX.lineWidth = 3; pbX.stroke();
    pbX.fillStyle = '#fff'; pbX.font = '900 24px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText('TEAM ' + side, x, y + 48);
  }
  function pbMembers(side) {
    return Object.keys(state.sides).filter(function (n) { return state.sides[n] === side; })
      .sort(function (a, b) { return (state.pushed[side][b] || 0) - (state.pushed[side][a] || 0); });
  }
  function pbDraw(t) {
    var nowMs2 = Date.now();
    pbDt = pbLastMs ? Math.min(0.12, Math.max(0.001, (nowMs2 - pbLastMs) / 1000)) : 0.016;
    pbLastMs = nowMs2;
    var frac = Math.max(-1.15, Math.min(1.15, state.pos / SETTINGS.edgeUnits));
    var evKey = state.lastEvent ? JSON.stringify(state.lastEvent) : '';
    var snap = { ev: evKey, phase: state.phase };
    if (pbPrev) {
      if (snap.ev !== pbPrev.ev && state.lastEvent && state.lastEvent.units > 0) {
        var side = state.lastEvent.side, units = state.lastEvent.units;
        if (side === 'A') pbLungeA = 1; else pbLungeB = 1;
        var clashX0 = 516 + pbDisp * 300;
        pbSpawn(clashX0, 480, Math.min(34, 8 + units * 1.6),
          side === 'A' ? ['#fca5a5', '#f97316', '#fde047', '#fff'] : ['#93c5fd', '#38bdf8', '#fde047', '#fff'],
          380, 260, 14, 460);
        pbRings.push({ x: clashX0, y: 700, r: 20, life: 1, c: side === 'A' ? '#ef4444' : '#3b82f6' });
        if (units >= 3) pbFloat(clashX0 + (side === 'A' ? -90 : 90), 330, '+' + units + ' ' + side + '!',
          side === 'A' ? '#fca5a5' : '#93c5fd', units >= 20 ? 58 : units >= 8 ? 48 : 40);
        if (units >= 20) pbShake = 1;
      }
      if (snap.phase !== pbPrev.phase) {
        if (snap.phase === 'roundend') {
          pbFallT = 0.001;
          var wSide = state.roundWinner ? state.roundWinner.side : 'A';
          pbSpawn(516, 380, 90, wSide === 'A' ? ['#ef4444', '#f97316', '#facc15', '#fff'] : ['#3b82f6', '#38bdf8', '#facc15', '#fff'], 620, 440, 16, 460);
          pbFloat(516, 250, 'TEAM ' + wSide + ' TAKES IT!', wSide === 'A' ? '#fca5a5' : '#93c5fd', 54);
          pbShake = Math.max(pbShake, 0.7);
        }
        if (snap.phase === 'sudden') pbFloat(516, 250, 'SUDDEN DEATH!', '#fde047', 56);
      }
    }
    pbPrev = snap;
    pbDisp += (frac - pbDisp) * (1 - Math.exp(-pbDt * 7));
    if (pbLungeA > 0) pbLungeA = Math.max(0, pbLungeA - pbDt * 2.7);
    if (pbLungeB > 0) pbLungeB = Math.max(0, pbLungeB - pbDt * 2.7);
    if (pbFallT > 0) pbFallT = Math.min(1.6, pbFallT + pbDt);
    if (pbShake > 0) pbShake = Math.max(0, pbShake - pbDt * 1.8);
    var shakeX = pbShake ? Math.sin(t * 55) * 9 * pbShake : 0;
    var shakeY = pbShake ? Math.cos(t * 47) * 6 * pbShake : 0;
    pbX.save(); pbX.translate(shakeX, shakeY);
    var sky = pbX.createLinearGradient(0, 0, 0, 700);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(0.42, '#6d28d9'); sky.addColorStop(0.72, '#c2410c'); sky.addColorStop(1, '#7c2d12');
    pbX.fillStyle = sky; pbX.fillRect(-14, -10, PBW + 28, PBH + 20);
    pbStars.forEach(function (s2) { pbX.save(); pbX.globalAlpha = 0.35 + Math.abs(Math.sin(t * 1.6 + s2.ph)) * 0.6;
      pbCirc(s2.x, s2.y, s2.r, '#e0e7ff'); pbX.restore(); });
    pbCirc(916, 150, 42, '#fef9c3'); pbCirc(900, 138, 36, '#6d28d9');
    pbCirc(930, 162, 6, 'rgba(202,138,4,.4)'); pbCirc(944, 140, 4.5, 'rgba(202,138,4,.4)');
    pbClouds.forEach(function (c) { var cx = ((c.x + t * c.v) % 1180) - 70;
      pbX.save(); pbX.globalAlpha = 0.5;
      pbEll(cx, c.y, 66 * c.s, 24 * c.s, '#4c1d95'); pbEll(cx - 44 * c.s, c.y + 8 * c.s, 44 * c.s, 18 * c.s, '#581c87');
      pbEll(cx + 46 * c.s, c.y + 8 * c.s, 48 * c.s, 19 * c.s, '#4c1d95');
      pbEll(cx, c.y + 14 * c.s, 60 * c.s, 13 * c.s, 'rgba(249,115,22,.55)');
      pbX.restore(); });
    pbVolcano(122, 652, 0.88, t, 0.2);
    pbVolcano(914, 660, 0.8, t, 0.65);
    pbPoly([[-14, 700], [180, 596], [380, 664], [560, 600], [760, 668], [920, 604], [1046, 690], [1046, 960], [-14, 960]], '#2a1a2e');
    pbPoly([[-14, 730], [240, 648], [520, 716], [800, 652], [1046, 724], [1046, 960], [-14, 960]], '#1c1018');
    pbCrowd(148, 322, 'A', t, 5);
    pbCrowd(884, 322, 'B', t, 5);
    var lava = pbX.createLinearGradient(0, 796, 0, 960);
    lava.addColorStop(0, '#f97316'); lava.addColorStop(0.35, '#ea580c'); lava.addColorStop(1, '#7c2d12');
    pbX.fillStyle = lava; pbX.fillRect(-14, 848, PBW + 28, 122);
    for (var li = 0; li < 26; li++) {
      var lx = (li * 173 + Math.sin(t * 0.7 + li) * 26) % 1060 - 14;
      var ly = 862 + (li * 37) % 84;
      var bub = 0.6 + Math.abs(Math.sin(t * 1.8 + li * 1.7)) * 0.7;
      pbEll(lx, ly, 34 * bub, 11 * bub, li % 3 ? 'rgba(253,224,71,.75)' : 'rgba(255,247,237,.85)');
      pbEll(lx, ly - 3, 16 * bub, 6 * bub, 'rgba(255,255,255,.8)');
    }
    for (var fi = 0; fi < 17; fi++) {
      var fx = 18 + fi * 62 + Math.sin(t * 3 + fi * 2.1) * 7;
      var fh = 30 + Math.abs(Math.sin(t * 4.6 + fi * 1.9)) * 38;
      pbPoly([[fx - 16, 866], [fx, 866 - fh], [fx + 16, 866]], 'rgba(249,115,22,.75)');
      pbPoly([[fx - 11, 866], [fx + 2, 866 - fh * 0.62], [fx + 12, 866]], 'rgba(253,224,71,.95)');
    }
    var platY = 716;
    pbEll(516, platY + 96, 492, 74, 'rgba(0,0,0,.45)');
    var pg = pbX.createLinearGradient(0, platY - 46, 0, platY + 128);
    pg.addColorStop(0, '#a8a29e'); pg.addColorStop(0.32, '#78716c'); pg.addColorStop(0.72, '#44403c'); pg.addColorStop(1, '#292524');
    pbX.beginPath(); pbX.ellipse(516, platY + 34, 486, 104, 0, 0, 7); pbX.fillStyle = pg; pbX.fill();
    pbX.strokeStyle = '#1c1917'; pbX.lineWidth = 5; pbX.stroke();
    var tg2 = pbX.createRadialGradient(516, platY - 30, 60, 516, platY, 500);
    tg2.addColorStop(0, '#d6d3d1'); tg2.addColorStop(0.7, '#a8a29e'); tg2.addColorStop(1, '#78716c');
    pbX.beginPath(); pbX.ellipse(516, platY, 486, 66, 0, 0, 7); pbX.fillStyle = tg2; pbX.fill();
    pbX.strokeStyle = 'rgba(68,64,60,.65)'; pbX.lineWidth = 3.5;
    [-360, -240, -120, 0, 120, 240, 360].forEach(function (o) {
      pbX.beginPath(); pbX.moveTo(516 + o, platY - 58 + Math.abs(o) * 0.1);
      pbX.quadraticCurveTo(516 + o * 1.06, platY, 516 + o, platY + 58 - Math.abs(o) * 0.1); pbX.stroke(); });
    pbX.beginPath(); pbX.ellipse(516, platY, 330, 44, 0, 0, 7); pbX.stroke();
    pbX.beginPath(); pbX.ellipse(516, platY, 170, 24, 0, 0, 7); pbX.stroke();
    pbLine(300, platY + 18, 348, platY + 34, 'rgba(41,37,36,.7)', 3.5);
    pbLine(348, platY + 34, 338, platY + 50, 'rgba(41,37,36,.7)', 3);
    pbLine(700, platY - 22, 742, platY - 6, 'rgba(41,37,36,.7)', 3.5);
    for (var ri = 0; ri < 14; ri++) { var ra = ri / 14 * Math.PI * 2;
      var rx = 516 + Math.cos(ra) * 452, ry = platY + 16 + Math.sin(ra) * 82;
      if (ry < platY + 4) continue;
      pbX.save(); pbX.globalAlpha = 0.55 + Math.sin(t * 3.4 + ri) * 0.4;
      pbStar(rx, ry, 9, ri % 2 ? '#f97316' : '#facc15', ra); pbX.restore(); }
    var danger = Math.abs(pbDisp) > 0.68 && state.phase === 'push';
    [['A', 88, '#ef4444'], ['B', 944, '#3b82f6']].forEach(function (e) {
      var ex = e[1], col = e[2];
      var isDanger = danger && ((e[0] === 'A' && pbDisp < 0) || (e[0] === 'B' && pbDisp > 0));
      pbX.save(); pbX.globalAlpha = isDanger ? 0.5 + Math.sin(t * 10) * 0.35 : 0.3;
      pbEll(ex, platY + 6, 62, 40, col); pbX.restore();
      for (var si2 = 0; si2 < 4; si2++) {
        pbPoly([[ex - 52 + si2 * 27, platY + 34], [ex - 38 + si2 * 27, platY + 34],
          [ex - 24 + si2 * 27, platY + 52], [ex - 38 + si2 * 27, platY + 52]], si2 % 2 ? '#f8fafc' : col);
      }
      pbLine(ex, platY + 16, ex, platY - 172, '#d6d3d1', 7);
      var fw = Math.sin(t * 6 + ex) * 8, fdir = e[0] === 'A' ? 1 : -1;
      pbPoly([[ex, platY - 172], [ex + fdir * 74, platY - 156 + fw], [ex, platY - 136]], col);
      pbX.fillStyle = '#fff'; pbX.font = '900 30px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.fillText(e[0], ex + fdir * 26, platY - 154 + fw * 0.5);
      pbPill(ex, platY - 198, 'EDGE', '900 24px system-ui, sans-serif', 'rgba(0,0,0,.62)', isDanger ? '#fde047' : '#fca5a5', col);
    });
    for (var rgi = pbRings.length - 1; rgi >= 0; rgi--) { var rg = pbRings[rgi];
      rg.r += 420 * pbDt; rg.life -= 2.7 * pbDt;
      if (rg.life <= 0) { pbRings.splice(rgi, 1); continue; }
      pbX.save(); pbX.globalAlpha = rg.life * 0.8; pbX.strokeStyle = rg.c; pbX.lineWidth = 6;
      pbX.beginPath(); pbX.ellipse(rg.x, rg.y, rg.r, rg.r * 0.3, 0, 0, 7); pbX.stroke(); pbX.restore(); }
    var clashX = 516 + pbDisp * 300;
    var gorX = clashX - 150, rhiX = clashX + 160;
    var feetY = platY + 26;
    var roundend = state.phase === 'roundend';
    var loser = roundend && state.roundWinner ? (state.roundWinner.side === 'A' ? 'B' : 'A') : null;
    var fell = roundend && state.roundWinner && state.roundWinner.how === 'edge';
    var moodA = roundend ? (loser === 'A' ? (fell ? 'dizzy' : 'scared') : 'cheer')
      : pbDisp < -0.68 ? 'scared' : 'push';
    var moodB = roundend ? (loser === 'B' ? (fell ? 'dizzy' : 'scared') : 'cheer')
      : pbDisp > 0.68 ? 'scared' : 'push';
    function drawPushers(side, champX) {
      var members = pbMembers(side).slice(0, SETTINGS.pushersShown);
      var dir = side === 'A' ? 1 : -1;
      var mood = roundend ? ((loser === side) ? 'scared' : 'cheer') : 'push';
      members.forEach(function (name, i) {
        var row = Math.floor(i / 3), colI = i % 3;
        var px = champX - dir * (172 + colI * 78 + row * 38);
        var py = feetY + 6 - row * 74;
        if (px < -60 || px > PBW + 60) return;
        pbPusher(px, py, row ? 0.78 : 0.9, state.viewers[name] || { name: name }, side, t, mood);
        if (i < 3) pbPill(px, py - 168, name, '900 21px system-ui, sans-serif', 'rgba(0,0,0,.62)', '#fff',
          side === 'A' ? 'rgba(239,68,68,.9)' : 'rgba(59,130,246,.9)');
      });
      var total = pbMembers(side).length;
      if (total > members.length) {
        pbPill(champX - dir * 300, feetY - 196, '+' + (total - members.length) + ' more',
          '900 25px system-ui, sans-serif', 'rgba(0,0,0,.66)', '#fde68a');
      }
    }
    drawPushers('A', gorX);
    drawPushers('B', rhiX);
    function champTransform(side, cx) {
      if (fell && loser === side && pbFallT > 0) {
        var p = Math.min(1, pbFallT / 1.05);
        var dir = side === 'A' ? -1 : 1;
        return { x: cx + dir * p * p * 190, y: feetY + p * p * 300, rot: dir * p * 2.6, alpha: 1 - Math.max(0, p - 0.72) * 3.2 };
      }
      return { x: cx, y: feetY, rot: 0, alpha: 1 };
    }
    var trA = champTransform('A', gorX), trB = champTransform('B', rhiX);
    if (fell && pbFallT > 0.95 && Math.random() < 0.5) {
      var splashX = loser === 'A' ? trA.x : trB.x;
      pbSpawn(splashX, 862, 4, ['#f97316', '#facc15', '#fff7ed'], 260, 300, 15, 520);
    }
    pbX.save(); pbX.globalAlpha = Math.max(0, trA.alpha);
    pbX.translate(trA.x, trA.y); pbX.rotate(trA.rot); pbX.scale(0.84, 0.84); pbX.translate(-trA.x, -trA.y);
    pbGorilla(trA.x + Math.sin(pbLungeA * Math.PI) * 30, trA.y, t, moodA,
      0.1 + pbDisp * 0.08 + Math.sin(pbLungeA * Math.PI) * 0.1, Math.sin(pbLungeA * Math.PI));
    pbX.restore();
    pbX.save(); pbX.globalAlpha = Math.max(0, trB.alpha);
    pbX.translate(trB.x, trB.y); pbX.rotate(trB.rot); pbX.scale(0.84, 0.84); pbX.translate(-trB.x, -trB.y);
    pbRhino(trB.x - Math.sin(pbLungeB * Math.PI) * 30, trB.y, t, moodB,
      -0.06 + pbDisp * 0.08 - Math.sin(pbLungeB * Math.PI) * 0.09, Math.sin(pbLungeB * Math.PI));
    pbX.restore();
    if (!roundend) {
      var pulse = 1 + Math.sin(t * 9) * 0.16 + Math.max(pbLungeA, pbLungeB) * 0.5;
      pbStar(clashX, 492, 52 * pulse, 'rgba(249,115,22,.9)', t * 1.8);
      pbStar(clashX, 492, 38 * pulse, '#fde047', -t * 2.3);
      pbStar(clashX, 492, 20 * pulse, '#fff7ed', t * 3);
      if (Math.random() < 0.35) pbSpawn(clashX, 492, 2, ['#fde047', '#fff', '#f97316'], 300, 190, 10, 380);
      if (Math.random() < 0.3) pbSpawn(gorX + 60, feetY - 4, 1, ['rgba(214,211,209,.8)'], 90, 36, 16, -30);
      if (Math.random() < 0.3) pbSpawn(rhiX - 70, feetY - 4, 1, ['rgba(214,211,209,.8)'], 90, 36, 16, -30);
    } else if (loser) {
      var winX = loser === 'A' ? rhiX : gorX;
      pbStar(winX, 330, 34 + Math.sin(t * 6) * 6, '#fde047', t * 2);
      if (Math.random() < 0.3) pbSpawn(winX, 400, 3, ['#facc15', '#f472b6', '#38bdf8', '#4ade80'], 360, 320, 13, 440);
    }
    [['A', gorX, '#ef4444', state.lastActor.A], ['B', rhiX, '#3b82f6', state.lastActor.B]].forEach(function (c) {
      var label = c[0] + ' ' + (c[3] ? c[3].name : 'CHAMP');
      var w = pbPill(c[1], feetY + 58, label, '900 28px system-ui, sans-serif', 'rgba(0,0,0,.68)', '#fff', c[2]);
      if (c[3]) pbAvatar(c[1] - w / 2 - 6, feetY + 58, 24, c[3], '#fde047');
    });
    pbEmbers.forEach(function (e) {
      var ey = 960 - ((e.y + t * e.v) % 980);
      var ex = e.x + Math.sin(t * 1.7 + e.ph) * 22;
      pbX.save(); pbX.globalAlpha = 0.35 + Math.abs(Math.sin(t * 2.6 + e.ph)) * 0.6;
      pbCirc(ex, ey, e.s, e.ph % 2 < 1 ? '#fbbf24' : '#f97316'); pbX.restore();
    });
    pbDrawParts();
    pbDrawFloats();
    pbX.restore();
  }
  function pbLoop() { pbDraw((Date.now() - pbT0) / 1000); requestAnimationFrame(pbLoop); }
  requestAnimationFrame(pbLoop);
  // Streamer click: left half shoves A, right half shoves B (champ clicks).
  pbC.addEventListener('click', function (e) {
    var r = pbC.getBoundingClientRect();
    var x = (e.clientX - r.left) * PBW / r.width;
    push(x < PBW / 2 ? 'A' : 'B', 1, { name: 'Streamer', photoUrl: '' }, 'streamer');
  });


  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'A' }, delayMs: 380 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'B' }, delayMs: 380 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'a' }, delayMs: 380 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'b' }, delayMs: 380 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 30 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 460 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 420 },
    { event: { type: 'follow', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 420 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 420 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 420 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'push!' }, delayMs: 420 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'again!' }, delayMs: 2200 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 460 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 460 },
    { event: { type: 'share', viewer: { name: 'Maya', photoUrl: '' } }, delayMs: 420 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 420 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'gg' }, delayMs: 2900 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'A' }, delayMs: 460 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      function table(side) {
        return Object.keys(state.pushed[side]).map(function (n) {
          return { name: n, units: state.pushed[side][n] };
        }).sort(function (a, b) { return b.units - a.units; });
      }
      return {
        game: SETTINGS.gameId, phase: state.phase,
        pos: Math.round(state.pos * 100) / 100, edgeUnits: SETTINGS.edgeUnits,
        round: state.round, matchNumber: state.matchNumber,
        scores: state.scores, matchWins: state.matchWins,
        teamA: sideCount('A'), teamB: sideCount('B'),
        sides: Object.keys(state.sides).map(function (n) {
          return { name: n, side: state.sides[n] };
        }),
        pushersA: table('A'), pushersB: table('B'),
        power: state.power, roundWinner: state.roundWinner,
        pendingPushes: state.pendingPushes.length,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      store.clear();
      state.roundEndsAt = now() + SETTINGS.roundMs;
      $('pb-ceremony').classList.add('hidden');
      $('pb-champ-a').classList.remove('falling');
      $('pb-champ-b').classList.remove('falling');
      setLast(null, '💥 The champions lock horns — comment <b>A</b> or <b>B</b> to push!');
      setMoment('💪 Type A or B — every comment and gift shoves your champion!');
      renderAll();
    }
  });
})();
