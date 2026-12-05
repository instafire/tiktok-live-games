/* Diamond Cave — first-person diamond vacuum: chat vacuums a mountain of
   diamonds down to 0. Gifts help or sabotage. One gift tier carries both a
   help job and a sabotage job, so each tier ALTERNATES between them (see
   README): small = helper drone / crystal shower, medium = giant bucket /
   power cut, large = diamond tornado / avalanche. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '015-diamond-cave',
    startDiamonds: 100000,       // starting mountain; ?diamonds=N overrides at boot
    maxMountain: 1000000,        // mountains never grow past 1,000,000
    mountainGrowth: 1.5,         // each new mountain is 1.5x the last (capped above)
    baseVacuumPerSec: 2,         // slow auto-vacuum so an empty room still progresses
    likeSuction: 1,              // each like = +1 suction for 0.5s
    likeSuctionWindowMs: 500,
    droneDurationMs: 20000,      // helper drone works for 20s
    droneRate: 50,               // diamonds/sec per drone
    bucketChunk: 5000,           // giant bucket scoops this many at once
    tornadoDurationMs: 15000,    // diamond tornado works for 15s
    tornadoRate: 300,            // diamonds/sec while the tornado spins
    crystalShowerAdd: 2000,      // crystal shower adds this many back
    avalancheAdd: 20000,         // avalanche adds this many back
    powerCutSeconds: 8,          // power cut: vacuum + helpers pause for 8s
    commentCooldownMs: 30000,    // 1 named diamond per viewer per 30s
    commentAdd: 1,               // named diamond adds 1 back to the pile
    shareVacuum: 25,             // share vacuums this many instantly
    autoBuy: false,              // streamer (or auto-buy) spends banked diamonds
    winDelayMs: 10000,           // win screen length before the next mountain
    persistMs: 5 * 60 * 1000,    // persist counter / banked / shop 5 min across reloads
    vacuums: [ // shop ladder: six vacuums, sequential, prices as settings
      { name: 'Hand Scoop', price: 0, rate: 2 },
      { name: 'Shop Vac', price: 500, rate: 10 },
      { name: 'Turbo Vac', price: 2000, rate: 25 },
      { name: 'Industrial Vac', price: 8000, rate: 60 },
      { name: 'Plasma Vac', price: 25000, rate: 150 },
      { name: 'Quantum Vac', price: 80000, rate: 400 }
    ],
    upgrades: [ // six upgrades, sequential, each multiplies suction
      { name: 'Wider Hose', price: 300, mult: 1.25 },
      { name: 'Diamond Polish', price: 1200, mult: 1.25 },
      { name: 'Suction Boost', price: 5000, mult: 1.5 },
      { name: 'Heat Lamp', price: 15000, mult: 1.5 },
      { name: 'Magnet Coil', price: 40000, mult: 2 },
      { name: 'Infinity Core', price: 120000, mult: 2 }
    ]
  };

  // ?diamonds=N overrides the starting mountain size at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var diamondsOverride = parseInt(params.get('diamonds') || '', 10);

  // ------------------------------------------------------------ state
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(SETTINGS.persistMs) || {};
  var feed = TikLive.feed(4);
  var progress = TikLive.progressBar('⛏️ MOUNTAIN CLEARED');

  function mountainSize(n) {
    if (n <= 1) return isNaN(diamondsOverride) ? SETTINGS.startDiamonds : diamondsOverride;
    return Math.min(SETTINGS.maxMountain, Math.round(mountainSize(n - 1) * SETTINGS.mountainGrowth));
  }

  var state = {
    remaining: isNaN(diamondsOverride) ? (saved.remaining != null ? saved.remaining : SETTINGS.startDiamonds) : diamondsOverride,
    mountainTotal: isNaN(diamondsOverride) ? (saved.mountainTotal || SETTINGS.startDiamonds) : diamondsOverride,
    mountain: saved.mountain || 1,
    phase: 'mining',             // 'mining' | 'won'
    wonAt: 0,
    banked: saved.banked || 0,
    vacuumIdx: saved.vacuumIdx || 0,
    upgradesOwned: saved.upgradesOwned || 0,
    autoBuy: SETTINGS.autoBuy,
    suctionPower: 0,             // like-driven extra suction (decays)
    suctionUntil: 0,
    drones: [],                  // {until}
    tornadoUntil: 0,
    powerCutUntil: 0,
    smallGiftCount: 0,           // alternates drone / crystal shower
    medGiftCount: 0,             // alternates bucket / power cut
    largeGiftCount: 0,           // alternates tornado / avalanche
    helpers: {},                 // name -> diamonds vacuumed
    saboteurs: {},               // name -> diamonds added back
    namedDiamonds: [],           // {name} dropped into the pile
    namedCooldowns: {},
    events: 0,
    wins: saved.wins || 0,
    vacuumedTotal: 0
  };

  var canvas = document.getElementById('dc-scene');
  var ctx = canvas.getContext('2d');
  var remainingEl = document.getElementById('dc-remaining');
  var bankedEl = document.getElementById('dc-banked');
  var rateEl = document.getElementById('dc-rate');
  var mountainEl = document.getElementById('dc-mountain');
  var powerEl = document.getElementById('dc-power');
  var shopEl = document.getElementById('dc-shop');
  var helpersEl = document.getElementById('dc-helpers');
  var saboteursEl = document.getElementById('dc-saboteurs');
  var winEl = document.getElementById('dc-win');
  var autobuyBtn = document.getElementById('dc-autobuy');
  document.getElementById('dc-progress').appendChild(progress.root);
  document.getElementById('dc-feed').appendChild(feed.root);

  var particles = [];  // flying diamonds {x,y,vx,vy,r,spin}
  var rainDiamonds = []; // shower / avalanche rain
  var sparkles = [];   // follow sparkle bursts
  var lastTick = Date.now();
  var lastSave = 0;
  var clinkAt = 0;
  var miningClock = 0;
  var nozzleX = 540;
  var motion = matchMedia('(prefers-reduced-motion: reduce)');
  var shopReady = '';
  var fx = { bucketAt: 0 }; // presentation-only animation clock
  // ---- pass-2 juice state (presentation only; mechanics untouched)
  var dcFloaters = [], dcParts = [], dcShakeUntil = 0, dcShakeMag = 0;
  var dcCombo = 0, dcBestCombo = 0, dcLastHelpAt = 0, dcLastEventAt = Date.now(), dcEventCount = 0;
  var dcRemainShown = null, dcBankShown = null, dcTensionKey = '', dcCtaText = '';
  var dcPrevHelpOrder = [], dcPrevSabOrder = [], dcAnticipateUntil = 0;
  var dcMoodOverride = '', dcMoodUntil = 0, dcLookX = 540;
  var dcCalloutEl = document.getElementById('dc-callout');
  var dcComboEl = document.getElementById('dc-combo');
  var dcCtaEl = document.getElementById('dc-cta');
  var dcCalloutTimer = null;
  function dcFloater(x, y, text, color, size) {
    dcFloaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 46, at: Date.now() });
    if (dcFloaters.length > 12) dcFloaters.shift();
  }
  function dcBurst(x, y, n, colors, power) {
    if (motion.matches) return;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.2832, sp = (90 + Math.random() * 300) * (power || 1);
      dcParts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 190, life: 0, ttl: .75 + Math.random() * .8,
        size: 5 + Math.random() * 10, color: colors[i % colors.length], rot: Math.random() * 6.28, vr: (Math.random() - .5) * 10 });
    }
    if (dcParts.length > 220) dcParts.splice(0, dcParts.length - 220);
  }
  function dcShake(mag, ms) { if (!motion.matches) { dcShakeMag = mag; dcShakeUntil = Date.now() + ms; } }
  function dcCallout(text, bad, ms) {
    dcCalloutEl.textContent = text;
    dcCalloutEl.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(dcCalloutTimer);
    dcCalloutTimer = setTimeout(function () { dcCalloutEl.className = 'hidden'; }, ms || 2400);
  }
  function dcComboBump() {
    var now = Date.now();
    if (now - dcLastHelpAt > 9000) dcCombo = 0;
    dcLastHelpAt = now; dcCombo++; dcBestCombo = Math.max(dcBestCombo, dcCombo);
    if (dcCombo >= 3) {
      dcComboEl.textContent = '💎 GEM RUSH x' + dcCombo;
      dcComboEl.className = 'show';
      dcFloater(540, 190, '💎 GEM RUSH x' + dcCombo + '!', '#fde047', 50);
      TikLive.audio.beep(620 + dcCombo * 70, 90);
    }
  }
  function dcComboBreak() {
    if (dcCombo >= 3) dcFloater(540, 205, '💔 gem rush broken!', '#fca5a5', 42);
    dcCombo = 0; dcComboEl.className = 'hidden';
  }
  function dcNoteEvent() { dcLastEventAt = Date.now(); dcEventCount++; }
  function dcTotal(map) { return Object.keys(map).reduce(function (s, k) { return s + map[k]; }, 0); }
  function dcNextJobs() {
    return {
      small: state.smallGiftCount % 2 === 0 ? '🤖 drone' : '😈 crystal shower',
      medium: state.medGiftCount % 2 === 0 ? '🪣 bucket −5,000' : '😈 power cut',
      large: state.largeGiftCount % 2 === 0 ? '🌪️ tornado' : '😈 avalanche'
    };
  }
  var dcMuteBtn = document.getElementById('dc-mute');
  function dcSyncMute() { dcMuteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  dcMuteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); dcSyncMute(); });
  dcSyncMute();

  // ------------------------------------------------------------ helpers
  function isPowerCut() { return Date.now() < state.powerCutUntil; }
  function isTornado() { return Date.now() < state.tornadoUntil; }
  function activeDrones() { return state.drones.filter(function (d) { return Date.now() < d.until; }); }
  function upgradeMult() {
    var m = 1;
    for (var i = 0; i < state.upgradesOwned; i++) m *= SETTINGS.upgrades[i].mult;
    return m;
  }
  function vacuumRate() {
    if (state.phase !== 'mining' || isPowerCut()) return 0;
    var likeBoost = Date.now() < state.suctionUntil ? state.suctionPower : 0;
    return SETTINGS.vacuums[state.vacuumIdx].rate * upgradeMult() + likeBoost +
      activeDrones().length * SETTINGS.droneRate + (isTornado() ? SETTINGS.tornadoRate : 0);
  }
  function addDiamonds(n, viewer) {
    // avalanche / shower at the starting total: cap at the mountain's starting size
    var before = state.remaining;
    state.remaining = Math.min(state.mountainTotal, state.remaining + n);
    var added = state.remaining - before;
    if (viewer && added > 0) state.saboteurs[viewer.name] = (state.saboteurs[viewer.name] || 0) + added;
    renderStrips();
    return Math.round(added);
  }
  function vacuumDiamonds(n, viewer) {
    if (state.phase !== 'mining') return;
    var before = state.remaining;
    state.remaining = Math.max(0, state.remaining - n);
    var got = before - state.remaining;
    state.banked += got;
    state.vacuumedTotal += got;
    if (viewer) state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + got;
    spawnDiamonds(Math.min(14, Math.ceil(got)));
    renderStrips();
    if (state.remaining <= 0) winMountain();
  }
  function spawnDiamonds(n) {
    if (motion.matches) return;
    for (var i = 0; i < n; i++) {
      particles.push({
        x: 245 + Math.random() * 590, y: 620 + Math.random() * 170,
        born: miningClock, time: .64 + Math.random() * .65,
        r: 10 + Math.random() * 9, spin: Math.random() * Math.PI
      });
    }
    if (particles.length > 96) particles.splice(0, particles.length - 96);
  }
  function doDrone(viewer) {
    state.drones.push({ name: viewer.name, bornAt: Date.now(), until: Math.max(Date.now(), state.powerCutUntil) + SETTINGS.droneDurationMs });
    dcFloater(360, 330, '🤖 ' + viewer.name + ' drone!', '#bae6fd', 44);
    dcBurst(360, 360, 24, ['#7dd3fc', '#fde047', '#ffffff'], 1);
    dcComboBump(); dcCallout('🤖 HELPER DRONE DEPLOYED!');
    feed.push({ viewer: viewer, text: '🤖 HELPER DRONE! Vacuuming on its own for ' + (SETTINGS.droneDurationMs / 1000) + 's!' });
    TikLive.audio.pop();
  }
  function doCrystalShower(viewer) {
    var added = addDiamonds(SETTINGS.crystalShowerAdd, viewer);
    for (var i = 0; i < 16; i++) rainDiamonds.push({ x: Math.random() * 1080, y: -20 - Math.random() * 200, vy: 320 + Math.random() * 220, r: 12 + Math.random() * 8 });
    feed.push({ viewer: viewer, text: '😈 CRYSTAL SHOWER! +' + TikLive.fmtNum(added) + ' diamonds back!' });
    dcFloater(540, 300, '+' + TikLive.fmtNum(added) + ' CRYSTALS!', '#f0abfc', 54);
    dcBurst(540, 420, 34, ['#e879f9', '#7dd3fc', '#ffffff'], 1.2);
    dcShake(7, 420); dcComboBreak(); dcMoodOverride = 'worried'; dcMoodUntil = Date.now() + 1800;
    dcCallout('😈 CRYSTAL SHOWER — PILE GROWS!', true);
    TikLive.audio.sad();
  }
  function doBucket(viewer) {
    fx.bucketAt = Date.now();
    vacuumDiamonds(SETTINGS.bucketChunk, viewer);
    feed.push({ viewer: viewer, text: '🪣 GIANT BUCKET! Scooped ' + TikLive.fmtNum(SETTINGS.bucketChunk) + ' diamonds at once!' });
    dcFloater(640, 430, '−' + TikLive.fmtNum(SETTINGS.bucketChunk) + ' SCOOPED!', '#fde047', 58);
    dcBurst(640, 560, 42, ['#fde047', '#7dd3fc', '#ffffff'], 1.35);
    dcShake(6, 380); dcComboBump(); dcCallout('🪣 GIANT BUCKET SCOOP!');
    TikLive.audio.chaChing();
  }
  function doPowerCut(viewer) {
    var now = Date.now();
    var until = now + SETTINGS.powerCutSeconds * 1000;
    var cutMs = Math.max(0, until - Math.max(now, state.powerCutUntil));
    state.powerCutUntil = until;
    // helpers pause and resume after: freeze drone + tornado timers for the cut
    state.drones.forEach(function (d) { d.until += cutMs; });
    if (isTornado()) state.tornadoUntil += cutMs;
    feed.push({ viewer: viewer, text: '😈 POWER CUT! Lights and vacuum dead for ' + SETTINGS.powerCutSeconds + 's!' });
    dcFloater(540, 650, '🔌 POWER CUT!', '#fca5a5', 54);
    dcBurst(900, 640, 30, ['#f87171', '#fde047', '#ffffff'], 1.1);
    dcShake(11, 650); dcComboBreak(); // canvas + HUD already carry the power-cut banner
    TikLive.audio.thud();
  }
  function doTornado(viewer) {
    state.tornadoUntil = Math.max(Date.now(), state.powerCutUntil) + SETTINGS.tornadoDurationMs;
    feed.push({ viewer: viewer, text: '🌪️ DIAMOND TORNADO! Huge vacuum for ' + (SETTINGS.tornadoDurationMs / 1000) + 's!' });
    dcFloater(540, 280, '🌪️ TORNADO!', '#bae6fd', 62);
    dcBurst(540, 520, 52, ['#7dd3fc', '#e0f2fe', '#fde047'], 1.6);
    dcShake(8, 520); dcComboBump(); dcCallout('🌪️ DIAMOND TORNADO!');
    TikLive.audio.fanfare();
  }
  function doAvalanche(viewer) {
    var added = addDiamonds(SETTINGS.avalancheAdd, viewer);
    for (var i = 0; i < 24; i++) rainDiamonds.push({ x: Math.random() * 1080, y: -20 - Math.random() * 300, vy: 380 + Math.random() * 260, r: 14 + Math.random() * 10 });
    feed.push({ viewer: viewer, text: '😈 AVALANCHE! +' + TikLive.fmtNum(added) + ' diamonds buried the cave!' });
    dcFloater(540, 300, '+' + TikLive.fmtNum(added) + ' AVALANCHE!', '#fca5a5', 60);
    dcBurst(540, 500, 64, ['#fca5a5', '#e7e5e4', '#7dd3fc'], 1.8);
    dcShake(16, 850); dcComboBreak(); dcMoodOverride = 'worried'; dcMoodUntil = Date.now() + 2400;
    dcCallout('😈 AVALANCHE — MOUNTAIN BURIED!', true, 3000);
    TikLive.audio.thud();
  }
  function topList(map, n) {
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, n)
      .map(function (k) { return k + ' (' + TikLive.fmtNum(map[k]) + ')'; }).join('  •  ') || '';
  }
  function renderStrips() {
    function chips(el, map, prev) {
      var top = Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 4);
      el.innerHTML = '';
      top.forEach(function (n, idx) {
        var prevIdx = prev.indexOf(n);
        var chip = TikLive.el('span', 'dc-chip' + (prevIdx > idx ? ' dc-rankup' : ''));
        chip.innerHTML = TikLive.avatarHTML(TikLive.viewerFrom(n), 36) + ' ' + TikLive.escapeHtml(n) + ' ' + TikLive.fmtNum(Math.round(map[n]));
        el.appendChild(chip);
      });
      if (!top.length) el.innerHTML = '<span style="color:#a1805a;font-size:24px">—</span>';
      return top;
    }
    dcPrevHelpOrder = chips(helpersEl, state.helpers, dcPrevHelpOrder);
    dcPrevSabOrder = chips(saboteursEl, state.saboteurs, dcPrevSabOrder);
  }

  // ------------------------------------------------------------ shop
  function nextVacuum() { return state.vacuumIdx + 1 < SETTINGS.vacuums.length ? SETTINGS.vacuums[state.vacuumIdx + 1] : null; }
  function nextUpgrade() { return state.upgradesOwned < SETTINGS.upgrades.length ? SETTINGS.upgrades[state.upgradesOwned] : null; }
  function tryBuy(kind) {
    if (kind === 'vacuum') {
      var v = nextVacuum();
      if (!v || state.banked < v.price) return false;
      state.banked -= v.price;
      state.vacuumIdx++;
      feed.push({ viewer: { name: 'Shop' }, text: '🛒 Bought ' + v.name + '! Suction up to ' + SETTINGS.vacuums[state.vacuumIdx].rate + '/s' });
      dcFloater(900, 560, '🛒 ' + v.name + '!', '#fde047', 48);
      dcBurst(900, 620, 36, ['#fde047', '#7dd3fc', '#ffffff'], 1.25);
      dcCallout('🛒 NEW VACUUM: ' + v.name.toUpperCase() + '!');
      shopEl.classList.remove('dc-shop-pop'); void shopEl.offsetWidth; shopEl.classList.add('dc-shop-pop');
      TikLive.audio.chaChing();
      renderShop();
      return true;
    }
    var u = nextUpgrade();
    if (!u || state.banked < u.price) return false;
    state.banked -= u.price;
    state.upgradesOwned++;
    feed.push({ viewer: { name: 'Shop' }, text: '🛒 Bought ' + u.name + '! Suction x' + u.mult });
    dcFloater(900, 560, '⬆️ ' + u.name + ' x' + u.mult + '!', '#bbf7d0', 46);
    dcBurst(900, 620, 32, ['#86efac', '#fde047', '#ffffff'], 1.2);
    dcCallout('⬆️ UPGRADE: ' + u.name.toUpperCase() + '!');
    shopEl.classList.remove('dc-shop-pop'); void shopEl.offsetWidth; shopEl.classList.add('dc-shop-pop');
    TikLive.audio.chaChing();
    renderShop();
    return true;
  }
  function currentShopReady() {
    var vac = nextVacuum(), upgrade = nextUpgrade();
    return String(!!vac && state.banked >= vac.price) + '/' + String(!!upgrade && state.banked >= upgrade.price);
  }
  function renderShop() {
    shopReady = currentShopReady();
    shopEl.innerHTML = '';
    var vRow = TikLive.el('div', 'dc-shop-row');
    vRow.innerHTML = '<span class="dc-shop-label">Vacuums</span>';
    SETTINGS.vacuums.forEach(function (v, i) {
      var owned = i < state.vacuumIdx;
      var current = i === state.vacuumIdx;
      var next = i === state.vacuumIdx + 1;
      var afford = next && state.banked >= v.price;
      var item = TikLive.el('button', 'dc-shop-item' + (current ? ' dc-current' : '') + (owned ? ' dc-owned' : '') + (next ? (afford ? ' dc-buyable' : ' dc-next') : ''));
      item.type = 'button';
      item.textContent = (current ? '▶ ' : owned ? '✓ ' : '') + v.name + ' — ' + v.rate + '/s' + (owned || current ? '' : ' • 💎' + TikLive.fmtNum(v.price));
      item.disabled = !next || !afford;
      if (next) item.addEventListener('click', function () { tryBuy('vacuum'); });
      vRow.appendChild(item);
    });
    var uRow = TikLive.el('div', 'dc-shop-row');
    uRow.innerHTML = '<span class="dc-shop-label">Upgrades</span>';
    SETTINGS.upgrades.forEach(function (u, i) {
      var owned = i < state.upgradesOwned;
      var next = i === state.upgradesOwned;
      var afford = next && state.banked >= u.price;
      var item = TikLive.el('button', 'dc-shop-item' + (owned ? ' dc-owned' : '') + (next ? (afford ? ' dc-buyable' : ' dc-next') : ''));
      item.type = 'button';
      item.textContent = (owned ? '✓ ' : '') + u.name + ' x' + u.mult + (owned ? '' : ' • 💎' + TikLive.fmtNum(u.price));
      item.disabled = !next || !afford;
      if (next) item.addEventListener('click', function () { tryBuy('upgrade'); });
      uRow.appendChild(item);
    });
    shopEl.appendChild(vRow);
    shopEl.appendChild(uRow);
    autobuyBtn.textContent = 'Auto-buy: ' + (state.autoBuy ? 'ON' : 'OFF');
  }
  autobuyBtn.addEventListener('click', function () {
    state.autoBuy = !state.autoBuy;
    renderShop();
  });

  // ------------------------------------------------------------ win / next mountain
  function winMountain() {
    state.phase = 'won';
    state.wonAt = Date.now();
    state.wins++;
    TikLive.audio.fanfare();
    document.getElementById('dc-win-sub').textContent = 'Mountain ' + state.mountain + ' cleared — ' + TikLive.fmtNum(state.vacuumedTotal) + ' diamonds vacuumed!';
    document.getElementById('dc-win-lists').innerHTML =
      '💪 Top helpers: ' + (topList(state.helpers, 3) || '—') + '<br>😈 Top saboteurs: ' + (topList(state.saboteurs, 3) || '—') +
      '<br>💎 Best gem rush: x' + dcBestCombo;
    dcBurst(540, 430, 90, ['#7dd3fc', '#fde047', '#f0abfc', '#86efac', '#ffffff'], 2);
    dcShake(10, 650); dcCallout('🏆 MOUNTAIN CLEARED!', false, 3600);
    dcFloater(540, 250, '💎💎💎', '#fde047', 76);
    winEl.classList.remove('hidden');
    store.save({ remaining: 0, mountainTotal: state.mountainTotal, mountain: state.mountain, banked: Math.round(state.banked), vacuumIdx: state.vacuumIdx, upgradesOwned: state.upgradesOwned, wins: state.wins });
  }
  function nextMountain() {
    state.mountain++;
    state.mountainTotal = mountainSize(state.mountain);
    state.remaining = state.mountainTotal;
    state.phase = 'mining';
    state.helpers = {};
    state.saboteurs = {};
    state.namedDiamonds = [];
    state.vacuumedTotal = 0;
    state.drones = [];
    state.tornadoUntil = 0;
    state.powerCutUntil = 0;
    winEl.classList.add('hidden');
    dcCombo = 0; dcBestCombo = 0; dcComboEl.className = 'hidden'; dcTensionKey = '';
    dcRemainShown = state.remaining;
    dcCallout('⛰️ MOUNTAIN ' + state.mountain + ' — ' + TikLive.fmtNum(state.mountainTotal) + ' DIAMONDS!');
    renderStrips();
    renderShop();
    store.save({ remaining: state.remaining, mountainTotal: state.mountainTotal, mountain: state.mountain, banked: Math.round(state.banked), vacuumIdx: state.vacuumIdx, upgradesOwned: state.upgradesOwned, wins: state.wins });
  }

  // ------------------------------------------------------------ tick + draw
  function tick() {
    var now = Date.now();
    var dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    if (!TikLive.isConnected()) { requestAnimationFrame(tick); return; } // freeze on disconnect

    if (state.phase === 'mining') {
      var rate = vacuumRate();
      if (rate > 0) {
        var got = Math.min(state.remaining, rate * dt);
        state.remaining = Math.max(0, state.remaining - got);
        state.banked += got;
        state.vacuumedTotal += got;
        if (Math.random() < rate * dt * 0.35) spawnDiamonds(1);
        if (now - clinkAt > 700 && particles.length) { clinkAt = now; TikLive.audio.beep(1800 + Math.random() * 600, 40); }
        if (state.remaining <= 0) winMountain();
      }
      if (state.autoBuy) { // auto-buy spends banked diamonds on the next kit
        while (tryBuy('vacuum')) { /* keep buying while affordable */ }
        while (tryBuy('upgrade')) { /* keep buying while affordable */ }
      }
    } else {
      document.getElementById('dc-win-note').textContent = 'Next mountain in ' + Math.max(0, Math.ceil((SETTINGS.winDelayMs - (now - state.wonAt)) / 1000)) + 's!';
      if (now - state.wonAt >= SETTINGS.winDelayMs) nextMountain();
    }
    state.drones = activeDrones();
    if (!isPowerCut()) {
      miningClock += dt;
      if (!motion.matches) nozzleX = 540 + Math.sin(miningClock * .91) * 192;
    }
    particles = particles.filter(function (p) { return miningClock - p.born < p.time; });
    rainDiamonds.forEach(function (c) { c.y += c.vy * dt; });
    rainDiamonds = rainDiamonds.filter(function (c) { return c.y < 940; });
    sparkles = sparkles.filter(function (s) { return now - s.at < 1200; });
    dcParts = dcParts.filter(function (p) {
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 760 * dt; p.rot += p.vr * dt;
      return p.life < p.ttl;
    });

    if (now - lastSave > 15000) {
      lastSave = now;
      store.save({ remaining: Math.round(state.remaining), mountainTotal: state.mountainTotal, mountain: state.mountain, banked: Math.round(state.banked), vacuumIdx: state.vacuumIdx, upgradesOwned: state.upgradesOwned, wins: state.wins });
    }
    updateHud();
    draw();
    requestAnimationFrame(tick);
  }

  function updateHud() {
    if (shopReady !== currentShopReady()) renderShop();
    if (dcRemainShown === null) dcRemainShown = state.remaining;
    if (dcBankShown === null) dcBankShown = state.banked;
    var dcRemainDiff = state.remaining - dcRemainShown;
    dcRemainShown += dcRemainDiff * 0.14;
    if (Math.abs(state.remaining - dcRemainShown) < 1) dcRemainShown = state.remaining;
    var dcBankDiff = state.banked - dcBankShown;
    dcBankShown += dcBankDiff * 0.14;
    if (Math.abs(state.banked - dcBankShown) < 1) dcBankShown = state.banked;
    remainingEl.textContent = TikLive.fmtNum(Math.ceil(dcRemainShown));
    remainingEl.classList.toggle('dc-pop', Math.abs(dcRemainDiff) > 900);
    bankedEl.textContent = '🏦 Banked: ' + TikLive.fmtNum(Math.floor(dcBankShown));
    bankedEl.classList.toggle('dc-pop', Math.abs(dcBankDiff) > 450);
    rateEl.textContent = 'Suction: ' + Math.round(vacuumRate() * 10) / 10 + '/s' + (Date.now() < state.suctionUntil ? ' ⚡+' + state.suctionPower : '');
    mountainEl.textContent = 'Mountain ' + state.mountain + ' (' + TikLive.fmtNum(state.mountainTotal) + ')';
    var done = state.mountainTotal > 0 ? (state.mountainTotal - state.remaining) / state.mountainTotal * 100 : 0;
    progress.set(state.mountainTotal - state.remaining, state.mountainTotal);
    progress.setValueText(Math.floor(done) + '% cleared');
    powerEl.textContent = isPowerCut()
      ? '🔌 POWER CUT ' + Math.ceil((state.powerCutUntil - Date.now()) / 1000) + 's — vacuum paused!'
      : (isTornado() ? '🌪️ TORNADO ' + Math.ceil((state.tornadoUntil - Date.now()) / 1000) + 's' : '') +
        (activeDrones().length ? ' 🤖 ' + activeDrones().length + ' drone' + (activeDrones().length > 1 ? 's' : '') + ' working' : '');
    // persistent prompt teaches the next job in every gift tier
    var dcJobs = dcNextJobs();
    var dcVac = nextVacuum(), dcUp = nextUpgrade();
    var dcBuyable = (dcVac && state.banked >= dcVac.price) ? dcVac.name : (dcUp && state.banked >= dcUp.price) ? dcUp.name : '';
    var dcNextCta = state.phase !== 'mining' ? '🏆 Mountain cleared — next mountain incoming!'
      : isPowerCut() ? '🔌 Power cut! Next medium gift = ' + dcJobs.medium + ' • ❤️ likes ready the suction'
      : state.remaining <= state.mountainTotal * 0.1 ? '🔥 Almost clear! ❤️ likes = suction • 🎁 next large = ' + dcJobs.large
      : dcBuyable ? '🛒 Banked enough for ' + dcBuyable + '! Buy it below • 🎁 next small = ' + dcJobs.small
      : '💬 Comment = YOUR diamond • ❤️ Likes = suction • 🎁 Small: ' + dcJobs.small + ' • Medium: ' + dcJobs.medium + ' • Large: ' + dcJobs.large;
    if (dcNextCta !== dcCtaText) { dcCtaText = dcNextCta; dcCtaEl.textContent = dcNextCta; }
    dcCtaEl.classList.toggle('dc-attract', Date.now() - dcLastEventAt > 18000 || dcEventCount === 0);
    var dcHelpTotal = dcTotal(state.helpers), dcSabTotal = dcTotal(state.saboteurs);
    var dcKey = state.phase !== 'mining' ? ''
      : state.remaining > 0 && state.remaining <= state.mountainTotal * 0.1 ? 'near'
      : dcHelpTotal > 1000 && dcSabTotal > 1000 && Math.abs(dcHelpTotal - dcSabTotal) <= Math.max(dcHelpTotal, dcSabTotal) * 0.15 ? 'close'
      : dcBuyable ? 'shop:' + dcBuyable : '';
    if (dcKey && dcKey !== dcTensionKey) {
      if (dcKey === 'near') dcCallout('🔥 MOUNTAIN ALMOST CLEAR — PUSH!');
      else if (dcKey === 'close') dcCallout('⚔️ HELPERS vs SABOTEURS — TOO CLOSE!');
      else dcCallout('🛒 ' + dcBuyable.toUpperCase() + ' AFFORDABLE!');
    }
    dcTensionKey = dcKey;
  }

  // ------------------------------------------------------------ drawing (presentation)
  function rnd(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function ellipse(x, y, rx, ry, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }
  var GEM_PALETTES = [
    ['#e0f2fe', '#7dd3fc', '#0284c7'], ['#fdf4ff', '#f0abfc', '#a21caf'],
    ['#fef9c3', '#fde047', '#ca8a04'], ['#ecfdf5', '#6ee7b7', '#059669'],
    ['#fff1f2', '#fda4af', '#e11d48']
  ];
  function drawGem(x, y, r, rot, pal) {
    var p = GEM_PALETTES[pal % GEM_PALETTES.length];
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    // pavilion
    ctx.fillStyle = p[1];
    ctx.beginPath(); ctx.moveTo(-r, -r * 0.25); ctx.lineTo(r, -r * 0.25); ctx.lineTo(0, r * 1.05); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p[2]; ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.moveTo(0, -r * 0.25); ctx.lineTo(r, -r * 0.25); ctx.lineTo(0, r * 1.05); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    // crown
    ctx.fillStyle = p[0];
    ctx.beginPath(); ctx.moveTo(-r, -r * 0.25); ctx.lineTo(-r * 0.55, -r * 0.85); ctx.lineTo(r * 0.55, -r * 0.85); ctx.lineTo(r, -r * 0.25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p[1]; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.moveTo(-r * 0.55, -r * 0.85); ctx.lineTo(r * 0.55, -r * 0.85); ctx.lineTo(r * 0.3, -r * 0.25); ctx.lineTo(-r * 0.3, -r * 0.25); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1.2, r * 0.07);
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.25); ctx.lineTo(r, -r * 0.25);
    ctx.moveTo(-r * 0.3, -r * 0.25); ctx.lineTo(0, r * 1.05); ctx.lineTo(r * 0.3, -r * 0.25);
    ctx.moveTo(-r * 0.55, -r * 0.85); ctx.lineTo(-r * 0.3, -r * 0.25);
    ctx.moveTo(r * 0.55, -r * 0.85); ctx.lineTo(r * 0.3, -r * 0.25);
    ctx.stroke();
    ellipse(-r * 0.32, -r * 0.55, r * 0.16, r * 0.09, 'rgba(255,255,255,.95)');
    ctx.restore();
  }
  function drawDiamond(x, y, r, rot) { drawGem(x, y, r, rot, 0); }
  function sparkle(x, y, r, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = '#fffbe6';
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
    ctx.restore();
  }
  function crystalShard(x, y, h, w, lean, pal) {
    var p = GEM_PALETTES[pal % GEM_PALETTES.length];
    ctx.save(); ctx.translate(x, y); ctx.rotate(lean);
    ctx.fillStyle = p[1];
    ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(-w * 0.55, -h * 0.72); ctx.lineTo(0, -h); ctx.lineTo(w * 0.55, -h * 0.72); ctx.lineTo(w, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p[0]; ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(-w * 0.55, -h * 0.72); ctx.lineTo(0, -h); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -h); ctx.lineTo(0, 0); ctx.stroke();
    ctx.restore();
  }
  function crystalCluster(x, y, s, seed) {
    var glow = ctx.createRadialGradient(x, y - 40 * s, 4, x, y - 40 * s, 130 * s);
    glow.addColorStop(0, 'rgba(125,211,252,.30)'); glow.addColorStop(1, 'rgba(125,211,252,0)');
    ctx.fillStyle = glow; ctx.fillRect(x - 140 * s, y - 180 * s, 280 * s, 200 * s);
    for (var i = 0; i < 6; i++) {
      var dx = (i - 2.5) * 26 * s, h = (58 + rnd(seed + i) * 95) * s;
      crystalShard(x + dx, y, h, 17 * s, (rnd(seed + i * 3) - 0.5) * 0.55, seed + i);
    }
    ellipse(x, y + 4, 92 * s, 15 * s, 'rgba(0,0,0,.35)');
  }
  function lantern(x, y, t, phase, on) {
    var swing = Math.sin(t * 1.4 + phase) * 0.10;
    ctx.save(); ctx.translate(x, y); ctx.rotate(swing);
    ctx.strokeStyle = '#1c1410'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 44); ctx.stroke();
    if (on) {
      var g = ctx.createRadialGradient(0, 78, 4, 0, 78, 150);
      g.addColorStop(0, 'rgba(253,224,71,.42)'); g.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = g; ctx.fillRect(-150, -70, 300, 300);
    }
    ctx.fillStyle = '#292524'; rr(-24, 40, 48, 14, 5); ctx.fill();
    ctx.fillStyle = on ? '#fde68a' : '#57534e'; rr(-19, 54, 38, 48, 8); ctx.fill();
    if (on) ellipse(0, 78, 10, 15, '#fff7cc');
    ctx.strokeStyle = '#292524'; ctx.lineWidth = 4; rr(-19, 54, 38, 48, 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-19, 66); ctx.lineTo(19, 66); ctx.moveTo(-19, 90); ctx.lineTo(19, 90); ctx.stroke();
    ctx.fillStyle = '#292524'; rr(-15, 102, 30, 10, 4); ctx.fill();
    ctx.restore();
  }
  function drawMiner(x, groundY, t, mood, lookX) {
    var bob = mood === 'proud' ? -Math.abs(Math.sin(t * 5.2)) * 18 : mood === 'sleepy' ? Math.sin(t * 1.1) * 2 : Math.sin(t * 2.1) * 4;
    var y = groundY + bob;
    ellipse(x, groundY + 8, 86, 15, 'rgba(0,0,0,.45)');
    ctx.save(); ctx.translate(x, y);
    // legs + boots
    ctx.fillStyle = '#1e3a5f';
    rr(-46, -108, 38, 92, 14); ctx.fill(); rr(10, -108, 38, 92, 14); ctx.fill();
    ctx.fillStyle = '#3b2314';
    rr(-56, -26, 54, 26, 10); ctx.fill(); rr(4, -26, 54, 26, 10); ctx.fill();
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(-56, -30, 54, 7); ctx.fillRect(4, -30, 54, 7);
    // torso: shirt + hi-vis vest + belt
    ctx.fillStyle = '#0f766e'; rr(-58, -218, 116, 122, 30); ctx.fill();
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.moveTo(-58, -210); ctx.lineTo(-14, -218); ctx.lineTo(-14, -100); ctx.lineTo(-58, -100); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(58, -210); ctx.lineTo(14, -218); ctx.lineTo(14, -100); ctx.lineTo(58, -100); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.fillRect(-58, -150, 44, 12); ctx.fillRect(14, -150, 44, 12);
    ctx.fillStyle = '#292524'; ctx.fillRect(-58, -112, 116, 18);
    ctx.fillStyle = '#fbbf24'; rr(-16, -110, 32, 14, 3); ctx.fill();
    ctx.fillStyle = '#fff7ed'; rr(20, -196, 34, 20, 4); ctx.fill();
    ctx.fillStyle = '#9a3412'; ctx.font = '900 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('CREW', 37, -182);
    // left arm holding pickaxe over shoulder (idle swing)
    var swing = mood === 'wow' ? Math.sin(t * 9) * 0.35 : Math.sin(t * 2.1) * 0.12;
    ctx.save(); ctx.translate(-52, -198); ctx.rotate(0.75 + swing);
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 30; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-34, 62); ctx.stroke();
    ellipse(-38, 68, 17, 17, '#f2b183');
    ctx.restore();
    ctx.save(); ctx.translate(-76, -128); ctx.rotate(-0.5 + swing);
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 34); ctx.lineTo(0, -78); ctx.stroke();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(-52, -92); ctx.quadraticCurveTo(0, -116, 56, -88); ctx.stroke();
    ctx.restore();
    // right arm: waves / points at pile, up when excited
    var armA = (mood === 'wow' || mood === 'proud') ? -2.5 + Math.sin(t * 10) * 0.3 : mood === 'worried' ? 0.5 : mood === 'sleepy' ? 0.25 : 0.95 + Math.sin(t * 2.1 + 1) * 0.14;
    ctx.save(); ctx.translate(52, -198); ctx.rotate(armA);
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 30; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(10, 72); ctx.stroke();
    ellipse(12, 80, 17, 17, '#f2b183');
    ctx.restore();
    // head
    var hy = -272;
    ellipse(-56, hy + 6, 13, 17, '#f2b183'); ellipse(56, hy + 6, 13, 17, '#f2b183');
    ellipse(0, hy, 57, 60, '#f7c59a');
    // hair sides + bun
    ctx.fillStyle = '#4a2c17';
    ctx.beginPath(); ctx.arc(0, hy - 18, 58, Math.PI * 1.02, Math.PI * 1.98); ctx.lineTo(52, hy + 34); ctx.lineTo(38, hy - 8); ctx.lineTo(-38, hy - 8); ctx.lineTo(-52, hy + 34); ctx.closePath(); ctx.fill();
    ellipse(52, hy - 52, 19, 19, '#4a2c17');
    // face
    var blink = mood === 'sleepy' ? (t % 2.8) < 0.62 : mood === 'proud' ? (t % 1.7) < 0.16 : (t % 3.4) < 0.12;
    var look = Math.max(-5, Math.min(5, (lookX - x) / 90));
    [-22, 22].forEach(function (ex) {
      if (blink) {
        ctx.strokeStyle = '#33241a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 10, hy + 2); ctx.lineTo(ex + 10, hy + 2); ctx.stroke();
      } else {
        ellipse(ex, hy, 12, mood === 'worried' ? 14 : 13, '#ffffff');
        ellipse(ex + look, hy + 2, 6.5, 7.5, '#33241a');
        ellipse(ex + look + 2, hy - 1, 2.2, 2.2, '#ffffff');
      }
    });
    ctx.strokeStyle = '#4a2c17'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    if (mood === 'worried') { ctx.moveTo(-34, hy - 26); ctx.lineTo(-12, hy - 18); ctx.moveTo(34, hy - 26); ctx.lineTo(12, hy - 18); }
    else if (mood === 'sleepy') { ctx.moveTo(-34, hy - 16); ctx.lineTo(-10, hy - 13); ctx.moveTo(10, hy - 13); ctx.lineTo(34, hy - 16); }
    else if (mood === 'proud') { ctx.moveTo(-34, hy - 30); ctx.quadraticCurveTo(-22, hy - 38, -10, hy - 30); ctx.moveTo(10, hy - 30); ctx.quadraticCurveTo(22, hy - 38, 34, hy - 30); }
    else { ctx.moveTo(-34, hy - 20); ctx.quadraticCurveTo(-22, hy - 27, -10, hy - 20); ctx.moveTo(10, hy - 20); ctx.quadraticCurveTo(22, hy - 27, 34, hy - 20); }
    ctx.stroke();
    ellipse(0, hy + 14, 6, 8, '#e89b6a');
    ellipse(-36, hy + 20, 11, 7, 'rgba(244,114,182,.55)'); ellipse(36, hy + 20, 11, 7, 'rgba(244,114,182,.55)');
    if (mood === 'sleepy') { ellipse(0, hy + 36, 10, 13, '#7c2d12'); ellipse(0, hy + 42, 6, 5, '#f472b6'); }
    else if (mood === 'wow' || mood === 'proud') { ellipse(0, hy + 34, 11, 14, '#7c2d12'); ellipse(0, hy + 40, 7, 6, '#f472b6'); }
    else if (mood === 'worried') {
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, hy + 46, 13, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else {
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, hy + 24, 17, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-11, hy + 30, 22, 7);
    }
    // helmet + lamp
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.arc(0, hy - 26, 62, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#eab308'; rr(-72, hy - 34, 144, 17, 8); ctx.fill();
    ctx.fillStyle = '#fef08a'; ctx.fillRect(-10, hy - 88, 20, 54);
    var lampOn = true;
    ellipse(0, hy - 48, 17, 17, '#292524');
    ellipse(0, hy - 48, 12, 12, lampOn ? '#fef9c3' : '#78716c');
    if (lampOn) ellipse(-3, hy - 52, 4, 4, '#ffffff');
    ctx.restore();
    if (mood === 'sleepy') {
      ctx.fillStyle = 'rgba(186,230,253,.92)'; ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Z', x + 76, y - 338 + Math.sin(t * 2) * 6);
      ctx.font = '900 46px system-ui, sans-serif';
      ctx.fillText('Z', x + 104, y - 382 + Math.sin(t * 2 + 1) * 7);
    }
    if (mood === 'proud') { sparkle(x - 78, y - 330, 15, .9); sparkle(x + 82, y - 292, 13, .8); }
    // lamp beam toward the pile
    ctx.save(); ctx.globalAlpha = mood === 'worried' ? 0.20 : 0.10;
    var beam = ctx.createLinearGradient(x, y - 320, 560, 640);
    beam.addColorStop(0, '#fde68a'); beam.addColorStop(1, 'rgba(253,230,138,0)');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(x + 8, y - 322); ctx.lineTo(610, 560); ctx.lineTo(700, 760); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function speechBubble(x, y, text) {
    ctx.save();
    ctx.font = '900 27px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 40;
    ctx.fillStyle = 'rgba(0,0,0,.35)'; rr(x - w / 2 + 4, y + 5, w, 52, 16); ctx.fill();
    ctx.fillStyle = '#fffbeb'; rr(x - w / 2, y, w, 52, 16); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 12, y + 50); ctx.lineTo(x + 14, y + 50); ctx.lineTo(x - 2, y + 74); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#78350f'; ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 36);
    ctx.restore();
  }
  function drawDrone(d, i, t, pileTopY) {
    var dx = 300 + i * 205 + Math.sin(t * 1.7 + i * 2) * 34;
    var dy = 396 + Math.cos(t * 2.3 + i) * 18;
    var dcAge = d.bornAt ? (Date.now() - d.bornAt) / 1000 : 1;
    var dcPop = dcAge < .45 ? .35 + (dcAge / .45) * .82 : 1 + Math.max(0, .17 - (dcAge - .45) * .35);
    ctx.save(); ctx.translate(dx, dy); ctx.scale(dcPop, dcPop); ctx.translate(-dx, -dy);
    // suction cone
    ctx.save(); ctx.globalAlpha = 0.13; ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.moveTo(dx - 16, dy + 34); ctx.lineTo(dx + 16, dy + 34);
    ctx.lineTo(dx + 74, pileTopY + 60); ctx.lineTo(dx - 54, pileTopY + 60); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(186,230,253,.55)'; ctx.lineWidth = 3; ctx.setLineDash([8, 14]);
    ctx.lineDashOffset = -t * 90;
    ctx.beginPath(); ctx.moveTo(dx, dy + 40); ctx.lineTo(dx + 12, pileTopY + 54); ctx.stroke();
    ctx.setLineDash([]);
    // rotors
    [-52, 52].forEach(function (ox) {
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(dx + Math.sign(ox) * 26, dy - 18); ctx.lineTo(dx + ox, dy - 34); ctx.stroke();
      ellipse(dx + ox, dy - 38, 42, 8, 'rgba(203,213,225,.45)');
      ctx.strokeStyle = 'rgba(241,245,249,.8)'; ctx.lineWidth = 4;
      var ra = t * 34 + i;
      ctx.beginPath();
      ctx.moveTo(dx + ox + Math.cos(ra) * 40, dy - 38 + Math.sin(ra) * 6);
      ctx.lineTo(dx + ox - Math.cos(ra) * 40, dy - 38 - Math.sin(ra) * 6); ctx.stroke();
      ellipse(dx + ox, dy - 38, 7, 7, '#f59e0b');
    });
    // body
    ellipse(dx, dy + 44, 40, 10, 'rgba(0,0,0,.3)');
    var bodyG = ctx.createLinearGradient(dx, dy - 34, dx, dy + 40);
    bodyG.addColorStop(0, '#fbbf24'); bodyG.addColorStop(1, '#d97706');
    ctx.fillStyle = bodyG; rr(dx - 46, dy - 34, 92, 76, 30); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; rr(dx - 46, dy - 34, 92, 76, 30); ctx.stroke();
    ctx.fillStyle = '#fef3c7'; rr(dx - 46, dy + 18, 92, 12, 6); ctx.fill();
    // visor face
    ctx.fillStyle = '#0f172a'; rr(dx - 34, dy - 24, 68, 42, 18); ctx.fill();
    var blink = ((t + i * 0.7) % 3.1) < 0.11;
    [-15, 15].forEach(function (ex) {
      if (blink) { ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(dx + ex - 7, dy - 4); ctx.lineTo(dx + ex + 7, dy - 4); ctx.stroke(); }
      else { var dcLook = Math.max(-3, Math.min(3, (540 - dx) / 170)); ellipse(dx + ex + dcLook, dy - 5, 7, isPowerCut() ? 11 : 9, isPowerCut() ? '#fca5a5' : '#67e8f9'); ellipse(dx + ex + dcLook + 2, dy - 8, 2.4, 2.4, '#ffffff'); }
    });
    ctx.strokeStyle = isPowerCut() ? '#fca5a5' : '#67e8f9'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    if (isPowerCut()) ctx.arc(dx, dy + 14, 8, Math.PI * 1.15, Math.PI * 1.85);
    else if (isTornado()) { ctx.arc(dx, dy + 7, 7, 0, Math.PI * 2); }
    else ctx.arc(dx, dy + 4, 9, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    ellipse(dx - 27, dy + 8, 6, 4, 'rgba(244,114,182,.7)'); ellipse(dx + 27, dy + 8, 6, 4, 'rgba(244,114,182,.7)');
    // little arms + nozzle
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(dx - 44, dy + 16); ctx.lineTo(dx - 62, dy + 40 + Math.sin(t * 6 + i) * 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(dx + 44, dy + 16); ctx.lineTo(dx + 62, dy + 40 + Math.cos(t * 6 + i) * 5); ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.beginPath(); ctx.moveTo(dx - 15, dy + 40); ctx.lineTo(dx + 15, dy + 40); ctx.lineTo(dx + 22, dy + 62); ctx.lineTo(dx - 22, dy + 62); ctx.closePath(); ctx.fill();
    // name tag
    var label = (d.name || 'Drone').slice(0, 10);
    ctx.font = '900 22px system-ui, sans-serif';
    var w = ctx.measureText(label).width + 30;
    ctx.fillStyle = 'rgba(15,23,42,.88)'; rr(dx - w / 2, dy - 96, w, 36, 18); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; rr(dx - w / 2, dy - 96, w, 36, 18); ctx.stroke();
    ctx.fillStyle = '#fef3c7'; ctx.textAlign = 'center'; ctx.fillText('🤖 ' + label, dx, dy - 71);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  function draw() {
    var W = 1080, H = 900;
    var t = motion.matches ? 0 : Date.now() / 1000;
    var cut = isPowerCut(), torn = isTornado();
    var bucketAge = (Date.now() - fx.bucketAt) / 1000;
    var mood = cut ? 'worried' : Date.now() < dcMoodUntil ? dcMoodOverride
      : (torn || bucketAge < 1.6) ? 'wow'
      : state.remaining <= state.mountainTotal * 0.1 ? 'proud'
      : Date.now() - dcLastEventAt > 18000 ? 'sleepy' : 'happy';
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (Date.now() < dcShakeUntil && !motion.matches) {
      var dcShK = Math.max(0, (dcShakeUntil - Date.now()) / 700);
      ctx.translate((Math.random() - .5) * dcShakeMag * 2 * dcShK, (Math.random() - .5) * dcShakeMag * 1.4 * dcShK);
    }
    // ---- deep cave backdrop
    var stone = ctx.createLinearGradient(0, 0, 0, H);
    stone.addColorStop(0, '#171126'); stone.addColorStop(0.45, '#2b2140'); stone.addColorStop(1, '#453154');
    ctx.fillStyle = stone; ctx.fillRect(-40, -40, W + 80, H + 80);
    // distant tunnel arch
    for (var ring = 5; ring >= 1; ring--) {
      ctx.strokeStyle = 'rgba(167,139,250,' + (0.05 + ring * 0.035) + ')';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.arc(540, 560, 150 + ring * 62, Math.PI, 0);
      ctx.lineTo(540 + 150 + ring * 62, 900); ctx.stroke();
    }
    var tunnelGlow = ctx.createRadialGradient(540, 470, 20, 540, 470, 380);
    tunnelGlow.addColorStop(0, 'rgba(125,211,252,.20)'); tunnelGlow.addColorStop(1, 'rgba(125,211,252,0)');
    ctx.fillStyle = tunnelGlow; ctx.fillRect(120, 60, 840, 760);
    // rock strata + speckles
    for (var band = 0; band < 7; band++) {
      ctx.strokeStyle = band % 2 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.16)';
      ctx.lineWidth = 22 + (band % 3) * 9;
      ctx.beginPath();
      for (var bx = 0; bx <= W; bx += 90) {
        var by = 90 + band * 118 + Math.sin(bx / 170 + band * 2) * 20;
        if (bx === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }
    for (var sp = 0; sp < 90; sp++) {
      ctx.globalAlpha = 0.10 + rnd(sp) * 0.22;
      ellipse(rnd(sp * 3) * W, rnd(sp * 7) * 700, 2 + rnd(sp) * 4, 2 + rnd(sp) * 3, sp % 4 ? '#c4b5fd' : '#7dd3fc');
    }
    ctx.globalAlpha = 1;
    // side rock columns with facets + cracks
    [-1, 1].forEach(function (side) {
      var edge = side < 0 ? 0 : W;
      for (var seg = 0; seg < 6; seg++) {
        var y0 = seg * 155, inset = 62 + rnd(seg * 5 + (side > 0 ? 40 : 0)) * 66;
        ctx.fillStyle = seg % 2 ? '#241a33' : '#2f2142';
        ctx.beginPath();
        ctx.moveTo(edge, y0); ctx.lineTo(edge - side * inset, y0 + 62);
        ctx.lineTo(edge - side * (inset - 26), y0 + 128); ctx.lineTo(edge, y0 + 165);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(196,181,253,.20)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(edge - side * inset, y0 + 62); ctx.lineTo(edge - side * (inset - 26), y0 + 128); ctx.stroke();
      }
    });
    // stalactites
    for (var i = 0; i < 13; i++) {
      var sx = i * 88 - 24, len = 62 + rnd(i * 9) * 118, sw = 40 + rnd(i * 4) * 30;
      ctx.fillStyle = i % 2 ? '#1d1530' : '#281c40';
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx + sw / 2, len); ctx.lineTo(sx + sw, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(196,181,253,.28)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(sx + sw / 2, len); ctx.lineTo(sx + sw * 0.72, 4); ctx.stroke();
      if (i % 4 === 1) ellipse(sx + sw / 2, len + 7 + ((t * 46 + i * 31) % 44), 3.5, 5.5, 'rgba(186,230,253,.75)');
    }
    // timber supports + crossbeam
    [96, 950].forEach(function (tx) {
      ctx.fillStyle = '#5b3a1e'; ctx.fillRect(tx, 128, 34, 700);
      ctx.fillStyle = '#7c4f27'; ctx.fillRect(tx + 5, 128, 9, 700);
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 3;
      for (var gLine = 0; gLine < 6; gLine++) {
        ctx.beginPath(); ctx.moveTo(tx + 4, 190 + gLine * 112); ctx.lineTo(tx + 30, 176 + gLine * 112); ctx.stroke();
      }
    });
    ctx.fillStyle = '#6b4423'; ctx.fillRect(70, 104, 940, 38);
    ctx.fillStyle = '#8a5a2e'; ctx.fillRect(70, 104, 940, 10);
    [120, 540, 960].forEach(function (bx2) { ellipse(bx2, 123, 8, 8, '#d6d3d1'); ellipse(bx2 - 2, 120, 3, 3, '#ffffff'); });
    lantern(268, 142, t, 0, !cut);
    lantern(812, 142, t, 2.4, !cut);
    // back crystal clusters
    var dcPar = motion.matches ? 0 : (540 - nozzleX) * 0.035;
    crystalCluster(178 + dcPar, 668, 0.85, 3);
    crystalCluster(908 + dcPar, 640, 0.75, 21);
    // ambient cave dust drifting through lantern light
    if (!motion.matches) {
      for (var dcDust = 0; dcDust < 28; dcDust++) {
        var dcDustX = (rnd(dcDust * 13) * W + t * (8 + dcDust % 5) + dcPar * 2) % W;
        var dcDustY = 150 + rnd(dcDust * 17) * 620 + Math.sin(t * .8 + dcDust) * 16;
        ellipse(dcDustX, dcDustY, 2 + dcDust % 3, 2 + dcDust % 2, 'rgba(254,243,199,.28)');
      }
    }
    // ---- floor, rails, puddle
    var floor = ctx.createLinearGradient(0, 770, 0, H);
    floor.addColorStop(0, '#3a2a4a'); floor.addColorStop(1, '#1d1429');
    ctx.fillStyle = floor; ctx.fillRect(0, 786, W, H - 786);
    ctx.strokeStyle = 'rgba(196,181,253,.16)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 788); ctx.lineTo(W, 788); ctx.stroke();
    for (var sl = 0; sl < 8; sl++) {
      var sy = 806 + sl * 13, swd = 190 + sl * 46;
      ctx.fillStyle = '#4a2f1a'; ctx.fillRect(540 - swd / 2, sy, swd, 7);
    }
    ctx.strokeStyle = '#a8a29e'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(452, 800); ctx.lineTo(322, 900); ctx.moveTo(628, 800); ctx.lineTo(758, 900); ctx.stroke();
    ellipse(300, 866, 108, 15, 'rgba(56,189,248,.20)');
    ellipse(272, 862, 44, 6, 'rgba(186,230,253,.35)');
    // ---- diamond mountain
    var frac = state.mountainTotal > 0 ? state.remaining / state.mountainTotal : 0;
    var pileH = 86 + frac * 348;
    var pileTop = H - pileH;
    ellipse(540, H - 12, 430, 34, 'rgba(0,0,0,.42)');
    var mound = ctx.createLinearGradient(0, pileTop, 0, H);
    mound.addColorStop(0, '#8a6a4a'); mound.addColorStop(0.4, '#6b4c33'); mound.addColorStop(1, '#3f2b1d');
    ctx.fillStyle = mound;
    ctx.beginPath();
    ctx.moveTo(128, H);
    ctx.quadraticCurveTo(210, pileTop + 128, 392, pileTop + 26);
    ctx.quadraticCurveTo(540, pileTop - 34, 688, pileTop + 26);
    ctx.quadraticCurveTo(872, pileTop + 128, 952, H);
    ctx.closePath(); ctx.fill();
    ctx.save(); ctx.clip();
    for (var f = 0; f < 46; f++) {
      var fx2 = 150 + rnd(f * 11) * 780, fy2 = pileTop + rnd(f * 17) * pileH;
      ctx.fillStyle = f % 3 ? 'rgba(255,235,200,.07)' : 'rgba(0,0,0,.14)';
      ctx.beginPath();
      ctx.moveTo(fx2, fy2); ctx.lineTo(fx2 + 62 + rnd(f) * 80, fy2 + 18);
      ctx.lineTo(fx2 + 26, fy2 + 58 + rnd(f * 3) * 50); ctx.closePath(); ctx.fill();
    }
    // embedded gems, bigger toward the front
    var gems = [];
    for (var c = 0; c < 150; c++) {
      var gy = pileTop + 12 + Math.pow(rnd(c * 13), 0.8) * (pileH - 26);
      var spread = 120 + (gy - pileTop) / pileH * 330;
      gems.push({ x: 540 + (rnd(c * 19) - 0.5) * 2 * spread, y: gy, r: 9 + (gy - pileTop) / pileH * 15 + rnd(c) * 5, rot: (rnd(c * 23) - 0.5) * 0.7, pal: c % 9 === 0 ? 1 + (c % 4) : 0, seed: c });
    }
    gems.sort(function (a, b) { return a.y - b.y; });
    gems.forEach(function (gm) {
      drawGem(gm.x, gm.y, gm.r, gm.rot, gm.pal);
      var tw = Math.sin(t * 3 + gm.seed * 1.7);
      if (tw > 0.86) sparkle(gm.x + gm.r * 0.5, gm.y - gm.r * 0.6, 13, (tw - 0.86) * 6);
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(253,224,171,.35)'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(150, H - 6);
    ctx.quadraticCurveTo(230, pileTop + 122, 400, pileTop + 24);
    ctx.quadraticCurveTo(540, pileTop - 30, 680, pileTop + 24);
    ctx.quadraticCurveTo(850, pileTop + 122, 930, H - 6);
    ctx.stroke();
    // named diamonds bobbing over the pile
    state.namedDiamonds.slice(-6).forEach(function (nd, ni) {
      var nx = 438 + ni * 92, ny = pileTop - 84 + Math.sin(t * 2 + ni * 1.3) * 7;
      var halo = ctx.createRadialGradient(nx, ny, 2, nx, ny, 54);
      halo.addColorStop(0, 'rgba(253,224,71,.45)'); halo.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = halo; ctx.fillRect(nx - 56, ny - 56, 112, 112);
      drawGem(nx, ny, 31, Math.sin(t * 1.6 + ni) * 0.14, ni % 5);
      sparkle(nx + 24, ny - 26, 12, 0.7 + Math.sin(t * 5 + ni) * 0.3);
      var label = (nd.name || '?').slice(0, 9);
      ctx.font = '900 21px system-ui, sans-serif';
      var lw = ctx.measureText(label).width + 26;
      ctx.fillStyle = 'rgba(69,26,3,.9)'; rr(nx - lw / 2, ny + 36, lw, 34, 17); ctx.fill();
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.5; rr(nx - lw / 2, ny + 36, lw, 34, 17); ctx.stroke();
      ctx.fillStyle = '#fef9c3'; ctx.textAlign = 'center'; ctx.fillText(label, nx, ny + 60);
      ctx.textAlign = 'left';
    });
    // ---- vacuum machine (right) + corrugated hose + nozzle
    var hx = nozzleX, nozzleY = 252;
    var rate = vacuumRate();
    // suction cone
    if (rate > 0 && state.phase === 'mining') {
      ctx.save(); ctx.globalAlpha = 0.10 + Math.min(0.08, rate / 4000); ctx.fillStyle = '#7dd3fc';
      ctx.beginPath(); ctx.moveTo(hx - 30, nozzleY + 34); ctx.lineTo(hx + 30, nozzleY + 34);
      ctx.lineTo(hx + 150, pileTop + 130); ctx.lineTo(hx - 150, pileTop + 130); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(186,230,253,.5)'; ctx.lineWidth = 3; ctx.setLineDash([7, 16]);
      ctx.lineDashOffset = t * 130;
      [-0.55, 0, 0.55].forEach(function (k) {
        ctx.beginPath(); ctx.moveTo(hx + k * 26, nozzleY + 40); ctx.lineTo(hx + k * 150, pileTop + 126); ctx.stroke();
      });
      ctx.setLineDash([]);
    }
    // hose
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 40;
    ctx.beginPath(); ctx.moveTo(918, 646); ctx.quadraticCurveTo(1046, 420, hx + 8, nozzleY - 8); ctx.stroke();
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 30;
    ctx.beginPath(); ctx.moveTo(918, 646); ctx.quadraticCurveTo(1046, 420, hx + 8, nozzleY - 8); ctx.stroke();
    ctx.strokeStyle = 'rgba(203,213,225,.55)'; ctx.lineWidth = 30; ctx.setLineDash([5, 21]);
    ctx.lineDashOffset = -t * (rate > 0 ? 120 : 12);
    ctx.beginPath(); ctx.moveTo(918, 646); ctx.quadraticCurveTo(1046, 420, hx + 8, nozzleY - 8); ctx.stroke();
    ctx.setLineDash([]);
    // nozzle head
    var nozzleColors = ['#79acd0', '#2dd4bf', '#818cf8', '#fb923c', '#e879f9', '#fde047'];
    var nc = cut ? '#475569' : nozzleColors[state.vacuumIdx] || nozzleColors[0];
    ctx.save(); ctx.translate(hx, nozzleY); ctx.rotate(Math.sin(t * 0.91) * 0.08);
    ctx.fillStyle = '#334155'; rr(-20, -58, 40, 34, 8); ctx.fill();
    var nozG = ctx.createLinearGradient(-52, 0, 52, 0);
    nozG.addColorStop(0, '#64748b'); nozG.addColorStop(0.5, nc); nozG.addColorStop(1, '#475569');
    ctx.fillStyle = nozG;
    ctx.beginPath(); ctx.moveTo(-26, -28); ctx.lineTo(26, -28); ctx.lineTo(54, 38); ctx.lineTo(-54, 38); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-38, 8); ctx.lineTo(38, 8); ctx.stroke();
    ellipse(0, 40, 54, 12, '#0f172a');
    ellipse(0, 38, 44, 8, rate > 0 ? 'rgba(125,211,252,.85)' : '#1e293b');
    [-34, 34].forEach(function (ox) { ellipse(ox, -12, 6, 6, cut ? '#7f1d1d' : (Math.sin(t * 6) > 0 ? '#4ade80' : '#166534')); });
    ctx.restore();
    // machine body
    var mx = 792, my = 618;
    ellipse(mx + 112, my + 248, 128, 17, 'rgba(0,0,0,.45)');
    ctx.fillStyle = '#1e293b'; rr(mx, my + 196, 224, 42, 14); ctx.fill();
    [mx + 42, mx + 182].forEach(function (wx) {
      ellipse(wx, my + 242, 25, 25, '#0f172a'); ellipse(wx, my + 242, 11, 11, '#64748b'); ellipse(wx, my + 242, 4, 4, '#e2e8f0');
    });
    // glass tank with gems
    var fillFrac = Math.min(1, state.banked / 10000);
    ctx.fillStyle = 'rgba(186,230,253,.16)'; rr(mx + 22, my + 26, 180, 176, 26); ctx.fill();
    ctx.save(); rr(mx + 22, my + 26, 180, 176, 26); ctx.clip();
    var fillTop = my + 202 - fillFrac * 160;
    var fillG = ctx.createLinearGradient(0, fillTop, 0, my + 202);
    fillG.addColorStop(0, 'rgba(125,211,252,.75)'); fillG.addColorStop(1, 'rgba(2,132,199,.85)');
    ctx.fillStyle = fillG; ctx.fillRect(mx + 22, fillTop, 180, my + 202 - fillTop);
    for (var tg = 0; tg < 34; tg++) {
      var tgy = fillTop + 14 + rnd(tg * 7) * Math.max(8, my + 190 - fillTop);
      if (tgy < my + 196) drawGem(mx + 42 + rnd(tg * 11) * 140, tgy, 10 + rnd(tg) * 7, rnd(tg * 3), tg % 7 === 0 ? 1 : 0);
    }
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.beginPath(); ctx.moveTo(mx + 48, my + 196); ctx.lineTo(mx + 86, my + 32); ctx.lineTo(mx + 112, my + 32); ctx.lineTo(mx + 74, my + 196); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 5; rr(mx + 22, my + 26, 180, 176, 26); ctx.stroke();
    // machine cap, gauge, lights, label
    var capG = ctx.createLinearGradient(mx, my, mx + 224, my);
    capG.addColorStop(0, '#475569'); capG.addColorStop(0.5, nc); capG.addColorStop(1, '#334155');
    ctx.fillStyle = capG; rr(mx + 6, my - 8, 212, 46, 18); ctx.fill();
    ellipse(mx + 112, my + 15, 27, 27, '#f8fafc');
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(mx + 112, my + 15, 27, 0, Math.PI * 2); ctx.stroke();
    var needle = -2.2 + Math.min(1, rate / 500) * 2.6 + (rate > 0 ? Math.sin(t * 13) * 0.06 : 0);
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(mx + 112, my + 15);
    ctx.lineTo(mx + 112 + Math.cos(needle) * 20, my + 15 + Math.sin(needle) * 20); ctx.stroke();
    ellipse(mx + 112, my + 15, 5, 5, '#334155');
    [-1, 0, 1].forEach(function (k) {
      var on = !cut && Math.sin(t * 5 + k * 2.1) > -0.2;
      ellipse(mx + 112 + k * 62, my + 15, 10, 10, cut ? '#450a0a' : on ? ['#f87171', '#fde047', '#4ade80'][k + 1] : '#334155');
    });
    ctx.fillStyle = '#0f172a'; rr(mx + 16, my + 206, 192, 34, 10); ctx.fill();
    ctx.strokeStyle = nc; ctx.lineWidth = 3; rr(mx + 16, my + 206, 192, 34, 10); ctx.stroke();
    ctx.fillStyle = '#f0f9ff'; ctx.font = '900 23px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(SETTINGS.vacuums[state.vacuumIdx].name.toUpperCase(), mx + 112, my + 230);
    ctx.textAlign = 'left';
    // ---- miner character (foreground left)
    var dcNamedX = state.namedDiamonds.length ? 438 + Math.min(5, state.namedDiamonds.length - 1) * 92 : hx;
    dcLookX = Date.now() < dcAnticipateUntil ? 540 : dcNamedX;
    ctx.save();
    if (Date.now() < dcAnticipateUntil && !motion.matches) {
      var dcAnt = Math.sin((dcAnticipateUntil - Date.now()) / 650 * 3.14);
      ctx.translate(188, 884); ctx.scale(1 + dcAnt * .10, 1 - dcAnt * .12); ctx.translate(-188, -884);
    } else if (!motion.matches) {
      var dcBreath = Math.sin(t * 2.1) * .012;
      ctx.translate(188, 884); ctx.scale(1 + dcBreath, 1 - dcBreath); ctx.translate(-188, -884);
    }
    drawMiner(188, 884, t, mood, dcLookX);
    ctx.restore();
    var tips = ['Likes = suction!', 'Comment = YOUR diamond!', 'Gifts = drones & buckets!', 'Watch for sabotage!'];
    var bubble = cut ? 'Lights out — hold on!' : torn ? 'TORNADO! Hold on!' : bucketAge < 1.6 ? 'Big scoop!'
      : mood === 'sleepy' ? 'Anyone there…?' : mood === 'proud' ? 'Almost clear!' : tips[Math.floor(t / 6) % tips.length];
    speechBubble(216, 428, bubble);
    // ---- drones / tornado / bucket
    activeDrones().slice(0, 3).forEach(function (d, di) { drawDrone(d, di, t, pileTop); });
    if (torn) {
      ctx.save(); if (cut) ctx.globalAlpha = 0.32;
      for (var s = 0; s < 9; s++) {
        var ty = 250 + s * 62, tw2 = 52 + s * 30;
        var sway = Math.sin(t * 7 + s * 0.9) * 26;
        ctx.strokeStyle = 'rgba(186,230,253,' + (0.75 - s * 0.055) + ')';
        ctx.lineWidth = 15 - s;
        ctx.beginPath(); ctx.ellipse(540 + sway, ty, tw2, 17 + s * 2, 0, Math.PI * (0.08 + (t * 1.4 + s * 0.22) % 0.5), Math.PI * (1.25 + (t * 1.4 + s * 0.22) % 0.5)); ctx.stroke();
      }
      for (var og = 0; og < 12; og++) {
        var ang = t * 5.2 + og * 0.85, rad = 70 + (og % 5) * 42;
        drawGem(540 + Math.cos(ang) * rad, 330 + og * 38 + Math.sin(ang) * 14, 13, ang, og % 5);
      }
      ellipse(540, pileTop + 96, 190, 26, 'rgba(214,188,150,.35)');
      ctx.restore();
    }
    if (bucketAge < 1.5 && !motion.matches) {
      var bp = Math.sin(Math.min(1, bucketAge / 1.5) * Math.PI);
      var bx3 = 640, by3 = -60 + bp * (pileTop - 130);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 7; ctx.setLineDash([12, 9]);
      ctx.beginPath(); ctx.moveTo(bx3, 0); ctx.lineTo(bx3, by3); ctx.stroke(); ctx.setLineDash([]);
      ctx.save(); ctx.translate(bx3, by3); ctx.rotate(Math.sin(t * 5) * 0.07);
      var bkG = ctx.createLinearGradient(-105, 0, 105, 0);
      bkG.addColorStop(0, '#b45309'); bkG.addColorStop(0.5, '#f59e0b'); bkG.addColorStop(1, '#92400e');
      ctx.fillStyle = bkG;
      ctx.beginPath(); ctx.moveTo(-108, 0); ctx.lineTo(108, 0); ctx.lineTo(82, 128); ctx.lineTo(-82, 128); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 6;
      [-52, 0, 52].forEach(function (ox) { ctx.beginPath(); ctx.moveTo(ox, 4); ctx.lineTo(ox * 0.76, 124); ctx.stroke(); });
      ellipse(0, 2, 108, 20, '#451a03');
      for (var bg2 = 0; bg2 < 9; bg2++) drawGem(-72 + bg2 * 18, -6 - (bg2 % 3) * 9, 15, bg2, bg2 % 5);
      ctx.fillStyle = '#fffbeb'; ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('-5,000', 0, 84); ctx.textAlign = 'left';
      ctx.restore();
    }
    // flying gems into nozzle, then into the tank
    particles.forEach(function (p) {
      var life = (miningClock - p.born) / p.time;
      var entry = Math.min(1, life * 1.35);
      var speed = entry * entry;
      var x = p.x + (hx - p.x) * speed + Math.sin(entry * Math.PI) * 38;
      var y = p.y + (nozzleY + 42 - p.y) * speed;
      if (entry === 1) {
        var transfer = (life - 1 / 1.35) / (1 - 1 / 1.35);
        x = 884 + transfer * 46;
        y = 620 + transfer * 92;
      }
      drawGem(x, y, p.r * (1 - life * 0.42), p.spin + life * 6, 0);
      if (life < 0.8) sparkle(x + 12, y - 10, 8, 0.55);
    });
    rainDiamonds.forEach(function (d) { drawGem(d.x, d.y, d.r, 0.3 + Math.sin(t * 6 + d.x) * 0.3, 0); });
    sparkles.forEach(function (sp) {
      var a = Math.max(0, 1 - (Date.now() - sp.at) / 1200);
      for (var k = 0; k < 8; k++) {
        sparkle(sp.x + (k - 3.5) * 34, sp.y + ((k * 37) % 70) - 35, 15, a);
        drawGem(sp.x + (k - 3.5) * 34, sp.y + 26 + ((k * 23) % 40), 9, k, k % 5);
      }
    });
    // foreground crystals + rocks
    crystalCluster(52 - dcPar * 2.2, 902, 0.62, 33);
    crystalCluster(1040 - dcPar * 2.2, 906, 0.55, 47);
    // gravity gem bursts + floating score text
    dcParts.forEach(function (p) {
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      drawGem(p.x, p.y, p.size, p.rot, 0);
      ctx.restore();
    });
    dcFloaters = dcFloaters.filter(function (f) { return Date.now() - f.at < 1600; });
    dcFloaters.forEach(function (f) {
      var age = (Date.now() - f.at) / 1600;
      var pop = age < .16 ? .6 + age / .16 * .55 : 1.15 - Math.min(.15, (age - .16) * .4);
      ctx.save(); ctx.translate(f.x, f.y - age * 112); ctx.scale(pop, pop);
      ctx.globalAlpha = age > .72 ? 1 - (age - .72) / .28 : 1;
      ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(20,8,36,.92)'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0); ctx.restore();
    });
    ctx.fillStyle = '#171021';
    ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, 842); ctx.quadraticCurveTo(90, 862, 150, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, H); ctx.lineTo(W, 850); ctx.quadraticCurveTo(990, 868, 936, H); ctx.closePath(); ctx.fill();
    // vignette
    var vig = ctx.createRadialGradient(540, 450, 330, 540, 450, 760);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);
    // power cut: dim (lamp + emergency light keep the scene readable)
    if (cut) {
      ctx.fillStyle = 'rgba(2,6,23,.46)';
      ctx.fillRect(0, 0, W, H);
      var pulse = 0.5 + Math.sin(t * 6) * 0.5;
      var eg = ctx.createRadialGradient(540, 150, 8, 540, 150, 260);
      eg.addColorStop(0, 'rgba(248,113,113,' + (0.28 + pulse * 0.22) + ')'); eg.addColorStop(1, 'rgba(248,113,113,0)');
      ctx.fillStyle = eg; ctx.fillRect(260, 0, 560, 420);
      ellipse(540, 150, 20, 20, pulse > 0.5 ? '#ef4444' : '#991b1b');
      ellipse(534, 144, 6, 6, 'rgba(255,255,255,.8)');
      var secs = Math.ceil((state.powerCutUntil - Date.now()) / 1000);
      ctx.fillStyle = 'rgba(69,10,10,.92)'; rr(290, 182, 500, 76, 22); ctx.fill();
      ctx.strokeStyle = '#f87171'; ctx.lineWidth = 4; rr(290, 182, 500, 76, 22); ctx.stroke();
      ctx.fillStyle = '#fecaca'; ctx.font = '900 44px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🔌 POWER CUT  ' + secs + 's', 540, 234);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    if (Date.now() >= state.suctionUntil) state.suctionPower = 0;
    state.suctionPower += batch * SETTINGS.likeSuction;
    state.suctionUntil = Date.now() + SETTINGS.likeSuctionWindowMs;
  });
  TikLive.on('like', function (ev) {
    state.events++; dcNoteEvent(); likeMeter.add(ev.count || 1);
    if ((ev.count || 1) >= 20) {
      dcFloater(540, 360, '❤️ SUCTION +' + (ev.count || 1) + '!', '#f9a8d4', 48);
      dcBurst(nozzleX, 300, 18, ['#f9a8d4', '#7dd3fc', '#ffffff'], .9);
    }
  });
  TikLive.on('gift', function (ev) {
    state.events++; dcNoteEvent();
    var tier = ev.tier || TikLive.tier(ev.coins);
    var dcJobs0 = dcNextJobs();
    var dcJob0 = tier === 'small' ? dcJobs0.small : tier === 'medium' ? dcJobs0.medium : dcJobs0.large;
    dcAnticipateUntil = Date.now() + 650;
    dcFloater(540, 150, dcJob0 + ' incoming…', '#fef3c7', tier === 'large' ? 50 : 42);
    TikLive.audio.beep(tier === 'large' ? 880 : tier === 'medium' ? 660 : 520, 110);
    if (tier === 'small') {
      state.smallGiftCount++;
      if (state.smallGiftCount % 2 === 1) doDrone(ev.viewer); else doCrystalShower(ev.viewer);
    } else if (tier === 'medium') {
      state.medGiftCount++;
      if (state.medGiftCount % 2 === 1) doBucket(ev.viewer); else doPowerCut(ev.viewer);
    } else {
      state.largeGiftCount++;
      if (state.largeGiftCount % 2 === 1) doTornado(ev.viewer); else doAvalanche(ev.viewer);
    }
  });
  TikLive.on('comment', function (ev) {
    state.events++;
    var now = Date.now();
    if (state.namedCooldowns[ev.viewer.name] && now - state.namedCooldowns[ev.viewer.name] < SETTINGS.commentCooldownMs) return;
    state.namedCooldowns[ev.viewer.name] = now;
    dcNoteEvent();
    state.namedDiamonds.push({ name: ev.viewer.name, bornAt: Date.now(), photoUrl: ev.viewer.photoUrl });
    dcFloater(540, 390, '💎 ' + ev.viewer.name + '!', '#fde047', 44);
    dcBurst(540, 470, 20, ['#fde047', '#7dd3fc', '#ffffff'], .95);
    if (state.namedDiamonds.length > 12) state.namedDiamonds.shift();
    addDiamonds(SETTINGS.commentAdd, null); // your named diamond joins the pile
    feed.push({ viewer: ev.viewer, text: 'dropped their diamond in the cave! 💎' });
  });
  TikLive.on('follow', function (ev) {
    state.events++; dcNoteEvent();
    dcFloater(540, 330, '✨ ' + ev.viewer.name + ' joined the crew!', '#bae6fd', 42);
    dcComboBump();
    sparkles.push({ x: 300 + Math.random() * 480, y: 300 + Math.random() * 200, at: Date.now() });
    feed.push({ viewer: ev.viewer, text: 'followed! ✨ gem sparkle burst' });
    TikLive.audio.pop();
  });
  TikLive.on('share', function (ev) {
    state.events++; dcNoteEvent();
    dcFloater(540, 380, '📣 −' + SETTINGS.shareVacuum + ' shared!', '#bbf7d0', 46);
    dcBurst(540, 500, 24, ['#86efac', '#7dd3fc', '#ffffff'], 1);
    dcComboBump();
    vacuumDiamonds(SETTINGS.shareVacuum, ev.viewer);
    feed.push({ viewer: ev.viewer, text: 'shared! +' + SETTINGS.shareVacuum + ' diamonds vacuumed' });
  });
  TikLive.on('join', function (ev) {
    state.events++; dcNoteEvent();
    dcFloater(315, 620, '👋 ' + ev.viewer.name, '#bae6fd', 40);
    feed.push({ viewer: ev.viewer, text: 'joined the cave! Comment to drop YOUR diamond 💎' });
  });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'my diamond!' }, delayMs: 200 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 100 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Leo', photoUrl: '' }, coins: 199 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 200 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, remaining: Math.ceil(state.remaining), mountainTotal: state.mountainTotal,
        mountain: state.mountain, phase: state.phase, banked: Math.floor(state.banked),
        vacuumIdx: state.vacuumIdx, upgradesOwned: state.upgradesOwned,
        drones: activeDrones().length, tornado: isTornado(), powerCut: isPowerCut(),
        suctionPower: state.suctionPower, wins: state.wins,
        vacuumedTotal: Math.round(state.vacuumedTotal),
        namedDiamonds: state.namedDiamonds.length, events: state.events,
        smallGifts: state.smallGiftCount, medGifts: state.medGiftCount, largeGifts: state.largeGiftCount
      };
    },
    reset: function () {
      state.remaining = isNaN(diamondsOverride) ? SETTINGS.startDiamonds : diamondsOverride;
      state.mountainTotal = state.remaining;
      state.mountain = 1;
      state.phase = 'mining';
      state.banked = 0;
      state.vacuumIdx = 0;
      state.upgradesOwned = 0;
      state.suctionPower = 0;
      state.drones = [];
      state.tornadoUntil = 0;
      state.powerCutUntil = 0;
      state.smallGiftCount = 0;
      state.medGiftCount = 0;
      state.largeGiftCount = 0;
      state.helpers = {};
      state.saboteurs = {};
      state.namedDiamonds = [];
      state.vacuumedTotal = 0;
      state.wins = 0;
      state.events = 0;
      dcCombo = 0; dcBestCombo = 0; dcComboEl.className = 'hidden'; dcTensionKey = '';
      dcRemainShown = state.remaining; dcBankShown = 0; dcFloaters = []; dcParts = [];
      winEl.classList.add('hidden');
      store.clear();
      renderStrips();
      renderShop();
    }
  });

  renderStrips();
  renderShop();
  requestAnimationFrame(tick);
})();
