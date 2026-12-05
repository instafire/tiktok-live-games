/* City Tram — viewers board with RIDE, likes are the gas, No. 1 passenger drives. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '039-city-tram',
    boardingWord: 'RIDE',       // comment word that boards the viewer
    gasCapacity: 100,           // tank capacity (gas units)
    gasConsumptionPerSec: 2,    // gas burned per second while moving
    likeGas: 1,                 // gas per like (batched)
    shareGas: 10,               // gas per share
    followGas: 10,              // gas per follow (follower also boards immediately)
    smallGiftGas: 25,           // small gift = fuel can
    largeGiftGas: 100,          // large gift = golden tram + this much gas
    goldenTramMs: 60000,        // how long the golden tram skin lasts (large gift)
    departGasThreshold: 10,     // gas needed to depart a station / resume after a stall
    legDurationMs: 6000,        // travel time per leg. TEST-FRIENDLY default so the
                                // harness can see station arrivals; real stream: 20000-40000
    dwellMs: 3000,              // doors-open pause at each station
    celebrationMs: 5000,        // route-complete celebration before the next route
    passengerCap: 30,           // visible passengers; rest shown as "+N riders"
    stallCoastFraction: 0.35,   // speed while coasting to a station on an empty tank
    autopilotTricklePerSec: 1.5,// gas trickle when the room is empty so the tram still tours
    driverRule: 'mostLikes',    // 'mostLikes' | 'topGifter' | 'firstBoarder'; tie = earlier boarder
    theme: 'auto',              // 'auto' rotates per route, or 'london' | 'bangkok' | 'toronto' | 'tokyo'
    themes: {
      london: { name: 'London', emoji: '🇬🇧', livery: '#c0392b', livery2: '#f1c40f', sky: ['#7fb3d5', '#d6eaf8'], sign: 'Mind the gap', stations: ['King\'s Cross', 'Piccadilly', 'Camden Town', 'Westminster', 'Notting Hill', 'Greenwich', 'Brixton', 'Victoria'] },
      bangkok: { name: 'Bangkok', emoji: '🇹🇭', livery: '#e67e22', livery2: '#f9e79f', sky: ['#f5b041', '#fdebd0'], sign: 'สวัสดี', stations: ['Siam', 'Asok', 'Chatuchak', 'Silom', 'Thonburi', 'Ari', 'Phrom Phong', 'Bang Sue'] },
      toronto: { name: 'Toronto', emoji: '🇨🇦', livery: '#c0392b', livery2: '#ffffff', sky: ['#85c1e9', '#d6eaf8'], sign: 'TTC — all aboard', stations: ['Union', 'Bloor-Yonge', 'St. Clair', 'Eglinton', 'Dundas', 'Queen', 'King', 'Spadina'] },
      tokyo: { name: 'Tokyo', emoji: '🇯🇵', livery: '#2e86c1', livery2: '#f8f9f9', sky: ['#aed6f1', '#eaf2f8'], sign: '東京へようこそ', stations: ['Shibuya', 'Shinjuku', 'Ginza', 'Asakusa', 'Ueno', 'Ikebukuro', 'Akihabara', 'Harajuku'] }
    },
    themeOrder: ['london', 'bangkok', 'toronto', 'tokyo'],
    npcPassengers: ['Momo', 'Pip', 'Suki'] // shown on board when the room is empty (autopilot)
  };

  // ------------------------------------------------------------ state
  var state = {
    gas: SETTINGS.gasCapacity,
    themeKey: 'london',
    routeNumber: 1,
    stationIdx: 0,              // index of the station we are at / heading to
    phase: 'atStation',         // 'atStation' | 'travelling' | 'stalled' | 'celebrating'
    legProgress: 0,             // 0..1 along the current leg
    dwellEndsAt: Date.now() + SETTINGS.dwellMs,
    legEndsAt: 0,
    passengers: {},             // name -> {viewer, boardedAt, stamps, likes, gifts}
    boardOrder: [],             // names in boarding order
    waiting: {},                // name -> viewer (joined, waiting at next station)
    expressPass: false,         // medium gift: skip the next station dwell
    goldenUntil: 0,
    routesCompleted: 0,
    totalStamps: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    stalls: 0,
    distance: 0                 // total distance travelled, drives the scrolling city
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    addGas(batch * SETTINGS.likeGas, null);
  });
  var queueFx = TikLive.createQueue({ minGapMs: 200 });

  var canvas = document.getElementById('ct-canvas');
  var ctx = canvas.getContext('2d');
  var gasNumEl = document.getElementById('ct-gas-num');
  var gasFillEl = document.getElementById('ct-gas-fill');
  var stationEl = document.getElementById('ct-station');
  var ridersEl = document.getElementById('ct-riders');
  var driverEl = document.getElementById('ct-driver');
  var statusEl = document.getElementById('ct-status');
  var themeEl = document.getElementById('ct-theme');
  var routeEl = document.getElementById('ct-route');
  var nextNameEl = document.getElementById('ct-next-name');
  var passengersEl = document.getElementById('ct-passengers');
  var stationCardEl = document.getElementById('ct-station-card');
  var celebrationEl = document.getElementById('ct-celebration');
  document.getElementById('ct-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function theme() { return SETTINGS.themes[state.themeKey]; }
  function stations() { return theme().stations; }
  function currentStationName() { return stations()[state.stationIdx] || stations()[0]; }
  function nextStationName() {
    if (state.stationIdx >= stations().length - 1) return 'Terminus — route complete!';
    return stations()[state.stationIdx + 1];
  }
  function passengerCount() { return Object.keys(state.passengers).length; }
  function waitingCount() { return Object.keys(state.waiting).length; }
  function isGolden() { return Date.now() < state.goldenUntil; }
  function addGas(n, who) {
    if (n <= 0) return;
    var before = state.gas;
    state.gas = Math.min(SETTINGS.gasCapacity, state.gas + n);
    if (state.gas > before) { renderHud(); }
  }
  function board(viewer, via) {
    var name = viewer.name;
    if (state.passengers[name]) return false;
    if (state.waiting[name]) delete state.waiting[name];
    var v = TikLive.viewerFrom(name);
    v.photoUrl = viewer.photoUrl || '';
    state.passengers[name] = { viewer: v, boardedAt: Date.now(), stamps: 0, likes: 0, gifts: 0 };
    state.boardOrder.push(name);
    burst(850, 430, 16, 'star'); excite(); floater('Welcome, '+name+'!', 700, 300, '#fde68a');
    feed.push({ viewer: viewer, text: '🚋 boarded the tram' + (via ? ' (' + via + ')' : '') + '! Welcome aboard, ' + name + '!' });
    TikLive.audio.pop();
    renderHud(); renderPassengers(); save();
    return true;
  }
  function driverName() {
    var names = state.boardOrder.filter(function (n) { return state.passengers[n]; });
    if (!names.length) return null;
    var best = names[0], bestVal = -1;
    names.forEach(function (n) {
      var p = state.passengers[n];
      var val = SETTINGS.driverRule === 'topGifter' ? p.gifts : (SETTINGS.driverRule === 'firstBoarder' ? 0 : p.likes);
      if (SETTINGS.driverRule === 'firstBoarder') return; // earliest boarder wins outright
      if (val > bestVal) { bestVal = val; best = n; } // strict > keeps the earlier boarder on ties
    });
    return best;
  }
  function depart() {
    if (state.stationIdx >= stations().length - 1) { routeComplete(); return; }
    state.phase = 'travelling';
    state.legProgress = 0;
    state.legEndsAt = Date.now() + SETTINGS.legDurationMs;
    stationCardEl.classList.add('hidden');
    burst(940, 640, 10, 'star'); floater('Ding-ding! 🔔', 880, 300, '#fff');
    statusEl.textContent = '🚋 Departing ' + currentStationName() + ' — next stop ' + nextStationName() + '! Ding-ding!';
    TikLive.audio.beep(880, 120);
    renderHud();
  }
  function arrive() {
    state.stationIdx++;
    state.phase = 'atStation';
    state.legProgress = 1;
    var name = currentStationName();
    // Every passenger earns a stamp at each station reached.
    Object.keys(state.passengers).forEach(function (n) {
      state.passengers[n].stamps++;
      state.totalStamps++;
    });
    var isFinal = state.stationIdx >= stations().length - 1;
    document.getElementById('ct-station-name').textContent = name;
    document.getElementById('ct-station-sub').textContent = isFinal
      ? 'Final stop — route complete!' : (theme().sign + ' • Passengers earned a stamp ✦');
    stationCardEl.classList.remove('hidden');
    statusEl.textContent = isFinal ? '🎉 Arrived at ' + name + ' — route complete!' : '🚏 Now at ' + name + ' — doors open, stamps earned!';
    burst(540, 330, 34, 'confetti'); excite(); floater('✦ STAMP EARNED ✦', 430, 262, '#fde68a');
    feed.push({ viewer: null, text: '🚏 Arrived at ' + name + ' — every rider earned a stamp ✦' });
    TikLive.audio.beep(660, 150);
    renderHud(); renderPassengers(); save();
    if (isFinal) {
      setTimeout(function () { if (state.phase === 'atStation') routeComplete(); }, 1500);
      return;
    }
    if (state.expressPass) {
      state.expressPass = false;
      feed.push({ viewer: null, text: '⚡ Express pass used — skipping the stop at ' + name + ', straight on!' });
      setTimeout(function () { if (state.phase === 'atStation') depart(); }, 600);
      return;
    }
    state.dwellEndsAt = Date.now() + SETTINGS.dwellMs;
  }
  function routeComplete() {
    state.phase = 'celebrating';
    state.routesCompleted++;
    var sub = document.getElementById('ct-celebration-sub');
    sub.textContent = 'All 8 stations of ' + theme().name + ' done! ' + passengerCount() +
      ' riders, ' + state.totalStamps + ' stamps earned. Next stop: a brand-new city!';
    celebrationEl.classList.remove('hidden');
    statusEl.textContent = '🎉 Route complete! Next city loading…';
    feed.push({ viewer: null, text: '🎉 ROUTE COMPLETE in ' + theme().name + '! ' + passengerCount() + ' riders finished the tour!' });
    TikLive.audio.fanfare(); burst(540, 360, 70, 'confetti'); burst(240, 300, 30, 'star'); burst(840, 300, 30, 'heart'); excite();
    renderHud(); save();
    setTimeout(function () {
      celebrationEl.classList.add('hidden');
      // New route, optionally a new city theme.
      if (SETTINGS.theme === 'auto') {
        var order = SETTINGS.themeOrder;
        state.themeKey = order[(order.indexOf(state.themeKey) + 1) % order.length];
      } else if (SETTINGS.themes[SETTINGS.theme]) {
        state.themeKey = SETTINGS.theme;
      }
      state.routeNumber++;
      state.stationIdx = 0;
      state.legProgress = 0;
      state.phase = 'atStation';
      state.dwellEndsAt = Date.now() + SETTINGS.dwellMs;
      document.getElementById('ct-station-name').textContent = currentStationName();
      document.getElementById('ct-station-sub').textContent = theme().sign + ' • Welcome to ' + theme().name + '!';
      stationCardEl.classList.remove('hidden');
      statusEl.textContent = '🚋 Welcome to ' + theme().name + '! Starting at ' + currentStationName() + '. Type ' + SETTINGS.boardingWord + ' to ride!';
      feed.push({ viewer: null, text: '🌍 New route in ' + theme().name + ' — starting at ' + currentStationName() + '!' });
      renderHud(); save();
    }, SETTINGS.celebrationMs);
  }
  function save() {
    store.save({
      gas: Math.round(state.gas), theme: state.themeKey, route: state.routeNumber,
      station: state.stationIdx + 1, phase: state.phase,
      passengers: passengerCount(), waiting: waitingCount(),
      routesCompleted: state.routesCompleted, totalStamps: state.totalStamps,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    gasNumEl.textContent = Math.round(state.gas) + ' / ' + SETTINGS.gasCapacity;
    gasFillEl.style.width = Math.round((state.gas / SETTINGS.gasCapacity) * 100) + '%';
    gasFillEl.style.background = state.gas <= SETTINGS.departGasThreshold
      ? 'linear-gradient(90deg,#ef4444,#f87171)'
      : (isGolden() ? 'linear-gradient(90deg,#f59e0b,#fde68a)' : 'linear-gradient(90deg,#22c55e,#86efac)');
    stationEl.textContent = (state.stationIdx + 1) + ' / ' + stations().length;
    ridersEl.textContent = String(passengerCount() + (waitingCount() ? ' (+' + waitingCount() + ' waiting)' : ''));
    var d = driverName();
    driverEl.textContent = d || 'Autopilot';
    themeEl.textContent = theme().emoji + ' ' + theme().name + (isGolden() ? ' ✨ GOLDEN TRAM' : '');
    routeEl.textContent = 'Route ' + state.routeNumber;
    nextNameEl.textContent = state.phase === 'celebrating' ? '—' : nextStationName();
    if (state.phase === 'stalled') {
      statusEl.textContent = '⛽ OUT OF GAS — tram coasting to ' + nextStationName() + '. Likes refill the tank!';
    }
  }
  function renderPassengers() {
    var names = state.boardOrder.filter(function (n) { return state.passengers[n]; });
    var shown = names.slice(0, SETTINGS.passengerCap);
    var html = '';
    if (!shown.length) {
      // Empty room: NPC passengers keep the tram feeling alive.
      shown = SETTINGS.npcPassengers;
      html = shown.map(function (n) {
        return '<span class="ct-rider ct-npc">' + TikLive.avatarHTML(TikLive.viewerFrom(n), 40) + '<span>' + TikLive.escapeHtml(n) + ' 🤖</span></span>';
      }).join('');
      html += '<span class="ct-rider-note">Autopilot NPC riders — type ' + TikLive.escapeHtml(SETTINGS.boardingWord) + ' to join!</span>';
    } else {
      html = shown.map(function (n) {
        var p = state.passengers[n];
        return '<span class="ct-rider">' + TikLive.avatarHTML(p.viewer, 40) + '<span>' + TikLive.escapeHtml(n) + ' ✦' + p.stamps + '</span></span>';
      }).join('');
      if (names.length > SETTINGS.passengerCap) html += '<span class="ct-rider-note">+' + (names.length - SETTINGS.passengerCap) + ' riders</span>';
    }
    passengersEl.innerHTML = html;
  }
  // ------------------------------------------------------------ art (presentation only)
  var fx = { parts: [], floats: [], door: 1, excitedUntil: 0, imgCache: {} };
  function hashOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function circ(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function ell(x, y, rx, ry, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }
  function photoImg(url) {
    if (!url) return null;
    if (!fx.imgCache[url]) { var im = new Image(); im.src = url; fx.imgCache[url] = im; }
    var i2 = fx.imgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  var SKINS = ['#ffd9b3', '#f2c094', '#d99a63', '#a96b3f', '#7c4a2d', '#ffe3c7'];
  var HAIRS = ['#2b2118', '#4a2f1d', '#7a4a21', '#b5793a', '#d9b36c', '#22242e', '#8a8f9e', '#c24b6d', '#3a6ea5'];
  // Detailed bust: face, hair variant, outfit, expression, optional wave arm.
  // (cx,cy)=head centre, r=head radius. mood: happy|excited|worried|sleepy|proud|love
  function drawBust(name, cx, cy, r, now, mood, wave, photoUrl) {
    var h = hashOf(name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var outfit = TikLive.colorFor(name), style = h % 6;
    var bob = Math.sin(now / 620 + (h % 7)) * r * (0.045 + (window.__p2look ? window.__p2look.excite * 0.05 : 0)); // pass-2 tram bounce on gifts
    cy += bob;
    // torso / outfit
    ctx.fillStyle = outfit;
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.25, cy + r * 2.5);
    ctx.quadraticCurveTo(cx - r * 1.2, cy + r * 1.05, cx - r * 0.42, cy + r * 0.88);
    ctx.lineTo(cx + r * 0.42, cy + r * 0.88);
    ctx.quadraticCurveTo(cx + r * 1.2, cy + r * 1.05, cx + r * 1.25, cy + r * 2.5);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.88)'; // collar / shirt V
    ctx.beginPath(); ctx.moveTo(cx - r * 0.34, cy + r * 0.9); ctx.lineTo(cx + r * 0.34, cy + r * 0.9); ctx.lineTo(cx, cy + r * 1.55); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    circ(cx, cy + r * 1.78, r * 0.07, 'rgba(0,0,0,.35)'); circ(cx, cy + r * 2.08, r * 0.07, 'rgba(0,0,0,.35)');
    if (h % 3 === 0) { ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.moveTo(cx - r * 1.05, cy + r * 2.25); ctx.lineTo(cx + r * 1.05, cy + r * 2.25); ctx.stroke(); }
    if (h % 4 === 1) { // scarf
      ctx.fillStyle = HAIRS[(h >> 5) % HAIRS.length]; rr(cx - r * 0.52, cy + r * 0.82, r * 1.04, r * 0.34, r * 0.16); ctx.fill();
      rr(cx + r * 0.18, cy + r * 1.05, r * 0.3, r * 0.85, r * 0.12); ctx.fill();
    }
    // waving arm
    if (wave) {
      var wa = Math.sin(now / 180 + h) * 0.55;
      ctx.strokeStyle = outfit; ctx.lineWidth = r * 0.42; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + r * 1.02, cy + r * 1.25);
      ctx.lineTo(cx + r * (1.55 + Math.sin(wa) * 0.35), cy + r * (0.35 - Math.cos(wa) * 0.25)); ctx.stroke();
      circ(cx + r * (1.55 + Math.sin(wa) * 0.35), cy + r * (0.32 - Math.cos(wa) * 0.25), r * 0.24, skin);
    }
    // neck + ears + head
    ctx.fillStyle = skin; ctx.fillRect(cx - r * 0.22, cy + r * 0.62, r * 0.44, r * 0.42);
    circ(cx - r * 0.96, cy + r * 0.08, r * 0.2, skin); circ(cx + r * 0.96, cy + r * 0.08, r * 0.2, skin);
    var img = photoImg(photoUrl);
    if (img) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      return;
    }
    ell(cx, cy, r * 0.94, r * 1.02, skin);
    ell(cx - r * 0.55, cy + r * 0.42, r * 0.24, r * 0.14, 'rgba(244,114,182,.5)');
    ell(cx + r * 0.55, cy + r * 0.42, r * 0.24, r * 0.14, 'rgba(244,114,182,.5)');
    // hair variants
    ctx.fillStyle = hair;
    if (style === 0) { // cap of hair
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.12, r * 0.98, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(cx, cy - r * 0.62, cx - r * 0.96, cy - r * 0.1); ctx.closePath(); ctx.fill();
    } else if (style === 1) { // bun
      circ(cx, cy - r * 1.12, r * 0.42, hair);
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.18, r * 0.97, Math.PI, Math.PI * 2); ctx.quadraticCurveTo(cx, cy - r * 0.55, cx - r * 0.97, cy - r * 0.18); ctx.closePath(); ctx.fill();
    } else if (style === 2) { // long sides
      rr(cx - r * 1.12, cy - r * 0.75, r * 0.42, r * 2.1, r * 0.2); ctx.fill();
      rr(cx + r * 0.7, cy - r * 0.75, r * 0.42, r * 2.1, r * 0.2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.15, r * 1.0, Math.PI * 0.95, Math.PI * 2.05); ctx.quadraticCurveTo(cx + r * 0.3, cy - r * 0.75, cx - r * 0.98, cy - r * 0.2); ctx.closePath(); ctx.fill();
    } else if (style === 3) { // spiky
      for (var s = -2; s <= 2; s++) { ctx.beginPath(); ctx.moveTo(cx + s * r * 0.36 - r * 0.2, cy - r * 0.72); ctx.lineTo(cx + s * r * 0.4, cy - r * (1.35 - Math.abs(s) * 0.14)); ctx.lineTo(cx + s * r * 0.36 + r * 0.22, cy - r * 0.7); ctx.closePath(); ctx.fill(); }
    } else if (style === 4) { // flat cap / beanie
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.28, r * 1.0, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
      rr(cx - r * 1.02, cy - r * 0.42, r * 2.04, r * 0.24, r * 0.1); ctx.fill();
      circ(cx, cy - r * 1.3, r * 0.2, outfit);
    } else { // side sweep + glasses sometimes
      ctx.beginPath(); ctx.arc(cx - r * 0.1, cy - r * 0.2, r * 0.99, Math.PI * 0.9, Math.PI * 2.02); ctx.quadraticCurveTo(cx + r * 0.75, cy - r * 0.5, cx - r * 0.95, cy - r * 0.05); ctx.closePath(); ctx.fill();
    }
    // eyes (blink), brows, nose, mouth
    var blink = ((now / 2700 + (h % 13) / 13) % 1) < 0.035 || mood === 'sleepy';
    var ey = cy + r * 0.02, ex = r * 0.36;
    ctx.strokeStyle = '#33241a'; ctx.lineWidth = Math.max(2.5, r * 0.07); ctx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      if (mood === 'worried') { ctx.moveTo(cx + sd * ex - r * 0.16, ey - r * 0.34); ctx.lineTo(cx + sd * ex + r * 0.16, ey - r * 0.22); }
      else { ctx.moveTo(cx + sd * ex - r * 0.17, ey - r * 0.3); ctx.quadraticCurveTo(cx + sd * ex, ey - r * 0.42, cx + sd * ex + r * 0.17, ey - r * 0.3); }
      ctx.stroke();
    });
    if (blink || mood === 'excited') {
      ctx.lineWidth = Math.max(3, r * 0.09);
      [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.arc(cx + sd * ex, ey + r * 0.08, r * 0.16, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke(); });
    } else {
      [-1, 1].forEach(function (sd) {
        ell(cx + sd * ex, ey, r * 0.17, r * 0.21, '#fff');
        var p2lx = window.__p2look ? window.__p2look.x * r * 0.06 : 0; // pass-2 passengers watch the street roll by
        circ(cx + sd * ex + r * 0.03 + p2lx, ey + r * 0.03, r * 0.1, '#33241a');
        circ(cx + sd * ex + r * 0.07 + p2lx, ey - r * 0.04, r * 0.035, '#fff');
      });
    }
    if (style === 5 || h % 5 === 2) { // glasses
      ctx.strokeStyle = 'rgba(30,30,40,.85)'; ctx.lineWidth = Math.max(2.5, r * 0.06);
      [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.arc(cx + sd * ex, ey, r * 0.3, 0, Math.PI * 2); ctx.stroke(); });
      ctx.beginPath(); ctx.moveTo(cx - ex + r * 0.3, ey); ctx.lineTo(cx + ex - r * 0.3, ey); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(160,100,60,.8)'; ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.beginPath(); ctx.moveTo(cx + r * 0.04, cy + r * 0.18); ctx.quadraticCurveTo(cx + r * 0.13, cy + r * 0.34, cx, cy + r * 0.4); ctx.stroke();
    ctx.strokeStyle = '#8a3b2e'; ctx.fillStyle = '#8a3b2e'; ctx.lineWidth = Math.max(3, r * 0.08);
    if (mood === 'excited' || mood === 'proud') {
      ctx.beginPath(); ctx.arc(cx, cy + r * 0.48, r * 0.3, Math.PI * 0.08, Math.PI * 0.92); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(cx - r * 0.26, cy + r * 0.5, r * 0.52, r * 0.11);
      ell(cx, cy + r * 0.72, r * 0.15, r * 0.08, '#e56b7f');
    } else if (mood === 'worried') {
      ctx.beginPath(); ctx.arc(cx, cy + r * 0.78, r * 0.2, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (mood === 'sleepy') {
      ell(cx, cy + r * 0.6, r * 0.12, r * 0.16, '#8a3b2e');
    } else {
      ctx.beginPath(); ctx.arc(cx, cy + r * 0.42, r * 0.3, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    }
  }
  function drawHeart(x, y, s, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, s * 0.85);
    ctx.bezierCurveTo(-s * 1.25, -s * 0.05, -s * 0.62, -s * 1.05, 0, -s * 0.42);
    ctx.bezierCurveTo(s * 0.62, -s * 1.05, s * 1.25, -s * 0.05, 0, s * 0.85); ctx.fill(); ctx.restore();
  }
  function drawStar(x, y, s, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = color; ctx.beginPath();
    for (var i = 0; i < 10; i++) { var rad = i % 2 ? s * 0.45 : s, a = i * Math.PI / 5 - Math.PI / 2; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function burst(x, y, n, type) {
    var cols = ['#f43f5e', '#f59e0b', '#22c55e', '#38bdf8', '#a78bfa', '#fde68a'];
    for (var i = 0; i < n && fx.parts.length < 260; i++) {
      fx.parts.push({ x: x + (Math.random() - 0.5) * 130, y: y + (Math.random() - 0.5) * 60,
        vx: (Math.random() - 0.5) * 3.4, vy: -(1.2 + Math.random() * 3.2), life: 1,
        decay: 0.008 + Math.random() * 0.012, type: type || 'confetti',
        color: cols[(Math.random() * cols.length) | 0], size: 9 + Math.random() * 15, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.22 });
    }
  }
  function floater(text, x, y, color) {
    fx.floats.push({ text: text, x: x, y: y - fx.floats.length * 48, color: color || '#fff', life: 1 });
    if (fx.floats.length > 7) fx.floats.shift();
  }
  function excite() { fx.excitedUntil = Date.now() + 2600; }
  function drawParts() {
    fx.parts = fx.parts.filter(function (p) { return p.life > 0; });
    fx.parts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.type === 'heart' ? -0.035 : 0.075; p.vx *= 0.99; p.rot += p.vr; p.life -= p.decay;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
      if (p.type === 'heart') drawHeart(p.x, p.y, p.size * 0.8, p.color, Math.sin(p.rot) * 0.35);
      else if (p.type === 'star') drawStar(p.x, p.y, p.size * 0.75, p.color, p.rot);
      else { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); }
    });
    ctx.globalAlpha = 1;
    fx.floats = fx.floats.filter(function (f) { return f.life > 0; });
    fx.floats.forEach(function (f) {
      f.y -= 1.15; f.life -= 0.011;
      ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.8));
      ctx.font = '900 40px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(20,16,40,.75)'; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;
  }
  var SHOPS = {
    london: ['CAFÉ', 'BOOKS', 'TEA ROOM', 'BAKERY', 'FLORIST', 'PUB'],
    bangkok: ['NOODLES', 'MARKET', 'CAFÉ', 'SILK', 'FRUIT', 'SPA'],
    toronto: ['COFFEE', 'BOOKS', 'DELI', 'BAKERY', 'FLORIST', 'DINER'],
    tokyo: ['RAMEN', 'CAFÉ', 'BOOKS', 'SUSHI', 'TOYS', 'BAKERY']
  };
  function drawLandmark(key, x, base, col) {
    ctx.fillStyle = col;
    if (key === 'toronto') { ctx.fillRect(x, base - 330, 16, 330); ell(x + 8, base - 268, 34, 20, col); ctx.fillRect(x + 5, base - 392, 6, 66); }
    else if (key === 'tokyo') { ctx.beginPath(); ctx.moveTo(x - 46, base); ctx.lineTo(x, base - 320); ctx.lineTo(x + 46, base); ctx.lineTo(x + 26, base); ctx.lineTo(x, base - 190); ctx.lineTo(x - 26, base); ctx.closePath(); ctx.fill(); ctx.fillRect(x - 3, base - 378, 6, 62); }
    else if (key === 'bangkok') { for (var i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + i * 58 - 26, base); ctx.lineTo(x + i * 58, base - 240 - (i === 0 ? 90 : 0)); ctx.lineTo(x + i * 58 + 26, base); ctx.closePath(); ctx.fill(); } }
    else { ctx.fillRect(x - 26, base - 300, 52, 300); ctx.beginPath(); ctx.moveTo(x - 34, base - 300); ctx.lineTo(x, base - 392); ctx.lineTo(x + 34, base - 300); ctx.closePath(); ctx.fill(); circ(x, base - 248, 19, 'rgba(255,244,200,.92)'); ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, base - 248); ctx.lineTo(x, base - 262); ctx.moveTo(x, base - 248); ctx.lineTo(x + 11, base - 244); ctx.stroke(); }
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height, t = theme(), gold = isGolden();
    var moving = state.phase === 'travelling', stalled = state.phase === 'stalled';
    var excited = now < fx.excitedUntil || gold || state.phase === 'celebrating';
    // --- sky, sun, clouds, birds
    var sky = ctx.createLinearGradient(0, 0, 0, 660);
    sky.addColorStop(0, t.sky[0]); sky.addColorStop(1, t.sky[1]);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    var sunX = 918, sunY = 118;
    var glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
    glow.addColorStop(0, 'rgba(255,236,170,.95)'); glow.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = glow; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
    circ(sunX, sunY, 52, '#fff3c4'); circ(sunX, sunY, 44, '#ffe58a');
    ctx.strokeStyle = 'rgba(70,90,120,.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (var b = 0; b < 5; b++) {
      var bx = ((b * 263 + now / 46) % 1240) - 80, by = 92 + (b % 3) * 44 + Math.sin(now / 300 + b) * 6, fl = Math.sin(now / 130 + b * 2) * 7;
      ctx.beginPath(); ctx.moveTo(bx - 17, by + fl); ctx.quadraticCurveTo(bx - 5, by - 8, bx, by); ctx.quadraticCurveTo(bx + 5, by - 8, bx + 17, by + fl); ctx.stroke();
    }
    for (var c = 0; c < 6; c++) {
      var cx = ((c * 241 - state.distance * 0.16 - now / 240) % 1320 + 1320) % 1320 - 130, cy = 74 + (c % 3) * 62, s = 0.75 + (c % 3) * 0.28;
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ell(cx, cy, 74 * s, 27 * s, 'rgba(255,255,255,.92)'); circ(cx - 38 * s, cy + 4, 30 * s, 'rgba(255,255,255,.92)');
      circ(cx + 6 * s, cy - 18 * s, 38 * s, 'rgba(255,255,255,.95)'); circ(cx + 46 * s, cy + 3, 28 * s, 'rgba(255,255,255,.92)');
      ell(cx, cy + 14 * s, 62 * s, 15 * s, 'rgba(210,228,245,.8)');
    }
    // --- far skyline + landmark
    ctx.fillStyle = 'rgba(90,115,150,.5)';
    for (var i = 0; i < 10; i++) {
      var fw = 128, fxX = ((i * fw - state.distance * 0.22) % (W + fw) + W + fw) % (W + fw) - fw;
      var fh = 190 + ((i * 89) % 190);
      ctx.fillRect(fxX, 648 - fh, fw - 18, fh);
      if (i % 3 === 0) ctx.fillRect(fxX + 34, 648 - fh - 34, 34, 36);
    }
    drawLandmark(state.themeKey, 128, 648, 'rgba(70,95,135,.62)');
    // --- near shop row
    var shops = SHOPS[state.themeKey] || SHOPS.london;
    var palettes = [['#f2c48d', '#c96f4a'], ['#a8c8e8', '#4a6fa5'], ['#f4a9b8', '#b84a6e'], ['#b5d99c', '#5a8a4a'], ['#e8d8a8', '#a8842c'], ['#c9b8e8', '#6e5aa8']];
    for (var j = 0; j < 7; j++) {
      var bw = 176, bx2 = ((j * bw - state.distance * 0.55) % (W + bw) + W + bw) % (W + bw) - bw;
      var bh = 360 + ((j * 71) % 140), top = 648 - bh, pal = palettes[j % palettes.length];
      ctx.fillStyle = pal[0]; ctx.fillRect(bx2, top, bw - 12, bh);
      ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(bx2 + bw - 34, top, 22, bh);
      ctx.fillStyle = pal[1]; ctx.beginPath(); ctx.moveTo(bx2 - 6, top + 4); ctx.lineTo(bx2 + (bw - 12) / 2, top - 40); ctx.lineTo(bx2 + bw - 6, top + 4); ctx.closePath(); ctx.fill();
      // windows
      for (var wy = 0; wy < 3; wy++) for (var wx = 0; wx < 3; wx++) {
        var lit = (j + wy * 2 + wx) % 3 !== 0;
        ctx.fillStyle = '#fff7e0'; ctx.fillRect(bx2 + 18 + wx * 48, top + 30 + wy * 62, 34, 44);
        ctx.fillStyle = lit ? '#ffd97a' : '#9fc4e0'; ctx.fillRect(bx2 + 21 + wx * 48, top + 33 + wy * 62, 28, 38);
        ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.fillRect(bx2 + 21 + wx * 48, top + 33 + wy * 62, 12, 38);
      }
      // shopfront + awning + sign
      ctx.fillStyle = 'rgba(40,30,50,.85)'; ctx.fillRect(bx2 + 12, 560, bw - 36, 88);
      ctx.fillStyle = 'rgba(255,214,140,.9)'; ctx.fillRect(bx2 + 20, 586, bw - 84, 54);
      ctx.fillStyle = pal[1]; ctx.fillRect(bx2 + bw - 58, 586, 34, 62);
      for (var aw = 0; aw < 6; aw++) { ctx.fillStyle = aw % 2 ? '#fff' : pal[1]; ctx.beginPath(); ctx.moveTo(bx2 + 8 + aw * 26, 560); ctx.lineTo(bx2 + 34 + aw * 26, 560); ctx.lineTo(bx2 + 28 + aw * 26, 584); ctx.lineTo(bx2 + 2 + aw * 26, 584); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = pal[1]; rr(bx2 + 22, 516, bw - 56, 40, 9); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(shops[j % shops.length], bx2 + (bw - 12) / 2, 545);
    }
    // trees + lamps (mid layer)
    for (var tr = 0; tr < 5; tr++) {
      var tx = ((tr * 283 + 120 - state.distance * 0.8) % (W + 200) + W + 200) % (W + 200) - 100;
      ctx.fillStyle = '#6b4a2f'; ctx.fillRect(tx - 7, 566, 14, 86);
      circ(tx, 516, 52, '#3e8a4f'); circ(tx - 40, 544, 36, '#4da35e'); circ(tx + 40, 544, 36, '#357a45'); circ(tx, 478, 34, '#57b06a');
      circ(tx - 22, 506, 6, '#f43f5e'); circ(tx + 26, 528, 6, '#f59e0b'); circ(tx + 4, 486, 6, '#f43f5e');
    }
    // overhead wire + poles
    ctx.strokeStyle = 'rgba(30,36,52,.8)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 196); ctx.quadraticCurveTo(W / 2, 224, W, 196); ctx.stroke();
    for (var pl = 0; pl < 3; pl++) {
      var px = ((pl * 470 + 60 - state.distance * 0.9) % (W + 240) + W + 240) % (W + 240) - 120;
      ctx.fillStyle = '#374151'; ctx.fillRect(px, 196, 12, 456);
      ctx.fillRect(px - 52, 196, 116, 10);
      circ(px + 6, 250, 13, '#fff2c0'); ctx.strokeStyle = '#374151'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(px + 6, 206); ctx.lineTo(px + 6, 238); ctx.stroke();
    }
    // --- ground: street, tracks, platform foreground
    ctx.fillStyle = '#565d6b'; ctx.fillRect(0, 648, W, 150);
    ctx.fillStyle = '#454c5a'; ctx.fillRect(0, 648, W, 16);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (var d = 0; d < 10; d++) { var dx = ((d * 128 - state.distance * 1.15) % (W + 128) + W + 128) % (W + 128) - 64; ctx.fillRect(dx, 700, 64, 9); }
    // sleepers + rails
    ctx.fillStyle = '#4a3826';
    for (var sl = 0; sl < 16; sl++) { var sx = ((sl * 76 - state.distance * 1.3) % (W + 76) + W + 76) % (W + 76) - 38; ctx.fillRect(sx, 756, 44, 15); }
    ctx.fillStyle = '#c8d2de'; ctx.fillRect(0, 750, W, 8); ctx.fillRect(0, 774, W, 8);
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(0, 750, W, 3); ctx.fillRect(0, 774, W, 3);
    var plat = ctx.createLinearGradient(0, 798, 0, H);
    plat.addColorStop(0, '#d9c9a8'); plat.addColorStop(1, '#b39b72');
    ctx.fillStyle = plat; ctx.fillRect(0, 798, W, H - 798);
    ctx.fillStyle = '#f5c542'; ctx.fillRect(0, 798, W, 14);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    for (var td = 0; td < 27; td++) circ(22 + td * 40, 805, 5, 'rgba(120,90,20,.65)');
    ctx.strokeStyle = 'rgba(120,95,60,.4)'; ctx.lineWidth = 3;
    for (var pv = 0; pv < 9; pv++) { ctx.beginPath(); ctx.moveTo(pv * 135, 824); ctx.lineTo(pv * 135 - 40, H); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, 884); ctx.lineTo(W, 884); ctx.stroke();

    // --- TRAM
    var tramX = 52, tramY = 292, tramW = 976, tramH = 404;
    var bob = moving ? Math.sin(now / 150) * 3.5 : Math.sin(now / 900) * 1.2;
    var body = gold ? '#f59e0b' : t.livery, trim = gold ? '#fde68a' : t.livery2;
    ell(tramX + tramW / 2, 788, tramW * 0.52, 30, 'rgba(0,0,0,.35)');
    ctx.save(); ctx.translate(0, bob);
    if (moving) { // speed lines
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      for (var sp = 0; sp < 6; sp++) {
        var sy = 360 + sp * 56, off = ((now / 3 + sp * 173) % 340);
        ctx.beginPath(); ctx.moveTo(tramX - 26 - off * 0.4, sy); ctx.lineTo(tramX - 96 - off * 0.4, sy); ctx.stroke();
      }
    }
    // bogies + wheels
    [tramX + 150, tramX + tramW - 190].forEach(function (bx3) {
      ctx.fillStyle = '#232936'; rr(bx3 - 92, tramY + tramH - 26, 184, 52, 16); ctx.fill();
      [-52, 52].forEach(function (wo) {
        var wx2 = bx3 + wo, wy2 = tramY + tramH + 34;
        circ(wx2, wy2, 37, '#1c2230'); circ(wx2, wy2, 27, '#39435a');
        ctx.strokeStyle = '#9fb2c8'; ctx.lineWidth = 6;
        for (var sk = 0; sk < 4; sk++) { var a2 = state.distance / 34 + sk * Math.PI / 2; ctx.beginPath(); ctx.moveTo(wx2, wy2); ctx.lineTo(wx2 + Math.cos(a2) * 24, wy2 + Math.sin(a2) * 24); ctx.stroke(); }
        circ(wx2, wy2, 10, '#d7e2ee');
      });
    });
    // body shell
    var bg = ctx.createLinearGradient(0, tramY, 0, tramY + tramH);
    bg.addColorStop(0, gold ? '#fbbf24' : body); bg.addColorStop(0.55, body); bg.addColorStop(1, gold ? '#d97706' : 'rgba(0,0,0,.28)');
    ctx.fillStyle = bg; rr(tramX, tramY, tramW, tramH, 54); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.2)'; rr(tramX + 14, tramY + 12, tramW - 28, 66, 40); ctx.fill();
    ctx.fillStyle = trim; ctx.fillRect(tramX + 6, tramY + tramH - 92, tramW - 12, 34);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(tramX + 6, tramY + tramH - 58, tramW - 12, 58);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (var rv = 0; rv < 14; rv++) circ(tramX + 44 + rv * 68, tramY + tramH - 75, 5, 'rgba(0,0,0,.3)');
    // roof + pantograph + sparks
    ctx.fillStyle = '#3a4356'; rr(tramX + 52, tramY - 30, tramW - 104, 40, 18); ctx.fill();
    ctx.fillStyle = '#59667e'; rr(tramX + 300, tramY - 48, 190, 24, 10); ctx.fill(); rr(tramX + 560, tramY - 48, 150, 24, 10); ctx.fill();
    ctx.strokeStyle = '#1c2230'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tramX + 470, tramY - 28); ctx.lineTo(tramX + 545, tramY - 92); ctx.lineTo(tramX + 620, tramY - 28);
    ctx.moveTo(tramX + 500, tramY - 62); ctx.lineTo(tramX + 590, tramY - 62); ctx.stroke();
    ctx.fillStyle = '#1c2230'; ctx.fillRect(tramX + 468, tramY - 104, 154, 12);
    if (moving && Math.random() < 0.4) burst(tramX + 545, tramY - 100, 2, 'star');
    if (gold) { for (var gs = 0; gs < 9; gs++) drawStar(tramX + 70 + gs * 106, tramY + 26 + Math.sin(now / 240 + gs * 1.7) * 7, 15, '#fff7cc', now / 500 + gs); }
    // destination blind + route roundel + bell + headlight
    ctx.fillStyle = '#171d2b'; rr(tramX + 268, tramY + 24, 440, 52, 14); ctx.fill();
    ctx.strokeStyle = trim; ctx.lineWidth = 4; rr(tramX + 268, tramY + 24, 440, 52, 14); ctx.stroke();
    ctx.fillStyle = '#ffd97a'; ctx.font = '900 33px system-ui, sans-serif'; ctx.textAlign = 'center';
    var dest = state.phase === 'celebrating' ? 'ROUTE COMPLETE!' : (state.phase === 'atStation' ? currentStationName() : '→ ' + nextStationName());
    ctx.fillText(dest.slice(0, 24), tramX + 488, tramY + 61);
    circ(tramX + 96, tramY + 50, 36, '#fff'); circ(tramX + 96, tramY + 50, 30, body);
    ctx.fillStyle = '#fff'; ctx.font = '900 34px system-ui, sans-serif'; ctx.fillText(String(state.stationIdx + 1), tramX + 96, tramY + 62);
    circ(tramX + tramW - 66, tramY + 50, 25, '#f5c542'); ell(tramX + tramW - 66, tramY + 40, 13, 9, '#ffe58a');
    ctx.fillStyle = '#8a6a1c'; ctx.fillRect(tramX + tramW - 72, tramY + 70, 12, 12);
    var hl = ctx.createRadialGradient(tramX + tramW - 30, tramY + 300, 4, tramX + tramW - 30, tramY + 300, 90);
    hl.addColorStop(0, 'rgba(255,240,180,.95)'); hl.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = hl; ctx.fillRect(tramX + tramW - 130, tramY + 205, 190, 190);
    circ(tramX + tramW - 34, tramY + 300, 21, '#fff3c4'); ctx.strokeStyle = '#39435a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(tramX + tramW - 34, tramY + 300, 21, 0, Math.PI * 2); ctx.stroke();

    // passengers data
    var names = state.boardOrder.filter(function (n) { return state.passengers[n]; });
    var npc = !names.length;
    if (npc) names = SETTINGS.npcPassengers.slice();
    var mood = stalled ? 'worried' : (excited ? 'excited' : 'happy');
    // passenger windows
    for (var w = 0; w < 4; w++) {
      var wx3 = tramX + 44 + w * 176, wy3 = tramY + 96, ww = 158, wh = 206;
      var ig = ctx.createLinearGradient(0, wy3, 0, wy3 + wh);
      ig.addColorStop(0, '#fff3d6'); ig.addColorStop(1, '#f2c48d');
      ctx.fillStyle = ig; rr(wx3, wy3, ww, wh, 20); ctx.fill();
      ctx.save(); rr(wx3, wy3, ww, wh, 20); ctx.clip();
      // interior: seat, hanging strap, poster
      ctx.fillStyle = 'rgba(150,60,60,.85)'; rr(wx3 + 14, wy3 + 128, ww - 28, 86, 16); ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,30,.8)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(wx3 + ww - 26, wy3); ctx.lineTo(wx3 + ww - 26, wy3 + 34); ctx.stroke();
      ctx.beginPath(); ctx.arc(wx3 + ww - 26, wy3 + 46, 12, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(56,130,190,.85)'; rr(wx3 + 10, wy3 + 12, 44, 56, 6); ctx.fill();
      drawStar(wx3 + 32, wy3 + 36, 14, '#ffe58a', 0.3);
      var pName = names[w % names.length];
      var pViewer = npc ? null : state.passengers[pName].viewer;
      drawBust(pName, wx3 + ww / 2, wy3 + 96, 52, now + w * 370, w === 1 && !excited && !stalled ? 'sleepy' : mood, excited || (state.phase === 'atStation' && w % 2 === 0), pViewer ? pViewer.photoUrl : '');
      // glass reflection
      ctx.fillStyle = 'rgba(190,225,255,.28)';
      ctx.beginPath(); ctx.moveTo(wx3 + 18, wy3 + wh); ctx.lineTo(wx3 + 78, wy3); ctx.lineTo(wx3 + 112, wy3); ctx.lineTo(wx3 + 52, wy3 + wh); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(20,24,38,.75)'; ctx.lineWidth = 6; rr(wx3, wy3, ww, wh, 20); ctx.stroke();
      // name plate
      ctx.fillStyle = 'rgba(20,24,38,.88)'; rr(wx3 + 12, wy3 + wh + 10, ww - 24, 38, 19); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center';
      var stamps = npc ? '' : ' ✦' + state.passengers[pName].stamps;
      ctx.fillText((pName + stamps).slice(0, 13), wx3 + ww / 2, wy3 + wh + 38);
    }
    // doors (open at station)
    var targetDoor = state.phase === 'atStation' || state.phase === 'celebrating' ? 1 : 0;
    fx.door += (targetDoor - fx.door) * 0.08;
    var doorX = tramX + 756, doorY = tramY + 96, doorW = 104, doorH = 272;
    ctx.fillStyle = '#2a1f16'; rr(doorX, doorY, doorW, doorH, 14); ctx.fill();
    var dg = ctx.createLinearGradient(0, doorY, 0, doorY + doorH);
    dg.addColorStop(0, '#ffe9bd'); dg.addColorStop(1, '#e8a85c');
    ctx.fillStyle = dg; rr(doorX + 5, doorY + 5, doorW - 10, doorH - 10, 11); ctx.fill();
    if (fx.door > 0.25) { // warm interior + step glow
      ctx.fillStyle = 'rgba(255,220,150,.55)'; ctx.beginPath();
      ctx.moveTo(doorX, doorY + doorH); ctx.lineTo(doorX + doorW, doorY + doorH); ctx.lineTo(doorX + doorW + 42, doorY + doorH + 58); ctx.lineTo(doorX - 42, doorY + doorH + 58); ctx.closePath(); ctx.fill();
    }
    var slide = fx.door * 44;
    [-1, 1].forEach(function (sd) {
      var px2 = doorX + doorW / 2 + (sd < 0 ? -52 - slide : slide);
      ctx.fillStyle = body; rr(px2, doorY, 52, doorH, 10); ctx.fill();
      ctx.fillStyle = '#cfe8f7'; rr(px2 + 9, doorY + 18, 34, 118, 9); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(px2 + 13, doorY + 18, 10, 118);
      ctx.fillStyle = trim; ctx.fillRect(px2 + 4, doorY + doorH - 52, 44, 14);
      ctx.strokeStyle = 'rgba(20,24,38,.6)'; ctx.lineWidth = 4; rr(px2, doorY, 52, doorH, 10); ctx.stroke();
    });
    // driver cab
    var cabX = tramX + 876, cabY = tramY + 96, cabW = 82, cabH = 206;
    var cg = ctx.createLinearGradient(0, cabY, 0, cabY + cabH);
    cg.addColorStop(0, '#e8f4ff'); cg.addColorStop(1, '#bcd9ef');
    ctx.fillStyle = cg; rr(cabX, cabY, cabW, cabH, 18); ctx.fill();
    ctx.save(); rr(cabX, cabY, cabW, cabH, 18); ctx.clip();
    var dn = driverName() || 'Momo';
    var dViewer = state.passengers[dn] ? state.passengers[dn].viewer : null;
    drawBust(dn, cabX + cabW / 2, cabY + 92, 40, now, stalled ? 'worried' : 'proud', false, dViewer ? dViewer.photoUrl : '');
    // driver cap over hair
    ctx.fillStyle = '#1f3556'; ctx.beginPath(); ctx.arc(cabX + cabW / 2, cabY + 66, 42, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
    rr(cabX + cabW / 2 - 46, cabY + 60, 92, 13, 6); ctx.fill();
    drawStar(cabX + cabW / 2, cabY + 42, 11, '#f5c542', 0);
    // control lever
    ctx.strokeStyle = '#39435a'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cabX + 16, cabY + cabH - 8); ctx.lineTo(cabX + 34, cabY + cabH - 52); ctx.stroke();
    circ(cabX + 36, cabY + cabH - 56, 10, '#e33e5a');
    ctx.fillStyle = 'rgba(190,225,255,.3)';
    ctx.beginPath(); ctx.moveTo(cabX + 8, cabY + cabH); ctx.lineTo(cabX + 44, cabY); ctx.lineTo(cabX + 64, cabY); ctx.lineTo(cabX + 28, cabY + cabH); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(20,24,38,.75)'; ctx.lineWidth = 6; rr(cabX, cabY, cabW, cabH, 18); ctx.stroke();
    ctx.fillStyle = '#f5c542'; rr(cabX - 12, cabY + cabH + 10, cabW + 24, 38, 19); ctx.fill();
    ctx.fillStyle = '#3a2a05'; ctx.font = '900 23px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(('★ ' + dn).slice(0, 10), cabX + cabW / 2, cabY + cabH + 37);
    // side lettering on skirt
    ctx.fillStyle = '#fff'; ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(gold ? '★ GOLDEN TRAM ★' : t.name.toUpperCase() + ' TRAM  •  ' + t.sign, tramX + 470, tramY + tramH - 20);
    ctx.restore();

    // --- station sign, bench, waiting riders (foreground depth)
    // hanging station sign (top-right, clear of tram + platform)
    ctx.strokeStyle = 'rgba(38,49,74,.85)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(742, 0); ctx.lineTo(742, 26); ctx.moveTo(1006, 0); ctx.lineTo(1006, 26); ctx.stroke();
    circ(712, 56, 34, '#fff'); circ(712, 56, 28, body);
    ctx.fillStyle = '#fff'; ctx.font = '900 31px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('T', 712, 67);
    ctx.fillStyle = '#26314a'; rr(754, 26, 300, 60, 14); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; rr(754, 26, 300, 60, 14); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(currentStationName().slice(0, 17), 904, 65);
    // bench + suitcase + pigeons
    ctx.fillStyle = '#7a4a2a'; rr(836, 852, 196, 18, 8); ctx.fill(); rr(836, 884, 196, 16, 8); ctx.fill();
    ctx.fillStyle = '#5a3620'; ctx.fillRect(852, 868, 14, 52); ctx.fillRect(1002, 868, 14, 52);
    ctx.fillStyle = '#b84a6e'; rr(756, 862, 62, 58, 10); ctx.fill();
    ctx.strokeStyle = '#7a2a44'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(787, 862, 17, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f5c542'; ctx.fillRect(756, 886, 62, 9);
    for (var pg = 0; pg < 3; pg++) {
      var pgx = 248 + pg * 68 + Math.sin(now / 700 + pg * 2.1) * 16, pgy = 918 + (pg % 2) * 22, peck = Math.max(0, Math.sin(now / 260 + pg * 2.4)) * 7;
      ell(pgx, pgy, 25, 17, '#8a93a8'); circ(pgx + 22, pgy - 13 + peck, 11, '#6e7a96');
      ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.moveTo(pgx + 32, pgy - 13 + peck); ctx.lineTo(pgx + 43, pgy - 9 + peck); ctx.lineTo(pgx + 32, pgy - 6 + peck); ctx.closePath(); ctx.fill();
      circ(pgx + 25, pgy - 16 + peck, 3, '#1c2230');
      ctx.fillStyle = '#6e7a96'; ctx.beginPath(); ctx.moveTo(pgx - 22, pgy - 4); ctx.lineTo(pgx - 44, pgy - 16); ctx.lineTo(pgx - 38, pgy + 6); ctx.closePath(); ctx.fill();
    }
    // waiting viewers standing on platform (foreground, left)
    var waitNames = Object.keys(state.waiting).slice(0, 3);
    waitNames.forEach(function (wn, wi) {
      var wxp = 150 + wi * 128, baseY = 952, s2 = 0.92 - wi * 0.07;
      ell(wxp, baseY + 4, 52 * s2, 12, 'rgba(0,0,0,.25)');
      // legs + shoes
      ctx.strokeStyle = '#33415e'; ctx.lineWidth = 21 * s2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(wxp - 13 * s2, baseY - 74 * s2); ctx.lineTo(wxp - 17 * s2, baseY - 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wxp + 13 * s2, baseY - 74 * s2); ctx.lineTo(wxp + 19 * s2, baseY - 8); ctx.stroke();
      ell(wxp - 20 * s2, baseY - 4, 19 * s2, 9 * s2, '#e33e5a'); ell(wxp + 23 * s2, baseY - 4, 19 * s2, 9 * s2, '#fff');
      drawBust(wn, wxp, baseY - 196 * s2, 47 * s2, now + wi * 500, 'happy', true, state.waiting[wn].photoUrl || '');
      ctx.fillStyle = 'rgba(20,24,38,.9)'; rr(wxp - 62, baseY - 272 * s2, 124, 36, 18); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 23px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(wn.slice(0, 9), wxp, baseY - 272 * s2 + 26);
      if (wi === 0) { // speech bubble
        ctx.fillStyle = '#fff'; rr(wxp + 44, baseY - 322 * s2, 132, 46, 16); ctx.fill();
        ctx.beginPath(); ctx.moveTo(wxp + 62, baseY - 278 * s2); ctx.lineTo(wxp + 44, baseY - 252 * s2); ctx.lineTo(wxp + 88, baseY - 278 * s2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#26314a'; ctx.font = '900 26px system-ui, sans-serif'; ctx.fillText(SETTINGS.boardingWord + '?', wxp + 110, baseY - 322 * s2 + 33);
      }
    });
    // route progress dots (bottom centre pill)
    ctx.fillStyle = 'rgba(20,24,38,.82)'; rr(392, 876, 360, 64, 32); ctx.fill();
    for (var st = 0; st < stations().length; st++) {
      var stx = 432 + st * 40, done = st < state.stationIdx, here = st === state.stationIdx;
      circ(stx, 908, here ? 14 + Math.sin(now / 220) * 2.5 : 10, done ? '#22c55e' : (here ? '#f5c542' : 'rgba(255,255,255,.4)'));
      if (done) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(stx - 5, 908); ctx.lineTo(stx - 1, 913); ctx.lineTo(stx + 6, 902); ctx.stroke(); }
      if (st < stations().length - 1) { ctx.fillStyle = done ? '#22c55e' : 'rgba(255,255,255,.3)'; ctx.fillRect(stx + 12, 905, 17, 6); }
    }
    // phase pill (top-left of scene, clear of station card)
    var phaseText = stalled ? '⛽ OUT OF GAS — likes refill!' :
      state.phase === 'atStation' ? '🚏 Doors open at ' + currentStationName() :
      state.phase === 'celebrating' ? '🎉 Route complete!' :
      '🚋 → ' + nextStationName() + '  ' + Math.round(state.legProgress * 100) + '%';
    ctx.font = '900 29px system-ui, sans-serif';
    var pw = Math.min(620, ctx.measureText(phaseText).width + 52);
    ctx.fillStyle = stalled ? 'rgba(185,28,28,.92)' : 'rgba(20,24,38,.82)';
    rr(28, 24, pw, 54, 27); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(phaseText, 54, 61);
    if (gold) { ctx.fillStyle = 'rgba(245,197,66,.95)'; rr(28, 90, 252, 48, 24); ctx.fill(); ctx.fillStyle = '#3a2a05'; ctx.font = '900 26px system-ui, sans-serif'; ctx.fillText('✨ GOLDEN TRAM', 52, 123); }
    drawParts();
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (words.indexOf(SETTINGS.boardingWord.toUpperCase()) !== -1) {
      queueFx.push({ run: function () { board(ev.viewer, 'comment'); } });
      return;
    }
    // Anyone else is shown waiting at the next station.
    if (!state.passengers[ev.viewer.name] && !state.waiting[ev.viewer.name]) {
      state.waiting[ev.viewer.name] = ev.viewer;
      feed.push({ viewer: ev.viewer, text: '💬 is waiting at ' + nextStationName() + ' — type ' + SETTINGS.boardingWord + ' to board!' });
      renderHud();
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var p = state.passengers[ev.viewer.name];
    if (p) p.likes += n;
    likeMeter.add(n); burst(300+Math.random()*480, 330, Math.min(7, 1+Math.ceil(n/6)), 'heart');
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var p = state.passengers[ev.viewer.name];
    if (p) p.gifts += (ev.coins || 0);
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          addGas(SETTINGS.smallGiftGas, ev.viewer.name);
          feed.push({ viewer: ev.viewer, text: '🎁 fuel can! +' + SETTINGS.smallGiftGas + ' gas ⛽' });
        } else if (ev.tier === 'medium') {
          state.expressPass = true;
          feed.push({ viewer: ev.viewer, text: '🎁 EXPRESS PASS! ⚡ The tram skips the next station stop!' });
        } else {
          state.goldenUntil = Date.now() + SETTINGS.goldenTramMs;
          addGas(SETTINGS.largeGiftGas, ev.viewer.name);
          feed.push({ viewer: ev.viewer, text: '🎁 GOLDEN TRAM! ✨ 60s golden skin + ' + SETTINGS.largeGiftGas + ' gas!' });
        }
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addGas(SETTINGS.shareGas, ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + SETTINGS.shareGas + ' gas ⛽' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    addGas(SETTINGS.followGas, ev.viewer.name);
    queueFx.push({ run: function () { board(ev.viewer, 'follow'); } });
    save();
  });
  TikLive.on('join', function (ev) {
    if (!state.passengers[ev.viewer.name] && !state.waiting[ev.viewer.name]) {
      state.waiting[ev.viewer.name] = ev.viewer;
      feed.push({ viewer: ev.viewer, text: 'joined — waiting at ' + nextStationName() + '. Type ' + SETTINGS.boardingWord + ' to board!' });
      renderHud();
    }
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(1, (now - lastTick) / 1000);
    lastTick = now;
    if (!TikLive.isConnected()) return; // disconnect: tram freezes, gas + passengers preserved
    if (state.phase === 'celebrating') return;
    // Empty room: autopilot gas trickle so the tram still tours.
    if (passengerCount() === 0) addGas(SETTINGS.autopilotTricklePerSec * dt, null);
    if (state.phase === 'atStation') {
      if (now >= state.dwellEndsAt) {
        if (state.gas > SETTINGS.departGasThreshold) depart();
        else statusEl.textContent = '⛽ Waiting for gas — likes refill the tank to depart!';
      }
      renderHud();
      return;
    }
    if (state.phase === 'travelling' || state.phase === 'stalled') {
      var moving = state.phase === 'travelling';
      if (moving) {
        state.gas = Math.max(0, state.gas - SETTINGS.gasConsumptionPerSec * dt);
        state.legProgress = Math.min(1, state.legProgress + dt / (SETTINGS.legDurationMs / 1000));
        state.distance += dt * 120;
        if (state.gas <= 0) {
          state.phase = 'stalled';
          state.stalls++;
          feed.push({ viewer: null, text: '⛽ Tank empty! Coasting to ' + nextStationName() + ' — likes refill the tank!' });
          TikLive.audio.sad();
        }
      } else {
        // Stalled: coast slowly to the next station, then wait there for gas.
        state.legProgress = Math.min(1, state.legProgress + dt * SETTINGS.stallCoastFraction / (SETTINGS.legDurationMs / 1000));
        state.distance += dt * 40;
        if (state.gas >= SETTINGS.departGasThreshold) {
          state.phase = 'travelling';
          feed.push({ viewer: null, text: '⛽ Tank refilled — tram rolling again!' });
        }
      }
      if (state.legProgress >= 1) arrive();
      renderHud();
    }
  }, 250);

  // ------------------------------------------------------------ boot
  document.getElementById('ct-station-name').textContent = currentStationName();
  document.getElementById('ct-station-sub').textContent = theme().sign + ' • Welcome to ' + theme().name + '!';
  renderHud();
  renderPassengers();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RIDE' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'RIDE please!' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'RIDE' }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'RIDE' }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'hello from the platform!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 15 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, gas: Math.round(state.gas),
        theme: state.themeKey, route: state.routeNumber,
        station: state.stationIdx + 1, stationName: currentStationName(),
        nextStation: nextStationName(), phase: state.phase,
        legProgress: Math.round(state.legProgress * 100),
        passengers: passengerCount(), waiting: waitingCount(),
        driver: driverName(), golden: isGolden(), expressPass: state.expressPass,
        routesCompleted: state.routesCompleted, totalStamps: state.totalStamps,
        stalls: state.stalls,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.gas = SETTINGS.gasCapacity;
      state.themeKey = 'london';
      state.routeNumber = 1;
      state.stationIdx = 0;
      state.phase = 'atStation';
      state.legProgress = 0;
      state.dwellEndsAt = Date.now() + SETTINGS.dwellMs;
      state.passengers = {};
      state.boardOrder = [];
      state.waiting = {};
      state.expressPass = false;
      state.goldenUntil = 0;
      state.routesCompleted = 0;
      state.totalStamps = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.stalls = 0;
      state.distance = 0;
      fx.parts = []; fx.floats = []; fx.door = 1;
      stationCardEl.classList.add('hidden');
      celebrationEl.classList.add('hidden');
      document.getElementById('ct-station-name').textContent = currentStationName();
      store.clear();
      renderHud(); renderPassengers();
    }
  });
})();

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#ct-canvas-wrap', cta: '#ct-cta', accent: '#0284c7', accent2: '#f59e0b',
  shape: 'streak', colors: ['#fbbf24','#7dd3fc','#ffffff','#fda4af','#a7f3d0'],
  grav: 0.05, drift: -2.2, rise: -0.15, heroLabel: '⛽ GAS IN TANK', prefix: '', suffix: ' / 100',
  combo: '🚋 LIKE ENGINE', scale: [523,587,659,698,784,880,1047,1175], leaderVerb: 'is driving the tram',
  labels: { like: 'GAS', share: '🔁 +10 GAS', follow: '➕ BOARDED +10 GAS',
    giftSmall: '⛽ +25 GAS', giftMedium: '🎫 EXPRESS PASS!', giftLarge: '✨ GOLDEN TRAM +100 GAS' },
  prompts: ['💬 Comment RIDE to board the tram!', '❤️ Likes are the gas — keep tapping!',
    '🎁 Gift = fuel · express pass · GOLDEN tram', '🔁 Share +10 gas · ➕ Follow boards you'],
  attract: ['💬 Comment RIDE to board with your photo', '❤️ Likes are gas — the tank burns as we roll',
    '🎁 A big gift turns the tram GOLDEN', '🏁 Top liker each leg gets to drive'],
  focal: function (ev) { return ev.type === 'gift' ? [0.5, 0.5] : [0.5, 0.62]; },
  commentLabel: function (ev) { return (ev.text || '').toUpperCase().indexOf('RIDE') !== -1 ? '🚋 BOARDED!' : null; },
  hero: function (s) { return { v: s.gas, danger: s.gas <= 18 && s.phase === 'travelling',
    sub: s.phase === 'stalled' ? '🛑 STALLED — tap likes for gas!' :
      'Next: ' + s.nextStation + ' · ' + s.legProgress + '% there · ' + s.passengers + ' aboard' }; },
  leader: function (s) { return s.driver ? '@' + s.driver : null; },
  tension: function (s) {
    if (s.phase === 'stalled') return '🛑 Tram stalled — likes = gas, tap!';
    if (s.gas <= 18 && s.phase === 'travelling') return '⛽ Running on fumes — ' + s.gas + ' gas left!';
    if (s.legProgress >= 90 && s.phase === 'travelling') return '🔔 Arriving at ' + s.nextStation + '!';
    if (s.golden) return '✨ GOLDEN TRAM rolling!';
    return null; },
  ended: function (p, s) { return p.phase !== 'celebrating' && s.phase === 'celebrating'; },
  recap: function (s) { return { title: '🏁 ROUTE ' + s.route + ' COMPLETE!',
    lines: ['🎟️ Stamps earned: ' + s.totalStamps, '🚋 Passengers aboard: ' + s.passengers,
      '🏆 Routes completed: ' + s.routesCompleted + (s.driver ? ' · driver @' + s.driver : '')] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

