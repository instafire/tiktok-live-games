/* Frontline — red vs blue soldier battle in a sunny town. Chat picks a
   flag, comments fire, likes score, and gifts drop paratroopers,
   helicopters and tanks. First to the target (or highest at the timer)
   wins the round; session scoreboard keeps rounds won. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '052-frontline',
    teams: {
      red: { name: 'RED', flag: '🔴', words: ['A', '1', 'RED'] },
      blue: { name: 'BLUE', flag: '🔵', words: ['B', '2', 'BLUE'] }
    },
    autoBalance: true,               // any other comment joins the smaller team
    targetScore: 55,                 // TEST-FRIENDLY; real stream: 100
    pickPhaseMs: 4000,               // TEST-FRIENDLY; real stream: 20000 (20s)
    roundMs: 45000,                  // TEST-FRIENDLY; real stream: 270000 (4.5 min)
    victoryMs: 8000,                 // victory screen before the next round
    commentPoints: 1,                // soldier fires: +1 team point per comment
    commentCooldownMs: 2000,
    likesPerPoint: 20,               // every 20 likes = +1 team point (batched)
    sharePoints: 5,
    followPoints: 5,
    // Gift → war machine (sourced types; mapping is the suggested default).
    giftMachines: {
      small: { machine: 'Paratrooper', emoji: '🪂', points: 5 },
      medium: { machine: 'Helicopter', emoji: '🚁', points: 15 },
      large: { machine: 'Tank', emoji: '🛡️🚜', points: 30 }
    },
    switchCostsRoundPoints: true,    // switching teams forfeits your round points
    soldierCapPerTeam: 10,           // on-screen soldiers per team
    aiRed: ['Rex 🤖', 'Ruby 🤖'],    // house squads skirmish when room is empty
    aiBlue: ['Bolt 🤖', 'Bree 🤖'],
    leaderboardRows: 4
  };

  // ------------------------------------------------------------ state
  var state;
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var queueFx = TikLive.createQueue({ minGapMs: 300 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var bannerTimer = null, machineTimer = null;

  var els = {};
  ['red-score', 'blue-score', 'red-count', 'blue-count', 'phase', 'timer',
   'round', 'tug-red', 'tug-marker', 'session', 'buildings', 'red-side',
   'blue-side', 'machine', 'banner', 'victory', 'victory-title',
   'victory-sub', 'fx', 'mvp-red', 'mvp-blue'].forEach(function (id) {
    els[id] = document.getElementById('fl-' + id);
  });
  document.getElementById('fl-feed').appendChild(feed.root);
  document.getElementById('fl-leaderboard').appendChild(board.root);

  function freshState() {
    return {
      phase: 'pick',               // pick | battle | sudden-death | victory
      roundNumber: 1,
      score: { red: 0, blue: 0 },
      sessionWins: { red: 0, blue: 0 },
      players: {},                 // name -> {viewer, team, points, lastPointAt, ai}
      playerOrder: [],
      likeRemainder: { red: 0, blue: 0 },
      pickEndsAt: Date.now() + SETTINGS.pickPhaseMs,
      roundEndsAt: 0,
      victoryEndsAt: 0,
      winner: null,
      lastMachine: null,           // {machine, team, by}
      machinesFired: { small: 0, medium: 0, large: 0 },
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, barracksJoins: 0
    };
  }
  state = freshState();

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realPlayers() {
    return state.playerOrder.filter(function (n) { return state.players[n] && !state.players[n].ai; });
  }
  function teamCount(team) {
    return realPlayers().filter(function (n) { return state.players[n].team === team; }).length;
  }
  function smallerTeam() { return teamCount('red') <= teamCount('blue') ? 'red' : 'blue'; }
  function teamLabel(team) { return SETTINGS.teams[team].flag + ' ' + SETTINGS.teams[team].name; }
  function mvpOf(team) {
    var names = realPlayers().filter(function (n) { return state.players[n].team === team; });
    if (!names.length) return null;
    names.sort(function (a, b) {
      var pa = state.players[a], pb = state.players[b];
      if (pb.points !== pa.points) return pb.points - pa.points;
      return pa.lastPointAt - pb.lastPointAt;
    });
    return { name: names[0], points: state.players[names[0]].points };
  }
  function banner(text) {
    els.banner.textContent = text;
    els.banner.classList.remove('hidden');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { els.banner.classList.add('hidden'); }, 2600);
  }
  function burst(emoji, n) {
    for (var i = 0; i < (n || 5); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'fl-burst';
          s.textContent = emoji;
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.top = (25 + Math.random() * 50) + '%';
          s.style.fontSize = (40 + Math.random() * 40) + 'px';
          els.fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1400);
        }, i * 120);
      })(i);
    }
  }
  function save() {
    store.save({ roundNumber: state.roundNumber, sessionWins: state.sessionWins });
  }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }

  function ensureSoldier(ev, team, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var p = state.players[name];
    if (!p) {
      p = { viewer: viewerObj(ev), team: team, points: 0,
            lastPointAt: Date.now(), ai: !!opts.ai };
      state.players[name] = p;
      state.playerOrder.push(name);
      return { player: p, isNew: true, switched: false };
    }
    if (team && p.team !== team && !p.ai) {
      if (SETTINGS.switchCostsRoundPoints && p.points > 0) {
        state.score[p.team] = Math.max(0, state.score[p.team] - p.points);
        feed.push({ viewer: ev.viewer, text: '🔄 switches to ' + teamLabel(team) +
          ' and forfeits ' + p.points + ' round points!' });
        p.points = 0;
      }
      p.team = team;
      return { player: p, isNew: false, switched: true };
    }
    return { player: p, isNew: false, switched: false };
  }
  function joinTeam(ev, team, via) {
    var res = ensureSoldier(ev, team);
    if (res.isNew) {
      feed.push({ viewer: ev.viewer, text: '🪖 enlists with ' + teamLabel(team) + '!' });
      TikLive.audio.pop();
      burst('🪖', 2);
    }
    renderAll();
    return res.player;
  }
  function addPoints(name, team, n, reason) {
    if (n <= 0 || state.phase === 'victory') return;
    var p = state.players[name];
    if (p && !p.ai) { p.points += n; p.lastPointAt = Date.now(); }
    state.score[team] += n;
    if (state.phase === 'sudden-death') { endRound(team); return; }
    if (state.score[team] >= SETTINGS.targetScore) { endRound(team); return; }
    renderAll();
  }

  function endRound(winner) {
    if (state.phase === 'victory') return;
    state.phase = 'victory';
    state.winner = winner;
    state.sessionWins[winner]++;
    state.victoryEndsAt = Date.now() + SETTINGS.victoryMs;
    els['victory-title'].textContent = SETTINGS.teams[winner].name + ' WINS ROUND ' + state.roundNumber + '!';
    var mr = mvpOf('red'), mb = mvpOf('blue');
    els['victory-sub'].textContent =
      'Final: 🔴 Red ' + state.score.red + ' — 🔵 Blue ' + state.score.blue +
      ' · 🔴 MVP: ' + (mr ? mr.name + ' (' + mr.points + ' pts)' : '—') +
      ' · 🔵 MVP: ' + (mb ? mb.name + ' (' + mb.points + ' pts)' : '—') +
      ' · Session: Red ' + state.sessionWins.red + ' — Blue ' + state.sessionWins.blue +
      ' · Teams re-form for the next round…';
    els.victory.classList.remove('hidden');
    feed.push({ viewer: null, text: '🏆 ' + teamLabel(winner) + ' wins round ' + state.roundNumber +
      ' (' + state.score.red + '–' + state.score.blue + ')!' });
    burst('🎉', 8);
    TikLive.audio.fanfare();
    renderAll(); save();
  }
  function nextRound() {
    var keepPlayers = state.players, keepOrder = state.playerOrder;
    var wins = state.sessionWins, round = state.roundNumber + 1;
    var totals = { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, barracksJoins: state.barracksJoins,
      machinesFired: state.machinesFired };
    state = freshState();
    state.roundNumber = round;
    state.sessionWins = wins;
    state.players = keepPlayers;
    state.playerOrder = keepOrder;
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    // Viewers who don't re-pick stay on their last team; round points reset.
    state.playerOrder.forEach(function (n) { state.players[n].points = 0; });
    els.victory.classList.add('hidden');
    feed.push({ viewer: null, text: '🚩 Round ' + round + ' — pick your flag: A/1 Red, B/2 Blue!' });
    renderAll(); save();
  }
  function showMachine(tier, team, byName) {
    var m = SETTINGS.giftMachines[tier];
    state.lastMachine = { machine: m.machine, team: team, by: byName };
    state.machinesFired[tier]++;
    els.machine.innerHTML = m.emoji +
      '<span class="fl-machine-name">' + TikLive.escapeHtml(byName) + '’s ' + m.machine +
      ' · ' + teamLabel(team) + ' +' + m.points + '</span>';
    els.machine.classList.remove('hidden');
    // Paratroopers drop from the sky, helis sweep across, tanks roll in low.
    if (tier === 'small') { els.machine.style.top = '120px'; els.machine.style.left = team === 'red' ? '12%' : '62%'; }
    else if (tier === 'medium') { els.machine.style.top = '90px'; els.machine.style.left = '36%'; }
    else { els.machine.style.top = '470px'; els.machine.style.left = team === 'red' ? '8%' : '58%'; }
    if (machineTimer) clearTimeout(machineTimer);
    machineTimer = setTimeout(function () { els.machine.classList.add('hidden'); }, 3200);
    banner(m.emoji + ' ' + byName + ' sends a ' + m.machine + '! +' + m.points + ' ' + teamLabel(team));
    burst('💥', tier === 'large' ? 7 : 4);
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    els['red-score'].textContent = TikLive.fmtNum(state.score.red);
    els['blue-score'].textContent = TikLive.fmtNum(state.score.blue);
    els['red-count'].textContent = teamCount('red') + ' soldiers';
    els['blue-count'].textContent = teamCount('blue') + ' soldiers';
    var now = Date.now();
    if (state.phase === 'pick') {
      els.phase.textContent = realPlayers().length ? '🚩 Pick your flag!' : '🚩 Waiting for soldiers…';
      els.timer.textContent = fmtClock(state.pickEndsAt - now);
    } else if (state.phase === 'battle') {
      els.phase.textContent = '⚔️ BATTLE!';
      els.timer.textContent = fmtClock(state.roundEndsAt - now);
    } else if (state.phase === 'sudden-death') {
      els.phase.textContent = '💀 SUDDEN DEATH!';
      els.timer.textContent = 'next point wins';
    } else {
      els.phase.textContent = '🏆 ' + teamLabel(state.winner || 'red') + ' wins!';
      els.timer.textContent = fmtClock(state.victoryEndsAt - now);
    }
    els.round.textContent = 'Round ' + state.roundNumber + ' · first to ' + SETTINGS.targetScore;
    var total = state.score.red + state.score.blue;
    var redPct = total > 0 ? (state.score.red / total) * 100 : 50;
    els['tug-red'].style.width = redPct + '%';
    els['tug-marker'].style.left = redPct + '%';
    els.session.textContent = 'Session rounds — 🔴 Red ' + state.sessionWins.red +
      ' · 🔵 Blue ' + state.sessionWins.blue;
    var mr = mvpOf('red'), mb = mvpOf('blue');
    els['mvp-red'].textContent = mr ? mr.name + ' · ' + mr.points + ' pts' : 'comment A!';
    els['mvp-blue'].textContent = mb ? mb.name + ' · ' + mb.points + ' pts' : 'comment B!';
  }
  function soldierHTML(name) {
    var p = state.players[name];
    return '<span class="fl-soldier ' + p.team + '">' + TikLive.avatarHTML(p.viewer, 52) +
      '<span class="fl-soldier-name">' + TikLive.escapeHtml(name) + '</span>' +
      '<span class="fl-soldier-role">🪖 ' + SETTINGS.teams[p.team].name + (p.ai ? '' : ' · ' + p.points) + '</span></span>';
  }
  function renderSides() {
    ['red', 'blue'].forEach(function (team) {
      var names = state.playerOrder.filter(function (n) {
        return state.players[n] && state.players[n].team === team;
      }).slice(0, SETTINGS.soldierCapPerTeam);
      document.getElementById('fl-' + team + '-side').innerHTML = names.map(soldierHTML).join('');
    });
  }
  function renderLeaderboard() {
    var rows = realPlayers().slice().sort(function (a, b) {
      return state.players[b].points - state.players[a].points;
    }).slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var p = state.players[n];
      return { name: SETTINGS.teams[p.team].flag + ' ' + n,
               photoUrl: p.viewer.photoUrl || '', value: p.points, color: TikLive.colorFor(n) };
    });
    board.render(rows);
  }
  function renderAll() { renderHud(); renderSides(); renderLeaderboard(); }

  // ------------------------------------------------------------ events
  function teamFromText(text) {
    var words = String(text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (SETTINGS.teams.red.words.some(function (w) { return words.indexOf(w) !== -1; })) return 'red';
    if (SETTINGS.teams.blue.words.some(function (w) { return words.indexOf(w) !== -1; })) return 'blue';
    return null;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var team = teamFromText(ev.text);
    var p = state.players[ev.viewer.name];
    if (team) {
      p = joinTeam(ev, team, 'comment');
    } else if (!p && SETTINGS.autoBalance) {
      p = joinTeam(ev, smallerTeam(), 'comment');
    }
    if (p && cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      TikLive.audio.beep(740, 60); // gunfire pop
      addPoints(ev.viewer.name, p.team, SETTINGS.commentPoints, 'comment');
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var p = state.players[ev.viewer.name];
    if (!p) p = joinTeam(ev, smallerTeam(), 'like');
    state.likeRemainder[p.team] += n;
    var gain = Math.floor(state.likeRemainder[p.team] / SETTINGS.likesPerPoint);
    if (gain > 0) {
      state.likeRemainder[p.team] -= gain * SETTINGS.likesPerPoint;
      feed.push({ viewer: ev.viewer, text: '❤️ likes score +' + gain + ' for ' + teamLabel(p.team) + '!' });
      addPoints(ev.viewer.name, p.team, gain, 'like');
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({ run: function () {
      var p = state.players[ev.viewer.name];
      if (!p) p = joinTeam(ev, smallerTeam(), 'gift');
      var tier = TikLive.tier(ev.coins);
      var m = SETTINGS.giftMachines[tier];
      showMachine(tier, p.team, ev.viewer.name);
      feed.push({ viewer: ev.viewer, text: '🎁 ' + m.emoji + ' ' + m.machine +
        ' strike for ' + teamLabel(p.team) + ' +' + m.points + '!' });
      if (tier === 'large') TikLive.audio.thud(); else TikLive.audio.chaChing();
      addPoints(ev.viewer.name, p.team, m.points, 'gift');
      renderAll(); save();
    } });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var p = state.players[ev.viewer.name];
    if (!p) p = joinTeam(ev, smallerTeam(), 'share');
    feed.push({ viewer: ev.viewer, text: '🔁 reinforcement marches in! +' + SETTINGS.sharePoints +
      ' for ' + teamLabel(p.team) + '!' });
    burst('🪖', 3);
    addPoints(ev.viewer.name, p.team, SETTINGS.sharePoints, 'share');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var p = state.players[ev.viewer.name];
    if (!p) p = joinTeam(ev, smallerTeam(), 'follow');
    feed.push({ viewer: ev.viewer, text: '➕ followed and enlists with ' + teamLabel(p.team) +
      ' +' + SETTINGS.followPoints + '!' });
    TikLive.audio.pop();
    addPoints(ev.viewer.name, p.team, SETTINGS.followPoints, 'follow');
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.barracksJoins++;
    feed.push({ viewer: ev.viewer, text: '🏠 arrives at the barracks — comment A or B to enlist!' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze scores + timers
    var now = Date.now();
    if (state.phase === 'pick' && now >= state.pickEndsAt) {
      if (realPlayers().length >= 1) {
        state.phase = 'battle';
        state.roundEndsAt = now + SETTINGS.roundMs;
        banner('⚔️ BATTLE! First to ' + SETTINGS.targetScore + ' wins!');
        feed.push({ viewer: null, text: '⚔️ Round ' + state.roundNumber + ' battle begins!' });
        TikLive.audio.beep(523, 160);
      } else {
        state.pickEndsAt = now + 5000; // empty room: AI skirmish, wait for a viewer
      }
    } else if (state.phase === 'battle' && now >= state.roundEndsAt) {
      if (state.score.red === state.score.blue) {
        state.phase = 'sudden-death';
        banner('💀 TIED! Sudden death — next point wins!');
        feed.push({ viewer: null, text: '💀 Scores tied at ' + state.score.red + ' — sudden death!' });
        TikLive.audio.sad();
      } else {
        endRound(state.score.red > state.score.blue ? 'red' : 'blue');
      }
    } else if (state.phase === 'victory' && now >= state.victoryEndsAt) {
      nextRound();
    }
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  els.buildings.textContent = '🏠🏡🏪🏠🏡';
  SETTINGS.aiRed.forEach(function (name) {
    ensureSoldier({ viewer: { name: name, photoUrl: '' } }, 'red', { ai: true });
  });
  SETTINGS.aiBlue.forEach(function (name) {
    ensureSoldier({ viewer: { name: name, photoUrl: '' } }, 'blue', { ai: true });
  });
  renderAll();
  feed.push({ viewer: null, text: '🚩 Comment A/1 for 🔴 Red, B/2 for 🔵 Blue — gifts send paratroopers, helicopters and tanks!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'A' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'B' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '1 for red!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '2' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 40 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'lets gooo' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 20 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase, roundNumber: state.roundNumber,
        score: { red: state.score.red, blue: state.score.blue },
        sessionWins: { red: state.sessionWins.red, blue: state.sessionWins.blue },
        soldiers: { red: teamCount('red'), blue: teamCount('blue') },
        winner: state.winner, lastMachine: state.lastMachine,
        machinesFired: { small: state.machinesFired.small, medium: state.machinesFired.medium, large: state.machinesFired.large },
        mvpRed: mvpOf('red'), mvpBlue: mvpOf('blue'),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, barracksJoins: state.barracksJoins
      };
    },
    reset: function () {
      state = freshState();
      cooldowns.reset();
      els.victory.classList.add('hidden');
      els.banner.classList.add('hidden');
      els.machine.classList.add('hidden');
      store.clear();
      SETTINGS.aiRed.forEach(function (name) {
        ensureSoldier({ viewer: { name: name, photoUrl: '' } }, 'red', { ai: true });
      });
      SETTINGS.aiBlue.forEach(function (name) {
        ensureSoldier({ viewer: { name: name, photoUrl: '' } }, 'blue', { ai: true });
      });
      renderAll();
    }
  });
})();
