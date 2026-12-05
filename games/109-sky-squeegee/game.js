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
  // Detailed canvas art (presentation only): lit office floors with
  // animated workers behind a blotchy dirt mask, a window cleaner on a
  // suspended gondola working the blade, sky/street depth, particles.
  function hash2(x, y) {
    var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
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
  function ell(x, y, rx, ry, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); ctx.fill();
  }
  function circ(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function limb(x1, y1, x2, y2, w, color) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  var SKIN = ['#f2c79b', '#c68642', '#8d5524', '#ffdbac', '#e0ac69', '#6b4423'];
  var HAIR = ['#2b2118', '#5b3a1e', '#111111', '#b07d2b', '#7a4a21', '#3f3f46'];
  var SHIRT = ['#2563eb', '#db2777', '#059669', '#7c3aed', '#ea580c', '#0891b2', '#be123c', '#65a30d'];

  function drawWorker(x, deskY, idx, t, mood) {
    var bob = Math.sin(t / 520 + idx * 1.7) * 3;
    var skin = SKIN[idx % SKIN.length], hair = HAIR[(idx * 2 + 1) % HAIR.length];
    var shirt = SHIRT[idx % SHIRT.length];
    var hy = deskY - 86 + bob; // head centre
    // chair back
    ctx.fillStyle = '#334155'; rr(x - 34, deskY - 66, 68, 74, 14); ctx.fill();
    ctx.fillStyle = '#475569'; rr(x - 34, deskY - 66, 68, 16, 8); ctx.fill();
    // torso / outfit
    ctx.fillStyle = shirt;
    ctx.beginPath();
    ctx.moveTo(x - 36, deskY + 4);
    ctx.quadraticCurveTo(x - 38, hy + 34, x - 18, hy + 26);
    ctx.lineTo(x + 18, hy + 26);
    ctx.quadraticCurveTo(x + 38, hy + 34, x + 36, deskY + 4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath(); ctx.moveTo(x - 11, hy + 27); ctx.lineTo(x, hy + 46); ctx.lineTo(x + 11, hy + 27); ctx.closePath(); ctx.fill();
    if (idx % 3 === 0) { // tie
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(x - 5, hy + 38); ctx.lineTo(x + 5, hy + 38); ctx.lineTo(x + 3, hy + 66); ctx.lineTo(x - 3, hy + 66); ctx.closePath(); ctx.fill();
    } else if (idx % 3 === 1) { // scarf / collar stripe
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(x, hy + 30, 17, 0.25, Math.PI - 0.25); ctx.stroke();
    }
    // arms: typing, or raised when celebrating / waving at the cleaner
    var wave = mood === 'celebrate' || (mood === 'wave' && idx % 4 === 1);
    if (wave) {
      var wob = Math.sin(t / 160 + idx) * 10;
      limb(x - 30, hy + 42, x - 56, hy - 6 + wob, 15, shirt);
      limb(x + 30, hy + 42, x + 56, hy - 6 - wob, 15, shirt);
      ctx.fillStyle = skin; circ(x - 58, hy - 10 + wob, 9); circ(x + 58, hy - 10 - wob, 9);
    } else {
      var tap = Math.sin(t / 110 + idx * 2.3) * 4;
      limb(x - 30, hy + 44, x - 20, deskY - 8 + tap, 15, shirt);
      limb(x + 30, hy + 44, x + 22, deskY - 8 - tap, 15, shirt);
      ctx.fillStyle = skin; circ(x - 19, deskY - 6 + tap, 8); circ(x + 23, deskY - 6 - tap, 8);
    }
    // neck + head + ears
    ctx.fillStyle = skin; ctx.fillRect(x - 8, hy + 18, 16, 16);
    circ(x - 27, hy + 2, 7); circ(x + 27, hy + 2, 7);
    circ(x, hy, 28);
    // hair styles
    ctx.fillStyle = hair;
    var style = idx % 4;
    if (style === 0) { ctx.beginPath(); ctx.arc(x, hy - 6, 28, Math.PI, Math.PI * 2); ctx.fill(); ctx.fillRect(x - 28, hy - 12, 56, 9); }
    else if (style === 1) { // long hair
      rr(x - 32, hy - 30, 16, 66, 8); ctx.fill(); rr(x + 16, hy - 30, 16, 66, 8); ctx.fill();
      ctx.beginPath(); ctx.arc(x, hy - 8, 28, Math.PI, Math.PI * 2); ctx.fill();
    } else if (style === 2) { // bun
      circ(x, hy - 32, 12);
      ctx.beginPath(); ctx.arc(x, hy - 7, 28, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    } else { // spiky / cap of hair
      for (var s = -2; s <= 2; s++) {
        ctx.beginPath();
        ctx.moveTo(x + s * 11 - 7, hy - 20);
        ctx.lineTo(x + s * 11, hy - 42 + Math.abs(s) * 5);
        ctx.lineTo(x + s * 11 + 7, hy - 20);
        ctx.closePath(); ctx.fill();
      }
    }
    if (idx % 5 === 3) { // glasses
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x - 11, hy + 1, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + 11, hy + 1, 9, 0, Math.PI * 2); ctx.stroke();
      limb(x - 2, hy, x + 2, hy, 3, '#1e293b');
    }
    // face: blink, brows, nose, cheeks, mouth by mood
    var blink = ((t + idx * 613) % 3400) < 130;
    ctx.fillStyle = '#26221f';
    if (blink) { ctx.fillRect(x - 16, hy, 10, 3); ctx.fillRect(x + 6, hy, 10, 3); }
    else {
      var look = mood === 'rain' ? -3 : (mood === 'gum' ? 0 : Math.sin(t / 900 + idx) * 2);
      circ(x - 11 + look, hy + 1, 3.6); circ(x + 11 + look, hy + 1, 3.6);
      ctx.fillStyle = '#fff'; circ(x - 12 + look, hy, 1.3); circ(x + 10 + look, hy, 1.3);
    }
    ctx.strokeStyle = hair; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 17, hy - 9); ctx.lineTo(x - 5, hy - (mood === 'gum' ? 13 : 10)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 5, hy - (mood === 'gum' ? 13 : 10)); ctx.lineTo(x + 17, hy - 9); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,72,40,.65)'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(x, hy + 4); ctx.lineTo(x - 2, hy + 10); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ell(x - 19, hy + 11, 6, 4); ell(x + 19, hy + 11, 6, 4);
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3.4;
    ctx.beginPath();
    if (mood === 'gum') { ctx.arc(x, hy + 17, 5, 0, Math.PI * 2); }
    else if (mood === 'celebrate' || mood === 'wave') { ctx.arc(x, hy + 12, 10, 0.15 * Math.PI, 0.85 * Math.PI); }
    else { ctx.arc(x, hy + 13, 8, 0.2 * Math.PI, 0.8 * Math.PI); }
    ctx.stroke();
    if (mood === 'celebrate') { ctx.fillStyle = '#fff'; rr(x - 8, hy + 15, 16, 6, 3); ctx.fill(); }
  }

  function drawDesk(x, deskY, idx, t) {
    // desk top + legs + drawers
    ctx.fillStyle = '#92400e'; rr(x - 92, deskY, 184, 15, 5); ctx.fill();
    ctx.fillStyle = '#b45309'; rr(x - 92, deskY, 184, 6, 3); ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x - 84, deskY + 15, 12, 44); ctx.fillRect(x + 72, deskY + 15, 12, 44);
    ctx.fillStyle = '#a16207'; rr(x + 34, deskY + 16, 46, 40, 4); ctx.fill();
    ctx.fillStyle = '#713f12'; ctx.fillRect(x + 50, deskY + 25, 14, 4); ctx.fillRect(x + 50, deskY + 40, 14, 4);
    // monitor with code/chart, offset so the face stays visible
    var mx = x + (idx % 2 ? 44 : -78), my = deskY - 58;
    ctx.fillStyle = '#1e293b'; rr(mx, my, 62, 44, 5); ctx.fill();
    ctx.fillStyle = idx % 3 === 0 ? '#0ea5e9' : (idx % 3 === 1 ? '#134e4a' : '#312e81');
    rr(mx + 4, my + 4, 54, 36, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (var p = 0; p < 5; p++) {
      var px = mx + 8 + p * 11, py = my + 32 - ((idx * 7 + p * 13) % 22);
      if (p === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = '#334155'; ctx.fillRect(mx + 26, my + 44, 10, 12);
    // keyboard, mug, papers, desk lamp on some desks
    ctx.fillStyle = '#e2e8f0'; rr(x - 34, deskY - 7, 72, 9, 3); ctx.fill();
    ctx.fillStyle = '#94a3b8';
    for (var k = 0; k < 6; k++) ctx.fillRect(x - 29 + k * 11, deskY - 5, 7, 3);
    ctx.fillStyle = ['#ef4444', '#f59e0b', '#06b6d4'][idx % 3];
    rr(x - 66, deskY - 20, 17, 20, 3); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x - 47, deskY - 10, 6, -1.2, 1.2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.save(); ctx.translate(x + 62, deskY - 3); ctx.rotate(-0.12); ctx.fillRect(-16, -3, 32, 6); ctx.restore();
    if (idx % 4 === 2) {
      limb(x - 82, deskY, x - 70, deskY - 44, 5, '#475569');
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(x - 84, deskY - 42); ctx.lineTo(x - 56, deskY - 42); ctx.lineTo(x - 64, deskY - 60); ctx.lineTo(x - 76, deskY - 60); ctx.closePath(); ctx.fill();
      var lg = ctx.createRadialGradient(x - 70, deskY - 38, 4, x - 70, deskY - 38, 52);
      lg.addColorStop(0, 'rgba(253,224,71,.5)'); lg.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = lg; circ(x - 70, deskY - 38, 52);
    }
  }

  function drawPlant(x, y, s, t) {
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.moveTo(x - 20 * s, y); ctx.lineTo(x + 20 * s, y); ctx.lineTo(x + 14 * s, y + 30 * s); ctx.lineTo(x - 14 * s, y + 30 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#92400e'; ctx.fillRect(x - 22 * s, y - 7 * s, 44 * s, 9 * s);
    for (var i = 0; i < 7; i++) {
      var a = -Math.PI / 2 + (i - 3) * 0.42 + Math.sin(t / 900 + i) * 0.05;
      var lx = x + Math.cos(a) * 44 * s, ly = y - 8 * s + Math.sin(a) * 48 * s;
      ctx.strokeStyle = '#15803d'; ctx.lineWidth = 4 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y - 6 * s); ctx.quadraticCurveTo(x + Math.cos(a) * 22 * s, y - 26 * s, lx, ly); ctx.stroke();
      ctx.fillStyle = i % 2 ? '#22c55e' : '#16a34a';
      ell(lx, ly, 15 * s, 7 * s, a + 0.5);
    }
  }

  function drawOffice(t, mood) {
    var floorH = FH / 4;
    for (var r = 0; r < 4; r++) {
      var top = FY0 + r * floorH, bot = top + floorH;
      var wall = ctx.createLinearGradient(0, top, 0, bot);
      var hues = [['#fff7d6', '#fde68a'], ['#e0f2fe', '#bae6fd'], ['#ffe4e6', '#fecdd3'], ['#dcfce7', '#bbf7d0']][r];
      wall.addColorStop(0, hues[0]); wall.addColorStop(1, hues[1]);
      ctx.fillStyle = wall; ctx.fillRect(FX0, top, FW, floorH);
      // ceiling light panels + glow
      for (var li = 0; li < 4; li++) {
        var lx = FX0 + 90 + li * 235;
        ctx.fillStyle = '#fffbeb'; rr(lx, top + 10, 130, 14, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(180,140,60,.55)'; ctx.lineWidth = 2; rr(lx, top + 10, 130, 14, 7); ctx.stroke();
        var cg = ctx.createRadialGradient(lx + 65, top + 30, 6, lx + 65, top + 30, 105);
        cg.addColorStop(0, 'rgba(254,249,195,.42)'); cg.addColorStop(1, 'rgba(254,249,195,0)');
        ctx.fillStyle = cg; circ(lx + 65, top + 34, 105);
      }
      // back-wall dressing per floor: clock, poster, whiteboard, shelf
      if (r % 4 === 0) {
        ctx.fillStyle = '#fff'; circ(FX0 + 66, top + 66, 27);
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(FX0 + 66, top + 66, 27, 0, Math.PI * 2); ctx.stroke();
        var ang = t / 60000 * Math.PI * 2;
        limb(FX0 + 66, top + 66, FX0 + 66 + Math.sin(ang) * 17, top + 66 - Math.cos(ang) * 17, 4, '#1e293b');
        limb(FX0 + 66, top + 66, FX0 + 78, top + 56, 4, '#dc2626');
      }
      if (r % 4 === 1) {
        ctx.fillStyle = '#fff'; rr(FX0 + FW - 150, top + 38, 104, 76, 6); ctx.fill();
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3; rr(FX0 + FW - 150, top + 38, 104, 76, 6); ctx.stroke();
        ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 4; ctx.beginPath();
        ctx.moveTo(FX0 + FW - 138, top + 96); ctx.lineTo(FX0 + FW - 108, top + 74);
        ctx.lineTo(FX0 + FW - 84, top + 84); ctx.lineTo(FX0 + FW - 58, top + 52); ctx.stroke();
        ctx.fillStyle = '#ef4444'; circ(FX0 + FW - 58, top + 52, 5);
      }
      if (r % 4 === 2) {
        ctx.fillStyle = '#7c3aed'; rr(FX0 + 34, top + 36, 74, 92, 6); ctx.fill();
        ctx.fillStyle = '#fde047'; circ(FX0 + 71, top + 66, 19);
        ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('TEAM', FX0 + 71, top + 108); ctx.textAlign = 'left';
      }
      if (r % 4 === 3) {
        ctx.fillStyle = '#92400e'; ctx.fillRect(FX0 + FW - 142, top + 84, 106, 9);
        var bookCols = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#0891b2'];
        for (var bk = 0; bk < 6; bk++) {
          ctx.fillStyle = bookCols[bk];
          ctx.fillRect(FX0 + FW - 136 + bk * 17, top + 48 + (bk % 3) * 5, 13, 36 - (bk % 3) * 5);
        }
      }
      // floor: carpet + boards
      ctx.fillStyle = ['#b45309', '#0369a1', '#9f1239', '#166534'][r];
      ctx.fillRect(FX0, bot - 34, FW, 34);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      for (var fb = 0; fb < 12; fb++) ctx.fillRect(FX0 + fb * 80 + (r % 2) * 30, bot - 34, 4, 34);
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(FX0, bot - 38, FW, 5);
      // workers at desks (4 per floor) + plants between
      var deskY = bot - 62;
      for (var c = 0; c < 4; c++) {
        var wx = FX0 + 138 + c * 228 + (r % 2 ? 26 : -8);
        drawWorker(wx, deskY, r * 4 + c, t, mood);
        drawDesk(wx, deskY, r * 4 + c, t);
      }
      drawPlant(FX0 + 52, bot - 66, 0.9, t);
      drawPlant(FX0 + FW - 52, bot - 66, 0.9, t + 700);
      // blinds shadow at top of each floor
      ctx.fillStyle = 'rgba(100,116,139,.20)';
      for (var bl = 0; bl < 5; bl++) ctx.fillRect(FX0, top + bl * 7, FW, 3);
    }
  }

  function drawCleaner(bx, by, t, gummed) {
    var side = bx > 660 ? -1 : 1; // stand clear of the right edge
    var px = bx + side * 128;     // platform centre
    var deckY = by + 196;
    var bob = Math.sin(t / 640) * 3;
    // suspension ropes to the roof
    ctx.strokeStyle = 'rgba(30,41,59,.85)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(px - 118, deckY + bob); ctx.lineTo(px - 118, FY0 - 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 118, deckY + bob); ctx.lineTo(px + 118, FY0 - 34); ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    circ(px - 118, FY0 - 30, 10); circ(px + 118, FY0 - 30, 10);
    // worker (behind rail): boots, trousers, hi-vis vest, helmet, face
    var wx = px + side * 26, feetY = deckY + bob;
    var lean = side * Math.sin(t / 480) * 3;
    limb(wx - 14, feetY - 58, wx - 18, feetY - 4, 17, '#1e3a5f');
    limb(wx + 14, feetY - 58, wx + 20, feetY - 4, 17, '#1e3a5f');
    ctx.fillStyle = '#111827';
    rr(wx - 32, feetY - 10, 30, 11, 5); ctx.fill();
    rr(wx + 6, feetY - 10, 30, 11, 5); ctx.fill();
    // torso vest
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(wx - 34, feetY - 52);
    ctx.quadraticCurveTo(wx - 38 + lean, feetY - 118, wx - 18 + lean, feetY - 128);
    ctx.lineTo(wx + 20 + lean, feetY - 128);
    ctx.quadraticCurveTo(wx + 38 + lean, feetY - 118, wx + 34, feetY - 52);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.fillRect(wx - 35, feetY - 96, 70, 13); ctx.fillRect(wx - 35, feetY - 72, 70, 10);
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(wx - 35, feetY - 83, 70, 5);
    ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(wx + lean, feetY - 128); ctx.lineTo(wx, feetY - 52); ctx.stroke();
    // harness strap + tool belt
    ctx.fillStyle = '#78350f'; ctx.fillRect(wx - 35, feetY - 60, 70, 12);
    ctx.fillStyle = '#facc15'; rr(wx - 8, feetY - 59, 16, 10, 2); ctx.fill();
    ctx.fillStyle = '#0ea5e9'; rr(wx + side * 30 - 9, feetY - 52, 18, 24, 4); ctx.fill(); // spray bottle
    // head + helmet + face (determined; shocked when gummed)
    var hx = wx + lean, hy = feetY - 156;
    ctx.fillStyle = '#c68642'; ctx.fillRect(hx - 9, hy + 20, 18, 16);
    circ(hx - 28, hy + 2, 8); circ(hx + 28, hy + 2, 8);
    circ(hx, hy, 29);
    ctx.fillStyle = '#2b2118'; // beard
    ctx.beginPath(); ctx.arc(hx, hy + 8, 24, 0.15 * Math.PI, 0.85 * Math.PI); ctx.fill();
    ctx.fillStyle = '#c68642'; ell(hx, hy + 13, 13, 9);
    ctx.fillStyle = '#facc15'; // helmet dome + brim + lamp
    ctx.beginPath(); ctx.arc(hx, hy - 8, 31, Math.PI, Math.PI * 2); ctx.fill();
    rr(hx - 38, hy - 14, 76, 10, 5); ctx.fill();
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(hx - 5, hy - 40, 10, 26);
    ctx.fillStyle = '#fff7cc'; circ(hx + side * 24, hy - 22, 7);
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(hx + side * 24, hy - 22, 7, 0, Math.PI * 2); ctx.stroke();
    var blink = (t % 3100) < 120;
    ctx.fillStyle = '#1f2937';
    if (blink) { ctx.fillRect(hx - 17, hy, 11, 3); ctx.fillRect(hx + 6, hy, 11, 3); }
    else {
      var lookX = -side * 3;
      circ(hx - 11 + lookX, hy + 1, 4); circ(hx + 11 + lookX, hy + 1, 4);
      ctx.fillStyle = '#fff'; circ(hx - 12 + lookX, hy, 1.4); circ(hx + 10 + lookX, hy, 1.4);
    }
    ctx.strokeStyle = '#2b2118'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx - 18, hy - 9); ctx.lineTo(hx - 5, hy - (gummed ? 14 : 6)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + 5, hy - (gummed ? 14 : 6)); ctx.lineTo(hx + 18, hy - 9); ctx.stroke();
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3.6;
    ctx.beginPath();
    if (gummed) ctx.arc(hx, hy + 16, 6, 0, Math.PI * 2);
    else ctx.arc(hx, hy + 11, 10, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.45)'; ell(hx - 20, hy + 11, 6, 4); ell(hx + 20, hy + 11, 6, 4);
    // arms reaching to the squeegee handle (scrubbing motion)
    var scrub = Math.sin(t / 190) * 9;
    var gripX = bx + side * 34, gripY = by + 92 + scrub;
    limb(wx - side * 30, feetY - 116, gripX, gripY, 16, '#f97316');
    limb(wx - side * 26, feetY - 100, gripX + side * 8, gripY + 44, 15, '#ea580c');
    ctx.fillStyle = '#facc15'; // gloves
    circ(gripX, gripY, 11); circ(gripX + side * 8, gripY + 44, 10);
    // gondola deck, rails, bucket of foam, control box
    ctx.fillStyle = 'rgba(15,23,42,.28)'; ell(px, deckY + 26 + bob, 138, 15);
    ctx.fillStyle = '#475569'; rr(px - 132, deckY + bob, 264, 18, 6); ctx.fill();
    ctx.fillStyle = '#64748b';
    for (var g = 0; g < 9; g++) ctx.fillRect(px - 122 + g * 29, deckY + 4 + bob, 16, 9);
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - 126, deckY + bob); ctx.lineTo(px - 126, deckY - 74 + bob);
    ctx.lineTo(px + 126, deckY - 74 + bob); ctx.lineTo(px + 126, deckY + bob);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(px - 126, deckY - 38 + bob); ctx.lineTo(px + 126, deckY - 38 + bob); ctx.stroke();
    for (var post = -2; post <= 2; post++) {
      ctx.beginPath(); ctx.moveTo(px + post * 60, deckY + bob); ctx.lineTo(px + post * 60, deckY - 74 + bob); ctx.stroke();
    }
    // bucket with foam + spare sponge
    var buckX = px - side * 86;
    ctx.fillStyle = '#0284c7';
    ctx.beginPath(); ctx.moveTo(buckX - 30, deckY - 44 + bob); ctx.lineTo(buckX + 30, deckY - 44 + bob);
    ctx.lineTo(buckX + 23, deckY + bob); ctx.lineTo(buckX - 23, deckY + bob); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    circ(buckX - 16, deckY - 46 + bob, 13); circ(buckX + 2, deckY - 52 + bob, 16); circ(buckX + 18, deckY - 45 + bob, 12);
    ctx.fillStyle = '#fde047'; rr(buckX - 4, deckY - 66 + bob, 30, 16, 5); ctx.fill();
    ctx.fillStyle = '#334155'; rr(px + side * 92 - 17, deckY - 92 + bob, 34, 26, 5); ctx.fill();
    ctx.fillStyle = (t % 900) < 450 ? '#4ade80' : '#166534'; circ(px + side * 92, deckY - 79 + bob, 6);
    return { gripX: gripX, gripY: gripY, side: side };
  }

  function draw() {
    var w = canvas.width, h = canvas.height;
    var t = now();
    var pct = cleanPct();
    var gummed = t < state.gumUntil;
    var raining = t < state.rainUntil;
    var mood = state.phase === 'ceremony' ? 'celebrate'
      : gummed ? 'gum' : raining ? 'rain' : pct >= 45 ? 'wave' : 'work';
    // sky, sun, drifting clouds, birds
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, raining ? '#0369a1' : '#0284c7');
    sky.addColorStop(0.45, raining ? '#38bdf8' : '#7dd3fc');
    sky.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    var sunG = ctx.createRadialGradient(96, 74, 8, 96, 74, 120);
    sunG.addColorStop(0, 'rgba(254,240,138,.95)'); sunG.addColorStop(0.35, 'rgba(253,224,71,.45)'); sunG.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = sunG; circ(96, 74, 120);
    ctx.fillStyle = '#fef08a'; circ(96, 74, 34);
    ctx.fillStyle = '#fde047'; circ(96, 74, 27);
    for (var cl = 0; cl < 4; cl++) {
      var cx = ((cl * 330 + t / (46 + cl * 9)) % (w + 280)) - 140;
      var cy = 44 + cl * 26;
      ctx.fillStyle = raining ? 'rgba(100,116,139,.75)' : 'rgba(255,255,255,.92)';
      ell(cx, cy, 74, 24); ell(cx - 42, cy + 8, 48, 18); ell(cx + 46, cy + 7, 52, 19); ell(cx + 4, cy - 17, 46, 21);
      ctx.fillStyle = raining ? 'rgba(71,85,105,.6)' : 'rgba(186,230,253,.8)';
      ell(cx + 8, cy + 13, 66, 13);
    }
    ctx.strokeStyle = 'rgba(30,58,95,.75)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (var bd = 0; bd < 3; bd++) {
      var bx2 = ((t / 34 + bd * 190) % (w + 160)) - 80;
      var by2 = 118 + bd * 34 + Math.sin(t / 300 + bd) * 7;
      var flap = Math.sin(t / 120 + bd * 2) * 7;
      ctx.beginPath();
      ctx.moveTo(bx2 - 15, by2 + flap); ctx.quadraticCurveTo(bx2 - 6, by2 - 6, bx2, by2);
      ctx.quadraticCurveTo(bx2 + 6, by2 - 6, bx2 + 15, by2 + flap);
      ctx.stroke();
    }
    // neighbouring towers peeking at the edges (depth)
    [[-6, 250, 52, 660], [w - 46, 190, 52, 720]].forEach(function (tw, ti) {
      ctx.fillStyle = ti ? '#7c93ad' : '#93a9c0';
      ctx.fillRect(tw[0], tw[1], tw[2], tw[3]);
      ctx.fillStyle = 'rgba(254,240,138,.9)';
      for (var wy = 0; wy < 11; wy++) for (var wx2 = 0; wx2 < 2; wx2++) {
        if (hash2(ti * 9 + wx2, wy) > 0.42) ctx.fillRect(tw[0] + 9 + wx2 * 24, tw[1] + 22 + wy * 56, 13, 20);
      }
    });
    // tower frame + parapet sign
    ctx.fillStyle = 'rgba(8,47,73,.35)'; rr(FX0 - 8, FY0 - 6, FW + 32, FH + 40, 18); ctx.fill();
    var frame = ctx.createLinearGradient(FX0, 0, FX0 + FW, 0);
    frame.addColorStop(0, '#1e3a5f'); frame.addColorStop(0.5, '#33587f'); frame.addColorStop(1, '#16283f');
    ctx.fillStyle = frame; rr(FX0 - 18, FY0 - 18, FW + 36, FH + 36, 14); ctx.fill();
    ctx.fillStyle = '#0f2742'; rr(FX0 - 18, FY0 - 52, FW + 36, 40, 10); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.font = '900 27px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('✦ SKY TOWER ✦', FX0 + FW / 2, FY0 - 24);
    ctx.fillStyle = '#7dd3fc';
    for (var riv = 0; riv < 12; riv++) circ(FX0 + 30 + riv * 80, FY0 - 32, 4);
    ctx.textAlign = 'left';
    // interior, then dirt, then glass — clipped to the facade
    ctx.save();
    ctx.beginPath(); ctx.rect(FX0, FY0, FW, FH); ctx.clip();
    drawOffice(t, mood);
    // dirt mask: soft blotches + speckles + drips (never bricks)
    for (var y = 0; y < SETTINGS.rows; y++) {
      for (var x = 0; x < SETTINGS.cols; x++) {
        var d = state.cells[cellAt(x, y)] || 0;
        if (d <= 0.02) continue;
        var ccx = FX0 + (x + 0.5) * CW, ccy = FY0 + (y + 0.5) * CH;
        ctx.fillStyle = 'rgba(105,80,46,' + (d * 0.5).toFixed(3) + ')';
        ctx.fillRect(FX0 + x * CW - 2, FY0 + y * CH - 2, CW + 4, CH + 4);
        for (var b = 0; b < 2; b++) {
          var ox = (hash2(x * 3 + b, y) - 0.5) * CW * 0.8;
          var oy = (hash2(x, y * 3 + b) - 0.5) * CH * 0.8;
          var rad = CW * (0.34 + d * 0.34) * (0.75 + hash2(b, x + y) * 0.5);
          var bg = ctx.createRadialGradient(ccx + ox, ccy + oy, 2, ccx + ox, ccy + oy, rad);
          bg.addColorStop(0, 'rgba(74,54,30,' + (d * 0.62).toFixed(3) + ')');
          bg.addColorStop(0.7, 'rgba(96,72,40,' + (d * 0.4).toFixed(3) + ')');
          bg.addColorStop(1, 'rgba(96,72,40,0)');
          ctx.fillStyle = bg; circ(ccx + ox, ccy + oy, rad);
        }
        if (d > 0.42) { // grit speckles + a drip streak
          ctx.fillStyle = 'rgba(52,38,20,' + ((d - 0.3) * 0.85).toFixed(3) + ')';
          for (var sp = 0; sp < 6; sp++) {
            circ(FX0 + x * CW + hash2(x + sp * 7, y) * CW,
              FY0 + y * CH + hash2(x, y + sp * 5) * CH, 2 + hash2(sp, x * y + 1) * 3.4);
          }
          var dripX = FX0 + x * CW + hash2(x * 11, y * 3) * CW;
          ctx.fillStyle = 'rgba(70,52,30,' + ((d - 0.35) * 0.55).toFixed(3) + ')';
          rr(dripX, FY0 + y * CH, 6, CH * (0.7 + hash2(y, x) * 0.9), 3); ctx.fill();
        }
        if (d > 0.72 && hash2(x * 5, y * 7) > 0.72) { // handprint smear
          ctx.fillStyle = 'rgba(60,44,24,.4)';
          ell(ccx, ccy + 6, 13, 16, 0.3);
          for (var fg = 0; fg < 4; fg++) ell(ccx - 12 + fg * 8, ccy - 14, 4, 9, (fg - 1.5) * 0.22);
        }
      }
    }
    // grime pooling toward the bottom + corners
    var grime = ctx.createLinearGradient(0, FY0 + FH * 0.55, 0, FY0 + FH);
    grime.addColorStop(0, 'rgba(80,60,32,0)'); grime.addColorStop(1, 'rgba(80,60,32,.3)');
    ctx.fillStyle = grime; ctx.fillRect(FX0, FY0, FW, FH);
    // glass tint, diagonal shine, clean-cell sparkles
    ctx.fillStyle = 'rgba(165,220,252,.14)'; ctx.fillRect(FX0, FY0, FW, FH);
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    [[120, 210], [470, 120], [760, 300]].forEach(function (sh) {
      ctx.beginPath();
      ctx.moveTo(FX0 + sh[0], FY0 + FH);
      ctx.lineTo(FX0 + sh[0] + sh[1], FY0);
      ctx.lineTo(FX0 + sh[0] + sh[1] + 74, FY0);
      ctx.lineTo(FX0 + sh[0] + 74, FY0 + FH);
      ctx.closePath(); ctx.fill();
    });
    for (var sy = 0; sy < SETTINGS.rows; sy++) for (var sx = 0; sx < SETTINGS.cols; sx++) {
      if ((state.cells[cellAt(sx, sy)] || 0) > 0.14) continue;
      var tw2 = Math.sin(t / 420 + hash2(sx, sy) * 40);
      if (tw2 < 0.82) continue;
      var spx = FX0 + (sx + 0.5) * CW + (hash2(sy, sx) - 0.5) * 40;
      var spy = FY0 + (sy + 0.5) * CH;
      var sr = 7 + tw2 * 8;
      ctx.strokeStyle = 'rgba(255,255,220,.95)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(spx - sr, spy); ctx.lineTo(spx + sr, spy);
      ctx.moveTo(spx, spy - sr); ctx.lineTo(spx, spy + sr);
      ctx.stroke();
      ctx.fillStyle = '#fff'; circ(spx, spy, 3);
    }
    // rain streaks + splashes on the glass
    if (raining) {
      ctx.strokeStyle = 'rgba(191,230,255,.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var i = 0; i < 52; i++) {
        var rx = FX0 + ((i * 173 + t / 2.6) % FW);
        var ry = FY0 + ((i * 211 + t / 1.7) % FH);
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 9, ry + 46); ctx.stroke();
        if (i % 4 === 0) { ctx.fillStyle = 'rgba(224,242,254,.85)'; circ(rx - 10, ry + 50, 4); }
      }
    }
    ctx.restore();
    // mullions over the glass
    ctx.strokeStyle = 'rgba(22,40,63,.92)'; ctx.lineWidth = 9;
    for (var gx = 0; gx <= SETTINGS.cols; gx += 3) {
      ctx.beginPath(); ctx.moveTo(FX0 + gx * CW, FY0); ctx.lineTo(FX0 + gx * CW, FY0 + FH); ctx.stroke();
    }
    ctx.lineWidth = 11;
    for (var gy = 0; gy <= SETTINGS.rows; gy += 4) {
      ctx.beginPath(); ctx.moveTo(FX0, FY0 + gy * CH); ctx.lineTo(FX0 + FW, FY0 + gy * CH); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(186,230,253,.5)'; ctx.lineWidth = 2.5;
    for (var gx2 = 0; gx2 <= SETTINGS.cols; gx2 += 3) {
      ctx.beginPath(); ctx.moveTo(FX0 + gx2 * CW - 4, FY0); ctx.lineTo(FX0 + gx2 * CW - 4, FY0 + FH); ctx.stroke();
    }
    // a pigeon struts the parapet, flaps off now and then
    var pigCycle = (t % 16000) / 16000;
    if (pigCycle < 0.55) {
      var pigX = FX0 + 120 + pigCycle * 1300;
      var pigY = FY0 - 62 + Math.abs(Math.sin(t / 140)) * -4;
      ctx.fillStyle = '#94a3b8'; ell(pigX, pigY, 24, 16, -0.15);
      ctx.fillStyle = '#64748b'; ell(pigX - 20, pigY + 3, 15, 7, 0.5); // tail
      ctx.fillStyle = '#38bdf8'; circ(pigX + 20, pigY - 13, 11); // iridescent head
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.moveTo(pigX + 30, pigY - 13); ctx.lineTo(pigX + 42, pigY - 9); ctx.lineTo(pigX + 30, pigY - 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111827'; circ(pigX + 23, pigY - 15, 2.6);
      ctx.fillStyle = '#e2e8f0'; ell(pigX - 2, pigY - 3, 15, 9, -0.3); // wing
      limb(pigX - 4, pigY + 14, pigX - 4, pigY + 24, 3.4, '#f97316');
      limb(pigX + 7, pigY + 14, pigX + 7, pigY + 24, 3.4, '#f97316');
    }
    // squeegee + cleaner on the gondola
    if (state.phase === 'cleaning') {
      var bx = FX0 + state.blade.x * CW, by = FY0 + state.blade.y * CH;
      var bw = SETTINGS.bladeWidthCells * CW;
      var scrub = Math.sin(t / 190) * 7;
      var hand = drawCleaner(bx, by, t, gummed);
      // handle from blade to the cleaner's gloves
      limb(bx, by + 6, hand.gripX, hand.gripY + 40, 15, '#92400e');
      limb(bx, by + 6, hand.gripX, hand.gripY + 40, 7, '#b45309');
      // foam trail + drips under the blade
      for (var fb2 = 0; fb2 < 14; fb2++) {
        var fx2 = bx - bw / 2 + (fb2 / 13) * bw + Math.sin(t / 240 + fb2) * 5;
        var fy2 = by + 22 + ((t / 9 + fb2 * 37) % 74);
        ctx.fillStyle = 'rgba(224,242,254,' + (0.85 - (fy2 - by) / 130).toFixed(2) + ')';
        circ(fx2, fy2, 5 + hash2(fb2, 3) * 7);
      }
      // blade channel, rubber edge, end caps, foam crest
      ctx.fillStyle = 'rgba(8,47,73,.3)'; rr(bx - bw / 2 + 5, by - 8 + scrub * 0.3, bw, 34, 9); ctx.fill();
      var bladeG = ctx.createLinearGradient(0, by - 18, 0, by + 20);
      bladeG.addColorStop(0, gummed ? '#f9a8d4' : '#7dd3fc');
      bladeG.addColorStop(0.55, gummed ? '#ec4899' : '#0284c7');
      bladeG.addColorStop(1, gummed ? '#be185d' : '#075985');
      ctx.fillStyle = bladeG; rr(bx - bw / 2, by - 18 + scrub * 0.3, bw, 32, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3;
      rr(bx - bw / 2, by - 18 + scrub * 0.3, bw, 32, 9); ctx.stroke();
      ctx.fillStyle = '#1e293b'; rr(bx - bw / 2, by + 12 + scrub * 0.3, bw, 11, 4); ctx.fill();
      ctx.fillStyle = '#facc15';
      circ(bx - bw / 2 + 4, by - 2 + scrub * 0.3, 9); circ(bx + bw / 2 - 4, by - 2 + scrub * 0.3, 9);
      ctx.fillStyle = '#f0f9ff';
      for (var fc = 0; fc < 9; fc++) {
        circ(bx - bw / 2 + 16 + fc * (bw - 32) / 8,
          by - 22 + scrub * 0.3 + Math.sin(t / 260 + fc * 1.4) * 4, 10 + (fc % 3) * 3.4);
      }
      if (gummed) { // pink gum blob + label
        ctx.fillStyle = '#f472b6';
        ell(bx + 26, by + 4, 30, 19, 0.25); ell(bx + 52, by - 8, 18, 13, -0.3);
        ctx.fillStyle = 'rgba(255,255,255,.75)'; ell(bx + 18, by - 4, 10, 6, -0.4);
        ctx.font = '900 34px system-ui'; ctx.textAlign = 'center';
        ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(131,24,67,.9)';
        ctx.strokeText('🍬 GUMMED!', bx, by - 58);
        ctx.fillStyle = '#fff'; ctx.fillText('🍬 GUMMED!', bx, by - 58);
        ctx.textAlign = 'left';
      }
    }
    // street: sidewalk, road, taxi, trees, pedestrians, cones
    var streetY = FY0 + FH + 30;
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, streetY, w, 34);
    ctx.fillStyle = '#94a3b8';
    for (var pv = 0; pv < 13; pv++) ctx.fillRect(pv * 84, streetY, 4, 34);
    ctx.fillStyle = '#334155'; ctx.fillRect(0, streetY + 34, w, h - streetY - 34);
    ctx.fillStyle = '#fde047';
    for (var dash = 0; dash < 9; dash++) {
      ctx.fillRect(((dash * 150 - t / 14) % (w + 160) + w + 160) % (w + 160) - 80, streetY + 86, 74, 9);
    }
    // trees + lamps
    [70, 330, 700, 962].forEach(function (tx, ti) {
      ctx.fillStyle = '#78350f'; ctx.fillRect(tx - 6, streetY - 34, 12, 38);
      ctx.fillStyle = ti % 2 ? '#16a34a' : '#22c55e';
      circ(tx, streetY - 58, 31); circ(tx - 25, streetY - 40, 22); circ(tx + 25, streetY - 40, 22);
      ctx.fillStyle = 'rgba(255,255,255,.25)'; circ(tx - 11, streetY - 70, 12);
      ctx.fillStyle = '#ef4444';
      circ(tx - 15, streetY - 52, 4.4); circ(tx + 12, streetY - 66, 4.4); circ(tx + 20, streetY - 42, 4.4);
    });
    // taxi rolling past
    var taxiX = ((t / 16) % (w + 420)) - 210;
    var taxiY = streetY + 58;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ell(taxiX, taxiY + 46, 104, 13);
    ctx.fillStyle = '#facc15'; rr(taxiX - 96, taxiY - 6, 192, 48, 16); ctx.fill();
    ctx.fillStyle = '#eab308'; rr(taxiX - 58, taxiY - 42, 112, 42, 15); ctx.fill();
    ctx.fillStyle = '#bae6fd'; rr(taxiX - 48, taxiY - 36, 42, 30, 7); ctx.fill(); rr(taxiX + 4, taxiY - 36, 42, 30, 7); ctx.fill();
    ctx.fillStyle = '#111827';
    for (var chk = 0; chk < 8; chk++) if (chk % 2 === 0) ctx.fillRect(taxiX - 88 + chk * 23, taxiY + 18, 23, 12);
    ctx.fillStyle = '#fff'; rr(taxiX - 26, taxiY - 58, 52, 19, 5); ctx.fill();
    ctx.fillStyle = '#111827'; ctx.font = '900 16px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('TAXI', taxiX, taxiY - 44); ctx.textAlign = 'left';
    ctx.fillStyle = '#fef9c3'; circ(taxiX + 92, taxiY + 12, 9);
    ctx.fillStyle = '#ef4444'; circ(taxiX - 92, taxiY + 12, 8);
    [-58, 58].forEach(function (wo) {
      ctx.fillStyle = '#111827'; circ(taxiX + wo, taxiY + 42, 21);
      ctx.fillStyle = '#e5e7eb'; circ(taxiX + wo, taxiY + 42, 10);
      ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 3;
      var wa = t / 90;
      ctx.beginPath();
      ctx.moveTo(taxiX + wo - Math.cos(wa) * 9, taxiY + 42 - Math.sin(wa) * 9);
      ctx.lineTo(taxiX + wo + Math.cos(wa) * 9, taxiY + 42 + Math.sin(wa) * 9);
      ctx.stroke();
    });
    // pedestrians strolling the sidewalk
    for (var pd = 0; pd < 3; pd++) {
      var pdx = ((pd * 390 + t / (30 + pd * 7)) % (w + 160)) - 80;
      var pdy = streetY + 26;
      var step = Math.sin(t / 150 + pd * 2) * 9;
      limb(pdx, pdy - 34, pdx + step, pdy, 9, '#334155');
      limb(pdx, pdy - 34, pdx - step, pdy, 9, '#1e293b');
      ctx.fillStyle = SHIRT[(pd * 3 + 1) % SHIRT.length];
      rr(pdx - 13, pdy - 66, 26, 36, 9); ctx.fill();
      limb(pdx - 11, pdy - 58, pdx - 20, pdy - 34 + step * 0.6, 8, SHIRT[(pd * 3 + 1) % SHIRT.length]);
      limb(pdx + 11, pdy - 58, pdx + 20, pdy - 34 - step * 0.6, 8, SHIRT[(pd * 3 + 1) % SHIRT.length]);
      ctx.fillStyle = SKIN[(pd * 2 + 2) % SKIN.length]; circ(pdx, pdy - 80, 14);
      ctx.fillStyle = HAIR[pd % HAIR.length];
      ctx.beginPath(); ctx.arc(pdx, pdy - 84, 14, Math.PI, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#26221f'; circ(pdx - 5, pdy - 79, 1.9); circ(pdx + 5, pdy - 79, 1.9);
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(pdx, pdy - 75, 5, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    }
    // traffic cones guarding the drop zone
    [180, 850].forEach(function (coneX) {
      ctx.fillStyle = '#f97316';
      ctx.beginPath(); ctx.moveTo(coneX - 19, streetY + 34); ctx.lineTo(coneX, streetY - 16); ctx.lineTo(coneX + 19, streetY + 34); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(coneX - 11, streetY + 10, 22, 8);
      ctx.fillStyle = '#c2410c'; ctx.fillRect(coneX - 24, streetY + 32, 48, 7);
    });
    // soft vignette
    var vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.42, w / 2, h / 2, h * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(8,47,73,.22)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, w, h);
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


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_109_sky_squeegee) return; window.__p2_109_sky_squeegee = true;
  var CFG = {"p": "ss", "react": "#ss-canvas", "a": "#38bdf8", "a2": "#a3e635", "side": "left", "promptStyle": "pill", "glyphs": ["🫧", "✨", "💧"], "particle": "circle", "pg": "", "wave": "sine", "scale": [349, 440, 523, 698, 880], "prompt": "🎁 Gift = clean the glass · 😈 sabotage = more dirt", "nextPrompt": "🏢 New facade — gift to start scrubbing!", "teach": ["🧽 Gifts scrub the tower glass clean", "😈 Saboteurs splash dirt back on", "🏢 Dirt to zero = facade clean, next building"], "gifts": ["🧽 SCRUB!", "🪣 BIG CLEAN!", "✨ POWER WASH!"], "like": "🫧 bubbles!", "comment": "🪟 window chat", "mood": {"idle": "🧽", "small": "😄", "medium": "🤩", "large": "😱", "end": "✨"}, "moodPos": "top:356px;right:22px", "end": ["ceremony"], "combo": "CLEAN STREAK",hero:function(s){return{k:'✨ CLEAN',v:s.cleanPct||0,suf:'%',sub:(s.dirtUnits||0)+' dirt · 🏢 '+(s.facadesCleaned||0)+' done',key:''};},tension:function(s){if(s.phase!=='cleaning')return'';
 if((s.cleanPct||0)>=85)return'✨ NEARLY SPOTLESS — '+(100-(s.cleanPct||0))+'% to go!';
 if((s.pendingSabotage||0)>=2)return'😈 SABOTAGE INCOMING — '+(s.pendingSabotage)+' splashes queued!';
 if(s.gumActive)return'🫧 GUM ON THE GLASS — scrub harder!';
 return'';},recap:function(s){return '🏢 Facade #'+(s.facadeNumber||1)+' done · '+(s.facadesCleaned||0)+' cleaned · '+(s.dirtAddedToday||0)+' dirt added today';}};
  var scene = document.getElementById(CFG.p + '-scene');
  if (!scene || !window.TikLive) return;
  var reactEl = document.querySelector(CFG.react) || scene;
  function mk(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var root = mk('p2-root p2-' + CFG.side + ' p2-prompt-' + CFG.promptStyle);
  root.style.setProperty('--p2a', CFG.a); root.style.setProperty('--p2a2', CFG.a2);
  // parallax ambient: 3 depth layers, far = small/blurred/slow, near = big/fast
  for (var L = 0; L < 3; L++) {
    var layer = mk('p2-ambient p2-amb-' + L);
    for (var i = 0; i < 7; i++) {
      var sp = document.createElement('span');
      sp.textContent = CFG.glyphs[(i + L) % CFG.glyphs.length];
      sp.style.left = ((i * 149 + L * 67) % 96) + '%';
      sp.style.top = ((i * 211 + L * 113) % 88) + '%';
      sp.style.animationDuration = (9 + L * -2.2 + (i % 4) * 1.7) + 's';
      sp.style.animationDelay = (-(i * 1.9 + L)) + 's';
      layer.appendChild(sp);
    }
    root.appendChild(layer);
  }
  var pcanvas = document.createElement('canvas'); pcanvas.className = 'p2-particles'; root.appendChild(pcanvas);
  var hero = mk('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v"><span class="p2-hero-num">0</span><span class="p2-hero-suf"></span></div><div class="p2-hero-sub"></div>');
  var prompt = mk('p2-prompt', CFG.prompt);
  var tension = mk('p2-tension'); tension.style.display = 'none';
  var combo = mk('p2-combo'); combo.style.display = 'none';
  var mood = mk('p2-mood', CFG.mood.idle); mood.style.cssText = CFG.moodPos;
  var teach = mk('p2-teach', '<div class="p2-teach-t">HOW TO PLAY</div><div class="p2-teach-line"></div><div class="p2-teach-dots"></div>');
  var recap = mk('p2-recap'); recap.style.display = 'none';
  var callout = mk('p2-callout'); callout.style.display = 'none';
  var mute = document.createElement('button'); mute.type = 'button'; mute.className = 'p2-mute';
  function muteLabel() { mute.textContent = (window.TikLive.audio.isMuted() ? '🔇 SFX off' : '🔊 SFX on'); }
  muteLabel();
  mute.addEventListener('click', function (e) { e.stopPropagation(); window.TikLive.audio.setMuted(!window.TikLive.audio.isMuted()); muteLabel(); });
  [hero, prompt, tension, combo, mood, teach, recap, callout, mute].forEach(function (el) { root.appendChild(el); });
  scene.appendChild(root);
  var heroK = hero.querySelector('.p2-hero-k'), heroNum = hero.querySelector('.p2-hero-num'),
      heroSuf = hero.querySelector('.p2-hero-suf'), heroSub = hero.querySelector('.p2-hero-sub');

  // ---- synth SFX tiers (own voice per game; respects engine mute) ----
  var actx = null, lastTick = 0;
  function note(freq, dur, delay, slide) {
    if (window.TikLive.audio.isMuted()) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = CFG.wave; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.055, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio never breaks the game */ }
  }
  function sfx(kind, tier, comboN) {
    var s = CFG.scale, lift = 1 + Math.min(comboN || 0, 10) * 0.03;
    if (kind === 'like') { var now = Date.now(); if (now - lastTick < 350) return; lastTick = now; note(s[2] * lift, 0.09, 0, s[3] * lift); }
    else if (kind === 'comment') note(s[1] * lift, 0.12, 0, s[2] * lift);
    else if (kind === 'gift' && tier === 'small') { note(s[2] * lift, 0.16, 0); note(s[3] * lift, 0.2, 0.09); }
    else if (kind === 'gift' && tier === 'medium') { [0, 2, 3].forEach(function (ix, i) { note(s[ix] * lift, 0.22, i * 0.09); }); }
    else if (kind === 'gift') { note(s[0], 0.5, 0, s[4] * lift); [2, 3, 4].forEach(function (ix, i) { note(s[ix] * lift, 0.4, 0.16 + i * 0.1); }); }
    else if (kind === 'end') { [0, 1, 2, 3, 4].forEach(function (ix, i) { note(s[ix], 0.42, i * 0.13); }); }
    else note(s[1], 0.14, 0, s[2]);
  }

  // ---- particles with gravity ----
  var parts = [], raf = null;
  function burst(xPct, yPct, n, power) {
    var w = scene.clientWidth || 1032, h = scene.clientHeight || 900;
    if (pcanvas.width !== w) { pcanvas.width = w; pcanvas.height = h; }
    var cols = [CFG.a, CFG.a2, '#ffffff', '#facc15'];
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 5) * (power || 1);
      parts.push({ x: w * xPct / 100, y: h * yPct / 100, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4.2 * (power || 1),
        r: 5 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        life: 1, decay: 0.008 + Math.random() * 0.012, c: cols[i % cols.length] });
    }
    if (!raf) raf = requestAnimationFrame(tickParts);
  }
  function tickParts() {
    var ctx = pcanvas.getContext('2d'); if (!ctx) { raf = null; return; }
    ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < pcanvas.height + 40; });
    parts.forEach(function (p) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      if (CFG.particle === 'rect') ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else if (CFG.particle === 'glyph') { ctx.font = (p.r * 2.4) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(CFG.pg, 0, 0); }
      else if (CFG.particle === 'star') { ctx.beginPath(); for (var k = 0; k < 5; k++) { var a1 = k * 1.2566 - 1.57, a2 = a1 + 0.628; ctx.lineTo(Math.cos(a1) * p.r, Math.sin(a1) * p.r); ctx.lineTo(Math.cos(a2) * p.r * 0.45, Math.sin(a2) * p.r * 0.45); } ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.62, 0, 6.29); ctx.fill(); ctx.globalAlpha *= 0.5; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.25, p.r * 0.22, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tickParts) : null;
    if (!raf) ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
  }

  // ---- floating score text / callouts / mood / shake ----
  function floater(text, tier) {
    var f = mk('p2-float p2-float-' + (tier || 'small'), text);
    var x = 20 + Math.random() * 60;
    f.style.left = x + '%'; f.style.top = (52 + Math.random() * 16) + '%';
    root.appendChild(f); setTimeout(function () { f.remove(); }, 1750);
    return x;
  }
  var callTimer = null;
  function showCallout(text) {
    callout.textContent = text; callout.style.display = 'block';
    callout.classList.remove('p2-pop'); void callout.offsetWidth; callout.classList.add('p2-pop');
    clearTimeout(callTimer); callTimer = setTimeout(function () { callout.style.display = 'none'; }, 2600);
  }
  var moodTimer = null;
  function setMood(face, holdMs) {
    mood.textContent = face; mood.classList.remove('p2-mood-pop'); void mood.offsetWidth; mood.classList.add('p2-mood-pop');
    clearTimeout(moodTimer);
    moodTimer = setTimeout(function () { mood.textContent = CFG.mood.idle; }, holdMs || 2400);
  }
  function shake(level) {
    scene.classList.remove('p2-shake-med', 'p2-shake-large'); void scene.offsetWidth;
    scene.classList.add('p2-shake-' + level);
    setTimeout(function () { scene.classList.remove('p2-shake-' + level); }, level === 'large' ? 620 : 420);
  }
  function react(tier, xPct) {
    // anticipation squash -> stretch overshoot -> settle; look-at tilts toward the event
    reactEl.style.setProperty('--p2tilt', ((xPct - 50) / 50 * 4).toFixed(1) + 'deg');
    reactEl.classList.remove('p2-react-small', 'p2-react-medium', 'p2-react-large');
    void reactEl.offsetWidth;
    reactEl.classList.add('p2-react-' + tier);
    setTimeout(function () { reactEl.classList.remove('p2-react-' + tier); }, tier === 'large' ? 950 : 700);
  }

  // ---- attract teaching: rotates until the first real event, then yields to the prompt ----
  var teachIx = 0, taught = false;
  var teachLine = teach.querySelector('.p2-teach-line'), teachDots = teach.querySelector('.p2-teach-dots');
  function renderTeach() {
    teachLine.textContent = CFG.teach[teachIx % CFG.teach.length];
    teachDots.textContent = CFG.teach.map(function (_, i) { return i === teachIx % CFG.teach.length ? '●' : '○'; }).join(' ');
  }
  renderTeach();
  var teachTimer = setInterval(function () { teachIx++; renderTeach(); }, 3400);
  function endTeach() { if (taught) return; taught = true; clearInterval(teachTimer); teach.classList.add('p2-teach-done'); setTimeout(function () { teach.remove(); }, 700); }
  setTimeout(endTeach, 45000);

  // ---- idle variety ----
  setInterval(function () {
    if (document.hidden) return;
    var cls = ['p2-idle-a', 'p2-idle-b', 'p2-idle-c'][Math.floor(Math.random() * 3)];
    reactEl.classList.add(cls); setTimeout(function () { reactEl.classList.remove(cls); }, 1400);
    if (Math.random() < 0.4) setMood([CFG.mood.idle, '👀', '✨'][Math.floor(Math.random() * 3)], 1600);
  }, 5200);

  // ---- combo chain ----
  var comboN = 0, lastEventAt = 0, comboTimer = null;
  function bumpCombo() {
    var now = Date.now();
    comboN = (now - lastEventAt < 3500) ? comboN + 1 : 1;
    lastEventAt = now;
    if (comboN >= 2) {
      combo.textContent = '🔥 ' + CFG.combo + ' ×' + comboN;
      combo.style.display = 'block';
      combo.classList.remove('p2-pop'); void combo.offsetWidth; combo.classList.add('p2-pop');
      if (comboN === 5 || comboN === 10 || comboN === 20) { showCallout('🔥 ×' + comboN + ' ' + CFG.combo + '!'); burst(50, 38, 34, 1.15); }
    }
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { comboN = 0; combo.style.display = 'none'; }, 3600);
    return comboN;
  }

  // ---- event juice (observe only) ----
  window.TikLive.on('*', function (ev) {
    try {
      endTeach();
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var n = bumpCombo();
      if (ev.type === 'gift') {
        var tier = ev.tier || window.TikLive.tier(ev.coins);
        var label = tier === 'large' ? CFG.gifts[2] : tier === 'medium' ? CFG.gifts[1] : CFG.gifts[0];
        var x = floater(label + ' ' + name + ' +' + (ev.coins || 0), tier);
        burst(x, 58, tier === 'large' ? 46 : tier === 'medium' ? 28 : 14, tier === 'large' ? 1.5 : tier === 'medium' ? 1.15 : 0.85);
        react(tier, x); setMood(CFG.mood[tier], tier === 'large' ? 3600 : 2400);
        if (tier === 'large') { shake('large'); showCallout(label + ' — ' + name + '!'); }
        else if (tier === 'medium') shake('med');
        sfx('gift', tier, n);
      } else if (ev.type === 'like') {
        var x2 = floater(CFG.like + ' +' + (ev.count || 1), 'small');
        burst(x2, 62, 12, 0.7); react('small', x2); sfx('like', null, n);
      } else if (ev.type === 'comment') {
        var x3 = floater(name + ' ' + CFG.comment, 'small');
        burst(x3, 60, 10, 0.65); react('small', x3); setMood(CFG.mood.small, 1600); sfx('comment', null, n);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        var x4 = floater((ev.type === 'follow' ? '➕ ' : ev.type === 'share' ? '🔁 ' : '👋 ') + name, 'medium');
        burst(x4, 58, 26, 1); react('medium', x4); setMood(CFG.mood.medium, 2000); sfx('other', null, n);
      }
    } catch (e) { /* juice must never break the game */ }
  });

  // ---- hero / tension / rank / end-state polling (read-only) ----
  var shownVal = 0, targetVal = 0, lastKey = null, lastPhase = null, lastTension = '';
  function tweenNum() {
    shownVal += (targetVal - shownVal) * 0.5;
    if (Math.abs(targetVal - shownVal) < 1.5) shownVal = targetVal;
    heroNum.textContent = Math.round(shownVal).toLocaleString('en-US');
    if (shownVal !== targetVal) requestAnimationFrame(tweenNum);
  }
  setInterval(function () {
    try {
      var s = window.__tiklive && window.__tiklive.state();
      if (!s) return;
      var h = CFG.hero(s);
      heroK.textContent = h.k; heroSuf.textContent = h.suf || ''; heroSub.textContent = h.sub || '';
      if (h.v !== targetVal) { targetVal = h.v; requestAnimationFrame(tweenNum); }
      if (CFG.rank && h.key && lastKey !== null && h.key !== lastKey && CFG.end.indexOf(s.phase) < 0) {
        showCallout('👑 NEW LEADER — ' + h.key + '!');
        hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
        burst(CFG.side === 'right' ? 78 : 22, 24, 36, 1.1); sfx('other', null, comboN);
      }
      if (h.key) lastKey = h.key;
      var t = CFG.tension(s) || '';
      if (t !== lastTension) {
        lastTension = t;
        tension.textContent = t; tension.style.display = t ? 'block' : 'none';
        if (t) { tension.classList.remove('p2-pop'); void tension.offsetWidth; tension.classList.add('p2-pop'); }
      }
      var ended = CFG.end.indexOf(s.phase) >= 0;
      root.classList.toggle('p2-ended', ended);
      prompt.textContent = ended ? CFG.nextPrompt : CFG.prompt;
      if (lastPhase !== null && ended && CFG.end.indexOf(lastPhase) < 0) {
        recap.textContent = CFG.recap(s); recap.style.display = 'block';
        recap.classList.remove('p2-pop'); void recap.offsetWidth; recap.classList.add('p2-pop');
        burst(28, 42, 36, 1.4); burst(72, 42, 36, 1.4); burst(50, 30, 30, 1.2);
        setMood(CFG.mood.end, 5000); shake('med'); sfx('end', null, 0);
        setTimeout(function () { recap.style.display = 'none'; }, 7000);
      }
      lastPhase = s.phase;
    } catch (e) { /* read-only poll */ }
  }, 380);
})();

