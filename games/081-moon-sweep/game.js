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
