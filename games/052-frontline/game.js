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
  function burst(emoji, n) { spawnBurst(emoji, n); }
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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never writes it. Reactions are detected
  // by polling (score changes -> tracers, gift machines -> animations).
  var flC = document.getElementById('fl-canvas');
  var flX = flC.getContext('2d');
  var FLW = 1032, FLH = 980;
  var flParts = [], flFloats = [], flTracers = [], flMachine = null;
  var flPrev = { red: 0, blue: 0, machines: 0, phase: '' };
  var flFireUntil = { red: 0, blue: 0 };
  var SKINS = ['#ffd9b3', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  var HAIRS = ['#3b2314', '#6b4423', '#b07d2b', '#22201e', '#8a3324', '#d9d9d9', '#2563eb'];

  function flHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { flX.beginPath(); flX.moveTo(x + r, y); flX.arcTo(x + w, y, x + w, y + h, r); flX.arcTo(x + w, y + h, x, y + h, r); flX.arcTo(x, y + h, x, y, r); flX.arcTo(x, y, x + w, y, r); flX.closePath(); }
  function circ(x, y, r, c) { flX.fillStyle = c; flX.beginPath(); flX.arc(x, y, r, 0, 7); flX.fill(); }
  function ell(x, y, rx, ry, c, rot) { flX.fillStyle = c; flX.beginPath(); flX.ellipse(x, y, rx, ry, rot || 0, 0, 7); flX.fill(); }
  function poly(pts, c) { flX.fillStyle = c; flX.beginPath(); flX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) flX.lineTo(pts[i][0], pts[i][1]); flX.closePath(); flX.fill(); }
  function seg(x1, y1, x2, y2, w, c) { flX.strokeStyle = c; flX.lineWidth = w; flX.lineCap = 'round'; flX.beginPath(); flX.moveTo(x1, y1); flX.lineTo(x2, y2); flX.stroke(); }
  function txt(s, x, y, size, c, align, weight) {
    flX.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    flX.textAlign = align || 'center'; flX.textBaseline = 'middle';
    flX.fillStyle = c; flX.fillText(s, x, y);
  }
  function plate(s, x, y, size, bg, fg) {
    flX.font = '900 ' + size + 'px system-ui, sans-serif';
    var w = flX.measureText(s).width + 22;
    rr(x - w / 2, y - size * 0.78, w, size * 1.56, size * 0.78);
    flX.fillStyle = bg; flX.fill();
    flX.strokeStyle = 'rgba(255,255,255,.55)'; flX.lineWidth = 2; flX.stroke();
    txt(s, x, y + 1, size, fg || '#fff');
    return w;
  }
  function spawnParts(x, y, n, colors, opt) {
    opt = opt || {};
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (opt.sp || 160) * (0.3 + Math.random() * 0.9);
      flParts.push({ x: x, y: y, vx: Math.cos(a) * sp + (opt.vx || 0), vy: Math.sin(a) * sp + (opt.vy || -60),
        g: opt.g == null ? 260 : opt.g, life: 0, max: (opt.life || 1.1) * (0.6 + Math.random() * 0.8),
        size: (opt.size || 7) * (0.5 + Math.random()), color: colors[(Math.random() * colors.length) | 0],
        shape: opt.shape || 'c', rot: Math.random() * 7, vr: (Math.random() - 0.5) * 9 });
    }
    if (flParts.length > 700) flParts.splice(0, flParts.length - 700);
  }
  function spawnBurst(emoji, n) {
    if (!flX) return;
    var cx = 280 + Math.random() * 470, cy = 340 + Math.random() * 320;
    spawnParts(cx, cy, 10 + (n || 5) * 4, ['#fbbf24', '#f87171', '#60a5fa', '#fde68a', '#fff'], { sp: 210, size: 8 });
    flFloats.push({ x: cx, y: cy - 30, text: emoji, life: 0, max: 1.5, size: 64 });
  }
  function flFloat(s, x, y, c, size) { flFloats.push({ x: x, y: y, text: s, life: 0, max: 1.6, size: size || 40, color: c }); }
  function soldierPos(team, i) {
    var col = i % 3, row = (i / 3) | 0;
    var x = team === 'red' ? 118 + col * 112 : 914 - col * 112;
    return { x: x, y: 612 + row * 136 + (col === 1 ? 24 : 0) };
  }

  // ---- detailed soldier: face, uniform, helmet, rifle, reactions ----
  function drawSoldier(x, y, s, name, team, t, pose) {
    var h = flHash(name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var red = team === 'red', dir = red ? 1 : -1;
    var cheer = pose === 'cheer', aim = pose === 'aim';
    var bob = cheer ? Math.abs(Math.sin(t * 6 + h)) * 16 : Math.abs(Math.sin(t * 4 + h)) * 6;
    var step = Math.sin(t * 4 + h);
    flX.save(); flX.translate(x, y - bob * s); flX.scale(s, s);
    ell(0, 6 + bob, 44, 11, 'rgba(0,0,0,.28)');
    var main = red ? '#b91c1c' : '#1d4ed8', dark = red ? '#7f1d1d' : '#1e3a8a';
    var pants = red ? '#57534e' : '#334155';
    // legs + boots
    var l1 = cheer ? -8 : step * 12, l2 = cheer ? 8 : -step * 12;
    seg(-13, -58, -15 + l1, -8, 17, pants); seg(13, -58, 15 + l2, -8, 17, pants);
    ell(-15 + l1, -4, 15, 8, '#1c1917'); ell(15 + l2, -4, 15, 8, '#1c1917');
    // backpack
    rr(-dir * 38 - 13, -136, 26, 58, 10); flX.fillStyle = red ? '#78716c' : '#475569'; flX.fill();
    rr(-dir * 38 - 13, -136, 26, 18, 9); flX.fillStyle = dark; flX.fill();
    // torso: jacket, belt, pockets, medal
    poly([[-30, -142], [30, -142], [35, -52], [-35, -52]], main);
    poly([[-30, -142], [30, -142], [31, -116], [-31, -116]], dark);
    seg(0, -142, 0, -56, 5, 'rgba(0,0,0,.35)');
    circ(0, -130, 4, '#fbbf24'); circ(0, -112, 4, '#fbbf24'); circ(0, -94, 4, '#fbbf24');
    rr(-33, -78, 66, 15, 6); flX.fillStyle = '#292524'; flX.fill();
    rr(-9, -77, 18, 13, 3); flX.fillStyle = '#fbbf24'; flX.fill();
    rr(-27, -104, 18, 16, 4); flX.fillStyle = dark; flX.fill();
    rr(9, -104, 18, 16, 4); flX.fillStyle = dark; flX.fill();
    circ(dir * 18, -124, 7, '#fbbf24'); txt('★', dir * 18, -123, 11, '#92400e');
    seg(-30, -140, 28, -86, 8, 'rgba(0,0,0,.28)'); // strap
    // arms + rifle
    if (cheer) {
      seg(-28, -134, -54, -182, 16, main); seg(28, -134, 54, -182, 16, main);
      circ(-56, -186, 10, skin); circ(56, -186, 10, skin);
      seg(dir * 54, -186, dir * 76, -232, 8, '#44403c'); // rifle raised
      seg(dir * 68, -218, dir * 84, -246, 5, '#1c1917');
    } else if (aim) {
      seg(-28, -134, dir * 34, -122, 16, main);
      seg(28, -134, dir * 52, -128, 16, main);
      circ(dir * 36, -121, 10, skin); circ(dir * 54, -127, 10, skin);
      // rifle horizontal toward enemy
      seg(dir * 6, -126, dir * 92, -130, 9, '#78350f');
      seg(dir * 58, -128, dir * 104, -131, 6, '#1c1917');
      poly([[dir * 30, -122], [dir * 46, -122], [dir * 40, -104], [dir * 32, -104]], '#292524'); // mag
      if (Math.random() < 0.55) { // muzzle flash
        var mx = dir * 112, my = -131;
        poly([[mx, my], [mx + dir * 34, my - 12], [mx + dir * 20, my], [mx + dir * 34, my + 12]], '#fbbf24');
        circ(mx + dir * 10, my, 9, '#fef08a');
      }
    } else {
      var swing = Math.sin(t * 4 + h) * 9;
      seg(-28, -134, -46, -94 + swing, 16, main);
      seg(28, -134, dir * 44, -104, 16, main);
      circ(-47, -92 + swing, 10, skin); circ(dir * 45, -102, 10, skin);
      // rifle slung diagonal
      seg(dir * 18, -152, dir * 62, -78, 9, '#78350f');
      seg(dir * 44, -108, dir * 70, -62, 6, '#1c1917');
      poly([[dir * 34, -122], [dir * 48, -114], [dir * 40, -98], [dir * 28, -104]], '#292524');
    }
    // head
    var hy = -170;
    circ(-27, hy + 2, 8, skin); circ(27, hy + 2, 8, skin);
    circ(0, hy, 28, skin);
    ell(-17, hy + 10, 7, 5, 'rgba(244,114,182,.5)'); ell(17, hy + 10, 7, 5, 'rgba(244,114,182,.5)');
    var blink = ((t / 2.9 + h * 0.41) % 1) < 0.035;
    if (blink) { seg(-15, hy - 2, -6, hy - 2, 4, '#1c1917'); seg(6, hy - 2, 15, hy - 2, 4, '#1c1917'); }
    else {
      circ(-10, hy - 2, 4.6, '#1c1917'); circ(10, hy - 2, 4.6, '#1c1917');
      circ(-8.5, hy - 3.5, 1.6, '#fff'); circ(11.5, hy - 3.5, 1.6, '#fff');
    }
    if (cheer) {
      seg(-16, hy - 13, -5, hy - 11, 4.5, hair); seg(5, hy - 11, 16, hy - 13, 4.5, hair);
      ell(0, hy + 13, 10, 8, '#7c2d12'); ell(0, hy + 16, 7, 4, '#f87171'); // open cheer mouth
    } else if (aim) { // one eye squinted, grit teeth
      seg(-16, hy - 12, -5, hy - 8, 5, hair); seg(5, hy - 8, 16, hy - 12, 5, hair);
      rr(-10, hy + 9, 20, 9, 4); flX.fillStyle = '#fff'; flX.fill();
      seg(-10, hy + 13, 10, hy + 13, 2.5, '#a8a29e'); seg(0, hy + 9, 0, hy + 18, 2.5, '#a8a29e');
    } else {
      seg(-16, hy - 12, -5, hy - 10, 4.5, hair); seg(5, hy - 10, 16, hy - 12, 4.5, hair);
      flX.strokeStyle = '#7c2d12'; flX.lineWidth = 4; flX.lineCap = 'round';
      flX.beginPath(); flX.arc(0, hy + 8, 11, Math.PI * 0.15, Math.PI * 0.85); flX.stroke();
    }
    seg(0, hy + 1, 0, hy + 6, 3.5, 'rgba(0,0,0,.25)');
    // hair sides + helmet with team stripe + star
    ell(-26, hy - 8, 8, 16, hair); ell(26, hy - 8, 8, 16, hair);
    flX.fillStyle = red ? '#991b1b' : '#1e40af';
    flX.beginPath(); flX.arc(0, hy - 6, 32, Math.PI, 0); flX.closePath(); flX.fill();
    rr(-35, hy - 12, 70, 11, 5); flX.fillStyle = dark; flX.fill();
    seg(0, hy - 38, 0, hy - 12, 12, '#f8fafc');
    circ(0, hy - 24, 8, '#fbbf24'); txt('★', 0, hy - 23, 12, '#92400e');
    flX.restore();
  }

  function drawBuilding(x, w, hgt, wall, roof, sign, t, seed) {
    var base = 468;
    rr(x, base - hgt, w, hgt, 6); flX.fillStyle = wall; flX.fill();
    rr(x, base - hgt, w * 0.22, hgt, 6); flX.fillStyle = 'rgba(0,0,0,.12)'; flX.fill();
    poly([[x - 12, base - hgt], [x + w / 2, base - hgt - 62], [x + w + 12, base - hgt]], roof);
    poly([[x - 12, base - hgt], [x + w / 2, base - hgt - 62], [x + w / 2, base - hgt]], 'rgba(0,0,0,.18)');
    circ(x + w / 2, base - hgt - 66, 7, '#fbbf24');
    // windows
    var cols = Math.max(2, Math.round(w / 62)), rows = Math.max(1, Math.round(hgt / 96));
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var wx = x + 18 + c * ((w - 36) / Math.max(1, cols - 1)) - 15;
      var wy = base - hgt + 34 + r * 92;
      if (wy > base - 108) continue;
      rr(wx, wy, 32, 44, 6); flX.fillStyle = '#fff7ed'; flX.fill();
      var lit = ((seed + r * 3 + c * 7) % 3) !== 0;
      rr(wx + 4, wy + 4, 24, 36, 4); flX.fillStyle = lit ? '#fde68a' : '#7dd3fc'; flX.fill();
      seg(wx + 16, wy + 4, wx + 16, wy + 40, 3, '#fff7ed'); seg(wx + 4, wy + 22, wx + 28, wy + 22, 3, '#fff7ed');
      ell(wx + 16, wy + 50, 20, 7, '#b45309'); // flower box
      circ(wx + 6, wy + 46, 5, '#f472b6'); circ(wx + 16, wy + 44, 5, '#ef4444'); circ(wx + 26, wy + 46, 5, '#fbbf24');
    }
    // shopfront: awning, door, sign
    for (var a = 0; a < 5; a++) {
      flX.fillStyle = a % 2 ? '#fef3c7' : roof;
      flX.beginPath(); flX.arc(x + 16 + a * ((w - 32) / 5) + (w - 32) / 10, base - 86, (w - 32) / 10, Math.PI, 0); flX.closePath(); flX.fill();
      rr(x + 16 + a * ((w - 32) / 5), base - 86, (w - 32) / 5, 13, 2); flX.fill();
    }
    rr(x + w / 2 - 24, base - 72, 48, 72, 8); flX.fillStyle = '#78350f'; flX.fill();
    rr(x + w / 2 - 17, base - 64, 34, 30, 5); flX.fillStyle = '#bae6fd'; flX.fill();
    circ(x + w / 2 + 15, base - 34, 4.5, '#fbbf24');
    rr(x + 14, base - 66, 44, 52, 6); flX.fillStyle = '#e0f2fe'; flX.fill();
    rr(x + w - 58, base - 66, 44, 52, 6); flX.fillStyle = '#e0f2fe'; flX.fill();
    plate(sign, x + w / 2, base - 104, 25, 'rgba(69,26,3,.88)', '#fde68a');
  }

  function drawFountain(t) {
    var cx = 516, cy = 664;
    ell(cx, cy + 66, 172, 40, 'rgba(0,0,0,.25)');
    ell(cx, cy + 52, 168, 42, '#a8a29e'); // basin rim
    ell(cx, cy + 44, 152, 36, '#38bdf8');
    ell(cx, cy + 40, 152, 34, 'rgba(186,230,253,.65)');
    for (var rp = 0; rp < 3; rp++) {
      var rr2 = ((t * 46 + rp * 44) % 132);
      flX.strokeStyle = 'rgba(255,255,255,' + (0.55 - rr2 / 300) + ')'; flX.lineWidth = 4;
      flX.beginPath(); flX.ellipse(cx, cy + 42, 18 + rr2, 5 + rr2 * 0.22, 0, 0, 7); flX.stroke();
    }
    // pedestal + tiers
    poly([[cx - 26, cy + 48], [cx + 26, cy + 48], [cx + 15, cy - 52], [cx - 15, cy - 52]], '#d6d3d1');
    ell(cx, cy - 52, 74, 20, '#a8a29e'); ell(cx, cy - 58, 64, 16, '#38bdf8');
    poly([[cx - 13, cy - 56], [cx + 13, cy - 56], [cx + 8, cy - 118], [cx - 8, cy - 118]], '#d6d3d1');
    ell(cx, cy - 118, 42, 13, '#a8a29e'); ell(cx, cy - 123, 34, 10, '#38bdf8');
    circ(cx, cy - 148, 15, '#fbbf24'); txt('★', cx, cy - 147, 19, '#92400e');
    // water jets (animated arcs)
    flX.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      for (var j = 0; j < 3; j++) {
        flX.strokeStyle = 'rgba(125,211,252,' + (0.85 - j * 0.22) + ')'; flX.lineWidth = 6 - j;
        flX.setLineDash([13, 11]); flX.lineDashOffset = -t * 130 - j * 8;
        flX.beginPath(); flX.moveTo(cx, cy - 138);
        flX.quadraticCurveTo(cx + sd * (62 + j * 26), cy - 168 + j * 12, cx + sd * (96 + j * 30), cy - 56);
        flX.stroke();
        flX.beginPath(); flX.moveTo(cx + sd * 30, cy - 62);
        flX.quadraticCurveTo(cx + sd * 104, cy - 88 + j * 10, cx + sd * (128 + j * 14), cy + 38);
        flX.stroke();
      }
    });
    flX.setLineDash([]);
    if (Math.random() < 0.7)
      flParts.push({ x: cx + (Math.random() - 0.5) * 260, y: cy + 36, vx: (Math.random() - 0.5) * 40, vy: -60 - Math.random() * 70, g: 300, life: 0, max: 0.7, size: 6, color: 'rgba(186,230,253,.9)', shape: 'c', rot: 0, vr: 0 });
    plate('⛲ TOWN SQUARE', cx, cy + 122, 25, 'rgba(0,0,0,.55)', '#e0f2fe');
  }

  function drawSandbags(x, y, w, t) {
    for (var row = 0; row < 3; row++) {
      var n = Math.round(w / 52) - (row === 2 ? 1 : 0);
      for (var i = 0; i < n; i++) {
        var bx = x + i * 52 + (row % 2) * 24 + (row === 2 ? 26 : 0);
        ell(bx, y - row * 27, 29, 17, row % 2 ? '#a08c58' : '#b8a06a');
        ell(bx - 8, y - row * 27 - 6, 15, 8, 'rgba(255,255,255,.22)');
        seg(bx - 20, y - row * 27 + 8, bx + 20, y - row * 27 + 8, 3, 'rgba(0,0,0,.25)');
      }
    }
  }

  function drawFlagPole(x, team, t) {
    var red = team === 'red';
    seg(x, 726, x, 452, 9, '#78350f');
    circ(x, 446, 11, '#fbbf24');
    var dir = red ? 1 : -1, wv = Math.sin(t * 5.2 + x) * 9;
    poly([[x, 458], [x + dir * 104, 474 + wv], [x + dir * 104, 522 + wv], [x, 536]], red ? '#dc2626' : '#2563eb');
    poly([[x, 458], [x + dir * 104, 474 + wv], [x + dir * 104, 496 + wv], [x, 494]], 'rgba(255,255,255,.28)');
    txt(red ? '🔴' : '🔵', x + dir * 52, 498 + wv * 0.7, 34, '#fff');
    ell(x, 732, 40, 12, 'rgba(0,0,0,.25)');
    rr(x - 30, 700, 60, 30, 8); flX.fillStyle = '#a8a29e'; flX.fill();
  }

  function drawMachine(m, now, t) {
    var age = (now - m.start) / 1000, red = m.team === 'red', dir = red ? 1 : -1;
    var main = red ? '#b91c1c' : '#1d4ed8', dark = red ? '#7f1d1d' : '#1e3a8a';
    if (m.tier === 'small') { // paratrooper descending
      var p = Math.min(1, age / 3.4), ease = 1 - Math.pow(1 - p, 2);
      var x = (red ? 250 : 782) + Math.sin(age * 2.2) * 34, y = 60 + ease * 470;
      flX.save(); flX.translate(x, y); flX.rotate(Math.sin(age * 2.2) * 0.09);
      for (var a = 0; a < 6; a++) { // canopy stripes
        flX.fillStyle = a % 2 ? '#fef3c7' : main;
        flX.beginPath(); flX.moveTo(0, -64);
        flX.arc(0, -64, 104, Math.PI + a * Math.PI / 6, Math.PI + (a + 1) * Math.PI / 6);
        flX.closePath(); flX.fill();
      }
      seg(-100, -70, -26, 6, 3.5, '#e7e5e4'); seg(100, -70, 26, 6, 3.5, '#e7e5e4');
      seg(-52, -96, -14, 2, 3.5, '#e7e5e4'); seg(52, -96, 14, 2, 3.5, '#e7e5e4');
      flX.restore();
      drawSoldier(x, y + 150, 0.8, m.by, m.team, t, 'cheer');
      plate('🪂 ' + m.by + '’s Paratrooper +5', x, y - 196, 26, 'rgba(0,0,0,.66)', '#fde68a');
      if (p >= 1 && !m.landed) { m.landed = true; spawnParts(x, y + 152, 22, ['#d6a860', '#a8a29e', '#fff'], { sp: 150, size: 9 }); }
    } else if (m.tier === 'medium') { // helicopter sweep
      var hp = Math.min(1, age / 4.2);
      var hx = red ? -170 + hp * 1370 : 1202 - hp * 1370;
      var hy = 168 + Math.sin(age * 3) * 16;
      flX.save(); flX.translate(hx, hy); flX.scale(dir, 1);
      ell(0, 96, 90, 14, 'rgba(0,0,0,.18)');
      poly([[-58, -6], [-168, -30], [-168, 2], [-58, 18]], dark); // tail
      flX.save(); flX.translate(-172, -14); flX.rotate(t * 28);
      ell(0, 0, 7, 40, 'rgba(28,25,23,.65)'); flX.restore();
      ell(0, 0, 86, 46, main); ell(34, -8, 44, 34, '#bae6fd'); // body + cockpit glass
      circ(40, -12, 17, SKINS[flHash(m.by) % SKINS.length]); // pilot face
      flX.fillStyle = dark; flX.beginPath(); flX.arc(40, -16, 18, Math.PI, 0); flX.closePath(); flX.fill();
      circ(34, -11, 3, '#1c1917'); circ(47, -11, 3, '#1c1917');
      flX.strokeStyle = '#7c2d12'; flX.lineWidth = 3; flX.beginPath(); flX.arc(40, -4, 7, Math.PI * 0.15, Math.PI * 0.85); flX.stroke();
      rr(-52, 16, 96, 20, 9); flX.fillStyle = dark; flX.fill();
      txt('★', -34, -4, 34, '#fbbf24');
      seg(-46, 44, -46, 62, 7, '#292524'); seg(46, 44, 46, 62, 7, '#292524');
      seg(-66, 64, 66, 64, 8, '#292524'); // skids
      seg(0, -44, 0, -58, 9, '#292524');
      ell(0, -62, 150, 11, 'rgba(28,25,23,.4)'); // rotor blur
      seg(-150, -62, 150, -62, 6, 'rgba(28,25,23,.75)');
      // searchlight + sparkle drop
      poly([[30, 34], [150, 240], [30, 240]], 'rgba(253,224,71,.20)');
      flX.restore();
      plate('🚁 ' + m.by + '’s Helicopter +15', Math.max(190, Math.min(842, hx)), hy - 104, 26, 'rgba(0,0,0,.66)', '#fde68a');
      if (Math.random() < 0.6) spawnParts(hx + dir * 60, hy + 60, 2, ['#fbbf24', '#fde68a', '#fff'], { sp: 30, vy: 90, g: 160, shape: 's', size: 8 });
    } else { // tank advance
      var tp = Math.min(1, age / 3.6), te = 1 - Math.pow(1 - tp, 3);
      var tx = red ? -190 + te * 420 : 1222 - te * 420;
      var ty = 884;
      flX.save(); flX.translate(tx, ty); flX.scale(dir, 1);
      ell(0, 58, 132, 18, 'rgba(0,0,0,.3)');
      rr(-118, 6, 236, 52, 26); flX.fillStyle = '#292524'; flX.fill(); // tracks
      for (var wh = 0; wh < 5; wh++) {
        var wx = -88 + wh * 44;
        circ(wx, 32, 19, '#44403c'); circ(wx, 32, 8, '#a8a29e');
        flX.save(); flX.translate(wx, 32); flX.rotate(dir * age * 4);
        seg(-14, 0, 14, 0, 5, '#78716c'); seg(0, -14, 0, 14, 5, '#78716c'); flX.restore();
      }
      poly([[-104, 10], [92, 10], [122, -34], [-78, -34]], main); // hull
      poly([[-104, 10], [92, 10], [104, -12], [-92, -12]], dark);
      txt('★', -52, -14, 36, '#fbbf24');
      var recoil = m.firedAt && now - m.firedAt < 260 ? -14 : 0;
      rr(-58 + recoil, -86, 118, 56, 20); flX.fillStyle = main; flX.fill(); // turret
      rr(-58 + recoil, -86, 118, 20, 10); flX.fillStyle = dark; flX.fill();
      circ(-6 + recoil, -96, 20, dark); // hatch
      circ(-6 + recoil, -104, 15, SKINS[flHash(m.by) % SKINS.length]); // commander
      flX.fillStyle = dark; flX.beginPath(); flX.arc(-6 + recoil, -108, 16, Math.PI, 0); flX.closePath(); flX.fill();
      circ(-11 + recoil, -103, 2.8, '#1c1917'); circ(0 + recoil, -103, 2.8, '#1c1917');
      seg(52 + recoil, -62, 168 + recoil, -72, 17, '#292524'); // cannon
      rr(150 + recoil, -84, 26, 26, 7); flX.fillStyle = '#1c1917'; flX.fill();
      if (m.firedAt && now - m.firedAt < 180) {
        poly([[182, -72], [238, -96], [216, -72], [238, -48]], '#fbbf24');
        circ(196, -72, 17, '#fef08a');
      }
      flX.restore();
      plate('🛡️ ' + m.by + '’s Tank +30', tx, ty - 158, 27, 'rgba(0,0,0,.68)', '#fde68a');
      if (tp >= 1 && !m.firedAt) {
        m.firedAt = now;
        flTracers.push({ x: tx + dir * 182, y: ty - 72, tx: 516 + dir * 60, ty: 640, p: 0, big: true, team: m.team });
      }
      if (tp < 1 && Math.random() < 0.7)
        flParts.push({ x: tx - dir * 110, y: ty + 48, vx: -dir * 50, vy: -24, g: -10, life: 0, max: 0.9, size: 13, color: 'rgba(214,168,96,.55)', shape: 'c', rot: 0, vr: 0 });
    }
  }

  var flLast = performance.now();
  function flDraw(now) {
    requestAnimationFrame(flDraw);
    var dt = Math.min(0.05, (now - flLast) / 1000); flLast = now;
    var t = now / 1000;
    // ---- poll state for reactions (presentation only) ----
    ['red', 'blue'].forEach(function (team) {
      if (state.score[team] > flPrev[team]) {
        flFireUntil[team] = now + 750;
        var names = state.playerOrder.filter(function (n) { return state.players[n] && state.players[n].team === team; });
        for (var i = 0; i < 3; i++) {
          var pos = soldierPos(team, (Math.random() * Math.max(1, names.length)) | 0);
          flTracers.push({ x: pos.x + (team === 'red' ? 84 : -84), y: pos.y - 118,
            tx: 516 + (team === 'red' ? 90 : -90) + (Math.random() - 0.5) * 160,
            ty: 560 + Math.random() * 190, p: -i * 0.13, team: team });
        }
        flFloat('+' + (state.score[team] - flPrev[team]), team === 'red' ? 240 : 792, 520,
          team === 'red' ? '#fca5a5' : '#93c5fd', 44);
      }
      flPrev[team] = state.score[team];
    });
    var mTotal = state.machinesFired.small + state.machinesFired.medium + state.machinesFired.large;
    if (mTotal > flPrev.machines && state.lastMachine) {
      var tier = state.lastMachine.machine === 'Paratrooper' ? 'small'
        : state.lastMachine.machine === 'Helicopter' ? 'medium' : 'large';
      flMachine = { tier: tier, team: state.lastMachine.team, by: state.lastMachine.by, start: now };
    }
    flPrev.machines = mTotal;
    if (state.phase === 'victory' && Math.random() < 0.55)
      spawnParts(110 + Math.random() * 810, 90, 4,
        state.winner === 'red' ? ['#ef4444', '#fbbf24', '#fff', '#fca5a5'] : ['#3b82f6', '#fbbf24', '#fff', '#93c5fd'],
        { sp: 40, vy: 60, g: 120, shape: 'r', life: 2.2, size: 9 });
    if (state.phase === 'battle' && Math.random() < 0.012) { // ambient skirmish
      var ateam = Math.random() < 0.5 ? 'red' : 'blue';
      flFireUntil[ateam] = now + 500;
      var apos = soldierPos(ateam, (Math.random() * 6) | 0);
      flTracers.push({ x: apos.x + (ateam === 'red' ? 84 : -84), y: apos.y - 118,
        tx: 516 + (ateam === 'red' ? 120 : -120), ty: 580 + Math.random() * 160, p: 0, team: ateam });
    }
    if (Math.random() < 0.2)
      flParts.push({ x: Math.random() * FLW, y: 260 + Math.random() * 420, vx: 20 + Math.random() * 26, vy: 12 + Math.random() * 18, g: 0, life: 0, max: 4, size: 4 + Math.random() * 4, color: 'rgba(253,224,71,.75)', shape: 'l', rot: Math.random() * 7, vr: 2 });

    // ---- sky ----
    var sky = flX.createLinearGradient(0, 0, 0, 470);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(0.65, '#bae6fd'); sky.addColorStop(1, '#fef9c3');
    flX.fillStyle = sky; flX.fillRect(0, 0, FLW, 480);
    flX.save(); flX.translate(112, 88); flX.rotate(t * 0.05);
    for (var ray = 0; ray < 8; ray++) { flX.rotate(Math.PI / 4); poly([[0, -50], [12, -88], [-12, -88]], 'rgba(251,191,36,.5)'); }
    flX.restore();
    circ(112, 88, 44, '#fbbf24'); circ(112, 88, 36, '#fde68a');
    circ(99, 80, 5, '#92400e'); circ(125, 80, 5, '#92400e');
    flX.strokeStyle = '#92400e'; flX.lineWidth = 4; flX.beginPath(); flX.arc(112, 92, 14, Math.PI * 0.15, Math.PI * 0.85); flX.stroke();
    ell(87, 94, 8, 6, 'rgba(244,114,182,.6)'); ell(137, 94, 8, 6, 'rgba(244,114,182,.6)');
    [[330, 70, 0.85], [620, 52, 0.7], [880, 96, 0.95], [520, 130, 0.6]].forEach(function (cl, ci) {
      var cx = ((cl[0] + t * (8 + ci * 3)) % 1180) - 80, cy = cl[1], cs = cl[2];
      ell(cx, cy, 62 * cs, 26 * cs, 'rgba(255,255,255,.95)');
      ell(cx - 38 * cs, cy + 8 * cs, 40 * cs, 20 * cs, 'rgba(255,255,255,.9)');
      ell(cx + 40 * cs, cy + 8 * cs, 44 * cs, 21 * cs, 'rgba(255,255,255,.9)');
      ell(cx, cy - 16 * cs, 38 * cs, 24 * cs, '#fff');
    });
    for (var bd = 0; bd < 3; bd++) {
      var bx = ((bd * 380 + t * 30) % 1120) - 40, by = 150 + bd * 36 + Math.sin(t * 2 + bd) * 8, flap = Math.sin(t * 9 + bd * 2) * 7;
      seg(bx - 15, by + flap, bx, by, 4, '#334155'); seg(bx, by, bx + 15, by + flap, 4, '#334155');
    }
    ell(60, 440, 300, 80, '#65a30d'); ell(980, 440, 300, 80, '#65a30d');
    // ---- town buildings + clock tower ----
    drawBuilding(18, 196, 252, '#fde68a', '#b91c1c', '☕ CAFÉ', t, 1);
    drawBuilding(226, 176, 318, '#fecdd3', '#9a3412', '🧁 BAKERY', t, 4);
    drawBuilding(630, 176, 318, '#bfdbfe', '#1e40af', '📚 BOOKS', t, 7);
    drawBuilding(818, 196, 252, '#bbf7d0', '#166534', '🌻 FLORIST', t, 2);
    // clock tower center
    rr(446, 196, 140, 272, 8); flX.fillStyle = '#e7e5e4'; flX.fill();
    rr(446, 196, 34, 272, 8); flX.fillStyle = 'rgba(0,0,0,.12)'; flX.fill();
    poly([[430, 200], [516, 96], [602, 200]], '#7c2d12');
    poly([[430, 200], [516, 96], [516, 200]], 'rgba(0,0,0,.18)');
    seg(516, 96, 516, 62, 5, '#451a03');
    var wv2 = Math.sin(t * 5) * 6;
    poly([[516, 62], [568, 72 + wv2], [516, 86]], '#f59e0b');
    circ(516, 262, 44, '#fff7ed'); circ(516, 262, 44, 'rgba(0,0,0,0)');
    flX.strokeStyle = '#78350f'; flX.lineWidth = 7; flX.beginPath(); flX.arc(516, 262, 44, 0, 7); flX.stroke();
    for (var ck = 0; ck < 12; ck++) {
      var ca = ck * Math.PI / 6;
      seg(516 + Math.cos(ca) * 34, 262 + Math.sin(ca) * 34, 516 + Math.cos(ca) * 40, 262 + Math.sin(ca) * 40, 4, '#78350f');
    }
    seg(516, 262, 516 + Math.cos(t * 0.5 - 1.57) * 26, 262 + Math.sin(t * 0.5 - 1.57) * 26, 6, '#292524');
    seg(516, 262, 516 + Math.cos(t * 0.04 + 2) * 18, 262 + Math.sin(t * 0.04 + 2) * 18, 8, '#292524');
    circ(516, 262, 6, '#b91c1c');
    rr(486, 344, 60, 78, 26); flX.fillStyle = '#78350f'; flX.fill();
    rr(495, 353, 42, 60, 20); flX.fillStyle = '#fde68a'; flX.fill();
    plate('🏛️ TOWN HALL', 516, 446, 24, 'rgba(69,26,3,.88)', '#fde68a');
    // bunting between buildings
    [[214, 250, 446, 300], [586, 300, 818, 250]].forEach(function (bn, bi) {
      flX.strokeStyle = 'rgba(69,26,3,.7)'; flX.lineWidth = 3.5;
      flX.beginPath(); flX.moveTo(bn[0], bn[1]);
      flX.quadraticCurveTo((bn[0] + bn[2]) / 2, Math.max(bn[1], bn[3]) + 56, bn[2], bn[3]); flX.stroke();
      for (var bt = 0; bt < 7; bt++) {
        var bp = (bt + 0.5) / 7;
        var bxp = (1 - bp) * (1 - bp) * bn[0] + 2 * (1 - bp) * bp * (bn[0] + bn[2]) / 2 + bp * bp * bn[2];
        var byp = (1 - bp) * (1 - bp) * bn[1] + 2 * (1 - bp) * bp * (Math.max(bn[1], bn[3]) + 56) + bp * bp * bn[3];
        poly([[bxp - 14, byp], [bxp + 14, byp], [bxp, byp + 30]], ['#dc2626', '#fbbf24', '#2563eb', '#16a34a'][(bt + bi) % 4]);
      }
    });
    // ---- plaza ----
    var pz = flX.createLinearGradient(0, 460, 0, FLH);
    pz.addColorStop(0, '#d6c7a8'); pz.addColorStop(0.5, '#c2ab7e'); pz.addColorStop(1, '#a68a5b');
    flX.fillStyle = pz; flX.fillRect(0, 462, FLW, FLH - 462);
    flX.fillStyle = 'rgba(185,28,28,.20)'; flX.fillRect(0, 462, 392, FLH - 462);
    flX.fillStyle = 'rgba(29,78,216,.20)'; flX.fillRect(640, 462, 392, FLH - 462);
    for (var row2 = 0; row2 < 9; row2++) {
      var cy3 = 492 + row2 * 58, cw = 54 + row2 * 7;
      for (var col2 = 0; col2 < 14; col2++) {
        var cx3 = 30 + col2 * 76 + (row2 % 2) * 36;
        ell(cx3, cy3, cw / 2, 15 + row2 * 1.6, (row2 + col2) % 2 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.09)');
      }
    }
    seg(392, 462, 392, FLH, 5, 'rgba(255,255,255,.4)'); seg(640, 462, 640, FLH, 5, 'rgba(255,255,255,.4)');
    // lamp posts + trees
    [372, 660].forEach(function (lx) {
      seg(lx, 640, lx, 496, 8, '#292524');
      circ(lx, 482, 17, '#fef08a'); circ(lx, 482, 24, 'rgba(253,224,71,.28)');
      poly([[lx - 20, 472], [lx, 448], [lx + 20, 472]], '#292524');
      ell(lx, 644, 26, 8, 'rgba(0,0,0,.25)');
    });
    [[52, 560], [980, 560]].forEach(function (tr) {
      rr(tr[0] - 8, tr[1] - 56, 16, 60, 6); flX.fillStyle = '#78350f'; flX.fill();
      circ(tr[0] - 32, tr[1] - 96, 40, '#15803d'); circ(tr[0] + 32, tr[1] - 96, 40, '#16a34a');
      circ(tr[0], tr[1] - 134, 46, '#22c55e'); circ(tr[0] - 12, tr[1] - 110, 28, '#4ade80');
      circ(tr[0] - 28, tr[1] - 118, 6, '#ef4444'); circ(tr[0] + 24, tr[1] - 102, 6, '#ef4444');
    });
    drawFlagPole(404, 'red', t); drawFlagPole(628, 'blue', t);
    drawFountain(t);
    // crates + barrels
    [[330, 806], [668, 806]].forEach(function (cr, ci2) {
      rr(cr[0], cr[1], 62, 62, 6); flX.fillStyle = '#b45309'; flX.fill();
      seg(cr[0], cr[1], cr[0] + 62, cr[1] + 62, 6, '#92400e'); seg(cr[0] + 62, cr[1], cr[0], cr[1] + 62, 6, '#92400e');
      rr(cr[0] + (ci2 ? -58 : 66), cr[1] + 8, 44, 56, 12); flX.fillStyle = '#78350f'; flX.fill();
      seg(cr[0] + (ci2 ? -58 : 66), cr[1] + 26, cr[0] + (ci2 ? -14 : 110), cr[1] + 26, 6, '#451a03');
      seg(cr[0] + (ci2 ? -58 : 66), cr[1] + 48, cr[0] + (ci2 ? -14 : 110), cr[1] + 48, 6, '#451a03');
    });
    // ---- soldiers ----
    var flPlates = [];
    ['red', 'blue'].forEach(function (team) {
      var names = state.playerOrder.filter(function (n) {
        return state.players[n] && state.players[n].team === team;
      }).slice(0, SETTINGS.soldierCapPerTeam);
      names.forEach(function (name, i) {
        var pos = soldierPos(team, i);
        var pose = 'idle';
        if (state.phase === 'victory') pose = state.winner === team ? 'cheer' : 'idle';
        else if (now < flFireUntil[team]) pose = 'aim';
        drawSoldier(pos.x, pos.y, 0.7, name, team, t, pose);
        var p = state.players[name];
        flPlates.push([name + (p.ai ? '' : ' · ' + p.points), pos.x, pos.y + 28, team]);
      });
      if (!names.length) flPlates.push([(team === 'red' ? 'comment A!' : 'comment B!'),
        team === 'red' ? 230 : 802, 640, team]);
    });
    drawSandbags(52, 922, 300, t); drawSandbags(682, 922, 300, t);
    flPlates.forEach(function (pl) {
      plate(pl[0], pl[1], pl[2], 22, pl[3] === 'red' ? 'rgba(69,10,10,.92)' : 'rgba(23,37,84,.92)');
    });
    // tracers
    flTracers = flTracers.filter(function (a) { return a.p < 1; });
    flTracers.forEach(function (a) {
      a.p += dt * (a.big ? 1.7 : 3.2); if (a.p < 0) return;
      var ax = a.x + (a.tx - a.x) * a.p;
      var ay = a.y + (a.ty - a.y) * a.p - (a.big ? Math.sin(a.p * Math.PI) * 130 : 0);
      if (a.big) { circ(ax, ay, 13, '#292524'); circ(ax - 4, ay - 4, 5, '#78716c'); }
      else {
        var ang = Math.atan2(a.ty - a.y, a.tx - a.x);
        seg(ax - Math.cos(ang) * 34, ay - Math.sin(ang) * 34, ax, ay, 5, a.team === 'red' ? '#fca5a5' : '#93c5fd');
        circ(ax, ay, 5, '#fef08a');
      }
      if (a.p >= 1) spawnParts(a.tx, a.ty, a.big ? 40 : 9,
        a.big ? ['#f97316', '#ef4444', '#fbbf24', '#78716c'] : ['#fde68a', '#fff', '#a8a29e'],
        { sp: a.big ? 300 : 130, size: a.big ? 11 : 7 });
    });
    // gift machine on top
    if (flMachine && now - flMachine.start < 4600) drawMachine(flMachine, now, t);
    else flMachine = null;
    if (state.phase === 'pick') plate('🚩 Pick your flag — comment A/1 🔴 or B/2 🔵!', 516, 512, 28, 'rgba(0,0,0,.66)', '#fde68a');
    if (state.phase === 'sudden-death') plate('💀 SUDDEN DEATH — next point wins!', 516, 512, 30, 'rgba(69,10,10,.85)', '#fecaca');
    // ---- particles + floats ----
    flParts = flParts.filter(function (p) { return p.life < p.max; });
    flParts.forEach(function (p) {
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.rot += p.vr * dt;
      flX.save(); flX.globalAlpha = Math.max(0, 1 - p.life / p.max);
      flX.translate(p.x, p.y); flX.rotate(p.rot);
      if (p.shape === 'r') { flX.fillStyle = p.color; flX.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
      else if (p.shape === 's') txt('✦', 0, 0, p.size * 2.4, p.color);
      else if (p.shape === 'l') ell(0, 0, p.size, p.size * 0.55, p.color);
      else circ(0, 0, p.size / 2, p.color);
      flX.restore();
    });
    flFloats = flFloats.filter(function (f) { return f.life < f.max; });
    flFloats.forEach(function (f) {
      f.life += dt; f.y -= 56 * dt;
      flX.save(); flX.globalAlpha = Math.max(0, 1 - f.life / f.max);
      flX.shadowColor = 'rgba(0,0,0,.6)'; flX.shadowBlur = 8;
      txt(f.text, f.x, f.y, f.size, f.color || '#fff');
      flX.restore();
    });
  }
  requestAnimationFrame(flDraw);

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

/* ===== PASS-2 JUICE LAYER (presentation only — scoring/mechanics untouched) ===== */
(function(){
'use strict';
var CFG={"scene": "fl-town", "canvas": "fl-canvas", "feed": "fl-feed", "lb": "fl-leaderboard", "cta": "fl-cta", "a": "#f87171", "b": "#60a5fa", "glyphs": ["💥", "⭐", "🪂", "✨"], "faces": ["😤", "🤯", "🫡"], "prompt": "💬 A = 🔴 RED   ·   B = 🔵 BLUE — enlist & fire!", "attract": ["1️⃣ Comment A or B to enlist", "2️⃣ Every comment = your soldier fires +1", "3️⃣ 🎁 Gifts drop paratroopers, helis & tanks!"], "fl": {"comment": "🔫 fires +1!", "giftS": "🪂 paratrooper +5!", "giftM": "🚁 heli strike +15!", "giftL": "🛡️ TANK +30!", "like": "❤️ +ammo!", "share": "🔁 reinforcements +5!", "follow": "➕ enlists +5!"}, "base": 330, "wave": "square", "gentle": 0,hero:function(s){return [s.score.red+' — '+s.score.blue,'🔴 RED vs BLUE 🔵'];},tension:function(s){var d=Math.abs(s.score.red-s.score.blue); if(!s.winner&&d<=5&&(s.score.red+s.score.blue)>=20) return '🔥 NECK AND NECK — next gift swings it!'; if(!s.winner&&d>=40) return '⚠️ '+(s.score.red>s.score.blue?'Blue':'Red')+' needs a comeback gift!'; return '';},recapKey:function(s){return s.winner?('w'+s.roundNumber+s.winner):'';},recap:function(s){return '🏆 '+(s.winner==='red'?'🔴 RED':'🔵 BLUE')+' TAKES THE ROUND! · session '+s.sessionWins.red+'–'+s.sessionWins.blue;}};
var scene=document.getElementById(CFG.scene); if(!scene||!window.TikLive) return;
if(getComputedStyle(scene).position==='static') scene.style.position='relative';
var cv=document.createElement('canvas'); cv.className='p2-fx'; scene.appendChild(cv);
var ctx=cv.getContext('2d'); var W=0,H=0;
function size(){W=cv.width=scene.clientWidth||1032;H=cv.height=scene.clientHeight||900;}
size(); window.addEventListener('resize',size);
var hero=document.createElement('div');hero.className='p2-hero';
hero.innerHTML='<div class="p2-hero-num">—</div><div class="p2-hero-lab"></div>';scene.appendChild(hero);
var tension=document.createElement('div');tension.className='p2-tension hidden';scene.appendChild(tension);
var prompt=document.createElement('div');prompt.className='p2-prompt';prompt.textContent=CFG.prompt;scene.appendChild(prompt);
var comboEl=document.createElement('div');comboEl.className='p2-combo hidden';scene.appendChild(comboEl);
var recapEl=document.createElement('div');recapEl.className='p2-recap hidden';scene.appendChild(recapEl);
var attract=document.createElement('div');attract.className='p2-attract';
attract.innerHTML='<div class="p2-attract-title">👋 NEW HERE? HOW IT WORKS</div>'+CFG.attract.map(function(s,i){return '<div class="p2-step" data-i="'+i+'">'+s+'</div>';}).join('');
scene.appendChild(attract);
var mute=document.createElement('button');mute.className='p2-mute';mute.title='Sound on/off';
function muteLabel(){mute.textContent=TikLive.audio.isMuted()?'🔇':'🔊';} muteLabel();
mute.addEventListener('click',function(){TikLive.audio.setMuted(!TikLive.audio.isMuted());muteLabel();});
scene.appendChild(mute);
/* --- synth SFX tiers (own scale per game, respects engine mute) --- */
var AC=null;
function tone(f,d,type,g,delay,slide){ if(TikLive.audio.isMuted())return;
 try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)(); if(AC.state==='suspended')AC.resume();
 var t=AC.currentTime+(delay||0),o=AC.createOscillator(),gn=AC.createGain();
 o.type=type||CFG.wave;o.frequency.setValueAtTime(f,t);
 if(slide)o.frequency.exponentialRampToValueAtTime(slide,t+d);
 gn.gain.setValueAtTime(g||0.05,t);gn.gain.exponentialRampToValueAtTime(0.001,t+d);
 o.connect(gn);gn.connect(AC.destination);o.start(t);o.stop(t+d+0.03);}catch(e){} }
function sfx(kind,tier,chain){ var b=CFG.base,up=Math.pow(2,Math.min(chain||0,8)/12);
 if(kind==='comment')tone(b*1.5*up,0.09,CFG.wave,0.025,0,b*2*up);
 else if(kind==='like')tone(b*2,0.07,'sine',0.02);
 else if(kind==='share'||kind==='follow'){tone(b,0.12,CFG.wave,0.04);tone(b*1.5,0.16,CFG.wave,0.04,0.08);}
 else if(kind==='gift'){ var n=tier==='large'?5:tier==='medium'?3:2;
   for(var i=0;i<n;i++)tone(b*Math.pow(2,[0,4,7,12,16][i]/12)*up,0.22,CFG.wave,0.05,i*0.09);
   if(tier==='large'&&!CFG.gentle)tone(b/2,0.4,'sine',0.09,0,b/4); }
 else if(kind==='recap'){[0,4,7,12].forEach(function(s,i){tone(b*Math.pow(2,s/12),0.35,'triangle',0.055,i*0.13);});}
 else if(kind==='leader')tone(b*2,0.18,'triangle',0.05,0,b*3); }
/* --- particles w/ gravity, floating text, ambient parallax --- */
var parts=[],floats=[],rings=[],shake=0,squash=0,flash=0;
var ambient=[]; for(var i=0;i<26;i++)ambient.push({x:Math.random(),y:Math.random(),d:i%2,ph:Math.random()*6.28,sp:0.4+Math.random()*0.8,g:CFG.glyphs[i%CFG.glyphs.length]});
function burst(x,y,n,power){ for(var i=0;i<n;i++){var a=Math.random()*6.28,v=(0.5+Math.random())*power;
 parts.push({x:x,y:y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-power*0.55,g:CFG.gentle?0.05:0.16+Math.random()*0.08,
 rot:Math.random()*6.28,vr:(Math.random()-0.5)*0.25,life:1,decay:0.012+Math.random()*0.012,
 size:15+Math.random()*19,glyph:CFG.glyphs[(Math.random()*CFG.glyphs.length)|0]});}
 if(parts.length>150)parts.splice(0,parts.length-150); }
function floatText(txt,x,y,big,color){ var est=txt.length*(big?24:17);x=Math.max(est/2+10,Math.min(W-est/2-10,x)); floats.push({txt:txt,x:x,y:y,life:1,big:!!big,color:color||'#fff',vy:CFG.gentle?-0.55:-1.15});
 if(floats.length>6)floats.shift(); }
var gameCanvas=document.getElementById(CFG.canvas);
function applyShake(){ if(!gameCanvas)return;
 var dx=(Math.random()-0.5)*shake,dy=(Math.random()-0.5)*shake;
 var sy=1-squash*0.045,sx=1+squash*0.03;
 gameCanvas.style.transform='translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')';
 gameCanvas.style.transformOrigin='50% 100%'; }
