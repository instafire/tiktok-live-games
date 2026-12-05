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
    var wp = walkerPos(); spawnFx(wp.x, wp.y - 260, 'heart', 7);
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
    // Gentle rise from the near roof to the far roof, sagging mid-span (presentation only).
    return ropePoint(state.progress);
  }
  function nudgeBalance(amount, who, what) {
    state.balance = Math.max(-100, Math.min(100, state.balance + amount));
    shakeUntil = Date.now() + 320;
    var hp = walkerPos(); spawnFx(hp.x, hp.y - 250, 'spark', 14);
    feed.push({ viewer: who ? { name: who } : null, text: what + ' — balance ' + (amount > 0 ? '+' : '') + Math.round(amount) });
    renderHud();
    save();
  }
  function spawnHazard(kind, viewer) {
    var w = walkerPos();
    var fromLeft = Math.random() < 0.5;
    state.hazards.push({
      kind: kind, t: 0, dur: kind === 'ball' ? 0.7 : 1.2,
      fromX: fromLeft ? -40 : 1120, fromY: w.y - 300,
      targetX: w.x, targetY: w.y - 210,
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
    spawnFx(540, 800, 'spark', 22, '#bae6fd');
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
    spawnFx(856, 300, 'confetti', 70); spawnFx(540, 260, 'confetti', 50);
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
  // ------------------------------------------------------------ presentation fx
  var fx = [];
  var shakeUntil = 0;
  function spawnFx(x, y, kind, n, color, text) {
    for (var i = 0; i < (n || 8); i++) {
      fx.push({
        kind: kind, x: x + (Math.random() - 0.5) * 90, y: y + (Math.random() - 0.5) * 60,
        vx: (Math.random() - 0.5) * 3.4, vy: kind === 'confetti' ? 1.6 + Math.random() * 2.6 : -1.2 - Math.random() * 2.6,
        life: 1, decay: 0.008 + Math.random() * 0.012,
        size: 7 + Math.random() * 13, rot: Math.random() * 6.28,
        color: color || ['#fbbf24', '#f472b6', '#38bdf8', '#a3e635', '#fff'][i % 5],
        text: i === 0 ? text : null
      });
    }
    if (fx.length > 260) fx.splice(0, fx.length - 260);
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function pill(text, x, y, bg, fg, size) {
    ctx.font = '900 ' + (size || 23) + 'px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 30;
    ctx.fillStyle = bg; rr(x - w / 2, y - (size || 23) - 8, w, (size || 23) + 18, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.fillText(text, x, y);
  }
  function ropePoint(p) {
    var x = 238 + 618 * p;
    var y = 652 - 152 * p + Math.sin(p * Math.PI) * 40;
    return { x: x, y: y };
  }
  var CROWD = [
    ['#f2c29b', '#ef4444', '#312e81'], ['#8d5a3b', '#f59e0b', '#134e4a'], ['#ffd9b3', '#38bdf8', '#7c2d12'],
    ['#c68642', '#a3e635', '#581c87'], ['#f2c29b', '#f472b6', '#1e3a8a'], ['#6b4226', '#facc15', '#831843'],
    ['#ffd9b3', '#34d399', '#312e81'], ['#8d5a3b', '#818cf8', '#7f1d1d'], ['#f2c29b', '#fb923c', '#164e63'],
    ['#c68642', '#e879f9', '#14532d'], ['#ffd9b3', '#60a5fa', '#713f12'], ['#6b4226', '#f87171', '#134e4a']
  ];
  function drawCrowdPerson(x, y, s, c, now, phase) {
    var bounce = Math.abs(Math.sin(now / 280 + phase)) * 7 * s;
    var wave = Math.sin(now / 200 + phase * 2) * 0.5;
    ctx.save(); ctx.translate(x, y - bounce); ctx.scale(s, s);
    ctx.strokeStyle = c[2]; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, -34); ctx.lineTo(-9, 0); ctx.moveTo(5, -34); ctx.lineTo(11, 0); ctx.stroke();
    ctx.fillStyle = c[1]; rr(-17, -78, 34, 48, 13); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-17, -56, 34, 7);
    ctx.strokeStyle = c[0]; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(-14, -68); ctx.lineTo(-30, -96 + wave * 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, -68); ctx.lineTo(30, -96 - wave * 12); ctx.stroke();
    ctx.fillStyle = c[0]; ctx.beginPath(); ctx.arc(0, -96, 17, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#2b2118'; ctx.beginPath(); ctx.arc(0, -104, 17, Math.PI, 6.29); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(-6, -95, 2.4, 0, 6.29); ctx.arc(6, -95, 2.4, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, -89, 6, 0.25, Math.PI - 0.25); ctx.stroke();
    ctx.restore();
  }
  function drawPigeon(x, y, s, now, flip, angry) {
    var flap = Math.sin(now / 55) * 0.85;
    ctx.save(); ctx.translate(x, y); ctx.scale(s * flip, s);
    ctx.fillStyle = '#94a3b8';
    ctx.save(); ctx.rotate(-0.5 - flap * 0.5);
    ctx.beginPath(); ctx.ellipse(-6, -20, 34, 13, -0.5, 0, 6.29); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#cbd5e1'; ctx.beginPath(); ctx.ellipse(0, 0, 34, 21, -0.12, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.ellipse(4, 6, 24, 13, -0.1, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.beginPath(); ctx.moveTo(-30, -4); ctx.lineTo(-58, -16); ctx.lineTo(-54, 4); ctx.lineTo(-30, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(27, -13, 14, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.ellipse(20, -4, 10, 12, 0.4, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(39, -15); ctx.lineTo(56, -10); ctx.lineTo(39, -5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(31, -16, 5.5, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(32.5, -16, 3, 0, 6.29); ctx.fill();
    if (angry) {
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(24, -25); ctx.lineTo(37, -20); ctx.stroke();
    }
    ctx.fillStyle = '#a8b6c8';
    ctx.save(); ctx.rotate(0.35 + flap * 0.55);
    ctx.beginPath(); ctx.ellipse(-2, -14, 36, 14, -0.45, 0, 6.29); ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#f97316'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(6, 18); ctx.lineTo(2, 30); ctx.moveTo(16, 17); ctx.lineTo(15, 30); ctx.stroke();
    ctx.restore();
  }
  function drawWalker(now) {
    var w = walkerPos();
    var bal = state.balance;
    var danger = Math.min(1, Math.abs(bal) / 100);
    var tilt = (bal / 100) * 0.40 + Math.sin(now / 620) * 0.022;
    var step = Math.sin(state.progress * 260 + now / 300);
    var bob = Math.abs(Math.sin(state.progress * 260 + now / 300)) * -5;
    // soft shadow on the net far below
    ctx.fillStyle = 'rgba(10,6,40,.35)';
    ctx.beginPath(); ctx.ellipse(w.x, 842 - state.progress * 60, 86, 15, 0, 0, 6.29); ctx.fill();
    ctx.save();
    ctx.translate(w.x, w.y + bob);
    ctx.rotate(tilt);
    // scarf streaming with the wind
    var windDir = currentWindForce() >= 0 ? 1 : -1;
    ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -238);
    ctx.quadraticCurveTo(-windDir * 78, -252 + Math.sin(now / 160) * 14, -windDir * 142, -224 + Math.sin(now / 130 + 1) * 22);
    ctx.stroke();
    ctx.strokeStyle = '#fda4af'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-8, -244);
    ctx.quadraticCurveTo(-windDir * 78, -258 + Math.sin(now / 160) * 14, -windDir * 140, -230 + Math.sin(now / 130 + 1) * 22);
    ctx.stroke();
    // balance pole with drooping weighted ends + pennants
    var poleDip = Math.sin(now / 480) * 7 + bal * 0.22;
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-204, -196 + poleDip); ctx.quadraticCurveTo(0, -222, 204, -196 - poleDip); ctx.stroke();
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-204, -200 + poleDip); ctx.quadraticCurveTo(0, -226, 204, -200 - poleDip); ctx.stroke();
    [-204, 204].forEach(function (px, i) {
      var py = -196 + (i === 0 ? poleDip : -poleDip);
      ctx.fillStyle = i === 0 ? '#38bdf8' : '#f472b6';
      ctx.beginPath(); ctx.arc(px, py + 16, 17, 0, 6.29); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.arc(px - 6, py + 10, 6, 0, 6.29); ctx.fill();
      ctx.fillStyle = i === 0 ? '#facc15' : '#a3e635';
      ctx.beginPath(); ctx.moveTo(px, py - 2); ctx.lineTo(px + (i === 0 ? -34 : 34), py + 6 + Math.sin(now / 180 + i) * 5);
      ctx.lineTo(px, py + 16); ctx.closePath(); ctx.fill();
    });
    // legs: stepping along the rope, coral leggings, teal shoes
    var f1 = step * 30, f2 = -step * 30;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#be123c'; ctx.lineWidth = 25;
    ctx.beginPath(); ctx.moveTo(-8, -118); ctx.quadraticCurveTo(-16 + f2 * 0.4, -58, f2, -8); ctx.stroke();
    ctx.strokeStyle = '#fb7185';
    ctx.beginPath(); ctx.moveTo(10, -118); ctx.quadraticCurveTo(18 + f1 * 0.4, -58, f1, -8); ctx.stroke();
    [[f2, '#0f766e'], [f1, '#14b8a6']].forEach(function (f) {
      ctx.fillStyle = f[1]; rr(f[0] - 13, -17, 42, 17, 8); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(f[0] - 13, -6, 42, 6);
    });
    // torso: teal jacket over striped shirt
    ctx.fillStyle = '#0d9488';
    ctx.beginPath();
    ctx.moveTo(-42, -118); ctx.quadraticCurveTo(-50, -196, -34, -232);
    ctx.lineTo(36, -232); ctx.quadraticCurveTo(50, -196, 42, -118);
    ctx.quadraticCurveTo(0, -104, -42, -118); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath(); ctx.moveTo(-17, -232); ctx.lineTo(19, -232); ctx.lineTo(24, -118); ctx.lineTo(-22, -118); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f43f5e';
    [-206, -180, -154].forEach(function (sy) { ctx.fillRect(-19, sy, 42, 11); });
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(1, -196, 9, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#92400e'; ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★', 1, -191);
    ctx.fillStyle = '#134e4a'; ctx.fillRect(-44, -128, 88, 15);
    ctx.fillStyle = '#fbbf24'; rr(-11, -127, 22, 13, 3); ctx.fill();
    // arms out to the pole
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 24;
    ctx.beginPath(); ctx.moveTo(-32, -218); ctx.quadraticCurveTo(-88, -228, -132, -210 + poleDip * 0.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, -218); ctx.quadraticCurveTo(90, -228, 134, -210 - poleDip * 0.6); ctx.stroke();
    ctx.fillStyle = '#f2c29b';
    ctx.beginPath(); ctx.arc(-136, -209 + poleDip * 0.6, 14, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(138, -209 - poleDip * 0.6, 14, 0, 6.29); ctx.fill();
    // head
    var look = Math.max(-1, Math.min(1, bal / 60));
    ctx.fillStyle = '#f2c29b'; ctx.beginPath(); ctx.arc(0, -282, 54, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#e8a87c';
    ctx.beginPath(); ctx.arc(-53, -280, 11, 0, 6.29); ctx.arc(53, -280, 11, 0, 6.29); ctx.fill();
    // hair + bun + headband
    ctx.fillStyle = '#3b2314';
    ctx.beginPath(); ctx.arc(0, -298, 55, Math.PI * 0.95, Math.PI * 2.05); ctx.quadraticCurveTo(30, -322, 0, -320);
    ctx.quadraticCurveTo(-34, -322, -54, -296); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(-40, -338, 24, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#5b3a22'; ctx.beginPath(); ctx.arc(-47, -346, 9, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 15;
    ctx.beginPath(); ctx.arc(0, -292, 53, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(0, -344, 10, 0, 6.29); ctx.fill();
    // face: brows, eyes, nose, cheeks, mouth by danger
    ctx.strokeStyle = '#3b2314'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    var browLift = danger * 9;
    ctx.beginPath(); ctx.moveTo(-34, -300 - browLift); ctx.lineTo(-12, -304 - browLift + danger * 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, -300 - browLift); ctx.lineTo(12, -304 - browLift + danger * 5); ctx.stroke();
    [-22, 22].forEach(function (ex) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, -284, 11, danger > 0.72 ? 13 : 10, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.arc(ex + look * 5, -283, 5.6, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex + look * 5 + 2, -286, 2, 0, 6.29); ctx.fill();
    });
    ctx.strokeStyle = '#d98e5f'; ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(1, -278); ctx.quadraticCurveTo(6, -268, 0, -264); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ctx.beginPath(); ctx.ellipse(-36, -262, 12, 8, 0, 0, 6.29); ctx.ellipse(37, -262, 12, 8, 0, 0, 6.29); ctx.fill();
    if (danger > 0.72) {
      ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.ellipse(0, -248, 13, 16, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#fda4af'; ctx.beginPath(); ctx.ellipse(0, -240, 8, 6, 0, 0, 6.29); ctx.fill();
    } else if (danger > 0.4) {
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 5.5;
      ctx.beginPath();
      for (var mz = 0; mz <= 4; mz++) {
        var mx = -16 + mz * 8, my = -250 + (mz % 2 ? -4 : 4);
        if (mz === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
      }
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, -256, 17, 0.3, Math.PI - 0.3); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.fillRect(-13, -252, 26, 7);
    }
    // sweat drops when wobbling hard
    if (danger > 0.5) {
      ctx.fillStyle = 'rgba(125,211,252,.95)';
      for (var sd = 0; sd < 3; sd++) {
        var sx2 = (sd - 1) * 52 + Math.sin(now / 120 + sd * 2) * 6;
        var sy2 = -318 + ((now / 9 + sd * 47) % 64);
        ctx.beginPath(); ctx.ellipse(sx2, sy2, 6, 10, 0, 0, 6.29); ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawBuildingLayer(baseY, color, seed, minH, maxH, winAlpha) {
    var x = -20;
    for (var b = 0; x < 1100; b++) {
      var bw = 74 + ((b * 53 + seed * 31) % 88);
      var bh = minH + ((b * 97 + seed * 57) % (maxH - minH));
      ctx.fillStyle = color;
      ctx.fillRect(x, baseY - bh, bw, bh);
      if ((b + seed) % 3 === 0) ctx.fillRect(x + bw * 0.3, baseY - bh - 22, bw * 0.34, 22);
      if ((b + seed) % 4 === 1) { ctx.fillRect(x + bw / 2 - 2, baseY - bh - 52, 4, 52); }
      for (var wy = baseY - bh + 22; wy < baseY - 26; wy += 40) {
        for (var wx = x + 13; wx < x + bw - 16; wx += 30) {
          var lit = ((wx * 7 + wy * 13 + seed * 101) % 10) < 4;
          ctx.fillStyle = lit ? 'rgba(251,191,36,' + winAlpha + ')' : 'rgba(148,163,184,.16)';
          ctx.fillRect(wx, wy, 13, 18);
        }
      }
      x += bw + 10;
    }
  }
  function drawRooftop(x, y, w, h, isFinish, now) {
    // building face with brick courses + windows
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#4c3a8f'); g.addColorStop(1, '#241a52');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 2;
    for (var by = y + 44; by < y + h; by += 34) { ctx.beginPath(); ctx.moveTo(x, by); ctx.lineTo(x + w, by); ctx.stroke(); }
    for (var wy = y + 58; wy < y + h - 40; wy += 74) {
      for (var wx = x + 26; wx < x + w - 40; wx += 64) {
        var lit = ((wx + wy) % 3) !== 0;
        ctx.fillStyle = lit ? 'rgba(253,224,71,.9)' : 'rgba(30,27,75,.9)';
        rr(wx, wy, 34, 46, 5); ctx.fill();
        ctx.strokeStyle = 'rgba(15,10,46,.8)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(wx + 17, wy); ctx.lineTo(wx + 17, wy + 46); ctx.stroke();
      }
    }
    // parapet + roof surface
    ctx.fillStyle = '#6d5bd0'; ctx.fillRect(x - 6, y - 16, w + 12, 20);
    ctx.fillStyle = '#8b7ae8'; ctx.fillRect(x - 6, y - 16, w + 12, 7);
    ctx.fillStyle = '#3b2d7a'; ctx.fillRect(x, y + 4, w, 12);
    if (isFinish) {
      // water tower
      ctx.fillStyle = '#7c4a21'; rr(x + 150, y - 148, 92, 96, 12); ctx.fill();
      ctx.fillStyle = '#5b3413';
      ctx.beginPath(); ctx.moveTo(x + 140, y - 146); ctx.lineTo(x + 196, y - 196); ctx.lineTo(x + 252, y - 146); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 4;
      [y - 122, y - 96, y - 70].forEach(function (ly) { ctx.beginPath(); ctx.moveTo(x + 152, ly); ctx.lineTo(x + 240, ly); ctx.stroke(); });
      ctx.strokeStyle = '#3f2a12'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 164, y - 52); ctx.lineTo(x + 152, y - 12);
      ctx.moveTo(x + 228, y - 52); ctx.lineTo(x + 240, y - 12);
      ctx.moveTo(x + 196, y - 52); ctx.lineTo(x + 196, y - 12); ctx.stroke();
      // antenna with blinking beacon
      ctx.strokeStyle = '#c7d2fe'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x + 52, y - 14); ctx.lineTo(x + 52, y - 150); ctx.stroke();
      ctx.lineWidth = 3.4;
      [-118, -92, -66].forEach(function (ay) { ctx.beginPath(); ctx.moveTo(x + 28, y + ay); ctx.lineTo(x + 76, y + ay); ctx.stroke(); });
      if (Math.sin(now / 420) > 0) {
        ctx.fillStyle = 'rgba(248,113,113,.35)'; ctx.beginPath(); ctx.arc(x + 52, y - 158, 20, 0, 6.29); ctx.fill();
      }
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(x + 52, y - 158, 8, 0, 6.29); ctx.fill();
    } else {
      // AC unit + vent + potted plant
      ctx.fillStyle = '#94a3b8'; rr(x + 18, y - 66, 86, 52, 8); ctx.fill();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x + 61, y - 40, 19, 0, 6.29); ctx.stroke();
      for (var bl = 0; bl < 3; bl++) {
        var ba = now / 90 + bl * 2.09;
        ctx.beginPath(); ctx.moveTo(x + 61, y - 40);
        ctx.lineTo(x + 61 + Math.cos(ba) * 17, y - 40 + Math.sin(ba) * 17); ctx.stroke();
      }
      ctx.fillStyle = '#b45309';
      ctx.beginPath(); ctx.moveTo(x + 196, y - 14); ctx.lineTo(x + 208, y - 52); ctx.lineTo(x + 244, y - 52); ctx.lineTo(x + 256, y - 14); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      for (var lf = -2; lf <= 2; lf++) {
        ctx.beginPath(); ctx.moveTo(x + 226, y - 50);
        ctx.quadraticCurveTo(x + 226 + lf * 17, y - 86, x + 226 + lf * 26, y - 104 + Math.abs(lf) * 9); ctx.stroke();
      }
    }
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    ctx.save();
    if (now < shakeUntil) ctx.translate((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10);
    var storming = now < state.stormUntil;
    // layered dusk sky
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    if (storming) { sky.addColorStop(0, '#111827'); sky.addColorStop(0.55, '#374151'); sky.addColorStop(1, '#4c1d95'); }
    else { sky.addColorStop(0, '#1b1550'); sky.addColorStop(0.42, '#6d28d9'); sky.addColorStop(0.72, '#db2777'); sky.addColorStop(1, '#f97316'); }
    ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
    // stars twinkle (fade in storm)
    for (var s = 0; s < 90; s++) {
      var sx = (s * 197 + 41) % W, sy = (s * 131 + 17) % 430;
      var tw = 0.3 + 0.7 * Math.abs(Math.sin(now / 700 + s * 1.7));
      ctx.fillStyle = 'rgba(255,255,255,' + (tw * (storming ? 0.25 : 0.9)).toFixed(2) + ')';
      var ss = s % 7 === 0 ? 4.4 : 2.6;
      ctx.fillRect(sx, sy, ss, ss);
    }
    // crescent moon + halo
    ctx.fillStyle = 'rgba(254,249,195,.16)'; ctx.beginPath(); ctx.arc(918, 118, 92, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(918, 118, 56, 0, 6.29); ctx.fill();
    ctx.fillStyle = storming ? '#232c3d' : '#3b2070';
    ctx.beginPath(); ctx.arc(946, 100, 50, 0, 6.29); ctx.fill();
    // drifting clouds (dark storm bank when storming)
    for (var cl = 0; cl < 6; cl++) {
      var cx = ((cl * 263 + now / (storming ? 26 : 90)) % 1300) - 130;
      var cy = 66 + (cl % 3) * 74 + Math.sin(now / 1600 + cl) * 8;
      ctx.fillStyle = storming ? 'rgba(31,41,55,.92)' : 'rgba(255,214,232,.30)';
      [[0, 0, 74, 30], [-58, 10, 52, 22], [58, 10, 56, 24], [6, -20, 48, 24]].forEach(function (p) {
        ctx.beginPath(); ctx.ellipse(cx + p[0], cy + p[1], p[2], p[3], 0, 0, 6.29); ctx.fill();
      });
    }
    // ferris wheel silhouette + hot-air balloon (mid-depth)
    ctx.save(); ctx.translate(392, 392);
    ctx.strokeStyle = 'rgba(199,210,254,.5)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, 148, 0, 6.29); ctx.stroke();
    ctx.lineWidth = 3.4;
    for (var fw = 0; fw < 8; fw++) {
      var fa = fw * Math.PI / 4 + now / 24000;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(fa) * 148, Math.sin(fa) * 148); ctx.stroke();
      ctx.fillStyle = ['#f472b6', '#fbbf24', '#38bdf8', '#a3e635'][fw % 4];
      rr(Math.cos(fa) * 148 - 17, Math.sin(fa) * 148 - 4, 34, 28, 9); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(Math.cos(fa) * 148 - 11, Math.sin(fa) * 148 + 2, 22, 9);
    }
    ctx.strokeStyle = 'rgba(199,210,254,.55)'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-72, 196); ctx.moveTo(0, 0); ctx.lineTo(72, 196); ctx.stroke();
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(0, 0, 13, 0, 6.29); ctx.fill();
    ctx.restore();
    var balX = 700 + Math.sin(now / 5200) * 46, balY = 238 + Math.sin(now / 2100) * 16;
    ctx.save(); ctx.translate(balX, balY);
    ['#ef4444', '#f59e0b', '#facc15', '#22c55e', '#38bdf8'].forEach(function (bc, bi) {
      ctx.fillStyle = bc;
      ctx.beginPath(); ctx.ellipse((bi - 2) * 17, 0, 19, 52, 0, 0, 6.29); ctx.fill();
    });
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-26, 42); ctx.lineTo(-15, 74); ctx.moveTo(26, 42); ctx.lineTo(15, 74); ctx.stroke();
    ctx.fillStyle = '#92400e'; rr(-19, 74, 38, 27, 5); ctx.fill();
    ctx.fillStyle = '#f2c29b'; ctx.beginPath(); ctx.arc(0, 68, 10, 0, 6.29); ctx.fill();
    ctx.restore();
    // skyline depth layers
    drawBuildingLayer(H + 6, storming ? '#2b3550' : '#46348a', 3, 340, 680, 0.55);
    drawBuildingLayer(H + 6, storming ? '#1e2742' : '#32236e', 7, 230, 500, 0.8);
    // safety net: sagging grid on poles
    ctx.strokeStyle = '#78716c'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(238, 1000); ctx.lineTo(238, 756); ctx.moveTo(842, 1000); ctx.lineTo(842, 700); ctx.stroke();
    ctx.fillStyle = 'rgba(186,230,253,.17)';
    ctx.beginPath();
    ctx.moveTo(238, 756); ctx.quadraticCurveTo(540, 906, 842, 700);
    ctx.quadraticCurveTo(540, 800, 238, 756); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(224,242,254,.9)'; ctx.lineWidth = 4.2;
    for (var ni = 0; ni <= 10; ni++) {
      var np = ni / 10, nx = 238 + 604 * np;
      var nTop = (1 - np) * (1 - np) * 756 + 2 * (1 - np) * np * 906 + np * np * 700;
      ctx.beginPath(); ctx.moveTo(nx, nTop); ctx.lineTo(nx, nTop + 44 - Math.sin(np * Math.PI) * 12); ctx.stroke();
    }
    for (var nj = 0; nj <= 3; nj++) {
      ctx.beginPath();
      ctx.moveTo(238, 756 + nj * 15);
      ctx.quadraticCurveTo(540, 906 - nj * 26, 842, 700 + nj * 15);
      ctx.stroke();
    }
    pill('SAFETY NET', 540, 918, 'rgba(12,10,40,.62)', '#bae6fd', 21);
    // foreground rooftops
    drawRooftop(-10, 652, 272, 360, false, now);
    drawRooftop(818, 500, 272, 512, true, now);
    // string lights along both parapets
    [[0, 636, 262], [828, 484, 1080]].forEach(function (seg) {
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(seg[0], seg[1]);
      ctx.quadraticCurveTo((seg[0] + seg[2]) / 2, seg[1] + 34, seg[2], seg[1]); ctx.stroke();
      for (var li = 0; li <= 8; li++) {
        var lp = li / 8;
        var lx = seg[0] + (seg[2] - seg[0]) * lp;
        var ly = seg[1] + Math.sin(lp * Math.PI) * 30 + 8;
        var lc = ['#fbbf24', '#f472b6', '#38bdf8', '#a3e635'][li % 4];
        ctx.fillStyle = lc; ctx.shadowColor = lc; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(lx, ly, 6.5, 0, 6.29); ctx.fill(); ctx.shadowBlur = 0;
      }
    });
    // cheering crowds on both roofs
    for (var ci = 0; ci < 5; ci++) {
      drawCrowdPerson(38 + ci * 50, 640, 0.82, CROWD[ci], now, ci * 1.31);
      drawCrowdPerson(858 + ci * 50, 488, 0.82, CROWD[ci + 5], now, ci * 1.73 + 2);
    }
    drawCrowdPerson(128, 640, 0.95, CROWD[10], now, 4.2);
    drawCrowdPerson(958, 488, 0.95, CROWD[11], now, 5.1);
    // START / FINISH signs
    pill('★ START', 118, 726, 'rgba(13,84,43,.88)', '#bbf7d0', 25);
    pill('🏁 FINISH', 954, 574, 'rgba(127,29,29,.9)', '#fecaca', 25);
    // rope anchors + sagging rope + checkpoint pennants
    ctx.fillStyle = '#57534e';
    ctx.beginPath(); ctx.arc(238, 652, 15, 0, 6.29); ctx.arc(856, 500, 15, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#d6d3d1';
    ctx.beginPath(); ctx.arc(238, 652, 7, 0, 6.29); ctx.arc(856, 500, 7, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath();
    for (var rp = 0; rp <= 40; rp++) { var q = ropePoint(rp / 40); if (rp === 0) ctx.moveTo(q.x, q.y + 7); else ctx.lineTo(q.x, q.y + 7); }
    ctx.stroke();
    ctx.strokeStyle = '#f5f0e6'; ctx.lineWidth = 7;
    ctx.beginPath();
    for (var rp2 = 0; rp2 <= 40; rp2++) { var q2 = ropePoint(rp2 / 40); if (rp2 === 0) ctx.moveTo(q2.x, q2.y); else ctx.lineTo(q2.x, q2.y); }
    ctx.stroke();
    [0.25, 0.5, 0.75].forEach(function (cp, i) {
      var pt = ropePoint(cp);
      var done = state.progress >= cp;
      ctx.strokeStyle = '#e7e5e4'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pt.x, pt.y - 52); ctx.stroke();
      ctx.fillStyle = done ? '#22c55e' : ['#38bdf8', '#fbbf24', '#f472b6'][i];
      ctx.beginPath(); ctx.moveTo(pt.x, pt.y - 52);
      ctx.lineTo(pt.x + 40, pt.y - 42 + Math.sin(now / 200 + i * 2) * 4);
      ctx.lineTo(pt.x, pt.y - 30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'left';
      ctx.fillText(Math.round(cp * 100) + '%', pt.x + 8, pt.y + 26);
    });
    // ambient circling pigeons
    for (var pg = 0; pg < state.pigeonsCircling; pg++) {
      var pa = now / 2600 + pg * 2.1;
      drawPigeon(540 + Math.cos(pa) * 330, 300 + Math.sin(pa * 1.4) * 76, 0.62, now + pg * 300, Math.cos(pa) > 0 ? -1 : 1, false);
    }
    // wind streaks (strength follows live wind)
    var wf = currentWindForce();
    var streaks = Math.min(26, 4 + Math.round(Math.abs(wf) / 3));
    ctx.strokeStyle = 'rgba(224,242,254,.55)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (var ws = 0; ws < streaks; ws++) {
      var wx2 = ((ws * 173 + now / (storming ? 3.2 : 7) * (wf >= 0 ? 1 : -1)) % 1240 + 1240) % 1240 - 80;
      var wy2 = 150 + ((ws * 211) % 560);
      var wl = 44 + (ws % 4) * 22;
      ctx.beginPath(); ctx.moveTo(wx2, wy2);
      ctx.quadraticCurveTo(wx2 + wl * 0.5 * (wf >= 0 ? 1 : -1), wy2 - 9, wx2 + wl * (wf >= 0 ? 1 : -1), wy2);
      ctx.stroke();
    }
    // flying hazards with trails + name pills
    state.hazards.forEach(function (hz) {
      var k = Math.min(1, hz.t / hz.dur);
      var hx = hz.fromX + (hz.targetX - hz.fromX) * k;
      var hy = hz.fromY + (hz.targetY - hz.fromY) * k + Math.sin(k * Math.PI) * -46;
      var flip = hz.targetX >= hz.fromX ? 1 : -1;
      for (var tr = 1; tr <= 4; tr++) {
        ctx.fillStyle = 'rgba(255,255,255,' + (0.20 - tr * 0.04) + ')';
        ctx.beginPath(); ctx.arc(hx - flip * tr * 26, hy + tr * 5, 13 - tr * 2, 0, 6.29); ctx.fill();
      }
      if (hz.kind === 'pigeon') {
        drawPigeon(hx, hy, 1.25, now, flip, true);
      } else {
        ctx.save(); ctx.translate(hx, hy); ctx.rotate(now / 130 * flip);
        ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(0, 0, 30, 0, 6.29); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(0, 0, 30, -0.6, 0.9); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 30, Math.PI - 0.6, Math.PI + 0.9); ctx.stroke();
        ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(30, 0); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(-11, -12, 8, 0, 6.29); ctx.fill();
        ctx.restore();
      }
      pill(hz.viewerName, hx, hy - 58, 'rgba(12,10,40,.72)', '#fff', 22);
    });
    drawWalker(now);
    // particles
    fx = fx.filter(function (p) { return p.life > 0; });
    fx.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.kind === 'confetti' ? 0.045 : -0.012;
      p.life -= p.decay; p.rot += 0.08;
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.kind === 'heart') {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.moveTo(0, p.size * 0.9);
        ctx.bezierCurveTo(-p.size * 1.3, -p.size * 0.2, -p.size * 0.55, -p.size * 1.15, 0, -p.size * 0.4);
        ctx.bezierCurveTo(p.size * 0.55, -p.size * 1.15, p.size * 1.3, -p.size * 0.2, 0, p.size * 0.9);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        for (var sp = 0; sp < 8; sp++) {
          var sr = sp % 2 ? p.size * 0.42 : p.size;
          var sa = sp * Math.PI / 4;
          if (sp === 0) ctx.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
          else ctx.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
        }
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      if (p.text) pill(p.text, p.x, p.y - 26, 'rgba(12,10,40,.72)', '#fde68a', 24);
    });
    // storm rain + lightning
    if (storming) {
      ctx.strokeStyle = 'rgba(186,230,253,.65)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      if (!rainDrops.length) {
        for (var rd = 0; rd < 110; rd++) rainDrops.push({ x: Math.random() * W, y: Math.random() * H });
      }
      rainDrops.forEach(function (d) {
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 9, d.y + 30); ctx.stroke();
        d.y += 26; d.x -= 4;
        if (d.y > H) { d.y = -24; d.x = Math.random() * W; }
      });
      if (now < lightningUntil) {
        ctx.fillStyle = 'rgba(255,255,255,.30)'; ctx.fillRect(-20, -20, W + 40, H + 40);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(760, 40); ctx.lineTo(690, 230); ctx.lineTo(742, 230); ctx.lineTo(660, 430);
        ctx.lineTo(800, 205); ctx.lineTo(742, 205); ctx.lineTo(822, 40); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(253,224,71,.5)'; ctx.lineWidth = 16; ctx.stroke();
      }
    } else { rainDrops = []; }
    // vignette
    var vg = ctx.createRadialGradient(540, 470, 380, 540, 470, 860);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(8,4,32,.42)');
    ctx.fillStyle = vg; ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.restore();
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
    var fp = walkerPos(); spawnFx(fp.x, fp.y - 280, 'heart', 10, null, 'STEADY!');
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
