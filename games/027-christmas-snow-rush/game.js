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
      fxHearts(10); fxSay('Suction boost! ⚡', 'joy');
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
    fxConfetti(); fxSay('Part cleared! 🎉', 'joy', 3400); fx.kettlePopUntil = Date.now() + 900;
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

  // ------------------------------------------------------------ canvas scene (presentation only)
  var srCanvas = document.getElementById('sr-canvas');
  var sctx = srCanvas.getContext('2d');
  var fx = {
    say: '', sayUntil: 0, mood: 'happy', moodUntil: 0,
    sleighAt: 0, sleighName: '', snowfallUntil: 0, driftAt: 0, shakeUntil: 0,
    parts: [], floats: [], flakes: [], hearts: [], confetti: [], smoke: [],
    heroPopUntil: 0, kettlePopUntil: 0
  };
  var SR_STARS = [], SR_TREES = [], SR_DRIFTS = [];
  (function () {
    var seed = 27;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < 130; i++) SR_STARS.push({ x: rnd() * 1080, y: rnd() * 380, r: 0.8 + rnd() * 2.2, tw: rnd() * 6.28 });
    for (var j = 0; j < 26; j++) SR_TREES.push({ x: j * 44 + rnd() * 22, h: 70 + rnd() * 80 });
    for (var k = 0; k < 14; k++) SR_DRIFTS.push({ x: 40 + rnd() * 1000, y: 600 + rnd() * 220, w: 90 + rnd() * 190, h: 22 + rnd() * 40 });
    for (var f = 0; f < 90; f++) fx.flakes.push({ x: Math.random() * 1080, y: Math.random() * 860, r: 1.5 + Math.random() * 3.4, v: 0.5 + Math.random() * 1.3, ph: Math.random() * 6.28 });
  })();
  function fxSay(text, mood, ms) {
    fx.say = text; fx.sayUntil = Date.now() + (ms || 2600);
    if (mood) { fx.mood = mood; fx.moodUntil = Date.now() + (ms || 2600); }
  }
  function fxFloat(x, y, text, color) { fx.floats.push({ x: x, y: y, text: text, color: color || '#fff', at: Date.now() }); }
  function fxBurst(x, y, colors, n, power) {
    for (var i = 0; i < (n || 26); i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random() * 2.6) * (power || 1);
      fx.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.6, life: 1, r: 3 + Math.random() * 6, color: colors[i % colors.length] });
    }
  }
  function fxHearts(n) {
    for (var i = 0; i < (n || 8); i++) fx.hearts.push({ x: 300 + Math.random() * 480, y: 640 + Math.random() * 80, v: 1 + Math.random() * 1.4, ph: Math.random() * 6.28, life: 1 });
  }
  function fxConfetti() {
    var cols = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#fde68a'];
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
    c.fillStyle = 'rgba(0,0,0,.28)'; rr(c, x - w / 2, y - 17 + 3, w, 38, 19); c.fill();
    c.fillStyle = bg || 'rgba(22,101,52,.94)'; rr(c, x - w / 2, y - 17, w, 38, 19); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 2; rr(c, x - w / 2, y - 17, w, 38, 19); c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x, y + 3, w - 16);
  }
  function speechBubble(c, x, y, text, tailX, tailY) {
    c.font = '800 27px system-ui, sans-serif';
    var w = Math.min(560, c.measureText(text).width + 44);
    c.fillStyle = 'rgba(0,0,0,.3)'; rr(c, x - w / 2, y - 30 + 4, w, 60, 20); c.fill();
    c.fillStyle = '#fffbeb'; rr(c, x - w / 2, y - 30, w, 60, 20); c.fill();
    c.strokeStyle = '#d97706'; c.lineWidth = 3; rr(c, x - w / 2, y - 30, w, 60, 20); c.stroke();
    c.fillStyle = '#fffbeb'; c.beginPath();
    c.moveTo(x - 14, y + 26); c.lineTo(tailX, tailY); c.lineTo(x + 22, y + 26); c.closePath(); c.fill();
    c.fillStyle = '#7c2d12'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x, y + 2, w - 24);
  }
  // Detailed little face: skin, hair fringe, blink, brows, nose, cheeks, mouth by mood.
  function drawFace(c, x, y, r, skin, hair, mood, t, look) {
    circ(c, x, y, r, skin);
    ell(c, x, y + r * 0.55, r * 0.82, r * 0.55, 'rgba(0,0,0,.06)');
    // pointy elf ears
    c.fillStyle = skin;
    c.beginPath(); c.moveTo(x - r * 0.92, y - r * 0.1); c.lineTo(x - r * 1.55, y - r * 0.42); c.lineTo(x - r * 0.82, y + r * 0.34); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(x + r * 0.92, y - r * 0.1); c.lineTo(x + r * 1.55, y - r * 0.42); c.lineTo(x + r * 0.82, y + r * 0.34); c.closePath(); c.fill();
    c.fillStyle = 'rgba(244,114,182,.5)';
    c.beginPath(); c.moveTo(x - r * 0.95, y - r * 0.05); c.lineTo(x - r * 1.32, y - r * 0.3); c.lineTo(x - r * 0.88, y + r * 0.22); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(x + r * 0.95, y - r * 0.05); c.lineTo(x + r * 1.32, y - r * 0.3); c.lineTo(x + r * 0.88, y + r * 0.22); c.closePath(); c.fill();
    // hair fringe
    c.fillStyle = hair; c.beginPath();
    c.arc(x, y - r * 0.18, r * 0.98, Math.PI * 1.02, Math.PI * 1.98);
    c.quadraticCurveTo(x + r * 0.4, y - r * 0.52, x, y - r * 0.38);
    c.quadraticCurveTo(x - r * 0.45, y - r * 0.6, x - r * 0.95, y - r * 0.3);
    c.closePath(); c.fill();
    var blink = (t % 3400) < 120;
    var lx = (look || 0) * r * 0.1;
    [-1, 1].forEach(function (s) {
      var ex = x + s * r * 0.36, ey = y - r * 0.02;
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
      if (mood === 'worried' || mood === 'frozen') { c.moveTo(ex - r * 0.16, ey - r * 0.34); c.lineTo(ex + r * 0.16, ey - r * 0.44); }
      else if (mood === 'wow') { c.moveTo(ex - r * 0.16, ey - r * 0.46); c.lineTo(ex + r * 0.16, ey - r * 0.46); }
      else { c.moveTo(ex - r * 0.16, ey - r * 0.36); c.lineTo(ex + r * 0.16, ey - r * 0.4); }
      c.stroke();
    });
    ell(c, x, y + r * 0.22, r * 0.09, r * 0.13, 'rgba(180,83,9,.45)');
    ell(c, x - r * 0.58, y + r * 0.34, r * 0.2, r * 0.12, 'rgba(244,114,182,.55)');
    ell(c, x + r * 0.58, y + r * 0.34, r * 0.2, r * 0.12, 'rgba(244,114,182,.55)');
    c.strokeStyle = '#9a3412'; c.lineWidth = Math.max(2.6, r * 0.08); c.lineCap = 'round';
    if (mood === 'wow' || mood === 'joy') {
      ell(c, x, y + r * 0.52, r * 0.2, r * 0.24, '#7f1d1d');
      ell(c, x, y + r * 0.62, r * 0.13, r * 0.1, '#f472b6');
      c.fillStyle = '#fff'; c.fillRect(x - r * 0.16, y + r * 0.32, r * 0.32, r * 0.09);
    } else if (mood === 'worried' || mood === 'frozen') {
      c.beginPath(); c.arc(x, y + r * 0.72, r * 0.2, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
      if (mood === 'frozen') { c.strokeStyle = 'rgba(125,211,252,.9)'; c.beginPath(); c.moveTo(x - r * 0.2, y + r * 0.5); c.lineTo(x + r * 0.2, y + r * 0.5); c.stroke(); }
    } else {
      c.beginPath(); c.arc(x, y + r * 0.38, r * 0.3, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
    }
  }
  function elfHat(c, x, y, r, color, t, flop) {
    var sway = Math.sin(t / 480) * r * 0.08 + (flop || 0);
    c.fillStyle = color; c.beginPath();
    c.moveTo(x - r * 1.02, y);
    c.quadraticCurveTo(x - r * 0.7, y - r * 1.5, x + r * 0.35 + sway, y - r * 1.95);
    c.quadraticCurveTo(x + r * 0.95 + sway, y - r * 1.55, x + r * 0.78, y - r * 0.9);
    c.quadraticCurveTo(x + r * 1.0, y - r * 0.35, x + r * 1.02, y);
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.92)'; rr(c, x - r * 1.08, y - r * 0.22, r * 2.16, r * 0.42, r * 0.2); c.fill();
    circ(c, x + r * 0.42 + sway, y - r * 1.98, r * 0.26, '#fde68a');
    circ(c, x + r * 0.34 + sway, y - r * 2.06, r * 0.09, '#fff7cc');
  }
  function pineTree(c, x, baseY, h, color, snowAmt, t, decorated) {
    c.fillStyle = '#5b3a1e'; c.fillRect(x - h * 0.035, baseY - h * 0.14, h * 0.07, h * 0.14);
    for (var i = 0; i < 4; i++) {
      var w = h * (0.62 - i * 0.13), yTop = baseY - h * (0.32 + i * 0.19), yBot = baseY - h * (0.1 + i * 0.19);
      c.fillStyle = color; c.beginPath();
      c.moveTo(x - w / 2, yBot); c.quadraticCurveTo(x - w * 0.2, yBot - h * 0.05, x, yTop);
      c.quadraticCurveTo(x + w * 0.2, yBot - h * 0.05, x + w / 2, yBot);
      c.quadraticCurveTo(x, yBot + h * 0.045, x - w / 2, yBot); c.closePath(); c.fill();
      if (snowAmt > 0) {
        c.fillStyle = 'rgba(255,255,255,' + (0.35 + snowAmt * 0.5) + ')'; c.beginPath();
        c.moveTo(x - w * 0.34, yBot - h * 0.045); c.quadraticCurveTo(x, yTop + h * 0.05, x + w * 0.34, yBot - h * 0.045);
        c.quadraticCurveTo(x, yBot + h * 0.01, x - w * 0.34, yBot - h * 0.045); c.closePath(); c.fill();
      }
    }
    if (decorated) {
      var cols = ['#f87171', '#fbbf24', '#60a5fa', '#f472b6', '#34d399'];
      for (var j = 0; j < 16; j++) {
        var fy = baseY - h * (0.2 + (j % 5) * 0.16), fx2 = x + Math.sin(j * 2.4) * h * (0.24 - (j % 5) * 0.035);
        var tw = 0.55 + 0.45 * Math.sin(t / 260 + j * 1.7);
        circ(c, fx2, fy, 5.5, cols[j % cols.length]);
        circ(c, fx2 - 1.8, fy - 1.8, 1.8, 'rgba(255,255,255,' + tw + ')');
      }
      // star
      c.save(); c.translate(x, baseY - h * 1.02); c.rotate(Math.sin(t / 700) * 0.12);
      c.fillStyle = '#fde68a'; c.shadowColor = '#fbbf24'; c.shadowBlur = 22; c.beginPath();
      for (var s = 0; s < 10; s++) { var a = -Math.PI / 2 + s * Math.PI / 5, rad = s % 2 ? h * 0.045 : h * 0.105; c[s ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
      c.closePath(); c.fill(); c.restore();
    }
  }
  function cottage(c, x, baseY, w, h, wall, roof, t, seed, sign) {
    var top = baseY - h;
    ell(c, x + w / 2, baseY + 8, w * 0.62, 14, 'rgba(30,58,95,.28)');
    c.fillStyle = wall; rr(c, x, top + h * 0.3, w, h * 0.7, 8); c.fill();
    c.fillStyle = 'rgba(0,0,0,.14)'; c.fillRect(x, baseY - h * 0.16, w, h * 0.16);
    c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(x + 6, top + h * 0.34, w - 12, 5);
    // chimney + smoke handled by caller particles anchor
    c.fillStyle = '#7c4a2d'; c.fillRect(x + w * 0.72, top - 6, w * 0.13, h * 0.3);
    c.fillStyle = '#fff'; rr(c, x + w * 0.7, top - 14, w * 0.17, 12, 6); c.fill();
    // roof with snow cap + icicles
    c.fillStyle = roof; c.beginPath();
    c.moveTo(x - w * 0.09, top + h * 0.36); c.lineTo(x + w / 2, top - h * 0.08); c.lineTo(x + w * 1.09, top + h * 0.36);
    c.quadraticCurveTo(x + w / 2, top + h * 0.24, x - w * 0.09, top + h * 0.36); c.closePath(); c.fill();
    c.fillStyle = '#f8fafc'; c.beginPath();
    c.moveTo(x - w * 0.09, top + h * 0.36); c.lineTo(x + w / 2, top - h * 0.08); c.lineTo(x + w * 1.09, top + h * 0.36);
    c.quadraticCurveTo(x + w * 0.78, top + h * 0.2, x + w / 2, top + h * 0.1);
    c.quadraticCurveTo(x + w * 0.22, top + h * 0.2, x - w * 0.09, top + h * 0.36); c.closePath(); c.fill();
    c.fillStyle = 'rgba(186,230,253,.9)';
    for (var ic = 0; ic < 6; ic++) {
      var ix = x + w * (0.08 + ic * 0.17), il = 12 + ((seed + ic * 7) % 16);
      c.beginPath(); c.moveTo(ix - 4, top + h * 0.35); c.lineTo(ix + 4, top + h * 0.35); c.lineTo(ix, top + h * 0.35 + il); c.closePath(); c.fill();
    }
    // door + wreath
    var dx = x + w * 0.42, dw = w * 0.17, dh = h * 0.42;
    c.fillStyle = '#6b3410'; rr(c, dx, baseY - dh, dw, dh, 16); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 3; rr(c, dx + 6, baseY - dh + 8, dw - 12, dh - 16, 12); c.stroke();
    circ(c, dx + dw - 11, baseY - dh * 0.48, 4.5, '#fbbf24');
    c.strokeStyle = '#15803d'; c.lineWidth = 8; c.beginPath(); c.arc(dx + dw / 2, baseY - dh * 0.72, dw * 0.3, 0, Math.PI * 2); c.stroke();
    circ(c, dx + dw / 2, baseY - dh * 0.72 + dw * 0.3, 6, '#dc2626');
    circ(c, dx + dw / 2 - dw * 0.28, baseY - dh * 0.72, 4.5, '#fbbf24');
    circ(c, dx + dw / 2 + dw * 0.28, baseY - dh * 0.72, 4.5, '#fbbf24');
    // lit windows with curtains + mullions + glow
    [[0.1, 0.48], [0.7, 0.48]].forEach(function (wp, wi) {
      var wx = x + w * wp[0], wy = top + h * wp[1], ww = w * 0.2, wh = h * 0.26;
      var glow = c.createRadialGradient(wx + ww / 2, wy + wh / 2, 4, wx + ww / 2, wy + wh / 2, ww * 1.15);
      glow.addColorStop(0, 'rgba(253,224,71,.5)'); glow.addColorStop(1, 'rgba(253,224,71,0)');
      c.fillStyle = glow; c.fillRect(wx - ww * 0.6, wy - wh * 0.6, ww * 2.2, wh * 2.2);
      c.fillStyle = '#fef3c7'; rr(c, wx, wy, ww, wh, 7); c.fill();
      c.fillStyle = 'rgba(220,38,38,.75)';
      c.beginPath(); c.moveTo(wx, wy); c.lineTo(wx + ww * 0.34, wy); c.quadraticCurveTo(wx + ww * 0.16, wy + wh * 0.5, wx, wy + wh); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(wx + ww, wy); c.lineTo(wx + ww * 0.66, wy); c.quadraticCurveTo(wx + ww * 0.84, wy + wh * 0.5, wx + ww, wy + wh); c.closePath(); c.fill();
      // tiny silhouette inside one window
      if (wi === seed % 2) { circ(c, wx + ww / 2, wy + wh * 0.52, ww * 0.16, 'rgba(124,45,18,.8)'); ell(c, wx + ww / 2, wy + wh * 0.92, ww * 0.24, wh * 0.3, 'rgba(124,45,18,.8)'); }
      c.strokeStyle = '#5b3a1e'; c.lineWidth = 4; rr(c, wx, wy, ww, wh, 7); c.stroke();
      c.beginPath(); c.moveTo(wx + ww / 2, wy); c.lineTo(wx + ww / 2, wy + wh); c.moveTo(wx, wy + wh / 2); c.lineTo(wx + ww, wy + wh / 2); c.stroke();
      c.fillStyle = '#fff'; rr(c, wx - 4, wy - 9, ww + 8, 11, 5); c.fill();
    });
    if (sign) {
      c.font = '900 21px system-ui, sans-serif';
      var sw = c.measureText(sign).width + 28;
      c.fillStyle = '#5b3a1e'; rr(c, x + w / 2 - sw / 2, top + h * 0.3, sw, 34, 9); c.fill();
      c.strokeStyle = '#fbbf24'; c.lineWidth = 2.5; rr(c, x + w / 2 - sw / 2, top + h * 0.3, sw, 34, 9); c.stroke();
      c.fillStyle = '#fde68a'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(sign, x + w / 2, top + h * 0.3 + 18);
    }
  }
  function lampPost(c, x, baseY, h, t) {
    c.strokeStyle = '#1f2937'; c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x, baseY); c.lineTo(x, baseY - h); c.stroke();
    c.fillStyle = '#1f2937'; rr(c, x - 20, baseY - 8, 40, 12, 5); c.fill();
    var flick = 0.9 + 0.1 * Math.sin(t / 180 + x);
    var g = c.createRadialGradient(x, baseY - h - 16, 4, x, baseY - h - 16, 120);
    g.addColorStop(0, 'rgba(253,224,71,' + (0.55 * flick) + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
    c.fillStyle = g; c.fillRect(x - 120, baseY - h - 136, 240, 240);
    ell(c, x, baseY + 6, 86, 13, 'rgba(253,224,71,.2)');
    c.fillStyle = '#111827'; rr(c, x - 19, baseY - h - 42, 38, 48, 9); c.fill();
    c.fillStyle = '#fef9c3'; rr(c, x - 13, baseY - h - 36, 26, 36, 6); c.fill();
    circ(c, x, baseY - h - 18, 8, '#fff7cc');
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - 26, baseY - h - 40); c.lineTo(x, baseY - h - 62); c.lineTo(x + 26, baseY - h - 40); c.closePath(); c.fill();
    // mini wreath
    c.strokeStyle = '#15803d'; c.lineWidth = 6; c.beginPath(); c.arc(x, baseY - h + 34, 15, 0, Math.PI * 2); c.stroke();
    circ(c, x, baseY - h + 49, 5, '#dc2626');
  }
  function present(c, x, y, s, box, ribbon, rot) {
    c.save(); c.translate(x, y); c.rotate(rot || 0);
    c.fillStyle = box; rr(c, -s / 2, -s * 0.42, s, s * 0.84, 5); c.fill();
    c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(-s / 2, -s * 0.42, s, s * 0.16);
    c.fillStyle = ribbon; c.fillRect(-s * 0.09, -s * 0.42, s * 0.18, s * 0.84);
    c.fillRect(-s / 2, -s * 0.09, s, s * 0.18);
    c.strokeStyle = ribbon; c.lineWidth = s * 0.09;
    c.beginPath(); c.ellipse(-s * 0.16, -s * 0.52, s * 0.17, s * 0.1, -0.5, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.ellipse(s * 0.16, -s * 0.52, s * 0.17, s * 0.1, 0.5, 0, Math.PI * 2); c.stroke();
    c.restore();
  }
  function candyCane(c, x, baseY, h, flip) {
    c.save(); c.translate(x, baseY); c.scale(flip ? -1 : 1, 1);
    c.lineCap = 'round';
    c.strokeStyle = '#fff'; c.lineWidth = h * 0.14;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -h * 0.72); c.arc(h * 0.2, -h * 0.72, h * 0.2, Math.PI, 0); c.stroke();
    c.strokeStyle = '#dc2626'; c.lineWidth = h * 0.14; c.setLineDash([h * 0.11, h * 0.13]); c.lineDashOffset = h * 0.05;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -h * 0.72); c.arc(h * 0.2, -h * 0.72, h * 0.2, Math.PI, 0); c.stroke();
    c.setLineDash([]);
    c.strokeStyle = 'rgba(0,0,0,.15)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(h * 0.07, 0); c.lineTo(h * 0.07, -h * 0.72); c.stroke();
    c.restore();
  }
  var ELF_LOOKS = [
    { skin: '#f2c49b', hair: '#7c2d12', tunic: '#15803d', hat: '#dc2626', scarf: '#f59e0b' },
    { skin: '#8d5524', hair: '#111827', tunic: '#b91c1c', hat: '#15803d', scarf: '#38bdf8' },
    { skin: '#ffdbac', hair: '#d97706', tunic: '#1d4ed8', hat: '#7c3aed', scarf: '#f472b6' },
    { skin: '#c68642', hair: '#3b2314', tunic: '#0f766e', hat: '#ea580c', scarf: '#fde68a' }
  ];
  // Full elf body. pose: 'vacuum' | 'shovel' | 'wave' | 'mug'. Returns hand/nozzle anchor.
  function drawElf(c, x, groundY, s, look, mood, t, pose, phase) {
    var bob = Math.sin(t / 300 + (phase || 0)) * 3 * s;
    var shiver = mood === 'frozen' ? Math.sin(t / 28) * 2.2 * s : 0;
    var cx = x + shiver, gy = groundY + bob * 0.3;
    ell(c, x, groundY + 6 * s, 52 * s, 11 * s, 'rgba(30,58,95,.3)');
    // legs: striped leggings + curled boots
    var step = pose === 'shovel' ? Math.sin(t / 240 + phase) * 10 * s : 0;
    [-1, 1].forEach(function (sd) {
      var lx = cx + sd * 17 * s + (sd > 0 ? step : -step * 0.6);
      c.strokeStyle = '#f8fafc'; c.lineWidth = 17 * s; c.lineCap = 'round';
      c.beginPath(); c.moveTo(cx + sd * 14 * s, gy - 92 * s); c.lineTo(lx, gy - 26 * s); c.stroke();
      c.strokeStyle = '#dc2626'; c.lineWidth = 17 * s; c.setLineDash([9 * s, 11 * s]);
      c.beginPath(); c.moveTo(cx + sd * 14 * s, gy - 92 * s); c.lineTo(lx, gy - 26 * s); c.stroke();
      c.setLineDash([]);
      // boot with curl toe + bell
      c.fillStyle = '#14532d'; c.beginPath();
      c.moveTo(lx - 13 * s, gy - 30 * s); c.lineTo(lx + 11 * s, gy - 30 * s);
      c.quadraticCurveTo(lx + 34 * s, gy - 22 * s, lx + 36 * s, gy - 8 * s);
      c.quadraticCurveTo(lx + 22 * s, gy - 2 * s, lx + 12 * s, gy - 6 * s);
      c.lineTo(lx - 13 * s, gy - 4 * s); c.closePath(); c.fill();
      circ(c, lx + 36 * s, gy - 12 * s, 6 * s, '#fbbf24');
    });
    // tunic body with fur hem, belt, buttons
    var bodyTop = gy - 196 * s, bodyBot = gy - 82 * s;
    c.fillStyle = look.tunic; c.beginPath();
    c.moveTo(cx - 40 * s, bodyTop + 16 * s);
    c.quadraticCurveTo(cx, bodyTop - 8 * s, cx + 40 * s, bodyTop + 16 * s);
    c.lineTo(cx + 50 * s, bodyBot);
    c.quadraticCurveTo(cx + 26 * s, bodyBot + 16 * s, cx, bodyBot + 4 * s);
    c.quadraticCurveTo(cx - 26 * s, bodyBot + 16 * s, cx - 50 * s, bodyBot);
    c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.14)'; c.beginPath();
    c.moveTo(cx - 40 * s, bodyTop + 16 * s); c.quadraticCurveTo(cx - 12 * s, bodyTop, cx - 6 * s, bodyBot);
    c.lineTo(cx - 50 * s, bodyBot); c.closePath(); c.fill();
    c.fillStyle = '#fff'; rr(c, cx - 50 * s, bodyBot - 4 * s, 100 * s, 15 * s, 7 * s); c.fill();
    c.fillStyle = '#1f2937'; c.fillRect(cx - 44 * s, gy - 128 * s, 88 * s, 19 * s);
    c.strokeStyle = '#fbbf24'; c.lineWidth = 5 * s; rr(c, cx - 15 * s, gy - 131 * s, 30 * s, 25 * s, 5 * s); c.stroke();
    circ(c, cx, gy - 162 * s, 6 * s, '#fde68a'); circ(c, cx, gy - 142 * s, 6 * s, '#fde68a');
    // arms by pose
    c.lineCap = 'round';
    var handL, handR;
    if (pose === 'vacuum') {
      handL = { x: cx + 66 * s, y: gy - 128 * s }; handR = { x: cx + 92 * s, y: gy - 104 * s };
    } else if (pose === 'shovel') {
      var sw = Math.sin(t / 240 + phase);
      handL = { x: cx + (34 + sw * 16) * s, y: gy - (140 + sw * 12) * s };
      handR = { x: cx + (62 + sw * 20) * s, y: gy - (104 + sw * 16) * s };
    } else if (pose === 'wave') {
      handL = { x: cx - 58 * s, y: gy - 118 * s };
      handR = { x: cx + 62 * s, y: gy - 212 * s + Math.sin(t / 130) * 9 * s };
    } else { // mug
      handL = { x: cx - 52 * s, y: gy - 116 * s }; handR = { x: cx + 44 * s, y: gy - 138 * s };
    }
    [[-1, handL], [1, handR]].forEach(function (arm) {
      var sd = arm[0], hand = arm[1];
      c.strokeStyle = look.tunic; c.lineWidth = 21 * s;
      c.beginPath(); c.moveTo(cx + sd * 36 * s, bodyTop + 26 * s);
      c.quadraticCurveTo(cx + sd * 56 * s, (bodyTop + hand.y) / 2 + 12 * s, hand.x, hand.y); c.stroke();
      c.strokeStyle = '#fff'; c.lineWidth = 15 * s;
      c.beginPath(); c.moveTo(hand.x - sd * 4 * s, hand.y + 4 * s); c.lineTo(hand.x, hand.y); c.stroke();
      circ(c, hand.x, hand.y, 11 * s, look.skin);
      // mitten thumb
      circ(c, hand.x + sd * 8 * s, hand.y - 5 * s, 5.5 * s, look.skin);
    });
    if (pose === 'mug') {
      c.fillStyle = '#dc2626'; rr(c, handR.x - 4 * s, handR.y - 22 * s, 30 * s, 28 * s, 6 * s); c.fill();
      c.strokeStyle = '#991b1b'; c.lineWidth = 5 * s;
      c.beginPath(); c.arc(handR.x + 32 * s, handR.y - 8 * s, 10 * s, -1.2, 1.2); c.stroke();
      ell(c, handR.x + 11 * s, handR.y - 21 * s, 14 * s, 5 * s, '#fff7ed');
      circ(c, handR.x + 6 * s, handR.y - 25 * s, 5 * s, '#fff'); circ(c, handR.x + 17 * s, handR.y - 26 * s, 6 * s, '#fff');
    }
    // scarf: wrap + flowing tail
    var tailSway = Math.sin(t / 340 + (phase || 0)) * 9 * s;
    c.fillStyle = look.scarf; c.beginPath();
    c.moveTo(cx - 34 * s, bodyTop + 6 * s);
    c.quadraticCurveTo(cx - 66 * s, bodyTop + 44 * s, cx - 58 * s + tailSway, bodyTop + 96 * s);
    c.lineTo(cx - 34 * s + tailSway, bodyTop + 100 * s);
    c.quadraticCurveTo(cx - 34 * s, bodyTop + 52 * s, cx - 16 * s, bodyTop + 16 * s);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 5 * s;
    c.beginPath(); c.moveTo(cx - 56 * s + tailSway, bodyTop + 84 * s); c.lineTo(cx - 33 * s + tailSway, bodyTop + 88 * s); c.stroke();
    ell(c, cx, bodyTop + 8 * s, 40 * s, 17 * s, look.scarf);
    ell(c, cx, bodyTop + 3 * s, 40 * s, 14 * s, 'rgba(255,255,255,.22)');
    // head + hat
    var headY = gy - 238 * s, hr = 44 * s;
    drawFace(c, cx, headY, hr, look.skin, look.hair, mood, t + (phase || 0) * 700, pose === 'vacuum' || pose === 'shovel' ? 0.7 : 0);
    elfHat(c, cx, headY - hr * 0.72, hr, look.hat, t + (phase || 0) * 500, pose === 'shovel' ? Math.sin(t / 240 + phase) * 8 * s : 0);
    return { handL: handL, handR: handR, headX: cx, headY: headY, headR: hr };
  }
  function drawVehicle(c, x, groundY, level, t) {
    // level 2..4 => blower cart / plow / vacuum truck / giant vacuum truck (toolLevel 1..4)
    var big = level >= 3, giant = level >= 4;
    var w = giant ? 430 : big ? 360 : 250, h = giant ? 250 : big ? 205 : 150;
    var y = groundY - h;
    ell(c, x + w / 2, groundY + 8, w * 0.56, 16, 'rgba(30,58,95,.32)');
    var bodyCol = level === 1 ? '#ea580c' : level === 2 ? '#0369a1' : '#b91c1c';
    // tank / bed
    var tankG = c.createLinearGradient(x, y, x, groundY);
    tankG.addColorStop(0, bodyCol); tankG.addColorStop(1, 'rgba(0,0,0,.45)');
    c.fillStyle = tankG;
    if (level === 1) { rr(c, x, y + h * 0.25, w * 0.72, h * 0.55, 26); c.fill(); }
    else { rr(c, x, y + h * 0.12, w * 0.66, h * 0.68, 34); c.fill(); }
    c.fillStyle = 'rgba(255,255,255,.22)'; rr(c, x + 14, y + h * 0.2, w * 0.6, h * 0.16, 18); c.fill();
    // snow load visible in tank window
    c.fillStyle = '#e0f2fe'; rr(c, x + w * 0.1, y + h * 0.42, w * 0.42, h * 0.26, 14); c.fill();
    c.fillStyle = '#fff';
    for (var i = 0; i < 5; i++) circ(c, x + w * (0.16 + i * 0.08), y + h * (0.5 + (i % 2) * 0.07), 13, '#fff');
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 4; rr(c, x + w * 0.1, y + h * 0.42, w * 0.42, h * 0.26, 14); c.stroke();
    // gauge
    circ(c, x + w * 0.58, y + h * 0.34, 21, '#fffbeb');
    c.strokeStyle = '#374151'; c.lineWidth = 4; c.beginPath(); c.arc(x + w * 0.58, y + h * 0.34, 21, 0, Math.PI * 2); c.stroke();
    var ga = -2.2 + (0.5 + 0.5 * Math.sin(t / 420)) * 2.6;
    c.strokeStyle = '#dc2626'; c.lineWidth = 4; c.beginPath();
    c.moveTo(x + w * 0.58, y + h * 0.34); c.lineTo(x + w * 0.58 + Math.cos(ga) * 16, y + h * 0.34 + Math.sin(ga) * 16); c.stroke();
    // cab
    var cabX = x + w * 0.68, cabW = w * 0.32;
    c.fillStyle = bodyCol; c.beginPath();
    c.moveTo(cabX, groundY - h * 0.18); c.lineTo(cabX, y + h * 0.34);
    c.quadraticCurveTo(cabX + cabW * 0.1, y + h * 0.14, cabX + cabW * 0.42, y + h * 0.14);
    c.lineTo(cabX + cabW * 0.78, y + h * 0.14);
    c.quadraticCurveTo(cabX + cabW, y + h * 0.3, cabX + cabW, y + h * 0.52);
    c.lineTo(cabX + cabW, groundY - h * 0.18); c.closePath(); c.fill();
    c.fillStyle = '#bae6fd'; c.beginPath();
    c.moveTo(cabX + 12, y + h * 0.42); c.lineTo(cabX + 14, y + h * 0.24);
    c.quadraticCurveTo(cabX + cabW * 0.3, y + h * 0.2, cabX + cabW * 0.55, y + h * 0.2);
    c.lineTo(cabX + cabW * 0.8, y + h * 0.42); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath();
    c.moveTo(cabX + 22, y + h * 0.42); c.lineTo(cabX + cabW * 0.42, y + h * 0.2); c.lineTo(cabX + cabW * 0.58, y + h * 0.2); c.lineTo(cabX + 40, y + h * 0.42); c.closePath(); c.fill();
    // driver silhouette in cab
    circ(c, cabX + cabW * 0.34, y + h * 0.34, 15, '#7c2d12');
    c.fillStyle = '#dc2626'; c.beginPath(); c.arc(cabX + cabW * 0.34, y + h * 0.31, 16, Math.PI, Math.PI * 2); c.fill();
    ell(c, cabX + cabW * 0.34, y + h * 0.3, 19, 6, '#fff');
    // headlight + beacon
    var beam = c.createRadialGradient(cabX + cabW, groundY - h * 0.42, 4, cabX + cabW + 90, groundY - h * 0.3, 110);
    beam.addColorStop(0, 'rgba(253,224,71,.55)'); beam.addColorStop(1, 'rgba(253,224,71,0)');
    c.fillStyle = beam; c.beginPath();
    c.moveTo(cabX + cabW - 4, groundY - h * 0.5); c.lineTo(cabX + cabW + 130, groundY - h * 0.12);
    c.lineTo(cabX + cabW + 130, groundY - 6); c.lineTo(cabX + cabW - 4, groundY - h * 0.3); c.closePath(); c.fill();
    circ(c, cabX + cabW - 6, groundY - h * 0.42, 13, '#fef9c3');
    var beacon = 0.5 + 0.5 * Math.sin(t / 160);
    circ(c, cabX + cabW * 0.45, y + h * 0.1, 11, 'rgba(251,191,36,' + (0.45 + beacon * 0.55) + ')');
    c.fillStyle = '#92400e'; c.fillRect(cabX + cabW * 0.45 - 11, y + h * 0.1 + 6, 22, 7);
    // plow blade for level 2+
    if (level >= 2) {
      c.fillStyle = '#f59e0b'; c.beginPath();
      c.moveTo(cabX + cabW + 4, groundY - h * 0.44); c.lineTo(cabX + cabW + 52, groundY - 8);
      c.lineTo(cabX + cabW + 16, groundY - 4); c.lineTo(cabX + cabW - 8, groundY - h * 0.3); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 3; c.stroke();
    }
    // wheels with snow chains
    [[x + w * 0.2, giant ? 52 : 42], [x + w * 0.82, giant ? 52 : 42]].forEach(function (wh) {
      circ(c, wh[0], groundY - wh[1] + 8, wh[1], '#111827');
      circ(c, wh[0], groundY - wh[1] + 8, wh[1] * 0.58, '#d1d5db');
      circ(c, wh[0], groundY - wh[1] + 8, wh[1] * 0.24, '#6b7280');
      c.strokeStyle = '#9ca3af'; c.lineWidth = 4;
      for (var sp = 0; sp < 6; sp++) {
        var a = sp * Math.PI / 3 + t / 900;
        c.beginPath(); c.moveTo(wh[0], groundY - wh[1] + 8);
        c.lineTo(wh[0] + Math.cos(a) * wh[1] * 0.55, groundY - wh[1] + 8 + Math.sin(a) * wh[1] * 0.55); c.stroke();
      }
      ell(c, wh[0], groundY - wh[1] * 1.72, wh[1] * 0.8, 9, '#fff');
    });
    // garland along tank
    for (var gI = 0; gI < 9; gI++) {
      var gx = x + 22 + gI * (w * 0.62 / 8), gy2 = y + h * 0.3 + Math.sin(gI / 8 * Math.PI) * 14;
      circ(c, gx, gy2, 6, ['#f87171', '#fbbf24', '#34d399', '#60a5fa'][gI % 4]);
    }
    return { hoseX: x + w * 0.62, hoseY: y + h * 0.55, topY: y };
  }
  function drawReindeer(c, x, y, s, t, phase, lead) {
    var gallop = Math.sin(t / 130 + phase);
    c.save(); c.translate(x, y); c.scale(s, s);
    ell(c, 0, 6, 62, 34, '#a16207');
    ell(c, -6, 16, 48, 24, '#ca8a04');
    ell(c, 4, 24, 40, 16, '#fde68a');
    // legs
    c.strokeStyle = '#854d0e'; c.lineWidth = 11; c.lineCap = 'round';
    [[-38, gallop * 26], [-22, -gallop * 22], [34, -gallop * 26], [48, gallop * 22]].forEach(function (leg) {
      c.beginPath(); c.moveTo(leg[0], 28);
      c.quadraticCurveTo(leg[0] + leg[1] * 0.5, 56, leg[0] + leg[1], 78); c.stroke();
      circ(c, leg[0] + leg[1], 80, 7, '#3f2a10');
    });
    // tail
    ell(c, -62, -8, 14, 9, '#fde68a');
    // neck + head
    c.strokeStyle = '#a16207'; c.lineWidth = 26;
    c.beginPath(); c.moveTo(44, -12); c.quadraticCurveTo(72, -34, 88, -52); c.stroke();
    ell(c, 104, -58, 30, 21, '#ca8a04');
    ell(c, 126, -50, 17, 12, '#e7c07a');
    if (lead) { circ(c, 141, -54, 10, '#ef4444'); circ(c, 138, -58, 3.5, '#fecaca'); }
    else circ(c, 140, -53, 7, '#3f2a10');
    circ(c, 102, -66, 6.5, '#1f2937'); circ(c, 104, -68, 2.2, '#fff');
    ell(c, 84, -76, 15, 7, '#854d0e');
    // antlers
    c.strokeStyle = '#6b4423'; c.lineWidth = 6;
    [-6, 8].forEach(function (off) {
      c.beginPath(); c.moveTo(92 + off, -76);
      c.quadraticCurveTo(84 + off, -104, 66 + off, -118);
      c.moveTo(84 + off, -98); c.lineTo(66 + off, -102);
      c.moveTo(76 + off, -108); c.lineTo(62 + off, -124);
      c.moveTo(90 + off, -88); c.lineTo(104 + off, -104);
      c.stroke();
    });
    // harness + bells
    c.strokeStyle = '#b91c1c'; c.lineWidth = 9;
    c.beginPath(); c.moveTo(30, -28); c.quadraticCurveTo(46, 4, 34, 32); c.stroke();
    circ(c, 44, 8, 7, '#fbbf24'); circ(c, 40, 24, 6, '#fbbf24');
    c.restore();
  }
  function drawSleigh(c, x, y, t, name) {
    // sparkle trail
    for (var i = 0; i < 14; i++) {
      var tx = x - 190 - i * 26, ty = y + 30 + Math.sin(t / 200 + i) * 16;
      circ(c, tx, ty, 3 + (i % 3), 'rgba(253,230,138,' + (0.75 - i * 0.05) + ')');
    }
    drawReindeer(c, x + 330, y - 6, 0.92, t, 0, true);
    drawReindeer(c, x + 190, y + 22, 0.8, t, 2.2, false);
    c.strokeStyle = 'rgba(253,230,138,.85)'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(x + 60, y + 6); c.lineTo(x + 250, y + 2); c.stroke();
    c.beginPath(); c.moveTo(x + 60, y + 22); c.lineTo(x + 120, y + 34); c.stroke();
    // runners
    c.strokeStyle = '#b45309'; c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - 130, y + 86); c.lineTo(x + 110, y + 86);
    c.quadraticCurveTo(x + 150, y + 84, x + 146, y + 52); c.stroke();
    c.lineWidth = 6;
    [-80, 0, 80].forEach(function (rx) { c.beginPath(); c.moveTo(x + rx, y + 86); c.lineTo(x + rx - 8, y + 44); c.stroke(); });
    // body
    var g = c.createLinearGradient(x, y - 30, x, y + 60);
    g.addColorStop(0, '#dc2626'); g.addColorStop(1, '#7f1d1d');
    c.fillStyle = g; c.beginPath();
    c.moveTo(x - 140, y - 6);
    c.quadraticCurveTo(x - 150, y + 48, x - 90, y + 52);
    c.lineTo(x + 84, y + 52);
    c.quadraticCurveTo(x + 140, y + 44, x + 128, y - 16);
    c.quadraticCurveTo(x + 96, y + 8, x + 60, y - 2);
    c.lineTo(x - 96, y - 2);
    c.quadraticCurveTo(x - 128, y - 2, x - 140, y - 6); c.closePath(); c.fill();
    c.strokeStyle = '#fbbf24'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(x - 132, y + 30); c.quadraticCurveTo(x, y + 48, x + 122, y + 26); c.stroke();
    [-70, 0, 70].forEach(function (sx) {
      c.fillStyle = '#fde68a'; c.beginPath();
      for (var s2 = 0; s2 < 8; s2++) { var a = s2 * Math.PI / 4, rad = s2 % 2 ? 5 : 12; c[s2 ? 'lineTo' : 'moveTo'](x + sx + Math.cos(a) * rad, y + 18 + Math.sin(a) * rad); }
      c.closePath(); c.fill();
    });
    // gift sack
    ell(c, x - 78, y - 34, 52, 44, '#166534');
    ell(c, x - 78, y - 72, 20, 14, '#14532d');
    present(c, x - 108, y - 58, 42, '#2563eb', '#fde68a', -0.2);
    present(c, x - 44, y - 62, 36, '#db2777', '#fff', 0.25);
    // Santa waving
    var wave = Math.sin(t / 150) * 12;
    ell(c, x + 34, y - 26, 42, 40, '#dc2626');
    c.fillStyle = '#fff'; c.fillRect(x + 28, y - 58, 13, 62);
    c.strokeStyle = '#dc2626'; c.lineWidth = 17; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + 62, y - 38); c.quadraticCurveTo(x + 96, y - 66, x + 102, y - 96 + wave); c.stroke();
    circ(c, x + 103, y - 100 + wave, 11, '#f2c49b');
    circ(c, x + 36, y - 78, 27, '#f2c49b');
    ell(c, x + 36, y - 52, 26, 24, '#f8fafc');
    ell(c, x + 36, y - 66, 20, 10, '#f8fafc');
    circ(c, x + 27, y - 82, 3.6, '#1f2937'); circ(c, x + 45, y - 82, 3.6, '#1f2937');
    ell(c, x + 18, y - 72, 7, 4.5, 'rgba(244,114,182,.7)'); ell(c, x + 54, y - 72, 7, 4.5, 'rgba(244,114,182,.7)');
    circ(c, x + 36, y - 74, 5, '#e11d48');
    c.fillStyle = '#dc2626'; c.beginPath();
    c.moveTo(x + 8, y - 96); c.quadraticCurveTo(x + 30, y - 132, x + 66, y - 124);
    c.quadraticCurveTo(x + 84, y - 112, x + 66, y - 98); c.closePath(); c.fill();
    ell(c, x + 36, y - 97, 30, 9, '#fff');
    circ(c, x + 70, y - 112, 10, '#fff');
    if (name) nameTag(c, x, y + 128, '🦌 ' + name + '’s sleigh!', 'rgba(124,45,18,.94)');
  }
  function drawKettleStand(c, x, groundY, t) {
    var pop = Date.now() < fx.kettlePopUntil ? 1 + Math.sin((fx.kettlePopUntil - Date.now()) / 90) * 0.05 : 1;
    c.save(); c.translate(x, groundY); c.scale(pop, pop); c.translate(-x, -groundY);
    ell(c, x, groundY + 6, 118, 14, 'rgba(30,58,95,.3)');
    // wooden stall
    c.fillStyle = '#7c4a2d'; rr(c, x - 104, groundY - 118, 208, 118, 10); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 3;
    for (var i = 1; i < 5; i++) { c.beginPath(); c.moveTo(x - 104 + i * 42, groundY - 118); c.lineTo(x - 104 + i * 42, groundY); c.stroke(); }
    c.fillStyle = '#5b3a1e'; rr(c, x - 118, groundY - 132, 236, 22, 9); c.fill();
    c.fillStyle = '#fff'; rr(c, x - 118, groundY - 140, 236, 13, 6); c.fill();
    // awning stripes
    [-104, 104].forEach(function (px) { c.fillStyle = '#5b3a1e'; c.fillRect(x + px - 6, groundY - 252, 12, 122); });
    for (var a = 0; a < 7; a++) {
      c.fillStyle = a % 2 ? '#fff' : '#dc2626';
      c.beginPath();
      c.moveTo(x - 126 + a * 36, groundY - 252); c.lineTo(x - 90 + a * 36, groundY - 252);
      c.lineTo(x - 82 + a * 36, groundY - 214);
      c.quadraticCurveTo(x - 108 + a * 36, groundY - 200, x - 118 + a * 36, groundY - 214);
      c.closePath(); c.fill();
    }
    c.fillStyle = '#fff'; rr(c, x - 126, groundY - 264, 252, 15, 7); c.fill();
    // sign
    c.font = '900 26px system-ui, sans-serif';
    var sw = c.measureText('☕ COCOA').width + 34;
    c.fillStyle = '#451a03'; rr(c, x - sw / 2, groundY - 306, sw, 42, 11); c.fill();
    c.strokeStyle = '#fbbf24'; c.lineWidth = 3; rr(c, x - sw / 2, groundY - 306, sw, 42, 11); c.stroke();
    c.fillStyle = '#fde68a'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('☕ COCOA', x, groundY - 284);
    // big copper kettle
    var kx = x - 34, ky = groundY - 176;
    var kg = c.createLinearGradient(kx - 58, ky, kx + 58, ky);
    kg.addColorStop(0, '#92400e'); kg.addColorStop(0.35, '#f59e0b'); kg.addColorStop(0.6, '#b45309'); kg.addColorStop(1, '#78350f');
    c.fillStyle = kg; c.beginPath();
    c.moveTo(kx - 52, ky + 42);
    c.quadraticCurveTo(kx - 66, ky - 18, kx - 30, ky - 40);
    c.lineTo(kx + 30, ky - 40);
    c.quadraticCurveTo(kx + 66, ky - 18, kx + 52, ky + 42);
    c.quadraticCurveTo(kx, ky + 58, kx - 52, ky + 42); c.closePath(); c.fill();
    ell(c, kx, ky - 40, 34, 11, '#78350f');
    ell(c, kx, ky - 43, 30, 9, '#5b2c0c');
    circ(c, kx, ky - 56, 10, '#fbbf24');
    // cocoa surface + marshmallows
    ell(c, kx, ky - 44, 27, 7.5, '#6b3410');
    circ(c, kx - 11, ky - 47, 6, '#fff'); circ(c, kx + 9, ky - 48, 7, '#fff'); circ(c, kx + 1, ky - 44, 5, '#fff');
    // spout + handle
    c.strokeStyle = '#b45309'; c.lineWidth = 15; c.lineCap = 'round';
    c.beginPath(); c.moveTo(kx + 48, ky + 8); c.quadraticCurveTo(kx + 82, ky - 8, kx + 88, ky - 36); c.stroke();
    c.strokeStyle = '#78350f'; c.lineWidth = 8;
    c.beginPath(); c.arc(kx, ky - 34, 46, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
    // fire glow under kettle
    var fl = 0.75 + 0.25 * Math.sin(t / 90);
    ell(c, kx, groundY - 122, 52, 13, 'rgba(249,115,22,' + (0.5 * fl) + ')');
    c.fillStyle = '#f97316';
    for (var f2 = 0; f2 < 5; f2++) {
      var fx3 = kx - 34 + f2 * 17, fh = (16 + (f2 % 3) * 8) * fl;
      c.beginPath(); c.moveTo(fx3 - 8, groundY - 118); c.quadraticCurveTo(fx3, groundY - 118 - fh, fx3 + 8, groundY - 118); c.closePath(); c.fill();
    }
    // mugs row + cocoa count
    ['#dc2626', '#2563eb', '#16a34a'].forEach(function (mc, mi) {
      var mx = x + 44 + mi * 34, my = groundY - 148;
      c.fillStyle = mc; rr(c, mx, my, 26, 30, 6); c.fill();
      ell(c, mx + 13, my + 2, 12, 4.5, '#6b3410');
      circ(c, mx + 9, my, 4, '#fff'); circ(c, mx + 17, my - 1, 4.5, '#fff');
    });
    c.font = '900 30px system-ui, sans-serif'; c.fillStyle = '#fff'; c.textAlign = 'center';
    c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 6;
    c.fillText(Math.floor(state.cocoa) + ' cocoa', x, groundY - 62);
    c.shadowBlur = 0;
    c.restore();
    return { steamX: x - 34, steamY: groundY - 232 };
  }
  var PART_SIGNS = [
    ['BAKERY', 'TOY SHOP', 'POST OFFICE'],
    ['CANDY', 'SWEETS', 'COCOA CO.'],
    ['STABLES', 'REINDEER INN', 'HAY & OATS'],
    ['GINGERBREAD', 'ICING CO.', 'COOKIE JAR'],
    ['FROSTY PARK', 'SKATE HIRE', 'PINE LODGE'],
    ['WORKSHOP', 'TOY DEPT.', 'SANTA’S HQ']
  ];
  var PART_WALLS = [
    ['#fde8d7', '#dbeafe', '#fce7f3'], ['#ffe4e6', '#fef3c7', '#dcfce7'],
    ['#e7c07a', '#fde8d7', '#d1fae5'], ['#b45309', '#92400e', '#a16207'],
    ['#e0f2fe', '#f1f5f9', '#dcfce7'], ['#7f1d1d', '#14532d', '#713f12']
  ];
  function drawScene(now) {
    var c = sctx, W = 1080, H = 860, t = now;
    var remaining = Math.max(0, target() - state.snowCleared);
    var fracLeft = Math.min(1, remaining / target());
    var frozen = isFrozen(), boosted = now < state.boostUntil;
    c.save();
    if (now < fx.shakeUntil) c.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 7);
    // ---- sky
    var sky = c.createLinearGradient(0, 0, 0, 560);
    sky.addColorStop(0, '#070d24'); sky.addColorStop(0.45, '#12294d'); sky.addColorStop(0.8, '#2b4a73'); sky.addColorStop(1, '#7fa8c9');
    c.fillStyle = sky; c.fillRect(-14, -14, W + 28, 590);
    // aurora ribbons
    for (var au = 0; au < 3; au++) {
      c.fillStyle = ['rgba(52,211,153,.13)', 'rgba(96,165,250,.11)', 'rgba(244,114,182,.08)'][au];
      c.beginPath(); c.moveTo(-20, 60 + au * 46);
      for (var ax = 0; ax <= W; ax += 90) c.lineTo(ax, 60 + au * 46 + Math.sin(ax / 210 + t / 2600 + au * 1.4) * 34);
      for (var ax2 = W; ax2 >= 0; ax2 -= 90) c.lineTo(ax2, 118 + au * 46 + Math.sin(ax2 / 210 + t / 2600 + au * 1.4) * 34);
      c.closePath(); c.fill();
    }
    SR_STARS.forEach(function (st) {
      c.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t / 900 + st.tw));
      circ(c, st.x, st.y, st.r, '#e0f2fe');
    });
    c.globalAlpha = 1;
    // moon
    var mg = c.createRadialGradient(948, 104, 10, 948, 104, 150);
    mg.addColorStop(0, 'rgba(254,249,195,.75)'); mg.addColorStop(1, 'rgba(254,249,195,0)');
    c.fillStyle = mg; c.fillRect(798, -46, 300, 300);
    circ(c, 948, 104, 54, '#fef9c3');
    circ(c, 930, 88, 11, '#fde68a'); circ(c, 966, 122, 8, '#fde68a'); circ(c, 944, 128, 6, '#fde68a');
    ell(c, 934, 100, 40, 48, 'rgba(217,180,90,.18)');
    // distant mountains + pine silhouette
    c.fillStyle = '#1e3a5f'; c.beginPath(); c.moveTo(-14, 470);
    [[120, 330], [250, 430], [390, 300], [540, 440], [680, 320], [820, 435], [950, 345], [1094, 450]].forEach(function (p) { c.lineTo(p[0], p[1]); });
    c.lineTo(1094, 470); c.closePath(); c.fill();
    c.fillStyle = 'rgba(248,250,252,.85)';
    [[120, 330], [390, 300], [680, 320], [950, 345]].forEach(function (p) {
      c.beginPath(); c.moveTo(p[0] - 34, p[1] + 42); c.lineTo(p[0], p[1]); c.lineTo(p[0] + 34, p[1] + 42);
      c.quadraticCurveTo(p[0] + 12, p[1] + 30, p[0], p[1] + 44); c.quadraticCurveTo(p[0] - 12, p[1] + 30, p[0] - 34, p[1] + 42); c.closePath(); c.fill();
    });
    SR_TREES.forEach(function (tr) { pineTree(c, tr.x, 512, tr.h, '#123524', 0.5, t, false); });
    // ---- cottages row (theme by town part)
    var signs = PART_SIGNS[state.townPart], walls = PART_WALLS[state.townPart];
    var roofs = ['#991b1b', '#14532d', '#713f12'];
    cottage(c, 26, 566, 300, 252, walls[0], roofs[0], t, 1, signs[0]);
    cottage(c, 392, 556, 300, 238, walls[1], roofs[1], t, 2, signs[1]);
    cottage(c, 756, 566, 300, 252, walls[2], roofs[2], t, 3, signs[2]);
    // chimney smoke
    if (Math.random() < 0.24) fx.smoke.push({ x: [268, 628, 998][Math.floor(Math.random() * 3)], y: 300, r: 9, life: 1, vx: 0.24 + Math.random() * 0.3 });
    fx.smoke = fx.smoke.filter(function (p) { return p.life > 0; });
    fx.smoke.forEach(function (p) {
      p.x += p.vx; p.y -= 0.85; p.r += 0.2; p.life -= 0.008;
      circ(c, p.x, p.y, p.r, 'rgba(226,232,240,' + (p.life * 0.2) + ')');
    });
    // string lights between cottages
    [[320, 372, 398, 366], [686, 366, 762, 372]].forEach(function (seg, si) {
      c.strokeStyle = 'rgba(15,23,42,.8)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(seg[0], seg[1]);
      c.quadraticCurveTo((seg[0] + seg[2]) / 2, seg[1] + 52, seg[2], seg[3]); c.stroke();
      for (var li = 1; li < 8; li++) {
        var f = li / 8, lx = seg[0] + (seg[2] - seg[0]) * f, ly = seg[1] + (seg[3] - seg[1]) * f + Math.sin(f * Math.PI) * 40;
        var tw = 0.6 + 0.4 * Math.sin(t / 240 + li * 1.9 + si * 3);
        circ(c, lx, ly + 9, 7, ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6'][(li + si) % 5]);
        circ(c, lx, ly + 9, 13, 'rgba(253,224,71,' + (0.16 * tw) + ')');
      }
    });
    // town tree (part 1) / theme props
    if (state.townPart === 0) { pineTree(c, 700, 618, 292, '#166534', 0.55, t, true); present(c, 640, 612, 44, '#dc2626', '#fde68a', -0.06); present(c, 756, 618, 36, '#2563eb', '#fff', 0.08); }
    if (state.townPart === 1) { candyCane(c, 352, 612, 190, false); candyCane(c, 716, 612, 170, true); candyCane(c, 60, 640, 130, false); }
    if (state.townPart === 2) { ell(c, 356, 592, 44, 30, '#d97706'); ell(c, 356, 566, 44, 22, '#f59e0b'); c.strokeStyle = '#92400e'; c.lineWidth = 4; [540, 566, 592].forEach(function (yy) { c.beginPath(); c.moveTo(318, yy); c.lineTo(394, yy); c.stroke(); }); }
    if (state.townPart === 3) { present(c, 350, 600, 62, '#92400e', '#fff', 0); circ(c, 350, 560, 15, '#f472b6'); circ(c, 322, 586, 10, '#34d399'); circ(c, 380, 586, 10, '#60a5fa'); }
    if (state.townPart === 4) { pineTree(c, 350, 614, 250, '#14532d', 0.8, t, true); pineTree(c, 724, 614, 210, '#166534', 0.8, t, false); }
    if (state.townPart === 5) { present(c, 330, 606, 52, '#7c3aed', '#fde68a', -0.08); present(c, 392, 614, 40, '#dc2626', '#fff', 0.1); present(c, 362, 562, 36, '#059669', '#fde68a', 0.05); }
    // ---- snow ground
    var gg = c.createLinearGradient(0, 540, 0, H);
    gg.addColorStop(0, '#dbeafe'); gg.addColorStop(0.35, '#eff6ff'); gg.addColorStop(1, '#ffffff');
    c.fillStyle = gg; c.beginPath(); c.moveTo(-14, 566);
    c.quadraticCurveTo(270, 532, 540, 560); c.quadraticCurveTo(810, 588, 1094, 552);
    c.lineTo(1094, H + 14); c.lineTo(-14, H + 14); c.closePath(); c.fill();
    // cleared cobble path widens with progress
    var pathW = 130 + (1 - fracLeft) * 430;
    c.fillStyle = '#94a3b8'; c.beginPath();
    c.moveTo(540 - pathW * 0.32, 576); c.lineTo(540 + pathW * 0.32, 576);
    c.lineTo(540 + pathW * 0.62, H); c.lineTo(540 - pathW * 0.62, H); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.5)';
    for (var cob = 0; cob < 26; cob++) {
      var cy = 596 + cob * 11, spread = pathW * (0.3 + (cy - 576) / 900);
      ell(c, 540 + Math.sin(cob * 7.3) * spread * 0.8, cy, 26 + cob, 7, cob % 2 ? 'rgba(255,255,255,.4)' : 'rgba(71,85,105,.28)');
    }
    // drifts shrink as snow is cleared
    SR_DRIFTS.forEach(function (d, di) {
      var dh = d.h * (0.25 + fracLeft * 0.95);
      ell(c, d.x, d.y, d.w / 2, dh, '#ffffff');
      ell(c, d.x - d.w * 0.14, d.y - dh * 0.42, d.w * 0.3, dh * 0.62, '#f8fafc');
      ell(c, d.x + d.w * 0.18, d.y + dh * 0.24, d.w * 0.34, dh * 0.5, 'rgba(191,219,254,.55)');
      if ((di + Math.floor(t / 700)) % 5 === 0) circ(c, d.x + Math.sin(di * 9) * d.w * 0.3, d.y - dh * 0.5, 2.6, 'rgba(255,255,255,.95)');
    });
    // hazard snowdrift mound
    if (fx.driftAt && now - fx.driftAt < 9000) {
      var dp = Math.min(1, (now - fx.driftAt) / 420), drop = (1 - dp) * (1 - dp) * -260;
      ell(c, 806, 690, 150, 30, 'rgba(30,58,95,.25)');
      ell(c, 806, 668 + drop, 148, 74, '#ffffff');
      ell(c, 762, 624 + drop, 92, 52, '#f8fafc');
      ell(c, 856, 636 + drop, 76, 44, '#eff6ff');
      circ(c, 806, 592 + drop, 15, '#fff'); circ(c, 780, 608 + drop, 11, '#fff');
      if (dp >= 1 && now - fx.driftAt < 700 && Math.random() < 0.6) fxBurst(806, 684, ['#ffffff', '#dbeafe'], 3, 0.8);
    }
    lampPost(c, 46, 706, 218, t);
    lampPost(c, 992, 700, 218, t);
    // signpost with part + remaining
    c.fillStyle = '#5b3a1e'; c.fillRect(144, 640, 13, 128);
    c.save(); c.translate(150, 652); c.rotate(-0.03);
    c.fillStyle = '#7c4a2d'; rr(c, -96, -26, 192, 52, 11); c.fill();
    c.strokeStyle = '#fbbf24'; c.lineWidth = 3; rr(c, -96, -26, 192, 52, 11); c.stroke();
    c.fillStyle = '#fffbeb'; c.font = '900 23px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(part().name, 0, -8, 180);
    c.font = '800 21px system-ui, sans-serif'; c.fillStyle = '#fde68a';
    c.fillText('❄ ' + Math.ceil(remaining) + ' snow left', 0, 15);
    c.restore();
    ell(c, 150, 622, 58, 10, '#fff');
    // ---- vehicle behind hero for upgraded tools
    var hoseFrom = null;
    if (state.toolLevel >= 1) {
      var veh = drawVehicle(c, state.toolLevel >= 3 ? 8 : 44, 742, state.toolLevel, t);
      hoseFrom = { x: veh.hoseX, y: veh.hoseY };
    }
    // ---- cocoa kettle stand (right)
    var kettle = drawKettleStand(c, 946, 798, t);
    if (Math.random() < 0.3) fx.parts.push({ x: kettle.steamX + (Math.random() - 0.5) * 26, y: kettle.steamY, vx: 0.14, vy: -0.9 - Math.random() * 0.5, life: 0.85, r: 6 + Math.random() * 7, color: 'rgba(255,255,255,.55)', steam: true });
    // ---- snow pile being vacuumed
    var pileX = 592, pileY = 764, pileR = 34 + fracLeft * 96;
    ell(c, pileX, pileY + 16, pileR * 1.25, 18, 'rgba(30,58,95,.22)');
    ell(c, pileX, pileY, pileR, pileR * 0.52, '#ffffff');
    ell(c, pileX - pileR * 0.3, pileY - pileR * 0.3, pileR * 0.58, pileR * 0.36, '#f8fafc');
    ell(c, pileX + pileR * 0.34, pileY - pileR * 0.16, pileR * 0.44, pileR * 0.3, '#eff6ff');
    circ(c, pileX - pileR * 0.12, pileY - pileR * 0.52, pileR * 0.2, '#fff');
    // ---- helper elves shovelling
    var helperX = [688, 780, 862];
    state.elves.slice(0, 3).forEach(function (elf, i) {
      var hx = helperX[i], hs = 0.74;
      var anchors = drawElf(c, hx, 800, hs, ELF_LOOKS[(i + 1) % 4], i === 0 ? 'joy' : 'happy', t, 'shovel', i * 2.1);
      // shovel
      var sw = Math.sin(t / 240 + i * 2.1);
      var bladeX = hx + (104 + sw * 26) * hs, bladeY = 800 - (16 + Math.max(0, sw) * 44) * hs;
      c.strokeStyle = '#92400e'; c.lineWidth = 8; c.lineCap = 'round';
      c.beginPath(); c.moveTo(anchors.handL.x, anchors.handL.y); c.lineTo(bladeX, bladeY); c.stroke();
      c.fillStyle = '#dc2626'; c.save(); c.translate(bladeX, bladeY); c.rotate(0.7 + sw * 0.35);
      rr(c, -6, -26, 40, 52, 10); c.fill();
      c.fillStyle = '#fff'; ell(c, 14, -14, 17, 12, '#fff'); c.restore();
      if (sw > 0.92 && Math.random() < 0.7) fxBurst(bladeX, bladeY - 18, ['#ffffff', '#dbeafe'], 4, 0.7);
      nameTag(c, hx, 800 - 352 * hs, '🧝 ' + elf.name);
    });
    // auto-elf with mug near kettle (empty-room helper)
    if (!state.elves.length) {
      drawElf(c, 780, 800, 0.66, ELF_LOOKS[3], 'happy', t, 'mug', 4.2);
      nameTag(c, 780, 800 - 352 * 0.66, '☕ auto-elf', 'rgba(124,45,18,.92)');
    }
    // ---- hero operator + vacuum
    var heroX = 384, heroGround = 804, heroS = 1.18;
    var pop = now < fx.heroPopUntil ? 1 + Math.sin((fx.heroPopUntil - now) / 80) * 0.045 : 1;
    var mood = frozen ? 'frozen' : (now < fx.moodUntil ? fx.mood : (boosted ? 'joy' : 'happy'));
    c.save(); c.translate(heroX, heroGround); c.scale(pop, pop); c.translate(-heroX, -heroGround);
    // backpack canister for hand vacuum
    if (state.toolLevel === 0) {
      var cg = c.createLinearGradient(heroX - 96, 0, heroX - 30, 0);
      cg.addColorStop(0, '#0369a1'); cg.addColorStop(0.5, '#38bdf8'); cg.addColorStop(1, '#075985');
      c.fillStyle = cg; rr(c, heroX - 104, heroGround - 252, 66, 132, 26); c.fill();
      ell(c, heroX - 71, heroGround - 252, 33, 14, '#0ea5e9');
      c.fillStyle = 'rgba(255,255,255,.85)'; rr(c, heroX - 96, heroGround - 196, 50, 40, 9); c.fill();
      circ(c, heroX - 71, heroGround - 176, 13, '#e0f2fe');
      c.strokeStyle = '#0369a1'; c.lineWidth = 3; c.beginPath(); c.arc(heroX - 71, heroGround - 176, 13, 0, Math.PI * 2); c.stroke();
      var na = -2.1 + Math.min(1, state.snowCleared / target()) * 2.5 + Math.sin(t / 300) * 0.12;
      c.strokeStyle = '#dc2626'; c.beginPath(); c.moveTo(heroX - 71, heroGround - 176);
      c.lineTo(heroX - 71 + Math.cos(na) * 10, heroGround - 176 + Math.sin(na) * 10); c.stroke();
      hoseFrom = { x: heroX - 58, y: heroGround - 244 };
    }
    var hero = drawElf(c, heroX, heroGround, heroS, ELF_LOOKS[0], mood, t, frozen ? 'wave' : 'vacuum', 0);
    c.restore();
    // hose + nozzle aimed at pile
    var nozX = hero.handR.x + 66, nozY = hero.handR.y + 44;
    if (!frozen) { nozX += Math.sin(t / 260) * 14; nozY += Math.cos(t / 310) * 8; }
    if (hoseFrom) {
      c.strokeStyle = '#1f2937'; c.lineWidth = 17; c.lineCap = 'round';
      c.beginPath(); c.moveTo(hoseFrom.x, hoseFrom.y);
      c.quadraticCurveTo((hoseFrom.x + nozX) / 2, Math.max(hoseFrom.y, nozY) + 92, nozX - 34, nozY - 12); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 5;
      c.beginPath(); c.moveTo(hoseFrom.x, hoseFrom.y - 5);
      c.quadraticCurveTo((hoseFrom.x + nozX) / 2, Math.max(hoseFrom.y, nozY) + 86, nozX - 34, nozY - 17); c.stroke();
    }
    // nozzle cone
    var ang = Math.atan2(pileY - 26 - nozY, pileX - nozX);
    c.save(); c.translate(nozX, nozY); c.rotate(ang);
    var ng = c.createLinearGradient(-46, 0, 52, 0);
    ng.addColorStop(0, '#374151'); ng.addColorStop(0.55, boosted ? '#f59e0b' : '#0284c7'); ng.addColorStop(1, '#0c4a6e');
    c.fillStyle = ng; c.beginPath();
    c.moveTo(-48, -15); c.lineTo(34, -30); c.quadraticCurveTo(56, 0, 34, 30); c.lineTo(-48, 15);
    c.quadraticCurveTo(-58, 0, -48, -15); c.closePath(); c.fill();
    ell(c, 40, 0, 13, 30, '#082f49');
    ell(c, 42, 0, 8, 22, frozen ? '#a5f3fc' : '#38bdf8');
    c.fillStyle = '#fbbf24'; c.fillRect(-52, -19, 14, 38);
    c.restore();
    if (frozen) {
      // ice crystals on nozzle + hero hat
      c.fillStyle = 'rgba(165,243,252,.92)';
      [[nozX + 30, nozY - 26, 34], [nozX + 52, nozY + 6, 26], [nozX + 16, nozY + 30, 22], [hero.headX + 44, hero.headY - 74, 24]].forEach(function (cr) {
        c.beginPath(); c.moveTo(cr[0], cr[1] - cr[2]); c.lineTo(cr[0] + cr[2] * 0.34, cr[1]);
        c.lineTo(cr[0], cr[1] + cr[2] * 0.7); c.lineTo(cr[0] - cr[2] * 0.34, cr[1]); c.closePath(); c.fill();
      });
      var vg = c.createRadialGradient(540, 430, 240, 540, 430, 760);
      vg.addColorStop(0, 'rgba(56,189,248,0)'); vg.addColorStop(1, 'rgba(14,116,233,.34)');
      c.fillStyle = vg; c.fillRect(0, 0, W, H);
    } else {
      // suction vortex + snow stream into nozzle
      var spin = t / (boosted ? 90 : 170);
      for (var vi = 0; vi < 3; vi++) {
        c.strokeStyle = boosted ? 'rgba(251,191,36,' + (0.75 - vi * 0.2) + ')' : 'rgba(125,211,252,' + (0.7 - vi * 0.18) + ')';
        c.lineWidth = 6 - vi; c.lineCap = 'round';
        c.beginPath();
        c.arc(nozX + 58 + vi * 16, nozY + 16, 26 + vi * 17, spin + vi * 2.1, spin + vi * 2.1 + 3.6);
        c.stroke();
      }
      if (Math.random() < (boosted ? 0.95 : 0.6)) {
        fx.parts.push({
          x: pileX + (Math.random() - 0.5) * pileR * 1.5, y: pileY - Math.random() * 44,
          vx: 0, vy: 0, life: 1, r: 3.5 + Math.random() * 5.5,
          color: Math.random() < 0.3 ? '#bae6fd' : '#ffffff', suck: true
        });
      }
      if (boosted) {
        c.font = '900 34px system-ui, sans-serif'; c.textAlign = 'center';
        c.fillStyle = '#fbbf24'; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 8;
        c.fillText('⚡ x' + SETTINGS.likeBoostValue, nozX + 18, nozY - 156 + Math.sin(t / 200) * 5);
        c.shadowBlur = 0;
      }
    }
    // ---- sleigh flyby
    if (fx.sleighAt && now - fx.sleighAt < 3400) {
      var sp2 = (now - fx.sleighAt) / 3400;
      var sx = -260 + sp2 * 1420, sy = 196 + Math.sin(sp2 * Math.PI * 2.2) * 34;
      drawSleigh(c, sx, sy, t, fx.sleighName);
      if (Math.random() < 0.8) fxBurst(sx + 60, sy + 120, ['#ffffff', '#fde68a', '#bae6fd'], 2, 0.55);
    }
    // ---- ambient + hazard snowfall
    var storm = now < fx.snowfallUntil;
    fx.flakes.forEach(function (fl) {
      fl.y += fl.v * (storm ? 4.2 : 1); fl.x += Math.sin(t / 700 + fl.ph) * (storm ? 2.6 : 0.55) + (storm ? 1.8 : 0);
      if (fl.y > H + 8) { fl.y = -8; fl.x = Math.random() * W; }
      if (fl.x > W + 8) fl.x = -8;
      circ(c, fl.x, fl.y, fl.r * (storm ? 1.35 : 1), 'rgba(255,255,255,' + (storm ? 0.95 : 0.8) + ')');
    });
    if (storm) {
      c.strokeStyle = 'rgba(224,242,254,.5)'; c.lineWidth = 3; c.lineCap = 'round';
      for (var wi = 0; wi < 9; wi++) {
        var wy = 90 + wi * 84 + Math.sin(t / 160 + wi) * 12, wx = ((t / 2.4 + wi * 190) % 1300) - 120;
        c.beginPath(); c.moveTo(wx, wy); c.lineTo(wx + 120, wy + 16); c.stroke();
      }
    }
    // ---- particles / hearts / confetti / floats
    fx.parts = fx.parts.filter(function (p) { return p.life > 0; });
    fx.parts.forEach(function (p) {
      if (p.suck) {
        var dx = nozX + 44 - p.x, dy = nozY + 12 - p.y, d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * 0.85; p.vy += (dy / d) * 0.85 - 0.06;
        p.vx *= 0.94; p.vy *= 0.94; p.x += p.vx; p.y += p.vy;
        if (d < 30) p.life = 0;
      } else {
        p.x += p.vx; p.y += p.vy; if (!p.steam) p.vy += 0.07; p.life -= p.steam ? 0.016 : 0.022;
      }
      c.globalAlpha = Math.max(0, Math.min(1, p.life));
      circ(c, p.x, p.y, p.r * (p.steam ? (1.6 - p.life) : 1), p.color);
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
    fx.floats = fx.floats.filter(function (fl2) { return now - fl2.at < 1900; });
    fx.floats.forEach(function (fl2) {
      var age = (now - fl2.at) / 1900;
      c.globalAlpha = 1 - age * age;
      c.font = '900 38px system-ui, sans-serif'; c.textAlign = 'center';
      c.lineWidth = 7; c.strokeStyle = 'rgba(7,13,36,.75)';
      var fy = fl2.y - age * 96;
      c.strokeText(fl2.text, fl2.x, fy); c.fillStyle = fl2.color; c.fillText(fl2.text, fl2.x, fy);
      c.globalAlpha = 1;
    });
    if (now < fx.sayUntil && fx.say) speechBubble(c, 420, 392, fx.say, hero.headX + 30, hero.headY - 66);
    c.restore();
    requestAnimationFrame(drawScene);
  }
  requestAnimationFrame(drawScene);

  // ------------------------------------------------------------ gifts: elves / sleigh / hazards
  function sendElves(viewer) {
    if (state.elves.length >= SETTINGS.maxElves) {
      feed.push({ viewer: viewer, text: 'sent elves — the crew is already full (max ' + SETTINGS.maxElves + ')!' });
      return;
    }
    state.elvesSent++;
    state.elves.push({ name: viewer.name, until: Date.now() + SETTINGS.elfDurationMs });
    feed.push({ viewer: viewer, text: '🧝 sent ELVES! They shovel alongside you for ' + (SETTINGS.elfDurationMs / 1000) + 's.' });
    fxSay('Elves on the shovels! 🧝', 'joy'); fxBurst(740, 620, ['#ffffff', '#34d399', '#fde68a'], 24, 1);
    TikLive.audio.pop();
    render();
    save();
  }
  function sendSleigh(viewer) {
    state.sleighsSent++;
    var cleared = Math.min(SETTINGS.sleighClear, target() - state.snowCleared);
    fx.sleighAt = Date.now(); fx.sleighName = viewer.name;
    fxSay('Reindeer sleigh! 🦌', 'wow', 3200);
    fxFloat(592, 620, '-' + Math.floor(cleared) + ' snow', '#bae6fd');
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
      fx.snowfallUntil = Date.now() + 3000; fxSay('Snowfall burst! 🌨️', 'worried', 3000);
    } else if (type === 'snowdrift') {
      state.snowCleared = Math.max(0, state.snowCleared - SETTINGS.snowdriftAmount);
      state.ticker = viewer.name + ' dumped a snowdrift! +' + SETTINGS.snowdriftAmount + ' snow to clear.';
      feed.push({ viewer: viewer, text: '⛄ SNOWDRIFT! A big pile lands — +' + SETTINGS.snowdriftAmount + ' snow to clear.' });
      fx.driftAt = Date.now(); fx.shakeUntil = Date.now() + 450; fxSay('Snowdrift incoming! ⛄', 'wow', 3000);
    } else {
      state.frozenUntil = Date.now() + SETTINGS.frozenDurationMs;
      state.ticker = viewer.name + ' froze the vacuum! No clearing for ' + (SETTINGS.frozenDurationMs / 1000) + 's.';
      feed.push({ viewer: viewer, text: '🧊 FROZEN VACUUM! Clearing pauses for ' + (SETTINGS.frozenDurationMs / 1000) + 's.' });
      fxSay('Brr… frozen solid! 🧊', 'frozen', SETTINGS.frozenDurationMs);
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
    fxFloat(420, 470, '💬 ' + ev.viewer.name, '#fde68a');
    feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
    render();
    save();
  });
  TikLive.on('follow', function (ev) {
    state.cocoa += SETTINGS.followCocoaBonus;
    feed.push({ viewer: ev.viewer, text: '🎉 new follower — +' + SETTINGS.followCocoaBonus + ' cocoa bonus!' });
    fxHearts(9); fx.kettlePopUntil = Date.now() + 900; fxFloat(946, 478, '+' + SETTINGS.followCocoaBonus + ' cocoa', '#fbbf24'); fxSay('Cocoa bonus! ☕', 'joy');
    TikLive.audio.chaChing();
    render();
    save();
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — the whole town is watching!' });
    fxSay('Thanks for sharing! 🔁', 'joy'); fxHearts(5);
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the snow rush — grab a vacuum! ❄️' });
    fxSay('Welcome, ' + ev.viewer.name + '! ❄️', 'happy');
  });

  // ------------------------------------------------------------ controls + loop
  document.getElementById('sr-vacuum-btn').addEventListener('click', function () {
    if (isFrozen()) { statusEl.textContent = '🧊 Vacuum is frozen — wait for the thaw!'; return; }
    addSnow(SETTINGS.vacuumBurstAmount, 'burst');
    fx.heroPopUntil = Date.now() + 420; fxBurst(592, 724, ['#ffffff', '#bae6fd', '#7dd3fc'], 22, 1.1); fxFloat(592, 656, '+' + SETTINGS.vacuumBurstAmount + ' snow', '#fff');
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
    fxConfetti(); fxSay('New tool: ' + next.name + '! ⬆️', 'wow', 3400);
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
      fx.sleighAt = 0; fx.driftAt = 0; fx.snowfallUntil = 0; fx.say = ''; fx.parts = []; fx.floats = []; fx.confetti = []; fx.hearts = [];
      overlayEl.classList.add('hidden');
      statusEl.textContent = 'Vacuuming the snow…';
      store.clear();
      render();
    }
  });
})();
