/* Sky Squeegee — realistic 3D facade as a canvas stand-in. The streamer
   drags a squeegee over a dirt-masked glass tower (auto-squeegee when
   unattended); gifts clean it or, after a MUD/GUM steer comment,
   sabotage it. Dirt counter to 0 = facade clean, celebration, next
   facade. No hard loss: sabotage just adds dirt back. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '109-sky-squeegee',
    // Facade / dirt (suggested defaults — not stated on the page).
    cols: 12, rows: 16,           // dirt-mask grid; each cell 0..1 dirty
    dirtPerCellUnits: 10,         // counter units per fully dirty cell
    dirtDisplay: 'count',         // 'count' | 'percent' big counter
    initialDirtMin: 0.55, initialDirtMax: 1.0,
    buildings: ['🏢 Sky Tower — Floors 21–24', '🏢 Meridian Plaza — Floors 9–12',
      '🏢 Harbor Offices — Floors 31–34', '🏢 Northgate HQ — Floors 5–8'],
    ceremonyMs: 3200,             // TEST-SHORTENED (real: 15000 results)
    facadeTimerMs: 0,             // optional per-facade timer; 0 = endless
                                  // until clean (prompt default). If set,
                                  // expiry = shift over, next facade.
    // Squeegee (streamer drag / arrow keys; auto fallback unattended).
    bladeWidthCells: 2.4,
    cleanRatePerSec: 1.1,         // dirt removed per second under blade
    autoSqueegee: true,           // unattended fallback; streamer input
                                  // pre-empts it. Gifts never trigger it.
    autoSpeedCellsPerSec: 2.6,
    manualPreemptMs: 5000,        // auto resumes this long after last drag
    // Gift mapping. Help and sabotage items share the same value tiers
    // (the prompt's opposite-job problem), so the viewer steers: a
    // comment of HELP/SPONGE/WASH/RAIN or MUD/PIGEON/SAND/GUM sets
    // their next gift's job/item; no steer = help. Flip giftMode to
    // 'alternate' (gifts take turns help/sabotage), 'help' or
    // 'sabotage' to change the default entirely.
    giftMode: 'keyword',          // 'keyword'|'alternate'|'help'|'sabotage'
    sabotageEnabled: true,        // off = sabotage gifts become help
    helpByTier: { small: 'sponge', medium: 'washer', large: 'rain' },
    sabotageByTier: { small: 'pigeon', medium: 'mud', large: 'sand' },
    spongeRadius: 1.7, washerRadius: 3.3,
    rainByTier: { small: 0.12, medium: 0.22, large: 0.34 }, // all cells
    pigeonRadius: 1.2, pigeonDirt: 0.55,
    mudRadius: 2.3, mudDirt: 0.85,
    sandByTier: { small: 0.06, medium: 0.11, large: 0.18 }, // all cells
    gumMsByTier: { small: 3000, medium: 5000, large: 8000 },
    gumMaxMs: 10000,              // gum never stacks past this
    gumRateFactor: 0.25,          // blade cleans at 25% while gummed
    giftGapMs: 550,               // FIFO gift queue pacing; overflow
                                  // queues and carries over, never drops
    sabotageBudgetPerSec: 3.0,    // max dirt-sum re-added per second;
                                  // excess waits in queue (still applied)
    // Comments / likes / follow / share (suggested defaults).
    smudgeEnabled: true,
    smudgeCap: 14,                // oldest named smudge fades past cap
    smudgeDirt: 0.35, smudgeRadius: 0.9,
    commentCooldownMs: 1500,
    likesPerRinse: 100,           // every 100 likes = light rinse patch
    likeRinseRadius: 2.0, likeRinseAmount: 0.5,
    shareRainAmount: 0.08,        // share = brief rain rinse, all cells
    // Seeded dirt patterns: same seed = same facade, deterministic test.
    rngSeed: 109,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var STEER = { help: 'help', clean: 'help', sponge: 'sponge', wash: 'washer',
    washer: 'washer', rain: 'rain', mud: 'mud', sabotage: 'sabotage',
    pigeon: 'pigeon', sand: 'sand', gum: 'gum' };
  var ITEM_LABEL = { sponge: '🧽 SPONGE', washer: '💦 PRESSURE WASHER',
    rain: '🌧️ RAIN', pigeon: '🐦 PIGEON SPLAT', mud: '🟤 MUD BALL',
    sand: '🏜️ SAND STORM', gum: '🫧 GUM ON THE BLADE' };
  var HELP_ITEMS = { sponge: 1, washer: 1, rain: 1 };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'cleaning',          // cleaning -> ceremony -> cleaning …
      facadeNumber: 1,
      cells: [],                  // cols*rows dirt 0..1
      initialDirtSum: 1,
      blade: { x: 1.2, y: 1.0, dir: 1 },  // in cell coords
      manualUntil: 0,
      gumUntil: 0,
      smudged: {},                // name -> true (this facade)
      smudges: [],                // {name, x, y, el}
      steer: {},                  // name -> item|'help'|'sabotage'
      giftQueue: [],              // {viewer, coins, tier} FIFO, no drops
      nextGiftAt: 0,
      pendingSabotage: [],        // budget-waiting sabotage descriptors
      sabotageBudget: SETTINGS.sabotageBudgetPerSec,
      budgetResetAt: 0,
      alternateNext: 'help',
      helpers: {}, saboteurs: {}, viewers: {},
      facadesCleaned: 0, dirtAddedToday: 0,   // persisted session totals
      likesSinceRinse: 0,
      milestonesHit: {},
      rainUntil: 0, fx: [],
      facadeStartedAt: Date.now(),
      ceremonyEndsAt: 0, outcome: null,
      lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var helpersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var saboteursBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var cleanBar = TikLive.progressBar('✨ GLASS CLEAN');
  var $ = function (id) { return document.getElementById(id); };
  $('ss-feed').appendChild(feed.root);
  $('ss-helpers').appendChild(helpersBoard.root);
  $('ss-saboteurs').appendChild(saboteursBoard.root);
  $('ss-bar').appendChild(cleanBar.root);
  var canvas = $('ss-canvas');
  var ctx = canvas.getContext('2d');
  // Facade rect inside the canvas.
  var FX0 = 46, FY0 = 84, FW = 940, FH = 800;
  var CW = FW / SETTINGS.cols, CH = FH / SETTINGS.rows;

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function setStatus(t) { $('ss-status').textContent = t; }
  function setMoment(t) { $('ss-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('ss-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function dirtSum() {
    var s = 0;
    for (var i = 0; i < state.cells.length; i++) s += state.cells[i];
    return s;
  }
  function dirtUnits() { return Math.round(dirtSum() * SETTINGS.dirtPerCellUnits); }
  function cleanPct() {
    return Math.max(0, Math.min(100,
      Math.round((1 - dirtSum() / state.initialDirtSum) * 100)));
  }
  function cellAt(cx, cy) { return cy * SETTINGS.cols + cx; }
  // Apply a radial dirt change; returns actual dirt-sum delta.
  function blob(cx, cy, radius, amount) {
    var delta = 0;
    var x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(SETTINGS.cols - 1, Math.ceil(cx + radius));
    var y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(SETTINGS.rows - 1, Math.ceil(cy + radius));
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
      var d = Math.sqrt((x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy));
      if (d > radius) continue;
      var fall = 1 - (d / radius) * 0.55;
      var i = cellAt(x, y);
      var before = state.cells[i];
      state.cells[i] = Math.max(0, Math.min(1, before + amount * fall));
      delta += state.cells[i] - before;
    }
    return delta;
  }
  function allCells(amount) {
    var delta = 0;
    for (var i = 0; i < state.cells.length; i++) {
      var before = state.cells[i];
      state.cells[i] = Math.max(0, Math.min(1, before + amount));
      delta += state.cells[i] - before;
    }
    return delta;
  }
  function randomSpot() {
    return { x: 1 + rng() * (SETTINGS.cols - 2), y: 1 + rng() * (SETTINGS.rows - 2) };
  }
  function score(map, name, pts) { map[name] = (map[name] || 0) + pts; }
  function boardRows(map) {
    return Object.keys(map).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: Math.round(map[name]) };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function rainFx(n) {
    var fx = $('ss-fx');
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'ss-drop';
      d.textContent = '💧';
      d.style.left = (rng() * 94) + '%';
      d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.35) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 1700); })(d);
    }
  }
  function sparkle(name) {
    var spot = randomSpot();
    var el = document.createElement('div');
    el.className = 'ss-sparkle';
    el.textContent = '✨ ' + name;
    el.style.left = ((FX0 + spot.x * CW) / canvas.width * 100) + '%';
    el.style.top = ((FY0 + spot.y * CH) / canvas.height * 100) + '%';
    $('ss-tags').appendChild(el);
    setTimeout(function () { el.remove(); }, 3100);
  }

  // ------------------------------------------------------------ facade lifecycle
  function newFacade(keepTotals) {
    state.cells = [];
    for (var i = 0; i < SETTINGS.cols * SETTINGS.rows; i++) {
      state.cells.push(SETTINGS.initialDirtMin +
        rng() * (SETTINGS.initialDirtMax - SETTINGS.initialDirtMin));
    }
    state.initialDirtSum = Math.max(1, dirtSum());
    state.smudged = {};
    state.smudges.forEach(function (s) { s.el.remove(); });
    state.smudges = [];
    state.milestonesHit = {};
    state.gumUntil = 0;
    state.blade = { x: 1.2, y: 1.0, dir: 1 };
    state.facadeStartedAt = now();
    state.phase = 'cleaning';
    state.outcome = null;
    $('ss-ceremony').classList.add('hidden');
    var bname = SETTINGS.buildings[(state.facadeNumber - 1) % SETTINGS.buildings.length];
    setBanner('💬 FIRST COMMENT = YOUR NAME IN A SMUDGE!');
    setStatus('🪟 ' + bname + ' — ' + dirtUnits() + ' dirt to shift. Drag, gift, or sabotage!');
    setMoment('🧽 small = sponge · 💦 medium = pressure washer · 🌧️ large = rain — comment MUD first to sabotage instead!');
    if (!keepTotals) { /* totals persist across facades by design */ }
    render();
  }
  function winFacade() {
    state.phase = 'ceremony';
    state.outcome = 'clean';
    state.facadesCleaned++;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    TikLive.audio.fanfare();
    setBanner('🏢✨ BUILDING CLEAN! ✨🏢', 'celebrate');
    var topH = boardRows(state.helpers)[0];
    var topS = boardRows(state.saboteurs)[0];
    $('ss-ceremony-sub').textContent = 'Facade #' + state.facadeNumber +
      ' spotless — ' + state.facadesCleaned + ' cleaned this session!';
    $('ss-ceremony-stand').innerHTML =
      '🧽 Top helper: <b>' + TikLive.escapeHtml(topH ? topH.name : '—') + '</b> (' +
      (topH ? topH.value : 0) + ' dirt shifted)<br>' +
      '🟤 Top saboteur: <b>' + TikLive.escapeHtml(topS ? topS.name : '—') + '</b> (' +
      (topS ? topS.value : 0) + ' dirt added)<br>' +
      '🟤 Dirt added today: <b>' + state.dirtAddedToday + '</b>';
    $('ss-ceremony').classList.remove('hidden');
    feed.push({ text: '🏢 BUILDING CLEAN! Facade #' + state.facadeNumber + ' done!' });
    save();
    render();
  }
  function shiftOver() {
    state.phase = 'ceremony';
    state.outcome = 'shift-over';
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    TikLive.audio.sad();
    setBanner('🌇 SHIFT OVER — next facade!', 'sabotage');
    $('ss-ceremony-sub').textContent = 'The timer ran out at ' + cleanPct() +
      '% clean. The dirt wins this one.';
    $('ss-ceremony-stand').innerHTML = '🟤 Dirt added today: <b>' +
      state.dirtAddedToday + '</b>';
    $('ss-ceremony').classList.remove('hidden');
    save();
    render();
  }
  function checkWin() {
    if (state.phase === 'cleaning' && dirtSum() < 0.05) { winFacade(); return true; }
    return false;
  }
  function checkMilestones() {
    var pct = cleanPct();
    [25, 50, 75, 90].forEach(function (m) {
      if (pct >= m && !state.milestonesHit[m]) {
        state.milestonesHit[m] = true;
        TikLive.audio.chaChing();
        setMoment('✨ ' + m + '% clean — the office is appearing behind the glass!');
        feed.push({ text: '✨ ' + m + '% clean!' });
      }
    });
  }

  // ------------------------------------------------------------ gift effects
  function resolveItem(viewer, tier) {
    var mode = SETTINGS.giftMode;
    var item = null;
    if (mode === 'keyword') {
      var steer = state.steer[viewer.name];
      if (steer && ITEM_LABEL[steer]) item = steer;
      else if (steer === 'sabotage') item = SETTINGS.sabotageByTier[tier];
      else if (steer === 'help') item = SETTINGS.helpByTier[tier];
      else item = SETTINGS.helpByTier[tier]; // unsteered gift = help
    } else if (mode === 'alternate') {
      item = state.alternateNext === 'help'
        ? SETTINGS.helpByTier[tier] : SETTINGS.sabotageByTier[tier];
      state.alternateNext = state.alternateNext === 'help' ? 'sabotage' : 'help';
    } else if (mode === 'sabotage') {
      item = SETTINGS.sabotageByTier[tier];
    } else {
      item = SETTINGS.helpByTier[tier];
    }
    if (!SETTINGS.sabotageEnabled && !HELP_ITEMS[item]) {
      item = SETTINGS.helpByTier[tier];
    }
    return item;
  }
  function applySabotage(desc) {
    var delta = 0;
    if (desc.item === 'pigeon') delta = blob(desc.x, desc.y, SETTINGS.pigeonRadius, SETTINGS.pigeonDirt);
    else if (desc.item === 'mud') delta = blob(desc.x, desc.y, SETTINGS.mudRadius, SETTINGS.mudDirt);
    else if (desc.item === 'sand') delta = allCells(SETTINGS.sandByTier[desc.tier]);
    var units = Math.round(Math.max(0, delta) * SETTINGS.dirtPerCellUnits);
    state.dirtAddedToday += units;
    score(state.saboteurs, desc.name, units);
    return units;
  }
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var item = resolveItem(viewer, g.tier);
    delete state.steer[viewer.name]; // steer is spent on one gift
    state.lastEvent = 'gift:' + item + ':' + viewer.name;
    var spot = randomSpot();
    if (HELP_ITEMS[item]) {
      var delta = 0;
      if (item === 'sponge') {
        delta = blob(spot.x, spot.y, SETTINGS.spongeRadius, -1);
        TikLive.audio.pop();
      } else if (item === 'washer') {
        delta = blob(spot.x, spot.y, SETTINGS.washerRadius, -1);
        TikLive.audio.beep(300, 220);
        rainFx(10);
      } else if (item === 'rain') {
        delta = allCells(-SETTINGS.rainByTier[g.tier]);
        state.rainUntil = now() + 1400;
        rainFx(26);
        TikLive.audio.beep(520, 300);
      }
      var shifted = Math.round(Math.max(0, -delta) * SETTINGS.dirtPerCellUnits);
      score(state.helpers, viewer.name, shifted);
      setStatus(ITEM_LABEL[item] + ' from ' + viewer.name + ' — ' + shifted + ' dirt gone!');
      feed.push({ viewer: viewer, text: ITEM_LABEL[item] + ' −' + shifted + ' dirt' });
    } else if (item === 'gum') {
      var add = SETTINGS.gumMsByTier[g.tier];
      var base = Math.max(now(), state.gumUntil);
      state.gumUntil = Math.min(now() + SETTINGS.gumMaxMs, base + add);
      score(state.saboteurs, viewer.name, 25);
      TikLive.audio.thud();
      setBanner('🫧 GUM ON THE BLADE — ' + viewer.name + ' slowed the squeegee!', 'sabotage');
      setStatus('🫧 ' + viewer.name + ' gummed the blade! Cleaning at ' +
        Math.round(SETTINGS.gumRateFactor * 100) + '% for a few seconds.');
      feed.push({ viewer: viewer, text: '🫧 GUM — blade slowed!' });
      setTimeout(function () {
        if (state.phase === 'cleaning') setBanner('💬 FIRST COMMENT = YOUR NAME IN A SMUDGE!');
      }, 2600);
    } else {
      // Sabotage dirt is paced by the per-second budget; overflow waits
      // in pendingSabotage and still lands. Paid gifts never drop.
      var desc = { item: item, tier: g.tier, x: spot.x, y: spot.y, name: viewer.name };
      var est = item === 'sand' ? SETTINGS.sandByTier[g.tier] * SETTINGS.cols * SETTINGS.rows
        : (item === 'mud' ? 6 : 2.5);
      if (est <= state.sabotageBudget) {
        state.sabotageBudget -= est;
        var units = applySabotage(desc);
        TikLive.audio.thud();
        setStatus(ITEM_LABEL[item] + ' from ' + viewer.name + ' — +' + units + ' dirt!');
        feed.push({ viewer: viewer, text: ITEM_LABEL[item] + ' +' + units + ' dirt' });
      } else {
        state.pendingSabotage.push(desc);
        setStatus(ITEM_LABEL[item] + ' from ' + viewer.name + ' — queued, landing in a second…');
        feed.push({ viewer: viewer, text: ITEM_LABEL[item] + ' queued (sabotage pacing)' });
      }
    }
    checkMilestones();
    if (!checkWin()) render();
    save();
  }
  function queueGift(ev) {
    rememberViewer(ev.viewer);
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').trim().toLowerCase();
    var word = text.split(/\s+/)[0];
    if (STEER[word]) {
      var s = STEER[word];
      state.steer[viewer.name] = (s === 'help' || s === 'sabotage') ? s : s;
      state.lastEvent = 'steer:' + s + ':' + viewer.name;
      feed.push({ viewer: viewer, text: '🎯 next gift: ' +
        (ITEM_LABEL[s] || (s === 'help' ? '🧽 HELP' : '🟤 SABOTAGE')) });
    }
    if (SETTINGS.smudgeEnabled && state.phase === 'cleaning' &&
        !state.smudged[viewer.name] &&
        state.cooldowns.check('smudge:' + viewer.name, SETTINGS.commentCooldownMs)) {
      state.smudged[viewer.name] = true;
      var spot = randomSpot();
      var delta = blob(spot.x, spot.y, SETTINGS.smudgeRadius, SETTINGS.smudgeDirt);
      var units = Math.round(Math.max(0, delta) * SETTINGS.dirtPerCellUnits);
      state.dirtAddedToday += units;
      var el = document.createElement('div');
      el.className = 'ss-tag';
      el.textContent = '🫥 ' + viewer.name;
      el.style.left = ((FX0 + spot.x * CW) / canvas.width * 100) + '%';
      el.style.top = ((FY0 + spot.y * CH) / canvas.height * 100) + '%';
      $('ss-tags').appendChild(el);
      state.smudges.push({ name: viewer.name, x: spot.x, y: spot.y, el: el });
      while (state.smudges.length > SETTINGS.smudgeCap) {
        var old = state.smudges.shift();
        old.el.classList.add('fading');
        (function (e) { setTimeout(function () { e.remove(); }, 1050); })(old.el);
      }
      state.lastEvent = 'smudge:' + viewer.name;
      setStatus('🫥 ' + viewer.name + ' left a named smudge on the glass!');
      feed.push({ viewer: viewer, text: '🫥 smudge on the glass' });
      TikLive.audio.pop();
    } else if (!STEER[word]) {
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    state.likesSinceRinse += batch;
    while (state.likesSinceRinse >= SETTINGS.likesPerRinse) {
      state.likesSinceRinse -= SETTINGS.likesPerRinse;
      if (state.phase === 'cleaning') {
        var spot = randomSpot();
        var delta = blob(spot.x, spot.y, SETTINGS.likeRinseRadius, -SETTINGS.likeRinseAmount);
        var shifted = Math.round(Math.max(0, -delta) * SETTINGS.dirtPerCellUnits);
        setMoment('❤️ ' + SETTINGS.likesPerRinse + ' likes — light rinse, −' + shifted + ' dirt!');
        feed.push({ text: '❤️ like-rinse −' + shifted + ' dirt' });
        rainFx(8);
        TikLive.audio.beep(740, 140);
        checkMilestones();
        if (checkWin()) return;
      }
    }
    render();
  });
  TikLive.on('like', function (ev) {
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueGift(ev); // unjoined gifters need no join step; never dropped
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    sparkle(viewer.name);
    setMoment('✨ ' + viewer.name + ' followed — sparkle on the glass!');
    feed.push({ viewer: viewer, text: '➕ followed — ✨ sparkle' });
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    if (state.phase === 'cleaning') {
      var delta = allCells(-SETTINGS.shareRainAmount);
      var shifted = Math.round(Math.max(0, -delta) * SETTINGS.dirtPerCellUnits);
      state.rainUntil = now() + 1100;
      rainFx(18);
      setStatus('🔁 ' + viewer.name + ' shared — rain rinse, −' + shifted + ' dirt!');
      feed.push({ viewer: viewer, text: '🔁 share rain −' + shifted + ' dirt' });
      TikLive.audio.beep(600, 220);
      checkMilestones();
      if (checkWin()) return;
    } else {
      feed.push({ viewer: viewer, text: '🔁 shared the stream' });
    }
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    sparkle(viewer.name);
    feed.push({ viewer: viewer, text: '👋 joined — comment for a smudge!' });
    render();
  });

  // ------------------------------------------------------------ streamer input
  function bladeTo(clientX, clientY) {
    var r = canvas.getBoundingClientRect();
    var x = (clientX - r.left) / r.width * canvas.width;
    var y = (clientY - r.top) / r.height * canvas.height;
    state.blade.x = Math.max(0.6, Math.min(SETTINGS.cols - 0.6, (x - FX0) / CW));
    state.blade.y = Math.max(0.4, Math.min(SETTINGS.rows - 0.4, (y - FY0) / CH));
    state.manualUntil = now() + SETTINGS.manualPreemptMs;
  }
  var dragging = false;
  canvas.addEventListener('pointerdown', function (e) { dragging = true; bladeTo(e.clientX, e.clientY); });
  canvas.addEventListener('pointermove', function (e) { if (dragging) bladeTo(e.clientX, e.clientY); });
  window.addEventListener('pointerup', function () { dragging = false; });
  window.addEventListener('keydown', function (e) {
    var step = 0.7, used = true;
    if (e.key === 'ArrowLeft') state.blade.x -= step;
    else if (e.key === 'ArrowRight') state.blade.x += step;
    else if (e.key === 'ArrowUp') state.blade.y -= step;
    else if (e.key === 'ArrowDown') state.blade.y += step;
    else if (e.key === 'r' || e.key === 'R') streamerRain();
    else if (e.key === 'n' || e.key === 'N') streamerNewFacade();
    else used = false;
    if (used) {
      state.blade.x = Math.max(0.6, Math.min(SETTINGS.cols - 0.6, state.blade.x));
      state.blade.y = Math.max(0.4, Math.min(SETTINGS.rows - 0.4, state.blade.y));
      state.manualUntil = now() + SETTINGS.manualPreemptMs;
      e.preventDefault();
    }
  });
  function streamerRain() {
    if (state.phase !== 'cleaning') return;
    allCells(-SETTINGS.rainByTier.medium);
    state.rainUntil = now() + 1200;
    rainFx(20);
    setStatus('🌧️ Streamer rain rinse!');
    checkMilestones();
    if (!checkWin()) render();
  }
  function streamerNewFacade() {
    state.facadeNumber++;
    newFacade(true);
    feed.push({ text: '🏢 Streamer loaded a new facade' });
  }
  $('ss-btn-auto').addEventListener('click', function () {
    SETTINGS.autoSqueegee = !SETTINGS.autoSqueegee;
    this.textContent = '🤖 Auto-squeegee: ' + (SETTINGS.autoSqueegee ? 'ON' : 'OFF');
    render();
  });
  $('ss-btn-rain').addEventListener('click', streamerRain);
  $('ss-btn-new').addEventListener('click', streamerNewFacade);

  // ------------------------------------------------------------ drawing
  var DESK_EMOJI = ['🧑‍💼', '👩‍💻', '🧑‍💻', '👨‍💼', '🪴', '💡', '🖥️', '☕'];
  function draw() {
    var w = canvas.width, h = canvas.height;
    // sky + neighbouring towers
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(0.7, '#bae6fd'); sky.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.font = '64px system-ui';
    ctx.fillText('☁️', 60, 70); ctx.fillText('☁️', 820, 60); ctx.fillText('🐦', 700, 120);
    ctx.fillStyle = 'rgba(100,116,139,.45)';
    ctx.fillRect(0, 300, 34, 640); ctx.fillRect(w - 34, 240, 34, 700);
    // building frame
    ctx.fillStyle = '#334155';
    ctx.fillRect(FX0 - 16, FY0 - 16, FW + 32, FH + 32);
    // lit office interior (revealed as dirt clears)
    var office = ctx.createLinearGradient(0, FY0, 0, FY0 + FH);
    office.addColorStop(0, '#fef3c7'); office.addColorStop(0.55, '#fde68a'); office.addColorStop(1, '#f59e0b');
    ctx.fillStyle = office;
    ctx.fillRect(FX0, FY0, FW, FH);
    ctx.font = '54px system-ui';
    ctx.textAlign = 'center';
    for (var r = 0; r < 4; r++) {
      var fy = FY0 + (r + 0.62) * (FH / 4);
      ctx.fillStyle = 'rgba(120,72,20,.55)';
      ctx.fillRect(FX0 + 14, fy + 16, FW - 28, 14); // desk line
      for (var c = 0; c < 6; c++) {
        var ex = FX0 + (c + 0.5) * (FW / 6);
        ctx.fillText(DESK_EMOJI[(r * 6 + c) % DESK_EMOJI.length], ex, fy);
      }
    }
    ctx.textAlign = 'left';
    // glass tint + mullions
    ctx.fillStyle = 'rgba(186,230,253,.20)';
    ctx.fillRect(FX0, FY0, FW, FH);
    // dirt mask
    for (var y = 0; y < SETTINGS.rows; y++) {
      for (var x = 0; x < SETTINGS.cols; x++) {
        var d = state.cells[cellAt(x, y)] || 0;
        if (d <= 0.01) continue;
        ctx.fillStyle = 'rgba(92,72,44,' + (d * 0.88).toFixed(3) + ')';
        ctx.fillRect(FX0 + x * CW, FY0 + y * CH, CW + 1, CH + 1);
        if (d > 0.45) { // streaks in heavy dirt
          ctx.fillStyle = 'rgba(64,48,28,' + ((d - 0.4) * 0.7).toFixed(3) + ')';
          var sx = FX0 + x * CW + ((x * 37 + y * 17) % 50);
          ctx.fillRect(sx, FY0 + y * CH, 7, CH);
        }
      }
    }
    ctx.strokeStyle = 'rgba(51,65,85,.8)';
    ctx.lineWidth = 4;
    for (var gx = 0; gx <= SETTINGS.cols; gx += 3) {
      ctx.beginPath(); ctx.moveTo(FX0 + gx * CW, FY0); ctx.lineTo(FX0 + gx * CW, FY0 + FH); ctx.stroke();
    }
    for (var gy = 0; gy <= SETTINGS.rows; gy += 4) {
      ctx.beginPath(); ctx.moveTo(FX0, FY0 + gy * CH); ctx.lineTo(FX0 + FW, FY0 + gy * CH); ctx.stroke();
    }
    // rain streaks
    if (now() < state.rainUntil) {
      ctx.strokeStyle = 'rgba(59,130,246,.65)';
      ctx.lineWidth = 4;
      for (var i = 0; i < 46; i++) {
        var rx = FX0 + ((i * 173 + now() / 3) % FW);
        var ry = FY0 + ((i * 211 + now() / 2) % FH);
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 8, ry + 42); ctx.stroke();
      }
    }
    // squeegee blade + handle + foam
    if (state.phase === 'cleaning') {
      var bx = FX0 + state.blade.x * CW, by = FY0 + state.blade.y * CH;
      var bw = SETTINGS.bladeWidthCells * CW;
      var gummed = now() < state.gumUntil;
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 17; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 66, by + 250); ctx.stroke();
      ctx.fillStyle = gummed ? '#ec4899' : '#0ea5e9';
      ctx.fillRect(bx - bw / 2, by - 15, bw, 30);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx - bw / 2, by + 13, bw, 11); // rubber edge
      ctx.font = '40px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(gummed ? '🫧🫧' : '🫧', bx - bw / 2 + 24, by - 24);
      ctx.fillText('🫧', bx + bw / 2 - 24, by - 24);
      if (gummed) ctx.fillText('🍬 GUMMED!', bx, by - 66);
      ctx.textAlign = 'left';
    }
    // street at the bottom
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, FY0 + FH + 42, w, h - FY0 - FH - 42);
    ctx.font = '56px system-ui';
    ctx.fillText('🚕', 90, h - 26); ctx.fillText('🌳', 330, h - 26);
    ctx.fillText('🚶', 560, h - 26); ctx.fillText('🌳', 800, h - 26);
  }

  // ------------------------------------------------------------ render / tick
  function render() {
    var units = dirtUnits();
    $('ss-dirt').textContent = SETTINGS.dirtDisplay === 'percent'
      ? Math.max(0, 100 - cleanPct()) + '%' : TikLive.fmtNum(units);
    $('ss-facades').textContent = state.facadesCleaned;
    $('ss-added').textContent = TikLive.fmtNum(state.dirtAddedToday);
    $('ss-queue').textContent = state.giftQueue.length + state.pendingSabotage.length;
    $('ss-blade').textContent = now() < state.gumUntil ? '🍬 GUMMED'
      : (now() < state.manualUntil ? '🖐️ STREAMER'
        : (SETTINGS.autoSqueegee ? '🤖 AUTO' : '⏸️ IDLE'));
    cleanBar.set(cleanPct(), 100);
    cleanBar.setValueText(cleanPct() + '% clean · ' + TikLive.fmtNum(units) + ' dirt left');
    helpersBoard.render(boardRows(state.helpers));
    saboteursBoard.render(boardRows(state.saboteurs));
  }
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(0.25, (t - lastTick) / 1000);
    lastTick = t;
    // sabotage budget refill + pending sabotage lands
    if (t >= state.budgetResetAt) {
      state.budgetResetAt = t + 1000;
      state.sabotageBudget = SETTINGS.sabotageBudgetPerSec;
      while (state.pendingSabotage.length && state.phase === 'cleaning') {
        var desc = state.pendingSabotage[0];
        var est = desc.item === 'sand' ? SETTINGS.sandByTier[desc.tier] * SETTINGS.cols * SETTINGS.rows
          : (desc.item === 'mud' ? 6 : 2.5);
        if (est > state.sabotageBudget && state.sabotageBudget < SETTINGS.sabotageBudgetPerSec) break;
        state.pendingSabotage.shift();
        state.sabotageBudget -= est;
        var units = applySabotage(desc);
        setStatus(ITEM_LABEL[desc.item] + ' from ' + desc.name + ' landed — +' + units + ' dirt!');
        feed.push({ viewer: state.viewers[desc.name], text: ITEM_LABEL[desc.item] + ' +' + units + ' dirt' });
        TikLive.audio.thud();
      }
    }
    if (state.phase === 'ceremony') {
      if (t >= state.ceremonyEndsAt) {
        state.facadeNumber++;
        newFacade(true); // queued gifts now apply to the new facade
      }
    } else {
      // gift queue pacing
      if (state.giftQueue.length && t >= state.nextGiftAt) {
        state.nextGiftAt = t + SETTINGS.giftGapMs;
        applyGift(state.giftQueue.shift());
      }
      // auto-squeegee fallback (streamer pre-empts; gifts never trigger)
      if (SETTINGS.autoSqueegee && t >= state.manualUntil) {
        var b = state.blade;
        b.x += b.dir * SETTINGS.autoSpeedCellsPerSec * dt;
        if (b.x > SETTINGS.cols - 1.1) { b.x = SETTINGS.cols - 1.1; b.dir = -1; b.y += 1.15; }
        if (b.x < 1.1) { b.x = 1.1; b.dir = 1; b.y += 1.15; }
        if (b.y > SETTINGS.rows - 0.6) b.y = 0.8;
      }
      // blade cleans continuously
      var rate = SETTINGS.cleanRatePerSec * (t < state.gumUntil ? SETTINGS.gumRateFactor : 1);
      var half = SETTINGS.bladeWidthCells / 2;
      var x0 = Math.max(0, Math.floor(state.blade.x - half));
      var x1 = Math.min(SETTINGS.cols - 1, Math.ceil(state.blade.x + half));
      var y0 = Math.max(0, Math.floor(state.blade.y - 0.55));
      var y1 = Math.min(SETTINGS.rows - 1, Math.ceil(state.blade.y + 0.55));
      for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
        var i = cellAt(x, y);
        state.cells[i] = Math.max(0, state.cells[i] - rate * dt);
      }
      if (SETTINGS.facadeTimerMs > 0 && t - state.facadeStartedAt >= SETTINGS.facadeTimerMs) {
        shiftOver();
      } else {
        checkMilestones();
        checkWin();
      }
    }
    draw();
    render();
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      facadesCleaned: state.facadesCleaned,
      dirtAddedToday: state.dirtAddedToday,
      facadeNumber: state.facadeNumber,
      helpers: state.helpers, saboteurs: state.saboteurs,
      cells: state.cells.map(function (c) { return Math.round(c * 100) / 100; }),
      initialDirtSum: state.initialDirtSum
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved && saved.cells && saved.cells.length === SETTINGS.cols * SETTINGS.rows) {
    state.facadesCleaned = saved.facadesCleaned || 0;
    state.dirtAddedToday = saved.dirtAddedToday || 0;
    state.facadeNumber = saved.facadeNumber || 1;
    state.helpers = saved.helpers || {};
    state.saboteurs = saved.saboteurs || {};
    newFacade(true);
    state.cells = saved.cells.slice(); // resume the same dirty glass
    state.initialDirtSum = saved.initialDirtSum || state.initialDirtSum;
    setStatus('🪟 Welcome back — same facade, ' + dirtUnits() + ' dirt left.');
  } else {
    newFacade(true);
  }
  render();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      var keep = { facadesCleaned: 0, dirtAddedToday: 0 };
      state = freshState();
      state.facadesCleaned = keep.facadesCleaned;
      store.clear();
      $('ss-tags').innerHTML = '';
      newFacade(true);
      render();
    },
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        facadeNumber: state.facadeNumber,
        dirtUnits: dirtUnits(),
        cleanPct: cleanPct(),
        facadesCleaned: state.facadesCleaned,
        dirtAddedToday: state.dirtAddedToday,
        smudges: state.smudges.length,
        gumActive: now() < state.gumUntil,
        giftQueue: state.giftQueue.length,
        pendingSabotage: state.pendingSabotage.length,
        outcome: state.outcome,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
