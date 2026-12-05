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
