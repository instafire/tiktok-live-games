/* Moon Sweep — viewers land as astronauts and sweep a dusty moon
   sector clean, patch by patch. Gifts bring turbo brooms, giant
   robots and a black hole; meteors re-dirty swept ground. Clean
   100% of a sector to plant the flag, then the next sector loads.
   3 sectors per session. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '081-moon-sweep',
    // Join words (suggested defaults — no keyword stated on the page).
    // Pin "TYPE MOON TO LAND". Any comment also lands a new viewer.
    joinKeywords: ['moon', 'me'],
    anyCommentJoins: true,
    gridCols: 8,                  // sector grid (real stream: 12x9)
    gridRows: 6,
    sectorsPerSession: 3,
    cleanlinessGoalPct: 100,      // sector complete at this % clean
    astronautCap: 24,             // on-screen cap; extras still sweep off-screen
    sweepCellsPerComment: 2,      // one patch = this many grid cells
    sweepCooldownMs: 700,         // TEST-SHORTENED (real: 1000 per viewer)
    likesPerPowerBatch: 10,       // each batch powers all brooms…
    broomPowerMs: 5000,           // …for this long (double sweep)
    broomPowerMultiplier: 2,
    // Gift table (suggested defaults — not stated on the source page).
    turboBroomMs: 15000,          // small gift: turbo broom 15s (x2 sweep)
    turboMultiplier: 2,
    robotCap: 3,                  // medium gift: giant robot…
    robotMs: 6000,                // TEST-SHORTENED (real: 20000)
    robotStripCells: 6,           // …sweeps a wide strip on landing…
    robotTickMs: 1000,            // …then keeps sweeping this often
    robotTickCells: 2,
    blackHoleMode: 'helpful',     // 'helpful' vacuums dust clean |
                                  // 'sabotage' sucks progress away
    blackHoleCells: 10,           // large gift: area vacuumed / re-dirtied
    meteorEnabled: true,          // sabotage meteors re-dirty swept ground
    meteorEveryMs: 45000,         // low frequency (real: 60000); first
                                  // meteor only after a sector is underway
    meteorCells: 4,
    shareCrateCells: 2,           // share: supply crate, bonus broom sweep
    followGoldVisor: true,        // follow: land with a gold visor
    celebrationMs: 4500,          // flag-planting celebration (real: 10000)
    botsEnabled: true,            // empty room: AI astronauts sweep slowly
    botNames: ['Luna 🤖', 'Cosmo 🤖', 'Nova 🤖'],
    botJoinDelayMs: 4000,
    botSweepMs: 2600,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var TOTAL = SETTINGS.gridCols * SETTINGS.gridRows;
  var state = freshState();
  function freshState() {
    return {
      phase: 'sweeping',        // sweeping -> celebration -> sweeping …
      sector: 1,
      session: 1,
      cells: new Array(TOTAL).fill(false), // false = dusty, true = clean
      astronauts: {},           // name -> astronaut
      astroOrder: [],
      robots: [],               // {id, owner, until, cell}
      robotSeq: 0,
      broomPowerUntil: 0,
      phaseEndsAt: 0,
      flagsPlanted: 0,
      sectorsCompleted: 0,
      lastSweeper: null,        // {name, cells}
      lastEvent: null,          // {kind, name}
      meteorsLanded: 0, blackHoles: 0, cratesDropped: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('✨ SECTOR CLEANLINESS');
  var $ = function (id) { return document.getElementById(id); };
  $('ms-feed').appendChild(feed.root);
  $('ms-leaderboard').appendChild(board.root);
  $('ms-progress').appendChild(progress.root);
  $('ms-grid').style.gridTemplateColumns =
    'repeat(' + SETTINGS.gridCols + ', 1fr)';
  $('ms-grid').style.gridTemplateRows =
    'repeat(' + SETTINGS.gridRows + ', 1fr)';

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('ms-moment').textContent = t; }
  function now() { return Date.now(); }
  function cleanCount() {
    return state.cells.filter(Boolean).length;
  }
  function cleanPct() { return Math.round((cleanCount() / TOTAL) * 100); }
  function cellPos(i) {
    var col = i % SETTINGS.gridCols;
    var row = Math.floor(i / SETTINGS.gridCols);
    return {
      x: ((col + 0.5) / SETTINGS.gridCols) * 100,
      y: ((row + 0.5) / SETTINGS.gridRows) * 100
    };
  }
  function burst(emoji) {
    var fx = $('ms-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ms-burst';
          s.textContent = [emoji, '✨', '🌕'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function fxAt(cls, emoji, cell, ms) {
    var layer = $('ms-astro-layer');
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = emoji;
    var p = cellPos(cell);
    s.style.left = p.x + '%';
    s.style.top = p.y + '%';
    layer.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, ms || 2200);
  }

  // ------------------------------------------------------------ astronauts
  function spawnAstronaut(name, photoUrl, opts) {
    opts = opts || {};
    if (state.astronauts[name]) return state.astronauts[name];
    var a = {
      name: name,
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      swept: 0, cell: Math.floor(Math.random() * TOTAL),
      turboUntil: 0, gold: !!opts.gold, bot: !!opts.bot,
      onScreen: state.astroOrder.length < SETTINGS.astronautCap,
      joinedAt: now()
    };
    state.astronauts[name] = a;
    state.astroOrder.push(name);
    return a;
  }
  function land(ev, opts) {
    var name = ev.viewer.name;
    if (state.astronauts[name]) return state.astronauts[name];
    var a = spawnAstronaut(name, ev.viewer.photoUrl, opts);
    feed.push({ viewer: ev.viewer, text: '🧑‍🚀 lands on the moon!' +
      (a.gold ? ' ✨ gold visor!' : '') });
    setMoment('🧑‍🚀 ' + name + ' lands — ' + state.astroOrder.length +
      ' astronauts sweeping sector ' + state.sector + '!');
    TikLive.audio.pop();
    burst('🧑‍🚀');
    renderAll();
    return a;
  }
  function ensureAstronaut(ev) { return land(ev); }

  // ------------------------------------------------------------ sweeping
  // Clean (or re-dirty) up to n cells. Returns how many actually flipped.
  // Effects resolve in arrival order; a cell never double-counts.
  function flipCells(n, toClean, nearCell) {
    var flipped = [];
    var order = [];
    for (var i = 0; i < TOTAL; i++) {
      if (state.cells[i] !== toClean) order.push(i);
    }
    if (nearCell != null) {
      order.sort(function (a, b) {
        return Math.abs(a - nearCell) - Math.abs(b - nearCell);
      });
    } else {
      // Prefer a contiguous strip: start at a random dirty cell, walk on.
      var start = order.length
        ? order[Math.floor(Math.random() * order.length)] : 0;
      order.sort(function (a, b) {
        return Math.abs(a - start) - Math.abs(b - start);
      });
    }
    order.slice(0, n).forEach(function (i) {
      state.cells[i] = toClean;
      flipped.push(i);
    });
    return flipped;
  }
  function sweep(a, baseCells, why) {
    if (state.phase !== 'sweeping') return 0;
    var mult = 1; // power + turbo stack, capped at x2 total
    if (now() < state.broomPowerUntil) mult = Math.max(mult, SETTINGS.broomPowerMultiplier);
    if (a && now() < a.turboUntil) mult = Math.max(mult, SETTINGS.turboMultiplier);
    var flipped = flipCells(baseCells * mult, true, a ? a.cell : null);
    if (a && flipped.length) {
      a.swept += flipped.length;
      a.cell = flipped[flipped.length - 1];
      state.lastSweeper = { name: a.name, cells: flipped.length };
    }
    if (flipped.length) {
      $('ms-last').innerHTML =
        (a ? TikLive.avatarHTML(a.viewer, 52) : '') +
        '<span>🧹 <b>' + TikLive.escapeHtml(a ? a.name : 'The crew') +
        '</b> swept ' + flipped.length + ' patch' +
        (flipped.length === 1 ? '' : 'es') + ' (' + why + ') — sector ' +
        cleanPct() + '% clean!</span>';
      TikLive.audio.beep(520 + Math.random() * 240, 80);
    }
    renderAll();
    checkSectorComplete(a);
    return flipped.length;
  }
  function checkSectorComplete(a) {
    if (state.phase !== 'sweeping') return;
    if (cleanPct() < SETTINGS.cleanlinessGoalPct) return;
    state.phase = 'celebration';
    state.phaseEndsAt = now() + SETTINGS.celebrationMs;
    state.flagsPlanted++;
    state.sectorsCompleted++;
    var sessionDone = state.sector >= SETTINGS.sectorsPerSession;
    var top = topSweeper();
    $('ms-ceremony-title').textContent = sessionDone
      ? '🚩 MOON SESSION COMPLETE! 🚩'
      : '🚩 SECTOR ' + state.sector + ' CLEAN! 🚩';
    $('ms-ceremony-face').innerHTML = top
      ? TikLive.avatarHTML(top.viewer, 190) : '';
    $('ms-ceremony-sub').textContent =
      '🌕 Sector ' + state.sector + ' is 100% clean — flag planted! ' +
      (top ? 'Top sweeper: ' + top.name + ' (' + top.swept + ' patches). ' : '') +
      (sessionDone
        ? 'All ' + SETTINGS.sectorsPerSession + ' sectors done — new session soon!'
        : 'Sector ' + (state.sector + 1) + ' loads next — dustier still!');
    var ranked = rankedSweepers().slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('ms-ceremony-stand').innerHTML = ranked.map(function (s, i) {
      return '<div class="ms-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="ms-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(s.viewer, 60) +
        '<span class="ms-stand-name">' + TikLive.escapeHtml(s.name) + '</span>' +
        '<span class="ms-stand-kg">🧹 ' + s.swept + ' patches</span></div>';
    }).join('');
    $('ms-ceremony').classList.remove('hidden');
    setMoment('🚩 SECTOR ' + state.sector + ' 100% CLEAN — flag planted!!');
    feed.push({ viewer: a ? a.viewer : null,
      text: '🚩 Sector ' + state.sector + ' complete — flag planted!' });
    TikLive.audio.fanfare();
    burst('🚩');
    renderAll(); save();
  }
  function nextSector() {
    var sessionDone = state.sector >= SETTINGS.sectorsPerSession;
    if (sessionDone) { state.session++; state.sector = 1; }
    else state.sector++;
    state.phase = 'sweeping';
    state.phaseEndsAt = 0;
    state.cells = new Array(TOTAL).fill(false);
    state.robots = [];
    state.broomPowerUntil = 0;
    $('ms-ceremony').classList.add('hidden');
    $('ms-last').textContent = '🌕 Sector ' + state.sector +
      ' — fresh dust! Type MOON to land, comments sweep!';
    setMoment('🌕 Sector ' + state.sector + ' of ' +
      SETTINGS.sectorsPerSession + ' — sweep it 100% clean!');
    feed.push({ viewer: null, text: '🌕 Sector ' + state.sector +
      ' loaded — fresh dust everywhere!' });
    renderAll(); save();
  }
  function rankedSweepers() {
    return state.astroOrder.map(function (n) { return state.astronauts[n]; })
      .sort(function (a, b) { return b.swept - a.swept; });
  }
  function topSweeper() {
    var r = rankedSweepers();
    return r.length && r[0].swept > 0 ? r[0] : (r[0] || null);
  }

  // ------------------------------------------------------------ hazards / gifts
  function landRobot(a) {
    if (state.robots.length >= SETTINGS.robotCap) {
      feed.push({ viewer: a.viewer, text: '🤖 robot bay full (' +
        SETTINGS.robotCap + ') — turbo broom instead! ⚡' });
      a.turboUntil = now() + SETTINGS.turboBroomMs;
      sweep(a, SETTINGS.sweepCellsPerComment, 'robot-overflow turbo');
      return;
    }
    var robot = { id: ++state.robotSeq, owner: a.name,
      until: now() + SETTINGS.robotMs,
      cell: Math.floor(Math.random() * TOTAL) };
    state.robots.push(robot);
    state.lastEvent = { kind: 'robot', name: a.name };
    feed.push({ viewer: a.viewer, text: '🤖 GIANT ROBOT lands and sweeps a strip!' });
    setMoment('🤖 ' + a.name + "'s giant robot is sweeping a wide strip!");
    TikLive.audio.thud();
    burst('🤖');
    var flipped = flipCells(SETTINGS.robotStripCells, true, robot.cell);
    a.swept += flipped.length;
    if (flipped.length) robot.cell = flipped[flipped.length - 1];
    renderAll();
    checkSectorComplete(a);
  }
  function blackHole(a) {
    state.blackHoles++;
    state.lastEvent = { kind: 'black-hole', name: a.name };
    fxAt('ms-hole', '🕳️', a.cell, 2600);
    if (SETTINGS.blackHoleMode === 'sabotage') {
      var dirtied = flipCells(SETTINGS.blackHoleCells, false, a.cell);
      feed.push({ viewer: a.viewer, text: '🕳️ BLACK HOLE sucks progress away — ' +
        dirtied.length + ' patches re-dirtied!' });
      setMoment('🕳️ ' + a.name + "'s black hole re-dirtied " +
        dirtied.length + ' patches!');
      TikLive.audio.sad();
      renderAll();
      return;
    }
    feed.push({ viewer: a.viewer, text: '🕳️ BLACK HOLE vacuums the dust clean!' });
    setMoment('🕳️ ' + a.name + "'s black hole is vacuuming a huge area clean!");
    TikLive.audio.fanfare();
    burst('🕳️');
    var flipped = flipCells(SETTINGS.blackHoleCells, true, a.cell);
    a.swept += flipped.length;
    if (flipped.length) a.cell = flipped[flipped.length - 1];
    renderAll();
    checkSectorComplete(a);
  }
  function meteor() {
    if (state.phase !== 'sweeping' || cleanCount() < SETTINGS.meteorCells) return;
    var cell = Math.floor(Math.random() * TOTAL);
    var dirtied = flipCells(SETTINGS.meteorCells, false, cell);
    if (!dirtied.length) return;
    state.meteorsLanded++;
    state.lastEvent = { kind: 'meteor', name: null };
    fxAt('ms-meteor', '☄️', dirtied[0], 2200);
    feed.push({ viewer: null, text: '☄️ METEOR strike — ' + dirtied.length +
      ' swept patches re-dirtied!' });
    setMoment('☄️ Meteor! ' + dirtied.length +
      ' patches are dusty again — sweep them back!');
    TikLive.audio.thud();
    burst('☄️');
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('ms-clean').textContent = cleanPct() + '%';
    $('ms-sector').textContent = state.sector + '/' + SETTINGS.sectorsPerSession;
    $('ms-crew').textContent = state.astroOrder.length;
    $('ms-robots').textContent = state.robots.length + '/' + SETTINGS.robotCap;
    $('ms-flags').textContent = state.flagsPlanted;
    progress.set(cleanCount(), TOTAL);
    progress.setLabel('✨ SECTOR ' + state.sector + ' CLEANLINESS' +
      (now() < state.broomPowerUntil ? ' — ⚡ BROOMS POWERED!' : ''));
    progress.setValueText(cleanPct() + '% clean (' + cleanCount() + '/' + TOTAL + ' patches)');
    var banner = $('ms-banner');
    banner.className = state.phase;
    banner.textContent = state.phase === 'celebration'
      ? '🚩 SECTOR CLEAN — FLAG PLANTED!!'
      : '🧹 SWEEP SECTOR ' + state.sector + ' — ' + cleanPct() +
        '% clean, type MOON to land!';
  }
  function renderGrid() {
    $('ms-grid').innerHTML = state.cells.map(function (clean) {
      return '<div class="ms-cell ' + (clean ? 'clean' : 'dirty') + '"></div>';
    }).join('');
  }
  function renderCrew() {
    var layer = $('ms-astro-layer');
    var t = now();
    var html = '';
    if (!state.astroOrder.length) {
      html += '<div class="ms-empty">🌕 The sector is dusty and empty — type MOON and your astronaut lands here with a broom!</div>';
    }
    html += state.astroOrder.map(function (n) {
      var a = state.astronauts[n];
      if (!a.onScreen) return '';
      var p = cellPos(a.cell);
      return '<span class="ms-astro' + (a.gold ? ' gold' : '') +
        (t < a.turboUntil ? ' turbo' : '') +
        '" style="left:' + p.x + '%;top:' + p.y + '%">' +
        '<span class="ms-helmet">' + TikLive.avatarHTML(a.viewer, 52) + '</span>' +
        '<span class="ms-suit">🧑‍🚀</span>' +
        '<span class="ms-broom">' + (t < a.turboUntil ? '⚡🧹' : '🧹') + '</span>' +
        '<span class="ms-astro-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="ms-astro-meta">🧹 ' + a.swept + ' patches</span></span>';
    }).join('');
    html += state.robots.map(function (r) {
      var p = cellPos(r.cell);
      return '<span class="ms-robot" style="left:' + p.x + '%;top:' + p.y +
        '%" title="' + TikLive.escapeHtml(r.owner) + '">🤖</span>';
    }).join('');
    layer.innerHTML = html;
  }
  function renderLeaderboard() {
    board.render(rankedSweepers().slice(0, SETTINGS.leaderboardRows)
      .map(function (a) {
        return { name: a.name + (a.gold ? ' ✨' : ''),
          photoUrl: a.viewer.photoUrl || '', value: a.swept,
          color: TikLive.colorFor(a.name) };
      }));
  }
  function renderAll() { renderHud(); renderGrid(); renderCrew(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ sector: state.sector, session: state.session,
      cells: state.cells, flagsPlanted: state.flagsPlanted,
      sectorsCompleted: state.sectorsCompleted,
      crew: state.astroOrder.map(function (n) {
        var a = state.astronauts[n];
        return { name: n, photoUrl: a.viewer.photoUrl, swept: a.swept,
          gold: a.gold, bot: a.bot };
      }) });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.sector = saved.sector || 1;
    state.session = saved.session || 1;
    if (Array.isArray(saved.cells) && saved.cells.length === TOTAL) {
      state.cells = saved.cells.map(Boolean);
    }
    state.flagsPlanted = saved.flagsPlanted || 0;
    state.sectorsCompleted = saved.sectorsCompleted || 0;
    (saved.crew || []).forEach(function (c) {
      var a = spawnAstronaut(c.name, c.photoUrl, { gold: c.gold, bot: c.bot });
      a.swept = c.swept || 0;
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var isJoinWord = SETTINGS.joinKeywords.some(function (k) {
      return words.indexOf(k) !== -1;
    });
    if (!state.astronauts[name]) {
      if (isJoinWord || SETTINGS.anyCommentJoins) {
        var a = land(ev);
        sweep(a, SETTINGS.sweepCellsPerComment, 'landing sweep');
        return;
      }
      feed.push({ viewer: ev.viewer, text: '💬 type MOON to land! 🌕' });
      return;
    }
    if (isJoinWord) { // repeat join word: still sweeps, no double landing
      if (!state.cooldowns.check('sweep:' + name, SETTINGS.sweepCooldownMs)) return;
      sweep(state.astronauts[name], SETTINGS.sweepCellsPerComment, 'comment');
      return;
    }
    if (!state.cooldowns.check('sweep:' + name, SETTINGS.sweepCooldownMs)) return;
    sweep(state.astronauts[name], SETTINGS.sweepCellsPerComment, 'comment');
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerPowerBatch);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder -= batches * SETTINGS.likesPerPowerBatch;
    state.broomPowerUntil = Math.max(state.broomPowerUntil, now() + SETTINGS.broomPowerMs);
    feed.push({ viewer: ev.viewer, text: '❤️ likes power all brooms! ⚡🧹' });
    setMoment('⚡ ' + ev.viewer.name + "'s likes power every broom — double sweeping!");
    TikLive.audio.pop();
    burst('⚡');
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var a = ensureAstronaut(ev); // a paid gift always does something
    var tier = TikLive.tier(ev.coins);
    if (state.phase === 'celebration') {
      feed.push({ viewer: ev.viewer, text: '🎁 gift rains on the flag crew! 🚩' });
      burst('🎁');
      TikLive.audio.chaChing();
      renderAll();
      return;
    }
    if (tier === 'small') {
      a.turboUntil = now() + SETTINGS.turboBroomMs;
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — ⚡ turbo broom for ' +
        (SETTINGS.turboBroomMs / 1000) + 's!' });
      setMoment('⚡ ' + a.name + ' gets a turbo broom — double sweeping!');
      TikLive.audio.chaChing();
      burst('⚡');
      sweep(a, SETTINGS.sweepCellsPerComment, 'turbo broom');
    } else if (tier === 'medium') {
      TikLive.audio.chaChing();
      landRobot(a);
    } else {
      TikLive.audio.chaChing();
      blackHole(a);
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var a = ensureAstronaut(ev);
    state.cratesDropped++;
    state.lastEvent = { kind: 'crate', name: a.name };
    fxAt('ms-crate', '📦', a.cell, 2200);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — 📦 supply crate drops a bonus broom!' });
    setMoment('📦 ' + a.name + "'s supply crate lands — bonus sweeping!");
    TikLive.audio.pop();
    burst('📦');
    sweep(a, SETTINGS.shareCrateCells, 'supply crate');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var name = ev.viewer.name;
    if (state.astronauts[name]) {
      var a = state.astronauts[name];
      a.gold = true;
      feed.push({ viewer: ev.viewer, text: '➕ followed — ✨ gold visor fitted!' });
      setMoment('➕ ' + name + ' follows — gold visor on!');
      sweep(a, SETTINGS.sweepCellsPerComment, 'gold visor');
    } else {
      var nf = land(ev, { gold: SETTINGS.followGoldVisor });
      feed.push({ viewer: ev.viewer, text: '➕ followed — lands with a gold visor! ✨' });
      setMoment('➕ ' + name + ' follows and lands with a gold visor!');
      sweep(nf, SETTINGS.sweepCellsPerComment, 'gold landing');
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE MOON TO LAND! 🌕' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  var lastMeteorAt = now();
  var lastBotSweepAt = 0;
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze timers
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      return;
    }
    if (state.phase === 'celebration' && t >= state.phaseEndsAt) {
      nextSector(); return;
    }
    // Robots keep sweeping until their time runs out.
    var robotsChanged = false;
    state.robots = state.robots.filter(function (r) {
      if (t < r.until) return true;
      robotsChanged = true;
      feed.push({ viewer: null, text: '🤖 ' + r.owner + "'s robot powers down." });
      return false;
    });
    if (robotsChanged) renderAll();
    if (SETTINGS.meteorEnabled && state.phase === 'sweeping' &&
        t - lastMeteorAt >= SETTINGS.meteorEveryMs &&
        state.astroOrder.length) {
      lastMeteorAt = t;
      meteor();
    }
    // Empty room: AI astronauts land and sweep slowly.
    if (!state.astroOrder.length && SETTINGS.botsEnabled &&
        t - bootAt >= SETTINGS.botJoinDelayMs && state.sectorsCompleted === 0) {
      SETTINGS.botNames.forEach(function (bn) {
        spawnAstronaut(bn, '', { bot: true });
      });
      feed.push({ viewer: null, text: '🤖 AI astronauts land — type MOON to join the crew!' });
      setMoment('🌕 AI astronauts are sweeping — type MOON to land!');
      renderAll();
      return;
    }
    var botsOnly = state.astroOrder.length &&
      state.astroOrder.every(function (n) { return state.astronauts[n].bot; });
    if (botsOnly && state.phase === 'sweeping' &&
        t - lastBotSweepAt >= SETTINGS.botSweepMs) {
      lastBotSweepAt = t;
      var bots = rankedSweepers();
      sweep(bots[Math.floor(Math.random() * bots.length)], 1, 'AI sweep');
      return;
    }
    renderHud();
  }, 200);
  // Robot strip ticks.
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase !== 'sweeping') return;
    state.robots.forEach(function (r) {
      var owner = state.astronauts[r.owner];
      var flipped = flipCells(SETTINGS.robotTickCells, true, r.cell);
      if (owner) owner.swept += flipped.length;
      if (flipped.length) r.cell = flipped[flipped.length - 1];
      renderAll();
      checkSectorComplete(owner);
    });
  }, SETTINGS.robotTickMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var msC = $('ms-canvas'), msX = msC.getContext('2d');
  var msParts = [], msFloats = [], msT0 = Date.now();
  var msPos = {}, msSeen = {}, msSweepAt = {}, msImgs = {};
  var msPrev = { cells: null, phase: '', crew: 0, holes: 0, meteors: 0, crates: 0, powered: false, swept: {}, robots: 0, sector: 0 };
  var msHoleFx = null, msMeteorFx = null, msCrateFx = null, msShake = 0;
  var MS_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var MS_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var MS_STARS = [];
  for (var msi = 0; msi < 170; msi++) MS_STARS.push({ x: (msi * 613) % 1032, y: 66 + ((msi * 389) % 250), r: 1 + (msi % 3) * 0.8, p: msi * 1.7 });
  function msHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function msRR(x, y, w, h, r) { msX.beginPath(); msX.moveTo(x + r, y); msX.arcTo(x + w, y, x + w, y + h, r); msX.arcTo(x + w, y + h, x, y + h, r); msX.arcTo(x, y + h, x, y, r); msX.arcTo(x, y, x + w, y, r); msX.closePath(); }
  function msCirc(x, y, r, c) { msX.fillStyle = c; msX.beginPath(); msX.arc(x, y, r, 0, 7); msX.fill(); }
  function msEll(x, y, rx, ry, c, rot) { msX.fillStyle = c; msX.beginPath(); msX.ellipse(x, y, rx, ry, rot || 0, 0, 7); msX.fill(); }
  function msLine(x1, y1, x2, y2, c, w) { msX.strokeStyle = c; msX.lineWidth = w; msX.lineCap = 'round'; msX.beginPath(); msX.moveTo(x1, y1); msX.lineTo(x2, y2); msX.stroke(); }
  function msPoly(pts, c) { msX.fillStyle = c; msX.beginPath(); msX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) msX.lineTo(pts[i][0], pts[i][1]); msX.closePath(); msX.fill(); }
  function msStar4(x, y, r, c, rot) {
    msX.save(); msX.translate(x, y); msX.rotate(rot || 0); msX.fillStyle = c; msX.beginPath();
    for (var i = 0; i < 8; i++) { var rr = i % 2 ? r * 0.34 : r, a = i * Math.PI / 4; if (i === 0) msX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else msX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    msX.closePath(); msX.fill(); msX.restore();
  }
  function msSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) msParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10, life: 1, decay: 0.01 + Math.random() * 0.016, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.4 });
    if (msParts.length > 520) msParts.splice(0, msParts.length - 520);
  }
  function msDrawParts() {
    for (var i = msParts.length - 1; i >= 0; i--) { var p = msParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { msParts.splice(i, 1); continue; }
      msX.save(); msX.globalAlpha = Math.min(1, p.life * 1.6); msX.translate(p.x, p.y); msX.rotate(p.rot); msX.fillStyle = p.c;
      if (p.rect) msX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { msX.beginPath(); msX.arc(0, 0, p.s / 2, 0, 7); msX.fill(); }
      msX.restore(); }
    msX.globalAlpha = 1;
  }
  function msFloat(x, y, text, color, size) { x = Math.max(200, Math.min(832, x)); msFloats.push({ x: x, y: y, text: text, color: color, size: size || 34, life: 1 }); }
  function msDrawFloats() {
    msX.textAlign = 'center'; msX.textBaseline = 'middle';
    for (var i = msFloats.length - 1; i >= 0; i--) { var f = msFloats[i];
      f.y -= 1.1; f.life -= 0.018;
      if (f.life <= 0) { msFloats.splice(i, 1); continue; }
      msX.save(); msX.globalAlpha = Math.min(1, f.life * 1.8);
      msX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      msX.lineWidth = 7; msX.strokeStyle = 'rgba(2,6,23,.9)'; msX.strokeText(f.text, f.x, f.y);
      msX.fillStyle = f.color; msX.fillText(f.text, f.x, f.y); msX.restore(); }
    msX.globalAlpha = 1;
  }
  function msPhoto(url) {
    if (!url) return null;
    if (!msImgs[url]) { var im = new Image(); im.src = url; msImgs[url] = im; }
    var i2 = msImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  // grid geometry
  var MS_GX = 48, MS_GY = 312, MS_GW = 936, MS_GH = 548;
  function msCellXY(i) {
    var col = i % SETTINGS.gridCols, row = Math.floor(i / SETTINGS.gridCols);
    return { x: MS_GX + (col + 0.5) * MS_GW / SETTINGS.gridCols, y: MS_GY + (row + 0.5) * MS_GH / SETTINGS.gridRows, col: col, row: row };
  }
  // ---- scenery --------------------------------------------------------
  function msEarth(x, y, r, t) {
    var g = msX.createRadialGradient(x, y, r * 0.4, x, y, r * 2.1);
    g.addColorStop(0, 'rgba(56,189,248,.5)'); g.addColorStop(1, 'rgba(56,189,248,0)');
    msX.fillStyle = g; msX.beginPath(); msX.arc(x, y, r * 2.1, 0, 7); msX.fill();
    var og = msX.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.2, x, y, r);
    og.addColorStop(0, '#7dd3fc'); og.addColorStop(0.55, '#2563eb'); og.addColorStop(1, '#172554');
    msCirc(x, y, r, '#2563eb'); msX.fillStyle = og; msX.beginPath(); msX.arc(x, y, r, 0, 7); msX.fill();
    msX.save(); msX.beginPath(); msX.arc(x, y, r, 0, 7); msX.clip();
    var drift = (t * 4) % (r * 2);
    [[-0.45, -0.3, 0.42], [0.25, -0.5, 0.3], [0.05, 0.18, 0.5], [-0.6, 0.42, 0.3], [0.62, 0.45, 0.26]].forEach(function (c, ci) {
      var cx = x + c[0] * r + Math.sin(t * 0.05 + ci) * 3, cy = y + c[1] * r;
      msEll(cx, cy, c[2] * r, c[2] * r * 0.62, ci % 2 ? '#22c55e' : '#16a34a', ci * 0.7);
      msEll(cx - c[2] * r * 0.3, cy - c[2] * r * 0.25, c[2] * r * 0.5, c[2] * r * 0.3, '#4ade80', ci);
    });
    msEll(x, y - r * 0.94, r * 0.55, r * 0.2, 'rgba(255,255,255,.95)');
    msEll(x, y + r * 0.96, r * 0.6, r * 0.2, 'rgba(255,255,255,.9)');
    for (var i = 0; i < 6; i++) {
      var wx = x - r + ((drift + i * r * 0.42) % (r * 2.2)), wy = y - r * 0.55 + i * r * 0.2;
      msEll(wx, wy, r * 0.34, r * 0.09, 'rgba(255,255,255,.55)', -0.12);
    }
    var sh = msX.createLinearGradient(x - r, y, x + r, y);
    sh.addColorStop(0, 'rgba(255,255,255,.20)'); sh.addColorStop(0.5, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.55)');
    msX.fillStyle = sh; msX.fillRect(x - r, y - r, r * 2, r * 2);
    msX.restore();
    msX.strokeStyle = 'rgba(186,230,253,.9)'; msX.lineWidth = 3;
    msX.beginPath(); msX.arc(x, y, r, 0, 7); msX.stroke();
  }
  function msLander(x, y, t) {
    msEll(x, y + 8, 92, 14, 'rgba(0,0,0,.45)');
    // legs + pads
    [[-58, -1], [58, 1], [-30, -1], [30, 1]].forEach(function (L) {
      msLine(x + L[0] * 0.55, y - 52, x + L[0], y, '#94a3b8', 8);
      msEll(x + L[0], y + 2, 20, 6, '#cbd5e1');
    });
    // gold foil body
    var g = msX.createLinearGradient(x - 62, y - 130, x + 62, y - 40);
    g.addColorStop(0, '#fde68a'); g.addColorStop(0.5, '#d97706'); g.addColorStop(1, '#92400e');
    msX.fillStyle = g; msRR(x - 62, y - 118, 124, 72, 16); msX.fill();
    msX.strokeStyle = 'rgba(120,53,15,.7)'; msX.lineWidth = 3; msRR(x - 62, y - 118, 124, 72, 16); msX.stroke();
    msLine(x - 62, y - 94, x + 62, y - 94, 'rgba(120,53,15,.55)', 3);
    msLine(x - 62, y - 70, x + 62, y - 70, 'rgba(120,53,15,.55)', 3);
    // cabin + windows
    msX.fillStyle = '#e2e8f0'; msRR(x - 40, y - 158, 80, 48, 14); msX.fill();
    msX.fillStyle = '#0ea5e9'; msRR(x - 30, y - 148, 24, 24, 6); msX.fill(); msRR(x + 8, y - 148, 24, 24, 6); msX.fill();
    msX.fillStyle = 'rgba(255,255,255,.75)'; msRR(x - 27, y - 146, 8, 20, 4); msX.fill(); msRR(x + 11, y - 146, 8, 20, 4); msX.fill();
    // dish + antenna + blinking beacon
    msLine(x + 34, y - 156, x + 66, y - 196, '#cbd5e1', 6);
    msEll(x + 74, y - 202, 26, 13, '#f1f5f9', -0.7);
    msEll(x + 74, y - 202, 15, 7, '#94a3b8', -0.7);
    msLine(x - 34, y - 158, x - 48, y - 198, '#cbd5e1', 5);
    if (Math.sin(t * 4) > 0) { msCirc(x - 48, y - 202, 7, '#ef4444'); msCirc(x - 48, y - 202, 15, 'rgba(239,68,68,.3)'); }
    else msCirc(x - 48, y - 202, 6, '#7f1d1d');
    // ladder + flag decal + lights
    for (var i = 0; i < 4; i++) msLine(x - 8, y - 108 + i * 16, x + 8, y - 108 + i * 16, '#78350f', 4);
    msX.fillStyle = '#1d4ed8'; msRR(x + 30, y - 112, 26, 17, 3); msX.fill();
    msStar4(x + 43, y - 103, 6, '#fff', 0);
    if (Math.sin(t * 6) > 0.4) msCirc(x - 52, y - 56, 5, '#fef9c3');
    if (Math.sin(t * 6 + 2) > 0.4) msCirc(x + 52, y - 56, 5, '#fef9c3');
  }
  function msDome(x, y, t) {
    msEll(x, y + 6, 86, 13, 'rgba(0,0,0,.4)');
    var g = msX.createLinearGradient(x - 78, y - 86, x + 78, y);
    g.addColorStop(0, 'rgba(186,230,253,.85)'); g.addColorStop(0.6, 'rgba(56,189,248,.4)'); g.addColorStop(1, 'rgba(30,58,138,.55)');
    msX.fillStyle = g; msX.beginPath(); msX.arc(x, y, 78, Math.PI, 0); msX.closePath(); msX.fill();
    msX.strokeStyle = 'rgba(224,242,254,.9)'; msX.lineWidth = 4;
    msX.beginPath(); msX.arc(x, y, 78, Math.PI, 0); msX.stroke();
    msX.lineWidth = 2.5; msX.strokeStyle = 'rgba(224,242,254,.5)';
    [-0.6, -0.25, 0.15, 0.55].forEach(function (a) {
      msX.beginPath(); msX.moveTo(x, y - 78);
      msX.quadraticCurveTo(x + Math.sin(a) * 88, y - 44, x + Math.sin(a) * 78, y); msX.stroke();
    });
    // warm interior: plant + lamp
    msCirc(x + 34, y - 26, 15, 'rgba(253,224,71,.9)');
    msCirc(x + 34, y - 26, 26, 'rgba(253,224,71,.3)');
    msLine(x - 34, y, x - 34, y - 30, '#166534', 6);
    msEll(x - 46, y - 36, 15, 8, '#22c55e', -0.6); msEll(x - 22, y - 40, 15, 8, '#4ade80', 0.6);
    msEll(x - 34, y - 50, 12, 8, '#16a34a', 0);
    msX.fillStyle = '#475569'; msRR(x - 84, y - 8, 168, 12, 6); msX.fill();
  }
  function msSignpost(x, y, t) {
    msEll(x, y + 4, 44, 8, 'rgba(0,0,0,.45)');
    msLine(x, y, x, y - 118, '#94a3b8', 11);
    msX.fillStyle = '#0c4a6e'; msRR(x - 86, y - 168, 172, 58, 12); msX.fill();
    msX.strokeStyle = '#38bdf8'; msX.lineWidth = 4; msRR(x - 86, y - 168, 172, 58, 12); msX.stroke();
    msX.fillStyle = '#e0f2fe'; msX.font = '900 27px system-ui, sans-serif'; msX.textAlign = 'center'; msX.textBaseline = 'middle';
    msX.fillText('SECTOR ' + state.sector, x, y - 148);
    msX.fillStyle = '#7dd3fc'; msX.font = '900 20px system-ui, sans-serif';
    msX.fillText(cleanPct() + '% CLEAN', x, y - 124);
    msCirc(x - 72, y - 156, 5, Math.sin(t * 5) > 0 ? '#4ade80' : '#166534');
    msCirc(x + 72, y - 156, 5, Math.sin(t * 5 + 3) > 0 ? '#4ade80' : '#166534');
  }
  function msRock(x, y, s, c) {
    msPoly([[x - 26 * s, y], [x - 16 * s, y - 20 * s], [x + 4 * s, y - 27 * s], [x + 24 * s, y - 12 * s], [x + 27 * s, y]], c);
    msPoly([[x - 16 * s, y - 20 * s], [x + 4 * s, y - 27 * s], [x + 2 * s, y - 8 * s], [x - 12 * s, y - 6 * s]], 'rgba(255,255,255,.22)');
  }
  function msSky(t) {
    var g = msX.createLinearGradient(0, 0, 0, 1000);
    g.addColorStop(0, '#020617'); g.addColorStop(0.3, '#0f172a'); g.addColorStop(0.34, '#334155'); g.addColorStop(1, '#1e293b');
    msX.fillStyle = g; msX.fillRect(0, 0, 1032, 1000);
    MS_STARS.forEach(function (st) {
      var tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 1.6 + st.p));
      msX.globalAlpha = tw; msCirc(st.x, st.y, st.r, '#f8fafc');
      if (st.r > 2.2) msStar4(st.x, st.y, 7, 'rgba(186,230,253,.8)', t * 0.4 + st.p);
    });
    msX.globalAlpha = 1;
    // milky-way band
    msX.save(); msX.translate(516, 170); msX.rotate(-0.32);
    var mg = msX.createLinearGradient(0, -70, 0, 70);
    mg.addColorStop(0, 'rgba(147,197,253,0)'); mg.addColorStop(0.5, 'rgba(147,197,253,.13)'); mg.addColorStop(1, 'rgba(147,197,253,0)');
    msX.fillStyle = mg; msX.fillRect(-620, -70, 1240, 140); msX.restore();
    // shooting star cycle
    var cyc = (t % 9);
    if (cyc < 0.9) {
      var sx = 180 + cyc * 620, sy = 96 + cyc * 150;
      var sg = msX.createLinearGradient(sx - 130, sy - 32, sx, sy);
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(255,255,255,.95)');
      msX.strokeStyle = sg; msX.lineWidth = 4; msX.lineCap = 'round';
      msX.beginPath(); msX.moveTo(sx - 130, sy - 32); msX.lineTo(sx, sy); msX.stroke();
      msCirc(sx, sy, 4, '#fff');
    }
    msEarth(872, 196, 66, t);
    // distant crater mountains (2 layers)
    msPoly([[0, 322], [90, 262], [180, 306], [300, 244], [420, 308], [540, 258], [660, 312], [780, 252], [900, 306], [1032, 266], [1032, 340], [0, 340]], '#475569');
    msPoly([[0, 336], [130, 292], [260, 330], [400, 286], [560, 334], [700, 294], [850, 332], [1032, 300], [1032, 356], [0, 356]], '#64748b');
    [[300, 262], [780, 270], [540, 276]].forEach(function (pk) { msEll(pk[0], pk[1], 26, 7, 'rgba(226,232,240,.75)'); });
    msLander(150, 330, t);
    msDome(898, 338, t);
    // ground base
    var gg = msX.createLinearGradient(0, 312, 0, 1000);
    gg.addColorStop(0, '#94a3b8'); gg.addColorStop(0.25, '#64748b'); gg.addColorStop(1, '#334155');
    msX.fillStyle = gg; msX.fillRect(0, 330, 1032, 670);
  }
  function msGrid(t) {
    var cw = MS_GW / SETTINGS.gridCols, ch = MS_GH / SETTINGS.gridRows;
    // sector slab
    msX.fillStyle = 'rgba(2,6,23,.55)'; msRR(MS_GX - 14, MS_GY - 12, MS_GW + 28, MS_GH + 30, 26); msX.fill();
    msX.strokeStyle = 'rgba(125,211,252,.55)'; msX.lineWidth = 3; msRR(MS_GX - 14, MS_GY - 12, MS_GW + 28, MS_GH + 30, 26); msX.stroke();
    for (var i = 0; i < TOTAL; i++) {
      var col = i % SETTINGS.gridCols, row = Math.floor(i / SETTINGS.gridCols);
      var x = MS_GX + col * cw + 3, y = MS_GY + row * ch + 3, w = cw - 6, h = ch - 6;
      var clean = state.cells[i], hsh = (i * 2654435761) >>> 0;
      if (!clean) {
        var dg = msX.createRadialGradient(x + w * 0.35, y + h * 0.3, 8, x + w / 2, y + h / 2, w * 0.75);
        dg.addColorStop(0, '#f1f5f9'); dg.addColorStop(0.55, '#cbd5e1'); dg.addColorStop(1, '#7c8da6');
        msX.fillStyle = dg; msRR(x, y, w, h, 15); msX.fill();
        // dust mounds + crater + pebbles (deterministic per cell)
        msEll(x + w * (0.25 + (hsh % 40) / 100), y + h * 0.68, w * 0.3, h * 0.17, 'rgba(148,163,184,.55)');
        msEll(x + w * (0.3 + (hsh % 45) / 100), y + h * 0.38, 17 + (hsh % 9), 6.5, 'rgba(100,116,139,.5)');
        msEll(x + w * (0.3 + (hsh % 45) / 100), y + h * 0.35, 12 + (hsh % 9), 4.5, 'rgba(226,232,240,.8)');
        for (var p = 0; p < 5; p++) {
          var px = x + 12 + ((hsh >> (p * 4)) % (w - 24)), py = y + 12 + ((hsh >> (p * 5 + 2)) % (h - 24));
          msCirc(px, py, 2.2 + (p % 3), 'rgba(100,116,139,.65)');
        }
        msStar4(x + w * 0.78, y + h * 0.26, 6 + Math.sin(t * 2.4 + i) * 1.6, 'rgba(100,116,139,.75)', t * 0.5 + i);
        // footprints
        msEll(x + w * 0.3, y + h * 0.82, 7, 3.4, 'rgba(71,85,105,.45)', 0.4);
        msEll(x + w * 0.44, y + h * 0.76, 7, 3.4, 'rgba(71,85,105,.45)', 0.4);
      } else {
        var cg = msX.createRadialGradient(x + w * 0.4, y + h * 0.3, 8, x + w / 2, y + h / 2, w * 0.78);
        cg.addColorStop(0, '#3b4c63'); cg.addColorStop(0.6, '#1e293b'); cg.addColorStop(1, '#0b1220');
        msX.fillStyle = cg; msRR(x, y, w, h, 15); msX.fill();
        msX.strokeStyle = 'rgba(56,189,248,.65)'; msX.lineWidth = 2.5; msRR(x + 2, y + 2, w - 4, h - 4, 13); msX.stroke();
        // polished sheen sweep + sparkles + tiny flag marker on some
        msX.save(); msRR(x, y, w, h, 15); msX.clip();
        var sheen = ((t * 60 + i * 37) % (w * 2.4)) - w * 0.7;
        msPoly([[x + sheen, y + h], [x + sheen + 26, y], [x + sheen + 52, y], [x + sheen + 26, y + h]], 'rgba(186,230,253,.13)');
        msX.restore();
        msStar4(x + w * 0.3, y + h * 0.34, 7 + Math.sin(t * 3 + i * 2) * 2, '#a5f3fc', t + i);
        msStar4(x + w * 0.72, y + h * 0.66, 5.5, '#e0f2fe', -t + i);
        msCirc(x + w * 0.55, y + h * 0.24, 2.4, '#bae6fd');
        if (hsh % 4 === 0) { msLine(x + w * 0.82, y + h * 0.78, x + w * 0.82, y + h * 0.42, '#e2e8f0', 3); msPoly([[x + w * 0.82, y + h * 0.42], [x + w * 0.97, y + h * 0.5], [x + w * 0.82, y + h * 0.58]], '#22c55e'); }
      }
    }
    // foreground regolith strip + rocks
    var fg = msX.createLinearGradient(0, 862, 0, 1000);
    fg.addColorStop(0, 'rgba(71,85,105,0)'); fg.addColorStop(0.35, '#475569'); fg.addColorStop(1, '#1e293b');
    msX.fillStyle = fg; msX.fillRect(0, 862, 1032, 138);
    msRock(64, 972, 1.5, '#64748b'); msRock(150, 992, 1.0, '#475569');
    msRock(958, 976, 1.7, '#64748b'); msRock(872, 996, 1.0, '#475569');
    msEll(330, 962, 64, 13, 'rgba(15,23,42,.55)'); msEll(330, 958, 48, 9, 'rgba(148,163,184,.5)');
    msEll(706, 980, 78, 14, 'rgba(15,23,42,.55)'); msEll(706, 976, 56, 9, 'rgba(148,163,184,.45)');
    msSignpost(428, 342, t);
    // drifting dust motes
    for (var d = 0; d < 26; d++) {
      var dx = ((d * 173 + t * (14 + d % 5 * 4)) % 1080) - 24;
      var dy = 360 + ((d * 97) % 520) + Math.sin(t * 1.4 + d) * 9;
      msX.globalAlpha = 0.16 + (d % 4) * 0.05; msCirc(dx, dy, 2.6 + (d % 3), '#e2e8f0');
    }
    msX.globalAlpha = 1;
  }
  // ---- astronaut --------------------------------------------------------
  // (x,y) = feet. mode: sweep|cheer|land
  function msAstro(x, y, s, a, t, mode) {
    var h = msHash(a.name), skin = MS_SKINS[h % 6], hair = MS_HAIR[h % 8];
    var accent = TikLive.colorFor(a.name);
    var turbo = now() < a.turboUntil, powered = now() < state.broomPowerUntil;
    var hop = mode === 'cheer' ? Math.abs(Math.sin(t * 5.5 + h)) * 20 * s
      : Math.abs(Math.sin(t * 2.1 + h)) * 5 * s;
    var yy = y - hop;
    msEll(x, y + 7 * s, 44 * s, 10 * s, 'rgba(2,6,23,.5)');
    if (turbo || powered) {
      msX.strokeStyle = turbo ? 'rgba(253,224,71,.95)' : 'rgba(56,189,248,.9)'; msX.lineWidth = 4 * s;
      msX.beginPath(); msX.ellipse(x, y + 6 * s, (54 + Math.sin(t * 7 + h) * 5) * s, 14 * s, 0, 0, 7); msX.stroke();
    }
    msX.save(); msX.translate(x, yy);
    var sweepA = Math.sin(t * (turbo ? 13 : powered ? 9 : 5.2) + h);
    var sweeping = mode === 'sweep' && (now() - (msSweepAt[a.name] || 0) < 1600 || turbo || powered);
    var lean = sweeping ? sweepA * 0.07 : Math.sin(t * 2.1 + h) * 0.03;
    msX.rotate(lean);
    // backpack (behind, left)
    msX.fillStyle = '#cbd5e1'; msRR(-42 * s, -104 * s, 26 * s, 62 * s, 9 * s); msX.fill();
    msX.fillStyle = accent; msRR(-42 * s, -104 * s, 26 * s, 15 * s, 7 * s); msX.fill();
    msCirc(-29 * s, -72 * s, 5 * s, Math.sin(t * 6 + h) > 0 ? '#4ade80' : '#166534');
    msCirc(-29 * s, -58 * s, 5 * s, '#38bdf8');
    msLine(-34 * s, -104 * s, -40 * s, -132 * s, '#94a3b8', 4 * s);
    msCirc(-40 * s, -135 * s, 4.5 * s, Math.sin(t * 5 + h) > 0 ? '#ef4444' : '#7f1d1d');
    // legs + moon boots
    var step = mode === 'cheer' ? Math.sin(t * 11 + h) * 6 * s : Math.sin(t * 2.1 + h) * 3 * s;
    msLine(-13 * s, -52 * s, -19 * s + step, -10 * s, '#e2e8f0', 19 * s);
    msLine(13 * s, -52 * s, 20 * s - step, -10 * s, '#f1f5f9', 19 * s);
    msLine(-16 * s + step * 0.6, -34 * s, -16 * s + step * 0.6, -26 * s, accent, 20 * s);
    msLine(17 * s - step * 0.6, -34 * s, 17 * s - step * 0.6, -26 * s, accent, 20 * s);
    msEll(-17 * s + step, -6 * s, 19 * s, 9 * s, '#475569');
    msEll(24 * s - step, -6 * s, 19 * s, 9 * s, '#334155');
    msLine(-32 * s + step, -3 * s, -3 * s + step, -3 * s, '#94a3b8', 4 * s);
    msLine(9 * s - step, -3 * s, 39 * s - step, -3 * s, '#94a3b8', 4 * s);
    // torso suit
    var tg = msX.createLinearGradient(-30 * s, 0, 30 * s, 0);
    tg.addColorStop(0, '#f8fafc'); tg.addColorStop(0.6, '#e2e8f0'); tg.addColorStop(1, '#94a3b8');
    msX.fillStyle = tg; msRR(-30 * s, -112 * s, 60 * s, 66 * s, 20 * s); msX.fill();
    msX.strokeStyle = 'rgba(71,85,105,.6)'; msX.lineWidth = 2.5 * s; msRR(-30 * s, -112 * s, 60 * s, 66 * s, 20 * s); msX.stroke();
    // chest control pack
    msX.fillStyle = '#334155'; msRR(-19 * s, -102 * s, 38 * s, 30 * s, 8 * s); msX.fill();
    msCirc(-10 * s, -93 * s, 5 * s, '#ef4444'); msCirc(2 * s, -93 * s, 5 * s, '#22c55e'); msCirc(13 * s, -93 * s, 5 * s, '#38bdf8');
    msX.fillStyle = '#a5f3fc'; msRR(-14 * s, -84 * s, 28 * s, 7 * s, 3 * s); msX.fill();
    // belt + accent stripe + flag patch
    msX.fillStyle = accent; msRR(-30 * s, -58 * s, 60 * s, 12 * s, 6 * s); msX.fill();
    msCirc(0, -52 * s, 7 * s, '#fbbf24'); msStar4(0, -52 * s, 4.5 * s, '#fff7ed', 0);
    msX.fillStyle = '#1d4ed8'; msRR(16 * s, -110 * s, 15 * s, 11 * s, 2 * s); msX.fill();
    msStar4(23.5 * s, -104.5 * s, 3.6 * s, '#fff', 0);
    // arms
    var shY = -100 * s;
    if (mode === 'cheer') {
      var wv = Math.sin(t * 9 + h) * 8 * s;
      msLine(-26 * s, shY, -48 * s, shY - 44 * s + wv, '#e2e8f0', 17 * s);
      msLine(26 * s, shY, 48 * s, shY - 44 * s - wv, '#f1f5f9', 17 * s);
      msCirc(-50 * s, shY - 50 * s + wv, 12 * s, accent);
      msCirc(50 * s, shY - 50 * s - wv, 12 * s, accent);
    } else {
      // left arm waves / balances
      var lw = Math.sin(t * 3.2 + h) * 7 * s;
      msLine(-26 * s, shY, -44 * s, shY + 30 * s + lw, '#e2e8f0', 17 * s);
      msCirc(-46 * s, shY + 36 * s + lw, 12 * s, accent);
      // right arm to broom grip
      var gripX = 34 * s + (sweeping ? sweepA * 12 * s : 0), gripY = -62 * s;
      msLine(26 * s, shY, gripX, gripY, '#f1f5f9', 17 * s);
      // broom: handle to ground, bristles sweeping
      var tipX = 62 * s + (sweeping ? sweepA * 26 * s : 6 * s), tipY = -4 * s;
      msLine(gripX - 14 * s, gripY - 26 * s, tipX, tipY - 16 * s, '#92400e', 8 * s);
      msCirc(gripX, gripY, 12 * s, accent);
      var bg = msX.createLinearGradient(tipX - 20 * s, tipY - 22 * s, tipX + 22 * s, tipY);
      bg.addColorStop(0, turbo ? '#fde047' : '#fbbf24'); bg.addColorStop(1, '#b45309');
      msX.fillStyle = bg;
      msPoly([[tipX - 8 * s, tipY - 24 * s], [tipX + 10 * s, tipY - 24 * s], [tipX + 26 * s, tipY], [tipX - 24 * s, tipY]], bg);
      msLine(tipX - 12 * s, tipY - 2 * s, tipX - 4 * s, tipY - 20 * s, 'rgba(120,53,15,.7)', 3 * s);
      msLine(tipX + 2 * s, tipY - 2 * s, tipX + 4 * s, tipY - 20 * s, 'rgba(120,53,15,.7)', 3 * s);
      msLine(tipX + 16 * s, tipY - 2 * s, tipX + 10 * s, tipY - 20 * s, 'rgba(120,53,15,.7)', 3 * s);
      msX.fillStyle = '#dc2626'; msRR(tipX - 11 * s, tipY - 27 * s, 24 * s, 8 * s, 4 * s); msX.fill();
      if (turbo) {
        msPoly([[gripX + 6 * s, gripY - 34 * s], [gripX - 6 * s, gripY - 8 * s], [gripX + 3 * s, gripY - 8 * s], [gripX - 4 * s, gripY + 14 * s], [gripX + 14 * s, gripY - 14 * s], [gripX + 5 * s, gripY - 14 * s]], '#fde047');
        msStar4(tipX + 20 * s, tipY - 30 * s, 9 * s, '#fef9c3', t * 6);
      }
      if (sweeping && Math.random() < 0.35) {
        msParts.push({ x: x + tipX, y: yy + tipY, vx: -sweepA * 90 + (Math.random() - 0.5) * 60, vy: -30 - Math.random() * 60, life: 0.8, decay: 0.03, c: powered ? '#7dd3fc' : '#e2e8f0', s: 7 + Math.random() * 8, g: 130, rot: 0, vr: 0, rect: false });
      }
    }
    // helmet + face
    var hy = -140 * s, hr = 34 * s;
    msCirc(0, hy, hr + 5 * s, a.gold ? '#fbbf24' : '#f8fafc');
    msCirc(0, hy, hr + 5 * s, 'rgba(0,0,0,0)');
    msX.strokeStyle = a.gold ? '#b45309' : '#94a3b8'; msX.lineWidth = 3 * s;
    msX.beginPath(); msX.arc(0, hy, hr + 5 * s, 0, 7); msX.stroke();
    var photo = msPhoto(a.viewer && a.viewer.photoUrl);
    msX.save(); msX.beginPath(); msX.arc(0, hy, hr, 0, 7); msX.clip();
    if (photo) {
      msX.drawImage(photo, -hr, hy - hr, hr * 2, hr * 2);
    } else if (a.bot) {
      msX.fillStyle = '#164e63'; msX.fillRect(-hr, hy - hr, hr * 2, hr * 2);
      msCirc(-12 * s, hy - 4 * s, 7 * s, '#22d3ee'); msCirc(12 * s, hy - 4 * s, 7 * s, '#22d3ee');
      msCirc(-12 * s, hy - 4 * s, 3 * s, '#ecfeff'); msCirc(12 * s, hy - 4 * s, 3 * s, '#ecfeff');
      msX.strokeStyle = '#22d3ee'; msX.lineWidth = 4 * s; msX.lineCap = 'round';
      msX.beginPath(); msX.arc(0, hy + 6 * s, 13 * s, 0.25, Math.PI - 0.25); msX.stroke();
      msLine(0, hy - hr, 0, hy - hr - 12 * s, '#94a3b8', 4 * s);
      msCirc(0, hy - hr - 15 * s, 5 * s, Math.sin(t * 7 + h) > 0 ? '#f472b6' : '#9d174d');
    } else {
      msX.fillStyle = '#bae6fd'; msX.fillRect(-hr, hy - hr, hr * 2, hr * 2);
      msCirc(0, hy + 4 * s, 25 * s, skin);
      // hair cap / bun / mohawk by hash
      if (h % 3 === 0) { msEll(0, hy - 16 * s, 25 * s, 13 * s, hair); msCirc(20 * s, hy - 24 * s, 9 * s, hair); }
      else if (h % 3 === 1) { msEll(0, hy - 18 * s, 25 * s, 11 * s, hair); }
      else { for (var sp = -2; sp <= 2; sp++) msPoly([[sp * 9 * s - 5 * s, hy - 18 * s], [sp * 9 * s, hy - 34 * s], [sp * 9 * s + 5 * s, hy - 18 * s]], hair); }
      var blink = ((t * 0.9 + h) % 3.4) < 0.12;
      if (mode === 'cheer') {
        msX.strokeStyle = '#111827'; msX.lineWidth = 3.6 * s; msX.lineCap = 'round';
        msX.beginPath(); msX.arc(-10 * s, hy + 2 * s, 6 * s, Math.PI * 1.08, Math.PI * 1.92); msX.stroke();
        msX.beginPath(); msX.arc(10 * s, hy + 2 * s, 6 * s, Math.PI * 1.08, Math.PI * 1.92); msX.stroke();
        msEll(0, hy + 15 * s, 9 * s, 7 * s, '#7f1d1d');
        msEll(0, hy + 18 * s, 6 * s, 3.6 * s, '#f472b6');
      } else if (blink) {
        msLine(-15 * s, hy + 1 * s, -5 * s, hy + 1 * s, '#111827', 3.4 * s);
        msLine(5 * s, hy + 1 * s, 15 * s, hy + 1 * s, '#111827', 3.4 * s);
        msX.strokeStyle = '#111827'; msX.lineWidth = 3.4 * s; msX.lineCap = 'round';
        msX.beginPath(); msX.arc(0, hy + 8 * s, 10 * s, 0.3, Math.PI - 0.3); msX.stroke();
      } else {
        var lookX = sweeping ? sweepA * 3.4 * s : Math.sin(t * 0.9 + h) * 2.2 * s; /* pass2 look-at broom */
        msCirc(-10 * s + lookX, hy + 1 * s, 3.8 * s, '#111827'); msCirc(10 * s + lookX, hy + 1 * s, 3.8 * s, '#111827');
        msCirc(-8.8 * s, hy - 0.4 * s, 1.3 * s, '#fff'); msCirc(11.2 * s, hy - 0.4 * s, 1.3 * s, '#fff');
        var det = cleanPct() >= 85; /* pass2 determined brows near clean */
        msLine(-15 * s, hy - (det ? 11 : 8) * s, -5 * s, hy - (det ? 6 : 9) * s, hair, 3.4 * s);
        msLine(5 * s, hy - 9 * s, 15 * s, hy - 8 * s, hair, 3.4 * s);
        msX.strokeStyle = '#111827'; msX.lineWidth = 3.4 * s; msX.lineCap = 'round';
        msX.beginPath(); msX.arc(0, hy + 7 * s, 11 * s, 0.35, Math.PI - 0.35); msX.stroke();
      }
      msEll(-17 * s, hy + 11 * s, 6 * s, 3.6 * s, 'rgba(244,114,182,.55)');
      msEll(17 * s, hy + 11 * s, 6 * s, 3.6 * s, 'rgba(244,114,182,.55)');
      if (a.gold) { msX.fillStyle = 'rgba(251,191,36,.34)'; msX.fillRect(-hr, hy - hr, hr * 2, hr * 2); }
    }
    // glass reflection
    msEll(-13 * s, hy - 16 * s, 15 * s, 7 * s, 'rgba(255,255,255,.5)', -0.6);
    msEll(16 * s, hy + 18 * s, 10 * s, 4.5 * s, 'rgba(255,255,255,.28)', -0.6);
    msX.restore();
    // helmet lamp
    msCirc(30 * s, hy - 22 * s, 6 * s, '#fef9c3');
    msCirc(30 * s, hy - 22 * s, 12 * s, 'rgba(254,249,195,.3)');
    msX.restore();
    // name pill
    var label = a.name.replace(' 🤖', '') + ' · 🧹' + a.swept;
    msX.font = '900 ' + Math.round(21 * s + 4) + 'px system-ui, sans-serif';
    var tw = msX.measureText(label).width + 30;
    msX.fillStyle = 'rgba(2,6,23,.82)'; msRR(x - tw / 2, yy - 216 * s, tw, 32, 16); msX.fill();
    msX.strokeStyle = accent; msX.lineWidth = 2.5; msRR(x - tw / 2, yy - 216 * s, tw, 32, 16); msX.stroke();
    msCirc(x - tw / 2 + 16, yy - 200 * s, 8, accent);
    msX.fillStyle = '#fff'; msX.font = '900 13px system-ui, sans-serif'; msX.textAlign = 'center'; msX.textBaseline = 'middle';
    msX.fillText(a.name.charAt(0).toUpperCase(), x - tw / 2 + 16, yy - 199 * s);
    msX.fillStyle = '#f8fafc'; msX.font = '900 ' + Math.round(21 * s + 4) + 'px system-ui, sans-serif';
    msX.fillText(label, x + 9, yy - 199 * s);
    if (a.gold) msStar4(x + tw / 2 - 4, yy - 214 * s, 10, '#fde047', t * 3);
    if (turbo) msFloat0(x, yy, t, s);
  }
  function msFloat0(x, yy, t, s) { msStar4(x + 52 * s, yy - 150 * s + Math.sin(t * 8) * 6, 10, '#fde047', t * 7); }
  // ---- robot ------------------------------------------------------------
  function msRobot(x, y, r, t) {
    var s = 1.25, remain = Math.max(0, (r.until - now()) / SETTINGS.robotMs);
    msEll(x, y + 10, 86, 15, 'rgba(2,6,23,.55)');
    var bob = Math.sin(t * 7 + r.id) * 3;
    msX.save(); msX.translate(x, y + bob);
    // treads
    [-46, 46].forEach(function (tx) {
      msX.fillStyle = '#1e293b'; msRR(tx - 30, -34, 60, 36, 17); msX.fill();
      msX.strokeStyle = '#475569'; msX.lineWidth = 4; msRR(tx - 30, -34, 60, 36, 17); msX.stroke();
      for (var wI = -1; wI <= 1; wI++) { msCirc(tx + wI * 18, -16, 8, '#64748b'); msCirc(tx + wI * 18, -16, 3.5, '#cbd5e1'); }
    });
    // legs / chassis
    msLine(-40, -34, -30, -78, '#64748b', 17); msLine(40, -34, 30, -78, '#64748b', 17);
    var cg = msX.createLinearGradient(-64, 0, 64, 0);
    cg.addColorStop(0, '#e2e8f0'); cg.addColorStop(0.55, '#94a3b8'); cg.addColorStop(1, '#475569');
    msX.fillStyle = cg; msRR(-64, -158, 128, 88, 22); msX.fill();
    msX.strokeStyle = '#334155'; msX.lineWidth = 4; msRR(-64, -158, 128, 88, 22); msX.stroke();
    msX.fillStyle = '#0ea5e9'; msRR(-64, -158, 128, 24, 12); msX.fill();
    // chest core + gauge
    var pulse = 0.75 + Math.sin(t * 6 + r.id) * 0.25;
    msCirc(0, -104, 21, '#164e63'); msCirc(0, -104, 15 * pulse + 4, '#22d3ee'); msCirc(0, -104, 7, '#ecfeff');
    msX.fillStyle = '#1e293b'; msRR(-46, -86, 92, 12, 6); msX.fill();
    msX.fillStyle = remain > 0.3 ? '#22c55e' : '#ef4444'; msRR(-44, -84, 88 * remain, 8, 4); msX.fill();
    // rivets + vents
    [[-54, -146], [54, -146], [-54, -82], [54, -82]].forEach(function (rv) { msCirc(rv[0], rv[1], 4.5, '#334155'); });
    for (var vI = 0; vI < 3; vI++) msLine(-52, -124 + vI * 9, -34, -124 + vI * 9, 'rgba(51,65,85,.7)', 4);
    for (var vJ = 0; vJ < 3; vJ++) msLine(34, -124 + vJ * 9, 52, -124 + vJ * 9, 'rgba(51,65,85,.7)', 4);
    // arms: left claw, right giant brush
    var swing = Math.sin(t * 5.5 + r.id) * 14;
    msLine(-60, -140, -96, -96 + swing * 0.4, '#94a3b8', 21);
    msCirc(-60, -140, 15, '#475569');
    msPoly([[-108, -108 + swing * 0.4], [-84, -104 + swing * 0.4], [-92, -78 + swing * 0.4]], '#cbd5e1');
    msPoly([[-112, -88 + swing * 0.4], [-88, -92 + swing * 0.4], [-96, -70 + swing * 0.4]], '#94a3b8');
    msLine(60, -140, 92, -92 - swing * 0.4, '#94a3b8', 21);
    msCirc(60, -140, 15, '#475569');
    // spinning brush roller
    msX.save(); msX.translate(104, -58 - swing * 0.4); msX.rotate(Math.sin(t * 5.5 + r.id) * 0.22);
    msX.fillStyle = '#f59e0b'; msRR(-14, -34, 28, 62, 12); msX.fill();
    for (var bI = 0; bI < 6; bI++) msLine(-14, -26 + bI * 10, 14, -18 + bI * 10, '#b45309', 5);
    msX.fillStyle = '#dc2626'; msRR(-16, -40, 32, 12, 6); msX.fill();
    msX.restore();
    if (Math.random() < 0.4) msParts.push({ x: x + 104, y: y - 30, vx: 40 + Math.random() * 70, vy: -20 - Math.random() * 50, life: 0.8, decay: 0.03, c: '#e2e8f0', s: 8 + Math.random() * 9, g: 120, rot: 0, vr: 0, rect: false });
    // head dome + eye visor
    msX.fillStyle = '#cbd5e1'; msRR(-42, -216, 84, 62, 24); msX.fill();
    msX.strokeStyle = '#475569'; msX.lineWidth = 4; msRR(-42, -216, 84, 62, 24); msX.stroke();
    msX.fillStyle = '#0f172a'; msRR(-34, -202, 68, 34, 16); msX.fill();
    var look = Math.sin(t * 1.8 + r.id) * 9;
    msCirc(-14 + look, -185, 9, '#22d3ee'); msCirc(16 + look, -185, 9, '#22d3ee');
    msCirc(-14 + look, -185, 4, '#ecfeff'); msCirc(16 + look, -185, 4, '#ecfeff');
    msLine(-12, -162, 12, -162, '#22d3ee', 4);
    msEll(-24, -208, 16, 6, 'rgba(255,255,255,.65)', -0.4);
    // ears + antenna
    msCirc(-46, -186, 11, '#f59e0b'); msCirc(46, -186, 11, '#f59e0b');
    msLine(0, -216, 0, -248, '#94a3b8', 6);
    msCirc(0, -254, 8, Math.sin(t * 8 + r.id) > 0 ? '#ef4444' : '#7f1d1d');
    msCirc(0, -254, 16, 'rgba(239,68,68,.28)');
    // exhaust puffs
    if (Math.random() < 0.25) msParts.push({ x: x - 58, y: y - 160, vx: -30 - Math.random() * 30, vy: -50 - Math.random() * 40, life: 0.9, decay: 0.025, c: 'rgba(203,213,225,.8)', s: 12 + Math.random() * 12, g: -30, rot: 0, vr: 0, rect: false });
    msX.restore();
    var label = '🤖 ' + r.owner;
    msX.font = '900 23px system-ui, sans-serif';
    var tw = msX.measureText(label).width + 30;
    msX.fillStyle = 'rgba(2,6,23,.85)'; msRR(x - tw / 2, y - 302 + bob, tw, 34, 17); msX.fill();
    msX.strokeStyle = '#38bdf8'; msX.lineWidth = 2.5; msRR(x - tw / 2, y - 302 + bob, tw, 34, 17); msX.stroke();
    msX.fillStyle = '#e0f2fe'; msX.textAlign = 'center'; msX.textBaseline = 'middle';
    msX.fillText(label, x, y - 284 + bob);
  }
  // ---- fx actors ----------------------------------------------------------
  function msBlackHole(fx, t) {
    var p = (now() - fx.t0) / 2600;
    if (p >= 1) return false;
    var scale = Math.sin(Math.min(1, p) * Math.PI);
    var x = fx.x, y = fx.y - 60, R = 96 * scale + 8;
    var g = msX.createRadialGradient(x, y, 4, x, y, R * 2.2);
    g.addColorStop(0, 'rgba(168,85,247,.55)'); g.addColorStop(0.5, 'rgba(124,58,237,.28)'); g.addColorStop(1, 'rgba(124,58,237,0)');
    msX.fillStyle = g; msX.beginPath(); msX.arc(x, y, R * 2.2, 0, 7); msX.fill();
    // accretion disk
    msX.save(); msX.translate(x, y); msX.rotate(-0.32);
    var dg = msX.createLinearGradient(-R * 1.7, 0, R * 1.7, 0);
    dg.addColorStop(0, 'rgba(249,115,22,0)'); dg.addColorStop(0.3, '#f97316'); dg.addColorStop(0.5, '#fde68a'); dg.addColorStop(0.72, '#c084fc'); dg.addColorStop(1, 'rgba(192,132,252,0)');
    msX.fillStyle = dg; msX.beginPath(); msX.ellipse(0, 0, R * 1.7, R * 0.34, 0, 0, 7); msX.fill();
    msX.restore();
    // swirl arcs
    for (var i = 0; i < 5; i++) {
      msX.strokeStyle = ['#c084fc', '#f0abfc', '#7dd3fc', '#fbbf24', '#e9d5ff'][i];
      msX.lineWidth = 6 - i * 0.7; msX.lineCap = 'round';
      var a0 = t * (5 + i) + i * 1.3;
      msX.beginPath(); msX.arc(x, y, R * (0.55 + i * 0.17), a0, a0 + 2.1); msX.stroke();
    }
    msCirc(x, y, R * 0.46, '#000');
    msX.strokeStyle = 'rgba(253,224,71,.95)'; msX.lineWidth = 4;
    msX.beginPath(); msX.arc(x, y, R * 0.48, 0, 7); msX.stroke();
    // dust spiralling in
    for (var d = 0; d < 3; d++) {
      var ang = Math.random() * 7, dist = R * (1.6 + Math.random());
      msParts.push({ x: x + Math.cos(ang) * dist, y: y + Math.sin(ang) * dist * 0.7, vx: -Math.cos(ang) * 190, vy: -Math.sin(ang) * 130, life: 0.55, decay: 0.035, c: ['#e2e8f0', '#c084fc', '#fde68a'][d], s: 7 + Math.random() * 7, g: 0, rot: 0, vr: 0, rect: false });
    }
    return true;
  }
  function msMeteorFxDraw(fx, t) {
    var p = (now() - fx.t0) / 1500;
    if (p >= 1) return false;
    if (p < 0.45) {
      var q = p / 0.45, x = fx.x + 420 * (1 - q), y = fx.y - 460 * (1 - q);
      var g = msX.createLinearGradient(x + 170, y - 190, x, y);
      g.addColorStop(0, 'rgba(249,115,22,0)'); g.addColorStop(0.7, 'rgba(249,115,22,.75)'); g.addColorStop(1, '#fef9c3');
      msX.strokeStyle = g; msX.lineWidth = 17; msX.lineCap = 'round';
      msX.beginPath(); msX.moveTo(x + 170, y - 190); msX.lineTo(x, y); msX.stroke();
      msCirc(x, y, 21, '#78716c'); msCirc(x - 6, y - 6, 8, '#a8a29e'); msCirc(x + 7, y + 5, 6, '#57534e');
      msCirc(x, y, 30, 'rgba(249,115,22,.35)');
      msParts.push({ x: x, y: y, vx: 60 + Math.random() * 60, vy: -40, life: 0.7, decay: 0.04, c: '#fb923c', s: 9, g: 60, rot: 0, vr: 0, rect: false });
    } else {
      var q2 = (p - 0.45) / 0.55;
      msX.strokeStyle = 'rgba(251,146,60,' + (1 - q2) + ')'; msX.lineWidth = 9;
      msX.beginPath(); msX.ellipse(fx.x, fx.y, 30 + q2 * 150, 12 + q2 * 52, 0, 0, 7); msX.stroke();
      msEll(fx.x, fx.y, 56, 18, 'rgba(87,83,78,.85)');
      msEll(fx.x, fx.y - 4, 36, 11, 'rgba(41,37,36,.9)');
      msCirc(fx.x - 8, fx.y - 6, 7, 'rgba(249,115,22,' + (1 - q2) + ')');
    }
    return true;
  }
  function msCrateFxDraw(fx, t) {
    var p = (now() - fx.t0) / 2200;
    if (p >= 1) return false;
    var drop = Math.min(1, p / 0.55), ease = 1 - Math.pow(1 - drop, 2);
    var x = fx.x + Math.sin(t * 2.4) * 16 * (1 - drop);
    var y = (fx.y - 430) + ease * 430 + (p > 0.55 ? Math.abs(Math.sin((p - 0.55) * 14)) * -12 * (1 - p) : 0);
    if (drop < 1) {
      // parachute
      msX.fillStyle = '#ef4444'; msX.beginPath(); msX.arc(x, y - 58, 56, Math.PI, 0); msX.closePath(); msX.fill();
      msX.fillStyle = '#f8fafc'; msX.beginPath(); msX.arc(x, y - 58, 56, Math.PI * 1.28, Math.PI * 1.72); msX.lineTo(x, y - 58); msX.closePath(); msX.fill();
      msLine(x - 52, y - 58, x - 24, y - 16, '#e2e8f0', 3.5);
      msLine(x + 52, y - 58, x + 24, y - 16, '#e2e8f0', 3.5);
      msLine(x, y - 112, x, y - 16, 'rgba(226,232,240,.7)', 3);
    }
    msEll(fx.x, fx.y + 8, 46, 10, 'rgba(2,6,23,.5)');
    var cg = msX.createLinearGradient(x - 38, y - 38, x + 38, y + 38);
    cg.addColorStop(0, '#d97706'); cg.addColorStop(1, '#92400e');
    msX.fillStyle = cg; msRR(x - 38, y - 38, 76, 76, 10); msX.fill();
    msX.strokeStyle = '#78350f'; msX.lineWidth = 5; msRR(x - 38, y - 38, 76, 76, 10); msX.stroke();
    msLine(x - 38, y - 38, x + 38, y + 38, 'rgba(120,53,15,.65)', 6);
    msLine(x + 38, y - 38, x - 38, y + 38, 'rgba(120,53,15,.65)', 6);
    msX.fillStyle = '#fbbf24'; msRR(x - 38, y - 8, 76, 16, 6); msX.fill();
    msStar4(x, y, 13, '#fff7ed', t * 2);
    return true;
  }
  function msFlag(x, y, t, big) {
    var s = big ? 1.6 : 1;
    msEll(x, y + 6, 60 * s, 12 * s, 'rgba(2,6,23,.5)');
    msEll(x, y, 44 * s, 15 * s, '#64748b'); msEll(x, y - 8 * s, 30 * s, 11 * s, '#94a3b8');
    msLine(x, y, x, y - 210 * s, '#e2e8f0', 9 * s);
    msCirc(x, y - 216 * s, 10 * s, '#fbbf24');
    var wav = Math.sin(t * 6) * 10 * s, wav2 = Math.sin(t * 6 + 1.2) * 14 * s;
    msX.fillStyle = '#16a34a'; msX.beginPath();
    msX.moveTo(x, y - 208 * s);
    msX.quadraticCurveTo(x + 62 * s, y - 220 * s + wav, x + 122 * s, y - 202 * s + wav2);
    msX.quadraticCurveTo(x + 62 * s, y - 178 * s + wav, x, y - 156 * s);
    msX.closePath(); msX.fill();
    msCirc(x + 52 * s, y - 184 * s + wav * 0.6, 17 * s, '#fef9c3');
    msCirc(x + 46 * s, y - 188 * s + wav * 0.6, 4 * s, '#e7e5e4');
    msCirc(x + 58 * s, y - 178 * s + wav * 0.6, 3 * s, '#e7e5e4');
    msStar4(x + 92 * s, y - 196 * s + wav2 * 0.6, 10 * s, '#fde047', t * 3);
  }
  // ---- diff / reactions ---------------------------------------------------
  function msReact(t) {
    var powered = now() < state.broomPowerUntil;
    if (msPrev.cells) {
      var cleaned = 0, dirtied = 0, firstClean = -1;
      for (var i = 0; i < TOTAL; i++) {
        if (state.cells[i] !== msPrev.cells[i]) {
          var c = msCellXY(i);
          if (state.cells[i]) { cleaned++; if (firstClean < 0) firstClean = i; msSpawn(c.x, c.y, 7, ['#a5f3fc', '#e0f2fe', '#4ade80', '#fde047'], 190, 150, 11, 190); }
          else { dirtied++; msSpawn(c.x, c.y, 8, ['#cbd5e1', '#94a3b8', '#78716c'], 210, 130, 13, 210); }
        }
      }
      if (cleaned >= 6 && state.phase === 'sweeping') { var fc = msCellXY(firstClean); msFloat(fc.x, fc.y - 60, '✨ +' + cleaned + ' PATCHES!', '#a5f3fc', 40); }
      if (dirtied >= 4 && !msMeteorFx) msFloat(516, 430, '💨 ' + dirtied + ' RE-DIRTIED!', '#fdba74', 38);
    }
    msPrev.cells = state.cells.slice();
    state.astroOrder.forEach(function (n) {
      var a = state.astronauts[n];
      if (!(n in msSeen)) {
        msSeen[n] = now();
        var c = msCellXY(a.cell);
        msPos[n] = { x: c.x, y: c.y + 34 };
        if (msPrev.crew > 0) { msFloat(c.x, c.y - 120, '🧑‍🚀 ' + n.replace(' 🤖', '') + ' LANDS!', '#bae6fd', 34); msSpawn(c.x, c.y + 30, 16, ['#e2e8f0', '#7dd3fc', '#fde047'], 260, 170, 12, 200); }
      }
      if (msPrev.swept[n] != null && a.swept > msPrev.swept[n]) msSweepAt[n] = now();
      msPrev.swept[n] = a.swept;
    });
    msPrev.crew = state.astroOrder.length;
    if (state.blackHoles > msPrev.holes && state.lastSweeper) {
      var ha = state.astronauts[state.lastSweeper.name];
      var hc = msCellXY(ha ? ha.cell : 27);
      msHoleFx = { x: hc.x, y: hc.y, t0: now() };
      msFloat(hc.x, hc.y - 190, '🕳️ BLACK HOLE!', '#e9d5ff', 46);
      msShake = 7;
    }
    msPrev.holes = state.blackHoles;
    if (state.meteorsLanded > msPrev.meteors) {
      var mc = msCellXY(Math.floor(Math.random() * TOTAL));
      msMeteorFx = { x: mc.x, y: mc.y + 30, t0: now() };
      msFloat(516, 400, '☄️ METEOR STRIKE!', '#fdba74', 48);
      msShake = 10;
    }
    msPrev.meteors = state.meteorsLanded;
    if (state.cratesDropped > msPrev.crates && state.lastEvent && state.astronauts[state.lastEvent.name]) {
      var cc = msCellXY(state.astronauts[state.lastEvent.name].cell);
      msCrateFx = { x: cc.x, y: cc.y + 36, t0: now() };
      msFloat(cc.x, cc.y - 150, '📦 SUPPLY CRATE!', '#fde68a', 38);
    }
    msPrev.crates = state.cratesDropped;
    if (state.robots.length > msPrev.robots) {
      var rb = state.robots[state.robots.length - 1], rc = msCellXY(rb.cell);
      msFloat(rc.x, rc.y - 330, '🤖 GIANT ROBOT!', '#7dd3fc', 46);
      msSpawn(rc.x, rc.y + 40, 26, ['#cbd5e1', '#94a3b8', '#fde047'], 340, 200, 14, 240);
      msShake = 8;
    }
    msPrev.robots = state.robots.length;
    if (powered && !msPrev.powered) {
      msFloat(516, 392, '⚡ BROOMS POWERED ×2!', '#fde047', 50);
      state.astroOrder.forEach(function (n) { var p = msPos[n]; if (p) msSpawn(p.x, p.y - 70, 8, ['#fde047', '#7dd3fc', '#fff'], 220, 190, 11, 150); });
    }
    msPrev.powered = powered;
    if (state.phase === 'celebration' && msPrev.phase !== 'celebration') {
      msFloat(516, 470, '🚩 SECTOR ' + state.sector + ' CLEAN!!', '#bbf7d0', 58);
      msSpawn(516, 560, 70, ['#22c55e', '#fde047', '#38bdf8', '#f472b6', '#fff'], 560, 420, 15, 300);
    }
    if (state.sector !== msPrev.sector && msPrev.sector !== 0 && state.phase === 'sweeping') {
      msFloat(516, 420, '🌕 SECTOR ' + state.sector + ' — FRESH DUST!', '#bae6fd', 44);
    }
    msPrev.sector = state.sector;
    msPrev.phase = state.phase;
  }
  // ---- main draw ------------------------------------------------------------
  function msDraw(t) {
    msReact(t);
    msX.save();
    if (msShake > 0.3) { msX.translate((Math.random() - 0.5) * msShake, (Math.random() - 0.5) * msShake); msShake *= 0.88; }
    msSky(t);
    msGrid(t);
    // sort actors by row for depth
    var actors = [];
    state.astroOrder.forEach(function (n) {
      var a = state.astronauts[n];
      if (!a.onScreen) return;
      var c = msCellXY(a.cell);
      var target = { x: c.x, y: c.y + 36 };
      var p = msPos[n] || (msPos[n] = { x: target.x, y: target.y });
      p.x += (target.x - p.x) * 0.07; p.y += (target.y - p.y) * 0.07;
      actors.push({ kind: 'astro', a: a, x: p.x, y: p.y, row: c.row });
    });
    state.robots.forEach(function (r) {
      var c = msCellXY(r.cell);
      var key = 'robot' + r.id;
      var target = { x: c.x, y: c.y + 44 };
      var p = msPos[key] || (msPos[key] = { x: target.x, y: target.y - 320 });
      p.x += (target.x - p.x) * 0.05; p.y += (target.y - p.y) * 0.06;
      if (target.y - p.y > 30 && Math.random() < 0.6) msParts.push({ x: p.x, y: p.y + 6, vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 60, life: 0.6, decay: 0.04, c: '#fb923c', s: 12, g: 40, rot: 0, vr: 0, rect: false });
      actors.push({ kind: 'robot', r: r, x: p.x, y: p.y, row: c.row + 0.4 });
    });
    actors.sort(function (u, v) { return u.y - v.y; });
    if (state.phase === 'celebration') msFlag(516, 768, t, true);
    actors.forEach(function (ac) {
      if (ac.kind === 'robot') { msRobot(ac.x, ac.y, ac.r, t); return; }
      var a = ac.a, s = 0.8 + ac.row * 0.075;
      var landP = Math.min(1, (now() - (msSeen[a.name] || 0)) / 950);
      var dropY = landP < 1 ? -(1 - landP) * (1 - landP) * 300 : 0;
      if (landP < 1 && landP > 0.05) {
        // thruster flames
        msPoly([[ac.x - 20 * s, ac.y + dropY - 46 * s], [ac.x - 6 * s, ac.y + dropY - 46 * s], [ac.x - 13 * s, ac.y + dropY + 6 * s + Math.sin(t * 40) * 8]], '#fb923c');
        msPoly([[ac.x + 8 * s, ac.y + dropY - 46 * s], [ac.x + 22 * s, ac.y + dropY - 46 * s], [ac.x + 15 * s, ac.y + dropY + 6 * s + Math.cos(t * 40) * 8]], '#fde047');
        if (Math.random() < 0.7) msParts.push({ x: ac.x, y: ac.y + dropY, vx: (Math.random() - 0.5) * 160, vy: 90, life: 0.7, decay: 0.035, c: '#e2e8f0', s: 10, g: 60, rot: 0, vr: 0, rect: false });
      }
      msAstro(ac.x, ac.y + dropY, s, a, t, state.phase === 'celebration' ? 'cheer' : 'sweep');
    });
    if (!state.astroOrder.length) {
      var hero = { name: 'You', swept: 0, gold: false, bot: false, turboUntil: 0, viewer: { name: 'You', photoUrl: '' } };
      msAstro(516, 690, 1.9, hero, t, 'cheer');
      msX.font = '900 40px system-ui, sans-serif'; msX.textAlign = 'center'; msX.textBaseline = 'middle';
      msX.lineWidth = 8; msX.strokeStyle = 'rgba(2,6,23,.9)';
      msX.strokeText('TYPE MOON TO LAND!', 516, 806);
      msX.fillStyle = '#fde047'; msX.fillText('TYPE MOON TO LAND!', 516, 806);
    }
    if (msCrateFx && !msCrateFxDraw(msCrateFx, t)) msCrateFx = null;
    if (msMeteorFx && !msMeteorFxDraw(msMeteorFx, t)) msMeteorFx = null;
    if (msHoleFx && !msBlackHole(msHoleFx, t)) msHoleFx = null;
    if (state.phase === 'celebration' && Math.random() < 0.3) {
      msSpawn(120 + Math.random() * 792, 300, 5, ['#22c55e', '#fde047', '#38bdf8', '#f472b6'], 200, 60, 13, 260);
    }
    msDrawParts();
    msDrawFloats();
    msX.restore();
  }
  function msLoop() { msDraw((Date.now() - msT0) / 1000); requestAnimationFrame(msLoop); }
  requestAnimationFrame(msLoop);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🌕 Welcome to Moon Sweep! TYPE MOON TO LAND — sweep sector 1 100% clean!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'moon' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'sweep sweep!' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'moon' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'powered brooms!' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'turbo time!' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'gold visor sweeping!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'almost clean!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'finish it!' }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        sector: state.sector, session: state.session,
        sectorsPerSession: SETTINGS.sectorsPerSession,
        cleanCells: cleanCount(), totalCells: TOTAL, cleanPct: cleanPct(),
        flagsPlanted: state.flagsPlanted,
        sectorsCompleted: state.sectorsCompleted,
        astronauts: state.astroOrder.map(function (n) {
          var a = state.astronauts[n];
          return { name: n, swept: a.swept, gold: a.gold, bot: a.bot,
            turbo: now() < a.turboUntil };
        }),
        robots: state.robots.map(function (r) { return r.owner; }),
        robotCap: SETTINGS.robotCap,
        broomsPowered: now() < state.broomPowerUntil,
        blackHoleMode: SETTINGS.blackHoleMode,
        meteorsLanded: state.meteorsLanded,
        blackHoles: state.blackHoles, cratesDropped: state.cratesDropped,
        lastSweeper: state.lastSweeper, lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      lastMeteorAt = now();
      $('ms-ceremony').classList.add('hidden');
      $('ms-last').textContent = '🧹 No patches swept yet — every comment sweeps dust!';
      store.clear();
      setMoment('🌕 Type MOON and your astronaut lands with a broom!');
      renderAll();
    }
  });
})();

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "ms-scene", "cta": "ms-cta", "board": "ms-leaderboard", "colors": ["#fde047", "#7dd3fc", "#a5f3fc", "#ffffff", "#4ade80"], "shape": "star", "scale": 587, "combo": "🧹 SWEEP STREAK", "prompt": "💬 Type <b>MOON</b> to land — every comment sweeps!<small>🎁 small = ⚡ turbo broom · medium = 🤖 robot · large = 🕳️ black hole · ❤️ 10 likes = powered brooms</small>", "teach": ["💬 Type <b>MOON</b> — your astronaut lands with a broom", "🧹 Every comment sweeps 2 dusty patches clean", "🎁 Gifts bring turbo brooms, a robot… even a black hole!"], "giftText": {"small": "⚡ {name}: TURBO BROOM!", "medium": "🤖 {name} DROPS A ROBOT!", "large": "🕳️ {name}: BLACK HOLE!"}, "socialText": {"share": "📦 {name} drops a supply crate!", "follow": "✨ {name} lands GOLD!"},hero:function(s){return ['✨ SECTOR '+s.sector+' CLEAN',s.cleanPct,'%',(s.totalCells-s.cleanCells)+' patches of dust left']},tension:function(s){var left=s.totalCells-s.cleanCells;if(s.phase==='sweeping'&&left>0&&left<=6)return '🔥 ONLY '+left+' PATCH'+(left===1?'':'ES')+' LEFT — FINISH IT!';var a=s.astronauts.slice().sort(function(x,y){return y.swept-x.swept});if(a.length>1&&a[0].swept>4&&a[0].swept===a[1].swept)return '⚔️ TIED AT THE TOP: '+a[0].name+' = '+a[1].name+'!';return null},recap:function(p,s){if(p.phase!=='celebration'&&s.phase==='celebration'){var a=s.astronauts.slice().sort(function(x,y){return y.swept-x.swept})[0];return '🚩 RECAP: Sector '+s.sector+' 100% clean! Top sweeper '+(a?a.name+' ('+a.swept+' patches)':'—')+' · crew of '+s.astronauts.length}return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

