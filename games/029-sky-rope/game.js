/* Sky Rope — tightrope walk between two rooftops at dusk. Chat tries to knock the walker off. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '029-sky-rope',
    attemptsPerRound: 3,        // falls allowed per round; 3 falls ends the round
    baseCrossSeconds: 75,       // crossing time at perfect balance (target 60-120s)
    balanceDriftSpeed: 1.0,     // multiplier on wind + noise drift
    balanceRecoverySpeed: 42,   // balance units/sec the streamer can correct at full input
    autoBalanceAssist: 0.15,    // gentle pull toward centre (0 = none, 1 = strong); streamer skill still matters
    baselineWindPerRound: 4,    // extra baseline wind units per round (round 1 = 6)
    baselineWindRound1: 6,
    safeAdvanceLimit: 55,       // walker only advances while |balance| < this
    pigeonNudge: 18,            // balance units a pigeon hit moves the walker
    ballNudge: 22,              // balance units a ball hit moves the walker
    windGustStrength: 25,       // wind force added by a medium-tier gift
    windGustMs: 4000,           // how long a wind gust lasts
    stormStrength: 45,          // wind force during a storm
    stormMs: 6000,              // how long a storm lasts
    stormCooldownMs: 20000,     // global cooldown on storms
    pigeonCooldownMs: 3000,     // per-type hazard rate limits
    ballCooldownMs: 3000,
    windCooldownMs: 5000,
    giftSmallHazard: 'alternate', // small tier: 'pigeon' | 'ball' | 'alternate' (alternates each gift)
    likeSteadyPerLike: 0.2,     // balance units recovered toward centre per batched like
    followBoost: 0.6,           // follow shrinks |balance| to this fraction (brief balance boost)
    fallOverlayMs: 2600,
    winOverlayMs: 4000
  };

  // ------------------------------------------------------------ state
  var state = {
    round: 1,
    attemptsLeft: SETTINGS.attemptsPerRound,
    balance: 0,               // -100 .. 100; |balance| >= 100 = fall
    progress: 0,              // 0..1 across the rope
    crossings: 0,
    falls: 0,
    wind: SETTINGS.baselineWindRound1, // current baseline wind force (signed, drifts slowly)
    windSign: 1,
    gustUntil: 0,
    gustStrength: 0,
    stormUntil: 0,
    hazards: [],              // flying hazards {kind, t, dur, fromX, fromY, viewerName}
    pigeonsCircling: 3,
    totalGifts: 0,
    totalLikes: 0,
    totalComments: 0,
    hazardsFired: 0,
    pigeonsFired: 0,
    ballsFired: 0,
    windsFired: 0,
    stormsFired: 0,
    falling: false,
    fallUntil: 0,
    smallAlt: false,          // alternator for small-tier gifts
    participants: {}
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    var pull = batch * SETTINGS.likeSteadyPerLike;
    state.balance = moveToward(state.balance, 0, pull);
    feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — the walker steadies a little' });
    renderHud();
    save();
  });

  var canvas = document.getElementById('sr-canvas');
  var ctx = canvas.getContext('2d');
  var distanceEl = document.getElementById('sr-distance');
  var attemptsEl = document.getElementById('sr-attempts');
  var windEl = document.getElementById('sr-wind');
  var crossedEl = document.getElementById('sr-crossed');
  var balanceMarkerEl = document.getElementById('sr-balance-marker');
  var roundLineEl = document.getElementById('sr-round-line');
  var statusEl = document.getElementById('sr-status');
  var hazardEl = document.getElementById('sr-hazard');
  var winOverlayEl = document.getElementById('sr-win-overlay');
  var fallOverlayEl = document.getElementById('sr-fall-overlay');
  document.getElementById('sr-feed').appendChild(feed.root);

  var mouseX = 540;      // streamer aim: mouse x across the stage (540 = centre)
  var keys = {};
  var rainDrops = [];
  var lightningUntil = 0;
  var lastTick = Date.now();

  // ------------------------------------------------------------ helpers
  function moveToward(v, target, amount) {
    if (v > target) return Math.max(target, v - amount);
    return Math.min(target, v + amount);
  }
  function baselineWind() {
    return SETTINGS.baselineWindRound1 + (state.round - 1) * SETTINGS.baselineWindPerRound;
  }
  function currentWindForce() {
    var f = state.wind;
    if (Date.now() < state.gustUntil) f += state.gustStrength;
    if (Date.now() < state.stormUntil) f += (Math.sin(Date.now() / 300) > 0 ? 1 : -1) * SETTINGS.stormStrength;
    return f;
  }
  function windLabel(f) {
    var a = Math.abs(f);
    if (a < 8) return 'Calm';
    if (a < 18) return 'Breeze ' + (f > 0 ? '▶' : '◀');
    if (a < 35) return 'Gusty ' + (f > 0 ? '▶▶' : '◀◀');
    return 'STORM ' + (f > 0 ? '▶▶▶' : '◀◀◀');
  }
  function walkerPos() {
    // Rope runs diagonally: near roof bottom-left to far roof top-right.
    var x0 = 190, y0 = 830, x1 = 890, y1 = 210;
    return {
      x: x0 + (x1 - x0) * state.progress,
      y: y0 + (y1 - y0) * state.progress
    };
  }
  function nudgeBalance(amount, who, what) {
    state.balance = Math.max(-100, Math.min(100, state.balance + amount));
    feed.push({ viewer: who ? { name: who } : null, text: what + ' — balance ' + (amount > 0 ? '+' : '') + Math.round(amount) });
    renderHud();
    save();
  }
  function spawnHazard(kind, viewer) {
    var w = walkerPos();
    var fromLeft = Math.random() < 0.5;
    state.hazards.push({
      kind: kind, t: 0, dur: kind === 'ball' ? 0.7 : 1.2,
      fromX: fromLeft ? -40 : 1120, fromY: w.y - 120,
      targetX: w.x, targetY: w.y - 40,
      viewerName: viewer ? viewer.name : 'Viewer'
    });
    state.hazardsFired++;
  }
  function doFall() {
    state.falling = true;
    state.fallUntil = Date.now() + 1200;
    state.falls++;
    state.attemptsLeft--;
    document.getElementById('sr-fall-sub').textContent =
      'The walker lost balance at ' + Math.round(state.progress * 100) + '% across. ' +
      (state.attemptsLeft > 0
        ? state.attemptsLeft + ' attempt' + (state.attemptsLeft === 1 ? '' : 's') + ' left — back to the near roof!'
        : 'No attempts left — new round, longer rope, stronger wind!');
    fallOverlayEl.classList.remove('hidden');
    TikLive.audio.sad();
    setTimeout(function () { fallOverlayEl.classList.add('hidden'); }, SETTINGS.fallOverlayMs);
    feed.push({ viewer: null, text: '🕸️ walker fell into the net! Attempts left: ' + state.attemptsLeft });
    state.progress = 0;
    state.balance = 0;
    state.gustUntil = 0;
    state.hazards = [];
    if (state.attemptsLeft <= 0) {
      state.round++;
      state.attemptsLeft = SETTINGS.attemptsPerRound;
      state.wind = baselineWind() * (Math.random() < 0.5 ? -1 : 1);
      statusEl.textContent = 'Round ' + state.round + ' — longer rope, stronger baseline wind. Step on!';
    }
    state.falling = false;
    renderHud();
    save();
  }
  function doCross() {
    state.crossings++;
    document.getElementById('sr-win-sub').textContent =
      'The walker made it across in round ' + state.round + '! ' + state.crossings +
      ' crossing' + (state.crossings === 1 ? '' : 's') + ' tonight. Next round: longer rope, stronger wind.';
    winOverlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    setTimeout(function () { winOverlayEl.classList.add('hidden'); }, SETTINGS.winOverlayMs);
    feed.push({ viewer: null, text: '🎉 CROSSED! The walker reached the far rooftop!' });
    state.round++;
    state.attemptsLeft = SETTINGS.attemptsPerRound;
    state.progress = 0;
    state.balance = 0;
    state.wind = baselineWind() * (Math.random() < 0.5 ? -1 : 1);
    state.hazards = [];
    renderHud();
    save();
  }
  function save() {
    store.save({
      round: state.round, attemptsLeft: state.attemptsLeft,
      balance: Math.round(state.balance),
      progress: Math.round(state.progress * 100) / 100,
      crossings: state.crossings, falls: state.falls,
      totalGifts: state.totalGifts, totalLikes: state.totalLikes,
      hazardsFired: state.hazardsFired
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    distanceEl.textContent = Math.round(state.progress * 100) + '%';
    attemptsEl.textContent = '●'.repeat(Math.max(0, state.attemptsLeft)) + '○'.repeat(Math.max(0, SETTINGS.attemptsPerRound - state.attemptsLeft));
    var f = currentWindForce();
    windEl.textContent = windLabel(f);
    crossedEl.textContent = String(state.crossings);
    balanceMarkerEl.style.left = ((state.balance + 100) / 200 * 100) + '%';
    balanceMarkerEl.style.background = Math.abs(state.balance) > 80 ? '#ef4444' : Math.abs(state.balance) > 55 ? '#f59e0b' : '#fbbf24';
    roundLineEl.textContent = 'Round ' + state.round + ' — rope ' + (1 + (state.round - 1) * 0.25).toFixed(2) + '× length, baseline wind ' + baselineWind();
    var active = [];
    if (Date.now() < state.stormUntil) active.push('⛈️ STORM');
    else if (Date.now() < state.gustUntil) active.push('💨 GUST');
    if (state.hazards.length) active.push('🐦 INCOMING');
    hazardEl.style.display = active.length ? 'block' : 'none';
    hazardEl.textContent = active.join('  •  ');
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Dusk sky.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(0.5, '#7c2d12'); sky.addColorStop(0.75, '#be185d'); sky.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Stars + moon.
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    for (var s = 0; s < 40; s++) {
      var sx = (s * 197) % W, sy = (s * 131) % 300;
      ctx.fillRect(sx, sy, 3, 3);
    }
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath(); ctx.arc(880, 110, 52, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(254,249,195,.25)';
    ctx.beginPath(); ctx.arc(880, 110, 80, 0, Math.PI * 2); ctx.fill();
    // City skyline silhouettes with lit windows.
    ctx.fillStyle = '#0f0a2e';
    var bx = 0;
    for (var b = 0; b < 14; b++) {
      var bw = 60 + ((b * 53) % 70), bh = 180 + ((b * 97) % 260);
      ctx.fillRect(bx, H - bh, bw, bh);
      ctx.fillStyle = 'rgba(251,191,36,.85)';
      for (var wnd = 0; wnd < 6; wnd++) {
        if ((b + wnd) % 3 === 0) ctx.fillRect(bx + 10 + (wnd % 3) * 22, H - bh + 24 + Math.floor(wnd / 3) * 44, 10, 14);
      }
      ctx.fillStyle = '#0f0a2e';
      bx += bw + 8;
    }
    // Rooftops: near (bottom-left) and far (top-right).
    ctx.fillStyle = '#312e81';
    ctx.fillRect(60, 830, 300, 150);
    ctx.fillStyle = '#4338ca';
    ctx.fillRect(60, 830, 300, 18);
    ctx.fillStyle = '#312e81';
    ctx.fillRect(780, 170, 300, 150);
    ctx.fillStyle = '#4338ca';
    ctx.fillRect(780, 170, 300, 18);
    // Rooftop details: water tower + antenna on far roof, AC unit on near roof.
    ctx.fillStyle = '#1e1b4b'; ctx.fillRect(830, 110, 60, 60); ctx.fillRect(850, 84, 20, 26);
    ctx.strokeStyle = '#a5b4fc'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(1010, 170); ctx.lineTo(1010, 90); ctx.stroke();
    ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(1010, 84, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e1b4b'; ctx.fillRect(120, 780, 90, 50);
    // Safety net under the rope.
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(540, 640, 420, 60, -0.18, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    for (var n = -6; n <= 6; n++) {
      ctx.moveTo(540 + n * 60, 640 - 60 * 0.18 * 0 - 20);
      ctx.lineTo(540 + n * 60, 640 + 20);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.08)';
    ctx.beginPath(); ctx.ellipse(540, 640, 420, 60, -0.18, 0, Math.PI * 2); ctx.fill();
    // Rope.
    ctx.strokeStyle = '#e7e5e4'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(190, 830); ctx.lineTo(890, 210); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(190, 838); ctx.lineTo(890, 218); ctx.stroke();
    // Circling pigeons (ambient).
    ctx.fillStyle = '#e5e7eb';
    for (var pg = 0; pg < state.pigeonsCircling; pg++) {
      var pa = now / 1400 + pg * 2.1;
      var px = 540 + Math.cos(pa) * 260, py = 420 + Math.sin(pa * 1.3) * 90;
      ctx.beginPath(); ctx.ellipse(px, py, 12, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(px - 10, py - 6, 8, 3, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(px + 10, py - 6, 8, 3, 0.5, 0, Math.PI * 2); ctx.fill();
    }
    // Flying hazards.
    state.hazards.forEach(function (hz) {
      var k = Math.min(1, hz.t / hz.dur);
      var hx = hz.fromX + (hz.targetX - hz.fromX) * k;
      var hy = hz.fromY + (hz.targetY - hz.fromY) * k + Math.sin(k * Math.PI) * -40;
      if (hz.kind === 'pigeon') {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath(); ctx.ellipse(hx, hy, 16, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(hx - 14, hy - 8, 11, 4, -0.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(hx + 14, hy - 8, 11, 4, 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(hx + 16, hy - 2, 4, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(hx, hy, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(hx - 5, hy - 5, 5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.fillText(hz.viewerName, hx, hy - 26);
    });
    // Walker on the rope (tilts with balance).
    var w = walkerPos();
    var tilt = (state.balance / 100) * 0.5;
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(tilt);
    // Balance pole.
    ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-70, -58); ctx.lineTo(70, -58); ctx.stroke();
    // Body.
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -96); ctx.lineTo(0, -40); ctx.stroke();
    // Head.
    ctx.fillStyle = '#fcd34d'; ctx.beginPath(); ctx.arc(0, -112, 16, 0, Math.PI * 2); ctx.fill();
    // Arms to pole.
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(0, -86); ctx.lineTo(-52, -60); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -86); ctx.lineTo(52, -60); ctx.stroke();
    // Legs: one foot on the rope.
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(-12, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(14, -4); ctx.stroke();
    ctx.restore();
    // Falling: walker drops toward the net (drawn below rope when falling).
    if (state.falling) {
      var fy = w.y + 120;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(w.x, fy, 16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(w.x, fy + 14); ctx.lineTo(w.x, fy + 60); ctx.stroke();
    }
    // Storm rain.
    if (now < state.stormUntil) {
      ctx.strokeStyle = 'rgba(186,230,253,.6)'; ctx.lineWidth = 3;
      if (!rainDrops.length) {
        for (var rd = 0; rd < 60; rd++) rainDrops.push({ x: Math.random() * W, y: Math.random() * H });
      }
      rainDrops.forEach(function (d) {
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 8, d.y + 26); ctx.stroke();
        d.y += 22; d.x -= 3;
        if (d.y > H) { d.y = -20; d.x = Math.random() * W; }
      });
      // Lightning flash.
      if (now < lightningUntil) {
        ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(0, 0, W, H);
      }
    } else { rainDrops = []; }
    // Distance markers along the rope.
    ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillText('START', 70, 800);
    ctx.fillText('FINISH', 900, 190);
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    state.participants[ev.viewer.name] = true;
    feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier;
    if (tier === 'small') {
      var kind = SETTINGS.giftSmallHazard;
      if (kind === 'alternate') { kind = state.smallAlt ? 'ball' : 'pigeon'; state.smallAlt = !state.smallAlt; }
      if (kind === 'pigeon') {
        if (!cooldowns.check('pigeon', SETTINGS.pigeonCooldownMs)) return;
        state.pigeonsFired++;
        queueFx.push({ run: function () { spawnHazard('pigeon', ev.viewer); } });
        feed.push({ viewer: ev.viewer, text: '🐦 sent a PIGEON at the walker!' });
      } else {
        if (!cooldowns.check('ball', SETTINGS.ballCooldownMs)) return;
        state.ballsFired++;
        queueFx.push({ run: function () { spawnHazard('ball', ev.viewer); } });
        feed.push({ viewer: ev.viewer, text: '⚾ threw a BALL at the walker!' });
      }
    } else if (tier === 'medium') {
      if (!cooldowns.check('wind', SETTINGS.windCooldownMs)) return;
      state.windsFired++;
      state.gustStrength = (Math.random() < 0.5 ? -1 : 1) * SETTINGS.windGustStrength;
      state.gustUntil = Date.now() + SETTINGS.windGustMs;
      feed.push({ viewer: ev.viewer, text: '💨 sent a WIND GUST! (' + (state.gustStrength > 0 ? 'pushing right' : 'pushing left') + ')' });
      TikLive.audio.pop();
    } else {
      if (!cooldowns.check('storm', SETTINGS.stormCooldownMs)) {
        feed.push({ viewer: ev.viewer, text: '⛈️ storm on cooldown — the sky needs a breather' });
        return;
      }
      state.stormsFired++;
      state.stormUntil = Date.now() + SETTINGS.stormMs;
      lightningUntil = Date.now() + 400;
      feed.push({ viewer: ev.viewer, text: '⛈️ sent a STORM! Rain, gusts and lightning!' });
      TikLive.audio.thud();
    }
    renderHud();
    save();
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('follow', function (ev) {
    state.participants[ev.viewer.name] = true;
    state.balance = state.balance * SETTINGS.followBoost;
    feed.push({ viewer: ev.viewer, text: '➕ followed — balance boost! The walker steadies.' });
    TikLive.audio.pop();
    renderHud();
    save();
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — the crowd cheers from the rooftops!' });
  });
  TikLive.on('join', function (ev) {
    state.participants[ev.viewer.name] = true;
    feed.push({ viewer: ev.viewer, text: 'joined the rooftops — send a gift to shake the rope! 🪢' });
  });

  // ------------------------------------------------------------ controls + loop
  canvas.addEventListener('pointermove', function (e) {
    var r = canvas.getBoundingClientRect();
    mouseX = (e.clientX - r.left) * (canvas.width / r.width);
  });
  function holdButton(el, key) {
    el.addEventListener('pointerdown', function (e) { e.preventDefault(); keys[key] = true; });
    el.addEventListener('pointerup', function () { keys[key] = false; });
    el.addEventListener('pointerleave', function () { keys[key] = false; });
  }
  holdButton(document.getElementById('sr-left-btn'), 'left');
  holdButton(document.getElementById('sr-right-btn'), 'right');
  window.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd') keys.right = true;
  });
  window.addEventListener('keyup', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd') keys.right = false;
  });

  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the walker mid-rope
    var now = Date.now();
    var dt = Math.min(0.5, (now - lastTick) / 1000);
    lastTick = now;
    if (state.falling) return;
    // Baseline wind slowly wanders; storm flickers lightning.
    if (Math.random() < dt * 0.2) state.wind = baselineWind() * (Math.random() < 0.5 ? -1 : 1);
    if (now < state.stormUntil && Math.random() < dt * 0.7) lightningUntil = now + 180;
    // Streamer correction: mouse position + keys.
    var mouseInput = (mouseX - 540) / 540; // -1..1, positive = correct right
    var keyInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    var input = Math.max(-1, Math.min(1, mouseInput + keyInput));
    // Balance physics: wind + noise drift, streamer correction, gentle assist.
    var noise = (Math.random() - 0.5) * 14;
    var drift = (currentWindForce() + noise) * SETTINGS.balanceDriftSpeed;
    state.balance += drift * dt;
    state.balance -= input * SETTINGS.balanceRecoverySpeed * dt;
    state.balance -= state.balance * SETTINGS.autoBalanceAssist * dt;
    state.balance = Math.max(-110, Math.min(110, state.balance));
    // Flying hazards arrive and nudge.
    state.hazards.forEach(function (hz) { hz.t += dt; });
    var arrived = state.hazards.filter(function (hz) { return hz.t >= hz.dur; });
    state.hazards = state.hazards.filter(function (hz) { return hz.t < hz.dur; });
    arrived.forEach(function (hz) {
      var dir = Math.random() < 0.5 ? -1 : 1;
      var amt = (hz.kind === 'pigeon' ? SETTINGS.pigeonNudge : SETTINGS.ballNudge) * dir;
      nudgeBalance(amt, hz.viewerName, hz.kind === 'pigeon' ? '🐦 pigeon hit!' : '⚾ ball hit!');
    });
    // Advance while balanced.
    if (Math.abs(state.balance) < SETTINGS.safeAdvanceLimit) {
      var speed = (1 / SETTINGS.baseCrossSeconds) * (1 - Math.abs(state.balance) / 110);
      state.progress += speed * dt;
    }
    // Fall or cross.
    if (Math.abs(state.balance) >= 100) { doFall(); return; }
    if (state.progress >= 1) { state.progress = 1; doCross(); return; }
    renderHud();
  }, 100);

  // ------------------------------------------------------------ boot
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'you can do it!' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 30 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'so close to the far roof!' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, round: state.round,
        balance: Math.round(state.balance * 10) / 10,
        progress: Math.round(state.progress * 1000) / 1000,
        attemptsLeft: state.attemptsLeft,
        crossings: state.crossings, falls: state.falls,
        wind: Math.round(currentWindForce() * 10) / 10,
        gustActive: Date.now() < state.gustUntil,
        stormActive: Date.now() < state.stormUntil,
        hazardsFired: state.hazardsFired,
        pigeonsFired: state.pigeonsFired, ballsFired: state.ballsFired,
        windsFired: state.windsFired, stormsFired: state.stormsFired,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        totalComments: state.totalComments,
        participants: Object.keys(state.participants).length
      };
    },
    reset: function () {
      state.round = 1;
      state.attemptsLeft = SETTINGS.attemptsPerRound;
      state.balance = 0;
      state.progress = 0;
      state.crossings = 0;
      state.falls = 0;
      state.wind = SETTINGS.baselineWindRound1;
      state.gustUntil = 0;
      state.stormUntil = 0;
      state.hazards = [];
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.totalComments = 0;
      state.hazardsFired = 0;
      state.pigeonsFired = 0;
      state.ballsFired = 0;
      state.windsFired = 0;
      state.stormsFired = 0;
      state.falling = false;
      state.participants = {};
      winOverlayEl.classList.add('hidden');
      fallOverlayEl.classList.add('hidden');
      statusEl.textContent = 'Move your mouse left / right (or ← → keys) to correct the sway. Walker only advances while balanced.';
      store.clear();
      renderHud();
    }
  });
})();
