/* Car Wash — first-person pressure-washer game. Chat throws mud, streamer washes it off. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '028-car-wash',
    roundLengthMs: 180000,      // timed rounds of 3 minutes (0 = endless mode, no timer)
    endlessMode: false,         // true: no timer; car is "done" at 100% and a new dirty car arrives
    startingDirt: 55,           // dirt units on a fresh car at round start (0-100)
    dirtPerRound: 8,            // extra starting dirt each new round (difficulty rises)
    mudPerComment: 4,           // dirt units added by one comment mud ball
    goldenMudDirt: 8,           // dirt units added by a follow's golden mud ball
    mudBucketDirt: 15,          // dirt units added by a medium-tier gift (mud bucket)
    commentCooldownMs: 5000,    // per-user cooldown between mud balls
    maxDirtPerSecond: 12,       // cap on dirt added per second (raid protection)
    washerPower: 14,            // dirt units removed per second of spraying at full pressure
    washRadius: 95,             // spray cleaning radius in canvas px
    likePressureWindowMs: 4000, // likes keep pressure boosted this long after a batch
    likePressurePerBatch: 0.04, // pressure multiplier gained per like in a batch (capped)
    maxPressure: 3,             // pressure multiplier cap
    foamBurstClean: 12,         // dirt units removed by a foam burst (small gift / share)
    secondWasherMs: 25000,      // how long a large gift's second washer auto-cleans
    secondWasherPower: 6,       // dirt units per second removed by the second washer
    autoMudDripMs: 9000,        // empty-room drip: one small splat this often so it is never trivial
    autoMudDripDirt: 2,
    giftSmall: 'foam',          // small tier role: 'foam' (help) or 'mud' (hazard)
    giftMedium: 'mud',          // medium tier role: 'mud' (hazard) or 'foam' (help)
    giftLarge: 'washer',        // large tier role: 'washer' (help) or 'mud' (hazard)
    flipGiftRoles: false,       // true: swap help/hazard roles of small and medium tiers
    carModels: [                // car rotation per round: name + body colour
      { name: 'City Hatchback', color: '#e11d48' },
      { name: 'Family Sedan', color: '#2563eb' },
      { name: 'Sport Coupe', color: '#f59e0b' },
      { name: 'Pickup Truck', color: '#059669' },
      { name: 'Vintage Convertible', color: '#7c3aed' }
    ],
    doneCelebrationMs: 3500,    // fanfare overlay length when a car hits 100%
    roundEndMs: 5000            // round-end overlay length at the buzzer
  };

  // ------------------------------------------------------------ state
  var state = {
    round: 1,
    timeLeftMs: SETTINGS.roundLengthMs,
    dirtTotal: SETTINGS.startingDirt, // 0-100; clean% = 100 - dirtTotal
    carsWashed: 0,
    bestClean: 100 - SETTINGS.startingDirt,
    splats: [],           // {x,y,r,amt,max,viewerName,until}
    labels: [],           // floating name tags {x,y,text,until}
    participants: {},     // viewer name -> true
    totalComments: 0,
    totalMud: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalFoam: 0,
    totalBuckets: 0,
    pressure: 1,
    pressureBoostUntil: 0,
    secondWasherUntil: 0,
    spraying: false,
    aim: { x: 540, y: 480 },
    carIndex: 0,
    lastDripAt: 0,
    dirtAddedWindowAt: 0,
    dirtAddedThisSecond: 0,
    splatSeq: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    var boost = 1 + Math.min(SETTINGS.maxPressure - 1, batch * SETTINGS.likePressurePerBatch);
    state.pressure = Math.max(state.pressure, boost);
    state.pressureBoostUntil = Date.now() + SETTINGS.likePressureWindowMs;
    feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — washer pressure up to ×' + state.pressure.toFixed(1) + '!' });
    renderHud();
    save();
  });

  var canvas = document.getElementById('cw-canvas');
  var ctx = canvas.getContext('2d');
  var cleanNumEl = document.getElementById('cw-clean-num');
  var timerEl = document.getElementById('cw-timer');
  var washedEl = document.getElementById('cw-washed');
  var dirtEl = document.getElementById('cw-dirt');
  var dirtFillEl = document.getElementById('cw-dirt-fill');
  var roundLineEl = document.getElementById('cw-round-line');
  var statusEl = document.getElementById('cw-status');
  var pressureLabelEl = document.getElementById('cw-pressure-label');
  var doneOverlayEl = document.getElementById('cw-done-overlay');
  var roundOverlayEl = document.getElementById('cw-round-overlay');
  var washBtn = document.getElementById('cw-wash-btn');
  document.getElementById('cw-feed').appendChild(feed.root);

  var particles = []; // spray droplets {x,y,vx,vy,life}
  var foamFlashUntil = 0;
  var keys = {};

  // ------------------------------------------------------------ helpers
  function cleanPct() { return Math.max(0, Math.min(100, 100 - state.dirtTotal)); }
  function car() { return SETTINGS.carModels[state.carIndex % SETTINGS.carModels.length]; }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function carBodyPath(c) {
    c.beginPath();
    c.moveTo(150, 620);
    c.lineTo(170, 520);
    c.quadraticCurveTo(200, 460, 300, 440);
    c.lineTo(380, 380);
    c.quadraticCurveTo(420, 350, 500, 350);
    c.lineTo(680, 350);
    c.quadraticCurveTo(760, 350, 820, 400);
    c.lineTo(900, 450);
    c.quadraticCurveTo(950, 470, 950, 520);
    c.lineTo(950, 620);
    c.closePath();
  }
  function pointOnCar() {
    // Random point inside the car body bounding area (clipped to body when drawn).
    return { x: rand(190, 920), y: rand(370, 610) };
  }
  function addDirt(amount, viewer, golden) {
    var now = Date.now();
    if (now - state.dirtAddedWindowAt >= 1000) { state.dirtAddedWindowAt = now; state.dirtAddedThisSecond = 0; }
    var allowed = Math.max(0, SETTINGS.maxDirtPerSecond - state.dirtAddedThisSecond);
    var add = Math.min(amount, allowed);
    if (add <= 0) return null;
    state.dirtAddedThisSecond += add;
    var p = pointOnCar();
    var splat = {
      id: ++state.splatSeq, x: p.x, y: p.y,
      r: golden ? rand(58, 74) : rand(34, 58),
      amt: add, max: add,
      viewerName: viewer ? viewer.name : 'Viewer',
      until: now + 6000
    };
    state.splats.push(splat);
    state.dirtTotal = Math.min(100, state.dirtTotal + add);
    state.totalMud++;
    state.labels.push({ x: p.x, y: p.y - splat.r - 8, text: splat.viewerName, until: now + 4000 });
    return splat;
  }
  function removeDirt(amount) {
    // Take dirt off the biggest splats first so panels visibly clear.
    var left = amount;
    var sorted = state.splats.slice().sort(function (a, b) { return b.amt - a.amt; });
    for (var i = 0; i < sorted.length && left > 0; i++) {
      var take = Math.min(sorted[i].amt, left);
      sorted[i].amt -= take;
      left -= take;
    }
    state.splats = state.splats.filter(function (s) { return s.amt > 0.05; });
    var removed = amount - left;
    state.dirtTotal = Math.max(0, state.dirtTotal - removed);
    return removed;
  }
  function washAt(x, y, dt) {
    var removed = 0;
    for (var i = 0; i < state.splats.length; i++) {
      var s = state.splats[i];
      var d = Math.hypot(s.x - x, s.y - y);
      if (d < SETTINGS.washRadius + s.r * 0.5) {
        var take = Math.min(s.amt, SETTINGS.washerPower * state.pressure * dt * (1 - d / (SETTINGS.washRadius + s.r)));
        if (take > 0) { s.amt -= take; removed += take; }
      }
    }
    state.splats = state.splats.filter(function (s) { return s.amt > 0.05; });
    state.dirtTotal = Math.max(0, state.dirtTotal - removed);
    return removed;
  }
  function foamBurst(viewer, why) {
    var cleaned = removeDirt(SETTINGS.foamBurstClean);
    state.totalFoam++;
    foamFlashUntil = Date.now() + 1200;
    feed.push({ viewer: viewer, text: '🫧 foam cannon burst (' + why + ') — cleaned ' + Math.round(cleaned) + '%!' });
    TikLive.audio.pop();
    renderHud();
    save();
  }
  function newCar(reason) {
    state.carIndex++;
    var startDirt = Math.min(95, SETTINGS.startingDirt + (state.round - 1) * SETTINGS.dirtPerRound);
    state.dirtTotal = startDirt;
    state.splats = [];
    state.labels = [];
    for (var i = 0; i < 10; i++) {
      var p = pointOnCar();
      var amt = startDirt / 10;
      state.splats.push({ id: ++state.splatSeq, x: p.x, y: p.y, r: rand(36, 60), amt: amt, max: amt, viewerName: '', until: 0 });
    }
    state.bestClean = cleanPct();
    statusEl.textContent = 'A fresh ' + car().name + ' rolls in — ' + reason;
    renderHud();
    save();
  }
  function carDone() {
    state.carsWashed++;
    state.bestClean = 100;
    document.getElementById('cw-done-sub').textContent =
      'The ' + car().name + ' is spotless — ' + state.carsWashed + ' car' + (state.carsWashed === 1 ? '' : 's') +
      ' washed tonight. Next car rolls in dirtier!';
    doneOverlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    setTimeout(function () { doneOverlayEl.classList.add('hidden'); }, SETTINGS.doneCelebrationMs);
    feed.push({ viewer: null, text: '✨ 100% CLEAN — car #' + state.carsWashed + ' done!' });
    newCar('previous car left spotless');
  }
  function endRound() {
    document.getElementById('cw-done-sub').textContent = '';
    var sub = document.querySelector('#cw-round-overlay #cw-done-sub');
    sub.textContent = 'Round ' + state.round + ' ended at ' + Math.round(cleanPct()) + '% clean (best: ' +
      Math.round(state.bestClean) + '%). ' + state.carsWashed + ' cars washed tonight — next round gets muddier!';
    roundOverlayEl.classList.remove('hidden');
    TikLive.audio.sad();
    setTimeout(function () { roundOverlayEl.classList.add('hidden'); }, SETTINGS.roundEndMs);
    state.round++;
    state.bestClean = 0;
    state.timeLeftMs = SETTINGS.roundLengthMs;
    newCar('new round — dirtier car');
  }
  function save() {
    store.save({
      round: state.round, carsWashed: state.carsWashed,
      dirtTotal: Math.round(state.dirtTotal * 10) / 10,
      cleanPct: Math.round(cleanPct()),
      totalComments: state.totalComments, totalMud: state.totalMud,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var pct = Math.round(cleanPct());
    cleanNumEl.textContent = pct + '%';
    cleanNumEl.style.color = pct >= 90 ? '#4ade80' : pct >= 60 ? '#67e8f9' : '#fca5a5';
    timerEl.textContent = SETTINGS.endlessMode || SETTINGS.roundLengthMs === 0 ? '∞' : fmtTime(state.timeLeftMs);
    washedEl.textContent = String(state.carsWashed);
    dirtEl.textContent = String(Math.round(state.dirtTotal));
    dirtFillEl.style.width = Math.round(state.dirtTotal) + '%';
    roundLineEl.textContent = 'Round ' + state.round + ' — ' + car().name + ' — best clean this round: ' + Math.round(state.bestClean) + '%';
    pressureLabelEl.textContent = 'PRESSURE ×' + state.pressure.toFixed(1) +
      (Date.now() < state.secondWasherUntil ? ' • 2ND WASHER ON' : '');
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Bay: bright walls, floor, ceiling lights.
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#bae6fd'); bg.addColorStop(0.45, '#7dd3fc'); bg.addColorStop(1, '#475569');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    [180, 540, 900].forEach(function (x) { ctx.fillRect(x, 18, 130, 26); });
    ctx.fillStyle = '#334155'; ctx.fillRect(0, 700, W, 180);
    ctx.fillStyle = 'rgba(255,255,255,.12)';
    for (var i = 0; i < 6; i++) ctx.fillRect(60 + i * 180, 720, 90, 160);
    // Car shadow.
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(550, 690, 430, 26, 0, 0, Math.PI * 2); ctx.fill();
    // Car body.
    carBodyPath(ctx);
    ctx.fillStyle = car().color; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
    // Windows.
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath(); ctx.moveTo(400, 392); ctx.lineTo(500, 366); ctx.lineTo(640, 366); ctx.lineTo(700, 392); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(720, 396); ctx.lineTo(800, 420); ctx.lineTo(830, 452); ctx.lineTo(720, 452); ctx.closePath(); ctx.fill();
    // Door lines, handle, headlight, grille.
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(520, 360); ctx.lineTo(520, 610); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(700, 360); ctx.lineTo(700, 610); ctx.stroke();
    ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.ellipse(930, 520, 18, 34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(150, 540, 40, 60);
    // Wheels.
    [[300, 640], [780, 640]].forEach(function (w) {
      ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(w[0], w[1], 72, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d1d5db'; ctx.beginPath(); ctx.arc(w[0], w[1], 38, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6b7280'; ctx.beginPath(); ctx.arc(w[0], w[1], 14, 0, Math.PI * 2); ctx.fill();
    });
    // Dirt layer, clipped to the car body so mud never renders outside it.
    ctx.save();
    carBodyPath(ctx);
    ctx.clip();
    state.splats.forEach(function (s) {
      var a = Math.min(0.95, 0.35 + (s.amt / s.max) * 0.6);
      ctx.fillStyle = 'rgba(101, 67, 33, ' + a.toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(62, 39, 19, ' + (a * 0.8).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(s.x - s.r * 0.3, s.y - s.r * 0.25, s.r * 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(s.x + s.r * 0.35, s.y + s.r * 0.3, s.r * 0.3, 0, Math.PI * 2); ctx.fill();
    });
    // Foam flash.
    if (now < foamFlashUntil) {
      ctx.fillStyle = 'rgba(255,255,255,' + ((foamFlashUntil - now) / 1200 * 0.55).toFixed(2) + ')';
      carBodyPath(ctx); ctx.fill();
    }
    ctx.restore();
    // Floating name tags on fresh splats.
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    state.labels = state.labels.filter(function (l) { return now < l.until; });
    state.labels.forEach(function (l) {
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      var w = ctx.measureText(l.text).width + 20;
      ctx.fillRect(l.x - w / 2, l.y - 30, w, 36);
      ctx.fillStyle = '#fff';
      ctx.fillText(l.text, l.x, l.y - 4);
    });
    // Second washer: a ghost nozzle auto-spraying the dirtiest splat.
    if (now < state.secondWasherUntil && state.splats.length) {
      var big = state.splats.reduce(function (a, b) { return b.amt > a.amt ? b : a; });
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(60, 860); ctx.lineTo(big.x, big.y); ctx.stroke();
    }
    // Spray particles from the nozzle at the bottom centre to the aim point.
    if (state.spraying) {
      for (var p = 0; p < 6; p++) {
        var ang = Math.atan2(state.aim.y - 860, state.aim.x - 540) + rand(-0.09, 0.09);
        var sp = rand(14, 22);
        particles.push({ x: 540, y: 850, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1 });
      }
    }
    particles = particles.filter(function (pt) { return pt.life > 0; });
    particles.forEach(function (pt) {
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.25; pt.life -= 0.03;
      ctx.fillStyle = 'rgba(186, 230, 253, ' + Math.max(0, pt.life).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2); ctx.fill();
    });
    // Nozzle at bottom centre + aim reticle.
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.moveTo(500, 880); ctx.lineTo(580, 880); ctx.lineTo(566, 830); ctx.lineTo(514, 830); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(528, 812, 24, 22);
    ctx.strokeStyle = state.spraying ? '#67e8f9' : 'rgba(255,255,255,.8)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(state.aim.x, state.aim.y, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(state.aim.x - 36, state.aim.y); ctx.lineTo(state.aim.x - 14, state.aim.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(state.aim.x + 14, state.aim.y); ctx.lineTo(state.aim.x + 36, state.aim.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(state.aim.x, state.aim.y - 36); ctx.lineTo(state.aim.x, state.aim.y - 14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(state.aim.x, state.aim.y + 14); ctx.lineTo(state.aim.x, state.aim.y + 36); ctx.stroke();
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ events
  function giftRole(tier) {
    var small = SETTINGS.flipGiftRoles ? SETTINGS.giftMedium : SETTINGS.giftSmall;
    var medium = SETTINGS.flipGiftRoles ? SETTINGS.giftSmall : SETTINGS.giftMedium;
    if (tier === 'small') return small;
    if (tier === 'medium') return medium;
    return SETTINGS.giftLarge;
  }
  function applyGiftRole(role, ev) {
    if (role === 'foam') { foamBurst(ev.viewer, 'gift'); return; }
    if (role === 'washer') {
      state.secondWasherUntil = Date.now() + SETTINGS.secondWasherMs;
      feed.push({ viewer: ev.viewer, text: '🚿 sent a SECOND WASHER — auto-cleaning for ' + (SETTINGS.secondWasherMs / 1000) + 's!' });
      TikLive.audio.chaChing();
      renderHud();
      save();
      return;
    }
    // 'mud' — mud bucket hazard.
    state.totalBuckets++;
    var s = addDirt(SETTINGS.mudBucketDirt, ev.viewer, true);
    if (s) {
      feed.push({ viewer: ev.viewer, text: '🪣 dumped a MUD BUCKET on the car! (+' + SETTINGS.mudBucketDirt + ' dirt)' });
      TikLive.audio.thud();
    }
    renderHud();
    save();
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    state.participants[ev.viewer.name] = true;
    if (!cooldowns.check('mud:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      feed.push({ viewer: ev.viewer, text: '💬 mud ball on cooldown — try again in a few seconds' });
      return;
    }
    queueFx.push({
      run: function () {
        var s = addDirt(SETTINGS.mudPerComment, ev.viewer, false);
        if (s) {
          feed.push({ viewer: ev.viewer, text: '💩 threw a mud ball! (+' + SETTINGS.mudPerComment + ' dirt)' });
          TikLive.audio.thud();
        }
        renderHud();
        save();
      }
    });
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({ run: function () { applyGiftRole(giftRole(ev.tier), ev); } });
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('follow', function (ev) {
    state.participants[ev.viewer.name] = true;
    queueFx.push({
      run: function () {
        var s = addDirt(SETTINGS.goldenMudDirt, ev.viewer, true);
        if (s) {
          feed.push({ viewer: ev.viewer, text: '⭐ followed — a GOLDEN mud ball splats the car! (+' + SETTINGS.goldenMudDirt + ' dirt)' });
          TikLive.audio.thud();
        }
        renderHud();
        save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    queueFx.push({ run: function () { foamBurst(ev.viewer, 'share'); } });
  });
  TikLive.on('join', function (ev) {
    state.participants[ev.viewer.name] = true;
    feed.push({ viewer: ev.viewer, text: 'joined the wash bay — comment anything to throw mud! 🚗' });
  });

  // ------------------------------------------------------------ controls + loop
  function canvasPos(e) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (canvas.width / r.width),
      y: (e.clientY - r.top) * (canvas.height / r.height)
    };
  }
  function setSpraying(on) {
    state.spraying = on;
    washBtn.classList.toggle('spraying', on);
  }
  canvas.addEventListener('pointermove', function (e) { state.aim = canvasPos(e); });
  canvas.addEventListener('pointerdown', function (e) { state.aim = canvasPos(e); setSpraying(true); });
  window.addEventListener('pointerup', function () { setSpraying(false); });
  washBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); setSpraying(true); });
  washBtn.addEventListener('pointerup', function () { setSpraying(false); });
  washBtn.addEventListener('pointerleave', function () { setSpraying(false); });
  document.getElementById('cw-reset-btn').addEventListener('click', function () {
    var startDirt = Math.min(95, SETTINGS.startingDirt + (state.round - 1) * SETTINGS.dirtPerRound);
    state.dirtTotal = startDirt;
    state.splats = [];
    for (var i = 0; i < 10; i++) {
      var p = pointOnCar();
      var amt = startDirt / 10;
      state.splats.push({ id: ++state.splatSeq, x: p.x, y: p.y, r: rand(36, 60), amt: amt, max: amt, viewerName: '', until: 0 });
    }
    feed.push({ viewer: null, text: '🧽 streamer reset the car — fresh mud, same round' });
    renderHud();
    save();
  });
  window.addEventListener('keydown', function (e) {
    keys[e.key] = true;
    if (e.key === ' ') { e.preventDefault(); setSpraying(true); }
  });
  window.addEventListener('keyup', function (e) {
    keys[e.key] = false;
    if (e.key === ' ') setSpraying(false);
  });

  var lastTick = Date.now();
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes timer + dirt
    var now = Date.now();
    var dt = Math.min(0.5, (now - lastTick) / 1000);
    lastTick = now;
    // Keyboard aim.
    var step = 420 * dt;
    if (keys.ArrowLeft || keys.a) state.aim.x -= step;
    if (keys.ArrowRight || keys.d) state.aim.x += step;
    if (keys.ArrowUp || keys.w) state.aim.y -= step;
    if (keys.ArrowDown || keys.s) state.aim.y += step;
    state.aim.x = Math.max(40, Math.min(1040, state.aim.x));
    state.aim.y = Math.max(40, Math.min(840, state.aim.y));
    // Pressure decays back to 1 when the like boost expires.
    if (now >= state.pressureBoostUntil) state.pressure = 1;
    // Washing.
    if (state.spraying) washAt(state.aim.x, state.aim.y, dt);
    // Second washer auto-cleans the dirtiest splat.
    if (now < state.secondWasherUntil && state.splats.length) {
      removeDirt(SETTINGS.secondWasherPower * dt);
    }
    // Empty-room drip: slow auto-mud so the game is never trivial.
    if (now - state.lastDripAt >= SETTINGS.autoMudDripMs) {
      state.lastDripAt = now;
      addDirt(SETTINGS.autoMudDripDirt, null, false);
    }
    // Round timer.
    if (!SETTINGS.endlessMode && SETTINGS.roundLengthMs > 0) {
      state.timeLeftMs -= dt * 1000;
      if (state.timeLeftMs <= 0) { endRound(); }
    }
    // 100% clean triggers the done fanfare + next car.
    if (cleanPct() >= 100 && state.dirtTotal <= 0) carDone();
    else state.bestClean = Math.max(state.bestClean, cleanPct());
    renderHud();
  }, 100);

  // ------------------------------------------------------------ boot
  (function initDirt() {
    for (var i = 0; i < 10; i++) {
      var p = pointOnCar();
      var amt = SETTINGS.startingDirt / 10;
      state.splats.push({ id: ++state.splatSeq, x: p.x, y: p.y, r: rand(36, 60), amt: amt, max: amt, viewerName: '', until: 0 });
    }
  })();
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'mud ball incoming!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'splat!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'again so soon?' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 40 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'take that, car' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, round: state.round,
        cleanPct: Math.round(cleanPct()),
        dirtTotal: Math.round(state.dirtTotal * 10) / 10,
        timeLeftMs: Math.max(0, Math.round(state.timeLeftMs)),
        carsWashed: state.carsWashed, bestClean: Math.round(state.bestClean),
        splats: state.splats.length,
        participants: Object.keys(state.participants).length,
        totalComments: state.totalComments, totalMud: state.totalMud,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalFoam: state.totalFoam, totalBuckets: state.totalBuckets,
        pressure: Math.round(state.pressure * 10) / 10,
        spraying: state.spraying,
        car: car().name
      };
    },
    reset: function () {
      state.round = 1;
      state.timeLeftMs = SETTINGS.roundLengthMs;
      state.carsWashed = 0;
      state.bestClean = 100 - SETTINGS.startingDirt;
      state.dirtTotal = SETTINGS.startingDirt;
      state.splats = [];
      state.labels = [];
      state.participants = {};
      state.totalComments = 0;
      state.totalMud = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalFoam = 0;
      state.totalBuckets = 0;
      state.pressure = 1;
      state.pressureBoostUntil = 0;
      state.secondWasherUntil = 0;
      state.spraying = false;
      state.carIndex = 0;
      doneOverlayEl.classList.add('hidden');
      roundOverlayEl.classList.add('hidden');
      statusEl.textContent = 'Aim the nozzle with your mouse — hold click (or SPACE) to spray. Arrows move the nozzle too.';
      store.clear();
      (function () {
        for (var i = 0; i < 10; i++) {
          var p = pointOnCar();
          var amt = SETTINGS.startingDirt / 10;
          state.splats.push({ id: ++state.splatSeq, x: p.x, y: p.y, r: rand(36, 60), amt: amt, max: amt, viewerName: '', until: 0 });
        }
      })();
      renderHud();
    }
  });
})();
