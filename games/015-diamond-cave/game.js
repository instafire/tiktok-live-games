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
        x: 245 + Math.random() * 590, y: 580 + Math.random() * 128,
        born: miningClock, time: .64 + Math.random() * .65,
        r: 10 + Math.random() * 9, spin: Math.random() * Math.PI
      });
    }
    if (particles.length > 96) particles.splice(0, particles.length - 96);
  }
  function doDrone(viewer) {
    state.drones.push({ name: viewer.name, until: Math.max(Date.now(), state.powerCutUntil) + SETTINGS.droneDurationMs });
    feed.push({ viewer: viewer, text: '🤖 HELPER DRONE! Vacuuming on its own for ' + (SETTINGS.droneDurationMs / 1000) + 's!' });
    TikLive.audio.pop();
  }
  function doCrystalShower(viewer) {
    var added = addDiamonds(SETTINGS.crystalShowerAdd, viewer);
    for (var i = 0; i < 16; i++) rainDiamonds.push({ x: Math.random() * 1080, y: -20 - Math.random() * 200, vy: 320 + Math.random() * 220, r: 12 + Math.random() * 8 });
    feed.push({ viewer: viewer, text: '😈 CRYSTAL SHOWER! +' + TikLive.fmtNum(added) + ' diamonds back!' });
    TikLive.audio.sad();
  }
  function doBucket(viewer) {
    vacuumDiamonds(SETTINGS.bucketChunk, viewer);
    feed.push({ viewer: viewer, text: '🪣 GIANT BUCKET! Scooped ' + TikLive.fmtNum(SETTINGS.bucketChunk) + ' diamonds at once!' });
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
    TikLive.audio.thud();
  }
  function doTornado(viewer) {
    state.tornadoUntil = Math.max(Date.now(), state.powerCutUntil) + SETTINGS.tornadoDurationMs;
    feed.push({ viewer: viewer, text: '🌪️ DIAMOND TORNADO! Huge vacuum for ' + (SETTINGS.tornadoDurationMs / 1000) + 's!' });
    TikLive.audio.fanfare();
  }
  function doAvalanche(viewer) {
    var added = addDiamonds(SETTINGS.avalancheAdd, viewer);
    for (var i = 0; i < 24; i++) rainDiamonds.push({ x: Math.random() * 1080, y: -20 - Math.random() * 300, vy: 380 + Math.random() * 260, r: 14 + Math.random() * 10 });
    feed.push({ viewer: viewer, text: '😈 AVALANCHE! +' + TikLive.fmtNum(added) + ' diamonds buried the cave!' });
    TikLive.audio.thud();
  }
  function topList(map, n) {
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, n)
      .map(function (k) { return k + ' (' + TikLive.fmtNum(map[k]) + ')'; }).join('  •  ') || '';
  }
  function renderStrips() {
    function chips(el, map) {
      var top = Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 4);
      el.innerHTML = '';
      top.forEach(function (n) {
        var chip = TikLive.el('span', 'dc-chip');
        chip.innerHTML = TikLive.avatarHTML(TikLive.viewerFrom(n), 36) + ' ' + TikLive.escapeHtml(n) + ' ' + TikLive.fmtNum(map[n]);
        el.appendChild(chip);
      });
      if (!top.length) el.innerHTML = '<span style="color:#a1805a;font-size:24px">—</span>';
    }
    chips(helpersEl, state.helpers);
    chips(saboteursEl, state.saboteurs);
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
      TikLive.audio.chaChing();
      renderShop();
      return true;
    }
    var u = nextUpgrade();
    if (!u || state.banked < u.price) return false;
    state.banked -= u.price;
    state.upgradesOwned++;
    feed.push({ viewer: { name: 'Shop' }, text: '🛒 Bought ' + u.name + '! Suction x' + u.mult });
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
      '💪 Top helpers: ' + (topList(state.helpers, 3) || '—') + '<br>😈 Top saboteurs: ' + (topList(state.saboteurs, 3) || '—');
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
    rainDiamonds = rainDiamonds.filter(function (c) { return c.y < 780; });
    sparkles = sparkles.filter(function (s) { return now - s.at < 1200; });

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
    remainingEl.textContent = TikLive.fmtNum(Math.ceil(state.remaining));
    bankedEl.textContent = '🏦 Banked: ' + TikLive.fmtNum(Math.floor(state.banked));
    rateEl.textContent = 'Suction: ' + Math.round(vacuumRate() * 10) / 10 + '/s' + (Date.now() < state.suctionUntil ? ' ⚡+' + state.suctionPower : '');
    mountainEl.textContent = 'Mountain ' + state.mountain + ' (' + TikLive.fmtNum(state.mountainTotal) + ')';
    var done = state.mountainTotal > 0 ? (state.mountainTotal - state.remaining) / state.mountainTotal * 100 : 0;
    progress.set(state.mountainTotal - state.remaining, state.mountainTotal);
    progress.setValueText(Math.floor(done) + '% cleared');
    powerEl.textContent = isPowerCut()
      ? '🔌 POWER CUT ' + Math.ceil((state.powerCutUntil - Date.now()) / 1000) + 's — vacuum paused!'
      : (isTornado() ? '🌪️ TORNADO ' + Math.ceil((state.tornadoUntil - Date.now()) / 1000) + 's' : '') +
        (activeDrones().length ? ' 🤖 ' + activeDrones().length + ' drone' + (activeDrones().length > 1 ? 's' : '') + ' working' : '');
  }

  function drawDiamond(x, y, r, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f0f9ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(0, r); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.4, -r * 0.2); ctx.lineTo(-r * 0.4, -r * 0.2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function draw() {
    var W = 1080, H = 760;
    ctx.clearRect(0, 0, W, H);
    // cave walls
    var stone = ctx.createLinearGradient(0, 0, 0, H);
    stone.addColorStop(0, '#11131f'); stone.addColorStop(.47, '#29243c'); stone.addColorStop(1, '#403342');
    ctx.fillStyle = stone;
    ctx.fillRect(0, 0, W, H);
    for (var wall = 0; wall < 7; wall++) {
      var side = wall % 2 ? -1 : 1;
      var edge = side > 0 ? 0 : W;
      var low = 190 + wall * 82;
      ctx.fillStyle = wall % 3 ? '#7586b420' : '#a4d7f747';
      ctx.beginPath(); ctx.moveTo(edge, low);
      ctx.lineTo(edge + side * (88 + wall * 12), low - 70);
      ctx.lineTo(edge + side * 129, low - 28); ctx.lineTo(edge, low + 80); ctx.fill();
    }
    ctx.fillStyle = '#2d1a0e';
    for (var i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 140, 0);
      ctx.lineTo(i * 140 + 70, 60 + (i % 3) * 30);
      ctx.lineTo(i * 140 + 140, 0);
      ctx.closePath(); ctx.fill();
    }
    // warm lantern glow
    var glow = ctx.createRadialGradient(540, 330, 60, 540, 330, 520);
    glow.addColorStop(0, 'rgba(251,191,36,.28)');
    glow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    // diamond mountain (shrinks with remaining)
    var frac = state.mountainTotal > 0 ? state.remaining / state.mountainTotal : 0;
    var pileH = 60 + frac * 300;
    ctx.fillStyle = '#3f2d1e';
    ctx.beginPath(); ctx.moveTo(120, H); ctx.lineTo(320, H - pileH); ctx.lineTo(760, H - pileH); ctx.lineTo(960, H); ctx.closePath(); ctx.fill();
    for (var c = 0; c < 110; c++) {
      var px = 170 + ((c * 137) % 740);
      var py = H - 16 - ((c * 89) % Math.max(20, pileH - 24));
      var tw = 0.6 + 0.4 * Math.sin(Date.now() / 500 + c);
      ctx.globalAlpha = tw;
      drawDiamond(px, py, 13, (c % 4) * 0.4);
    }
    ctx.globalAlpha = 1;
    // named diamonds dropped by viewers
    state.namedDiamonds.slice(-6).forEach(function (nd, i) {
      var nx = 240 + i * 120, ny = H - pileH - 46;
      drawDiamond(nx, ny, 30, 0);
      ctx.fillStyle = '#fde047'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText((nd.name || '?').slice(0, 8), nx, ny + 58);
      ctx.textAlign = 'left';
    });
    // vacuum hose + canister
    var hx = nozzleX;
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 26; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(540, 0); ctx.lineTo(hx, 180); ctx.stroke();
    var nozzleColors = ['#79acd0','#77d5ce','#9ba9fc','#ffbe82','#e4a9fb','#fff2bb'];
    var nozzleColor = nozzleColors[state.vacuumIdx] || nozzleColors[0];
    ctx.fillStyle = isPowerCut() ? '#334155' : nozzleColor;
    ctx.beginPath(); ctx.moveTo(hx - 34, 180); ctx.lineTo(hx + 34, 180); ctx.lineTo(hx + 22, 250); ctx.lineTo(hx - 22, 250); ctx.closePath(); ctx.fill();
    // glass canister filling with banked diamonds
    var canH = 130;
    var fillFrac = Math.min(1, state.banked / 10000);
    ctx.fillStyle = 'rgba(186,230,253,.25)';
    ctx.fillRect(880, 560, 140, canH);
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 4; ctx.strokeRect(880, 560, 140, canH);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(884, 560 + canH * (1 - fillFrac), 132, canH * fillFrac);
    ctx.fillStyle = '#f0f9ff'; ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(SETTINGS.vacuums[state.vacuumIdx].name, 950, 720);
    ctx.textAlign = 'left';
    // helper drones
    activeDrones().forEach(function (d, i) {
      var dx = 220 + i * 180 + Math.sin(Date.now() / 400 + i) * 40;
      var dy = 300 + Math.cos(Date.now() / 500 + i) * 20;
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.arc(dx, dy, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(dx - 9, dy, 5, 0, Math.PI * 2); ctx.arc(dx + 9, dy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(253,224,71,.7)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(dx, dy + 26); ctx.lineTo(dx + 30, H - pileH - 20); ctx.stroke();
    });
    // tornado
    if (isTornado()) {
      ctx.strokeStyle = 'rgba(186,230,253,.85)'; ctx.lineWidth = 10; ctx.lineCap = 'round';
      for (var s = 0; s < 5; s++) {
        var ty = 260 + s * 90;
        var tw2 = 60 + s * 34;
        ctx.beginPath();
        ctx.arc(540 + Math.sin(Date.now() / 120 + s) * 30, ty, tw2, 0, Math.PI * 1.4);
        ctx.stroke();
      }
    }
    // flying diamonds streaming into the hose
    particles.forEach(function (p) {
      var life = (miningClock - p.born) / p.time;
      var entry = Math.min(1, life * 1.35);
      var speed = entry * entry;
      var x = p.x + (hx - p.x) * speed + Math.sin(entry * Math.PI) * 38;
      var y = p.y + (251 - p.y) * speed;
      if (entry === 1) {
        var transfer = (life - 1 / 1.35) / (1 - 1 / 1.35);
        x = 885 + transfer * 68;
        y = 558 + transfer * 116;
      }
      drawDiamond(x, y, p.r * (1 - life * .49), p.spin + life * 6);
    });
    // shower / avalanche rain
    rainDiamonds.forEach(function (d) { drawDiamond(d.x, d.y, d.r, 0.3); });
    // follow sparkles
    sparkles.forEach(function (sp) {
      ctx.fillStyle = 'rgba(253,224,71,' + Math.max(0, 1 - (Date.now() - sp.at) / 1200) + ')';
      for (var k = 0; k < 6; k++) {
        ctx.beginPath(); ctx.arc(sp.x + (k - 2.5) * 26, sp.y + ((k * 37) % 60) - 30, 5, 0, Math.PI * 2); ctx.fill();
      }
    });
    // power cut: darkness + countdown
    if (isPowerCut()) {
      ctx.fillStyle = 'rgba(0,0,0,.72)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f87171'; ctx.font = 'bold 64px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🔌 POWER CUT', 540, 340);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif';
      ctx.fillText(Math.ceil((state.powerCutUntil - Date.now()) / 1000) + 's', 540, 410);
      ctx.textAlign = 'left';
    }
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    if (Date.now() >= state.suctionUntil) state.suctionPower = 0;
    state.suctionPower += batch * SETTINGS.likeSuction;
    state.suctionUntil = Date.now() + SETTINGS.likeSuctionWindowMs;
  });
  TikLive.on('like', function (ev) { state.events++; likeMeter.add(ev.count || 1); });
  TikLive.on('gift', function (ev) {
    state.events++;
    var tier = ev.tier || TikLive.tier(ev.coins);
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
    state.namedDiamonds.push({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl });
    if (state.namedDiamonds.length > 12) state.namedDiamonds.shift();
    addDiamonds(SETTINGS.commentAdd, null); // your named diamond joins the pile
    feed.push({ viewer: ev.viewer, text: 'dropped their diamond in the cave! 💎' });
  });
  TikLive.on('follow', function (ev) {
    state.events++;
    sparkles.push({ x: 300 + Math.random() * 480, y: 300 + Math.random() * 200, at: Date.now() });
    feed.push({ viewer: ev.viewer, text: 'followed! ✨ gem sparkle burst' });
    TikLive.audio.pop();
  });
  TikLive.on('share', function (ev) {
    state.events++;
    vacuumDiamonds(SETTINGS.shareVacuum, ev.viewer);
    feed.push({ viewer: ev.viewer, text: 'shared! +' + SETTINGS.shareVacuum + ' diamonds vacuumed' });
  });
  TikLive.on('join', function (ev) {
    state.events++;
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
