/* Territory Plus — viewers comment a country NUMBER to join; their
   glossy ball rolls the schematic map painting cells in that colour,
   and gifts send storm squads at the nearest enemy castle. Most map
   painted at the timer wins (castles = tiebreaker). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every "not stated / suggested default" value from the prompt is an
  // editable entry here. TEST-SHORTENED timers keep real-stream values
  // in the comment beside them.
  var SETTINGS = {
    gameId: '115-territory-plus',
    // Numbered country list the streamer edits: comment "1".."6" joins.
    // home = castle position in normalised map coords (0..1).
    countries: [
      { name: 'Brazil',    flag: '🇧🇷', color: '#22c55e', home: [0.28, 0.68] },
      { name: 'India',     flag: '🇮🇳', color: '#f97316', home: [0.68, 0.46] },
      { name: 'USA',       flag: '🇺🇸', color: '#3b82f6', home: [0.15, 0.32] },
      { name: 'Japan',     flag: '🇯🇵', color: '#e11d48', home: [0.90, 0.34] },
      { name: 'Canada',    flag: '🇨🇦', color: '#a855f7', home: [0.16, 0.14] },
      { name: 'Australia', flag: '🇦🇺', color: '#eab308', home: [0.86, 0.74] }
    ],
    lobbyMs: 3500,          // TEST-SHORTENED (real: 45000 join lobby)
    warMs: 8000,            // TEST-SHORTENED (real: 300000 = 5 min)
    ceremonyMs: 6000,       // TEST-SHORTENED (real: 12000 winner banner)
    finalWarningMs: 3000,   // TEST-SHORTENED (real: 60000 final minute)
    minCountriesToStart: 2, // one-country room waits in the lobby
    winMetric: 'area',      // 'area' (painted %) or 'castles'; other = tiebreaker
    allowSwitch: true,      // comment a new number to switch country
    // Gift -> storm squad mapping (suggested default, not stated).
    // All gifts HELP the gifter's country (no sabotage job); flip
    // stormTarget to change which enemy castle squads run at.
    giftBalls: { small: 1, medium: 3, large: 6 },
    megaCoinsThreshold: 2000, megaBalls: 10, // gift >= 2000 = mega squad
    stormTarget: 'nearest-enemy', // or 'weakest-enemy'
    stormDamage: { small: 12, medium: 14, large: 16, mega: 18 },
    giftGapMs: 350,         // FIFO gift pacing; overflow queues, never drops
    unjoinedGift: 'weakest', // 'weakest' = auto-join weakest country;
                             // 'prompt-hold' = hold gift until they comment a number
    castleHp: 100, castleCount: 6, // one castle per country home
    castleCaptureHp: 60,    // HP a captured castle reopens with
    paintRadiusCells: 1.5,  // paint brush under each ball
    ballSpeed: 150,         // px/sec wander (test scale; real: 90)
    stormSpeed: 260,        // px/sec while storming a castle
    ballCapPerCountry: 14, ballCapTotal: 60,
    tempBallMs: 9000,       // gift/follow/share balls roll this long
    likePaint: true, likesPerPatch: 50, likePatchCells: 3,
    followBall: true,       // follow spawns a flag ball (auto-join weakest)
    shareBall: true,        // share sends one bonus ball
    // Unattended fallback: bot balls keep the map moving when the room
    // is quiet and fill the lobby so a round can start. Any viewer
    // event pre-empts bots for quietMs; gifts never trigger them.
    fallbackBots: true,
    quietMs: 5000,          // TEST-SHORTENED (real: 20000)
    botIntervalMs: 2600,
    rngSeed: 115, randomizeSeedOnLoad: false,
    leaderboardRows: 5, saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ map grid
  var COLS = 60, ROWS = 40;
  var MAP = { x: 26, y: 74, w: 980, h: 640 }; // inside 1032x880 canvas
  // Schematic continents (ellipse union) — no GeoJSON, no tiles.
  var LAND = [
    [0.16, 0.30, 0.17, 0.20], [0.13, 0.13, 0.13, 0.10], // N America
    [0.27, 0.68, 0.10, 0.19], [0.30, 0.52, 0.07, 0.09], // S America
    [0.52, 0.25, 0.10, 0.13], [0.55, 0.55, 0.11, 0.20], // Europe, Africa
    [0.74, 0.29, 0.19, 0.20], [0.68, 0.46, 0.07, 0.12], // Asia, India
    [0.79, 0.58, 0.08, 0.10], [0.86, 0.74, 0.10, 0.11], // SE Asia, Australia
    [0.90, 0.34, 0.045, 0.10], [0.44, 0.16, 0.05, 0.07] // Japan, Greenland-ish
  ];
  function isLand(cx, cy) {
    var nx = (cx + 0.5) / COLS, ny = (cy + 0.5) / ROWS;
    for (var i = 0; i < LAND.length; i++) {
      var e = LAND[i], dx = (nx - e[0]) / e[2], dy = (ny - e[1]) / e[3];
      if (dx * dx + dy * dy <= 1) return true;
    }
    return false;
  }
  function cellXY(cx, cy) {
    return [MAP.x + (cx + 0.5) * MAP.w / COLS, MAP.y + (cy + 0.5) * MAP.h / ROWS];
  }
  function homeXY(idx) {
    var h = SETTINGS.countries[idx].home;
    return [MAP.x + h[0] * MAP.w, MAP.y + h[1] * MAP.h];
  }

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'lobby', round: 1, wins: {}, outcome: null, winner: null,
      phaseEndsAt: Date.now() + SETTINGS.lobbyMs, finalWarned: false,
      grid: [], landCells: 0, cells: [], joiners: [], captures: [],
      castles: [], balls: [], spawnQueue: [], giftQueue: [], nextGiftAt: 0,
      teams: {}, viewers: {}, painters: {}, likeBank: {}, heldGifts: {},
      lastHumanAt: 0, lastBotAt: 0, botSeq: 0, castlesTaken: 0,
      lastEvent: null, rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('tp-feed').appendChild(feed.root);
  $('tp-board').appendChild(board.root);
  var canvas = $('tp-canvas');
  // Pass-2 juice (presentation only).
  var shakeUntil = 0, shakeAmp = 0, hitStopUntil = 0;
  var canvasFloats = [], prevLeader = -1, prevBoardOrder = [], shownBoardVals = {};
  var shownPct = SETTINGS.countries.map(function () { return 0; });
  var giftChain = 0, giftChainUntil = 0, lastGiftChainAt = 0;
  var attractStep = 0, lastAttractAt = 0;
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(190, Math.min(842, x)), y: y, vy: -145, born: now(), life: 1700,
      color: color || '#fff', size: size || 42 });
    if (canvasFloats.length > 22) canvasFloats.shift();
  }
  var ctx = canvas.getContext('2d');

  // country strip (built once, updated in place)
  var countryEls = SETTINGS.countries.map(function (c, i) {
    var d = TikLive.el('div', 'tp-country');
    d.style.background = c.color;
    d.innerHTML = '<div class="tp-country-num">' + (i + 1) + '</div>' +
      '<div class="tp-country-name">' + c.flag + ' ' + TikLive.escapeHtml(c.name) + '</div>' +
      '<div class="tp-country-meta">0% · 👥0 · 🏰1</div>' +
      '<div class="tp-country-bar"><div class="tp-country-fill" style="width:0%"></div></div>';
    $('tp-countries').appendChild(d);
    return { root: d, meta: d.querySelector('.tp-country-meta'),
             fill: d.querySelector('.tp-country-fill') };
  });

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function setStatus(t) { $('tp-status').textContent = t; }
  function setMoment(t) { $('tp-moment').textContent = t; }
  function setBanner(t, cls) { var b = $('tp-banner'); b.textContent = t; b.className = cls || ''; }
  function country(i) { return SETTINGS.countries[i]; }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function pct(i) { return state.landCells ? state.cells[i] / state.landCells * 100 : 0; }
  function castlesHeld(i) {
    return state.castles.filter(function (c) { return c.owner === i; }).length;
  }
  function leaderIdx() {
    var best = 0;
    for (var i = 1; i < SETTINGS.countries.length; i++) {
      var a = SETTINGS.winMetric === 'castles' ? castlesHeld(i) : pct(i);
      var b = SETTINGS.winMetric === 'castles' ? castlesHeld(best) : pct(best);
      if (a > b || (a === b && pct(i) > pct(best))) best = i;
    }
    return best;
  }
  function weakestIdx() {
    var best = 0;
    for (var i = 1; i < SETTINGS.countries.length; i++) {
      if (state.joiners[i] < state.joiners[best] ||
          (state.joiners[i] === state.joiners[best] && pct(i) < pct(best))) best = i;
    }
    return best;
  }
  function score(name, pts) { state.painters[name] = (state.painters[name] || 0) + pts; }
  function boardRows() {
    return Object.keys(state.painters).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: Math.round(state.painters[name]) };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function pop(xPct, yPct, text) {
    var el = document.createElement('div');
    el.className = 'tp-pop';
    el.textContent = text;
    el.style.left = xPct + '%'; el.style.top = yPct + '%';
    $('tp-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 2700);
  }
  function confetti(n, glyphs) {
    var fx = $('tp-fx');
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'tp-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%'; d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2900); })(d);
    }
  }

  // ------------------------------------------------------------ painting
  function paintAt(px, py, idx, radiusCells, ownerName) {
    var cx = Math.floor((px - MAP.x) / MAP.w * COLS);
    var cy = Math.floor((py - MAP.y) / MAP.h * ROWS);
    var r = Math.ceil(radiusCells), changed = 0;
    for (var y = cy - r; y <= cy + r; y++) {
      for (var x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        if (Math.hypot(x - cx, y - cy) > radiusCells) continue;
        var cell = state.grid[y * COLS + x];
        if (cell === -2 || cell === idx) continue; // sea or already ours
        if (cell >= 0) state.cells[cell]--;
        state.grid[y * COLS + x] = idx;
        state.cells[idx]++;
        changed++;
      }
    }
    if (changed && ownerName) score(ownerName, changed);
    return changed;
  }
  function paintPatch(idx, ownerName) {
    // like-patch: splat near a random own cell (or the home castle)
    var own = [];
    for (var i = 0; i < state.grid.length; i++) if (state.grid[i] === idx) own.push(i);
    var px, py;
    if (own.length) {
      var c = own[Math.floor(rng() * own.length)];
      var xy = cellXY(c % COLS, Math.floor(c / COLS));
      px = xy[0] + (rng() - 0.5) * 90; py = xy[1] + (rng() - 0.5) * 90;
    } else { var h = homeXY(idx); px = h[0]; py = h[1]; }
    return paintAt(px, py, idx, SETTINGS.likePatchCells, ownerName);
  }

  // ------------------------------------------------------------ balls
  function ballsOf(idx) {
    return state.balls.filter(function (b) { return b.country === idx; }).length;
  }
  function spawnBall(opts) {
    if (ballsOf(opts.country) >= SETTINGS.ballCapPerCountry ||
        state.balls.length >= SETTINGS.ballCapTotal) {
      state.spawnQueue.push(opts); // cap holds, excess queues — never drops
      return null;
    }
    var h = homeXY(opts.country);
    var ang = rng() * Math.PI * 2;
    var ball = {
      country: opts.country, owner: opts.owner, bot: !!opts.bot,
      x: opts.x != null ? opts.x : h[0] + (rng() - 0.5) * 60,
      y: opts.y != null ? opts.y : h[1] + (rng() - 0.5) * 60,
      vx: Math.cos(ang) * SETTINGS.ballSpeed, vy: Math.sin(ang) * SETTINGS.ballSpeed,
      mode: opts.target != null ? 'storm' : 'wander',
      target: opts.target != null ? opts.target : -1,
      damage: opts.damage || 0, flag: !!opts.flag,
      expiresAt: opts.ttlMs ? now() + opts.ttlMs : 0
    };
    state.balls.push(ball);
    return ball;
  }
  function drainSpawnQueue() {
    var i = 0;
    while (i < state.spawnQueue.length) {
      var q = state.spawnQueue[i];
      if (ballsOf(q.country) < SETTINGS.ballCapPerCountry &&
          state.balls.length < SETTINGS.ballCapTotal) {
        state.spawnQueue.splice(i, 1);
        spawnBall(q);
      } else i++;
    }
  }
  function pickStormTarget(idx, fromX, fromY) {
    var enemies = state.castles.filter(function (c) { return c.owner !== idx; });
    if (!enemies.length) return -1;
    enemies.sort(function (a, b) {
      if (SETTINGS.stormTarget === 'weakest-enemy') return a.hp - b.hp;
      return Math.hypot(a.x - fromX, a.y - fromY) - Math.hypot(b.x - fromX, b.y - fromY);
    });
    return enemies[0].id;
  }
  function damageCastle(castle, dmg, attackerIdx, byName) {
    if (castle.owner === attackerIdx) return;
    castle.hp -= dmg;
    castle.hitAt = now();
    addShake(4, 200);
    score(byName, dmg);
    TikLive.audio.thud();
    pop(castle.x / canvas.width * 100, castle.y / canvas.height * 100,
      '💥 -' + dmg + ' ' + country(castle.owner).flag);
    if (castle.hp > 0) {
      setStatus('🏰 ' + byName + ' storms ' + country(castle.owner).flag + ' ' +
        country(castle.owner).name + ' castle — ' + Math.max(0, Math.round(castle.hp)) + ' HP left!');
      return;
    }
    var old = castle.owner;
    castle.owner = attackerIdx;
    castle.hp = SETTINGS.castleCaptureHp;
    state.captures[attackerIdx]++;
    state.castlesTaken++;
    paintAt(castle.x, castle.y, attackerIdx, 4, byName);
    setBanner('🏰 ' + country(attackerIdx).flag + ' ' + country(attackerIdx).name.toUpperCase() +
      ' CAPTURES THE ' + country(old).name.toUpperCase() + ' CASTLE!', 'win');
    setStatus('🎺 ' + byName + ' took the castle for ' + country(attackerIdx).name + '!');
    feed.push({ viewer: state.viewers[byName],
      text: '🏰 captured ' + country(old).flag + ' castle for ' + country(attackerIdx).flag });
    confetti(18, ['🏰', '🎉', country(attackerIdx).flag]);
    addShake(13, 500); hitStopUntil = now() + 100;
    canvasFloat('🏰 CAPTURED!', castle.x, Math.max(90, castle.y - 110),
      country(attackerIdx).color, 58);
    TikLive.audio.fanfare();
    save();
  }

  // ------------------------------------------------------------ joining
  function joinCountry(viewer, idx, how) {
    var prev = state.teams[viewer.name];
    if (prev === idx) {
      setStatus(country(idx).flag + ' ' + viewer.name + ' is already ' + country(idx).name + '!');
      return false;
    }
    if (prev != null && !SETTINGS.allowSwitch) {
      setStatus('🔒 ' + viewer.name + ' is locked to ' + country(prev).name + ' this round.');
      return false;
    }
    if (prev != null) {
      state.joiners[prev]--;
      state.balls.forEach(function (b) {
        if (b.owner === viewer.name && !b.bot) b.country = idx;
      });
    }
    state.teams[viewer.name] = idx;
    state.joiners[idx]++;
    state.lastEvent = 'join:' + viewer.name + ':' + country(idx).name;
    if (prev == null) spawnBall({ country: idx, owner: viewer.name });
    score(viewer.name, 5);
    setStatus(country(idx).flag + ' ' + viewer.name + ' joins ' + country(idx).name +
      ' (' + (idx + 1) + ') — ball rolling' + (how ? ' ' + how : '') + '!');
    feed.push({ viewer: viewer, text: country(idx).flag + ' joined ' + country(idx).name });
    pop(18 + idx * 13, 26, country(idx).flag + ' ' + viewer.name);
    TikLive.audio.pop();
    // release any gifts held under prompt-and-hold
    var held = state.heldGifts[viewer.name];
    if (held && held.length) {
      delete state.heldGifts[viewer.name];
      held.forEach(function (g) { state.giftQueue.push(g); });
      feed.push({ viewer: viewer, text: '🎁 held gift released!' });
    }
    render();
    return true;
  }
  function ensureTeam(viewer, why) {
    var idx = state.teams[viewer.name];
    if (idx != null) return idx;
    idx = weakestIdx();
    joinCountry(viewer, idx, why || '(auto-joined weakest)');
    return idx;
  }
  function flashList() {
    countryEls.forEach(function (e) {
      e.root.classList.remove('flash');
      void e.root.offsetWidth;
      e.root.classList.add('flash');
    });
  }

  // ------------------------------------------------------------ round flow
  function resetMap() {
    state.grid = new Array(COLS * ROWS);
    state.landCells = 0;
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) {
      var land = isLand(x, y);
      state.grid[y * COLS + x] = land ? -1 : -2;
      if (land) state.landCells++;
    }
    state.cells = SETTINGS.countries.map(function () { return 0; });
    state.joiners = SETTINGS.countries.map(function () { return 0; });
    state.captures = SETTINGS.countries.map(function () { return 0; });
    state.castles = SETTINGS.countries.slice(0, SETTINGS.castleCount).map(function (c, i) {
      var h = homeXY(i);
      return { id: i, owner: i, hp: SETTINGS.castleHp, x: h[0], y: h[1] };
    });
    state.balls = []; state.teams = {}; // spawn/gift queues carry over — paid gifts never drop
    state.castlesTaken = 0; state.winner = null; state.outcome = null;
    state.finalWarned = false;
    SETTINGS.countries.forEach(function (c, i) {
      var h = homeXY(i);
      paintAt(h[0], h[1], i, 4, null);
    });
  }
  function startLobby() {
    resetMap();
    state.phase = 'lobby';
    state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    $('tp-ceremony').classList.add('hidden');
    setBanner('💬 COMMENT A NUMBER 1–' + SETTINGS.countries.length + ' TO JOIN!');
    setStatus('Round ' + state.round + ' lobby — pick your country number above!');
    setMoment('🎁 gift = castle-storm squad · ❤️ ' + SETTINGS.likesPerPatch +
      ' likes = paint patch · 🔁 share = bonus ball · ➕ follow = flag ball');
    feed.push({ text: '🗺️ Round ' + state.round + ' lobby open — comment a number!' });
    render();
  }
  function countriesWithJoiners() {
    return state.joiners.filter(function (n) { return n > 0; }).length;
  }
  function botJoin() {
    state.botSeq++;
    var name = 'Bot-' + state.botSeq;
    var viewer = rememberViewer({ name: name, photoUrl: '' });
    joinCountry(viewer, weakestIdx(), '(bot)');
    return viewer;
  }
  function startWar() {
    if (countriesWithJoiners() < SETTINGS.minCountriesToStart) {
      if (SETTINGS.fallbackBots) {
        while (countriesWithJoiners() < SETTINGS.minCountriesToStart) botJoin();
      } else {
        state.phaseEndsAt = now() + 3000;
        setBanner('⏳ WAITING — need ' + SETTINGS.minCountriesToStart + '+ countries! Comment a number!');
        return;
      }
    }
    state.phase = 'war';
    state.phaseEndsAt = now() + SETTINGS.warMs;
    setBanner('⚔️ WAR! Paint the map — most territory wins!');
    setStatus('⚪ Balls rolling! Gifts storm the nearest enemy castle.');
    feed.push({ text: '⚔️ War started — round ' + state.round });
    addShake(7, 380);
    canvasFloat('⚔️ WAR!', 516, 300, '#fca5a5', 88);
    TikLive.audio.beep(784, 220);
    render();
  }
  function endRound() {
    state.phase = 'ceremony';
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    var ranked = SETTINGS.countries.map(function (c, i) {
      return { i: i, pct: pct(i), castles: castlesHeld(i), captures: state.captures[i] };
    }).sort(function (a, b) {
      var ka = SETTINGS.winMetric === 'castles' ? a.castles : a.pct;
      var kb = SETTINGS.winMetric === 'castles' ? b.castles : b.pct;
      if (kb !== ka) return kb - ka;
      var ta = SETTINGS.winMetric === 'castles' ? a.pct : a.castles;
      var tb = SETTINGS.winMetric === 'castles' ? b.pct : b.castles;
      return tb - ta;
    });
    var top = ranked[0], second = ranked[1];
    var shared = second && Math.abs(top.pct - second.pct) < 0.05 &&
      top.castles === second.castles;
    state.winner = shared ? null : country(top.i).name;
    state.outcome = shared ? 'shared-victory' : 'winner:' + country(top.i).name;
    if (!shared) state.wins[country(top.i).name] = (state.wins[country(top.i).name] || 0) + 1;
    $('tp-ceremony-emoji').textContent = shared ? '🤝🏆' : country(top.i).flag + '🏆';
    $('tp-ceremony-title').textContent = shared ? 'SHARED VICTORY!'
      : country(top.i).name.toUpperCase() + ' WINS!';
    $('tp-ceremony-sub').textContent = 'Round ' + state.round + ' — ' +
      top.pct.toFixed(1) + '% of the map · 🏰 ' + top.castles + ' castles held';
    $('tp-ceremony-stand').innerHTML = ranked.map(function (r, n) {
      return (n + 1) + '. ' + country(r.i).flag + ' <b>' + TikLive.escapeHtml(country(r.i).name) +
        '</b> ' + r.pct.toFixed(1) + '% · 🏰' + r.castles + ' · 👥' + state.joiners[r.i];
    }).join('<br>');
    $('tp-ceremony-recap').textContent = '📊 Round recap: ' + state.castlesTaken +
      ' castles captured · ' + TikLive.fmtNum(state.totalGifts) + ' gifts · ' +
      TikLive.fmtNum(state.totalLikes) + ' likes · top painter ' +
      ((boardRows()[0] || {}).name || '—');
    addShake(9, 460);
    $('tp-ceremony').classList.remove('hidden');
    setBanner('🏆 ' + (shared ? 'SHARED VICTORY' : country(top.i).flag + ' ' +
      country(top.i).name.toUpperCase() + ' DOMINATES THE MAP!'), 'win');
    feed.push({ text: '🏆 ' + (shared ? 'Shared victory' : country(top.i).name + ' wins') +
      ' with ' + top.pct.toFixed(1) + '%' });
    confetti(34, ['🎉', '🏆', '⚪', country(top.i).flag]);
    TikLive.audio.fanfare();
    save();
    render();
  }
  function nextRound() { state.round++; startLobby(); }

  // ------------------------------------------------------------ gifts
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var idx = state.teams[viewer.name];
    if (idx == null) {
      if (SETTINGS.unjoinedGift === 'prompt-hold') {
        (state.heldGifts[viewer.name] = state.heldGifts[viewer.name] || []).push(g);
        flashList();
        setStatus('🎁 ' + viewer.name + ' — comment your country NUMBER to release your gift squad!');
        feed.push({ viewer: viewer, text: '🎁 gift held — pick a number!' });
        render();
        return;
      }
      idx = ensureTeam(viewer, '(gift auto-join)');
    }
    var mega = g.coins >= SETTINGS.megaCoinsThreshold;
    var count = mega ? SETTINGS.megaBalls : SETTINGS.giftBalls[g.tier];
    var dmg = mega ? SETTINGS.stormDamage.mega : SETTINGS.stormDamage[g.tier];
    var mine = state.balls.filter(function (b) { return b.owner === viewer.name; })[0];
    var sx = mine ? mine.x : homeXY(idx)[0], sy = mine ? mine.y : homeXY(idx)[1];
    var target = pickStormTarget(idx, sx, sy);
    for (var i = 0; i < count; i++) {
      spawnBall({ country: idx, owner: viewer.name, x: sx + (rng() - 0.5) * 70,
        y: sy + (rng() - 0.5) * 70, target: target >= 0 ? target : null,
        damage: dmg, ttlMs: SETTINGS.tempBallMs });
    }
    state.lastEvent = 'gift:' + (mega ? 'mega' : g.tier) + ':' + viewer.name;
    score(viewer.name, Math.max(1, Math.round(g.coins / 10)));
    setStatus('🎁 ' + viewer.name + ' sends ' + count + ' storm ball' + (count === 1 ? '' : 's') +
      ' for ' + country(idx).flag + ' ' + country(idx).name + '!');
    feed.push({ viewer: viewer, text: '🎁 ' + count + ' storm balls → ' +
      (target >= 0 ? country(state.castles[target].owner).flag + ' castle' : 'the map') });
    giftChain = (now() - lastGiftChainAt < 5000) ? giftChain + 1 : 1;
    lastGiftChainAt = now(); giftChainUntil = now() + 5000;
    canvasFloat(country(idx).flag + ' x' + count + ' STORM!', sx, Math.max(90, sy - 70),
      country(idx).color, mega ? 56 : 44);
    if (giftChain >= 3) canvasFloat('🔥 GIFT CHAIN x' + giftChain, 516, 130, '#fdba74', 50);
    if (mega) { confetti(16, ['🎁', '💥', country(idx).flag]); TikLive.audio.fanfare(); addShake(9, 420); }
    else if (g.tier === 'medium') TikLive.audio.chaChing();
    else { TikLive.audio.beep(740, 150); TikLive.audio.beep(990, 180); }
    render();
    save();
  }

  // ------------------------------------------------------------ events
  function human(ev) { state.lastHumanAt = now(); return rememberViewer(ev.viewer); }
  TikLive.on('comment', function (ev) {
    var viewer = human(ev);
    state.totalComments++;
    var text = (ev.text || '').trim();
    var m = text.match(/^#?(\d{1,2})[.!]?$/) || text.match(/^(?:team|country)\s+#?(\d{1,2})$/i);
    if (m) {
      var n = parseInt(m[1], 10);
      if (n >= 1 && n <= SETTINGS.countries.length) {
        joinCountry(viewer, n - 1, '');
      } else {
        flashList();
        state.lastEvent = 'invalid-number:' + viewer.name;
        setStatus('❓ ' + viewer.name + ' — no country ' + n + '. Comment 1–' +
          SETTINGS.countries.length + ': ' + SETTINGS.countries.map(function (c, i) {
            return (i + 1) + '=' + c.name;
          }).join(' · '));
        feed.push({ viewer: viewer, text: '❓ invalid number ' + n });
      }
    } else {
      // non-number comments: chat only, no gameplay effect
      state.lastEvent = 'chat:' + viewer.name;
      feed.push({ viewer: viewer, text: '💬 ' + text.slice(0, 42) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    render();
  });
  TikLive.on('like', function (ev) {
    var viewer = human(ev);
    likeMeter.add(ev.count || 1);
    if (!SETTINGS.likePaint) return;
    state.likeBank[viewer.name] = (state.likeBank[viewer.name] || 0) + (ev.count || 1);
    while (state.likeBank[viewer.name] >= SETTINGS.likesPerPatch) {
      state.likeBank[viewer.name] -= SETTINGS.likesPerPatch;
      var idx = state.teams[viewer.name];
      if (idx == null) {
        setStatus('❤️ ' + viewer.name + ' — comment a country number and your likes will paint!');
        feed.push({ viewer: viewer, text: '❤️ likes banked — pick a number!' });
        break;
      }
      var changed = paintPatch(idx, viewer.name);
      state.lastEvent = 'like-paint:' + viewer.name;
      setStatus('❤️ ' + viewer.name + '\'s likes splat paint for ' + country(idx).flag +
        ' ' + country(idx).name + ' (+' + changed + ' cells)!');
      feed.push({ viewer: viewer, text: '❤️ paint patch for ' + country(idx).flag });
      TikLive.audio.pop();
    }
    render();
  });
  TikLive.on('gift', function (ev) {
    human(ev);
    state.totalGifts++;
    // paid gifts never drop: FIFO queue, cap overflow queues behind it
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = human(ev);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    if (SETTINGS.followBall) {
      var idx = ensureTeam(viewer, '(follow auto-join)');
      spawnBall({ country: idx, owner: viewer.name, flag: true, ttlMs: SETTINGS.tempBallMs });
      setStatus('➕ ' + viewer.name + ' followed — flag ball rolls for ' +
        country(idx).flag + ' ' + country(idx).name + '!');
      feed.push({ viewer: viewer, text: '➕ followed — 🚩 flag ball' });
      pop(50, 30, '🚩 ' + viewer.name);
    }
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = human(ev);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    if (SETTINGS.shareBall) {
      var idx = ensureTeam(viewer, '(share auto-join)');
      spawnBall({ country: idx, owner: viewer.name, ttlMs: SETTINGS.tempBallMs });
      setStatus('🔁 ' + viewer.name + ' shared — bonus ball for ' +
        country(idx).flag + ' ' + country(idx).name + '!');
      feed.push({ viewer: viewer, text: '🔁 shared — ⚪ bonus ball' });
    }
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = human(ev);
    state.totalJoins++;
    state.lastEvent = 'join-room:' + viewer.name;
    setStatus('👋 ' + viewer.name + ' — comment your country NUMBER (1–' +
      SETTINGS.countries.length + ') to get a ball!');
    feed.push({ viewer: viewer, text: '👋 joined the room' });
    render();
  });

  // ------------------------------------------------------------ streamer
  function streamerStart() { if (state.phase === 'lobby') startWar(); }
  function streamerEnd() { if (state.phase === 'war') endRound(); }
  function streamerReset() {
    var wins = state.wins, round = state.round;
    state = freshState();
    state.wins = wins; state.round = round;
    store.clear();
    startLobby();
  }
  $('tp-btn-start').addEventListener('click', streamerStart);
  $('tp-btn-end').addEventListener('click', streamerEnd);
  $('tp-btn-reset').addEventListener('click', streamerReset);
  var muteBtn = $('tp-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
  $('tp-btn-bots').addEventListener('click', function () {
    SETTINGS.fallbackBots = !SETTINGS.fallbackBots;
    this.textContent = '🤖 Bots: ' + (SETTINGS.fallbackBots ? 'ON' : 'OFF');
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 's' || e.key === 'S') streamerStart();
    else if (e.key === 'e' || e.key === 'E') streamerEnd();
    else if (e.key === 'r' || e.key === 'R') streamerReset();
  });

  // ------------------------------------------------------------ drawing
  // Presentation only: visual particles use Math.random (never the game
  // rng) so painting/scoring sequences are untouched.
  var fxParts = [], fxRings = [], prevCastles = {};
  function hash2(x, y) {
    var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }
  function nameHash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.max(0, Math.min(255, (n >> 16) + amt));
    var g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    var b = Math.max(0, Math.min(255, (n & 255) + amt));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ellipse(x, y, rx, ry, rot) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
  }
  function splat(x, y, color, n, power) {
    for (var i = 0; i < n && fxParts.length < 460; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      fxParts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 42,
        r: 2.5 + Math.random() * 6, color: color, born: now(),
        life: 480 + Math.random() * 650, grav: 210 });
    }
  }
  function drawFx(t) {
    fxParts = fxParts.filter(function (p) { return t - p.born < p.life; });
    fxParts.forEach(function (p) {
      var k = (t - p.born) / 1000;
      ctx.globalAlpha = Math.max(0, 1 - (t - p.born) / p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x + p.vx * k, p.y + p.vy * k + 0.5 * p.grav * k * k,
        p.r * (1 - 0.45 * (t - p.born) / p.life), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    fxRings = fxRings.filter(function (r) { return t - r.born < 750; });
    fxRings.forEach(function (r) {
      var k = (t - r.born) / 750;
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 7 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 26 + k * 105, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  function drawCloud(x, y, s, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffffff';
    ellipse(x, y, 46 * s, 20 * s); ctx.fill();
    ellipse(x - 34 * s, y + 6 * s, 32 * s, 15 * s); ctx.fill();
    ellipse(x + 36 * s, y + 7 * s, 34 * s, 16 * s); ctx.fill();
    ellipse(x + 4 * s, y - 13 * s, 30 * s, 18 * s); ctx.fill();
    ctx.fillStyle = 'rgba(186,230,253,.75)';
    ellipse(x, y + 12 * s, 44 * s, 12 * s); ctx.fill();
    ctx.restore();
  }
  function drawBoat(x, y, t, flip) {
    var bob = Math.sin(t / 620 + x) * 4;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.scale(flip, 1);
    ctx.rotate(Math.sin(t / 800 + x) * 0.045);
    ctx.fillStyle = 'rgba(8,47,73,.28)';
    ellipse(0, 26, 44, 8); ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.moveTo(-40, 8); ctx.lineTo(42, 8); ctx.lineTo(28, 26); ctx.lineTo(-26, 26);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.fillRect(-40, 2, 82, 8);
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -56); ctx.stroke();
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath();
    ctx.moveTo(4, -54); ctx.quadraticCurveTo(40, -28, 6, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fda4af';
    ctx.beginPath();
    ctx.moveTo(-4, -48); ctx.quadraticCurveTo(-32, -26, -5, -5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, -56); ctx.lineTo(20, -50 + Math.sin(t / 180) * 2); ctx.lineTo(0, -44);
    ctx.closePath(); ctx.fill();
    // tiny sailor: face + cap
    ctx.fillStyle = '#f2c79b';
    ctx.beginPath(); ctx.arc(-18, -6, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0369a1';
    ctx.beginPath(); ctx.arc(-18, -10, 9, Math.PI, 0); ctx.fill();
    ctx.fillRect(-28, -11, 20, 4);
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(-21, -6, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-15, -6, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(-18, -3, 3.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.restore();
  }
  function drawCompass(x, y, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(8,47,73,.55)';
    ctx.beginPath(); ctx.arc(0, 0, 42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3; ctx.stroke();
    for (var i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 4 + Math.sin(t / 2400) * 0.05);
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,.55)' : '#fde047';
      ctx.beginPath();
      ctx.moveTo(0, i % 2 ? -24 : -36); ctx.lineTo(6, 0); ctx.lineTo(-6, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    ctx.font = '900 19px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('N', 0, -46);
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawTree(x, y, s) {
    ctx.fillStyle = '#7c4a21';
    ctx.fillRect(x - 1.6 * s, y, 3.2 * s, 7 * s);
    ctx.fillStyle = 'rgba(21,101,52,.82)';
    ctx.beginPath(); ctx.arc(x, y - 4 * s, 6.5 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(74,222,128,.75)';
    ctx.beginPath(); ctx.arc(x - 2.5 * s, y - 7 * s, 3.6 * s, 0, Math.PI * 2); ctx.fill();
  }
  function drawCastle(c, t) {
    var col = country(c.owner).color;
    var prev = prevCastles[c.id];
    if (prev && prev.owner !== c.owner) {
      splat(c.x, c.y - 10, col, 46, 190);
      splat(c.x, c.y - 10, '#fde047', 22, 150);
      fxRings.push({ x: c.x, y: c.y, color: col, born: t });
    } else if (prev && c.hp < prev.hp - 0.5) {
      splat(c.x, c.y - 16, '#fbbf24', 14, 130);
      splat(c.x, c.y - 16, '#9ca3af', 8, 80);
    }
    prevCastles[c.id] = { owner: c.owner, hp: c.hp };
    if (c.hp < 42 && Math.random() < 0.16) {
      fxParts.push({ x: c.x + (Math.random() - 0.5) * 44, y: c.y - 44,
        vx: 8 + Math.random() * 14, vy: -34 - Math.random() * 22,
        r: 6 + Math.random() * 7, color: 'rgba(100,116,139,.85)',
        born: t, life: 1100, grav: -26 });
    }
    ctx.save();
    ctx.translate(c.x, c.y);
    if (c.hitAt && t - c.hitAt < 420) {
      var hw = Math.sin((t - c.hitAt) / 420 * Math.PI);
      ctx.rotate(Math.sin((t - c.hitAt) / 55) * 0.045 * hw);
      ctx.scale(1 + hw * 0.06, 1 - hw * 0.05);
    }
    // island plinth + shadow + owner glow ring
    ctx.fillStyle = 'rgba(8,47,73,.34)';
    ellipse(0, 42, 58, 15); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 5;
    ctx.globalAlpha = 0.75 + Math.sin(t / 380 + c.id) * 0.2;
    ellipse(0, 40, 56, 14); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e7d8a8';
    ellipse(0, 38, 52, 13); ctx.fill();
    // side towers
    [-38, 38].forEach(function (tx) {
      var tg = ctx.createLinearGradient(tx - 15, 0, tx + 15, 0);
      tg.addColorStop(0, '#cbd5e1'); tg.addColorStop(0.5, '#f8fafc'); tg.addColorStop(1, '#94a3b8');
      ctx.fillStyle = tg;
      rr(tx - 15, -34, 30, 72, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(71,85,105,.55)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = shade(col, -28);
      ctx.beginPath();
      ctx.moveTo(tx - 20, -32); ctx.lineTo(tx, -62); ctx.lineTo(tx + 20, -32);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath();
      ctx.moveTo(tx - 20, -32); ctx.lineTo(tx, -62); ctx.lineTo(tx, -32);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fef08a';
      rr(tx - 5, -20, 10, 15, 5); ctx.fill();
      ctx.strokeStyle = '#78716c'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx, -20); ctx.lineTo(tx, -5); ctx.stroke();
    });
    // main keep
    var kg = ctx.createLinearGradient(-30, 0, 30, 0);
    kg.addColorStop(0, '#e2e8f0'); kg.addColorStop(0.5, '#ffffff'); kg.addColorStop(1, '#a8b6c6');
    ctx.fillStyle = kg;
    rr(-30, -48, 60, 86, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(71,85,105,.6)'; ctx.lineWidth = 2.4; ctx.stroke();
    // stone courses
    ctx.strokeStyle = 'rgba(100,116,139,.28)'; ctx.lineWidth = 1.6;
    [-28, -8, 12].forEach(function (yy) {
      ctx.beginPath(); ctx.moveTo(-28, yy); ctx.lineTo(28, yy); ctx.stroke();
    });
    // battlements
    ctx.fillStyle = '#f1f5f9';
    for (var bx = -30; bx < 30; bx += 15) ctx.fillRect(bx + 1, -60, 10, 14);
    ctx.strokeStyle = 'rgba(71,85,105,.5)';
    for (var bx2 = -30; bx2 < 30; bx2 += 15) ctx.strokeRect(bx2 + 1, -60, 10, 14);
    // arched gate + steps
    ctx.fillStyle = '#5b3a1e';
    ctx.beginPath();
    ctx.moveTo(-13, 38); ctx.lineTo(-13, 12);
    ctx.quadraticCurveTo(0, -2, 13, 12); ctx.lineTo(13, 38);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#3f2812'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(0, 38); ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.arc(-4, 22, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4, 22, 2.4, 0, Math.PI * 2); ctx.fill();
    // lit windows
    [-19, 19].forEach(function (wx) {
      ctx.fillStyle = '#fde68a';
      rr(wx - 5, -34, 10, 16, 5); ctx.fill();
      ctx.strokeStyle = '#78716c'; ctx.lineWidth = 1.6; ctx.stroke();
    });
    // cracks when hurt
    if (c.hp < 55) {
      ctx.strokeStyle = 'rgba(51,65,85,.75)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-24, -44); ctx.lineTo(-17, -30); ctx.lineTo(-23, -18); ctx.lineTo(-16, -6);
      ctx.stroke();
      if (c.hp < 32) {
        ctx.beginPath();
        ctx.moveTo(25, -40); ctx.lineTo(18, -26); ctx.lineTo(24, -14);
        ctx.stroke();
      }
    }
    // vines + flowers
    ctx.strokeStyle = 'rgba(22,163,74,.8)'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-29, 36); ctx.quadraticCurveTo(-34, 8, -27, -16); ctx.stroke();
    ['#f472b6', '#facc15', '#fb7185'].forEach(function (fc, fi) {
      ctx.fillStyle = fc;
      ctx.beginPath();
      ctx.arc(-30 + Math.sin(fi * 2.4) * 3, 24 - fi * 17, 3.4, 0, Math.PI * 2);
      ctx.fill();
    });
    // guard character on the battlements
    var gy = -66 + Math.sin(t / 420 + c.id * 2) * 1.6;
    ctx.fillStyle = col;
    rr(-8, gy + 8, 16, 15, 5); ctx.fill();               // tunic
    ctx.fillStyle = '#f2c79b';
    ctx.beginPath(); ctx.arc(0, gy, 10, 0, Math.PI * 2); ctx.fill(); // face
    ctx.fillStyle = '#cbd5e1';                            // helmet dome
    ctx.beginPath(); ctx.arc(0, gy - 2, 11, Math.PI, 0); ctx.fill();
    ctx.fillRect(-12, gy - 3, 24, 4);
    ctx.fillStyle = col;                                  // plume
    ctx.beginPath();
    ctx.moveTo(0, gy - 13);
    ctx.quadraticCurveTo(13, gy - 18 + Math.sin(t / 200 + c.id) * 2, 15, gy - 8);
    ctx.quadraticCurveTo(7, gy - 9, 0, gy - 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1f2937';                            // eyes + smile
    ctx.beginPath(); ctx.arc(-3.6, gy + 1, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.6, gy + 1, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.arc(0, gy + 3.4, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.65)';              // blush
    ellipse(-7, gy + 4, 3, 2); ctx.fill();
    ellipse(7, gy + 4, 3, 2); ctx.fill();
    // waving owner flag on a pole
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(24, -58); ctx.lineTo(24, -104); ctx.stroke();
    var wave = Math.sin(t / 170 + c.id * 1.7) * 4;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(24, -104);
    ctx.quadraticCurveTo(42, -108 + wave, 58, -100 + wave);
    ctx.quadraticCurveTo(42, -94 + wave, 24, -88);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '19px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(country(c.owner).flag, 41, -92 + wave * 0.6);
    ctx.restore();
    // HP pill
    var hpw = 92;
    ctx.fillStyle = 'rgba(8,47,73,.88)';
    rr(c.x - hpw / 2, c.y + 52, hpw, 21, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    rr(c.x - hpw / 2 + 4, c.y + 56, hpw - 8, 13, 6); ctx.fill();
    ctx.fillStyle = c.hp > 40 ? '#4ade80' : '#f87171';
    if (c.hp > 0) {
      rr(c.x - hpw / 2 + 4, c.y + 56, (hpw - 8) * Math.max(0, c.hp) / SETTINGS.castleHp, 13, 6);
      ctx.fill();
    }
    ctx.font = '900 14px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText('♥ ' + Math.max(0, Math.round(c.hp)), c.x, c.y + 67);
  }
  function drawBall(b, t) {
    var col = country(b.country).color;
    var h = nameHash(b.owner);
    var speed = Math.hypot(b.vx, b.vy) || 1;
    var lookX = b.vx / speed, lookY = b.vy / speed;
    var windup = 0;
    if (b.mode === 'storm' && b.target >= 0 && state.castles[b.target]) {
      var tc = state.castles[b.target];
      var td = Math.hypot(tc.x - b.x, tc.y - b.y) || 1;
      lookX = (tc.x - b.x) / td; lookY = (tc.y - b.y) / td;
      if (td < 190) windup = (1 - td / 190) * 0.3; // anticipation stretch
    }
    var bob = Math.sin(t / 190 + h % 17) * 2.2;
    var squash = 1 + Math.sin(t / 150 + h % 11) * 0.05 - windup * 0.5;
    if (state.phase !== 'ceremony' && Math.random() < 0.55) {
      fxParts.push({ x: b.x - lookX * 20, y: b.y + 14 - lookY * 8,
        vx: -lookX * 26 + (Math.random() - 0.5) * 30, vy: 12 + Math.random() * 26,
        r: 3 + Math.random() * 5, color: col, born: t,
        life: 420 + Math.random() * 380, grav: 120 });
      if (fxParts.length > 460) fxParts.splice(0, fxParts.length - 460);
    }
    ctx.save();
    ctx.translate(b.x, b.y + bob);
    // ground shadow
    ctx.fillStyle = 'rgba(8,47,73,.32)';
    ellipse(0, 27 - bob, 24, 7); ctx.fill();
    // storm speed streaks
    if (b.mode === 'storm') {
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      for (var si = -1; si <= 1; si++) {
        ctx.beginPath();
        ctx.moveTo(-lookX * 30 - lookY * si * 13, -lookY * 30 + lookX * si * 13);
        ctx.lineTo(-lookX * (52 + si * 6) - lookY * si * 13,
          -lookY * (52 + si * 6) + lookX * si * 13);
        ctx.stroke();
      }
    }
    // little shoes stepping
    var step = Math.sin(t / 130 + h % 13) * 6;
    ctx.fillStyle = '#1f2937';
    ellipse(-11 + step * lookX, 25, 9, 5.5); ctx.fill();
    ellipse(11 - step * lookX, 25, 9, 5.5); ctx.fill();
    ctx.fillStyle = '#fff';
    ellipse(-11 + step * lookX, 27.5, 9, 2.6); ctx.fill();
    ellipse(11 - step * lookX, 27.5, 9, 2.6); ctx.fill();
    // arms (swing; raised when storming)
    var swing = Math.sin(t / 160 + h % 7) * 0.5;
    ctx.strokeStyle = shade(col, -46);
    ctx.lineWidth = 8; ctx.lineCap = 'round';
    [-1, 1].forEach(function (side) {
      var raise = b.mode === 'storm' ? -15 : 5 + swing * side * 7;
      ctx.beginPath();
      ctx.moveTo(side * 19, 4);
      ctx.lineTo(side * 31, raise);
      ctx.stroke();
      ctx.fillStyle = '#f2c79b';
      ctx.beginPath(); ctx.arc(side * 32, raise - 1, 6, 0, Math.PI * 2); ctx.fill();
    });
    // glossy paint-blob body
    ctx.scale(2 - squash > 1.06 ? 1.03 : 1 / squash, squash);
    var grad = ctx.createRadialGradient(-9, -12, 4, 0, 0, 30);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.28, shade(col, 62));
    grad.addColorStop(0.62, col);
    grad.addColorStop(1, shade(col, -52));
    ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.fillStyle = grad; ctx.fill();
    ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke();
    // paint drip on the belly
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ellipse(-8, 13, 9, 6, -0.4); ctx.fill();
    ctx.beginPath(); ctx.arc(7, 17, 3.6, 0, Math.PI * 2); ctx.fill();
    // accessory by owner: painter cap / bow / headband / star clip
    var acc = h % 4;
    if (b.mode === 'storm') {
      ctx.fillStyle = '#cbd5e1';                       // storm helmet
      ctx.beginPath(); ctx.arc(0, -13, 19, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
      ctx.fillRect(-21, -15, 42, 6);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, -31);
      ctx.quadraticCurveTo(16, -36 + Math.sin(t / 160 + h) * 3, 19, -25);
      ctx.quadraticCurveTo(9, -26, 0, -24);
      ctx.closePath(); ctx.fill();
    } else if (acc === 0) {
      ctx.fillStyle = '#fff7ed';                       // painter cap
      ctx.beginPath(); ctx.arc(0, -16, 16, Math.PI, 0); ctx.fill();
      ctx.fillRect(-17, -17, 34, 5);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(-6, -24, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(7, -20, 3, 0, Math.PI * 2); ctx.fill();
    } else if (acc === 1) {
      ctx.fillStyle = '#f472b6';                       // bow
      ellipse(-9, -23, 9, 6, -0.5); ctx.fill();
      ellipse(9, -23, 9, 6, 0.5); ctx.fill();
      ctx.fillStyle = '#ec4899';
      ctx.beginPath(); ctx.arc(0, -23, 5, 0, Math.PI * 2); ctx.fill();
    } else if (acc === 2) {
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 7;  // headband
      ctx.beginPath(); ctx.arc(0, -4, 23, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(0, -27, 5.5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#fde047';                       // star clip
      ctx.save();
      ctx.translate(15, -19); ctx.rotate(Math.sin(t / 300 + h) * 0.25);
      ctx.beginPath();
      for (var pi = 0; pi < 10; pi++) {
        var pr = pi % 2 ? 4.4 : 10, pa = pi * Math.PI / 5 - Math.PI / 2;
        if (pi === 0) ctx.moveTo(Math.cos(pa) * pr, Math.sin(pa) * pr);
        else ctx.lineTo(Math.cos(pa) * pr, Math.sin(pa) * pr);
      }
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (b.flag) {
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(-14, -18); ctx.lineTo(-14, -52); ctx.stroke();
      var fw = Math.sin(t / 150 + h) * 3;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(-14, -52);
      ctx.quadraticCurveTo(2, -56 + fw, 16, -48 + fw);
      ctx.quadraticCurveTo(2, -43 + fw, -14, -40);
      ctx.closePath(); ctx.fill();
      ctx.font = '15px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(country(b.country).flag, 1, -43 + fw * 0.6);
    }
    // face: eyes track travel, blink, brows + mouth by mood
    var blink = ((t + h * 37) % 3400) < 130;
    [-8.5, 8.5].forEach(function (ex) {
      ctx.fillStyle = '#fff';
      ellipse(ex + lookX * 2.4, -4 + lookY * 2, 6.4, blink ? 1.4 : 7.4); ctx.fill();
      if (!blink) {
        ctx.fillStyle = '#1f2937';
        ctx.beginPath();
        ctx.arc(ex + lookX * 4.4, -4 + lookY * 3.4, 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(ex + lookX * 4.4 - 1.2, -5.6 + lookY * 3.4, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.strokeStyle = 'rgba(31,41,55,.85)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    if (b.mode === 'storm') {                          // determined brows
      ctx.beginPath(); ctx.moveTo(-15, -15); ctx.lineTo(-3, -11.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(15, -15); ctx.lineTo(3, -11.5); ctx.stroke();
      ctx.fillStyle = '#7f1d1d';                       // battle shout
      ellipse(lookX * 2, 9, 5.6, 7); ctx.fill();
      ctx.fillStyle = '#fda4af';
      ellipse(lookX * 2, 12.4, 3.6, 2.6); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(-8.5, -12.5, 5, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(8.5, -12.5, 5, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(lookX * 2, 5, 7.5, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(244,114,182,.6)';            // blush
    ellipse(-16, 5, 4.6, 3); ctx.fill();
    ellipse(16, 5, 4.6, 3); ctx.fill();
    ctx.restore();
    // name pill
    var label = b.owner.slice(0, 10);
    ctx.font = '900 18px system-ui'; ctx.textAlign = 'center';
    var lw = ctx.measureText(label).width + 20;
    ctx.fillStyle = 'rgba(8,47,73,.82)';
    rr(b.x - lw / 2, b.y + 34, lw, 25, 12); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(label, b.x, b.y + 52);
  }
  function draw() {
    var w = canvas.width, h = canvas.height, t = now();
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 450);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    // layered ocean: deep gradient + sun glow + lat/long grid
    var sea = ctx.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#0ea5e9'); sea.addColorStop(0.55, '#0284c7');
    sea.addColorStop(1, '#075985');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);
    var glow = ctx.createRadialGradient(w * 0.82, 60, 10, w * 0.82, 60, 430);
    glow.addColorStop(0, 'rgba(254,240,138,.5)');
    glow.addColorStop(1, 'rgba(254,240,138,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.13)'; ctx.lineWidth = 1.6;
    for (var gx = 0; gx <= 8; gx++) {
      ctx.beginPath();
      ctx.moveTo(MAP.x + gx * MAP.w / 8, MAP.y);
      ctx.lineTo(MAP.x + gx * MAP.w / 8, MAP.y + MAP.h);
      ctx.stroke();
    }
    for (var gy = 0; gy <= 6; gy++) {
      ctx.beginPath();
      ctx.moveTo(MAP.x, MAP.y + gy * MAP.h / 6);
      ctx.lineTo(MAP.x + MAP.w, MAP.y + gy * MAP.h / 6);
      ctx.stroke();
    }
    // animated wave arcs + sparkles on the sea
    ctx.strokeStyle = 'rgba(224,242,254,.5)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (var wi = 0; wi < 26; wi++) {
      var wx = hash2(wi, 3) * w, wy = 100 + hash2(wi, 7) * (h - 190);
      var cellAt = state.grid[Math.floor((wy - MAP.y) / MAP.h * ROWS) * COLS +
        Math.floor((wx - MAP.x) / MAP.w * COLS)];
      if (cellAt !== -2 && wx > MAP.x && wx < MAP.x + MAP.w &&
          wy > MAP.y && wy < MAP.y + MAP.h) continue;
      var ph = Math.sin(t / 700 + wi * 1.7) * 5;
      ctx.beginPath();
      ctx.arc(wx + ph, wy, 13, Math.PI * 1.12, Math.PI * 1.72);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(wx + 24 + ph, wy + 3, 9, Math.PI * 1.12, Math.PI * 1.72);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    for (var spi = 0; spi < 30; spi++) {
      var sx2 = hash2(spi, 11) * w, sy2 = 90 + hash2(spi, 13) * (h - 170);
      var tw = 0.5 + 0.5 * Math.sin(t / 480 + spi * 2.3);
      ctx.globalAlpha = 0.25 + tw * 0.55;
      ctx.beginPath(); ctx.arc(sx2, sy2, 1.8 + tw * 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // ocean name labels
    ctx.fillStyle = 'rgba(224,242,254,.34)';
    ctx.font = '900 25px system-ui'; ctx.textAlign = 'center';
    ctx.save(); ctx.translate(58, 470); ctx.rotate(-Math.PI / 2);
    ctx.fillText('P A C I F I C', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(408, 452); ctx.rotate(-0.5);
    ctx.fillText('ATLANTIC', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(724, 642); ctx.rotate(0.16);
    ctx.fillText('INDIAN OCEAN', 0, 0); ctx.restore();
    // land + painted cells: shaded, textured, speckled
    var cw = MAP.w / COLS, ch = MAP.h / ROWS;
    ctx.fillStyle = 'rgba(8,47,73,.30)';
    for (var sy3 = 0; sy3 < ROWS; sy3++) for (var sx3 = 0; sx3 < COLS; sx3++) {
      if (state.grid[sy3 * COLS + sx3] === -2) continue;
      ctx.fillRect(MAP.x + sx3 * cw + 5, MAP.y + sy3 * ch + 8, cw + 0.7, ch + 0.7);
    }
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) {
      var cell = state.grid[y * COLS + x];
      if (cell === -2) continue;
      var px = MAP.x + x * cw, py = MAP.y + y * ch;
      var v = hash2(x, y);
      if (cell === -1) {
        var lat = y / ROWS;
        if (lat < 0.2) ctx.fillStyle = v < 0.5 ? '#cfe3c0' : '#bcd6a8';
        else if (lat < 0.42) ctx.fillStyle = v < 0.5 ? '#e6d29b' : '#dbc184';
        else if (lat < 0.68) ctx.fillStyle = v < 0.5 ? '#b7d98d' : '#a3cc76';
        else ctx.fillStyle = v < 0.5 ? '#e3cf9c' : '#d3ba80';
      } else {
        ctx.fillStyle = shade(country(cell).color, Math.round((v - 0.5) * 34));
      }
      ctx.fillRect(px, py, cw + 0.7, ch + 0.7);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      ctx.fillRect(px, py, cw + 0.7, 3);
      if (v > 0.93) drawTree(px + cw / 2, py + ch - 3, 0.85);
      else if (v > 0.885) {
        ctx.fillStyle = 'rgba(120,113,108,.8)';
        ctx.beginPath();
        ctx.moveTo(px + 3, py + ch - 2);
        ctx.lineTo(px + cw / 2, py + 3);
        ctx.lineTo(px + cw - 3, py + ch - 2);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.beginPath();
        ctx.moveTo(px + cw / 2 - 3.4, py + 7.5);
        ctx.lineTo(px + cw / 2, py + 3);
        ctx.lineTo(px + cw / 2 + 3.4, py + 7.5);
        ctx.closePath(); ctx.fill();
      } else if (v < 0.1) {
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.beginPath();
        ctx.arc(px + cw * (0.25 + v * 4), py + ch * 0.62, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // coastline foam + country borders
    ctx.lineCap = 'round';
    for (var by = 0; by < ROWS; by++) for (var bx = 0; bx < COLS; bx++) {
      var c0 = state.grid[by * COLS + bx];
      if (c0 === -2) continue;
      var ex = MAP.x + bx * cw, ey = MAP.y + by * ch;
      var right = bx + 1 < COLS ? state.grid[by * COLS + bx + 1] : -2;
      var down = by + 1 < ROWS ? state.grid[(by + 1) * COLS + bx] : -2;
      if (right === -2 || down === -2) {
        ctx.strokeStyle = 'rgba(254,249,195,.95)'; ctx.lineWidth = 3.4;
        ctx.beginPath();
        if (right === -2) { ctx.moveTo(ex + cw, ey); ctx.lineTo(ex + cw, ey + ch); }
        if (down === -2) { ctx.moveTo(ex, ey + ch); ctx.lineTo(ex + cw, ey + ch); }
        ctx.stroke();
      } else if (c0 >= 0 && (right !== c0 || down !== c0)) {
        ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2.6;
        ctx.beginPath();
        if (right !== c0) { ctx.moveTo(ex + cw, ey); ctx.lineTo(ex + cw, ey + ch); }
        if (down !== c0 && down !== -2) { ctx.moveTo(ex, ey + ch); ctx.lineTo(ex + cw, ey + ch); }
        ctx.stroke();
      }
    }
    // drifting clouds (depth layer over the map, under actors)
    for (var ci = 0; ci < 4; ci++) {
      var cxp = ((hash2(ci, 21) * 1300 + t / (46 + ci * 17)) % 1250) - 110;
      drawCloud(cxp, 118 + ci * 158 + Math.sin(t / 1500 + ci) * 7,
        0.75 + ci * 0.14, 0.34);
    }
    drawBoat(412, 512, t, 1);
    drawBoat(742, 618, t + 900, -1);
    drawBoat(74, 612, t + 1700, 1);
    // birds
    ctx.strokeStyle = 'rgba(8,47,73,.65)'; ctx.lineWidth = 3;
    for (var bi = 0; bi < 5; bi++) {
      var bxp = ((bi * 230 + t / 26) % 1180) - 70;
      var byp = 128 + bi * 34 + Math.sin(t / 520 + bi * 2) * 9;
      var flap = Math.sin(t / 150 + bi * 1.9) * 6;
      ctx.beginPath();
      ctx.moveTo(bxp - 13, byp + flap);
      ctx.quadraticCurveTo(bxp - 4, byp - 6, bxp, byp);
      ctx.quadraticCurveTo(bxp + 4, byp - 6, bxp + 13, byp + flap);
      ctx.stroke();
    }
    drawCompass(958, 148, t);
    // castles, then balls sorted so lower ones overlap naturally
    state.castles.forEach(function (c) { drawCastle(c, t); });
    state.balls.slice().sort(function (a, b2) { return a.y - b2.y; })
      .forEach(function (b) { drawBall(b, t); });
    drawFx(t);
    // vignette for depth
    var vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.34, w / 2, h / 2, h * 0.78);
    vig.addColorStop(0, 'rgba(8,47,73,0)');
    vig.addColorStop(1, 'rgba(8,47,73,.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 135 * age * age;
      var pop = age < 0.15 ? 0.55 + (age / 0.15) * 0.6 : 1.15 - Math.min(0.15, (age - 0.15) * 0.22);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy); ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(8,47,73,.9)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    if (giftChain >= 3 && t < giftChainUntil) {
      ctx.fillStyle = 'rgba(8,47,73,.75)';
      rr(w / 2 - 150, 158, 300, 20, 10); ctx.fill();
      ctx.fillStyle = '#fb923c';
      rr(w / 2 - 150, 158, 300 * Math.max(0, (giftChainUntil - t) / 5000), 20, 10); ctx.fill();
    }
    ctx.restore();
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ render/tick
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function render() {
    var left = state.phaseEndsAt - now();
    $('tp-timer').textContent = (state.phase === 'lobby' ? '💬 ' : state.phase === 'war' ? '⚔️ ' : '🏆 ') +
      fmtClock(left);
    var li = leaderIdx();
    $('tp-leader').textContent = country(li).flag + ' ' + pct(li).toFixed(0) + '%';
    $('tp-castles').textContent = state.castlesTaken;
    $('tp-balls').textContent = state.balls.length +
      (state.spawnQueue.length ? ' (+' + state.spawnQueue.length + ' queued)' : '');
    var lead = pct(li);
    if (state.phase === 'war' && prevLeader !== -1 && li !== prevLeader && lead > 1) {
      canvasFloat(country(li).flag + ' ' + country(li).name.toUpperCase() + ' TAKES THE LEAD!',
        516, 170, country(li).color, 48);
      TikLive.audio.chaChing();
    }
    if (state.phase === 'war') prevLeader = li;
    SETTINGS.countries.forEach(function (c, i) {
      shownPct[i] += (pct(i) - shownPct[i]) * 0.35;
      if (Math.abs(pct(i) - shownPct[i]) < 0.05) shownPct[i] = pct(i);
      countryEls[i].meta.textContent = shownPct[i].toFixed(1) + '% · 👥' + state.joiners[i] +
        ' · 🏰' + castlesHeld(i);
      countryEls[i].fill.style.width = Math.min(100, pct(i)) + '%';
      countryEls[i].root.classList.toggle('leading', state.phase === 'war' && pct(i) === lead && lead > 0);
    });
    board.render(boardRows());
    var brows = boardRows();
    var bels = $('tp-board').querySelectorAll('.tl-lb-row');
    brows.forEach(function (r, i) {
      var shown = shownBoardVals[r.name];
      if (shown == null) shown = r.value;
      shown += (r.value - shown) * 0.4;
      if (Math.abs(r.value - shown) < 1) shown = r.value;
      shownBoardVals[r.name] = shown;
      if (!bels[i]) return;
      var vEl = bels[i].querySelector('.tl-lb-value');
      if (vEl) vEl.textContent = TikLive.fmtNum(Math.round(shown));
      var prev = prevBoardOrder.indexOf(r.name);
      if (prev > i) {
        bels[i].style.background = 'rgba(253,224,71,.45)';
        var rk = bels[i].querySelector('.tl-lb-rank');
        if (rk) rk.textContent = (i + 1) + '▲';
      }
    });
    prevBoardOrder = brows.map(function (r) { return r.name; });
    updateTensionAttractPrompt();
    $('tp-castlewatch').innerHTML = state.castles.map(function (c) {
      return '<div class="tp-castle-row">🏰 ' + country(c.owner).flag + ' ' +
        TikLive.escapeHtml(country(c.owner).name) + ' — ' + Math.max(0, Math.round(c.hp)) + ' HP</div>';
    }).join('');
  }
  function updateTensionAttractPrompt() {
    var msg = '';
    if (state.phase === 'war') {
      var ranked = SETTINGS.countries.map(function (c, i) { return i; })
        .sort(function (a, b) { return pct(b) - pct(a); });
      var weakCastle = state.castles.filter(function (c) { return c.hp <= 25; })[0];
      var leftMs = state.phaseEndsAt - now();
      if (leftMs < 8000 && leftMs > 0)
        msg = '🥁 FINAL ' + Math.ceil(leftMs / 1000) + 's — every cell counts!';
      else if (weakCastle)
        msg = '🏰 ' + country(weakCastle.owner).flag + ' ' + country(weakCastle.owner).name +
          ' castle at ' + Math.max(0, Math.round(weakCastle.hp)) + ' HP — storm it!';
      else if (ranked.length >= 2 && pct(ranked[0]) - pct(ranked[1]) <= 2 && pct(ranked[0]) > 2)
        msg = '🔥 ' + country(ranked[1]).flag + ' ' + country(ranked[1]).name + ' is ' +
          (pct(ranked[0]) - pct(ranked[1])).toFixed(1) + '% behind ' +
          country(ranked[0]).flag + ' ' + country(ranked[0]).name + '!';
    }
    var tEl = $('tp-tension');
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    var cta = $('tp-cta');
    if (state.phase === 'lobby') cta.innerHTML = '💬 Comment your country <b>NUMBER (1–6)</b> to join before the war!';
    else if (state.phase === 'war') cta.innerHTML = '🎁 Gifts storm castles for YOUR country · ❤️ 50 likes = paint patch · 🔁 share = bonus ball';
    else cta.innerHTML = '🏆 Next round soon — comment 1–6 to switch country!';
    var attract = $('tp-attract');
    if (state.phase === 'lobby' && !Object.keys(state.teams).length) {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [['🔢', 'Comment 1–6', 'pick your country — your ball spawns'],
          ['⚪', 'Balls paint the map', 'every cell they roll over turns your colour'],
          ['🏰', 'Gift to storm castles', 'most map painted when time ends wins']];
        $('tp-attract-emoji').textContent = lines[attractStep][0];
        $('tp-attract-big').textContent = lines[attractStep][1];
        $('tp-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
  }
  var lastTick = now(), lastDrum = 0;
  setInterval(function () {
    var t = now();
    var dt = Math.min(0.25, (t - lastTick) / 1000);
    lastTick = t;
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.giftGapMs;
      applyGift(state.giftQueue.shift());
    }
    drainSpawnQueue();
    // phase clock
    if (t >= state.phaseEndsAt) {
      if (state.phase === 'lobby') startWar();
      else if (state.phase === 'war') endRound();
      else nextRound();
    }
    if (state.phase === 'war' && !state.finalWarned &&
        state.phaseEndsAt - t <= SETTINGS.finalWarningMs) {
      state.finalWarned = true;
      setBanner('🥁 FINAL STRETCH — paint everything!', 'final');
      feed.push({ text: '🥁 Final stretch!' });
    }
    if (state.phase === 'war' && state.finalWarned && t - lastDrum > 700) {
      lastDrum = t;
      TikLive.audio.thud(); // war drum
    }
    // unattended fallback: quiet room -> bot storm ball for the weakest
    if (SETTINGS.fallbackBots && state.phase === 'war' &&
        t - state.lastHumanAt > SETTINGS.quietMs &&
        t - state.lastBotAt > SETTINGS.botIntervalMs) {
      state.lastBotAt = t;
      var bi = weakestIdx();
      var bh = homeXY(bi);
      spawnBall({ country: bi, owner: 'Bot-' + (++state.botSeq), bot: true,
        x: bh[0], y: bh[1], target: pickStormTarget(bi, bh[0], bh[1]),
        damage: SETTINGS.stormDamage.small, ttlMs: SETTINGS.tempBallMs });
      feed.push({ text: '🤖 bot ball storms for ' + country(bi).flag + ' ' + country(bi).name });
    }
    // balls roll + paint in every phase except ceremony freeze-frame
    if (state.phase !== 'ceremony' && t >= hitStopUntil) {
      state.balls = state.balls.filter(function (b) {
        return !b.expiresAt || t < b.expiresAt;
      });
      state.balls.forEach(function (b) {
        if (b.mode === 'storm' && b.target >= 0) {
          var c = state.castles[b.target];
          if (!c || c.owner === b.country) { b.mode = 'wander'; }
          else {
            var dx = c.x - b.x, dy = c.y - b.y, d = Math.hypot(dx, dy) || 1;
            if (d < 44) {
              damageCastle(c, b.damage || SETTINGS.stormDamage.small, b.country, b.owner);
              b.mode = 'wander';
              b.vx = -dx / d * SETTINGS.ballSpeed;
              b.vy = -dy / d * SETTINGS.ballSpeed;
            } else {
              b.vx = dx / d * SETTINGS.stormSpeed;
              b.vy = dy / d * SETTINGS.stormSpeed;
            }
          }
        }
        b.x += b.vx * dt; b.y += b.vy * dt;
        // bounce inside the map, steer back over land
        if (b.x < MAP.x + 24 || b.x > MAP.x + MAP.w - 24) b.vx *= -1;
        if (b.y < MAP.y + 24 || b.y > MAP.y + MAP.h - 24) b.vy *= -1;
        b.x = Math.max(MAP.x + 20, Math.min(MAP.x + MAP.w - 20, b.x));
        b.y = Math.max(MAP.y + 20, Math.min(MAP.y + MAP.h - 20, b.y));
        if (rng() < 0.012 && b.mode === 'wander') { // gentle wander turns
          var a = Math.atan2(b.vy, b.vx) + (rng() - 0.5) * 1.4;
          b.vx = Math.cos(a) * SETTINGS.ballSpeed;
          b.vy = Math.sin(a) * SETTINGS.ballSpeed;
        }
        paintAt(b.x, b.y, b.country, SETTINGS.paintRadiusCells, b.bot ? null : b.owner);
      });
    }
    draw();
    render();
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ wins: state.wins, round: state.round,
      painters: state.painters, phase: state.phase,
      cells: state.cells.slice(), castlesTaken: state.castlesTaken });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  startLobby();
  if (saved) {
    state.wins = saved.wins || {};
    state.round = saved.round || 1;
    state.painters = saved.painters || {};
    setStatus('🗺️ Welcome back — round ' + state.round + ' lobby. Comment a number!');
  }
  render();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: streamerReset,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        winner: state.winner, outcome: state.outcome, wins: state.wins,
        territoryPct: SETTINGS.countries.map(function (c, i) {
          return Math.round(pct(i) * 10) / 10;
        }),
        joiners: state.joiners.slice(),
        castlesHeld: SETTINGS.countries.map(function (c, i) { return castlesHeld(i); }),
        castlesTaken: state.castlesTaken,
        balls: state.balls.length, spawnQueue: state.spawnQueue.length,
        giftQueue: state.giftQueue.length,
        teams: Object.keys(state.teams).length,
        leader: country(leaderIdx()).name,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
