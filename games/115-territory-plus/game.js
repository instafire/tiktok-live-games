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
    if (mega) { confetti(16, ['🎁', '💥', country(idx).flag]); TikLive.audio.fanfare(); }
    else TikLive.audio.chaChing();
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
  function draw() {
    var w = canvas.width, h = canvas.height;
    var sea = ctx.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#0284c7'); sea.addColorStop(1, '#0c4a6e');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);
    ctx.font = '44px system-ui'; ctx.textAlign = 'center';
    ctx.globalAlpha = 0.5;
    ctx.fillText('🌊', 120, 790); ctx.fillText('🌊', 880, 150); ctx.fillText('⛵', 480, 800);
    ctx.globalAlpha = 1;
    var cw = MAP.w / COLS, ch = MAP.h / ROWS;
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) {
      var cell = state.grid[y * COLS + x];
      if (cell === -2) continue;
      ctx.fillStyle = cell === -1 ? '#d6c48f' : country(cell).color;
      ctx.globalAlpha = cell === -1 ? 0.85 : 0.82;
      ctx.fillRect(MAP.x + x * cw, MAP.y + y * ch, cw + 0.6, ch + 0.6);
    }
    ctx.globalAlpha = 1;
    // castles with HP ring + flag
    state.castles.forEach(function (c) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 40, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.88)';
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = country(c.owner).color;
      ctx.stroke();
      ctx.font = '52px system-ui';
      ctx.fillText('🏰', c.x, c.y + 8);
      ctx.font = '34px system-ui';
      ctx.fillText(country(c.owner).flag, c.x + 34, c.y - 26);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(c.x - 36, c.y + 44, 72, 11);
      ctx.fillStyle = c.hp > 40 ? '#4ade80' : '#f87171';
      ctx.fillRect(c.x - 36, c.y + 44, 72 * Math.max(0, c.hp) / SETTINGS.castleHp, 11);
    });
    // glossy balls with owner labels
    state.balls.forEach(function (b) {
      var col = country(b.country).color;
      var grad = ctx.createRadialGradient(b.x - 8, b.y - 10, 3, b.x, b.y, 24);
      grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.35, col); grad.addColorStop(1, col);
      ctx.beginPath(); ctx.arc(b.x, b.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = grad; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke();
      if (b.mode === 'storm') {
        ctx.font = '26px system-ui';
        ctx.fillText('💥', b.x + 20, b.y - 16);
      }
      if (b.flag) { ctx.font = '30px system-ui'; ctx.fillText('🚩', b.x, b.y - 26); }
      ctx.font = '900 19px system-ui';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 4;
      var label = b.owner.slice(0, 10);
      ctx.strokeText(label, b.x, b.y + 42);
      ctx.fillText(label, b.x, b.y + 42);
    });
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
    SETTINGS.countries.forEach(function (c, i) {
      countryEls[i].meta.textContent = pct(i).toFixed(1) + '% · 👥' + state.joiners[i] +
        ' · 🏰' + castlesHeld(i);
      countryEls[i].fill.style.width = Math.min(100, pct(i)) + '%';
      countryEls[i].root.classList.toggle('leading', state.phase === 'war' && pct(i) === lead && lead > 0);
    });
    board.render(boardRows());
    $('tp-castlewatch').innerHTML = state.castles.map(function (c) {
      return '<div class="tp-castle-row">🏰 ' + country(c.owner).flag + ' ' +
        TikLive.escapeHtml(country(c.owner).name) + ' — ' + Math.max(0, Math.round(c.hp)) + ' HP</div>';
    }).join('');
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
    if (state.phase !== 'ceremony') {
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
