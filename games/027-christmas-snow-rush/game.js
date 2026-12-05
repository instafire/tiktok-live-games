/* Christmas Snow Rush — first-person snow-vacuum tycoon across six parts of town. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '027-christmas-snow-rush',
    townParts: [                        // six town parts, each a level with a snow target
      { name: 'Town Square', target: 100 },
      { name: 'Candy Cane Lane', target: 150 },
      { name: 'Reindeer Row', target: 200 },
      { name: 'Gingerbread Street', target: 250 },
      { name: 'Frosty Park', target: 300 },
      { name: 'Santa’s Workshop', target: 400 }
    ],
    cocoaPerSnow: 1,                    // each unit of snow vacuumed brews this much cocoa
    followCocoaBonus: 25,               // a follow is a one-off cocoa bonus
    tools: [                           // tool list + unlock order (cost in cocoa, clear rate snow/sec)
      { name: 'Hand Vacuum', rate: 2, cost: 0 },
      { name: 'Snow Blower', rate: 4, cost: 60 },
      { name: 'Plow Truck', rate: 8, cost: 150 },
      { name: 'Vacuum Truck', rate: 14, cost: 300 },
      { name: 'Giant Vacuum Truck', rate: 22, cost: 600 }
    ],
    smallTierRole: 'elves',             // small gift (1-99 coins) default: 'elves' (help).
                                        // Flip to 'hazard' to make small gifts hazards instead.
    hazardTier: 'medium',               // medium gift (100-499) = hazard by default (see README)
    sleighTier: 'large',                // large gift (500+) = reindeer sleigh (help)
    sleighClear: 40,                    // snow cleared at once by a sleigh
    elfDurationMs: 20000,               // elves shovel alongside the player for this long
    elfRate: 2,                         // snow/sec each elf adds
    maxElves: 3,                        // cap on elves on screen at once
    hazardCooldownMs: 30000,            // hazards rate-limited per type (30s)
    hazardGlobalCooldownMs: 15000,      // plus a global gap between any two hazards
    hazardTypes: ['snowfall', 'snowdrift', 'frozen'], // cycled in order
    snowfallAmount: 25,                 // snowfall burst adds this much snow back
    snowdriftAmount: 15,                // snowdrift pile adds this much snow back
    frozenDurationMs: 5000,             // frozen vacuum pauses clearing for this long
    likeBoostEvery: 50,                 // every 50 batched likes = suction boost
    likeBoostDurationMs: 5000,          // suction boost length (x2 clear rate)
    likeBoostValue: 2,                  // boost multiplier
    autoElfRate: 0.5,                   // slow elf auto-helper so progress never fully stalls (empty room)
    vacuumBurstAmount: 5,               // streamer VACUUM BURST button clears this much
    campaignRestart: 'harder',          // after clearing all six: 'harder' (targets x1.5, restart) or 'endless'
    harderMultiplier: 1.5,
    musicVolume: 0.5,
    vacuumVolume: 0.5
  };

  // ------------------------------------------------------------ state
  var state = {
    townPart: 0,                        // index into SETTINGS.townParts
    snowCleared: 0,                     // snow cleared in the current part
    cocoa: 0,
    toolLevel: 0,
    elves: [],                          // {name, until}
    boostUntil: 0,
    frozenUntil: 0,
    hazardIdx: 0,
    partsCleared: 0,
    campaignWon: false,
    campaignsCompleted: 0,
    sleighsSent: 0,
    elvesSent: 0,
    hazardsApplied: 0,
    hazardsBlocked: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    lastHazardAt: {},
    ticker: 'Welcome to Snow Rush — vacuum the snow!'
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var cooldowns = TikLive.createCooldowns();
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    var boosts = Math.floor(batch / SETTINGS.likeBoostEvery);
    if (boosts > 0) {
      state.boostUntil = Math.max(state.boostUntil, Date.now()) + boosts * SETTINGS.likeBoostDurationMs;
      feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — SUCTION BOOST x' + SETTINGS.likeBoostValue + ' for ' + (boosts * SETTINGS.likeBoostDurationMs / 1000) + 's!' });
      TikLive.audio.pop();
    }
    render();
    save();
  });

  var snowEl = document.getElementById('sr-snow');
  var cocoaEl = document.getElementById('sr-cocoa');
  var toolEl = document.getElementById('sr-tool');
  var partEl = document.getElementById('sr-part');
  var mapEl = document.getElementById('sr-map');
  var progressFillEl = document.getElementById('sr-progress-fill');
  var snowfieldEl = document.getElementById('sr-snowfield');
  var helpersEl = document.getElementById('sr-helpers');
  var sleighFlyEl = document.getElementById('sr-sleigh-fly');
  var frozenEl = document.getElementById('sr-frozen');
  var statusEl = document.getElementById('sr-status');
  var boostStateEl = document.getElementById('sr-boost-state');
  var boostFillEl = document.getElementById('sr-boost-fill');
  var tickerEl = document.getElementById('sr-ticker');
  var upgradeBtn = document.getElementById('sr-upgrade-btn');
  var overlayEl = document.getElementById('sr-overlay');
  document.getElementById('sr-feed').appendChild(feed.root);

  // ------------------------------------------------------------ audio (WebAudio synth, no files)
  var audioCtx = null;
  function note(freq, durMs, type, gain, whenMs, slideTo) {
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      if (TikLive.audio.isMuted()) return;
      var t0 = audioCtx.currentTime + (whenMs || 0) / 1000;
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + durMs / 1000);
      g.gain.setValueAtTime(gain || 0.03, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + durMs / 1000);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) { /* audio never breaks the game */ }
  }
  function hum() { note(70 + state.toolLevel * 12, 400, 'sawtooth', 0.015 * SETTINGS.vacuumVolume * 2); }
  function ding() { note(1047, 250, 'sine', 0.05); note(1568, 350, 'sine', 0.04, 120); }
  function sleighBells() {
    for (var i = 0; i < 6; i++) note(1568 + (i % 2) * 300, 90, 'triangle', 0.04, i * 160);
  }

  // ------------------------------------------------------------ helpers
  function part() { return SETTINGS.townParts[state.townPart]; }
  function tool() { return SETTINGS.tools[state.toolLevel]; }
  function target() {
    var t = part().target;
    if (state.campaignsCompleted > 0) t = Math.round(t * Math.pow(SETTINGS.harderMultiplier, state.campaignsCompleted));
    return t;
  }
  function clearRate() {
    var rate = tool().rate + SETTINGS.autoElfRate;
    state.elves.forEach(function () { rate += SETTINGS.elfRate; });
    if (Date.now() < state.boostUntil) rate *= SETTINGS.likeBoostValue;
    return rate;
  }
  function isFrozen() { return Date.now() < state.frozenUntil; }
  function addSnow(n, reason) {
    state.snowCleared += n;
    state.cocoa += n * SETTINGS.cocoaPerSnow;
    if (reason === 'sleigh' || reason === 'burst') {
      // instant clears do not brew cocoa twice — handled by caller via addSnow only
    }
    if (state.snowCleared >= target()) completePart();
    render();
    save();
  }
  function completePart() {
    state.snowCleared = 0;
    state.partsCleared++;
    TikLive.audio.fanfare();
    ding();
    if (state.townPart >= SETTINGS.townParts.length - 1) {
      state.campaignWon = true;
      state.campaignsCompleted++;
      showOverlay('🏆', 'ALL SIX PARTS CLEARED!',
        'The whole town is snow-free and the cocoa is flowing! Campaigns completed: ' + state.campaignsCompleted +
        (SETTINGS.campaignRestart === 'harder' ? ' — starting over with harder snowfall!' : ' — endless mode continues!'));
      feed.push({ viewer: null, text: '🏆 CAMPAIGN WIN — all six parts of town cleared!' });
      if (SETTINGS.campaignRestart === 'harder') {
        state.townPart = 0;
        state.campaignWon = false;
        statusEl.textContent = 'New campaign — snowfall is harder now!';
      }
    } else {
      state.townPart++;
      statusEl.textContent = '🎉 ' + SETTINGS.townParts[state.townPart - 1].name + ' cleared! Now: ' + part().name;
      feed.push({ viewer: null, text: '🎉 Town part cleared! Next up: ' + part().name + ' (target ' + target() + ' snow).' });
    }
    render();
    save();
  }
  function showOverlay(emoji, title, sub) {
    document.getElementById('sr-overlay-emoji').textContent = emoji;
    document.getElementById('sr-overlay-title').textContent = title;
    document.getElementById('sr-overlay-sub').textContent = sub;
    overlayEl.classList.remove('hidden');
    setTimeout(function () { overlayEl.classList.add('hidden'); }, 5000);
  }
  function save() {
    store.save({
      townPart: state.townPart, snowCleared: Math.floor(state.snowCleared),
      cocoa: Math.floor(state.cocoa), toolLevel: state.toolLevel,
      partsCleared: state.partsCleared, campaignsCompleted: state.campaignsCompleted
    });
  }

  // ------------------------------------------------------------ rendering
  function render() {
    var t = target();
    snowEl.textContent = '❄️ ' + Math.floor(state.snowCleared) + ' / ' + t + ' snow';
    cocoaEl.textContent = '☕ ' + Math.floor(state.cocoa) + ' cocoa';
    toolEl.textContent = (state.toolLevel === 0 ? '🧹 ' : '🚛 ') + tool().name + ' Lv ' + (state.toolLevel + 1);
    partEl.textContent = '📍 ' + part().name + ' (' + (state.townPart + 1) + ' / ' + SETTINGS.townParts.length + ')';
    progressFillEl.style.width = Math.min(100, (state.snowCleared / t) * 100) + '%';
    mapEl.innerHTML = SETTINGS.townParts.map(function (p, i) {
      var cls = 'sr-node' + (i < state.townPart ? ' done' : '') + (i === state.townPart ? ' current' : '');
      return '<span class="' + cls + '">' + (i + 1) + ' ' + p.name + '</span>';
    }).join('<span class="sr-node-arrow">→</span>');
    var remaining = Math.max(0, t - state.snowCleared);
    snowfieldEl.textContent = '❄️'.repeat(Math.min(40, Math.ceil(remaining / 5)));
    helpersEl.innerHTML = state.elves.map(function (e) {
      return '<span class="sr-elf">🧝 ' + TikLive.escapeHtml(e.name) + '</span>';
    }).join('');
    frozenEl.classList.toggle('hidden', !isFrozen());
    var boostLeft = Math.max(0, state.boostUntil - Date.now());
    boostStateEl.textContent = boostLeft > 0 ? 'ON x' + SETTINGS.likeBoostValue + ' (' + Math.ceil(boostLeft / 1000) + 's)' : 'off';
    boostFillEl.style.width = boostLeft > 0 ? Math.min(100, (boostLeft / SETTINGS.likeBoostDurationMs) * 100) + '%' : '0%';
    tickerEl.textContent = '📣 Town ticker: ' + state.ticker;
    var next = SETTINGS.tools[state.toolLevel + 1];
    if (next) {
      upgradeBtn.textContent = '⬆️ BUY ' + next.name.toUpperCase() + ' — ' + next.cost + ' cocoa (have ' + Math.floor(state.cocoa) + ')';
    } else {
      upgradeBtn.textContent = '🏆 MAX TOOL — Giant Vacuum Truck!';
    }
    if (!isFrozen() && state.snowCleared < t) {
      statusEl.textContent = 'Vacuuming ' + part().name + '… ' + Math.floor(clearRate()) + ' snow/sec — ' + Math.ceil(remaining) + ' to go';
    }
  }

  // ------------------------------------------------------------ gifts: elves / sleigh / hazards
  function sendElves(viewer) {
    if (state.elves.length >= SETTINGS.maxElves) {
      feed.push({ viewer: viewer, text: 'sent elves — the crew is already full (max ' + SETTINGS.maxElves + ')!' });
      return;
    }
    state.elvesSent++;
    state.elves.push({ name: viewer.name, until: Date.now() + SETTINGS.elfDurationMs });
    feed.push({ viewer: viewer, text: '🧝 sent ELVES! They shovel alongside you for ' + (SETTINGS.elfDurationMs / 1000) + 's.' });
    TikLive.audio.pop();
    render();
    save();
  }
  function sendSleigh(viewer) {
    state.sleighsSent++;
    var cleared = Math.min(SETTINGS.sleighClear, target() - state.snowCleared);
    document.getElementById('sr-sleigh-name').textContent = '— ' + viewer.name + '’s sleigh!';
    sleighFlyEl.classList.remove('hidden');
    setTimeout(function () { sleighFlyEl.classList.add('hidden'); }, 3000);
    sleighBells();
    feed.push({ viewer: viewer, text: '🦌 sent a REINDEER SLEIGH — it sweeps ' + Math.floor(cleared) + ' snow at once!' });
    if (cleared > 0) addSnow(cleared, 'sleigh');
    render();
    save();
  }
  function applyHazard(viewer) {
    if (!cooldowns.check('hazard:global', SETTINGS.hazardGlobalCooldownMs)) {
      state.hazardsBlocked++;
      feed.push({ viewer: viewer, text: 'tried a hazard — too soon after the last one, the town is safe for now.' });
      render();
      return;
    }
    var type = SETTINGS.hazardTypes[state.hazardIdx % SETTINGS.hazardTypes.length];
    state.hazardIdx++;
    if (!cooldowns.check('hazard:' + type, SETTINGS.hazardCooldownMs)) {
      state.hazardsBlocked++;
      feed.push({ viewer: viewer, text: 'tried a ' + type + ' hazard — rate-limited, the town is safe for now.' });
      render();
      return;
    }
    state.hazardsApplied++;
    if (type === 'snowfall') {
      state.snowCleared = Math.max(0, state.snowCleared - SETTINGS.snowfallAmount);
      state.ticker = viewer.name + ' called a snowfall burst! +' + SETTINGS.snowfallAmount + ' snow back on the streets.';
      feed.push({ viewer: viewer, text: '🌨️ SNOWFALL BURST! +' + SETTINGS.snowfallAmount + ' snow falls back on ' + part().name + '.' });
    } else if (type === 'snowdrift') {
      state.snowCleared = Math.max(0, state.snowCleared - SETTINGS.snowdriftAmount);
      state.ticker = viewer.name + ' dumped a snowdrift! +' + SETTINGS.snowdriftAmount + ' snow to clear.';
      feed.push({ viewer: viewer, text: '⛄ SNOWDRIFT! A big pile lands — +' + SETTINGS.snowdriftAmount + ' snow to clear.' });
    } else {
      state.frozenUntil = Date.now() + SETTINGS.frozenDurationMs;
      state.ticker = viewer.name + ' froze the vacuum! No clearing for ' + (SETTINGS.frozenDurationMs / 1000) + 's.';
      feed.push({ viewer: viewer, text: '🧊 FROZEN VACUUM! Clearing pauses for ' + (SETTINGS.frozenDurationMs / 1000) + 's.' });
      TikLive.audio.sad();
    }
    render();
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier;
    if (tier === SETTINGS.sleighTier) { sendSleigh(ev.viewer); return; }
    if (tier === SETTINGS.hazardTier) { applyHazard(ev.viewer); return; }
    // Remaining tier (small by default): elves, or hazard if flipped.
    if (SETTINGS.smallTierRole === 'hazard') applyHazard(ev.viewer);
    else sendElves(ev.viewer);
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    state.ticker = ev.viewer.name + ': “' + ev.text + '”';
    feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
    render();
    save();
  });
  TikLive.on('follow', function (ev) {
    state.cocoa += SETTINGS.followCocoaBonus;
    feed.push({ viewer: ev.viewer, text: '🎉 new follower — +' + SETTINGS.followCocoaBonus + ' cocoa bonus!' });
    TikLive.audio.chaChing();
    render();
    save();
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — the whole town is watching!' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the snow rush — grab a vacuum! ❄️' });
  });

  // ------------------------------------------------------------ controls + loop
  document.getElementById('sr-vacuum-btn').addEventListener('click', function () {
    if (isFrozen()) { statusEl.textContent = '🧊 Vacuum is frozen — wait for the thaw!'; return; }
    addSnow(SETTINGS.vacuumBurstAmount, 'burst');
    hum();
    statusEl.textContent = '🌀 VACUUM BURST! +' + SETTINGS.vacuumBurstAmount + ' snow!';
  });
  upgradeBtn.addEventListener('click', function () {
    var next = SETTINGS.tools[state.toolLevel + 1];
    if (!next) return;
    if (state.cocoa < next.cost) {
      statusEl.textContent = '☕ Not enough cocoa for the ' + next.name + ' (' + next.cost + ' needed).';
      return;
    }
    state.cocoa -= next.cost;
    state.toolLevel++;
    TikLive.audio.chaChing();
    statusEl.textContent = '⬆️ Upgraded to the ' + next.name + '! Clear rate now ' + next.rate + ' snow/sec.';
    feed.push({ viewer: null, text: '⬆️ Tool upgraded to ' + next.name + '!' });
    render();
    save();
  });
  document.getElementById('sr-overlay').addEventListener('click', function () {
    overlayEl.classList.add('hidden');
  });

  setInterval(function () {
    if (!TikLive.isConnected()) return; // progress persists across a short disconnect
    var now = Date.now();
    state.elves = state.elves.filter(function (e) { return e.until > now; });
    if (!isFrozen()) {
      // Vacuum runs continuously: rate per second, ticked once per second.
      addSnow(clearRate(), 'auto');
      if (Math.random() < 0.3) hum();
    }
    render();
  }, 1000);

  // ------------------------------------------------------------ boot
  var saved = store.load(10 * 60 * 1000);
  if (saved) {
    state.townPart = Math.min(saved.townPart || 0, SETTINGS.townParts.length - 1);
    state.snowCleared = saved.snowCleared || 0;
    state.cocoa = saved.cocoa || 0;
    state.toolLevel = Math.min(saved.toolLevel || 0, SETTINGS.tools.length - 1);
    state.partsCleared = saved.partsCleared || 0;
    state.campaignsCompleted = saved.campaignsCompleted || 0;
  }
  render();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'vacuum all the snow!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 60 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'hot cocoa for everyone!' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, townPart: state.townPart + 1, townPartName: part().name,
        snowCleared: Math.floor(state.snowCleared), snowTarget: target(),
        cocoa: Math.floor(state.cocoa), toolLevel: state.toolLevel + 1, toolName: tool().name,
        clearRate: Math.round(clearRate() * 10) / 10, elvesActive: state.elves.length,
        boostActive: Date.now() < state.boostUntil, frozen: isFrozen(),
        partsCleared: state.partsCleared, campaignWon: state.campaignWon,
        campaignsCompleted: state.campaignsCompleted, sleighsSent: state.sleighsSent,
        elvesSent: state.elvesSent, hazardsApplied: state.hazardsApplied,
        hazardsBlocked: state.hazardsBlocked, totalLikes: state.totalLikes,
        totalGifts: state.totalGifts, totalComments: state.totalComments
      };
    },
    reset: function () {
      state.townPart = 0;
      state.snowCleared = 0;
      state.cocoa = 0;
      state.toolLevel = 0;
      state.elves = [];
      state.boostUntil = 0;
      state.frozenUntil = 0;
      state.hazardIdx = 0;
      state.partsCleared = 0;
      state.campaignWon = false;
      state.campaignsCompleted = 0;
      state.sleighsSent = 0;
      state.elvesSent = 0;
      state.hazardsApplied = 0;
      state.hazardsBlocked = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.lastHazardAt = {};
      state.ticker = 'Welcome to Snow Rush — vacuum the snow!';
      sleighFlyEl.classList.add('hidden');
      overlayEl.classList.add('hidden');
      statusEl.textContent = 'Vacuuming the snow…';
      store.clear();
      render();
    }
  });
})();
