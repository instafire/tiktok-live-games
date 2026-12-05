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
    TikLive.audio.fanfare();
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
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    var t = theme();
    // Sky.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, t.sky[0]); sky.addColorStop(1, t.sky[1]);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (var c = 0; c < 6; c++) {
      var cx = ((c * 211 + state.distance * 0.2) % 1200) - 60;
      ctx.beginPath(); ctx.ellipse(cx, 90 + (c % 3) * 55, 70, 26, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Scrolling buildings (two parallax layers).
    function buildings(baseY, hMin, hMax, speed, palette) {
      for (var i = 0; i < 9; i++) {
        var bw = 130;
        var bx = ((i * bw - state.distance * speed) % (W + bw)) - bw;
        var bh = hMin + ((i * 97) % (hMax - hMin));
        ctx.fillStyle = palette[i % palette.length];
        ctx.fillRect(bx, baseY - bh, bw - 14, bh);
        ctx.fillStyle = 'rgba(255, 244, 180, .9)';
        for (var wy = 0; wy < 3; wy++) {
          for (var wx = 0; wx < 3; wx++) {
            if ((i + wy + wx) % 3 !== 0) ctx.fillRect(bx + 16 + wx * 36, baseY - bh + 22 + wy * 42, 18, 24);
          }
        }
      }
    }
    buildings(560, 140, 260, 0.35, ['#5d6d7e', '#7d6608', '#6c3483', '#1a5276']);
    buildings(600, 200, 340, 0.7, ['#2c3e50', '#922b21', '#145a32', '#7e5109']);
    // Street.
    ctx.fillStyle = '#3a3a3a'; ctx.fillRect(0, 600, W, 280);
    ctx.fillStyle = '#f1c40f';
    for (var d = 0; d < 12; d++) {
      var dx = ((d * 110 - state.distance) % (W + 110)) - 55;
      ctx.fillRect(dx, 740, 60, 10);
    }
    // Station platform sign.
    ctx.fillStyle = '#1f2937'; ctx.fillRect(60, 470, 300, 90);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('🚏 ' + currentStationName(), 78, 528);
    // Tram (three-quarter side view, canvas-drawn; golden skin on large gift).
    var gold = isGolden();
    var body = gold ? '#f59e0b' : t.livery;
    var trim = gold ? '#fde68a' : t.livery2;
    var tramX = 180, tramY = 330, tramW = 760, tramH = 300;
    var bob = state.phase === 'travelling' ? Math.sin(now / 160) * 3 : 0;
    ctx.save();
    ctx.translate(0, bob);
    // Wheels + track shadow.
    ctx.fillStyle = '#111827'; ctx.fillRect(tramX - 20, tramY + tramH - 6, tramW + 40, 14);
    ctx.fillStyle = '#374151';
    [tramX + 110, tramX + tramW - 110].forEach(function (wx) {
      ctx.beginPath(); ctx.arc(wx, tramY + tramH + 8, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9ca3af'; ctx.beginPath(); ctx.arc(wx, tramY + tramH + 8, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#374151';
    });
    // Body.
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(tramX, tramY + 40);
    ctx.quadraticCurveTo(tramX, tramY, tramX + 50, tramY);
    ctx.lineTo(tramX + tramW - 50, tramY);
    ctx.quadraticCurveTo(tramX + tramW, tramY, tramX + tramW, tramY + 40);
    ctx.lineTo(tramX + tramW, tramY + tramH - 30);
    ctx.lineTo(tramX, tramY + tramH - 30);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = trim; ctx.fillRect(tramX, tramY + tramH - 58, tramW, 28);
    // Roof + pantograph.
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(tramX + 40, tramY - 14, tramW - 80, 16);
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(tramX + tramW / 2 - 60, tramY - 12); ctx.lineTo(tramX + tramW / 2, tramY - 70); ctx.lineTo(tramX + tramW / 2 + 60, tramY - 12); ctx.stroke();
    // Windows with passengers visible inside.
    var names = state.boardOrder.filter(function (n) { return state.passengers[n]; });
    if (!names.length) names = SETTINGS.npcPassengers.slice();
    var winCount = 5;
    for (var w = 0; w < winCount; w++) {
      var wx = tramX + 90 + w * 128, wy = tramY + 46;
      ctx.fillStyle = '#dbeafe';
      ctx.fillRect(wx, wy, 96, 110);
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 4; ctx.strokeRect(wx, wy, 96, 110);
      var pName = names[w % names.length];
      var pColor = TikLive.colorFor(pName);
      ctx.fillStyle = pColor;
      ctx.beginPath(); ctx.arc(wx + 48, wy + 62, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(pName.charAt(0).toUpperCase(), wx + 48, wy + 73);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillText(pName.slice(0, 9), wx + 48, wy + 132);
    }
    // Driver cab (front window, driver shown large with a cap).
    var cabX = tramX + tramW - 84, cabY = tramY + 46;
    ctx.fillStyle = '#dbeafe'; ctx.fillRect(cabX, cabY, 70, 110);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 4; ctx.strokeRect(cabX, cabY, 70, 110);
    var dn = driverName();
    if (dn) {
      ctx.fillStyle = TikLive.colorFor(dn);
      ctx.beginPath(); ctx.arc(cabX + 35, cabY + 58, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111827'; ctx.fillRect(cabX + 8, cabY + 26, 54, 14); // driver's cap
      ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(dn.charAt(0).toUpperCase(), cabX + 35, cabY + 68);
    }
    ctx.fillStyle = '#111827'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(gold ? '★ GOLDEN TRAM ★' : theme().name.toUpperCase() + ' TRAM', tramX + tramW / 2, tramY + tramH - 4);
    ctx.restore();
    // Gas warning + phase label.
    ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'left';
    if (state.phase === 'stalled') {
      ctx.fillStyle = '#ef4444';
      ctx.fillText('⛽ OUT OF GAS — coasting to ' + nextStationName() + '…', 40, 840);
    } else if (state.phase === 'atStation') {
      ctx.fillStyle = '#065f46';
      ctx.fillText('🚏 At ' + currentStationName() + ' — doors open', 40, 840);
    } else if (state.phase === 'celebrating') {
      ctx.fillStyle = '#92400e';
      ctx.fillText('🎉 Route complete!', 40, 840);
    } else {
      ctx.fillStyle = '#1f2937';
      ctx.fillText('🚋 En route to ' + nextStationName() + ' — ' + Math.round(state.legProgress * 100) + '%', 40, 840);
    }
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
    likeMeter.add(n);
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
      stationCardEl.classList.add('hidden');
      celebrationEl.classList.add('hidden');
      document.getElementById('ct-station-name').textContent = currentStationName();
      store.clear();
      renderHud(); renderPassengers();
    }
  });
})();
