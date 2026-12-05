/* Error Storm — gifts flood a fake desktop with error windows; the streamer
   clicks Close on every one before the timer runs out. Chat is the antagonist. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '037-error-storm',
    roundLengthMs: 20000,       // round timer. 20s is the TEST-FRIENDLY default
                                // so a scripted sequence can reach a round end;
                                // set to 60*1000 (60 seconds) for a real live stream.
    breatherMs: 10000,          // breather between survived rounds (10s)
    maxWindows: 40,             // global on-screen cap; excess spawns queue
    giftWindows: { small: 1, medium: 3, large: 5 }, // windows per gift tier
    bossEnabled: true,          // a large gift also spawns one boss window
    bossClicks: 3,              // clicks needed to close a boss window
    bossCloseDrifts: true,      // boss Close button jumps sideways on each non-final click
    likeWindowEvery: 50,        // every N likes spawns 1 small window
    likeSpawnMinGapMs: 5000,    // at most one like-spawn per 5s
    shareWindows: 2,            // windows spawned by a share
    followWindows: 1,           // windows spawned by a follow
    ambientIntervalMs: 10000,   // idle ambient spawn: 1 window per 10s
    ambientDuringRound: true,   // the storm also drips ambient windows mid-round
    ambientRampPerRound: 0.8,   // ambient interval multiplier per round survived (storm gets faster)
    commentMoreEnabled: false,  // off by default: a comment with MORE from a viewer
                                // who already gifted adds +1 window, once per viewer per round
    commentMoreWord: 'MORE',
    driftEnabled: true,         // windows drift slightly; Close buttons always stay in frame
    driftMs: 1500,              // how often windows drift
    driftPx: 14,                // max drift per step in each direction
    dingThrottleMs: 300,        // at most one spawn ding per 300ms
    errorMessages: [
      'Error 404: Sanity not found',
      'Your stream has performed an illegal operation',
      'The hamster powering this stream needs a break',
      'Warning: too much awesome detected',
      'Error: the chat is too powerful',
      'Oops! The bits fell over. Please stand by.',
      'Critical error: the streamer blinked',
      'Your vibe.exe has stopped responding',
      'Error 418: I am a teapot, not a streamer',
      'Warning: fun levels exceeding safe limits',
      'The internet gremlins are at it again',
      'Error: cannot find the "off" switch for chat',
      'Your download of good luck failed. Retry?',
      'Alert: the streamer is out of excuses',
      'Error 007: Licence to lag'
    ]
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'idle',              // idle | playing | breather | over
    paused: false,
    round: 1,
    remainingMs: SETTINGS.roundLengthMs,
    breatherRemainingMs: 0,
    windows: [],                // live window objects
    queue: [],                  // spawn requests waiting for a free slot
    nextWindowId: 1,
    totalSpawned: 0,
    totalClosed: 0,
    totalGifts: 0,
    totalLikes: 0,
    totalShares: 0,
    totalFollows: 0,
    roundsSurvived: 0,
    bestStreak: 0,
    likeSinceSpawn: 0,
    lastLikeSpawnAt: 0,
    lastDingAt: 0,
    lastAlarmSecond: -1,
    lastAmbientAt: Date.now(),
    stormBringers: {},          // viewer name -> windows spawned
    giftedViewers: {},          // viewer name -> true (for the MORE rule)
    moreUsedThisRound: {},      // viewer name -> true
    latestGifter: null
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var topBoard = TikLive.leaderboard(5);

  var desktopEl = document.getElementById('es-desktop');
  var windowsEl = document.getElementById('es-windows');
  var overlayEl = document.getElementById('es-overlay');
  var overlayTitleEl = document.getElementById('es-overlay-title');
  var overlaySubEl = document.getElementById('es-overlay-sub');
  var overlayEmojiEl = document.getElementById('es-overlay-emoji');
  var overlayStartEl = document.getElementById('es-overlay-start');
  var timerEl = document.getElementById('es-timer');
  var openEl = document.getElementById('es-open');
  var roundEl = document.getElementById('es-round');
  var scoreEl = document.getElementById('es-score');
  var queuedEl = document.getElementById('es-queued');
  var phaseEl = document.getElementById('es-phase');
  var latestEl = document.getElementById('es-latest');
  document.getElementById('es-top').appendChild(topBoard.root);
  document.getElementById('es-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function score() { return state.totalClosed + state.roundsSurvived; }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function pickMessage() {
    return SETTINGS.errorMessages[Math.floor(Math.random() * SETTINGS.errorMessages.length)];
  }
  function ambientInterval() {
    return Math.round(SETTINGS.ambientIntervalMs * Math.pow(SETTINGS.ambientRampPerRound, state.round - 1));
  }
  function ding() {
    var now = Date.now();
    if (now - state.lastDingAt < SETTINGS.dingThrottleMs) return;
    state.lastDingAt = now;
    TikLive.audio.beep(880, 140);
  }
  function save() {
    store.save({
      phase: state.phase, round: state.round, roundsSurvived: state.roundsSurvived,
      windowsOpen: state.windows.length, queued: state.queue.length,
      totalSpawned: state.totalSpawned, totalClosed: state.totalClosed,
      score: score(), totalGifts: state.totalGifts, totalLikes: state.totalLikes
    });
  }


  // ------------------------------------------------------------ ART (presentation only)
  // Living wallpaper + streamer mascot + particle FX. No game state is
  // read for anything except choosing expressions; nothing here feeds
  // back into mechanics, scoring or event handling.
  var bgCanvas = document.getElementById('es-bg');
  var mascotCanvas = document.getElementById('es-mascot');
  var fxCanvas = document.getElementById('es-fx');
  var faceCanvas = document.getElementById('es-facecam');
  var bgCtx = bgCanvas.getContext('2d');
  var masCtx = mascotCanvas.getContext('2d');
  var fxCtx = fxCanvas.getContext('2d');
  var faceCtx = faceCanvas.getContext('2d');
  var timerBarFill = document.getElementById('es-timerbar-fill');
  var widgetClockEl = document.getElementById('es-widget-clock');
  var fxParticles = [];
  var fxFloats = [];
  var artFlinchUntil = 0;
  var artLastFrame = 0;

  function artResize() {
    var w = desktopEl.clientWidth || 1032, h = desktopEl.clientHeight || 1100;
    [bgCanvas, mascotCanvas, fxCanvas, faceCanvas].forEach(function (cv) {
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    });
    return { w: w, h: h };
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function ell(c, x, y, rx, ry) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
  function circ(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }

  // Cute error-sign mascot face for each window (inline SVG, original art).
  function errorFaceSVG(variant, boss) {
    var body = boss ? '#ef4444' : '#fbbf24';
    var edge = boss ? '#7f1d1d' : '#b45309';
    var cheek = boss ? '#fca5a5' : '#fda4af';
    var eyes = '', mouth = '', extra = '';
    if (boss) {
      extra = '<path d="M18 34 L8 12 L34 24z" fill="#7f1d1d"/><path d="M82 34 L92 12 L66 24z" fill="#7f1d1d"/>' +
        '<path d="M38 16 L44 4 L50 14 L56 4 L62 16 L60 24 L40 24z" fill="#facc15" stroke="#b45309" stroke-width="2"/>';
      eyes = '<path d="M30 52 L44 58 M70 52 L56 58" stroke="#450a0a" stroke-width="5" stroke-linecap="round"/>' +
        '<circle cx="38" cy="63" r="4.5" fill="#450a0a"/><circle cx="62" cy="63" r="4.5" fill="#450a0a"/>';
      mouth = '<path d="M36 78 Q50 70 64 78 L60 86 L54 79 L50 86 L46 79 L40 86z" fill="#fff" stroke="#450a0a" stroke-width="2.5"/>';
    } else if (variant === 0) { // angry
      eyes = '<path d="M31 54 L43 59 M69 54 L57 59" stroke="#451a03" stroke-width="4.5" stroke-linecap="round"/>' +
        '<circle cx="38" cy="64" r="4" fill="#451a03"/><circle cx="62" cy="64" r="4" fill="#451a03"/>';
      mouth = '<path d="M40 82 Q50 76 60 82" fill="none" stroke="#451a03" stroke-width="4" stroke-linecap="round"/>';
    } else if (variant === 1) { // dizzy
      eyes = '<path d="M32 58 l10 10 M42 58 l-10 10 M58 58 l10 10 M68 58 l-10 10" stroke="#451a03" stroke-width="4" stroke-linecap="round"/>';
      mouth = '<path d="M40 82 q5-5 10 0 q5 5 10 0" fill="none" stroke="#451a03" stroke-width="4" stroke-linecap="round"/>';
      extra = '<path d="M22 30 l3 7 7 1 -5 5 1 7 -6-4 -6 4 1-7 -5-5 7-1z" fill="#fde68a" stroke="#b45309"/>' +
        '<path d="M78 24 l2.5 6 6 1 -4.5 4 1 6 -5-3.5 -5 3.5 1-6 -4.5-4 6-1z" fill="#fde68a" stroke="#b45309"/>';
    } else if (variant === 2) { // smug
      eyes = '<path d="M31 63 Q38 58 45 63 M55 63 Q62 58 69 63" fill="none" stroke="#451a03" stroke-width="4.5" stroke-linecap="round"/>';
      mouth = '<path d="M42 80 Q54 86 62 78" fill="none" stroke="#451a03" stroke-width="4" stroke-linecap="round"/>';
    } else { // shocked
      eyes = '<circle cx="38" cy="62" r="7" fill="#fff" stroke="#451a03" stroke-width="2.5"/>' +
        '<circle cx="62" cy="62" r="7" fill="#fff" stroke="#451a03" stroke-width="2.5"/>' +
        '<circle cx="38" cy="64" r="3" fill="#451a03"/><circle cx="62" cy="64" r="3" fill="#451a03"/>';
      mouth = '<ellipse cx="50" cy="81" rx="6" ry="8" fill="#7c2d12"/>';
      extra = '<path d="M78 44 q8 12 0 18 q-8-6 0-18" fill="#7dd3fc"/>';
    }
    return '<svg viewBox="0 0 100 100">' + extra +
      '<path d="M50 12 L92 86 Q94 92 87 92 L13 92 Q6 92 8 86z" fill="' + body + '" stroke="' + edge + '" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M50 24 L80 82 L20 82z" fill="rgba(255,255,255,.28)"/>' +
      '<circle cx="29" cy="74" r="6" fill="' + cheek + '" opacity=".85"/><circle cx="71" cy="74" r="6" fill="' + cheek + '" opacity=".85"/>' +
      eyes + mouth + '</svg>';
  }

  // ------------------------------------------------------------ particles
  function fxBurst(x, y, colors, n, speed, shapes) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.9);
      fxParticles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.35,
        life: 0, maxLife: 550 + Math.random() * 650,
        size: 4 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 12,
        color: colors[Math.floor(Math.random() * colors.length)],
        shape: shapes ? shapes[Math.floor(Math.random() * shapes.length)] : 'dot',
        grav: 620
      });
    }
    if (fxParticles.length > 420) fxParticles.splice(0, fxParticles.length - 420);
  }
  function fxFloat(x, y, text, color) {
    fxFloats.push({ x: x, y: y, text: text, color: color, at: performance.now() });
    if (fxFloats.length > 14) fxFloats.shift();
  }
  function artOnSpawn(win) {
    var cx = win.x + win.w / 2, cy = win.y + 100;
    if (win.boss) {
      fxBurst(cx, cy, ['#ef4444', '#f97316', '#facc15', '#7f1d1d'], 46, 430, ['dot', 'rect', 'star']);
      fxFloat(cx, cy - 60, '👹 BOSS ERROR!', '#fca5a5');
      desktopEl.classList.remove('es-bossflash'); void desktopEl.offsetWidth;
      desktopEl.classList.add('es-bossflash');
    } else {
      fxBurst(cx, cy, ['#facc15', '#38bdf8', '#f472b6', '#ffffff'], 14, 260, ['dot', 'star']);
    }
    artFlinchUntil = performance.now() + 420;
  }
  function artOnClose(win) {
    var cx = win.x + win.w / 2, cy = win.y + 100;
    fxBurst(cx, cy, ['#4ade80', '#a7f3d0', '#fde68a', '#ffffff'], 22, 320, ['dot', 'star', 'rect']);
    fxFloat(cx, cy - 46, '+1 CLOSED!', '#86efac');
  }
  function artOnBossHit(win) {
    fxBurst(win.x + win.w - 40, win.y + 30, ['#facc15', '#f97316', '#ffffff'], 18, 340, ['dot', 'star']);
    fxFloat(win.x + win.w / 2, win.y + 60, win.clicksLeft + ' MORE!', '#fca5a5');
    artFlinchUntil = performance.now() + 300;
  }
  function artOnShake(win) {
    fxBurst(win.x + win.w / 2, win.y + 90, ['#e2e8f0', '#facc15'], 6, 180, ['dot']);
  }
  function artOnClear() {
    var w = desktopEl.clientWidth || 1032;
    for (var i = 0; i < 90; i++) {
      fxParticles.push({
        x: Math.random() * w, y: -30 - Math.random() * 260,
        vx: (Math.random() - 0.5) * 90, vy: 130 + Math.random() * 170,
        life: 0, maxLife: 2400 + Math.random() * 1200,
        size: 7 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14,
        color: ['#f472b6', '#facc15', '#38bdf8', '#4ade80', '#a78bfa'][i % 5],
        shape: 'rect', grav: 60
      });
    }
  }
  function artOnOver() {
    var w = desktopEl.clientWidth || 1032, h = desktopEl.clientHeight || 1100;
    fxBurst(w / 2, h * 0.42, ['#ef4444', '#f97316', '#94a3b8', '#facc15'], 70, 520, ['dot', 'rect', 'star']);
  }
  function artHud() {
    if (timerBarFill) {
      var frac = state.phase === 'breather'
        ? state.breatherRemainingMs / SETTINGS.breatherMs
        : state.remainingMs / SETTINGS.roundLengthMs;
      timerBarFill.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%';
      timerBarFill.classList.toggle('es-low', state.phase === 'playing' && frac <= 0.3);
    }
    desktopEl.classList.toggle('es-danger',
      state.phase === 'playing' && (state.windows.length >= 15 || state.remainingMs <= 5000));
    if (widgetClockEl) {
      var d = new Date();
      widgetClockEl.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
  }

  // ------------------------------------------------------------ wallpaper
  var artClouds = [
    { x: 0.16, y: 110, s: 1.0, v: 7 }, { x: 0.52, y: 74, s: 0.75, v: 10 },
    { x: 0.84, y: 150, s: 1.15, v: 5 }, { x: 0.34, y: 210, s: 0.6, v: 13 },
    { x: 0.68, y: 262, s: 0.55, v: 15 }
  ];
  function drawCloud(c, x, y, s, alpha) {
    c.save(); c.globalAlpha = alpha; c.fillStyle = '#ffffff';
    ell(c, x, y, 74 * s, 30 * s); ell(c, x - 52 * s, y + 8 * s, 48 * s, 23 * s);
    ell(c, x + 54 * s, y + 8 * s, 52 * s, 24 * s); ell(c, x + 4 * s, y - 20 * s, 46 * s, 27 * s);
    c.fillStyle = 'rgba(191,219,254,.8)'; ell(c, x, y + 16 * s, 66 * s, 17 * s);
    c.restore();
  }
  function drawPine(c, x, y, s, color) {
    c.fillStyle = '#5b3a1e'; c.fillRect(x - 4 * s, y - 16 * s, 8 * s, 16 * s);
    c.fillStyle = color;
    for (var i = 0; i < 3; i++) {
      var w = (44 - i * 11) * s, ty = y - 14 * s - i * 30 * s;
      c.beginPath(); c.moveTo(x - w / 2, ty); c.lineTo(x + w / 2, ty); c.lineTo(x, ty - 42 * s);
      c.closePath(); c.fill();
    }
  }
  function drawWallpaper(c, W, H, now) {
    var sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(0.42, '#2563eb');
    sky.addColorStop(0.75, '#6d28d9'); sky.addColorStop(1, '#7c3aed');
    c.fillStyle = sky; c.fillRect(0, 0, W, H);
    // Sparkle pixels / stars in the upper sky.
    for (var i = 0; i < 46; i++) {
      var sx = (i * 173.3) % W, sy = (i * 97.7) % (H * 0.5);
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(now / 700 + i * 1.7));
      c.save(); c.globalAlpha = tw * 0.8; c.fillStyle = '#e0f2fe';
      var ss = 3 + (i % 3) * 2;
      c.fillRect(sx - ss / 2, sy - 1.5, ss, 3); c.fillRect(sx - 1.5, sy - ss / 2, 3, ss);
      c.restore();
    }
    // Sun with a sleepy-happy face + slow rays.
    var sunX = W * 0.40, sunY = 168, sunR = 72;
    c.save(); c.translate(sunX, sunY); c.rotate(now / 26000);
    c.fillStyle = 'rgba(253,224,71,.5)';
    for (var r = 0; r < 12; r++) {
      c.rotate(Math.PI / 6);
      c.beginPath(); c.moveTo(sunR + 8, -13); c.lineTo(sunR + 44, 0); c.lineTo(sunR + 8, 13);
      c.closePath(); c.fill();
    }
    c.restore();
    var sunGrad = c.createRadialGradient(sunX - 22, sunY - 26, 10, sunX, sunY, sunR + 8);
    sunGrad.addColorStop(0, '#fef9c3'); sunGrad.addColorStop(0.6, '#fde047'); sunGrad.addColorStop(1, '#f59e0b');
    c.fillStyle = sunGrad; circ(c, sunX, sunY, sunR);
    c.strokeStyle = '#b45309'; c.lineWidth = 4; c.beginPath(); c.arc(sunX, sunY, sunR, 0, 6.29); c.stroke();
    var blink = (now % 3600) < 130;
    c.strokeStyle = '#92400e'; c.lineWidth = 5; c.lineCap = 'round';
    if (blink) {
      c.beginPath(); c.moveTo(sunX - 34, sunY - 8); c.lineTo(sunX - 16, sunY - 8);
      c.moveTo(sunX + 16, sunY - 8); c.lineTo(sunX + 34, sunY - 8); c.stroke();
    } else {
      c.fillStyle = '#92400e'; circ(c, sunX - 25, sunY - 10, 6); circ(c, sunX + 25, sunY - 10, 6);
      c.fillStyle = '#fff'; circ(c, sunX - 27, sunY - 12, 2); circ(c, sunX + 23, sunY - 12, 2);
    }
    c.beginPath(); c.arc(sunX, sunY + 8, 24, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    c.fillStyle = 'rgba(244,114,182,.55)'; ell(c, sunX - 42, sunY + 12, 12, 8); ell(c, sunX + 42, sunY + 12, 12, 8);
    // Drifting clouds.
    artClouds.forEach(function (cl) {
      var cx = ((cl.x * W + now / 1000 * cl.v) % (W + 320)) - 160;
      drawCloud(c, cx, cl.y, cl.s, 0.92);
    });
    // Birds.
    c.strokeStyle = 'rgba(15,23,42,.65)'; c.lineWidth = 4; c.lineCap = 'round';
    for (var b = 0; b < 4; b++) {
      var bx = ((b * 290 + now / 55) % (W + 160)) - 80;
      var by = 120 + b * 46 + Math.sin(now / 420 + b * 2) * 9;
      var flap = Math.sin(now / 150 + b * 1.9) * 8;
      c.beginPath();
      c.moveTo(bx - 20, by + flap); c.quadraticCurveTo(bx - 8, by - 8, bx, by);
      c.quadraticCurveTo(bx + 8, by - 8, bx + 20, by + flap); c.stroke();
    }
    // Giant translucent warning-sign watermark.
    c.save(); c.globalAlpha = 0.13; c.strokeStyle = '#ffffff'; c.lineWidth = 16; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(W * 0.56, H * 0.30); c.lineTo(W * 0.86, H * 0.62); c.lineTo(W * 0.26, H * 0.62);
    c.closePath(); c.stroke();
    c.fillStyle = '#ffffff'; c.font = '900 190px system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText('!', W * 0.56, H * 0.60);
    c.restore();
    // Mountain layers.
    function ridge(baseY, amp, color, seed, snow) {
      var pts = [];
      for (var x = 0; x <= W; x += 86) {
        pts.push([x, baseY - Math.abs(Math.sin(x * 0.011 + seed)) * amp - ((x * 37 + seed * 91) % 53)]);
      }
      c.fillStyle = color; c.beginPath(); c.moveTo(0, H);
      pts.forEach(function (pt) { c.lineTo(pt[0], pt[1]); });
      c.lineTo(W, H); c.closePath(); c.fill();
      if (snow) {
        c.fillStyle = 'rgba(255,255,255,.88)';
        pts.forEach(function (pt) {
          if (pt[1] >= baseY - amp * 0.72) return;
          c.beginPath(); c.moveTo(pt[0] - 24, pt[1] + 32); c.lineTo(pt[0], pt[1]);
          c.lineTo(pt[0] + 24, pt[1] + 32); c.lineTo(pt[0] + 8, pt[1] + 22);
          c.lineTo(pt[0], pt[1] + 31); c.lineTo(pt[0] - 9, pt[1] + 21);
          c.closePath(); c.fill();
        });
      }
    }
    ridge(H * 0.66, 210, 'rgba(76,29,149,.93)', 2.1, true);
    ridge(H * 0.76, 170, 'rgba(30,64,175,.96)', 5.4, true);
    // Rolling hills.
    var hill = c.createLinearGradient(0, H * 0.72, 0, H);
    hill.addColorStop(0, '#22c55e'); hill.addColorStop(1, '#15803d');
    c.fillStyle = hill;
    c.beginPath(); c.moveTo(0, H * 0.84);
    c.quadraticCurveTo(W * 0.28, H * 0.70, W * 0.58, H * 0.83);
    c.quadraticCurveTo(W * 0.82, H * 0.93, W, H * 0.85);
    c.lineTo(W, H); c.lineTo(0, H); c.closePath(); c.fill();
    c.fillStyle = 'rgba(20,83,45,.55)';
    c.beginPath(); c.moveTo(0, H * 0.94);
    c.quadraticCurveTo(W * 0.4, H * 0.84, W, H * 0.95);
    c.lineTo(W, H); c.lineTo(0, H); c.closePath(); c.fill();
    // Pines + flowers on the hills.
    var pines = [[0.08, 0.86, 1.1], [0.2, 0.80, 0.8], [0.86, 0.84, 1.2], [0.95, 0.90, 0.9], [0.68, 0.88, 0.7], [0.3, 0.90, 0.65]];
    pines.forEach(function (p) { drawPine(c, p[0] * W, p[1] * H, p[2], '#14532d'); });
    for (var f = 0; f < 60; f++) {
      var fx = (f * 151.7) % W, fy = H * 0.86 + ((f * 67.3) % (H * 0.12));
      c.fillStyle = ['#f472b6', '#fde047', '#ffffff', '#fb923c'][f % 4];
      circ(c, fx, fy, 4.5);
      c.fillStyle = '#fef9c3'; circ(c, fx, fy, 1.8);
    }
    // Soft top-light sheen.
    var sheen = c.createLinearGradient(0, 0, W, H * 0.6);
    sheen.addColorStop(0, 'rgba(255,255,255,.14)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
    c.fillStyle = sheen; c.fillRect(0, 0, W, H);
  }

  // ------------------------------------------------------------ streamer mascot
  function artMood() {
    if (state.paused) return 'sleep';
    if (state.phase === 'over') return 'dizzy';
    if (state.phase === 'breather') return 'celebrate';
    if (state.phase === 'idle') return 'wave';
    if (state.windows.length >= 15) return 'panic';
    if (state.windows.length >= 6) return 'worried';
    return 'focused';
  }
  function drawMascot(c, cx0, deskY, now) {
    var mood = artMood();
    var flinch = now < artFlinchUntil ? Math.sin(now / 26) * 7 : 0;
    var bob = Math.sin(now / 520) * (5 + (window.__p2look ? window.__p2look.excite * 7 : 0)); // pass-2 panic bounce on gift floods
    var cx = cx0 + flinch;
    var headY = deskY - 318 + bob;
    var headR = 96;
    // Ground shadow.
    c.fillStyle = 'rgba(2,6,23,.35)'; ell(c, cx, deskY + 52, 330, 34);
    // Chair back.
    c.fillStyle = '#312e81'; rr(c, cx - 138, headY - 66, 276, 330, 64); c.fill();
    c.fillStyle = '#4338ca'; rr(c, cx - 118, headY - 46, 236, 300, 52); c.fill();
    c.fillStyle = 'rgba(255,255,255,.14)'; rr(c, cx - 118, headY - 46, 60, 300, 30); c.fill();
    // Long hair behind shoulders.
    c.fillStyle = '#3b2314';
    c.beginPath();
    c.moveTo(cx - 108, headY - 30);
    c.quadraticCurveTo(cx - 138, headY + 190, cx - 96, deskY - 58 + Math.sin(now / 600) * 5);
    c.quadraticCurveTo(cx - 60, deskY - 96, cx - 52, headY + 60);
    c.lineTo(cx + 52, headY + 60);
    c.quadraticCurveTo(cx + 60, deskY - 96, cx + 96, deskY - 58 + Math.cos(now / 600) * 5);
    c.quadraticCurveTo(cx + 138, headY + 190, cx + 108, headY - 30);
    c.quadraticCurveTo(cx, headY - 128, cx - 108, headY - 30);
    c.closePath(); c.fill();
    // Hoodie body.
    var bodyGrad = c.createLinearGradient(cx - 120, headY, cx + 120, deskY);
    bodyGrad.addColorStop(0, '#14b8a6'); bodyGrad.addColorStop(1, '#0f766e');
    c.fillStyle = bodyGrad;
    c.beginPath();
    c.moveTo(cx - 118, deskY - 6);
    c.quadraticCurveTo(cx - 126, headY + 128, cx - 66, headY + 92);
    c.quadraticCurveTo(cx, headY + 70, cx + 66, headY + 92);
    c.quadraticCurveTo(cx + 126, headY + 128, cx + 118, deskY - 6);
    c.closePath(); c.fill();
    // Tee triangle + zipper + pocket.
    c.fillStyle = '#fff7ed';
    c.beginPath(); c.moveTo(cx - 34, headY + 84); c.lineTo(cx + 34, headY + 84); c.lineTo(cx, headY + 152);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(4,47,46,.55)'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(cx, headY + 152); c.lineTo(cx, deskY - 14); c.stroke();
    c.fillStyle = 'rgba(4,47,46,.28)'; rr(c, cx - 58, deskY - 74, 116, 52, 14); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 3; rr(c, cx - 58, deskY - 74, 116, 52, 14); c.stroke();
    // Neck + face.
    c.fillStyle = '#f2b98a'; rr(c, cx - 24, headY + 62, 48, 44, 16); c.fill();
    var faceGrad = c.createRadialGradient(cx - 30, headY - 34, 20, cx, headY, headR + 16);
    faceGrad.addColorStop(0, '#ffe3c2'); faceGrad.addColorStop(1, '#f7c491');
    c.fillStyle = faceGrad; ell(c, cx, headY, headR * 0.92, headR);
    // Ears.
    c.fillStyle = '#f7c491'; circ(c, cx - headR * 0.92, headY + 8, 17); circ(c, cx + headR * 0.92, headY + 8, 17);
    // Fringe / hair top with swoop + highlights.
    c.fillStyle = '#4a2c17';
    c.beginPath();
    c.moveTo(cx - 92, headY - 6);
    c.quadraticCurveTo(cx - 96, headY - 104, cx - 20, headY - 108);
    c.quadraticCurveTo(cx + 84, headY - 112, cx + 92, headY - 18);
    c.quadraticCurveTo(cx + 58, headY - 62, cx + 22, headY - 44);
    c.quadraticCurveTo(cx - 16, headY - 76, cx - 48, headY - 40);
    c.quadraticCurveTo(cx - 76, headY - 58, cx - 92, headY - 6);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(251,191,36,.5)'; c.lineWidth = 6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx - 62, headY - 84); c.quadraticCurveTo(cx - 10, headY - 104, cx + 48, headY - 88); c.stroke();
    // Star hair clip.
    c.save(); c.translate(cx + 66, headY - 58); c.rotate(0.35); c.fillStyle = '#facc15';
    c.beginPath();
    for (var sp = 0; sp < 10; sp++) {
      var ang = sp * Math.PI / 5 - Math.PI / 2, rad = sp % 2 ? 8 : 19;
      var px = Math.cos(ang) * rad, py = Math.sin(ang) * rad;
      if (sp === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath(); c.fill(); c.restore();
    // Headset: band, ear cups, mic.
    c.strokeStyle = '#1e293b'; c.lineWidth = 15;
    c.beginPath(); c.arc(cx, headY - 6, headR + 8, Math.PI * 1.06, Math.PI * 1.94); c.stroke();
    [-1, 1].forEach(function (side) {
      var ex = cx + side * (headR + 4), ey = headY + 6;
      c.fillStyle = '#ec4899'; rr(c, ex - 22, ey - 38, 44, 76, 20); c.fill();
      c.fillStyle = '#be185d'; rr(c, ex - 22, ey + 12, 44, 26, 12); c.fill();
      c.fillStyle = '#fde68a'; circ(c, ex, ey - 8, 9);
      c.fillStyle = 'rgba(255,255,255,.5)'; ell(c, ex - 8, ey - 24, 7, 13);
    });
    c.strokeStyle = '#1e293b'; c.lineWidth = 9; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx + headR + 2, headY + 38);
    c.quadraticCurveTo(cx + 78, headY + 84, cx + 40, headY + 72); c.stroke();
    c.fillStyle = '#1e293b'; ell(c, cx + 34, headY + 71, 15, 11);
    c.fillStyle = '#f472b6'; circ(c, cx + 28, headY + 68, 4);
    // ---- face by mood
    var eyeY = headY + 6, eyeDX = 36;
    var blink = (now % 3400) < 120 && mood !== 'panic' && mood !== 'dizzy' && mood !== 'celebrate' && mood !== 'sleep';
    c.lineCap = 'round';
    // Brows.
    c.strokeStyle = '#4a2c17'; c.lineWidth = 7;
    if (mood === 'focused') {
      c.beginPath(); c.moveTo(cx - eyeDX - 18, eyeY - 34); c.lineTo(cx - eyeDX + 16, eyeY - 26);
      c.moveTo(cx + eyeDX + 18, eyeY - 34); c.lineTo(cx + eyeDX - 16, eyeY - 26); c.stroke();
    } else if (mood === 'worried' || mood === 'panic') {
      c.beginPath(); c.moveTo(cx - eyeDX - 17, eyeY - 26); c.lineTo(cx - eyeDX + 15, eyeY - 38);
      c.moveTo(cx + eyeDX + 17, eyeY - 26); c.lineTo(cx + eyeDX - 15, eyeY - 38); c.stroke();
    } else if (mood !== 'dizzy') {
      c.beginPath(); c.arc(cx - eyeDX, eyeY - 24, 18, Math.PI * 1.15, Math.PI * 1.85);
      c.arc(cx + eyeDX, eyeY - 24, 18, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
    }
    // Eyes.
    if (mood === 'dizzy') {
      c.strokeStyle = '#33241a'; c.lineWidth = 7;
      [-eyeDX, eyeDX].forEach(function (dx) {
        c.beginPath();
        c.moveTo(cx + dx - 13, eyeY - 13); c.lineTo(cx + dx + 13, eyeY + 13);
        c.moveTo(cx + dx + 13, eyeY - 13); c.lineTo(cx + dx - 13, eyeY + 13); c.stroke();
      });
      // Circling stars.
      for (var st = 0; st < 3; st++) {
        var sa = now / 380 + st * 2.09;
        var stx = cx + Math.cos(sa) * 92, sty = headY - 104 + Math.sin(sa) * 20;
        c.fillStyle = '#facc15'; circ(c, stx, sty, 9);
        c.fillStyle = '#fff7ed'; circ(c, stx - 3, sty - 3, 3.5);
      }
    } else if (mood === 'celebrate' || mood === 'sleep' || blink) {
      c.strokeStyle = '#33241a'; c.lineWidth = 7;
      [-eyeDX, eyeDX].forEach(function (dx) {
        c.beginPath();
        if (mood === 'celebrate') c.arc(cx + dx, eyeY + 6, 16, Math.PI * 1.08, Math.PI * 1.92);
        else { c.moveTo(cx + dx - 15, eyeY); c.quadraticCurveTo(cx + dx, eyeY + 8, cx + dx + 15, eyeY); }
        c.stroke();
      });
      if (mood === 'sleep') {
        c.fillStyle = '#e0f2fe'; c.font = '900 44px system-ui, sans-serif'; c.textAlign = 'left';
        var zz = (now / 900) % 1;
        c.globalAlpha = 1 - zz;
        c.fillText('Z', cx + 104, headY - 70 - zz * 46);
        c.font = '900 30px system-ui, sans-serif';
        c.fillText('z', cx + 138, headY - 104 - zz * 40);
        c.globalAlpha = 1;
      }
    } else {
      var wide = mood === 'panic' ? 1.45 : mood === 'worried' ? 1.2 : 1;
      [-eyeDX, eyeDX].forEach(function (dx) {
        c.fillStyle = '#ffffff'; ell(c, cx + dx, eyeY, 16 * wide, 19 * wide);
        var lookX = (mood === 'focused' ? Math.sin(now / 300) * 4 : 0) + (window.__p2look ? window.__p2look.x * 6 : 0); // pass-2 mascot eyes track the newest error
        c.fillStyle = '#33241a'; circ(c, cx + dx + lookX, eyeY + 2, mood === 'panic' ? 6 : 8.5);
        c.fillStyle = '#fff'; circ(c, cx + dx + lookX - 3, eyeY - 2, 3);
        c.strokeStyle = '#33241a'; c.lineWidth = 5;
        c.beginPath(); c.arc(cx + dx, eyeY - 2, 16 * wide, Math.PI * 1.12, Math.PI * 1.88); c.stroke();
      });
    }
    // Nose + blush.
    c.strokeStyle = 'rgba(180,100,50,.7)'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(cx + 3, headY + 22); c.quadraticCurveTo(cx - 4, headY + 34, cx + 4, headY + 38); c.stroke();
    c.fillStyle = mood === 'panic' ? 'rgba(244,63,94,.5)' : 'rgba(244,114,182,.42)';
    ell(c, cx - 58, headY + 40, 17, 10); ell(c, cx + 58, headY + 40, 17, 10);
    // Mouth.
    c.strokeStyle = '#8a3b2e'; c.lineWidth = 6;
    if (mood === 'panic') {
      c.fillStyle = '#7c2d12'; ell(c, cx, headY + 58, 17, 22);
      c.fillStyle = '#fda4af'; ell(c, cx, headY + 68, 11, 8);
    } else if (mood === 'celebrate' || mood === 'wave') {
      c.fillStyle = '#7c2d12';
      c.beginPath(); c.arc(cx, headY + 44, 26, 0.08 * Math.PI, 0.92 * Math.PI); c.closePath(); c.fill();
      c.fillStyle = '#fff'; rr(c, cx - 22, headY + 45, 44, 10, 5); c.fill();
      c.fillStyle = '#fda4af'; ell(c, cx, headY + 64, 14, 8);
    } else if (mood === 'dizzy' || mood === 'worried') {
      c.beginPath();
      for (var wv = 0; wv <= 4; wv++) {
        var wx = cx - 22 + wv * 11, wy = headY + 58 + (wv % 2 ? -6 : 4);
        if (wv === 0) c.moveTo(wx, wy); else c.lineTo(wx, wy);
      }
      c.stroke();
    } else if (mood === 'sleep') {
      c.fillStyle = '#7c2d12'; ell(c, cx, headY + 56, 9, 11);
    } else { // focused: determined flat smile, tongue tip when flinching
      c.beginPath(); c.moveTo(cx - 20, headY + 56); c.quadraticCurveTo(cx, headY + 64, cx + 20, headY + 54); c.stroke();
    }
    // Sweat drops when worried / panic.
    if (mood === 'worried' || mood === 'panic') {
      var nDrops = mood === 'panic' ? 5 : 3;
      for (var d = 0; d < nDrops; d++) {
        var ph = (now / 620 + d * 0.37) % 1;
        var side = d % 2 ? 1 : -1;
        var dx2 = cx + side * (96 + ph * 44), dy2 = headY - 46 + ph * 74;
        c.save(); c.globalAlpha = 1 - ph; c.fillStyle = '#7dd3fc';
        c.beginPath(); c.moveTo(dx2, dy2 - 15);
        c.quadraticCurveTo(dx2 + 11, dy2 + 4, dx2, dy2 + 13);
        c.quadraticCurveTo(dx2 - 11, dy2 + 4, dx2, dy2 - 15); c.fill(); c.restore();
      }
    }
    // ---- arms by mood (sleeves + hands)
    function arm(sx, sy, ex, ey, hx, hy) {
      c.strokeStyle = '#0f766e'; c.lineWidth = 42; c.lineCap = 'round';
      c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(ex, ey, hx, hy); c.stroke();
      c.strokeStyle = '#115e59'; c.lineWidth = 42;
      c.beginPath(); c.moveTo(hx + (ex - hx) * 0.24, hy + (ey - hy) * 0.24); c.lineTo(hx, hy); c.stroke();
      c.fillStyle = '#f7c491'; circ(c, hx, hy, 21);
      c.fillStyle = 'rgba(255,255,255,.35)'; circ(c, hx - 7, hy - 8, 7);
    }
    var shY = headY + 118;
    if (mood === 'panic' || mood === 'celebrate') {
      var waveA = Math.sin(now / 130) * 20;
      arm(cx - 104, shY, cx - 176, shY - 96, cx - 158 + waveA, shY - 196);
      arm(cx + 104, shY, cx + 176, shY - 96, cx + 158 - waveA, shY - 196);
    } else if (mood === 'wave') {
      var waveB = Math.sin(now / 180) * 26;
      arm(cx - 104, shY, cx - 150, deskY - 70, cx - 96, deskY - 26);
      arm(cx + 104, shY, cx + 182, shY - 80, cx + 168 + waveB, shY - 186);
    } else if (mood === 'dizzy' || mood === 'sleep') {
      arm(cx - 104, shY, cx - 158, deskY - 60, cx - 120, deskY - 18);
      arm(cx + 104, shY, cx + 158, deskY - 60, cx + 120, deskY - 18);
    } else { // typing furiously
      var tapL = Math.abs(Math.sin(now / 95)) * 13, tapR = Math.abs(Math.cos(now / 95)) * 13;
      arm(cx - 104, shY, cx - 152, deskY - 78, cx - 62, deskY - 30 - tapL);
      arm(cx + 104, shY, cx + 152, deskY - 78, cx + 62, deskY - 30 - tapR);
    }
    // ---- desk + props (foreground)
    var deskGrad = c.createLinearGradient(0, deskY, 0, deskY + 40);
    deskGrad.addColorStop(0, '#b45309'); deskGrad.addColorStop(1, '#92400e');
    c.fillStyle = deskGrad; rr(c, cx - 330, deskY, 660, 34, 12); c.fill();
    c.fillStyle = 'rgba(255,255,255,.25)'; rr(c, cx - 330, deskY, 660, 9, 5); c.fill();
    c.fillStyle = '#78350f';
    c.fillRect(cx - 306, deskY + 34, 26, 52); c.fillRect(cx + 280, deskY + 34, 26, 52);
    // Monitor (left of her) showing mini errors.
    var monX = cx - 322, monY = deskY - 196;
    c.fillStyle = '#1e293b'; rr(c, monX, monY, 216, 158, 14); c.fill();
    var scr = c.createLinearGradient(monX, monY, monX, monY + 158);
    scr.addColorStop(0, '#0ea5e9'); scr.addColorStop(1, '#6d28d9');
    c.fillStyle = scr; rr(c, monX + 10, monY + 10, 196, 128, 8); c.fill();
    for (var mw = 0; mw < 3; mw++) {
      var wx2 = monX + 22 + mw * 34, wy2 = monY + 24 + mw * 30;
      c.fillStyle = '#fffbeb'; rr(c, wx2, wy2, 104, 62, 7); c.fill();
      c.fillStyle = mw === 2 ? '#dc2626' : '#2563eb'; rr(c, wx2, wy2, 104, 17, 7); c.fill();
      c.fillStyle = '#fbbf24';
      c.beginPath(); c.moveTo(wx2 + 18, wy2 + 30); c.lineTo(wx2 + 30, wy2 + 52); c.lineTo(wx2 + 6, wy2 + 52);
      c.closePath(); c.fill();
      c.fillStyle = '#78716c'; c.fillRect(wx2 + 38, wy2 + 34, 54, 7); c.fillRect(wx2 + 38, wy2 + 46, 40, 7);
    }
    c.fillStyle = '#1e293b'; c.fillRect(monX + 92, monY + 158, 32, 26);
    rr(c, monX + 58, monY + 182, 100, 12, 6); c.fill();
    // Sticky on monitor.
    c.save(); c.translate(monX + 196, monY + 118); c.rotate(0.16);
    c.fillStyle = '#fde68a'; c.fillRect(-24, -24, 48, 48);
    c.fillStyle = '#92400e'; c.font = '900 24px system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText('!!', 0, 9); c.restore();
    // Keyboard.
    c.fillStyle = '#334155'; rr(c, cx - 128, deskY - 26, 256, 34, 10); c.fill();
    for (var kr = 0; kr < 2; kr++) for (var kc = 0; kc < 9; kc++) {
      c.fillStyle = (kr + kc) % 4 === 0 ? '#f472b6' : '#e2e8f0';
      rr(c, cx - 116 + kc * 26, deskY - 20 + kr * 15, 20, 11, 3); c.fill();
    }
    // Mouse + mug with steam + plant.
    c.fillStyle = '#475569'; ell(c, cx + 196, deskY - 12, 30, 19);
    c.strokeStyle = '#e2e8f0'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(cx + 196, deskY - 30); c.lineTo(cx + 196, deskY - 14); c.stroke();
    c.fillStyle = '#f472b6'; rr(c, cx + 244, deskY - 52, 52, 52, 10); c.fill();
    c.strokeStyle = '#be185d'; c.lineWidth = 8;
    c.beginPath(); c.arc(cx + 302, deskY - 27, 17, -1.2, 1.2); c.stroke();
    c.fillStyle = '#fff'; c.font = '900 26px system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText('♥', cx + 270, deskY - 17);
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 5; c.lineCap = 'round';
    for (var stm = 0; stm < 2; stm++) {
      var so = Math.sin(now / 480 + stm * 2.2) * 6;
      c.beginPath(); c.moveTo(cx + 258 + stm * 24, deskY - 62);
      c.quadraticCurveTo(cx + 250 + stm * 24 + so, deskY - 84, cx + 260 + stm * 24 - so, deskY - 104);
      c.stroke();
    }
    c.fillStyle = '#b45309';
    c.beginPath(); c.moveTo(cx - 306, deskY - 44); c.lineTo(cx - 252, deskY - 44);
    c.lineTo(cx - 260, deskY); c.lineTo(cx - 298, deskY); c.closePath(); c.fill();
    c.strokeStyle = '#16a34a'; c.lineWidth = 7;
    for (var lf = 0; lf < 5; lf++) {
      var la = -Math.PI / 2 + (lf - 2) * 0.5 + Math.sin(now / 700 + lf) * 0.06;
      c.beginPath(); c.moveTo(cx - 279, deskY - 44);
      c.quadraticCurveTo(cx - 279 + Math.cos(la) * 26, deskY - 44 + Math.sin(la) * 30,
        cx - 279 + Math.cos(la) * 44, deskY - 44 + Math.sin(la) * 52);
      c.stroke();
      c.fillStyle = '#22c55e';
      ell(c, cx - 279 + Math.cos(la) * 46, deskY - 44 + Math.sin(la) * 54, 11, 7);
    }
  }

  // ------------------------------------------------------------ FX layer + loop
  function drawFx(c, W, H, now, dt) {
    c.clearRect(0, 0, W, H);
    fxParticles = fxParticles.filter(function (p) { return p.life < p.maxLife; });
    fxParticles.forEach(function (p) {
      p.life += dt;
      p.vy += p.grav * dt / 1000;
      p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000;
      p.rot += p.vr * dt / 1000;
      var a = Math.max(0, 1 - p.life / p.maxLife);
      c.save(); c.globalAlpha = a; c.translate(p.x, p.y); c.rotate(p.rot);
      c.fillStyle = p.color;
      if (p.shape === 'rect') c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      else if (p.shape === 'star') {
        c.beginPath();
        for (var i = 0; i < 10; i++) {
          var ang = i * Math.PI / 5, rad = i % 2 ? p.size * 0.45 : p.size;
          var px = Math.cos(ang) * rad, py = Math.sin(ang) * rad;
          if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.closePath(); c.fill();
      } else { c.beginPath(); c.arc(0, 0, p.size * 0.55, 0, 6.29); c.fill(); }
      c.restore();
    });
    fxFloats = fxFloats.filter(function (f) { return now - f.at < 1250; });
    fxFloats.forEach(function (f) {
      var age = now - f.at, rise = age / 11;
      var pop = age < 160 ? 0.7 + (age / 160) * 0.45 : 1.15 - Math.min(0.15, (age - 160) / 900);
      c.save(); c.globalAlpha = Math.max(0, 1 - age / 1250);
      c.translate(f.x, f.y - rise); c.scale(pop, pop);
      c.font = '900 40px system-ui, sans-serif'; c.textAlign = 'center';
      c.strokeStyle = 'rgba(2,6,23,.8)'; c.lineWidth = 8; c.lineJoin = 'round';
      c.strokeText(f.text, 0, 0); c.fillStyle = f.color; c.fillText(f.text, 0, 0);
      c.restore();
    });
    // Danger vignette when the storm is winning.
    if (state.phase === 'playing' && (state.windows.length >= 15 || state.remainingMs <= 5000)) {
      var pulse = 0.16 + 0.12 * Math.sin(now / 240);
      var vg = c.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.72);
      vg.addColorStop(0, 'rgba(220,38,38,0)');
      vg.addColorStop(1, 'rgba(220,38,38,' + pulse.toFixed(3) + ')');
      c.fillStyle = vg; c.fillRect(0, 0, W, H);
    }
  }
  // Streamer facecam overlay: stays visible even when 40 windows bury
  // the desktop mascot. Pointer-events none, like a real facecam.
  function drawFacecam(W, H, now) {
    var c = faceCtx;
    c.clearRect(0, 0, W, H);
    var bw = 308, bh = 376, bx = W - bw - 22, by = H - bh - 84;
    c.save();
    c.shadowColor = 'rgba(2,6,23,.6)'; c.shadowBlur = 26; c.shadowOffsetY = 10;
    rr(c, bx, by, bw, bh, 30); c.fillStyle = '#1e293b'; c.fill();
    c.restore();
    c.save(); rr(c, bx, by, bw, bh, 30); c.clip();
    var g = c.createLinearGradient(bx, by, bx, by + bh);
    g.addColorStop(0, '#38bdf8'); g.addColorStop(0.62, '#7c3aed'); g.addColorStop(1, '#14532d');
    c.fillStyle = g; c.fillRect(bx, by, bw, bh);
    drawCloud(c, bx + 70, by + 58, 0.55, 0.9);
    drawCloud(c, bx + 248, by + 96, 0.42, 0.8);
    c.fillStyle = '#22c55e';
    c.beginPath(); c.moveTo(bx, by + bh);
    c.quadraticCurveTo(bx + bw * 0.5, by + bh - 120, bx + bw, by + bh - 40);
    c.lineTo(bx + bw, by + bh); c.closePath(); c.fill();
    c.translate(bx + bw / 2, by + bh - 26); c.scale(0.56, 0.56);
    drawMascot(c, 0, 0, now);
    c.restore();
    c.strokeStyle = '#ec4899'; c.lineWidth = 6; rr(c, bx, by, bw, bh, 30); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 2; rr(c, bx + 6, by + 6, bw - 12, bh - 12, 25); c.stroke();
    // LIVE pill + name.
    c.fillStyle = '#dc2626'; rr(c, bx + 16, by + 16, 104, 42, 21); c.fill();
    c.fillStyle = '#fff'; circ(c, bx + 40, by + 37, 8);
    c.font = '900 27px system-ui, sans-serif'; c.textAlign = 'left';
    c.fillText('LIVE', bx + 56, by + 47);
    c.fillStyle = 'rgba(2,6,23,.62)'; rr(c, bx + 16, by + bh - 56, 196, 42, 21); c.fill();
    c.fillStyle = '#fff'; c.font = '900 25px system-ui, sans-serif';
    c.fillText('🎧 MYA', bx + 34, by + bh - 27);
  }
  function artFrame(now) {
    var size = artResize();
    var dt = artLastFrame ? Math.min(60, now - artLastFrame) : 16;
    artLastFrame = now;
    drawWallpaper(bgCtx, size.w, size.h, now);
    masCtx.clearRect(0, 0, size.w, size.h);
    drawMascot(masCtx, size.w * 0.54, size.h - 118, now);
    drawFacecam(size.w, size.h, now);
    drawFx(fxCtx, size.w, size.h, now, dt);
    requestAnimationFrame(artFrame);
  }
  requestAnimationFrame(artFrame);

  // ------------------------------------------------------------ windows
  function spawnWindow(opts) {
    // opts: {viewer, title, message, boss, source}
    if (state.phase === 'over' || state.paused) return false;
    if (state.windows.length >= SETTINGS.maxWindows) {
      state.queue.push(opts);
      renderHud();
      return false;
    }
    var viewer = opts.viewer || { name: 'Viewer', photoUrl: '' };
    var w = opts.boss ? 620 : 420 + Math.floor(Math.random() * 140);
    var h = opts.boss ? 260 : 200 + Math.floor(Math.random() * 40);
    var dw = desktopEl.clientWidth || 1080;
    var dh = desktopEl.clientHeight || 1200;
    var x = Math.max(0, Math.floor(Math.random() * Math.max(1, dw - w)));
    var y = Math.max(0, Math.floor(Math.random() * Math.max(1, dh - h)));
    var win = {
      id: state.nextWindowId++,
      viewer: viewer,
      title: opts.title || 'Error',
      message: opts.message || pickMessage(),
      boss: !!opts.boss,
      clicksLeft: opts.boss ? SETTINGS.bossClicks : 1,
      source: opts.source || 'gift',
      x: x, y: y, w: w, h: h,
      el: null, closeBtn: null
    };
    var el = document.createElement('div');
    var srcClass = String(win.source).indexOf('gift') === 0 ? 'gift'
      : win.source === 'comment:MORE' ? 'likes' : win.source;
    el.className = 'es-window es-src-' + srcClass + (win.boss ? ' es-boss' : '');
    el.style.width = w + 'px';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.innerHTML =
      '<div class="es-win-title">' + TikLive.avatarHTML(viewer, 34) +
      '<span class="es-win-name">' + TikLive.escapeHtml(viewer.name) + '</span>' +
      '<span class="es-win-titletext">' + TikLive.escapeHtml(win.title) + '</span>' +
      '<span class="es-win-dots"><i></i><i></i></span>' +
      '<button type="button" class="es-close" title="Close">✕</button></div>' +
      '<div class="es-win-body"><span class="es-win-icon">' + errorFaceSVG(win.id % 4, win.boss) + '</span>' +
      '<span class="es-win-msg">' + TikLive.escapeHtml(win.message) + '</span></div>' +
      '<div class="es-win-foot">' + (win.boss
        ? '<span class="es-boss-tag">👹 BOSS — <span class="es-boss-clicks">' + win.clicksLeft + ' clicks to close</span></span>' +
          '<span class="es-boss-pips">' + '<i></i>'.repeat(SETTINGS.bossClicks) + '</span>'
        : '<span class="es-fake-btn es-fake-btn-ok">OK</span><span class="es-fake-btn">Cancel</span><span>Click ✕ to close</span>') + '</div>';
    win.el = el;
    win.closeBtn = el.querySelector('.es-close');
    // Close button: the ONLY way a window disappears.
    win.closeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      closeWindow(win);
    });
    // Body click: shake, never close.
    el.addEventListener('click', function () {
      el.classList.remove('es-shake');
      void el.offsetWidth; // restart the shake animation
      el.classList.add('es-shake');
      artOnShake(win);
    });
    windowsEl.appendChild(el);
    state.windows.push(win);
    artOnSpawn(win);
    state.totalSpawned++;
    if (viewer.name) {
      state.stormBringers[viewer.name] = (state.stormBringers[viewer.name] || 0) + 1;
    }
    ding();
    renderHud();
    return true;
  }
  function closeWindow(win) {
    if (win.boss && win.clicksLeft > 1) {
      win.clicksLeft--;
      var tag = win.el.querySelector('.es-boss-clicks');
      if (tag) tag.textContent = win.clicksLeft + ' clicks to close';
      var pips = win.el.querySelectorAll('.es-boss-pips i');
      pips.forEach(function (pip, pi) { pip.classList.toggle('es-pip-off', pi >= win.clicksLeft); });
      artOnBossHit(win);
      if (SETTINGS.bossCloseDrifts && win.closeBtn) {
        // The Close button jumps sideways inside its title bar.
        win.closeBtn.style.right = (8 + Math.floor(Math.random() * 130)) + 'px';
      }
      TikLive.audio.pop();
      renderHud();
      return;
    }
    var idx = state.windows.indexOf(win);
    if (idx === -1) return;
    state.windows.splice(idx, 1);
    artOnClose(win);
    if (win.el && win.el.parentNode) win.el.parentNode.removeChild(win.el);
    state.totalClosed++;
    TikLive.audio.pop();
    // A freed slot lets the next queued spawn appear.
    while (state.windows.length < SETTINGS.maxWindows && state.queue.length) {
      spawnWindow(state.queue.shift());
    }
    renderHud();
    save();
    // Win the moment the last window is closed.
    if (state.phase === 'playing' && state.windows.length === 0 && state.queue.length === 0) {
      roundClear();
    }
  }
  // Test hook: one click on the topmost window's Close button, same code path
  // as a real click. (The harness cannot click; use this from the console or
  // the sim panel to verify close behaviour by hand.)
  window.__errorStormCloseOne = function () {
    var top = state.windows[state.windows.length - 1];
    if (!top) return false;
    closeWindow(top);
    return true;
  };
  function clearAllWindows() {
    state.windows.forEach(function (win) {
      if (win.el && win.el.parentNode) win.el.parentNode.removeChild(win.el);
    });
    state.windows = [];
    state.queue = [];
  }
  function driftWindows() {
    if (!SETTINGS.driftEnabled || state.paused || !TikLive.isConnected()) return;
    var dw = desktopEl.clientWidth || 1080;
    var dh = desktopEl.clientHeight || 1200;
    state.windows.forEach(function (win) {
      win.x += Math.floor(Math.random() * (SETTINGS.driftPx * 2 + 1)) - SETTINGS.driftPx;
      win.y += Math.floor(Math.random() * (SETTINGS.driftPx * 2 + 1)) - SETTINGS.driftPx;
      // Clamp so the whole window — Close button included — stays in frame.
      win.x = Math.max(0, Math.min(dw - win.w, win.x));
      win.y = Math.max(0, Math.min(dh - win.h, win.y));
      if (win.el) { win.el.style.left = win.x + 'px'; win.el.style.top = win.y + 'px'; }
    });
  }

  // ------------------------------------------------------------ rounds
  function showOverlay(emoji, title, sub, showStart) {
    overlayEmojiEl.textContent = emoji;
    overlayTitleEl.textContent = title;
    overlaySubEl.textContent = sub;
    overlayStartEl.style.display = showStart ? 'inline-block' : 'none';
    overlayEl.classList.remove('hidden');
  }
  function hideOverlay() { overlayEl.classList.add('hidden'); }
  function startRound(fresh) {
    if (fresh) {
      clearAllWindows();
      state.round = 1;
      state.roundsSurvived = 0;
      state.bestStreak = 0;
    }
    state.phase = 'playing';
    state.remainingMs = SETTINGS.roundLengthMs;
    state.lastAlarmSecond = -1;
    state.lastAmbientAt = Date.now();
    state.moreUsedThisRound = {};
    hideOverlay();
    feed.push({ viewer: null, text: '🌀 Round ' + state.round + ' — clear every error before the timer ends!' });
    TikLive.audio.beep(660, 120);
    renderHud();
    save();
  }
  function roundClear() {
    state.phase = 'breather';
    state.roundsSurvived++;
    state.bestStreak = Math.max(state.bestStreak, state.roundsSurvived);
    state.breatherRemainingMs = SETTINGS.breatherMs;
    showOverlay('🏆', 'ROUND ' + state.round + ' SURVIVED!',
      'Desktop clear! ' + state.totalClosed + ' windows closed so far. ' +
      'Next round starts in ' + Math.round(SETTINGS.breatherMs / 1000) + 's — the storm gets faster.', false);
    feed.push({ viewer: null, text: '🏆 Round ' + state.round + ' survived! ' + state.roundsSurvived + ' in a row.' });
    TikLive.audio.fanfare();
    artOnClear();
    renderHud();
    save();
  }
  function gameOver() {
    state.phase = 'over';
    showOverlay('💥', 'GAME OVER — THE STORM WON',
      state.windows.length + ' error window' + (state.windows.length === 1 ? '' : 's') +
      ' still open when the timer hit zero. Rounds survived: ' + state.roundsSurvived +
      '. Windows closed: ' + state.totalClosed + '. Send a gift or hit START to go again.',
      true);
    feed.push({ viewer: null, text: '💥 Game over — ' + state.windows.length + ' windows left open. Rounds survived: ' + state.roundsSurvived });
    TikLive.audio.sad();
    artOnOver();
    renderHud();
    save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    timerEl.textContent = fmtTime(state.phase === 'breather' ? state.breatherRemainingMs : state.remainingMs);
    timerEl.classList.toggle('es-urgent', state.phase === 'playing' && state.remainingMs <= 10000);
    openEl.textContent = String(state.windows.length);
    roundEl.textContent = String(state.round);
    scoreEl.textContent = String(score());
    queuedEl.textContent = String(state.queue.length);
    phaseEl.textContent =
      state.paused ? '⏸ PAUSED' :
      state.phase === 'idle' ? 'IDLE — first gift auto-starts round 1' :
      state.phase === 'playing' ? '🌀 ROUND ' + state.round + ' — CLOSE THEM ALL!' :
      state.phase === 'breather' ? '🏆 BREATHER — next round soon' :
      '💥 GAME OVER — hit START or send a gift';
    latestEl.textContent = state.latestGifter
      ? '💬 Latest storm bringer: ' + state.latestGifter
      : '💬 No storm yet — send a gift to start one!';
    var rows = Object.keys(state.stormBringers)
      .sort(function (a, b) { return state.stormBringers[b] - state.stormBringers[a]; })
      .slice(0, 5)
      .map(function (name) {
        return { name: name, photoUrl: '', value: state.stormBringers[name], color: TikLive.colorFor(name) };
      });
    topBoard.render(rows);
    artHud();
  }

  // ------------------------------------------------------------ events
  function noteGifter(viewer) {
    state.latestGifter = viewer.name;
    state.giftedViewers[viewer.name] = true;
  }
  function ensureRound() {
    if (state.phase === 'idle' || state.phase === 'over') startRound(true);
  }
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    noteGifter(ev.viewer);
    ensureRound();
    if (state.phase === 'over') return;
    var n = SETTINGS.giftWindows[ev.tier] || 1;
    for (var i = 0; i < n; i++) {
      spawnWindow({ viewer: ev.viewer, title: 'Error', source: 'gift:' + ev.tier });
    }
    if (ev.tier === 'large' && SETTINGS.bossEnabled) {
      spawnWindow({ viewer: ev.viewer, title: 'BOSS ERROR', message: 'The boss error has arrived. It takes ' + SETTINGS.bossClicks + ' clicks to close!', boss: true, source: 'gift:boss' });
    }
    feed.push({ viewer: ev.viewer, text: '🎁 ' + (ev.tier === 'large' ? 'LARGE gift — ' + n + ' errors + a BOSS!' : ev.tier === 'medium' ? 'medium gift — ' + n + ' errors!' : 'gift — 1 error!') });
    TikLive.audio.chaChing();
    renderHud();
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeSinceSpawn += n;
    var now = Date.now();
    if (state.likeSinceSpawn >= SETTINGS.likeWindowEvery &&
        now - state.lastLikeSpawnAt >= SETTINGS.likeSpawnMinGapMs) {
      state.likeSinceSpawn -= SETTINGS.likeWindowEvery;
      state.lastLikeSpawnAt = now;
      ensureRound();
      if (state.phase !== 'over') {
        spawnWindow({ viewer: ev.viewer, title: 'Error', source: 'likes' });
        feed.push({ viewer: ev.viewer, text: '❤️ ' + SETTINGS.likeWindowEvery + ' likes — a new error pops up!' });
      }
    }
    renderHud();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    ensureRound();
    if (state.phase === 'over') return;
    for (var i = 0; i < SETTINGS.shareWindows; i++) {
      spawnWindow({ viewer: ev.viewer, title: 'Error', source: 'share' });
    }
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — +' + SETTINGS.shareWindows + ' errors!' });
    renderHud();
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    ensureRound();
    if (state.phase === 'over') return;
    for (var i = 0; i < SETTINGS.followWindows; i++) {
      spawnWindow({ viewer: ev.viewer, title: 'New follower!', message: 'A new follower joined the storm. Say hi!', source: 'follow' });
    }
    feed.push({ viewer: ev.viewer, text: '➕ followed — +1 "new follower" error!' });
    TikLive.audio.pop();
    renderHud();
    save();
  });
  TikLive.on('comment', function (ev) {
    if (!SETTINGS.commentMoreEnabled) return;
    var text = String(ev.text || '').toUpperCase();
    if (text.indexOf(SETTINGS.commentMoreWord) === -1) return;
    if (!state.giftedViewers[ev.viewer.name]) return;
    if (state.moreUsedThisRound[ev.viewer.name]) return;
    state.moreUsedThisRound[ev.viewer.name] = true;
    ensureRound();
    if (state.phase === 'over') return;
    spawnWindow({ viewer: ev.viewer, title: 'Error', message: ev.viewer.name + ' asked for MORE storm!', source: 'comment:MORE' });
    feed.push({ viewer: ev.viewer, text: '💬 MORE! +1 error from ' + ev.viewer.name });
    renderHud();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the storm — send a gift to spawn an error!' });
  });

  // ------------------------------------------------------------ loops
  setInterval(function () {
    // Disconnect freezes the timer and the ambient drip; the engine queues
    // live events while offline and replays them on reconnect.
    if (!TikLive.isConnected() || state.paused) return;
    var now = Date.now();
    if (state.phase === 'playing') {
      state.remainingMs -= 100;
      var sec = Math.ceil(state.remainingMs / 1000);
      if (state.remainingMs <= 10000 && sec !== state.lastAlarmSecond && sec > 0) {
        state.lastAlarmSecond = sec;
        TikLive.audio.beep(440 + (10 - sec) * 40, 100);
      }
      if (state.remainingMs <= 0) {
        state.remainingMs = 0;
        if (state.windows.length === 0 && state.queue.length === 0) roundClear();
        else gameOver();
        renderHud();
        return;
      }
    } else if (state.phase === 'breather') {
      state.breatherRemainingMs -= 100;
      if (state.breatherRemainingMs <= 0) {
        state.round++;
        startRound(false);
        return;
      }
    }
    // Ambient drip: 1 window per interval when idle (demo mode), and a
    // faster drip mid-round as the storm ramps. Ambient spawns never cause
    // a game over — the timer only runs inside a started round.
    var interval = state.phase === 'playing' ? ambientInterval() : SETTINGS.ambientIntervalMs;
    if ((state.phase === 'idle' || (state.phase === 'playing' && SETTINGS.ambientDuringRound)) &&
        now - state.lastAmbientAt >= interval) {
      state.lastAmbientAt = now;
      spawnWindow({ viewer: { name: 'Ambient', photoUrl: '' }, title: 'Error', source: 'ambient' });
    }
    renderHud();
  }, 100);
  setInterval(driftWindows, SETTINGS.driftMs);

  // ------------------------------------------------------------ controls
  document.getElementById('es-start').addEventListener('click', function () {
    state.paused = false;
    startRound(state.phase === 'over' || state.phase === 'idle');
  });
  overlayStartEl.addEventListener('click', function () {
    state.paused = false;
    startRound(true);
  });
  document.getElementById('es-pause').addEventListener('click', function () {
    state.paused = !state.paused;
    this.textContent = state.paused ? '▶ RESUME' : '⏸ PAUSE';
    renderHud();
  });
  document.getElementById('es-reset').addEventListener('click', function () {
    reset();
  });

  // ------------------------------------------------------------ boot
  renderHud();
  showOverlay('💥', 'ERROR STORM',
    'Gifts flood this desktop with fake error windows. Click Close on every one before the timer runs out — clicking a window body only shakes it.',
    true);

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 1200 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 50 }, delayMs: 1200 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 1200 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'MORE' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Omar', photoUrl: '' }, coins: 10 }, delayMs: 1200 }
  ];

  function reset() {
    clearAllWindows();
    state.phase = 'idle';
    state.paused = false;
    state.round = 1;
    state.remainingMs = SETTINGS.roundLengthMs;
    state.breatherRemainingMs = 0;
    state.nextWindowId = 1;
    state.totalSpawned = 0;
    state.totalClosed = 0;
    state.totalGifts = 0;
    state.totalLikes = 0;
    state.totalShares = 0;
    state.totalFollows = 0;
    state.roundsSurvived = 0;
    state.bestStreak = 0;
    state.likeSinceSpawn = 0;
    state.lastLikeSpawnAt = 0;
    state.lastAmbientAt = Date.now();
    state.stormBringers = {};
    state.giftedViewers = {};
    state.moreUsedThisRound = {};
    state.latestGifter = null;
    document.getElementById('es-pause').textContent = '⏸ PAUSE';
    store.clear();
    renderHud();
    showOverlay('💥', 'ERROR STORM',
      'Gifts flood this desktop with fake error windows. Click Close on every one before the timer runs out — clicking a window body only shakes it.',
      true);
  }

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var bringers = Object.keys(state.stormBringers)
        .sort(function (a, b) { return state.stormBringers[b] - state.stormBringers[a]; })
        .slice(0, 5)
        .map(function (name) { return { name: name, windows: state.stormBringers[name] }; });
      return {
        game: SETTINGS.gameId, phase: state.phase, paused: state.paused,
        round: state.round, roundsSurvived: state.roundsSurvived,
        bestStreak: state.bestStreak,
        remainingMs: state.phase === 'breather' ? state.breatherRemainingMs : state.remainingMs,
        windowsOpen: state.windows.length,
        queued: state.queue.length,
        totalSpawned: state.totalSpawned,
        totalClosed: state.totalClosed,
        score: score(),
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        totalShares: state.totalShares, totalFollows: state.totalFollows,
        stormBringers: bringers
      };
    },
    reset: reset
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
  wrap: '#es-desktop', cta: '#es-cta', accent: '#06b6d4', accent2: '#f472b6',
  shape: 'pixel', colors: ['#22d3ee','#f472b6','#fbbf24','#a3e635','#ffffff'],
  grav: 0.2, drift: 1.6, rise: -0.3, heroLabel: '🪟 WINDOWS OPEN', prefix: '', suffix: '',
  combo: '💥 ERROR FLOOD', scale: [880,784,659,587,523,440,349,262], leaderVerb: 'brings the biggest storm',
  labels: { like: 'ERROR CHARGE', share: '🔁 +2 WINDOWS', follow: '➕ +1 WINDOW',
    giftSmall: '🪟 +1 ERROR', giftMedium: '🪟🪟🪟 +3 ERRORS', giftLarge: '👹 +5 + BOSS WINDOW!' },
  prompts: ['🎁 Gift = flood the desktop with errors!', '❤️ 50 likes spawns another window!',
    '🔁 Share +2 windows · ➕ Follow +1', '👹 Big gift = BOSS window, 3 clicks to close!'],
  attract: ['🎁 YOU are the villain — gifts spawn error windows', '🖱️ The streamer must click Close on every one',
    '👹 A big gift drops a BOSS window (3 clicks!)', '⏰ Windows left when time ends = game over for her'],
  focal: function (ev) { return [0.3 + Math.random() * 0.4, 0.3 + Math.random() * 0.3]; },
  commentLabel: function (ev) { return (ev.text || '').toUpperCase().indexOf('MORE') !== -1 ? '💥 MORE ERRORS!' : null; },
  hero: function (s) { return { v: s.windowsOpen, danger: s.windowsOpen >= 8,
    sub: s.windowsOpen >= 8 ? '🚨 DESKTOP BURIED — close them all!' :
      '⭐ Score ' + s.score + ' · round ' + s.round + ' · ' + s.totalClosed + ' closed' }; },
  leader: function (s) { return s.stormBringers[0] && s.stormBringers[0].windows > 0 ? '@' + s.stormBringers[0].name : null; },
  tension: function (s) {
    if (s.phase === 'playing' && s.windowsOpen >= 10) return '😱 ' + s.windowsOpen + ' windows — she is drowning!';
    if (s.phase === 'playing' && s.remainingMs < 10000 && s.windowsOpen > 0) return '⏰ ' + Math.ceil(s.remainingMs / 1000) + 's left, ' + s.windowsOpen + ' still open!';
    if (s.phase === 'playing' && s.windowsOpen === 0 && s.totalSpawned > 0) return '✨ Desktop clean — flood it again!';
    return null; },
  ended: function (p, s) { return (p.phase === 'playing' && (s.phase === 'breather' || s.phase === 'over')); },
  recap: function (s) { return { title: s.phase === 'over' ? '💀 THE STORM WINS!' : '🎉 ROUND SURVIVED!',
    lines: ['⭐ Score: ' + s.score + ' · rounds survived: ' + s.roundsSurvived,
      '🪟 Closed: ' + s.totalClosed + ' of ' + s.totalSpawned + ' spawned',
      s.stormBringers[0] ? '👹 Top storm bringer: @' + s.stormBringers[0].name : 'No storm bringers yet'] }; }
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