var lastT=performance.now();
function frame(now){ requestAnimationFrame(frame); var dt=Math.min(50,now-lastT)/16.7; lastT=now;
 if(!W||document.hidden)return; ctx.clearRect(0,0,W,H); var t=now/1000;
 /* parallax ambient: far layer small/slow, near layer bigger/faster */
 ambient.forEach(function(p){ var drift=(p.y+t*0.008*p.sp*(p.d?1.8:0.7))%1;
   var x=(p.x+Math.sin(t*p.sp+p.ph)*0.012*(p.d?2:1))*W, y=(CFG.gentle?1-drift:drift)*H;
   ctx.save();ctx.globalAlpha=p.d?0.16:0.08;ctx.font=(p.d?30:18)+'px serif';
   ctx.textAlign='center';ctx.fillText(p.g,x,y);ctx.restore(); });
 /* light sweep */
 var sw=((t*0.05)%1.6)-0.3, grd=ctx.createLinearGradient(sw*W,0,(sw+0.25)*W,H);
 grd.addColorStop(0,'rgba(255,255,255,0)');grd.addColorStop(0.5,'rgba(255,255,255,0.05)');grd.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=grd;ctx.fillRect(0,0,W,H);
 /* anticipation rings */
 rings=rings.filter(function(r){return r.life>0;});
 rings.forEach(function(r){r.life-=0.045*dt;ctx.save();ctx.globalAlpha=Math.max(0,r.life)*0.9;
  ctx.strokeStyle=CFG.a;ctx.lineWidth=5;ctx.beginPath();
  ctx.arc(r.x,r.y,30+(1-r.life)*r.max,0,6.29);ctx.stroke();ctx.restore();});
 /* particles */
 parts=parts.filter(function(p){return p.life>0&&p.y<H+60;});
 parts.forEach(function(p){p.vy+=p.g*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.life-=p.decay*dt;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.globalAlpha=Math.min(1,p.life*1.6);
  ctx.font=p.size+'px serif';ctx.textAlign='center';ctx.fillText(p.glyph,0,0);ctx.restore();});
 /* floating score text w/ squash-pop */
 floats=floats.filter(function(f){return f.life>0;});
 floats.forEach(function(f){f.y+=f.vy*dt;f.life-=0.017*dt;
  var age=1-f.life,pop=age<0.18?0.6+ (age/0.18)*0.55:1.15-Math.min(0.15,(age-0.18)*0.4);
  ctx.save();ctx.translate(f.x,f.y);ctx.scale(pop,2-pop>1.25?1.25:2-pop);
  ctx.globalAlpha=Math.min(1,f.life*2);ctx.font='900 '+(f.big?42:28)+'px system-ui,sans-serif';
  ctx.textAlign='center';ctx.lineWidth=7;ctx.strokeStyle='rgba(0,0,0,0.65)';
  ctx.strokeText(f.txt,0,0);ctx.fillStyle=f.color;ctx.fillText(f.txt,0,0);ctx.restore();});
 if(flash>0){ctx.fillStyle='rgba(255,240,200,'+(flash*0.35)+')';ctx.fillRect(0,0,W,H);flash-=0.06*dt;}
 if(shake>0.2||Math.abs(squash)>0.02){applyShake();shake*=Math.pow(0.82,dt);squash*=Math.pow(0.80,dt);
  if(shake<=0.2&&Math.abs(squash)<=0.02&&gameCanvas)gameCanvas.style.transform='';}
}
requestAnimationFrame(frame);
/* --- combo chain --- */
var chain=0,lastEv=0,lastBlip=0,interacted=false,idleSince=Date.now();
function bumpCombo(now){ chain=(now-lastEv<3500)?chain+1:1; lastEv=now;
 if(chain>=3){comboEl.textContent=CFG.gentle?('🤍 x'+chain+' TOGETHER'):('🔥 x'+chain+' COMBO');comboEl.classList.remove('hidden');
  comboEl.classList.remove('p2-pop');void comboEl.offsetWidth;comboEl.classList.add('p2-pop');}
 else comboEl.classList.add('hidden'); }
