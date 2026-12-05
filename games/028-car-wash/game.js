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
    fxHearts(9); fxSay('Pressure up! ❤️', 'joy');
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
    splat.golden = !!golden;
    splat.born = now + 460;
    state.splats.push(splat);
    fx.mudAt = now;
    fx.mudBalls.push({ x0: 946, y0: 636, x1: p.x, y1: p.y, at: now, golden: !!golden, name: viewer ? viewer.name : '' });
    state.dirtTotal = Math.min(100, state.dirtTotal + add);
    state.totalMud++;
    if (viewer) state.labels.push({ x: p.x, y: p.y - splat.r - 8, text: splat.viewerName, until: now + 4000 });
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
    fx.foamUntil = Date.now() + 2800;
    fxSay('Foam cannon! 🫧', 'joy');
    fxFloat(540, 330, '🫧 foam!', '#a5f3fc');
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
    fx.carInAt = Date.now();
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
    fxConfetti(); fxSay('Spotless! ✨', 'joy', 3400);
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
    fxSay('Time! Next car… ⏱️', 'worried', 3200);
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
  // ------------------------------------------------------------ canvas scene (presentation only)
  var fx = {
    say: '', sayUntil: 0, mood: 'happy', moodUntil: 0, mudAt: 0, foamUntil: 0,
    carInAt: 0, parts: [], floats: [], hearts: [], confetti: [], mudBalls: [], drips: []
  };
  function fxSay(text, mood, ms) {
    fx.say = text; fx.sayUntil = Date.now() + (ms || 2600);
    if (mood) { fx.mood = mood; fx.moodUntil = Date.now() + (ms || 2600); }
  }
  function fxFloat(x, y, text, color) { fx.floats.push({ x: x, y: y, text: text, color: color || '#fff', at: Date.now() }); }
  function fxBurst(x, y, colors, n, power) {
    for (var i = 0; i < (n || 22); i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random() * 2.8) * (power || 1);
      fx.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.4, life: 1, r: 3 + Math.random() * 6, color: colors[i % colors.length] });
    }
  }
  function fxHearts(n) {
    for (var i = 0; i < (n || 8); i++) fx.hearts.push({ x: 380 + Math.random() * 340, y: 700 + Math.random() * 60, v: 1 + Math.random() * 1.3, ph: Math.random() * 6.28, life: 1 });
  }
  function fxConfetti() {
    var cols = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#67e8f9'];
    for (var i = 0; i < 110; i++) fx.confetti.push({ x: Math.random() * 1080, y: -30 - Math.random() * 260, vx: -1 + Math.random() * 2, vy: 2 + Math.random() * 3, rot: Math.random() * 6.28, vr: -0.15 + Math.random() * 0.3, w: 8 + Math.random() * 9, color: cols[i % cols.length] });
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }
  function ell(c, x, y, rx, ry, color) { c.fillStyle = color; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
  function circ(c, x, y, r, color) { ell(c, x, y, r, r, color); }
  function heartPath(c, x, y, s, color, alpha) {
    c.save(); c.globalAlpha = alpha; c.fillStyle = color; c.beginPath();
    c.moveTo(x, y + s * 0.85);
    c.bezierCurveTo(x - s * 1.25, y + s * 0.1, x - s * 0.72, y - s * 0.95, x, y - s * 0.3);
    c.bezierCurveTo(x + s * 0.72, y - s * 0.95, x + s * 1.25, y + s * 0.1, x, y + s * 0.85);
    c.fill(); c.restore();
  }
  function nameTag(c, x, y, text, bg) {
    c.font = '800 25px system-ui, sans-serif';
    var w = Math.min(300, c.measureText(text).width + 30);
    c.fillStyle = 'rgba(0,0,0,.28)'; rr(c, x - w / 2, y - 16 + 3, w, 38, 19); c.fill();
    c.fillStyle = bg || 'rgba(12,74,110,.94)'; rr(c, x - w / 2, y - 16, w, 38, 19); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 2; rr(c, x - w / 2, y - 16, w, 38, 19); c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x, y + 4, w - 16);
  }
  function speechBubble(c, x, y, text, tailX, tailY) {
    c.font = '800 27px system-ui, sans-serif';
    var w = Math.min(540, c.measureText(text).width + 44);
    c.fillStyle = 'rgba(0,0,0,.3)'; rr(c, x - w / 2, y - 30 + 4, w, 60, 20); c.fill();
    c.fillStyle = '#f0fdff'; rr(c, x - w / 2, y - 30, w, 60, 20); c.fill();
    c.strokeStyle = '#0891b2'; c.lineWidth = 3; rr(c, x - w / 2, y - 30, w, 60, 20); c.stroke();
    c.fillStyle = '#f0fdff'; c.beginPath();
    c.moveTo(x - 40, y + 26); c.lineTo(tailX, tailY); c.lineTo(x - 6, y + 26); c.closePath(); c.fill();
    c.fillStyle = '#164e63'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x, y + 2, w - 24);
  }
  function drawFace(c, x, y, r, skin, hair, mood, t, look) {
    circ(c, x - r * 0.98, y, r * 0.2, skin); circ(c, x + r * 0.98, y, r * 0.2, skin);
    circ(c, x, y, r, skin);
    ell(c, x, y + r * 0.58, r * 0.8, r * 0.52, 'rgba(0,0,0,.06)');
    c.fillStyle = hair; c.beginPath();
    c.arc(x, y - r * 0.16, r * 0.99, Math.PI * 1.0, Math.PI * 2.0);
    c.quadraticCurveTo(x + r * 0.55, y - r * 0.62, x + r * 0.1, y - r * 0.44);
    c.quadraticCurveTo(x - r * 0.5, y - r * 0.66, x - r * 0.99, y - r * 0.28);
    c.closePath(); c.fill();
    var blink = (t % 3600) < 120, lx = (look || 0) * r * 0.1;
    [-1, 1].forEach(function (s) {
      var ex = x + s * r * 0.36, ey = y - r * 0.0;
      if (blink || mood === 'joy') {
        c.strokeStyle = '#1f2937'; c.lineWidth = Math.max(2.4, r * 0.07); c.lineCap = 'round';
        c.beginPath(); c.arc(ex, ey + r * 0.05, r * 0.15, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
      } else {
        ell(c, ex, ey, r * 0.16, r * 0.2, '#fff');
        circ(c, ex + lx, ey + r * 0.02, r * 0.1, '#1f2937');
        circ(c, ex + lx + r * 0.035, ey - r * 0.04, r * 0.035, '#fff');
      }
      c.strokeStyle = hair; c.lineWidth = Math.max(2.4, r * 0.08); c.lineCap = 'round';
      c.beginPath();
      if (mood === 'worried') { c.moveTo(ex - r * 0.16, ey - r * 0.32); c.lineTo(ex + r * 0.16, ey - r * 0.44); }
      else if (mood === 'wow') { c.moveTo(ex - r * 0.16, ey - r * 0.47); c.lineTo(ex + r * 0.16, ey - r * 0.47); }
      else { c.moveTo(ex - r * 0.16, ey - r * 0.37); c.lineTo(ex + r * 0.16, ey - r * 0.41); }
      c.stroke();
    });
    ell(c, x, y + r * 0.24, r * 0.09, r * 0.13, 'rgba(180,83,9,.45)');
    ell(c, x - r * 0.58, y + r * 0.36, r * 0.2, r * 0.12, 'rgba(244,114,182,.5)');
    ell(c, x + r * 0.58, y + r * 0.36, r * 0.2, r * 0.12, 'rgba(244,114,182,.5)');
    c.strokeStyle = '#9a3412'; c.lineWidth = Math.max(2.6, r * 0.08); c.lineCap = 'round';
    if (mood === 'wow' || mood === 'joy') {
      ell(c, x, y + r * 0.54, r * 0.2, r * 0.24, '#7f1d1d');
      ell(c, x, y + r * 0.64, r * 0.13, r * 0.1, '#f472b6');
      c.fillStyle = '#fff'; c.fillRect(x - r * 0.16, y + r * 0.34, r * 0.32, r * 0.09);
    } else if (mood === 'worried') {
      c.beginPath(); c.arc(x, y + r * 0.74, r * 0.2, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
    } else {
      c.beginPath(); c.arc(x, y + r * 0.4, r * 0.3, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
    }
  }
  function capHat(c, x, y, r, color, brim) {
    c.fillStyle = color; c.beginPath();
    c.arc(x, y, r * 1.02, Math.PI * 1.02, Math.PI * 1.98);
    c.quadraticCurveTo(x, y - r * 0.42, x - r * 1.02, y);
    c.closePath(); c.fill();
    ell(c, x + r * 0.55, y + r * 0.06, r * 0.85, r * 0.2, brim || color);
    circ(c, x, y - r * 0.92, r * 0.16, brim || color);
    c.fillStyle = 'rgba(255,255,255,.9)'; c.font = '900 ' + Math.round(r * 0.52) + 'px system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('💦', x, y - r * 0.48);
  }
  // Washer character. pose: 'spray' (arms to grip point), 'wave', 'sponge', 'throw'
  function drawWasher(c, x, groundY, s, look, mood, t, pose, grip, phase) {
    var bob = Math.sin(t / 320 + (phase || 0)) * 3 * s;
    var gy = groundY + bob * 0.3;
    ell(c, x, groundY + 6 * s, 54 * s, 11 * s, 'rgba(8,47,73,.35)');
    // boots + legs (waterproof overalls)
    [-1, 1].forEach(function (sd) {
      var lx = x + sd * 20 * s;
      c.strokeStyle = look.overalls; c.lineWidth = 24 * s; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x + sd * 16 * s, gy - 104 * s); c.lineTo(lx, gy - 30 * s); c.stroke();
      c.fillStyle = '#facc15'; c.beginPath();
      c.moveTo(lx - 15 * s, gy - 34 * s); c.lineTo(lx + 13 * s, gy - 34 * s);
      c.lineTo(lx + 30 * s, gy - 8 * s); c.quadraticCurveTo(lx + 32 * s, gy, lx + 20 * s, gy);
      c.lineTo(lx - 15 * s, gy); c.closePath(); c.fill();
      c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(lx - 15 * s, gy - 10 * s, 46 * s, 6 * s);
    });
    // torso: tee + overall bib + straps + pocket + belt
    var top = gy - 216 * s, bot = gy - 96 * s;
    c.fillStyle = look.shirt; c.beginPath();
    c.moveTo(x - 44 * s, top + 18 * s);
    c.quadraticCurveTo(x, top - 6 * s, x + 44 * s, top + 18 * s);
    c.lineTo(x + 48 * s, bot); c.quadraticCurveTo(x, bot + 14 * s, x - 48 * s, bot);
    c.closePath(); c.fill();
    c.fillStyle = look.overalls; rr(c, x - 34 * s, top + 52 * s, 68 * s, bot - top - 40 * s, 10 * s); c.fill();
    c.fillRect(x - 40 * s, top + 14 * s, 17 * s, 48 * s);
    c.fillRect(x + 23 * s, top + 14 * s, 17 * s, 48 * s);
    circ(c, x - 31 * s, top + 58 * s, 6 * s, '#fbbf24'); circ(c, x + 31 * s, top + 58 * s, 6 * s, '#fbbf24');
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 3 * s;
    rr(c, x - 20 * s, top + 84 * s, 40 * s, 36 * s, 7 * s); c.stroke();
    // sponge in pocket
    c.fillStyle = '#fde047'; rr(c, x - 14 * s, top + 74 * s, 28 * s, 18 * s, 6 * s); c.fill();
    circ(c, x - 6 * s, top + 80 * s, 3.5 * s, '#eab308'); circ(c, x + 5 * s, top + 84 * s, 3 * s, '#eab308');
    // arms
    var handL, handR;
    if (pose === 'spray' && grip) {
      handL = { x: grip.x - 26 * s, y: grip.y + 14 * s };
      handR = { x: grip.x + 10 * s, y: grip.y - 6 * s };
    } else if (pose === 'wave') {
      handL = { x: x - 60 * s, y: gy - 130 * s };
      handR = { x: x + 64 * s, y: gy - 232 * s + Math.sin(t / 130) * 9 * s };
    } else if (pose === 'throw') {
      var th = Math.max(0, 1 - (Date.now() - fx.mudAt) / 650);
      handL = { x: x - 56 * s, y: gy - 122 * s };
      handR = { x: x + (52 - th * 34) * s, y: gy - (150 + th * 78) * s };
    } else { // sponge scrub
      var sc = Math.sin(t / 190 + (phase || 0));
      handL = { x: x - 58 * s, y: gy - 124 * s };
      handR = { x: x + (58 + sc * 16) * s, y: gy - (150 + sc * 20) * s };
    }
    [[-1, handL], [1, handR]].forEach(function (arm) {
      var sd = arm[0], hand = arm[1];
      c.strokeStyle = look.shirt; c.lineWidth = 23 * s; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x + sd * 40 * s, top + 30 * s);
      c.quadraticCurveTo(x + sd * 62 * s, (top + hand.y) / 2 + 16 * s, hand.x, hand.y); c.stroke();
      c.strokeStyle = look.skin; c.lineWidth = 16 * s;
      c.beginPath(); c.moveTo(hand.x - sd * 10 * s, hand.y + 8 * s); c.lineTo(hand.x, hand.y); c.stroke();
      circ(c, hand.x, hand.y, 12 * s, look.skin);
    });
    if (pose === 'sponge') {
      c.fillStyle = '#fde047'; rr(c, handR.x - 6 * s, handR.y - 26 * s, 42 * s, 30 * s, 10 * s); c.fill();
      circ(c, handR.x + 6 * s, handR.y - 30 * s, 8 * s, '#fff'); circ(c, handR.x + 24 * s, handR.y - 32 * s, 10 * s, '#fff');
      circ(c, handR.x + 15 * s, handR.y - 24 * s, 6 * s, '#e0f2fe');
    }
    if (pose === 'throw') {
      circ(c, handR.x + 8 * s, handR.y - 14 * s, 15 * s, '#6b4423');
      circ(c, handR.x + 2 * s, handR.y - 20 * s, 6 * s, '#8a5a2b');
    }
    // head + cap
    var headY = gy - 258 * s, hr = 46 * s;
    drawFace(c, x, headY, hr, look.skin, look.hair, mood, t + (phase || 0) * 700, pose === 'spray' ? 0.6 : 0);
    capHat(c, x, headY - hr * 0.62, hr, look.cap, look.capBrim);
    return { handL: handL, handR: handR, headX: x, headY: headY, headR: hr };
  }
  var WASHER_LOOKS = [
    { skin: '#f2c49b', hair: '#3b2314', shirt: '#0ea5e9', overalls: '#155e75', cap: '#0369a1', capBrim: '#f59e0b' },
    { skin: '#8d5524', hair: '#111827', shirt: '#f472b6', overalls: '#1e3a8a', cap: '#db2777', capBrim: '#fde68a' },
    { skin: '#ffdbac', hair: '#d97706', shirt: '#34d399', overalls: '#713f12', cap: '#059669', capBrim: '#facc15' }
  ];
  function drawBay(c, t, now) {
    var W = 1080, H = 880;
    // back wall tiles
    var wall = c.createLinearGradient(0, 0, 0, 720);
    wall.addColorStop(0, '#a5f3fc'); wall.addColorStop(0.5, '#67e8f9'); wall.addColorStop(1, '#38bdf8');
    c.fillStyle = wall; c.fillRect(0, 0, W, 724);
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 2;
    for (var tx = 0; tx <= W; tx += 90) { c.beginPath(); c.moveTo(tx, 0); c.lineTo(tx, 724); c.stroke(); }
    for (var ty = 0; ty <= 724; ty += 90) { c.beginPath(); c.moveTo(0, ty); c.lineTo(W, ty); c.stroke(); }
    c.fillStyle = 'rgba(8,145,178,.16)'; c.fillRect(0, 540, W, 184);
    // arched windows with outdoor scene
    [196, 540, 884].forEach(function (wx, wi) {
      c.save();
      c.beginPath();
      c.moveTo(wx - 118, 300); c.lineTo(wx - 118, 168);
      c.quadraticCurveTo(wx - 118, 62, wx, 62);
      c.quadraticCurveTo(wx + 118, 62, wx + 118, 168);
      c.lineTo(wx + 118, 300); c.closePath(); c.clip();
      var wg = c.createLinearGradient(0, 60, 0, 300);
      wg.addColorStop(0, '#7dd3fc'); wg.addColorStop(1, '#e0f2fe');
      c.fillStyle = wg; c.fillRect(wx - 118, 60, 236, 240);
      circ(c, wx + 62, 116, 30, '#fef08a'); circ(c, wx + 62, 116, 44, 'rgba(254,240,138,.35)');
      ell(c, wx - 46 + Math.sin(t / 2400 + wi) * 8, 122, 44, 17, 'rgba(255,255,255,.92)');
      ell(c, wx - 18 + Math.sin(t / 2400 + wi) * 8, 108, 32, 15, 'rgba(255,255,255,.92)');
      c.fillStyle = '#4ade80'; c.beginPath();
      c.moveTo(wx - 118, 300); c.quadraticCurveTo(wx - 40, 226, wx + 30, 262);
      c.quadraticCurveTo(wx + 84, 236, wx + 118, 268); c.lineTo(wx + 118, 300); c.closePath(); c.fill();
      // tree
      c.fillStyle = '#7c4a2d'; c.fillRect(wx - 76, 238, 10, 44);
      circ(c, wx - 71, 216, 32, '#16a34a'); circ(c, wx - 94, 234, 22, '#22c55e'); circ(c, wx - 48, 234, 22, '#15803d');
      circ(c, wx - 84, 208, 5, '#ef4444'); circ(c, wx - 58, 226, 5, '#ef4444');
      // soap streaks on glass
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 7; c.lineCap = 'round';
      c.beginPath(); c.moveTo(wx + 30, 92); c.lineTo(wx - 22, 252); c.stroke();
      c.lineWidth = 4; c.beginPath(); c.moveTo(wx + 66, 96); c.lineTo(wx + 26, 220); c.stroke();
      c.restore();
      c.strokeStyle = '#0e7490'; c.lineWidth = 10;
      c.beginPath();
      c.moveTo(wx - 118, 300); c.lineTo(wx - 118, 168);
      c.quadraticCurveTo(wx - 118, 62, wx, 62);
      c.quadraticCurveTo(wx + 118, 62, wx + 118, 168);
      c.lineTo(wx + 118, 300); c.stroke();
      c.lineWidth = 6;
      c.beginPath(); c.moveTo(wx, 64); c.lineTo(wx, 300); c.moveTo(wx - 118, 196); c.lineTo(wx + 118, 196); c.stroke();
      c.fillStyle = '#ecfeff'; rr(c, wx - 130, 296, 260, 16, 7); c.fill();
    });
    // SPLASH BAY sign with bulbs
    c.font = '900 44px system-ui, sans-serif';
    var signW = c.measureText('💦 SPLASH BAY').width + 64;
    c.fillStyle = 'rgba(8,47,73,.92)'; rr(c, 540 - signW / 2, 16, signW, 66, 20); c.fill();
    c.strokeStyle = '#22d3ee'; c.lineWidth = 4; rr(c, 540 - signW / 2, 16, signW, 66, 20); c.stroke();
    c.fillStyle = '#a5f3fc'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = 'rgba(34,211,238,.9)'; c.shadowBlur = 16;
    c.fillText('💦 SPLASH BAY', 540, 51);
    c.shadowBlur = 0;
    for (var bi = 0; bi < 12; bi++) {
      var bx = 540 - signW / 2 + 18 + bi * (signW - 36) / 11;
      var on = Math.sin(t / 220 + bi * 1.4) > 0;
      circ(c, bx, 16, 6, on ? '#fde68a' : '#a16207');
      circ(c, bx, 82, 6, on ? '#a16207' : '#fde68a');
    }
    // foam arch over the car with nozzles + drips
    c.strokeStyle = '#0e7490'; c.lineWidth = 26; c.lineCap = 'round';
    c.beginPath(); c.moveTo(120, 724); c.lineTo(120, 330);
    c.quadraticCurveTo(120, 238, 240, 238); c.lineTo(840, 238);
    c.quadraticCurveTo(960, 238, 960, 330); c.lineTo(960, 724); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 8;
    c.beginPath(); c.moveTo(112, 724); c.lineTo(112, 330); c.quadraticCurveTo(112, 246, 240, 246); c.stroke();
    for (var ni = 0; ni < 7; ni++) {
      var nx = 250 + ni * 97;
      c.fillStyle = '#164e63'; rr(c, nx - 13, 238, 26, 34, 7); c.fill();
      circ(c, nx, 276, 9, '#67e8f9');
      if (Math.random() < 0.05) fx.drips.push({ x: nx, y: 284, vy: 0.6, r: 4 + Math.random() * 3 });
    }
    // rotating brush columns at the sides
    [66, 1014].forEach(function (bx2, side) {
      c.fillStyle = '#155e75'; rr(c, bx2 - 34, 300, 68, 34, 10); c.fill();
      for (var br = 0; br < 13; br++) {
        var by = 348 + br * 29, sway = Math.sin(t / 150 + br * 0.9 + side * 2) * 13;
        c.strokeStyle = br % 2 ? '#2563eb' : '#38bdf8'; c.lineWidth = 13; c.lineCap = 'round';
        c.beginPath(); c.moveTo(bx2, by); c.quadraticCurveTo(bx2 + sway, by + 12, bx2 + sway * 1.5, by + 26); c.stroke();
      }
      ell(c, bx2, 736, 46, 12, 'rgba(8,47,73,.3)');
    });
    // shelf with bottles (left) + hose reel (right)
    c.fillStyle = '#0e7490'; rr(c, 18, 452, 128, 14, 6); c.fill();
    [['#ef4444', 40], ['#f59e0b', 72], ['#22c55e', 104]].forEach(function (bt) {
      c.fillStyle = bt[0]; rr(c, bt[1] - 13, 404, 26, 48, 8); c.fill();
      c.fillStyle = '#1f2937'; c.fillRect(bt[1] - 6, 390, 12, 16);
      c.fillStyle = 'rgba(255,255,255,.85)'; rr(c, bt[1] - 9, 420, 18, 18, 4); c.fill();
    });
    circ(c, 984, 430, 52, '#164e63');
    circ(c, 984, 430, 40, '#0e7490');
    c.strokeStyle = '#f59e0b'; c.lineWidth = 9;
    c.beginPath(); c.arc(984, 430, 30, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(984, 430, 18, 0, Math.PI * 2); c.stroke();
    circ(c, 984, 430, 9, '#fbbf24');
    // pressure gauge on wall (synced to state.pressure)
    circ(c, 984, 322, 40, '#f0fdff');
    c.strokeStyle = '#164e63'; c.lineWidth = 6; c.beginPath(); c.arc(984, 322, 40, 0, Math.PI * 2); c.stroke();
    for (var gi = 0; gi <= 4; gi++) {
      var ga = Math.PI * 0.75 + gi * Math.PI * 1.5 / 4;
      c.strokeStyle = gi >= 3 ? '#dc2626' : '#164e63'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(984 + Math.cos(ga) * 28, 322 + Math.sin(ga) * 28);
      c.lineTo(984 + Math.cos(ga) * 35, 322 + Math.sin(ga) * 35); c.stroke();
    }
    var na = Math.PI * 0.75 + Math.min(1, (state.pressure - 1) / Math.max(0.1, SETTINGS.maxPressure - 1)) * Math.PI * 1.5;
    c.strokeStyle = '#dc2626'; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(984, 322); c.lineTo(984 + Math.cos(na) * 30, 322 + Math.sin(na) * 30); c.stroke();
    circ(c, 984, 322, 6, '#164e63');
    c.font = '900 19px system-ui, sans-serif'; c.fillStyle = '#164e63'; c.textAlign = 'center';
    c.fillText('PSI', 984, 350);
    // ---- wet floor
    var fl = c.createLinearGradient(0, 716, 0, H);
    fl.addColorStop(0, '#475569'); fl.addColorStop(1, '#1e293b');
    c.fillStyle = fl; c.fillRect(0, 716, W, H - 716);
    c.strokeStyle = 'rgba(255,255,255,.13)'; c.lineWidth = 3;
    for (var fx2 = -200; fx2 < W + 200; fx2 += 150) {
      c.beginPath(); c.moveTo(540 + (fx2 - 540) * 0.55, 716); c.lineTo(fx2, H); c.stroke();
    }
    [748, 792, 842].forEach(function (fy) { c.beginPath(); c.moveTo(0, fy); c.lineTo(W, fy); c.stroke(); });
    // drain grate
    c.fillStyle = '#0f172a'; rr(c, 452, 806, 176, 30, 9); c.fill();
    c.fillStyle = '#334155';
    for (var dr = 0; dr < 8; dr++) rr(c, 464 + dr * 20, 812, 11, 18, 4), c.fill();
    // puddles with car-colour reflection + foam piles
    ell(c, 300, 756, 190, 22, 'rgba(125,211,252,.32)');
    ell(c, 790, 770, 220, 24, 'rgba(125,211,252,.28)');
    ell(c, 540, 742, 330, 20, car().color + '55');
    [[196, 786], [884, 800], [540, 858]].forEach(function (fp, fi) {
      for (var fb = 0; fb < 7; fb++) {
        circ(c, fp[0] + Math.sin(fb * 2.7 + fi) * 44, fp[1] - (fb % 3) * 7, 13 - (fb % 3) * 3, 'rgba(255,255,255,.92)');
      }
    });
    // cones + mud bucket
    [[238, 820], [842, 820]].forEach(function (cn) {
      ell(c, cn[0], cn[1] + 6, 40, 9, 'rgba(0,0,0,.35)');
      c.fillStyle = '#ea580c'; c.beginPath();
      c.moveTo(cn[0] - 30, cn[1]); c.lineTo(cn[0], cn[1] - 78); c.lineTo(cn[0] + 30, cn[1]); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.beginPath();
      c.moveTo(cn[0] - 19, cn[1] - 30); c.lineTo(cn[0] + 19, cn[1] - 30);
      c.lineTo(cn[0] + 13, cn[1] - 50); c.lineTo(cn[0] - 13, cn[1] - 50); c.closePath(); c.fill();
      c.fillStyle = '#c2410c'; rr(c, cn[0] - 38, cn[1] - 4, 76, 12, 5); c.fill();
    });
    // drips falling from arch
    fx.drips = fx.drips.filter(function (d) { return d.y < 730; });
    fx.drips.forEach(function (d) {
      d.vy += 0.22; d.y += d.vy;
      ell(c, d.x, d.y, d.r * 0.72, d.r * 1.25, 'rgba(186,230,253,.9)');
    });
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function drawCar(c, t, now) {
    var col = car().color, clean = cleanPct();
    var bob = Math.sin(t / 420) * 2.2;
    c.save(); c.translate(0, bob);
    ell(c, 550, 700 - bob, 448, 30, 'rgba(8,47,73,.42)');
    ell(c, 550, 696 - bob, 380, 20, 'rgba(8,47,73,.35)');
    // exhaust puffs
    if (Math.random() < 0.1) fx.parts.push({ x: 138, y: 624, vx: -1.1 - Math.random(), vy: -0.35, life: 0.7, r: 7 + Math.random() * 7, color: 'rgba(226,232,240,.6)', steam: true });
    // body with vertical gradient
    var bg = c.createLinearGradient(0, 340, 0, 640);
    bg.addColorStop(0, shade(col, 1.45)); bg.addColorStop(0.38, col); bg.addColorStop(0.78, shade(col, 0.82)); bg.addColorStop(1, shade(col, 0.58));
    carBodyPath(c); c.fillStyle = bg; c.fill();
    c.lineWidth = 5; c.strokeStyle = 'rgba(15,23,42,.45)'; c.stroke();
    c.save(); carBodyPath(c); c.clip();
    // glossy highlight sweep + lower shade + side skirt
    c.fillStyle = 'rgba(255,255,255,.34)'; c.beginPath();
    c.moveTo(190, 620); c.lineTo(470, 352); c.lineTo(600, 352); c.lineTo(330, 620); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.16)'; c.beginPath();
    c.moveTo(640, 620); c.lineTo(880, 400); c.lineTo(950, 430); c.lineTo(760, 620); c.closePath(); c.fill();
    var lg = c.createLinearGradient(0, 500, 0, 640);
    lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,.34)');
    c.fillStyle = lg; c.fillRect(120, 500, 860, 140);
    c.fillStyle = 'rgba(15,23,42,.55)'; c.fillRect(140, 592, 820, 30);
    // chrome side trim
    c.fillStyle = 'rgba(226,232,240,.9)'; c.fillRect(168, 548, 764, 9);
    c.fillStyle = 'rgba(255,255,255,.95)'; c.fillRect(168, 548, 764, 3.5);
    c.restore();
    // windows with driver inside
    var winG = c.createLinearGradient(0, 350, 0, 470);
    winG.addColorStop(0, '#e0f2fe'); winG.addColorStop(1, '#7dd3fc');
    function windowPath(pts) {
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      c.closePath();
    }
    windowPath([[402, 448], [452, 378], [508, 364], [648, 364], [700, 392], [706, 448]]);
    c.fillStyle = winG; c.fill();
    c.save();
    windowPath([[402, 448], [452, 378], [508, 364], [648, 364], [700, 392], [706, 448]]);
    c.clip();
    // driver: seat, torso, head, steering wheel, expression by clean %
    c.fillStyle = '#334155'; rr(c, 556, 392, 74, 66, 16); c.fill();
    ell(c, 596, 466, 42, 34, '#7c3aed');
    var dMood = now - fx.mudAt < 1600 ? 'wow' : clean >= 85 ? 'joy' : clean >= 55 ? 'happy' : 'worried';
    drawFace(c, 596, 414, 33, '#c68642', '#111827', dMood, t, 0.5);
    c.strokeStyle = '#1f2937'; c.lineWidth = 8;
    c.beginPath(); c.arc(648, 448, 27, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 5; c.beginPath(); c.moveTo(624, 448); c.lineTo(672, 448); c.stroke();
    circ(c, 648, 448, 8, '#374151');
    // glass reflection
    c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath();
    c.moveTo(440, 448); c.lineTo(540, 364); c.lineTo(596, 364); c.lineTo(500, 448); c.closePath(); c.fill();
    c.restore();
    windowPath([[402, 448], [452, 378], [508, 364], [648, 364], [700, 392], [706, 448]]);
    c.strokeStyle = 'rgba(15,23,42,.6)'; c.lineWidth = 6; c.stroke();
    c.beginPath(); c.moveTo(520, 364); c.lineTo(520, 448); c.stroke();
    // rear window
    windowPath([[724, 400], [796, 420], [834, 452], [724, 452]]);
    c.fillStyle = winG; c.fill(); c.strokeStyle = 'rgba(15,23,42,.6)'; c.lineWidth = 6; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath();
    c.moveTo(748, 452); c.lineTo(800, 416); c.lineTo(824, 432); c.lineTo(780, 452); c.closePath(); c.fill();
    // roof rails + antenna
    c.strokeStyle = 'rgba(15,23,42,.55)'; c.lineWidth = 7; c.lineCap = 'round';
    c.beginPath(); c.moveTo(452, 352); c.quadraticCurveTo(580, 336, 700, 356); c.stroke();
    c.lineWidth = 4; c.beginPath(); c.moveTo(716, 368); c.lineTo(742, 316); c.stroke();
    circ(c, 744, 313, 6, '#ef4444');
    // door outlines, handles, fuel flap, mirror
    c.strokeStyle = 'rgba(15,23,42,.4)'; c.lineWidth = 4;
    rr(c, 408, 458, 128, 140, 14); c.stroke();
    rr(c, 552, 458, 150, 140, 14); c.stroke();
    c.fillStyle = 'rgba(226,232,240,.95)';
    rr(c, 492, 478, 38, 11, 5); c.fill(); rr(c, 656, 478, 38, 11, 5); c.fill();
    c.strokeStyle = 'rgba(15,23,42,.35)'; c.lineWidth = 3;
    c.beginPath(); c.arc(330, 492, 17, 0, Math.PI * 2); c.stroke();
    c.fillStyle = shade(col, 0.8); rr(c, 706, 420, 46, 30, 12); c.fill();
    c.fillStyle = '#bae6fd'; rr(c, 712, 425, 34, 20, 8); c.fill();
    c.strokeStyle = 'rgba(15,23,42,.5)'; c.lineWidth = 3; rr(c, 706, 420, 46, 30, 12); c.stroke();
    // headlight / taillight / grille / bumpers / plate
    var hg = c.createRadialGradient(934, 516, 4, 934, 516, 90);
    hg.addColorStop(0, 'rgba(254,249,195,.8)'); hg.addColorStop(1, 'rgba(254,249,195,0)');
    c.fillStyle = hg; c.fillRect(844, 426, 180, 180);
    ell(c, 930, 516, 21, 36, '#fef9c3');
    ell(c, 926, 504, 9, 15, '#fffbeb');
    c.strokeStyle = 'rgba(15,23,42,.45)'; c.lineWidth = 4;
    c.beginPath(); c.ellipse(930, 516, 21, 36, 0, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#dc2626'; rr(c, 152, 500, 26, 52, 9); c.fill();
    c.fillStyle = '#fca5a5'; rr(c, 156, 506, 12, 18, 5); c.fill();
    c.fillStyle = 'rgba(15,23,42,.75)'; rr(c, 906, 560, 44, 34, 8); c.fill();
    c.fillStyle = '#94a3b8';
    for (var gr = 0; gr < 3; gr++) c.fillRect(912, 566 + gr * 9, 32, 4);
    c.fillStyle = shade(col, 0.62); rr(c, 132, 588, 64, 34, 12); c.fill(); rr(c, 896, 588, 62, 34, 12); c.fill();
    c.fillStyle = '#f8fafc'; rr(c, 852, 596, 76, 30, 6); c.fill();
    c.strokeStyle = '#334155'; c.lineWidth = 3; rr(c, 852, 596, 76, 30, 6); c.stroke();
    c.font = '900 21px system-ui, sans-serif'; c.fillStyle = '#1e3a8a'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('WASH-1', 890, 612);
    c.fillStyle = '#475569'; rr(c, 128, 612, 34, 15, 6); c.fill();
    ell(c, 130, 619, 6, 7, '#1f2937');
    // wheel arches + detailed wheels
    [[300, 640], [780, 640]].forEach(function (wh) {
      circ(c, wh[0], wh[1], 84, '#0f172a');
      circ(c, wh[0], wh[1], 72, '#111827');
      c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 7;
      c.beginPath(); c.arc(wh[0], wh[1], 62, 0, Math.PI * 2); c.stroke();
      circ(c, wh[0], wh[1], 42, '#e5e7eb');
      circ(c, wh[0], wh[1], 42, 'rgba(0,0,0,0)');
      c.strokeStyle = '#9ca3af'; c.lineWidth = 9; c.lineCap = 'round';
      for (var sp = 0; sp < 5; sp++) {
        var a = sp * Math.PI * 2 / 5 + t / 2600;
        c.beginPath(); c.moveTo(wh[0], wh[1]);
        c.lineTo(wh[0] + Math.cos(a) * 36, wh[1] + Math.sin(a) * 36); c.stroke();
      }
      circ(c, wh[0], wh[1], 15, '#6b7280');
      circ(c, wh[0] - 4, wh[1] - 4, 5, '#d1d5db');
      ell(c, wh[0], wh[1] - 74, 58, 10, 'rgba(255,255,255,.5)');
    });
    // ---- dirt splats (irregular blobs + drips + speckles), clipped to body
    c.save(); carBodyPath(c); c.clip();
    state.splats.forEach(function (s) {
      var age = s.born ? Math.min(1, (now - s.born) / 260) : 1;
      var scale = 0.35 + 0.65 * age;
      var a = Math.min(0.96, 0.38 + (s.amt / s.max) * 0.58) * age;
      var seed = s.id * 37.7;
      var base = s.golden ? '180,120,20' : '101,67,33';
      var dark = s.golden ? '146,90,8' : '62,39,19';
      c.fillStyle = 'rgba(' + base + ',' + a.toFixed(2) + ')';
      c.beginPath();
      for (var li = 0; li <= 9; li++) {
        var ang = li / 9 * Math.PI * 2;
        var rad = s.r * scale * (0.72 + 0.34 * Math.abs(Math.sin(seed + li * 2.39)));
        var px = s.x + Math.cos(ang) * rad, py = s.y + Math.sin(ang) * rad * 0.86;
        if (li === 0) c.moveTo(px, py);
        else {
          var pang = (li - 0.5) / 9 * Math.PI * 2;
          c.quadraticCurveTo(s.x + Math.cos(pang) * s.r * scale * 1.04, s.y + Math.sin(pang) * s.r * scale * 0.9, px, py);
        }
      }
      c.closePath(); c.fill();
      // drip streaks
      c.strokeStyle = 'rgba(' + dark + ',' + (a * 0.75).toFixed(2) + ')';
      c.lineCap = 'round';
      for (var di2 = 0; di2 < 3; di2++) {
        var dx = s.x + Math.sin(seed + di2 * 2.1) * s.r * 0.55;
        c.lineWidth = 6 + (di2 % 2) * 4;
        c.beginPath(); c.moveTo(dx, s.y + s.r * 0.4);
        c.lineTo(dx + Math.sin(seed + di2) * 5, s.y + s.r * (0.95 + (di2 % 2) * 0.4)); c.stroke();
        circ(c, dx + Math.sin(seed + di2) * 5, s.y + s.r * (1.0 + (di2 % 2) * 0.4), 5.5, 'rgba(' + dark + ',' + (a * 0.8).toFixed(2) + ')');
      }
      ell(c, s.x - s.r * 0.28, s.y - s.r * 0.24, s.r * 0.42, s.r * 0.34, 'rgba(' + dark + ',' + (a * 0.72).toFixed(2) + ')');
      ell(c, s.x + s.r * 0.34, s.y + s.r * 0.3, s.r * 0.3, s.r * 0.24, 'rgba(' + dark + ',' + (a * 0.62).toFixed(2) + ')');
      for (var spk = 0; spk < 7; spk++) {
        circ(c, s.x + Math.sin(seed * 1.3 + spk * 2.7) * s.r * 1.14, s.y + Math.cos(seed + spk * 3.1) * s.r * 0.92,
          3 + (spk % 3) * 1.8, 'rgba(' + base + ',' + (a * 0.85).toFixed(2) + ')');
      }
      if (s.golden) {
        c.fillStyle = 'rgba(253,230,138,' + (0.55 + 0.4 * Math.sin(t / 180 + seed)) + ')';
        circ(c, s.x - s.r * 0.2, s.y - s.r * 0.3, 5, c.fillStyle);
        circ(c, s.x + s.r * 0.3, s.y + s.r * 0.1, 4, c.fillStyle);
      }
    });
    // foam blanket after a foam burst (bubble clusters, decaying)
    if (now < fx.foamUntil) {
      var fa = Math.min(1, (fx.foamUntil - now) / 900);
      for (var fb2 = 0; fb2 < 54; fb2++) {
        var seed2 = fb2 * 53.3;
        var bx = 180 + (Math.sin(seed2) * 0.5 + 0.5) * 740;
        var by = 372 + (Math.cos(seed2 * 1.7) * 0.5 + 0.5) * 232 + Math.sin(t / 300 + fb2) * 3;
        var br2 = 10 + (fb2 % 4) * 5;
        circ(c, bx, by, br2, 'rgba(255,255,255,' + (0.82 * fa) + ')');
        circ(c, bx - br2 * 0.32, by - br2 * 0.34, br2 * 0.34, 'rgba(224,242,254,' + (0.95 * fa) + ')');
        c.strokeStyle = 'rgba(125,211,252,' + (0.5 * fa) + ')'; c.lineWidth = 2;
        c.beginPath(); c.arc(bx, by, br2, 0, Math.PI * 2); c.stroke();
      }
    }
    // sparkle shine when nearly clean
    if (clean >= 78) {
      for (var sk = 0; sk < 6; sk++) {
        var sx = 260 + sk * 118 + Math.sin(t / 500 + sk * 2) * 14, sy = 430 + (sk % 3) * 62;
        var tw = 0.5 + 0.5 * Math.sin(t / 240 + sk * 1.8);
        c.fillStyle = 'rgba(255,255,255,' + (0.35 + tw * 0.6) + ')';
        c.beginPath();
        c.moveTo(sx, sy - 17); c.quadraticCurveTo(sx, sy, sx + 17, sy);
        c.quadraticCurveTo(sx, sy, sx, sy + 17); c.quadraticCurveTo(sx, sy, sx - 17, sy);
        c.quadraticCurveTo(sx, sy, sx, sy - 17); c.fill();
      }
    }
    c.restore();
    c.restore();
  }
  function draw(now) {
    var c = ctx, W = canvas.width, H = canvas.height, t = now;
    drawBay(c, t, now);
    // car roll-in after a new car arrives
    var carDx = 0;
    if (fx.carInAt && now - fx.carInAt < 1100) {
      var cp = (now - fx.carInAt) / 1100;
      carDx = -560 * (1 - cp) * (1 - cp);
    }
    c.save(); c.translate(carDx, 0);
    drawCar(c, t, now);
    // floating name tags on fresh splats
    state.labels = state.labels.filter(function (l) { return now < l.until; });
    state.labels.forEach(function (l) {
      var fade = Math.min(1, (l.until - now) / 700);
      c.globalAlpha = fade;
      nameTag(c, l.x, l.y - 8 + Math.sin(t / 300 + l.x) * 3, '💩 ' + l.text, 'rgba(101,67,33,.94)');
      c.globalAlpha = 1;
    });
    c.restore();
    // ---- mud balls in flight (comment / follow / bucket)
    fx.mudBalls = fx.mudBalls.filter(function (b) { return now - b.at < 620; });
    fx.mudBalls.forEach(function (b) {
      var p = Math.min(1, (now - b.at) / 480);
      var bx = b.x0 + (b.x1 - b.x0) * p;
      var by = b.y0 + (b.y1 - b.y0) * p - Math.sin(p * Math.PI) * 190;
      if (p >= 1 && !b.landed) {
        b.landed = true;
        fxBurst(b.x1, b.y1, b.golden ? ['#d97706', '#fbbf24', '#92400e'] : ['#6b4423', '#8a5a2b', '#4a2f16'], 20, 0.95);
      }
      if (p < 1) {
        // motion trail
        for (var tr = 1; tr <= 4; tr++) {
          var tp = Math.max(0, p - tr * 0.045);
          circ(c, b.x0 + (b.x1 - b.x0) * tp, b.y0 + (b.y1 - b.y0) * tp - Math.sin(tp * Math.PI) * 190,
            (b.golden ? 17 : 13) * (1 - tr * 0.18), 'rgba(107,68,35,' + (0.34 - tr * 0.07) + ')');
        }
        circ(c, bx, by, b.golden ? 21 : 16, b.golden ? '#b45309' : '#6b4423');
        circ(c, bx - 6, by - 6, b.golden ? 9 : 7, b.golden ? '#f59e0b' : '#8a5a2b');
        circ(c, bx + 7, by + 6, 6, b.golden ? '#92400e' : '#4a2f16');
        if (b.golden) circ(c, bx - 2, by - 11, 4, '#fde68a');
        if (b.name) {
          circ(c, bx, by - 40, 17, '#0ea5e9');
          c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.arc(bx, by - 40, 17, 0, Math.PI * 2); c.stroke();
          c.font = '900 19px system-ui, sans-serif'; c.fillStyle = '#fff';
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(b.name.charAt(0).toUpperCase(), bx, by - 39);
        }
      }
    });
    // ---- side characters: second washer (left) + mud thrower (right)
    var secondOn = now < state.secondWasherUntil && state.splats.length;
    var bigSplat = secondOn ? state.splats.reduce(function (a2, b2) { return b2.amt > a2.amt ? b2 : a2; }) : null;
    var grip2 = bigSplat ? { x: 196, y: 700 } : null;
    var mood2 = secondOn ? 'joy' : 'happy';
    var w2 = drawWasher(c, 126, 878, 0.8, WASHER_LOOKS[1], mood2, t, secondOn ? 'spray' : 'sponge', grip2, 2.4);
    if (secondOn) nameTag(c, 126, 878 - 352 * 0.8, '🚿 2nd washer', 'rgba(190,24,93,.94)');
    var thrower = drawWasher(c, 954, 878, 0.8, WASHER_LOOKS[2], now - fx.mudAt < 1400 ? 'joy' : 'happy', t, 'throw', null, 4.6);
    // mud bucket at thrower's feet
    ell(c, 884, 872, 44, 10, 'rgba(8,47,73,.35)');
    c.fillStyle = '#78716c'; c.beginPath();
    c.moveTo(850, 812); c.lineTo(918, 812); c.lineTo(908, 870); c.lineTo(860, 870); c.closePath(); c.fill();
    ell(c, 884, 812, 34, 10, '#57534e');
    ell(c, 884, 810, 30, 8, '#6b4423');
    circ(c, 868, 806, 10, '#8a5a2b'); circ(c, 896, 805, 12, '#6b4423'); circ(c, 884, 800, 9, '#7c4a21');
    c.strokeStyle = '#44403c'; c.lineWidth = 5;
    c.beginPath(); c.arc(884, 812, 34, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
    // soap bucket at second washer's feet
    ell(c, 206, 872, 42, 10, 'rgba(8,47,73,.35)');
    c.fillStyle = '#0284c7'; c.beginPath();
    c.moveTo(174, 816); c.lineTo(238, 816); c.lineTo(229, 870); c.lineTo(183, 870); c.closePath(); c.fill();
    ell(c, 206, 816, 32, 10, '#0369a1');
    circ(c, 190, 810, 13, '#fff'); circ(c, 214, 808, 15, '#fff'); circ(c, 202, 800, 11, '#e0f2fe');
    // ---- hero operator (foreground, bottom centre) + pressure lance
    var grip = { x: 628 + Math.max(-90, Math.min(90, (state.aim.x - 540) * 0.2)), y: 792 };
    var opMood = now < fx.moodUntil ? fx.mood : (state.spraying ? 'joy' : 'happy');
    var recoil = state.spraying ? Math.sin(t / 46) * 2.4 : 0;
    var op = drawWasher(c, 512 + recoil, 892, 0.94, WASHER_LOOKS[0], opMood, t, 'spray', grip, 0);
    var aimAng = Math.atan2(state.aim.y - grip.y, state.aim.x - grip.x);
    var tipX = grip.x + Math.cos(aimAng) * 138, tipY = grip.y + Math.sin(aimAng) * 138;
    // hose from floor pump to grip
    c.strokeStyle = '#1f2937'; c.lineWidth = 13; c.lineCap = 'round';
    c.beginPath(); c.moveTo(404, 884);
    c.quadraticCurveTo(440, 812, grip.x - 34, grip.y + 22); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(404, 878);
    c.quadraticCurveTo(440, 806, grip.x - 34, grip.y + 16); c.stroke();
    // lance
    c.save(); c.translate(grip.x, grip.y); c.rotate(aimAng);
    var lg2 = c.createLinearGradient(0, -11, 0, 11);
    lg2.addColorStop(0, '#67e8f9'); lg2.addColorStop(0.5, '#0284c7'); lg2.addColorStop(1, '#0c4a6e');
    c.fillStyle = lg2; rr(c, -58, -11, 186, 22, 10); c.fill();
    c.fillStyle = '#164e63'; rr(c, -66, -15, 34, 30, 9); c.fill();
    c.fillStyle = '#f59e0b'; rr(c, 104, -14, 22, 28, 7); c.fill();
    c.fillStyle = '#374151'; c.beginPath();
    c.moveTo(126, -13); c.lineTo(152, -7); c.lineTo(152, 7); c.lineTo(126, 13); c.closePath(); c.fill();
    c.restore();
    // second washer spray stream
    if (secondOn && bigSplat) {
      var tx2 = bigSplat.x + carDx, ty2 = bigSplat.y;
      var a2 = Math.atan2(ty2 - 700, tx2 - 196);
      var tip2x = 196 + Math.cos(a2) * 104, tip2y = 700 + Math.sin(a2) * 104;
      c.save(); c.translate(196, 700); c.rotate(a2);
      c.fillStyle = '#db2777'; rr(c, -44, -9, 142, 18, 9); c.fill();
      c.fillStyle = '#fbbf24'; rr(c, 80, -12, 18, 24, 6); c.fill();
      c.restore();
      if (Math.random() < 0.9) {
        var spAng = a2 + rand(-0.07, 0.07), spSp = rand(15, 23);
        particles.push({ x: tip2x, y: tip2y, vx: Math.cos(spAng) * spSp, vy: Math.sin(spAng) * spSp, life: 1, pink: true });
      }
      if (Math.random() < 0.55) fxBurst(tx2, ty2, ['#bae6fd', '#ffffff', '#f9a8d4'], 2, 0.55);
    }
    // hero spray cone + mist + splash at aim
    if (state.spraying) {
      var cone = 0.055 + state.pressure * 0.016;
      var cg = c.createLinearGradient(tipX, tipY, state.aim.x, state.aim.y);
      cg.addColorStop(0, 'rgba(224,242,254,.75)'); cg.addColorStop(1, 'rgba(125,211,252,.12)');
      c.fillStyle = cg; c.beginPath();
      c.moveTo(tipX, tipY);
      c.lineTo(state.aim.x + Math.cos(aimAng + Math.PI / 2) * 52, state.aim.y + Math.sin(aimAng + Math.PI / 2) * 52);
      c.lineTo(state.aim.x - Math.cos(aimAng + Math.PI / 2) * 52, state.aim.y - Math.sin(aimAng + Math.PI / 2) * 52);
      c.closePath(); c.fill();
      for (var p = 0; p < 9; p++) {
        var ang = aimAng + rand(-cone, cone), sp = rand(17, 27) * (0.8 + state.pressure * 0.14);
        particles.push({ x: tipX, y: tipY, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1 });
      }
      if (Math.random() < 0.8) fxBurst(state.aim.x, state.aim.y, ['#bae6fd', '#ffffff', '#7dd3fc'], 3, 0.8);
      ell(c, state.aim.x, state.aim.y, 46 + Math.sin(t / 90) * 7, 34 + Math.cos(t / 110) * 6, 'rgba(224,242,254,.3)');
    }
    particles = particles.filter(function (pt) { return pt.life > 0; });
    particles.forEach(function (pt) {
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.24; pt.life -= 0.03;
      c.fillStyle = pt.pink ? 'rgba(249,168,212,' + Math.max(0, pt.life).toFixed(2) + ')'
        : 'rgba(186,230,253,' + Math.max(0, pt.life).toFixed(2) + ')';
      c.beginPath(); c.arc(pt.x, pt.y, 5, 0, Math.PI * 2); c.fill();
    });
    // aim reticle
    c.strokeStyle = state.spraying ? '#22d3ee' : 'rgba(255,255,255,.9)';
    c.lineWidth = 4; c.lineCap = 'round';
    c.shadowColor = 'rgba(8,47,73,.7)'; c.shadowBlur = 6;
    var rp = 27 + (state.spraying ? Math.sin(t / 80) * 3 : 0);
    c.beginPath(); c.arc(state.aim.x, state.aim.y, rp, 0, Math.PI * 2); c.stroke();
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) {
      c.beginPath();
      c.moveTo(state.aim.x + d[0] * (rp + 6), state.aim.y + d[1] * (rp + 6));
      c.lineTo(state.aim.x + d[0] * (rp + 20), state.aim.y + d[1] * (rp + 20));
      c.stroke();
    });
    circ(c, state.aim.x, state.aim.y, 4, state.spraying ? '#22d3ee' : '#fff');
    c.shadowBlur = 0;
    // ---- fx overlays
    fx.parts = fx.parts.filter(function (p2) { return p2.life > 0; });
    fx.parts.forEach(function (p2) {
      p2.x += p2.vx; p2.y += p2.vy; if (!p2.steam) p2.vy += 0.08; p2.life -= p2.steam ? 0.018 : 0.024;
      c.globalAlpha = Math.max(0, Math.min(1, p2.life));
      circ(c, p2.x, p2.y, p2.r * (p2.steam ? (1.7 - p2.life) : 1), p2.color);
      c.globalAlpha = 1;
    });
    fx.hearts = fx.hearts.filter(function (hh) { return hh.life > 0; });
    fx.hearts.forEach(function (hh) {
      hh.y -= hh.v; hh.x += Math.sin(t / 320 + hh.ph) * 0.9; hh.life -= 0.011;
      heartPath(c, hh.x, hh.y, 15, '#f472b6', Math.max(0, hh.life));
    });
    fx.confetti = fx.confetti.filter(function (cf) { return cf.y < H + 30; });
    fx.confetti.forEach(function (cf) {
      cf.x += cf.vx + Math.sin(t / 300 + cf.rot) * 0.8; cf.y += cf.vy; cf.rot += cf.vr;
      c.save(); c.translate(cf.x, cf.y); c.rotate(cf.rot);
      c.fillStyle = cf.color; c.fillRect(-cf.w / 2, -cf.w / 4, cf.w, cf.w / 2); c.restore();
    });
    fx.floats = fx.floats.filter(function (fl) { return now - fl.at < 1900; });
    fx.floats.forEach(function (fl) {
      var age = (now - fl.at) / 1900;
      c.globalAlpha = 1 - age * age;
      c.font = '900 38px system-ui, sans-serif'; c.textAlign = 'center';
      c.lineWidth = 7; c.strokeStyle = 'rgba(8,47,73,.78)';
      var fy = fl.y - age * 96;
      c.strokeText(fl.text, fl.x, fy); c.fillStyle = fl.color; c.fillText(fl.text, fl.x, fy);
      c.globalAlpha = 1;
    });
    if (now < fx.sayUntil && fx.say) speechBubble(c, 782, 606, fx.say, op.headX + 44, op.headY - 30);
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
      fxSay('Second washer! 🚿', 'wow', 3200); fxHearts(6);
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
      fxSay('Mud bucket! 🪣', 'worried', 3000);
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
          fxSay('Golden mud?! ⭐', 'wow', 3000);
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
    fxSay('Welcome, ' + ev.viewer.name + '! 🚗', 'happy');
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
      fx.say = ''; fx.mudBalls = []; fx.parts = []; fx.floats = []; fx.confetti = []; fx.hearts = []; fx.foamUntil = 0; fx.carInAt = 0;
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
