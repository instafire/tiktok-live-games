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
      if (a.kind === 'missile' || a.kind === 'orbital') TikLive.audio.beep(1200, 300);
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
    if (kind === 'orbital') confetti(14, ['🛰️', '💥', country(idx).flag]);
    TikLive.audio.chaChing();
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
  function drawTank(x, y, color, ang) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.fillRect(-26, -14, 52, 28);
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(-26, -19, 52, 8);
    ctx.fillRect(-26, 11, 52, 8);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillRect(10, -3, 30, 6);
    ctx.restore();
  }
  function draw() {
    var w = canvas.width, h = canvas.height, t = now();
    var sea = ctx.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#1e3a5f'); sea.addColorStop(1, '#0b1220');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);
    ctx.font = '40px system-ui'; ctx.textAlign = 'center';
    ctx.globalAlpha = 0.35;
    ctx.fillText('🌊', 130, 800); ctx.fillText('🌊', 890, 160);
    ctx.globalAlpha = 1;
    var cw = MAP.w / COLS, ch = MAP.h / ROWS;
    for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) {
      var cell = state.grid[y * COLS + x];
      if (cell === -2) continue;
      ctx.fillStyle = cell === -1 ? '#8a7a52' : country(cell).color;
      ctx.globalAlpha = cell === -1 ? 0.8 : 0.88;
      ctx.fillRect(MAP.x + x * cw, MAP.y + y * ch, cw + 0.6, ch + 0.6);
    }
    ctx.globalAlpha = 1;
    // shifting borders: bright edge where neighbours differ
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var by = 0; by < ROWS; by++) for (var bx = 0; bx < COLS; bx++) {
      var c0 = state.grid[by * COLS + bx];
      if (c0 < 0) continue;
      if (bx + 1 < COLS && state.grid[by * COLS + bx + 1] !== c0 &&
          state.grid[by * COLS + bx + 1] !== -2) {
        ctx.moveTo(MAP.x + (bx + 1) * cw, MAP.y + by * ch);
        ctx.lineTo(MAP.x + (bx + 1) * cw, MAP.y + (by + 1) * ch);
      }
      if (by + 1 < ROWS && state.grid[(by + 1) * COLS + bx] !== c0 &&
          state.grid[(by + 1) * COLS + bx] !== -2) {
        ctx.moveTo(MAP.x + bx * cw, MAP.y + (by + 1) * ch);
        ctx.lineTo(MAP.x + (bx + 1) * cw, MAP.y + (by + 1) * ch);
      }
    }
    ctx.stroke();
    // capital forts + shield rings + HP
    state.forts.forEach(function (f) {
      if (shieldLeft(f.owner) > 0) {
        ctx.beginPath();
        ctx.arc(f.x, f.y, 56 + Math.sin(t / 240) * 4, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(125,211,252,.95)';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.font = '34px system-ui';
        ctx.fillText('🛡️', f.x - 42, f.y - 34);
      }
      ctx.beginPath();
      ctx.arc(f.x, f.y, 40, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(17,24,39,.92)';
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = country(f.owner).color;
      ctx.stroke();
      ctx.font = '50px system-ui';
      ctx.fillText('🏰', f.x, f.y + 6);
      ctx.font = '32px system-ui';
      ctx.fillText('⭐', f.x - 36, f.y - 28);
      ctx.fillText(country(f.owner).flag, f.x + 36, f.y - 28);
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(f.x - 36, f.y + 44, 72, 11);
      ctx.fillStyle = f.hp > 40 ? '#4ade80' : '#f87171';
      ctx.fillRect(f.x - 36, f.y + 44, 72 * Math.max(0, f.hp) / SETTINGS.fortHp, 11);
    });
    // attack trajectories + units
    state.units.forEach(function (u) {
      ctx.strokeStyle = country(u.country).color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 4;
      ctx.setLineDash([10, 10]);
      ctx.beginPath();
      ctx.moveTo(u.x0, u.y0);
      if (u.kind === 'missile' || u.kind === 'orbital') {
        ctx.quadraticCurveTo((u.x0 + u.tx) / 2, Math.min(u.y0, u.ty) - 190, u.tx, u.ty);
      } else ctx.lineTo(u.tx, u.ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      var ang = Math.atan2(u.ty - u.y0, u.tx - u.x0);
      if (u.kind === 'tank') drawTank(u.x, u.y, country(u.country).color, ang);
      else {
        ctx.font = u.kind === 'squad' ? '46px system-ui' : '56px system-ui';
        ctx.fillText(u.kind === 'squad' ? '🪖' : u.kind === 'missile' ? '🚀' : '🛰️',
          u.x, u.y + 14);
      }
      ctx.font = '900 19px system-ui';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 4;
      var label = u.owner.slice(0, 10);
      ctx.strokeText(label, u.x, u.y + 46);
      ctx.fillText(label, u.x, u.y + 46);
    });
    // explosions
    state.explosions = state.explosions.filter(function (e) { return t - e.at < 700; });
    state.explosions.forEach(function (e) {
      var k = (t - e.at) / 700;
      ctx.font = Math.round((e.big ? 120 : 74) * (0.5 + k)) + 'px system-ui';
      ctx.globalAlpha = 1 - k;
      ctx.fillText('💥', e.x, e.y + 20);
      ctx.globalAlpha = 1;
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
    $('tw-timer').textContent = (state.phase === 'lobby' ? '💬 ' :
      state.phase === 'war' ? '⚔️ ' : '🏆 ') + fmtClock(left);
    var li = leaderIdx();
    $('tw-leader').textContent = country(li).flag + ' ' + pct(li).toFixed(0) + '%';
    $('tw-capitals').textContent = state.capitalsTaken;
    $('tw-attacks').textContent = state.units.length +
      (state.attackQueue.length ? ' (+' + state.attackQueue.length + ' queued)' : '');
    var lead = pct(li);
    SETTINGS.countries.forEach(function (c, i) {
      countryEls[i].meta.textContent = pct(i).toFixed(1) + '% · 👥' + state.joiners[i] +
        ' · ⭐' + capitalsHeld(i) + (shieldLeft(i) > 0 ? ' 🛡️' : '');
      countryEls[i].fill.style.width = Math.min(100, pct(i)) + '%';
      countryEls[i].root.classList.toggle('leading',
        state.phase === 'war' && pct(i) === lead && lead > 0);
    });
    board.render(boardRows());
    $('tw-capitalwatch').innerHTML = state.forts.map(function (f) {
      return '<div class="tw-castle-row">⭐ ' + country(f.owner).flag + ' ' +
        TikLive.escapeHtml(country(f.owner).name) + ' — ' + Math.max(0, Math.round(f.hp)) +
        ' HP' + (shieldLeft(f.owner) > 0 ? ' 🛡️' : '') + '</div>';
    }).join('');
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