setInterval(function(){ if(Date.now()-lastEv>3500){chain=0;comboEl.classList.add('hidden');}
 /* attract teaching: show until first interaction, re-show after 45s idle */
 var show=!interacted||(Date.now()-idleSince>45000);
 attract.classList.toggle('hidden',!show);
 if(show){var step=((Date.now()/2600)|0)%3;
  attract.querySelectorAll('.p2-step').forEach(function(el,i){el.classList.toggle('on',i===step);});}
},400);
/* --- event reactions: anticipation -> burst -> follow-through --- */
TikLive.on('*',function(ev){ var now=Date.now(); interacted=true; idleSince=now;
 var name=(ev.viewer&&ev.viewer.name)||'Viewer';
 var x=W*(0.25+Math.random()*0.5), y=H*(0.35+Math.random()*0.3);
 if(ev.type==='gift'){ bumpCombo(now); var tier=ev.tier||'small';
   var label=tier==='large'?CFG.fl.giftL:tier==='medium'?CFG.fl.giftM:CFG.fl.giftS;
   var face=tier==='large'?CFG.faces[2]:tier==='medium'?CFG.faces[1]:CFG.faces[0];
   var wind=tier==='large'?450:tier==='medium'?300:0;
   if(wind){rings.push({x:x,y:y,life:1,max:tier==='large'?190:120});
     floatText(face+' '+name+'…',x,y-70,tier==='large',CFG.a);}
   setTimeout(function(){ sfx('gift',tier,chain);
     burst(x,y,tier==='large'?22:tier==='medium'?13:7,tier==='large'?7.5:tier==='medium'?5:3.2);
     floatText(name+' '+label,x,y-40,tier!=='small',tier==='large'?CFG.a:'#fff');
     if(!CFG.gentle){shake=tier==='large'?16:tier==='medium'?8:3;squash=tier==='large'?1:0.55;}
     else squash=0.25;
     if(tier==='large')flash=1;
     hero.classList.remove('p2-pop');void hero.offsetWidth;hero.classList.add('p2-pop');
   },wind);
 } else if(ev.type==='comment'){ bumpCombo(now);
   if(now-lastBlip>350){sfx('comment',null,chain);lastBlip=now;}
   burst(x,y,4,2.0); if(chain%2===1)floatText(name+' '+CFG.fl.comment,x,y,false,CFG.b);
 } else if(ev.type==='like'){ if(now-lastBlip>600){sfx('like');lastBlip=now;}
   burst(W*(0.15+Math.random()*0.7),H*0.75,Math.min(10,3+((ev.count||1)/10|0)),2.6);
 } else if(ev.type==='share'||ev.type==='follow'){ bumpCombo(now); sfx(ev.type,null,chain);
   burst(x,y,16,4.2); floatText(name+' '+(ev.type==='share'?CFG.fl.share:CFG.fl.follow),x,y-30,true,CFG.b);
   squash=CFG.gentle?0.2:0.6;
 } else if(ev.type==='join'){ floatText('👋 '+name,x,H*0.8,false,'#fff'); }
});
/* --- hero counter (count-up tween), tension, recap, rank-change --- */
var lastLeaderFloat=0; var heroNum=hero.querySelector('.p2-hero-num'),heroLab=hero.querySelector('.p2-hero-lab');
var shownVal=null,targetVal=null,prevRecapKey=null,prevLeader='',recapTimer=0;
function state(){ try{return window.__tiklive.state();}catch(e){return null;} }
setInterval(function(){ var s=state(); if(!s)return;
 try{ var h=CFG.hero(s); heroLab.textContent=h[1];
   var m=String(h[0]).match(/-?\d[\d,]*/);
   if(m&&String(h[0]).replace(/[\d,]+/g,'#').split('#').length<=2){
     targetVal=parseFloat(m[0].replace(/,/g,''));
     if(shownVal===null)shownVal=targetVal;
     heroNum.dataset.tpl=String(h[0]).replace(/[\d,]+/,'{n}');
   } else { heroNum.textContent=h[0]; shownVal=targetVal=null; }
 }catch(e){}
 try{ var tn=CFG.tension(s)||'';
   tension.textContent=tn; tension.classList.toggle('hidden',!tn);
 }catch(e){}
 try{ var k=CFG.recapKey(s);
   if(prevRecapKey!==null&&k&&k!==prevRecapKey){ var txt=CFG.recap(s);
     recapEl.textContent=txt; recapEl.classList.remove('hidden');
     recapEl.classList.remove('p2-pop');void recapEl.offsetWidth;recapEl.classList.add('p2-pop');
     sfx('recap'); burst(W*0.18,H*0.55,CFG.gentle?10:24,6); burst(W*0.82,H*0.55,CFG.gentle?10:24,6);
     if(!CFG.gentle)shake=10; flash=0.8;
     clearTimeout(recapTimer); recapTimer=setTimeout(function(){recapEl.classList.add('hidden');},5200);
   }
   if(k)prevRecapKey=k; else if(prevRecapKey===null)prevRecapKey='';
 }catch(e){}
 var lb=document.getElementById(CFG.lb);
 if(lb&&lb.children.length){ var lead=(lb.children[0].textContent||'').replace(/\s+/g,' ').trim();
   if(prevLeader&&lead&&lead!==prevLeader){ lb.classList.remove('p2-rankflash');void lb.offsetWidth;
     lb.classList.add('p2-rankflash'); if(Date.now()-lastLeaderFloat>3000){lastLeaderFloat=Date.now();floatText(CFG.gentle?'🕊️ with gratitude':'👑 NEW LEADER!',W/2,H*0.30,true,CFG.a);sfx('leader');} }
   if(lead)prevLeader=lead; }
},300);
setInterval(function(){ if(targetVal===null||shownVal===null)return;
 var d=targetVal-shownVal; if(Math.abs(d)<0.6){shownVal=targetVal;}
 else shownVal+=d*(Math.abs(d)>25?0.65:0.38);
 heroNum.textContent=(heroNum.dataset.tpl||'{n}').replace('{n}',Math.round(shownVal).toLocaleString('en-US'));
},50);
})();
