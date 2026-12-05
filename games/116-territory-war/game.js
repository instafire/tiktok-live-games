/* Territory War — the strategic sibling of Territory Plus. Viewers
   enlist by commenting a country name, flag emoji, or number; gifts
   launch tiered attacks (squad / tank / missile / orbital strike)
   that repaint territory and crack capital forts. Most territory
   when the timer ends wins; capitals break ties. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every "not stated / suggested default" value from the prompt is an
  // editable entry here. TEST-SHORTENED timers keep real-stream values
  // in the comment beside them.
  var SETTINGS = {
    gameId: '116-territory-war',
    // Country list the streamer edits. Join by name, flag, or number;
    // aliases resolve name variants (ambiguous names show their flag
    // on match, e.g. "Georgia" -> 🇬🇪 Georgia the country).
    countries: [
      { name: 'Brazil',  flag: '🇧🇷', color: '#16a34a', home: [0.28, 0.68],
        aliases: ['brasil', 'brazil'] },
      { name: 'USA',     flag: '🇺🇸', color: '#2563eb', home: [0.15, 0.32],
        aliases: ['usa', 'america', 'united states', 'us'] },
      { name: 'India',   flag: '🇮🇳', color: '#ea580c', home: [0.68, 0.46],
        aliases: ['india', 'bharat'] },
      { name: 'Germany', flag: '🇩🇪', color: '#ca8a04', home: [0.52, 0.24],
        aliases: ['germany', 'deutschland'] },
      { name: 'Japan',   flag: '🇯🇵', color: '#dc2626', home: [0.90, 0.34],
        aliases: ['japan', 'nippon'] },
      { name: 'Georgia', flag: '🇬🇪', color: '#9333ea', home: [0.61, 0.30],
        aliases: ['georgia', 'sakartvelo'] }
    ],
    joinFormats: { name: true, flag: true, number: true },
    lobbyMs: 3500,          // TEST-SHORTENED (real: 45000 join lobby)
    warMs: 8000,            // TEST-SHORTENED (real: 300000 = 5 min)
    ceremonyMs: 6000,       // TEST-SHORTENED (real: 12000 results)
    finalWarningMs: 3000,   // TEST-SHORTENED (real: 60000 final minute)
    minCountriesToStart: 2, // one-country room waits in the lobby
    allowSwitch: true,      // comment a new country to switch sides
    earlyVictory: false,    // prompt default OFF: capturing every
                            // capital ends the round immediately
    dominationPct: 92,      // at/above this share the round ends early
    // Gift -> attack mapping (suggested default, not stated). All
    // gifts HELP the gifter's country (no sabotage job); flip
    // attackTarget to change which enemy capital tanks/missiles hit.
    giftAttack: { small: 'squad', medium: 'tank', large: 'missile' },
    megaCoinsThreshold: 2000, // gift >= 2000 = orbital strike
    attackTarget: 'nearest-enemy', // or 'weakest-enemy'
    attacks: {
      squad:   { label: '🪖 SQUAD',   paintCells: 3.2, fortDamage: 0,  travelMs: 1600 },
      tank:    { label: '🛡️ TANK',    paintCells: 4.8, fortDamage: 22, travelMs: 2200 },
      missile: { label: '🚀 MISSILE', paintCells: 6.4, fortDamage: 45, travelMs: 1400 },
      orbital: { label: '🛰️ ORBITAL', paintCells: 8.2, fortDamage: 75, travelMs: 1100 }
    },
    attackGapMs: 450,       // FIFO launch pacing; overflow queues
    attackCapPerCountry: 6, // live units per country; excess queues
    missileCapGlobal: 1,    // missiles never overlap into noise
    unjoinedGift: 'weakest', // 'weakest' = auto-enlist weakest country;
                             // 'prompt-hold' = hold until they enlist
    fortHp: 100, fortCaptureHp: 60,
    // Likes reinforce: every 100 likes shields the liker's country,
    // halving incoming paint radius + fort damage while active.
    likeReinforce: true, likesPerShield: 100,
    shieldMs: 5000,         // TEST-SHORTENED (real: 10000)
    shieldMaxMs: 15000, shieldFactor: 0.5,
    battleCry: true,        // non-country comments = flag particles
    followFlagPlant: true,  // follow plants a flag (small paint)
    shareAttack: true,      // share launches one bonus squad
    // Unattended fallback: bot attacks keep the front moving when the
    // room is quiet and fill the lobby so a round can start. Any
    // viewer event pre-empts bots; gifts never trigger them.
    fallbackBots: true,
    quietMs: 5000,          // TEST-SHORTENED (real: 20000)
    botIntervalMs: 3000,
    rngSeed: 116, randomizeSeedOnLoad: false,
    leaderboardRows: 5, saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ map grid
  var COLS = 60, ROWS = 40;
  var MAP = { x: 26, y: 74, w: 980, h: 640 }; // inside 1032x880 canvas
  // Schematic continents (ellipse union) — no GeoJSON, no tiles.
  var LAND = [
    [0.16, 0.30, 0.17, 0.20], [0.13, 0.13, 0.13, 0.10],
    [0.27, 0.68, 0.10, 0.19], [0.30, 0.52, 0.07, 0.09],
    [0.52, 0.25, 0.10, 0.13], [0.55, 0.55, 0.11, 0.20],
    [0.74, 0.29, 0.19, 0.20], [0.68, 0.46, 0.07, 0.12],
    [0.79, 0.58, 0.08, 0.10], [0.86, 0.74, 0.10, 0.11],
    [0.90, 0.34, 0.045, 0.10], [0.44, 0.16, 0.05, 0.07]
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
      forts: [], units: [], attackQueue: [], giftQueue: [], nextGiftAt: 0,
      nextLaunchAt: 0, shields: {}, explosions: [],
      teams: {}, viewers: {}, attackers: {}, likeBank: {}, heldGifts: {},
      lastHumanAt: 0, lastBotAt: 0, botSeq: 0, capitalsTaken: 0,
      attacksLaunched: 0, lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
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
  $('tw-feed').appendChild(feed.root);
  $('tw-board').appendChild(board.root);
  var canvas = $('tw-canvas');
  // Pass-2 juice (presentation only).
  var shakeUntil = 0, shakeAmp = 0, hitStopUntil = 0;
  var canvasFloats = [], prevLeader = -1, prevBoardOrder = [], shownBoardVals = {};
  var shownPct = SETTINGS.countries.map(function () { return 0; });
  var attackChain = 0, attackChainUntil = 0, lastAttackChainAt = 0;
  var attractStep = 0, lastAttractAt = 0;
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(200, Math.min(832, x)), y: y,
      vy: -145, born: now(), life: 1700, color: color || '#fff', size: size || 42 });
    if (canvasFloats.length > 22) canvasFloats.shift();
  }
  var ctx = canvas.getContext('2d');

  var countryEls = SETTINGS.countries.map(function (c, i) {
    var d = TikLive.el('div', 'tw-country');
    d.style.background = c.color;
    d.innerHTML = '<div class="tw-country-num">' + (i + 1) + '</div>' +
      '<div class="tw-country-name">' + c.flag + ' ' + TikLive.escapeHtml(c.name) + '</div>' +
      '<div class="tw-country-meta">0% · 👥0 · ⭐1</div>' +
      '<div class="tw-country-bar"><div class="tw-country-fill" style="width:0%"></div></div>';
    $('tw-countries').appendChild(d);
    return { root: d, meta: d.querySelector('.tw-country-meta'),
             fill: d.querySelector('.tw-country-fill') };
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
  function setStatus(t) { $('tw-status').textContent = t; }
  function setMoment(t) { $('tw-moment').textContent = t; }
  function setBanner(t, cls) { var b = $('tw-banner'); b.textContent = t; b.className = cls || ''; }
  function country(i) { return SETTINGS.countries[i]; }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function pct(i) { return state.landCells ? state.cells[i] / state.landCells * 100 : 0; }
  function capitalsHeld(i) {
    return state.forts.filter(function (f) { return f.owner === i; }).length;
  }
  function leaderIdx() {
    var best = 0;
    for (var i = 1; i < SETTINGS.countries.length; i++) {
      if (pct(i) > pct(best) ||
          (pct(i) === pct(best) && capitalsHeld(i) > capitalsHeld(best))) best = i;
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
  function shieldLeft(idx) { return Math.max(0, (state.shields[idx] || 0) - now()); }
  function score(name, pts) { state.attackers[name] = (state.attackers[name] || 0) + pts; }
  function boardRows() {
    return Object.keys(state.attackers).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: Math.round(state.attackers[name]) };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function pop(xPct, yPct, text) {
    var el = document.createElement('div');
    el.className = 'tw-pop';
    el.textContent = text;
    el.style.left = xPct + '%'; el.style.top = yPct + '%';
    $('tw-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 2700);
  }
  function confetti(n, glyphs) {
    var fx = $('tw-fx');
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'tw-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%'; d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2900); })(d);
    }
  }
  function flashList() {
    countryEls.forEach(function (e) {
      e.root.classList.remove('flash');
      void e.root.offsetWidth;
      e.root.classList.add('flash');
    });
  }

  // ------------------------------------------------------------ territory
  function paintAt(px, py, idx, radiusCells, ownerName) {
    var cx = Math.floor((px - MAP.x) / MAP.w * COLS);
    var cy = Math.floor((py - MAP.y) / MAP.h * ROWS);
    var r = Math.ceil(radiusCells), changed = 0;
    for (var y = cy - r; y <= cy + r; y++) {
      for (var x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        if (Math.hypot(x - cx, y - cy) > radiusCells) continue;
        var cell = state.grid[y * COLS + x];
        if (cell === -2 || cell === idx) continue;
        if (cell >= 0 && shieldLeft(cell) > 0 && rng() < SETTINGS.shieldFactor) {
          continue; // shielded territory resists half the repaint
        }
        if (cell >= 0) state.cells[cell]--;
        state.grid[y * COLS + x] = idx;
        state.cells[idx]++;
        changed++;
      }
    }
    if (changed && ownerName) score(ownerName, changed);
    return changed;
  }

  // ------------------------------------------------------------ enlisting
  function parseCountry(text) {
    var t = (text || '').trim();
    if (!t) return -1;
    if (SETTINGS.joinFormats.number) {
      var m = t.match(/^#?(\d{1,2})[.!]?$/);
      if (m) {
        var n = parseInt(m[1], 10);
        return (n >= 1 && n <= SETTINGS.countries.length) ? n - 1 : -2;
      }
    }
    if (SETTINGS.joinFormats.flag) {
      for (var i = 0; i < SETTINGS.countries.length; i++) {
        if (t.indexOf(country(i).flag) !== -1) return i;
      }
    }
    if (SETTINGS.joinFormats.name) {
      var lower = ' ' + t.toLowerCase().replace(/[^a-zà-ÿ ]/g, ' ') + ' ';
      var best = -1, bestLen = 0;
      SETTINGS.countries.forEach(function (c, idx) {
        c.aliases.forEach(function (a) {
          if (lower.indexOf(' ' + a + ' ') !== -1 && a.length > bestLen) {
            best = idx; bestLen = a.length;
          }
        });
      });
      if (best >= 0) return best;
    }
    return -1;
  }
  function enlist(viewer, idx, how) {
    var prev = state.teams[viewer.name];
    if (prev === idx) {
      setStatus(country(idx).flag + ' ' + viewer.name + ' already fights for ' +
        country(idx).name + '!');
      return false;
    }
    if (prev != null && !SETTINGS.allowSwitch) {
      setStatus('🔒 ' + viewer.name + ' is locked to ' + country(prev).name + ' this round.');
      return false;
    }
    if (prev != null) state.joiners[prev]--;
    state.teams[viewer.name] = idx;
    state.joiners[idx]++;
    state.lastEvent = 'enlist:' + viewer.name + ':' + country(idx).name;
    score(viewer.name, 5);
    // matched flag is always shown so alias matches are obvious
    setStatus(country(idx).flag + ' ' + viewer.name + ' enlists for ' + country(idx).name +
      ' (' + (idx + 1) + ')' + (how ? ' ' + how : '') + '!');
    feed.push({ viewer: viewer, text: country(idx).flag + ' enlisted: ' + country(idx).name });
    pop(18 + idx * 13, 26, country(idx).flag + ' ' + viewer.name);
    TikLive.audio.pop();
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
    enlist(viewer, idx, why || '(auto-enlisted weakest)');
    return idx;
  }
  function promptFormats(viewer) {
    flashList();
    setStatus('💬 ' + viewer.name + ' — enlist by name, flag, or number: ' +
      SETTINGS.countries.map(function (c, i) {
        return (i + 1) + '=' + c.flag + c.name;
      }).join(' · '));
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
    state.forts = SETTINGS.countries.map(function (c, i) {
      var h = homeXY(i);
      return { id: i, owner: i, hp: SETTINGS.fortHp, x: h[0], y: h[1] };
    });
    state.units = []; state.teams = {}; // attack/gift queues carry over — paid gifts never drop
    state.shields = {}; state.explosions = [];
    state.capitalsTaken = 0; state.attacksLaunched = 0;
    state.winner = null; state.outcome = null; state.finalWarned = false;
    SETTINGS.countries.forEach(function (c, i) {
      var h = homeXY(i);
      paintAt(h[0], h[1], i, 6, null);
    });
  }
  function startLobby() {
    resetMap();
    state.phase = 'lobby';
    state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    $('tw-ceremony').classList.add('hidden');
    setBanner('💬 ENLIST: comment ' + country(0).name + ' · ' + country(0).flag + ' · or 1');
    setStatus('Round ' + state.round + ' — enlist by country name, flag emoji, or number!');
    setMoment('🎁 small = 🪖 squad · medium = tank · large = 🚀 missile · ' +
      SETTINGS.megaCoinsThreshold + '+ = 🛰️ orbital strike');
    feed.push({ text: '🎖️ Round ' + state.round + ' enlistment open' });
    render();
  }
  function countriesWithJoiners() {
    return state.joiners.filter(function (n) { return n > 0; }).length;
  }
  function botEnlist() {
    state.botSeq++;
    var viewer = rememberViewer({ name: 'Bot-' + state.botSeq, photoUrl: '' });
    enlist(viewer, weakestIdx(), '(bot)');
    return viewer;
  }
  function startWar() {
    if (countriesWithJoiners() < SETTINGS.minCountriesToStart) {
      if (SETTINGS.fallbackBots) {
        while (countriesWithJoiners() < SETTINGS.minCountriesToStart) botEnlist();
      } else {
        state.phaseEndsAt = now() + 3000;
        setBanner('⏳ WAITING — need ' + SETTINGS.minCountriesToStart + '+ countries enlisted!');
        return;
      }
    }
    state.phase = 'war';
    state.phaseEndsAt = now() + SETTINGS.warMs;
    setBanner('⚔️ WAR! Dominate the map — gifts launch attacks!');
    setStatus('🎖️ Fronts are moving. Tanks and missiles target enemy capitals.');
    feed.push({ text: '⚔️ War declared — round ' + state.round });
    addShake(7, 380);
    canvasFloat('⚔️ WAR!', 516, 300, '#fca5a5', 88);
    TikLive.audio.beep(392, 240);
    render();
  }
  function endRound(reason) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    var ranked = SETTINGS.countries.map(function (c, i) {
      return { i: i, pct: pct(i), capitals: capitalsHeld(i), captures: state.captures[i] };
    }).sort(function (a, b) {
      if (b.pct !== a.pct) return b.pct - a.pct;
      return b.capitals - a.capitals;
    });
    var top = ranked[0], second = ranked[1];
    var shared = second && Math.abs(top.pct - second.pct) < 0.05 &&
      top.capitals === second.capitals;
    state.winner = shared ? null : country(top.i).name;
    state.outcome = (shared ? 'shared-victory' : 'winner:' + country(top.i).name) +
      (reason ? ':' + reason : '');
    if (!shared) state.wins[country(top.i).name] = (state.wins[country(top.i).name] || 0) + 1;
    var topAttacker = boardRows()[0];
    $('tw-ceremony-emoji').textContent = shared ? '🤝🏆' : country(top.i).flag + '🏆';
    $('tw-ceremony-title').textContent = shared ? 'SHARED VICTORY!'
      : country(top.i).name.toUpperCase() + ' WINS THE WAR!';
    $('tw-ceremony-sub').textContent = 'Round ' + state.round + ' — ' +
      top.pct.toFixed(1) + '% territory · ⭐ ' + top.capitals + ' capitals · top attacker: ' +
      (topAttacker ? topAttacker.name : '—');
    $('tw-ceremony-stand').innerHTML = ranked.map(function (r, n) {
      return (n + 1) + '. ' + country(r.i).flag + ' <b>' + TikLive.escapeHtml(country(r.i).name) +
        '</b> ' + r.pct.toFixed(1) + '% · ⭐' + r.capitals + ' · 👥' + state.joiners[r.i];
    }).join('<br>');
    $('tw-ceremony-recap').textContent = '📊 War recap: ' + state.attacksLaunched +
      ' attacks launched · ' + state.capitalsTaken + ' capitals taken · ' +
      TikLive.fmtNum(state.totalGifts) + ' gifts · ' +
      TikLive.fmtNum(state.totalLikes) + ' likes';
    addShake(9, 460);
    $('tw-ceremony').classList.remove('hidden');
    setBanner('🏆 ' + (shared ? 'SHARED VICTORY' : country(top.i).flag + ' ' +
      country(top.i).name.toUpperCase() + ' DOMINATES THE MAP!'), 'win');
    feed.push({ text: '🏆 ' + (shared ? 'Shared victory' : country(top.i).name + ' wins') +
      ' with ' + top.pct.toFixed(1) + '%' });
    confetti(34, ['🎉', '🏆', '🎖️', country(top.i).flag]);
    TikLive.audio.fanfare();
    save();
    render();
  }
  function nextRound() { state.round++; startLobby(); }
  function checkEarlyEnd() {
    if (state.phase !== 'war') return;
    var li = leaderIdx();
    if (pct(li) >= SETTINGS.dominationPct) { endRound('domination'); return; }
    if (SETTINGS.earlyVictory && capitalsHeld(li) === state.forts.length) {
      endRound('all-capitals');
    }
  }

  // ------------------------------------------------------------ attacks
  function pickFortTarget(idx, fromX, fromY) {
    var enemies = state.forts.filter(function (f) { return f.owner !== idx; });
    if (!enemies.length) return -1;
    enemies.sort(function (a, b) {
      if (SETTINGS.attackTarget === 'weakest-enemy') return a.hp - b.hp;
      return Math.hypot(a.x - fromX, a.y - fromY) - Math.hypot(b.x - fromX, b.y - fromY);
    });
    return enemies[0].id;
  }
  function frontierTarget(idx) {
    // squad objective: an enemy/neutral land cell near our border
    var home = homeXY(idx), best = null, bestScore = Infinity;
    for (var k = 0; k < 60; k++) {
      var x = Math.floor(rng() * COLS), y = Math.floor(rng() * ROWS);
      var cell = state.grid[y * COLS + x];
      if (cell === -2 || cell === idx) continue;
      var xy = cellXY(x, y);
      var d = Math.hypot(xy[0] - home[0], xy[1] - home[1]) + rng() * 260;
      if (d < bestScore) { bestScore = d; best = xy; }
    }
    return best || home;
  }
  function queueAttack(kind, idx, ownerName) {
    state.attackQueue.push({ kind: kind, country: idx, owner: ownerName });
  }
  function launchAttacks() {
    var t = now();
    if (t < state.nextLaunchAt) return;
    for (var i = 0; i < state.attackQueue.length; i++) {
      var a = state.attackQueue[i];
      var liveMine = state.units.filter(function (u) { return u.country === a.country; }).length;
      var liveMissiles = state.units.filter(function (u) {
        return u.kind === 'missile' || u.kind === 'orbital';
      }).length;
      if (liveMine >= SETTINGS.attackCapPerCountry) continue;
      if ((a.kind === 'missile' || a.kind === 'orbital') &&
          liveMissiles >= SETTINGS.missileCapGlobal) continue;
      state.attackQueue.splice(i, 1);
      state.nextLaunchAt = t + SETTINGS.attackGapMs;
      var from = homeXY(a.country);
      var fortId = -1, tx, ty;
      if (a.kind === 'squad') {
        var ft = frontierTarget(a.country);
        tx = ft[0]; ty = ft[1];
      } else {
        fortId = pickFortTarget(a.country, from[0], from[1]);
        if (fortId >= 0) { tx = state.forts[fortId].x; ty = state.forts[fortId].y; }
        else { var ft2 = frontierTarget(a.country); tx = ft2[0]; ty = ft2[1]; }
      }
      state.units.push({ kind: a.kind, country: a.country, owner: a.owner,
        x0: from[0], y0: from[1], x: from[0], y: from[1], tx: tx, ty: ty,
        fortId: fortId, startAt: t,
        travelMs: SETTINGS.attacks[a.kind].travelMs });
      state.attacksLaunched++;
      state.lastEvent = 'attack:' + a.kind + ':' + a.owner;
      if (a.kind === 'missile' || a.kind === 'orbital') {
        TikLive.audio.beep(1200, 300);
        canvasFloat(a.kind === 'orbital' ? '🛰️ ORBITAL INBOUND!' : '🚀 MISSILE AWAY!',
          tx, Math.max(90, ty - 110), '#fca5a5', 50);
      }
      else if (a.kind === 'tank') TikLive.audio.thud();
      else TikLive.audio.beep(520, 110);
      return; // one launch per pacing window
    }
  }
  function impact(unit) {
    var spec = SETTINGS.attacks[unit.kind];
    var fort = unit.fortId >= 0 ? state.forts[unit.fortId] : null;
    var defender = fort ? fort.owner : -1;
    var shielded = defender >= 0 && shieldLeft(defender) > 0;
    var radius = spec.paintCells * (shielded ? 0.7 : 1);
    var changed = paintAt(unit.tx, unit.ty, unit.country, radius, unit.owner);
    state.explosions.push({ x: unit.tx, y: unit.ty, at: now(),
      big: unit.kind === 'missile' || unit.kind === 'orbital' });
    var shakeByKind = { squad: 3, tank: 6, missile: 11, orbital: 16 };
    addShake(shakeByKind[unit.kind] || 4, unit.kind === 'orbital' ? 620 : 380);
    if (unit.kind === 'missile' || unit.kind === 'orbital') hitStopUntil = now() + 90;
    if (fort) fort.hitAt = now();
    canvasFloat(spec.label + ' +' + changed + ' cells', unit.tx,
      Math.max(90, unit.ty - 80), country(unit.country).color,
      unit.kind === 'orbital' ? 54 : 40);
    score(unit.owner, spec.fortDamage);
    if (fort && fort.owner !== unit.country && spec.fortDamage > 0) {
      var dmg = Math.round(spec.fortDamage * (shielded ? SETTINGS.shieldFactor : 1));
      fort.hp -= dmg;
      pop(fort.x / canvas.width * 100, fort.y / canvas.height * 100,
        '💥 -' + dmg + (shielded ? ' 🛡️' : ''));
      TikLive.audio.thud();
      if (fort.hp <= 0) {
        var old = fort.owner;
        fort.owner = unit.country;
        fort.hp = SETTINGS.fortCaptureHp;
        state.captures[unit.country]++;
        state.capitalsTaken++;
        paintAt(fort.x, fort.y, unit.country, 5, unit.owner);
        setBanner('⭐ ' + country(unit.country).flag + ' ' +
          country(unit.country).name.toUpperCase() + ' CAPTURES THE ' +
          country(old).name.toUpperCase() + ' CAPITAL!', 'win');
        setStatus('🎺 ' + unit.owner + ' took the capital for ' +
          country(unit.country).name + '!');
        feed.push({ viewer: state.viewers[unit.owner],
          text: '⭐ captured ' + country(old).flag + ' capital for ' + country(unit.country).flag });
        confetti(18, ['⭐', '🎉', country(unit.country).flag]);
        addShake(14, 560); hitStopUntil = now() + 110;
        canvasFloat('⭐ CAPITAL TAKEN!', fort.x, Math.max(90, fort.y - 120),
          country(unit.country).color, 58);
        TikLive.audio.fanfare();
        save();
      } else {
        setStatus(spec.label + ' from ' + unit.owner + ' hits ' + country(fort.owner).flag +
          ' capital — ' + Math.max(0, Math.round(fort.hp)) + ' HP left!');
      }
    } else {
      setStatus(spec.label + ' from ' + unit.owner + ' repaints ' + changed +
        ' cells for ' + country(unit.country).flag + ' ' + country(unit.country).name + '!');
      feed.push({ viewer: state.viewers[unit.owner],
        text: spec.label + ' +' + changed + ' cells ' + country(unit.country).flag });
    }
    checkEarlyEnd();
    render();
  }
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var idx = state.teams[viewer.name];
    if (idx == null) {
      if (SETTINGS.unjoinedGift === 'prompt-hold') {
        (state.heldGifts[viewer.name] = state.heldGifts[viewer.name] || []).push(g);
        promptFormats(viewer);
        feed.push({ viewer: viewer, text: '🎁 gift held — enlist first!' });
        render();
        return;
      }
      idx = ensureTeam(viewer, '(gift auto-enlist)');
    }
    var kind = g.coins >= SETTINGS.megaCoinsThreshold ? 'orbital' : SETTINGS.giftAttack[g.tier];
    queueAttack(kind, idx, viewer.name);
    state.lastEvent = 'gift:' + kind + ':' + viewer.name;
    score(viewer.name, Math.max(1, Math.round(g.coins / 10)));
    setStatus('🎁 ' + viewer.name + ' launches ' + SETTINGS.attacks[kind].label +
      ' for ' + country(idx).flag + ' ' + country(idx).name + '!');
    feed.push({ viewer: viewer, text: '🎁 ' + SETTINGS.attacks[kind].label + ' ' + country(idx).flag });
    attackChain = (now() - lastAttackChainAt < 5000) ? attackChain + 1 : 1;
    lastAttackChainAt = now(); attackChainUntil = now() + 5000;
    if (attackChain >= 3) canvasFloat('🔥 ATTACK CHAIN x' + attackChain, 516, 130, '#fdba74', 50);
    if (kind === 'orbital') { confetti(14, ['🛰️', '💥', country(idx).flag]); TikLive.audio.fanfare(); }
    else if (kind === 'missile') { TikLive.audio.chaChing(); TikLive.audio.beep(1568, 260); }
    else if (kind === 'tank') TikLive.audio.chaChing();
    else { TikLive.audio.beep(660, 140); TikLive.audio.beep(880, 170); }
    render();
    save();
  }

  // ------------------------------------------------------------ events
  function human(ev) { state.lastHumanAt = now(); return rememberViewer(ev.viewer); }
  TikLive.on('comment', function (ev) {
    var viewer = human(ev);
    state.totalComments++;
    var idx = parseCountry(ev.text || '');
    if (idx >= 0) {
      enlist(viewer, idx, '');
    } else if (idx === -2) {
      state.lastEvent = 'invalid-number:' + viewer.name;
      promptFormats(viewer);
      feed.push({ viewer: viewer, text: '❓ invalid country number' });
    } else {
      var mine = state.teams[viewer.name];
      if (mine != null && SETTINGS.battleCry) {
        state.lastEvent = 'battle-cry:' + viewer.name;
        score(viewer.name, 1);
        pop(20 + rng() * 60, 30 + rng() * 30,
          country(mine).flag + ' ' + viewer.name + '!');
        feed.push({ viewer: viewer, text: country(mine).flag + ' battle cry: ' +
          (ev.text || '').slice(0, 36) });
        TikLive.audio.beep(660, 90);
      } else {
        state.lastEvent = 'chat:' + viewer.name;
        promptFormats(viewer);
        feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
      }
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
    if (!SETTINGS.likeReinforce) return;
    state.likeBank[viewer.name] = (state.likeBank[viewer.name] || 0) + (ev.count || 1);
    while (state.likeBank[viewer.name] >= SETTINGS.likesPerShield) {
      state.likeBank[viewer.name] -= SETTINGS.likesPerShield;
      var idx = state.teams[viewer.name];
      if (idx == null) {
        setStatus('❤️ ' + viewer.name + ' — enlist (name/flag/number) and your likes will shield!');
        feed.push({ viewer: viewer, text: '❤️ likes banked — enlist first!' });
        break;
      }
      var until = Math.max(now(), state.shields[idx] || 0) + SETTINGS.shieldMs;
      state.shields[idx] = Math.min(now() + SETTINGS.shieldMaxMs, until);
      state.lastEvent = 'shield:' + viewer.name;
      setStatus('🛡️ ' + viewer.name + '\'s likes shield ' + country(idx).flag + ' ' +
        country(idx).name + ' — incoming attacks halved!');
      feed.push({ viewer: viewer, text: '🛡️ shield up ' + country(idx).flag });
      TikLive.audio.chaChing();
    }
    render();
  });
  TikLive.on('gift', function (ev) {
    human(ev);
    state.totalGifts++;
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = human(ev);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    var idx = ensureTeam(viewer, '(follow auto-enlist)');
    if (SETTINGS.followFlagPlant) {
      var ft = frontierTarget(idx);
      var changed = paintAt(ft[0], ft[1], idx, 2, viewer.name);
      pop(ft[0] / canvas.width * 100, ft[1] / canvas.height * 100,
        country(idx).flag + ' ' + viewer.name);
      setStatus('➕ ' + viewer.name + ' followed — flag planted for ' + country(idx).flag +
        ' ' + country(idx).name + ' (+' + changed + ' cells)!');
      feed.push({ viewer: viewer, text: '➕ followed — 🚩 flag planted ' + country(idx).flag });
    }
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = human(ev);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    var idx = ensureTeam(viewer, '(share auto-enlist)');
    if (SETTINGS.shareAttack) {
      queueAttack('squad', idx, viewer.name);
      setStatus('🔁 ' + viewer.name + ' shared — bonus squad marches for ' +
        country(idx).flag + ' ' + country(idx).name + '!');
      feed.push({ viewer: viewer, text: '🔁 shared — 🪖 bonus squad' });
    }
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = human(ev);
    state.totalJoins++;
    state.lastEvent = 'join-room:' + viewer.name;
    setStatus('👋 ' + viewer.name + ' — enlist by country name, flag, or number!');
    feed.push({ viewer: viewer, text: '👋 joined the war room' });
    render();
  });

  // ------------------------------------------------------------ streamer
  function streamerStart() { if (state.phase === 'lobby') startWar(); }
  function streamerEnd() { if (state.phase === 'war') endRound('streamer'); }
  function streamerReset() {
    var wins = state.wins, round = state.round;
    state = freshState();
    state.wins = wins; state.round = round;
    store.clear();
    startLobby();
  }
  $('tw-btn-start').addEventListener('click', streamerStart);
  $('tw-btn-end').addEventListener('click', streamerEnd);
  $('tw-btn-reset').addEventListener('click', streamerReset);
  var muteBtn = $('tw-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
  $('tw-btn-bots').addEventListener('click', function () {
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
  // rng) so attack/scoring sequences are untouched.
  var fxParts = [], fxRings = [], prevForts = {}, seenBooms = {};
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
  function burst(x, y, color, n, power, grav) {
    for (var i = 0; i < n && fxParts.length < 520; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      fxParts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        r: 2.5 + Math.random() * 7, color: color, born: now(),
        life: 520 + Math.random() * 760, grav: grav == null ? 260 : grav });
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
        Math.max(0.6, p.r * (1 - 0.4 * (t - p.born) / p.life)), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    fxRings = fxRings.filter(function (r) { return t - r.born < 800; });
    fxRings.forEach(function (r) {
      var k = (t - r.born) / 800;
      ctx.globalAlpha = (1 - k) * 0.95;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 8 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 24 + k * (r.big ? 165 : 105), 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  var SKIN = ['#f2c79b', '#c68642', '#8d5524', '#ffdbac', '#e0ac69'];
  function drawSoldier(x, y, s, col, t, phase, flip, seed) {
    var march = Math.sin(t / 135 + phase);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip * s, s);
    ctx.fillStyle = 'rgba(2,6,17,.4)';
    ellipse(0, 27, 17, 5.5); ctx.fill();
    // marching legs + boots
    ctx.strokeStyle = '#374151'; ctx.lineWidth = 7.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(-4 + march * 9, 24); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, 8); ctx.lineTo(4 - march * 9, 24); ctx.stroke();
    ctx.fillStyle = '#111827';
    ellipse(-3 + march * 9, 26, 7.5, 4); ctx.fill();
    ellipse(5 - march * 9, 26, 7.5, 4); ctx.fill();
    // backpack
    ctx.fillStyle = '#4d5b2f';
    rr(-17, -12, 11, 22, 4); ctx.fill();
    ctx.fillStyle = '#64763c';
    rr(-17, -12, 11, 7, 3); ctx.fill();
    // uniform torso with belt + pockets + country stripe
    var ug = ctx.createLinearGradient(-11, 0, 13, 0);
    ug.addColorStop(0, shade(col, -38)); ug.addColorStop(0.5, col);
    ug.addColorStop(1, shade(col, -52));
    ctx.fillStyle = ug;
    rr(-11, -14, 24, 25, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.5)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(-11, 4, 24, 5);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-2.5, 4.6, 6, 3.8);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(3, -11, 7, 4);
    ctx.fillStyle = 'rgba(2,6,17,.35)';
    rr(-8, -6, 6, 7, 2); ctx.fill();
    rr(4, -6, 6, 7, 2); ctx.fill();
    // arms: front arm carries rifle, rear arm swings
    ctx.strokeStyle = shade(col, -44); ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-8, -8); ctx.lineTo(-15, 4 - march * 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, -8); ctx.lineTo(17, 0); ctx.stroke();
    ctx.fillStyle = SKIN[seed % SKIN.length];
    ctx.beginPath(); ctx.arc(-15, 5 - march * 6, 4.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(17, 0, 4.6, 0, Math.PI * 2); ctx.fill();
    // rifle angled forward
    ctx.save();
    ctx.translate(14, -3);
    ctx.rotate(-0.42 + Math.sin(t / 270 + phase) * 0.05);
    ctx.fillStyle = '#292524';
    rr(-4, -3, 34, 6, 3); ctx.fill();
    ctx.fillStyle = '#57534e';
    ctx.fillRect(24, -2, 12, 4);
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.moveTo(-4, 0); ctx.lineTo(-13, 7); ctx.lineTo(-7, 10); ctx.lineTo(2, 3);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(6, 3, 5, 9);
    ctx.restore();
    // head: face, determined brows, helmet with strap + star
    ctx.fillStyle = SKIN[seed % SKIN.length];
    ctx.beginPath(); ctx.arc(1, -25, 11.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(5.5, -25, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-2.5, -25, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, -30.5); ctx.lineTo(0, -28.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, -30.5); ctx.lineTo(3.4, -28.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-1, -18.6); ctx.lineTo(5, -18.6); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.45)';
    ellipse(-7.5, -20.5, 3.4, 2.2); ctx.fill();
    var hg = ctx.createLinearGradient(-12, -38, 14, -26);
    hg.addColorStop(0, '#64763c'); hg.addColorStop(1, '#3f4d24');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(1, -28, 13, Math.PI * 0.98, Math.PI * 2.02); ctx.fill();
    ellipse(1, -28, 15.5, 4.6); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-9, -27); ctx.quadraticCurveTo(-6, -16, 0, -15); ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = '900 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('★', 1, -31);
    ctx.restore();
  }
  function drawTank(x, y, col, ang, t, seed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(2,6,17,.45)';
    ellipse(0, 26, 52, 11); ctx.fill();
    // tracks with spinning road wheels
    [-19, 19].forEach(function (ty) {
      ctx.fillStyle = '#1c1917';
      rr(-46, ty - 10, 92, 20, 10); ctx.fill();
      ctx.strokeStyle = '#44403c'; ctx.lineWidth = 2.4; ctx.stroke();
      for (var wi = 0; wi < 5; wi++) {
        var wx = -34 + wi * 17;
        ctx.fillStyle = '#57534e';
        ctx.beginPath(); ctx.arc(wx, ty, 7.4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 2;
        var ra = t / 130 + wi;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(ra) * 6, ty - Math.sin(ra) * 6);
        ctx.lineTo(wx + Math.cos(ra) * 6, ty + Math.sin(ra) * 6);
        ctx.stroke();
      }
    });
    // hull with sloped nose, camo blobs, country stripe
    var hull = ctx.createLinearGradient(0, -24, 0, 24);
    hull.addColorStop(0, shade(col, 26)); hull.addColorStop(0.55, col);
    hull.addColorStop(1, shade(col, -58));
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(-44, -17); ctx.lineTo(30, -17); ctx.lineTo(50, 0);
    ctx.lineTo(30, 17); ctx.lineTo(-44, 17);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.6)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.fillStyle = 'rgba(2,6,17,.22)';
    ellipse(-26, -8, 13, 6, 0.4); ctx.fill();
    ellipse(16, 10, 15, 6, -0.3); ctx.fill();
    ellipse(-6, 12, 10, 5, 0.2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.fillRect(-44, -3.4, 76, 6.8);
    ctx.fillStyle = '#fde047';
    ctx.font = '900 17px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('★', -34, 6);
    // headlights
    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.arc(42, -9, 4.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(42, 9, 4.4, 0, Math.PI * 2); ctx.fill();
    // turret + long barrel with muzzle brake
    ctx.strokeStyle = '#292524'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(74, 0); ctx.stroke();
    ctx.strokeStyle = '#57534e'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(74, -2); ctx.stroke();
    ctx.fillStyle = '#1c1917';
    rr(62, -7, 15, 14, 3); ctx.fill();
    var tg = ctx.createRadialGradient(-6, -8, 3, 0, 0, 27);
    tg.addColorStop(0, shade(col, 58)); tg.addColorStop(1, shade(col, -44));
    ctx.fillStyle = tg;
    ellipse(-2, 0, 27, 21); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.6)'; ctx.lineWidth = 2.6; ctx.stroke();
    // commander popping from the hatch: face + helmet + goggles
    ctx.fillStyle = SKIN[seed % SKIN.length];
    ctx.beginPath(); ctx.arc(-8, -4, 10.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3f4d24';
    ctx.beginPath(); ctx.arc(-8, -7, 11.5, Math.PI, 0); ctx.fill();
    ellipse(-8, -7, 13.5, 4); ctx.fill();
    ctx.fillStyle = '#0ea5e9';
    rr(-16, -9.5, 16, 6.4, 3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(-14, -8.6, 5, 2.4);
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-8, 1.5, 4.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ellipse(-15.5, 0.5, 3.2, 2.1); ctx.fill();
    ellipse(-0.5, 0.5, 3.2, 2.1); ctx.fill();
    // antenna + pennant
    ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-26, -12); ctx.lineTo(-40, -44); ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-40, -44);
    ctx.quadraticCurveTo(-28, -47 + Math.sin(t / 150) * 2.4, -18, -42);
    ctx.quadraticCurveTo(-29, -39, -40, -37);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawMissile(x, y, col, ang, t, seed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    // flickering flame
    var fl = 30 + Math.sin(t / 42) * 9 + Math.random() * 8;
    var fg = ctx.createLinearGradient(-34, 0, -34 - fl, 0);
    fg.addColorStop(0, 'rgba(254,240,138,.98)');
    fg.addColorStop(0.45, 'rgba(249,115,22,.92)');
    fg.addColorStop(1, 'rgba(220,38,38,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-32, -10);
    ctx.quadraticCurveTo(-34 - fl, 0, -32, 10);
    ctx.closePath(); ctx.fill();
    // fins
    ctx.fillStyle = shade(col, -30);
    ctx.beginPath();
    ctx.moveTo(-18, -12); ctx.lineTo(-38, -30); ctx.lineTo(-30, -8);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18, 12); ctx.lineTo(-38, 30); ctx.lineTo(-30, 8);
    ctx.closePath(); ctx.fill();
    // body: white hull, country band, red nose
    var bg = ctx.createLinearGradient(0, -16, 0, 16);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.55, '#e2e8f0');
    bg.addColorStop(1, '#94a3b8');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-34, -13); ctx.lineTo(24, -13);
    ctx.quadraticCurveTo(52, -8, 64, 0);
    ctx.quadraticCurveTo(52, 8, 24, 13);
    ctx.lineTo(-34, 13);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.55)'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(-14, -13, 15, 26);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(38, -10.6);
    ctx.quadraticCurveTo(54, -6, 64, 0);
    ctx.quadraticCurveTo(54, 6, 38, 10.6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.fillRect(-30, -10, 58, 5);
    // porthole with pilot face
    ctx.fillStyle = '#0c4a6e';
    ctx.beginPath(); ctx.arc(16, 0, 10.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = SKIN[seed % SKIN.length];
    ctx.beginPath(); ctx.arc(16, 1.5, 7.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.arc(16, -2.6, 7.6, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(13.4, 1.4, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(18.6, 1.4, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.arc(16, 3.6, 3.2, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = '900 15px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('★', -6.5, 5.5);
    ctx.restore();
  }
  function drawSatellite(x, y, col, t, tx, ty) {
    // targeting beam down to the strike point
    ctx.save();
    var beam = ctx.createLinearGradient(x, y, tx, ty);
    beam.addColorStop(0, 'rgba(125,211,252,.5)');
    beam.addColorStop(1, 'rgba(248,113,113,.06)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x - 7, y + 16); ctx.lineTo(x + 7, y + 16);
    ctx.lineTo(tx + 46, ty); ctx.lineTo(tx - 46, ty);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(x, y + Math.sin(t / 640) * 5);
    ctx.rotate(Math.sin(t / 1100) * 0.07);
    // solar wings
    [-1, 1].forEach(function (side) {
      ctx.save();
      ctx.translate(side * 52, 0);
      ctx.rotate(side * 0.1);
      var pg = ctx.createLinearGradient(-38, 0, 38, 0);
      pg.addColorStop(0, '#1d4ed8'); pg.addColorStop(0.5, '#38bdf8');
      pg.addColorStop(1, '#1e40af');
      ctx.fillStyle = pg;
      rr(-38, -17, 76, 34, 5); ctx.fill();
      ctx.strokeStyle = '#bfdbfe'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.strokeStyle = 'rgba(219,234,254,.65)'; ctx.lineWidth = 1.6;
      for (var gx = -19; gx <= 19; gx += 19) {
        ctx.beginPath(); ctx.moveTo(gx, -17); ctx.lineTo(gx, 17); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(-38, 0); ctx.lineTo(38, 0); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(side * 14, 0); ctx.lineTo(side * 20, 0); ctx.stroke();
    });
    // bus body with foil wrap + country band
    var bg2 = ctx.createLinearGradient(-18, -24, 18, 24);
    bg2.addColorStop(0, '#fde68a'); bg2.addColorStop(0.5, '#f59e0b');
    bg2.addColorStop(1, '#b45309');
    ctx.fillStyle = bg2;
    rr(-19, -25, 38, 50, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.55)'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(-19, 8, 38, 10);
    // dish aimed down + blinking beacon
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(0, 30, 21, 9, 0, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.beginPath(); ctx.moveTo(0, 25); ctx.lineTo(0, 38); ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(0, 40, 3.6, 0, Math.PI * 2); ctx.fill();
    if (Math.sin(t / 240) > 0.25) {
      ctx.fillStyle = 'rgba(248,113,113,.95)';
      ctx.beginPath(); ctx.arc(13, -29, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(248,113,113,.3)';
      ctx.beginPath(); ctx.arc(13, -29, 11, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-10, -25); ctx.lineTo(-18, -46); ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.arc(-18, -48, 4, 0, Math.PI * 2); ctx.fill();
    ctx.font = '900 16px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText('★', 0, 1);
    ctx.restore();
  }
  function drawFort(f, t) {
    var col = country(f.owner).color;
    var prev = prevForts[f.id];
    if (prev && prev.owner !== f.owner) {
      burst(f.x, f.y - 12, col, 48, 205);
      burst(f.x, f.y - 12, '#fde047', 24, 160);
      fxRings.push({ x: f.x, y: f.y, color: col, born: t, big: true });
    } else if (prev && f.hp < prev.hp - 0.5) {
      burst(f.x, f.y - 18, '#fb923c', 16, 145);
      burst(f.x, f.y - 18, '#9ca3af', 9, 85, 60);
    }
    prevForts[f.id] = { owner: f.owner, hp: f.hp };
    if (f.hp < 42 && Math.random() < 0.18) {
      fxParts.push({ x: f.x + (Math.random() - 0.5) * 48, y: f.y - 46,
        vx: 10 + Math.random() * 16, vy: -36 - Math.random() * 24,
        r: 6 + Math.random() * 8, color: 'rgba(100,116,139,.85)',
        born: t, life: 1200, grav: -28 });
    }
    // shield dome
    if (shieldLeft(f.owner) > 0) {
      ctx.save();
      var dome = ctx.createRadialGradient(f.x, f.y - 6, 12, f.x, f.y - 6, 86);
      dome.addColorStop(0, 'rgba(125,211,252,.05)');
      dome.addColorStop(0.8, 'rgba(56,189,248,.16)');
      dome.addColorStop(1, 'rgba(56,189,248,.4)');
      ctx.fillStyle = dome;
      ctx.beginPath(); ctx.arc(f.x, f.y - 6, 84, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(125,211,252,.95)';
      ctx.lineWidth = 4.5;
      ctx.setLineDash([16, 11]);
      ctx.lineDashOffset = -t / 26;
      ctx.beginPath(); ctx.arc(f.x, f.y - 6, 84, Math.PI, 0); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(186,230,253,.5)'; ctx.lineWidth = 2.4;
      [0.42, 0.72].forEach(function (k) {
        ctx.beginPath();
        ctx.ellipse(f.x, f.y - 6, 84 * k, 84 * Math.sqrt(1 - k * k), 0, Math.PI, 0);
        ctx.stroke();
      });
      ctx.font = '30px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('🛡️', f.x - 66, f.y - 58 + Math.sin(t / 330) * 3);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(f.x, f.y);
    if (f.hitAt && t - f.hitAt < 440) {
      var hw = Math.sin((t - f.hitAt) / 440 * Math.PI);
      ctx.rotate(Math.sin((t - f.hitAt) / 52) * 0.05 * hw);
      ctx.scale(1 + hw * 0.07, 1 - hw * 0.06);
    }
    ctx.fillStyle = 'rgba(2,6,17,.5)';
    ellipse(0, 44, 62, 15); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 5;
    ctx.globalAlpha = 0.7 + Math.sin(t / 380 + f.id) * 0.22;
    ellipse(0, 42, 59, 14); ctx.stroke();
    ctx.globalAlpha = 1;
    // searchlight sweeping from the right tower
    var sweep = Math.sin(t / 1250 + f.id * 1.9) * 0.85 - 0.5;
    ctx.save();
    ctx.translate(40, -52);
    ctx.rotate(sweep);
    var lg = ctx.createLinearGradient(0, 0, 0, -185);
    lg.addColorStop(0, 'rgba(254,240,138,.34)');
    lg.addColorStop(1, 'rgba(254,240,138,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(38, -185); ctx.lineTo(-38, -185);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // curtain wall + side towers
    [-40, 40].forEach(function (tx) {
      var tg = ctx.createLinearGradient(tx - 16, 0, tx + 16, 0);
      tg.addColorStop(0, '#475569'); tg.addColorStop(0.5, '#94a3b8');
      tg.addColorStop(1, '#334155');
      ctx.fillStyle = tg;
      rr(tx - 16, -40, 32, 80, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(2,6,17,.65)'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.fillStyle = '#64748b';
      for (var bx = -16; bx < 16; bx += 11) ctx.fillRect(tx + bx + 1, -52, 8, 13);
      ctx.fillStyle = '#fef08a';
      rr(tx - 4.5, -26, 9, 14, 4); ctx.fill();
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1.6; ctx.stroke();
    });
    var wg = ctx.createLinearGradient(-34, 0, 34, 0);
    wg.addColorStop(0, '#64748b'); wg.addColorStop(0.5, '#a8b6c6');
    wg.addColorStop(1, '#475569');
    ctx.fillStyle = wg;
    rr(-34, -34, 68, 74, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(2,6,17,.65)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = 'rgba(15,23,42,.35)'; ctx.lineWidth = 1.7;
    [-16, 2, 20].forEach(function (yy) {
      ctx.beginPath(); ctx.moveTo(-32, yy); ctx.lineTo(32, yy); ctx.stroke();
    });
    ctx.fillStyle = '#94a3b8';
    for (var bx2 = -34; bx2 < 34; bx2 += 14) ctx.fillRect(bx2 + 1, -47, 10, 14);
    // country banner over the gate
    ctx.fillStyle = col;
    rr(-17, -31, 34, 24, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '19px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(country(f.owner).flag, 0, -13);
    // reinforced gate
    ctx.fillStyle = '#292524';
    ctx.beginPath();
    ctx.moveTo(-14, 40); ctx.lineTo(-14, 16);
    ctx.quadraticCurveTo(0, 2, 14, 16); ctx.lineTo(14, 40);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#78716c'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, 40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-14, 24); ctx.lineTo(14, 24); ctx.stroke();
    ctx.fillStyle = '#d6d3d1';
    [[-8, 17], [8, 17], [-8, 32], [8, 32]].forEach(function (pt) {
      ctx.beginPath(); ctx.arc(pt[0], pt[1], 2.2, 0, Math.PI * 2); ctx.fill();
    });
    // sandbags + crates at the base
    ctx.fillStyle = '#a3906a';
    [[-48, 36], [-34, 39], [36, 39], [50, 36], [-41, 29], [43, 29]].forEach(function (pt) {
      ellipse(pt[0], pt[1], 11, 6.5); ctx.fill();
      ctx.strokeStyle = 'rgba(87,70,40,.6)'; ctx.lineWidth = 1.6; ctx.stroke();
    });
    ctx.fillStyle = '#92600f';
    ctx.fillRect(52, 22, 17, 17);
    ctx.strokeStyle = '#5f3d08'; ctx.lineWidth = 2;
    ctx.strokeRect(52, 22, 17, 17);
    ctx.beginPath(); ctx.moveTo(52, 22); ctx.lineTo(69, 39); ctx.stroke();
    // cracks when hurt
    if (f.hp < 55) {
      ctx.strokeStyle = 'rgba(15,23,42,.85)'; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-28, -30); ctx.lineTo(-20, -14); ctx.lineTo(-27, 0); ctx.lineTo(-19, 14);
      ctx.stroke();
      if (f.hp < 32) {
        ctx.beginPath();
        ctx.moveTo(29, -28); ctx.lineTo(21, -12); ctx.lineTo(28, 2);
        ctx.stroke();
      }
    }
    // radar dish rotating on the left tower
    ctx.save();
    ctx.translate(-40, -58);
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, -4); ctx.stroke();
    ctx.rotate(Math.sin(t / 900 + f.id) * 0.7);
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(0, -8, 19, 8, 0, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, -19); ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(0, -20, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // sentry soldier on the wall
    drawSoldier(14, -58 + Math.sin(t / 430 + f.id * 2) * 1.4, 0.72, col, t,
      f.id * 2.1, 1, f.id + 2);
    // capital star + waving flag
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.moveTo(-6, -47); ctx.lineTo(-6, -102); ctx.stroke();
    var wave = Math.sin(t / 165 + f.id * 1.7) * 4;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-6, -102);
    ctx.quadraticCurveTo(13, -107 + wave, 30, -99 + wave);
    ctx.quadraticCurveTo(13, -93 + wave, -6, -87);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '17px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(country(f.owner).flag, 12, -91 + wave * 0.6);
    ctx.fillStyle = '#fde047';
    ctx.font = '900 27px system-ui';
    ctx.fillText('★', -6, -106);
    ctx.restore();
    // HP pill
    var hpw = 96;
    ctx.fillStyle = 'rgba(2,6,17,.9)';
    rr(f.x - hpw / 2, f.y + 54, hpw, 22, 11); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.2)';
    rr(f.x - hpw / 2 + 4, f.y + 58, hpw - 8, 14, 7); ctx.fill();
    ctx.fillStyle = f.hp > 40 ? '#4ade80' : '#f87171';
    if (f.hp > 0) {
      rr(f.x - hpw / 2 + 4, f.y + 58, (hpw - 8) * Math.max(0, f.hp) / SETTINGS.fortHp, 14, 7);
      ctx.fill();
    }
    ctx.font = '900 14px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText('★ ' + Math.max(0, Math.round(f.hp)) + ' HP', f.x, f.y + 69);
  }
  function drawReticle(x, y, col, t) {
    var r = 30 + Math.sin(t / 210) * 6;
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.globalAlpha = 0.9;
    for (var i = 0; i < 4; i++) {
      var a = i * Math.PI / 2 + t / 900;
      ctx.beginPath();
      ctx.arc(x, y, r, a + 0.32, a + Math.PI / 2 - 0.32);
      ctx.stroke();
    }
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, y, 4.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function draw() {
    var w = canvas.width, h = canvas.height, t = now();
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 450);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    // war-room ocean: deep navy, grid, radar sweep from map centre
    var sea = ctx.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#173a5e'); sea.addColorStop(0.55, '#10263f');
    sea.addColorStop(1, '#081426');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(125,211,252,.13)'; ctx.lineWidth = 1.6;
    for (var gx = 0; gx <= 10; gx++) {
      ctx.beginPath();
      ctx.moveTo(MAP.x + gx * MAP.w / 10, MAP.y);
      ctx.lineTo(MAP.x + gx * MAP.w / 10, MAP.y + MAP.h);
      ctx.stroke();
    }
    for (var gy = 0; gy <= 8; gy++) {
      ctx.beginPath();
      ctx.moveTo(MAP.x, MAP.y + gy * MAP.h / 8);
      ctx.lineTo(MAP.x + MAP.w, MAP.y + gy * MAP.h / 8);
      ctx.stroke();
    }
    var rcx = MAP.x + MAP.w / 2, rcy = MAP.y + MAP.h / 2;
    ctx.strokeStyle = 'rgba(74,222,128,.16)'; ctx.lineWidth = 2;
    [150, 290, 430].forEach(function (rad) {
      ctx.beginPath(); ctx.arc(rcx, rcy, rad, 0, Math.PI * 2); ctx.stroke();
    });
    var sweepA = t / 2600;
    var sweep = ctx.createConicGradient ?
      ctx.createConicGradient(sweepA, rcx, rcy) : null;
    if (sweep) {
      sweep.addColorStop(0, 'rgba(74,222,128,.2)');
      sweep.addColorStop(0.12, 'rgba(74,222,128,0)');
      sweep.addColorStop(1, 'rgba(74,222,128,0)');
      ctx.fillStyle = sweep;
      ctx.beginPath(); ctx.arc(rcx, rcy, 520, 0, Math.PI * 2); ctx.fill();
    }
    // sea sparkles + wave arcs
    ctx.strokeStyle = 'rgba(186,230,253,.34)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (var wi = 0; wi < 22; wi++) {
      var wx = hash2(wi, 3) * w, wy = 100 + hash2(wi, 7) * (h - 190);
      var cellAt = state.grid[Math.floor((wy - MAP.y) / MAP.h * ROWS) * COLS +
        Math.floor((wx - MAP.x) / MAP.w * COLS)];
      if (cellAt !== -2 && wx > MAP.x && wx < MAP.x + MAP.w &&
          wy > MAP.y && wy < MAP.y + MAP.h) continue;
      var ph = Math.sin(t / 760 + wi * 1.7) * 5;
      ctx.beginPath();
      ctx.arc(wx + ph, wy, 12, Math.PI * 1.12, Math.PI * 1.72);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(224,242,254,.5)';
    ctx.font = '900 24px system-ui'; ctx.textAlign = 'center';
    ctx.save(); ctx.translate(56, 470); ctx.rotate(-Math.PI / 2);
    ctx.fillText('P A C I F I C', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(724, 644); ctx.rotate(0.16);
    ctx.fillText('INDIAN OCEAN', 0, 0); ctx.restore();
    // land + territory cells: shaded + textured
    var cw = MAP.w / COLS, ch = MAP.h / ROWS;
    ctx.fillStyle = 'rgba(2,6,17,.5)';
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
        if (lat < 0.2) ctx.fillStyle = v < 0.5 ? '#5f7263' : '#52665a';
        else if (lat < 0.42) ctx.fillStyle = v < 0.5 ? '#85744c' : '#77663f';
        else if (lat < 0.68) ctx.fillStyle = v < 0.5 ? '#5d7a44' : '#4f6c3a';
        else ctx.fillStyle = v < 0.5 ? '#7d6c48' : '#6b5c3e';
      } else {
        ctx.fillStyle = shade(country(cell).color, Math.round((v - 0.5) * 36) - 6);
      }
      ctx.fillRect(px, py, cw + 0.7, ch + 0.7);
      ctx.fillStyle = 'rgba(255,255,255,.13)';
      ctx.fillRect(px, py, cw + 0.7, 3);
      if (v > 0.94) {                                  // pine cluster
        ctx.fillStyle = 'rgba(20,83,45,.9)';
        ctx.beginPath();
        ctx.moveTo(px + cw / 2, py + 1);
        ctx.lineTo(px + cw - 2, py + ch - 4);
        ctx.lineTo(px + 2, py + ch - 4);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(74,222,128,.7)';
        ctx.beginPath();
        ctx.moveTo(px + cw / 2, py + 1);
        ctx.lineTo(px + cw / 2 + 3.4, py + 8);
        ctx.lineTo(px + cw / 2 - 3.4, py + 8);
        ctx.closePath(); ctx.fill();
      } else if (v > 0.895) {                          // mountain
        ctx.fillStyle = 'rgba(100,116,139,.95)';
        ctx.beginPath();
        ctx.moveTo(px + 2, py + ch - 2);
        ctx.lineTo(px + cw / 2, py + 2);
        ctx.lineTo(px + cw - 2, py + ch - 2);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(248,250,252,.95)';
        ctx.beginPath();
        ctx.moveTo(px + cw / 2 - 3.6, py + 7.5);
        ctx.lineTo(px + cw / 2, py + 2);
        ctx.lineTo(px + cw / 2 + 3.6, py + 7.5);
        ctx.closePath(); ctx.fill();
      } else if (v < 0.08) {                           // town lights
        ctx.fillStyle = 'rgba(254,240,138,.9)';
        ctx.beginPath();
        ctx.arc(px + cw * 0.34, py + ch * 0.6, 2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.arc(px + cw * 0.66, py + ch * 0.42, 1.7, 0, Math.PI * 2); ctx.fill();
      }
    }
    // coastline + animated front lines between countries
    ctx.lineCap = 'round';
    for (var by = 0; by < ROWS; by++) for (var bx = 0; bx < COLS; bx++) {
      var c0 = state.grid[by * COLS + bx];
      if (c0 === -2) continue;
      var ex = MAP.x + bx * cw, ey = MAP.y + by * ch;
      var right = bx + 1 < COLS ? state.grid[by * COLS + bx + 1] : -2;
      var down = by + 1 < ROWS ? state.grid[(by + 1) * COLS + bx] : -2;
      if (right === -2 || down === -2) {
        ctx.strokeStyle = 'rgba(186,230,253,.75)'; ctx.lineWidth = 3.2;
        ctx.beginPath();
        if (right === -2) { ctx.moveTo(ex + cw, ey); ctx.lineTo(ex + cw, ey + ch); }
        if (down === -2) { ctx.moveTo(ex, ey + ch); ctx.lineTo(ex + cw, ey + ch); }
        ctx.stroke();
      } else if (c0 >= 0 && (right !== c0 || down !== c0)) {
        ctx.strokeStyle = 'rgba(254,240,138,.92)'; ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = -t / 60;
        ctx.beginPath();
        if (right !== c0) { ctx.moveTo(ex + cw, ey); ctx.lineTo(ex + cw, ey + ch); }
        if (down !== c0 && down !== -2) { ctx.moveTo(ex, ey + ch); ctx.lineTo(ex + cw, ey + ch); }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // compass
    ctx.save();
    ctx.translate(958, 148);
    ctx.fillStyle = 'rgba(2,6,17,.6)';
    ctx.beginPath(); ctx.arc(0, 0, 42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(253,224,71,.85)'; ctx.lineWidth = 3; ctx.stroke();
    for (var ci = 0; ci < 8; ci++) {
      ctx.save();
      ctx.rotate(ci * Math.PI / 4);
      ctx.fillStyle = ci % 2 ? 'rgba(255,255,255,.5)' : '#fde047';
      ctx.beginPath();
      ctx.moveTo(0, ci % 2 ? -23 : -35); ctx.lineTo(6, 0); ctx.lineTo(-6, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    ctx.font = '900 19px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('N', 0, -47);
    ctx.restore();
    // forts under units
    state.forts.forEach(function (f) { drawFort(f, t); });
    // attack trajectories, reticles, units
    state.units.forEach(function (u) {
      var col = country(u.country).color;
      var seed = nameHash(u.owner);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 4.4;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = -t / 34;
      ctx.beginPath();
      ctx.moveTo(u.x0, u.y0);
      if (u.kind === 'missile' || u.kind === 'orbital') {
        ctx.quadraticCurveTo((u.x0 + u.tx) / 2, Math.min(u.y0, u.ty) - 340, u.tx, u.ty);
      } else ctx.lineTo(u.tx, u.ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      drawReticle(u.tx, u.ty, u.kind === 'squad' ? '#fde047' : '#f87171', t);
      var ang = Math.atan2(u.ty - u.y0, u.tx - u.x0);
      var flip = u.tx >= u.x0 ? 1 : -1;
      if (u.kind === 'tank') {
        if (Math.random() < 0.5) {
          fxParts.push({ x: u.x - Math.cos(ang) * 46, y: u.y - Math.sin(ang) * 46 + 8,
            vx: -Math.cos(ang) * 30, vy: -26 - Math.random() * 20,
            r: 5 + Math.random() * 6, color: 'rgba(148,163,184,.8)',
            born: t, life: 760, grav: -34 });
        }
        drawTank(u.x, u.y, col, ang, t, seed);
      } else if (u.kind === 'squad') {
        // three marching soldiers in formation + flag bearer
        drawSoldier(u.x - flip * 34, u.y + 12, 0.92, col, t, 2.2, flip, seed + 1);
        drawSoldier(u.x + flip * 6, u.y - 8, 1.05, col, t, 0, flip, seed);
        drawSoldier(u.x - flip * 8, u.y + 26, 0.98, col, t, 4.1, flip, seed + 2);
        ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(u.x - flip * 34, u.y - 6);
        ctx.lineTo(u.x - flip * 34, u.y - 62);
        ctx.stroke();
        var fw = Math.sin(t / 150 + seed) * 3.4;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(u.x - flip * 34, u.y - 62);
        ctx.quadraticCurveTo(u.x - flip * 16, u.y - 67 + fw, u.x + flip * 2, u.y - 59 + fw);
        ctx.quadraticCurveTo(u.x - flip * 16, u.y - 53 + fw, u.x - flip * 34, u.y - 48);
        ctx.closePath(); ctx.fill();
        ctx.font = '16px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(country(u.country).flag, u.x - flip * 17, u.y - 51 + fw * 0.6);
      } else if (u.kind === 'missile') {
        if (Math.random() < 0.85) {
          fxParts.push({ x: u.x - Math.cos(ang) * 40, y: u.y - Math.sin(ang) * 40,
            vx: (Math.random() - 0.5) * 26, vy: 14 + Math.random() * 22,
            r: 6 + Math.random() * 8, color: 'rgba(226,232,240,.85)',
            born: t, life: 900, grav: -18 });
          if (fxParts.length > 520) fxParts.splice(0, fxParts.length - 520);
        }
        drawMissile(u.x, u.y, col, ang - 0.28 * Math.cos((t - u.startAt) / u.travelMs * Math.PI), t, seed);
      } else {
        drawSatellite(u.x, u.y - 60, col, t, u.tx, u.ty);
      }
      // owner pill
      var label = u.owner.slice(0, 10);
      ctx.font = '900 18px system-ui'; ctx.textAlign = 'center';
      var lw = ctx.measureText(label).width + 20;
      var ly = u.y + (u.kind === 'orbital' ? 6 : 48);
      ctx.fillStyle = 'rgba(2,6,17,.85)';
      rr(u.x - lw / 2, ly, lw, 25, 12); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, u.x, ly + 18);
    });
    // explosions: fireball + shockwave + debris
    state.explosions = state.explosions.filter(function (e) { return t - e.at < 700; });
    state.explosions.forEach(function (e) {
      var key = e.at + ':' + Math.round(e.x) + ':' + Math.round(e.y);
      if (!seenBooms[key]) {
        seenBooms[key] = 1;
        burst(e.x, e.y, '#fb923c', e.big ? 40 : 24, e.big ? 240 : 170);
        burst(e.x, e.y, '#fde047', e.big ? 26 : 15, e.big ? 190 : 135);
        burst(e.x, e.y, 'rgba(100,116,139,.9)', 14, 110, 40);
        fxRings.push({ x: e.x, y: e.y, color: '#fdba74', born: t, big: e.big });
      }
      var k = (t - e.at) / 700;
      if (k < 0 || k > 1) return;
      var R = (e.big ? 92 : 60) * (0.35 + k * 0.85);
      ctx.globalAlpha = (1 - k) * 0.95;
      var fg2 = ctx.createRadialGradient(e.x, e.y, 2, e.x, e.y, R);
      fg2.addColorStop(0, '#fff7ed');
      fg2.addColorStop(0.32, '#fde047');
      fg2.addColorStop(0.62, '#f97316');
      fg2.addColorStop(1, 'rgba(220,38,38,0)');
      ctx.fillStyle = fg2;
      ctx.beginPath(); ctx.arc(e.x, e.y, R, 0, Math.PI * 2); ctx.fill();
      // star spikes
      ctx.strokeStyle = 'rgba(254,240,138,.9)';
      ctx.lineWidth = 5 * (1 - k) + 1.5;
      ctx.lineCap = 'round';
      for (var si = 0; si < 8; si++) {
        var sa = si * Math.PI / 4 + e.at % 7;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(sa) * R * 0.45, e.y + Math.sin(sa) * R * 0.45);
        ctx.lineTo(e.x + Math.cos(sa) * R * 1.28, e.y + Math.sin(sa) * R * 1.28);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
    if (Object.keys(seenBooms).length > 60) seenBooms = {};
    drawFx(t);
    // vignette
    var vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.32, w / 2, h / 2, h * 0.8);
    vig.addColorStop(0, 'rgba(2,6,17,0)');
    vig.addColorStop(1, 'rgba(2,6,17,.46)');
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
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(2,6,17,.92)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    if (attackChain >= 3 && t < attackChainUntil) {
      ctx.fillStyle = 'rgba(2,6,17,.78)';
      rr(w / 2 - 150, 158, 300, 20, 10); ctx.fill();
      ctx.fillStyle = '#fb923c';
      rr(w / 2 - 150, 158, 300 * Math.max(0, (attackChainUntil - t) / 5000), 20, 10); ctx.fill();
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
    $('tw-timer').textContent = (state.phase === 'lobby' ? '💬 ' :
      state.phase === 'war' ? '⚔️ ' : '🏆 ') + fmtClock(left);
    var li = leaderIdx();
    $('tw-leader').textContent = country(li).flag + ' ' + pct(li).toFixed(0) + '%';
    $('tw-capitals').textContent = state.capitalsTaken;
    $('tw-attacks').textContent = state.units.length +
      (state.attackQueue.length ? ' (+' + state.attackQueue.length + ' queued)' : '');
    var lead = pct(li);
    if (state.phase === 'war' && prevLeader !== -1 && li !== prevLeader && lead > 1) {
      canvasFloat(country(li).flag + ' ' + country(li).name.toUpperCase() + ' TAKES CONTROL!',
        516, 170, country(li).color, 48);
      TikLive.audio.chaChing();
    }
    if (state.phase === 'war') prevLeader = li;
    SETTINGS.countries.forEach(function (c, i) {
      shownPct[i] += (pct(i) - shownPct[i]) * 0.35;
      if (Math.abs(pct(i) - shownPct[i]) < 0.05) shownPct[i] = pct(i);
      countryEls[i].meta.textContent = shownPct[i].toFixed(1) + '% · 👥' + state.joiners[i] +
        ' · ⭐' + capitalsHeld(i) + (shieldLeft(i) > 0 ? ' 🛡️' : '');
      countryEls[i].fill.style.width = Math.min(100, pct(i)) + '%';
      countryEls[i].root.classList.toggle('leading',
        state.phase === 'war' && pct(i) === lead && lead > 0);
    });
    board.render(boardRows());
    var brows = boardRows();
    var bels = $('tw-board').querySelectorAll('.tl-lb-row');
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
    $('tw-capitalwatch').innerHTML = state.forts.map(function (f) {
      return '<div class="tw-castle-row">⭐ ' + country(f.owner).flag + ' ' +
        TikLive.escapeHtml(country(f.owner).name) + ' — ' + Math.max(0, Math.round(f.hp)) +
        ' HP' + (shieldLeft(f.owner) > 0 ? ' 🛡️' : '') + '</div>';
    }).join('');
  }
  function updateTensionAttractPrompt() {
    var msg = '';
    if (state.phase === 'war') {
      var ranked = SETTINGS.countries.map(function (c, i) { return i; })
        .sort(function (a, b) { return pct(b) - pct(a); });
      var weakFort = state.forts.filter(function (f) { return f.hp <= 25; })[0];
      var inbound = state.units.filter(function (u) {
        return u.kind === 'missile' || u.kind === 'orbital';
      })[0];
      var leftMs = state.phaseEndsAt - now();
      if (leftMs < 8000 && leftMs > 0)
        msg = '🥁 FINAL ' + Math.ceil(leftMs / 1000) + 's — spend every gift!';
      else if (weakFort)
        msg = '⭐ ' + country(weakFort.owner).flag + ' ' + country(weakFort.owner).name +
          ' capital at ' + Math.max(0, Math.round(weakFort.hp)) + ' HP — finish it!';
      else if (inbound)
        msg = (inbound.kind === 'orbital' ? '🛰️ ORBITAL STRIKE' : '🚀 MISSILE') +
          ' inbound from ' + inbound.owner + '!';
      else if (ranked.length >= 2 && pct(ranked[0]) - pct(ranked[1]) <= 2 && pct(ranked[0]) > 2)
        msg = '🔥 ' + country(ranked[1]).flag + ' ' + country(ranked[1]).name + ' is ' +
          (pct(ranked[0]) - pct(ranked[1])).toFixed(1) + '% behind ' +
          country(ranked[0]).flag + ' ' + country(ranked[0]).name + '!';
    }
    var tEl = $('tw-tension');
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    var cta = $('tw-cta');
    if (state.phase === 'lobby') cta.innerHTML = '💬 Enlist: comment a country <b>NAME, FLAG or NUMBER</b>!';
    else if (state.phase === 'war') cta.innerHTML = '🎁 Gifts launch attacks for YOUR country · ❤️ 100 likes = 🛡️ shield · 🔁 share = bonus squad';
    else cta.innerHTML = '🏆 Next war soon — enlist by name, flag or number!';
    var attract = $('tw-attract');
    if (state.phase === 'lobby' && !Object.keys(state.teams).length) {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [['🎖️', 'Comment a country', 'name, flag or number — all enlist you'],
          ['🎁', 'Gifts launch attacks', 'squad → tank → missile → orbital'],
          ['⭐', 'Capture capitals', 'most territory when time ends wins']];
        $('tw-attract-emoji').textContent = lines[attractStep][0];
        $('tw-attract-big').textContent = lines[attractStep][1];
        $('tw-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
  }
  var lastTick = now(), lastDrum = 0;
  setInterval(function () {
    var t = now();
    lastTick = t;
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.attackGapMs;
      applyGift(state.giftQueue.shift());
    }
    if (state.phase === 'war') launchAttacks();
    if (t >= state.phaseEndsAt) {
      if (state.phase === 'lobby') startWar();
      else if (state.phase === 'war') endRound('timer');
      else nextRound();
    }
    if (state.phase === 'war' && !state.finalWarned &&
        state.phaseEndsAt - t <= SETTINGS.finalWarningMs) {
      state.finalWarned = true;
      setBanner('🥁 FINAL STRETCH — spend every gift!', 'final');
      feed.push({ text: '🥁 Final stretch!' });
    }
    if (state.phase === 'war' && state.finalWarned && t - lastDrum > 700) {
      lastDrum = t;
      TikLive.audio.thud(); // war drum
    }
    // unattended fallback: quiet room -> bot attack for the weakest
    if (SETTINGS.fallbackBots && state.phase === 'war' &&
        t - state.lastHumanAt > SETTINGS.quietMs &&
        t - state.lastBotAt > SETTINGS.botIntervalMs) {
      state.lastBotAt = t;
      var bi = weakestIdx();
      queueAttack(rng() < 0.4 ? 'tank' : 'squad', bi, 'Bot-' + (++state.botSeq));
      feed.push({ text: '🤖 bot attack for ' + country(bi).flag + ' ' + country(bi).name });
    }
    // units travel; impact on arrival (frozen during ceremony)
    if (t < hitStopUntil) state.units.forEach(function (u) { u.startAt += 66; });
    if (state.phase !== 'ceremony') {
      var arrived = [];
      state.units = state.units.filter(function (u) {
        var k = Math.min(1, (t - u.startAt) / u.travelMs);
        u.x = u.x0 + (u.tx - u.x0) * k;
        u.y = u.y0 + (u.ty - u.y0) * k;
        if (u.kind === 'missile' || u.kind === 'orbital') {
          u.y -= Math.sin(k * Math.PI) * 170; // arc
        }
        if (k >= 1) { arrived.push(u); return false; }
        return true;
      });
      arrived.forEach(impact);
    }
    draw();
    render();
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ wins: state.wins, round: state.round,
      attackers: state.attackers, phase: state.phase,
      cells: state.cells.slice(), capitalsTaken: state.capitalsTaken });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  startLobby();
  if (saved) {
    state.wins = saved.wins || {};
    state.round = saved.round || 1;
    state.attackers = saved.attackers || {};
    setStatus('🎖️ Welcome back — round ' + state.round + '. Enlist by name, flag, or number!');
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
        capitalsHeld: SETTINGS.countries.map(function (c, i) { return capitalsHeld(i); }),
        capitalsTaken: state.capitalsTaken,
        units: state.units.length, attackQueue: state.attackQueue.length,
        giftQueue: state.giftQueue.length, attacksLaunched: state.attacksLaunched,
        shieldsActive: SETTINGS.countries.filter(function (c, i) {
          return shieldLeft(i) > 0;
        }).length,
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
