/* Wild Grass Trimmer — first-person meadow clearing, 1,000,000 blades to zero. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '009-wild-grass-trimmer',
    startGrass: 1000000,          // starting blades; ?grass=N overrides at boot
    baseCutRate: 250,             // blades/sec cut by the trimmer on its own
    likeCutValue: 40,             // blades/sec added per like-power unit (each like = +1 power for 0.5s)
    likePowerMs: 500,             // how long one like's cutting power lasts
    mowerCutRate: 4000,           // medium gift: ride-on mower blades/sec
    mowerDurationMs: 20000,       // mower runs 20s
    tractorCutRate: 15000,        // large gift: tractor blades/sec
    tractorDurationMs: 30000,     // tractor runs 30s
    regrowSmall: 1000,            // small gift = regrow +1,000 grass in a patch
    regrowMedium: 5000,           // medium gift with "regrow" in the text = +5,000
    regrowLarge: 10000,           // large gift with "regrow" in the text = +10,000
    regrowCooldownMs: 20000,      // 20s cooldown on regrow gifts
    meadowGrowth: 250000,         // each new meadow adds 250,000 grass
    winScreenSeconds: 15,         // win screen length before a fresh meadow
    flagLimit: 40,                // max named flags planted in the meadow
    maxMachines: 3,               // up to 3 mowers/tractors at once, rest queue
    followCutBurst: 2000,         // follow = instant burst of cutting around your flag
    chimeEvery: 100000            // gentle chime every 100,000 blades cut
  };

  // ?grass=N overrides the starting count at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var grassOverride = parseInt(params.get('grass') || '', 10);
  if (grassOverride > 0) SETTINGS.startGrass = grassOverride;

  // ------------------------------------------------------------ state
  var state = {
    meadow: 1,
    startTotal: SETTINGS.startGrass,
    grassLeft: SETTINGS.startGrass,
    phase: 'cutting', // cutting | won
    winLeft: 0,
    totalCut: 0,
    totalRegrown: 0,
    totalGifts: 0,
    totalLikes: 0,
    meadowStartedAt: Date.now(),
    meadowTimeMs: 0,
    flags: {},        // viewer name -> {viewer, x, y}
    flagOrder: [],
    machines: [],     // {type, until, x, dir, speed}
    machineQueue: [], // queued machine types waiting for a slot
    contributions: {},// name -> {viewer, points}
    lastChimeAt: 0,
    flowers: []       // {x, y, color, until} wildflower bursts
  };

  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var bar = TikLive.progressBar('MEADOW');
  var likeBoost = 0; // current like cutting-power units

  var canvas = document.getElementById('gt-canvas');
  var ctx = canvas.getContext('2d');
  var counterEl = document.getElementById('gt-counter');
  var rateEl = document.getElementById('gt-rate');
  var machinesEl = document.getElementById('gt-machines');
  var overlayEl = document.getElementById('gt-overlay');
  document.getElementById('gt-bar').appendChild(bar.root);
  document.getElementById('gt-feed').appendChild(feed.root);

  // ------------------------------------------------------------ meadow art
  // Detailed canvas scene: layered meadow, barn + windmill, gardener hero,
  // driver critters in the machines, ambient wildlife and particles.
  // Presentation only — no game state lives here except visual fx.
  var BLADES = 560;
  var blades = [];
  var clippings = [];
  var fx = [];            // {kind: heart|petal|spark|sprout|smoke, x,y,vx,vy,life,max,size,color,rot}
  var regrowthAt = 0;
  var reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  var trimmerAngle = 0;
  var trimmerX = 540;
  var trimmerDir = 1;
  var gardenerX = 540;
  var clouds = [
    { x: 150, y: 438, s: 1.0, v: 0.22, face: true },
    { x: 560, y: 520, s: 0.75, v: 0.16, face: false },
    { x: 688, y: 452, s: 0.6, v: 0.28, face: false },
    { x: 300, y: 560, s: 0.55, v: 0.13, face: false }
  ];
  var seed = 42;
  function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  for (var i = 0; i < BLADES; i++) {
    blades.push({
      x: 16 + rand() * 1048, y: 640 + rand() * 1160,
      h: 54 + rand() * 118, lean: (rand() - 0.5) * 34,
      sway: rand() * Math.PI * 2, shade: 0.72 + rand() * 0.5,
      seedHead: rand() < 0.16, order: i
    });
  }
  // static set dressing, seeded once so it never flickers
  var daisies = [], clover = [], tufts = [], pollen = [], crowdTrees = [];
  for (i = 0; i < 46; i++) daisies.push({ x: 30 + rand() * 1020, y: 700 + rand() * 1000, s: 0.6 + rand() * 0.9, c: ['#ffffff', '#ffd93d', '#ffb7d5', '#c4b5fd'][i % 4] });
  for (i = 0; i < 60; i++) clover.push({ x: 20 + rand() * 1040, y: 680 + rand() * 1080, s: 0.7 + rand() * 1.1 });
  for (i = 0; i < 26; i++) tufts.push({ x: rand() * 1080, y: 1760 + rand() * 160, s: 1.4 + rand() * 1.6, ph: rand() * 6.28 });
  for (i = 0; i < 34; i++) pollen.push({ x: rand() * 1080, y: 500 + rand() * 1300, s: 2 + rand() * 3.4, ph: rand() * 6.28, v: 6 + rand() * 14 });
  for (i = 0; i < 22; i++) crowdTrees.push({ x: -20 + i * 52 + rand() * 26, y: 648 + rand() * 26, s: 0.55 + rand() * 0.75, pine: rand() < 0.45, hue: rand() });
  var butterflies = [
    { x: 300, y: 980, ph: 0, c1: '#f472b6', c2: '#fbcfe8', cx: 300, cy: 980, r: 130, sp: 0.24 },
    { x: 760, y: 1180, ph: 2.4, c1: '#38bdf8', c2: '#bae6fd', cx: 760, cy: 1180, r: 160, sp: 0.19 }
  ];
  var bunny = { x: -80, dir: 1, hop: 0 };

  // Mow continuous passes. Alternating directions produce a readable cut front.
  function bladePass(blade) {
    var pass = Math.floor((1800 - blade.y) / 132);
    return pass * 1080 + (pass % 2 ? 1080 - blade.x : blade.x);
  }
  var cutOrder = blades.map(function (_, index) { return index; })
    .sort(function (a, b) { return bladePass(blades[a]) - bladePass(blades[b]); });
  var cutRank = new Array(BLADES);
  cutOrder.forEach(function (bladeIdx, rank) { cutRank[bladeIdx] = rank; });

  // ---- tiny drawing helpers
  function circ(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function ell(x, y, rx, ry, fill, rot) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); ctx.fill(); }
  function rr(x, y, w, h, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
  function tri(x1, y1, x2, y2, x3, y3, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill(); }
  function line(x1, y1, x2, y2, w, col) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function shadow(x, y, rx, ry, a) { ell(x, y, rx, ry, 'rgba(20,60,25,' + (a || 0.28) + ')'); }
  function pillText(text, x, y, size, bg, fg) {
    ctx.font = '800 ' + size + 'px system-ui, sans-serif';
    var w = ctx.measureText(text).width + size * 1.1;
    rr(x - w / 2, y - size * 0.78, w, size * 1.56, size * 0.78, bg);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1);
    ctx.textBaseline = 'alphabetic';
    return w;
  }
  function eye(x, y, r, look, happy) {
    if (happy) { ctx.strokeStyle = '#263238'; ctx.lineWidth = r * 0.42; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(x, y + r * 0.4, r * 0.95, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke(); return; }
    circ(x, y, r, '#ffffff');
    circ(x + (look || 0) * r * 0.4, y + r * 0.08, r * 0.58, '#263238');
    circ(x + (look || 0) * r * 0.4 + r * 0.22, y - r * 0.18, r * 0.2, '#ffffff');
  }
  function spawnFx(kind, x, y, n, color) {
    for (var k = 0; k < n; k++) {
      fx.push({
        kind: kind, x: x + (Math.random() - 0.5) * 90, y: y + (Math.random() - 0.5) * 40,
        vx: (Math.random() - 0.5) * 1.6, vy: -1.2 - Math.random() * 2.2,
        life: 1, decay: 0.008 + Math.random() * 0.012,
        size: 13 + Math.random() * 15, color: color || '#f472b6',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.14
      });
    }
    if (fx.length > 260) fx.splice(0, fx.length - 260);
  }
  function drawFx() {
    fx = fx.filter(function (p) { return p.life > 0; });
    fx.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      if (p.kind === 'smoke') { p.vy -= 0.012; p.size += 0.55; }
      if (p.kind === 'petal') { p.vy += 0.03; p.vx += Math.sin(p.rot * 3) * 0.05; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      var s = p.size;
      if (p.kind === 'heart') {
        ctx.fillStyle = p.color; ctx.beginPath();
        ctx.moveTo(0, s * 0.75);
        ctx.bezierCurveTo(-s * 1.15, -s * 0.1, -s * 0.55, -s * 0.95, 0, -s * 0.35);
        ctx.bezierCurveTo(s * 0.55, -s * 0.95, s * 1.15, -s * 0.1, 0, s * 0.75);
        ctx.fill();
        circ(-s * 0.34, -s * 0.34, s * 0.16, 'rgba(255,255,255,.75)');
      } else if (p.kind === 'petal') {
        ell(0, 0, s * 0.62, s * 0.34, p.color);
        ell(0, 0, s * 0.34, s * 0.17, 'rgba(255,255,255,.55)');
      } else if (p.kind === 'spark') {
        ctx.fillStyle = p.color; ctx.beginPath();
        for (var q = 0; q < 8; q++) {
          var a = q * Math.PI / 4, rad = q % 2 ? s * 0.34 : s;
          if (q === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath(); ctx.fill();
      } else if (p.kind === 'sprout') {
        line(0, s * 0.7, 0, -s * 0.1, 4.5, '#2f9e44');
        ell(-s * 0.42, -s * 0.42, s * 0.5, s * 0.26, '#51cf66', -0.6);
        ell(s * 0.42, -s * 0.42, s * 0.5, s * 0.26, '#69db7c', 0.6);
      } else if (p.kind === 'smoke') {
        circ(0, 0, s, 'rgba(240,244,248,.55)');
        circ(s * 0.5, s * 0.25, s * 0.65, 'rgba(226,232,240,.45)');
      }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
  }

  // ---- scenery pieces
  function drawSun(t) {
    var x = 912, y = 404;
    ctx.save(); ctx.translate(x, y);
    ctx.rotate(reducedMotion.matches ? 0 : t * 0.05);
    ctx.fillStyle = 'rgba(255,214,64,.5)';
    for (var k = 0; k < 12; k++) {
      ctx.rotate(Math.PI / 6);
      tri(58, -13, 58, 13, 96, 0, 'rgba(255,214,64,.55)');
    }
    ctx.restore();
    circ(x, y, 62, '#ffd93d');
    circ(x, y, 54, '#ffe873');
    eye(x - 19, y - 6, 7.5, 0, false); eye(x + 19, y - 6, 7.5, 0, false);
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y + 6, 20, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    ell(x - 34, y + 12, 10, 6.5, 'rgba(244,114,182,.55)');
    ell(x + 34, y + 12, 10, 6.5, 'rgba(244,114,182,.55)');
  }
  function drawCloud(cl, t) {
    var x = cl.x, y = cl.y + (reducedMotion.matches ? 0 : Math.sin(t * 0.5 + cl.s * 9) * 5), s = cl.s;
    ell(x, y + 14 * s, 92 * s, 30 * s, 'rgba(190,225,250,.85)');
    circ(x - 58 * s, y + 6 * s, 40 * s, '#ffffff');
    circ(x - 8 * s, y - 22 * s, 54 * s, '#ffffff');
    circ(x + 52 * s, y + 2 * s, 44 * s, '#ffffff');
    ell(x, y + 18 * s, 96 * s, 30 * s, '#ffffff');
    if (cl.face) {
      eye(x - 20 * s, y - 4 * s, 6.5 * s, 0, false); eye(x + 20 * s, y - 4 * s, 6.5 * s, 0, false);
      ctx.strokeStyle = '#5b7a99'; ctx.lineWidth = 4 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, y + 2 * s, 15 * s, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
      ell(x - 38 * s, y + 10 * s, 10 * s, 6 * s, 'rgba(244,114,182,.5)');
      ell(x + 38 * s, y + 10 * s, 10 * s, 6 * s, 'rgba(244,114,182,.5)');
    }
  }
  function drawTree(x, y, s, pine, hue, t) {
    var sway = reducedMotion.matches ? 0 : Math.sin(t * 0.9 + x * 0.05) * 2.2 * s;
    if (pine) {
      rr(x - 6 * s, y - 34 * s, 12 * s, 38 * s, 4 * s, '#7a4a21');
      var greens = ['#1e7a46', '#27955a', '#34b06b'];
      for (var k = 0; k < 3; k++) {
        var w = (58 - k * 13) * s, top = y - (150 - k * 42) * s, bot = y - (38 + k * 40) * s;
        tri(x + sway * (k + 1) * 0.5 - w, bot, x + sway * (k + 1) * 0.5 + w, bot, x + sway * (k + 1), top, greens[k]);
      }
    } else {
      ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 13 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 4 * s, y - 52 * s, x + sway, y - 92 * s); ctx.stroke();
      line(x + 2 * s, y - 58 * s, x - 34 * s + sway, y - 96 * s, 8 * s, '#7a4a21');
      line(x + 3 * s, y - 66 * s, x + 38 * s + sway, y - 104 * s, 8 * s, '#7a4a21');
      var base = hue < 0.5 ? '#2f9e44' : '#40a355';
      circ(x - 44 * s + sway, y - 108 * s, 40 * s, base);
      circ(x + 44 * s + sway, y - 112 * s, 42 * s, base);
      circ(x + sway, y - 148 * s, 52 * s, hue < 0.5 ? '#37b24d' : '#4cb963');
      circ(x - 18 * s + sway, y - 160 * s, 30 * s, 'rgba(255,255,255,.16)');
      // apples
      [[-40, -118], [26, -140], [52, -96], [-8, -104]].forEach(function (p) {
        circ(x + p[0] * s + sway, y + p[1] * s, 7 * s, '#e03131');
        circ(x + p[0] * s + sway - 2 * s, y + p[1] * s - 2 * s, 2.4 * s, 'rgba(255,255,255,.8)');
      });
    }
  }
  function drawBarn(t) {
    var x = 128, y = 712; // base center
    shadow(x + 10, y + 6, 150, 20, 0.22);
    // silo
    rr(x + 118, y - 196, 58, 196, 8, '#cbd5e1');
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath(); ctx.arc(x + 147, y - 196, 29, Math.PI, 0); ctx.fill();
    line(x + 118, y - 140, x + 176, y - 140, 5, 'rgba(100,116,139,.6)');
    line(x + 118, y - 84, x + 176, y - 84, 5, 'rgba(100,116,139,.6)');
    circ(x + 147, y - 232, 7, '#e03131');
    // barn body
    rr(x - 105, y - 148, 210, 148, 6, '#c92a2a');
    for (var k = 0; k < 7; k++) line(x - 105 + k * 35, y - 146, x - 105 + k * 35, y - 2, 4, 'rgba(120,20,20,.45)');
    // gambrel roof
    ctx.fillStyle = '#7a4a21'; ctx.beginPath();
    ctx.moveTo(x - 122, y - 140); ctx.lineTo(x - 78, y - 196); ctx.lineTo(x - 40, y - 222);
    ctx.lineTo(x + 40, y - 222); ctx.lineTo(x + 78, y - 196); ctx.lineTo(x + 122, y - 140);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#96622f'; ctx.beginPath();
    ctx.moveTo(x - 78, y - 196); ctx.lineTo(x - 40, y - 222); ctx.lineTo(x + 40, y - 222); ctx.lineTo(x + 78, y - 196);
    ctx.lineTo(x + 60, y - 196); ctx.lineTo(x + 30, y - 210); ctx.lineTo(x - 30, y - 210); ctx.lineTo(x - 60, y - 196);
    ctx.closePath(); ctx.fill();
    // loft window + weather vane
    rr(x - 24, y - 196, 48, 44, 6, '#fff7e6');
    line(x, y - 196, x, y - 152, 5, '#c92a2a'); line(x - 24, y - 174, x + 24, y - 174, 5, '#c92a2a');
    line(x, y - 222, x, y - 252, 5, '#5b3a17');
    var va = reducedMotion.matches ? 0.4 : Math.sin(t * 0.7) * 0.5;
    ctx.save(); ctx.translate(x, y - 254); ctx.rotate(va);
    tri(26, 0, 6, -8, 6, 8, '#f59f00'); rr(-30, -3, 36, 6, 3, '#f59f00');
    ctx.restore();
    // big doors with X brace
    rr(x - 58, y - 104, 116, 104, 5, '#a61e1e');
    ctx.strokeStyle = '#fff7e6'; ctx.lineWidth = 8;
    ctx.strokeRect(x - 54, y - 100, 108, 100);
    line(x, y - 100, x, y, 7, '#fff7e6');
    line(x - 54, y - 100, x, y, 6, '#fff7e6'); line(x + 54, y - 100, x, y, 6, '#fff7e6');
    line(x - 54, y, x, y - 100, 6, '#fff7e6'); line(x + 54, y, x, y - 100, 6, '#fff7e6');
    // side windows
    [-84, 84].forEach(function (dx) {
      rr(x + dx - 17, y - 118, 34, 38, 5, '#ffe9a8');
      line(x + dx, y - 118, x + dx, y - 80, 4, '#7a4a21'); line(x + dx - 17, y - 99, x + dx + 17, y - 99, 4, '#7a4a21');
    });
  }
  function drawWindmill(t) {
    var x = 952, y = 724;
    shadow(x, y + 4, 66, 13, 0.2);
    line(x - 34, y, x - 8, y - 168, 9, '#8a5a2b');
    line(x + 34, y, x + 8, y - 168, 9, '#8a5a2b');
    line(x - 26, y - 56, x + 26, y - 56, 6, '#a06a33');
    line(x - 18, y - 112, x + 18, y - 112, 6, '#a06a33');
    line(x - 26, y - 56, x + 18, y - 112, 5, '#a06a33');
    line(x + 26, y - 56, x - 18, y - 112, 5, '#a06a33');
    var hubY = y - 196;
    ctx.save(); ctx.translate(x, hubY);
    ctx.rotate(reducedMotion.matches ? 0.4 : t * 0.55);
    for (var k = 0; k < 8; k++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = k % 2 ? '#e7f5ff' : '#ffd8a8';
      ctx.beginPath(); ctx.moveTo(6, -9); ctx.lineTo(74, -17); ctx.lineTo(74, 7); ctx.lineTo(6, 9); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,20,.5)'; ctx.lineWidth = 2.5; ctx.stroke();
    }
    ctx.restore();
    circ(x, hubY, 13, '#e8590c'); circ(x, hubY, 6, '#fff3e0');
    tri(x + 10, hubY + 4, x + 58, hubY - 14, x + 58, hubY + 22, '#c92a2a');
  }
  function drawFence() {
    ctx.strokeStyle = 'rgba(255,250,235,.92)'; ctx.lineCap = 'round';
    for (var x = -10; x < 1100; x += 86) {
      if (x > 0 && x < 300) continue; // barn gap
      rr(x, 694, 11, 52, 4, '#fffaf0');
      tri(x - 2, 694, x + 13, 694, x + 5.5, 680, '#fffaf0');
    }
    line(-10, 712, 1080, 712, 7, 'rgba(255,250,235,.85)');
    line(-10, 736, 1080, 736, 7, 'rgba(255,250,235,.7)');
  }
  function drawHayBale(x, y, s) {
    shadow(x, y + 26 * s, 52 * s, 12 * s, 0.2);
    circ(x, y, 42 * s, '#f2c94c');
    circ(x, y, 33 * s, '#f7d774');
    circ(x, y, 23 * s, '#f2c94c');
    circ(x, y, 13 * s, '#f9e29c');
    ctx.strokeStyle = 'rgba(180,130,30,.55)'; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.arc(x, y, 38 * s, 0.4, 2.4); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 27 * s, 2.8, 5.2); ctx.stroke();
  }
  function drawFlowerHead(x, y, s, color, petals) {
    for (var k = 0; k < (petals || 6); k++) {
      var a = k / (petals || 6) * Math.PI * 2;
      ell(x + Math.cos(a) * 11 * s, y + Math.sin(a) * 11 * s, 10 * s, 6.4 * s, color, a);
    }
    circ(x, y, 7 * s, '#ffd93d');
    circ(x - 2 * s, y - 2 * s, 2.6 * s, '#fff3bf');
  }
  function drawButterfly(b, t) {
    if (!reducedMotion.matches) {
      b.x = b.cx + Math.cos(t * b.sp + b.ph) * b.r;
      b.y = b.cy + Math.sin(t * b.sp * 1.7 + b.ph) * 56 + Math.sin(t * 3.1 + b.ph) * 9;
    }
    var flap = reducedMotion.matches ? 0.5 : Math.abs(Math.sin(t * 11 + b.ph));
    ctx.save(); ctx.translate(b.x, b.y);
    ctx.rotate(Math.cos(t * b.sp + b.ph) * 0.35);
    ell(-13, -6, 15 * (0.35 + flap * 0.65), 10, b.c1, -0.55);
    ell(13, -6, 15 * (0.35 + flap * 0.65), 10, b.c1, 0.55);
    ell(-10, 7, 11 * (0.35 + flap * 0.65), 8, b.c2, 0.5);
    ell(10, 7, 11 * (0.35 + flap * 0.65), 8, b.c2, -0.5);
    ell(0, 0, 4.6, 13, '#3b2f4a');
    circ(0, -14, 5.4, '#3b2f4a');
    line(-2, -18, -9, -27, 2.4, '#3b2f4a'); line(2, -18, 9, -27, 2.4, '#3b2f4a');
    circ(-9, -27, 2.8, b.c1); circ(9, -27, 2.8, b.c1);
    ctx.restore();
  }
  function drawBunny(t) {
    if (!reducedMotion.matches) {
      bunny.hop += 0.055;
      bunny.x += bunny.dir * 2.1;
      if (bunny.x > 1180) { bunny.dir = -1; }
      if (bunny.x < -100) { bunny.dir = 1; }
    }
    var hopY = Math.abs(Math.sin(bunny.hop)) * 34;
    var x = bunny.x, y = 1468 - hopY, d = bunny.dir;
    shadow(x, 1476, 46 - hopY * 0.3, 10, 0.22);
    ctx.save(); ctx.translate(x, y); ctx.scale(d, 1);
    ctx.rotate(-hopY * 0.004);
    ell(-34, -26, 15, 15, '#ffffff');                       // tail
    ell(0, -30, 46, 33, '#f1f3f5');                          // body
    ell(4, -20, 32, 22, '#ffffff');                          // belly
    ell(-26, -4, 20, 10, '#e9ecef');                         // back foot
    ell(30, -4, 17, 9, '#e9ecef');                           // front foot
    circ(38, -58, 27, '#f8f9fa');                            // head
    var flop = Math.sin(bunny.hop * 2) * 0.16;
    ctx.save(); ctx.translate(28, -80); ctx.rotate(-0.24 + flop);
    ell(0, -30, 10, 34, '#f1f3f5'); ell(0, -30, 5, 25, '#ffb7d5'); ctx.restore();
    ctx.save(); ctx.translate(46, -80); ctx.rotate(0.14 - flop);
    ell(0, -32, 10, 36, '#f8f9fa'); ell(0, -32, 5, 26, '#ffc9dd'); ctx.restore();
    eye(46, -62, 6, 0.6, false);
    ell(63, -50, 5.5, 4, '#f783ac');                         // nose
    ctx.strokeStyle = '#868e96'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(56, -44, 7, 0.2, 1.7); ctx.stroke();
    ell(48, -46, 8, 5.4, 'rgba(244,114,182,.5)');
    ctx.restore();
  }

  // ---- machines with drivers
  function drawWheel(x, y, r, rot, hub) {
    ctx.save(); ctx.translate(x, y);
    circ(0, 0, r, '#212b33');
    ctx.rotate(rot);
    ctx.fillStyle = '#141c22';
    for (var k = 0; k < 10; k++) {
      ctx.rotate(Math.PI / 5);
      rr(-r * 0.16, -r * 1.02, r * 0.32, r * 0.3, r * 0.08, '#141c22');
    }
    circ(0, 0, r * 0.58, hub);
    circ(0, 0, r * 0.3, '#f8f9fa');
    for (k = 0; k < 5; k++) {
      var a = k / 5 * Math.PI * 2;
      circ(Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44, r * 0.09, '#495057');
    }
    circ(0, 0, r * 0.13, '#343a40');
    ctx.restore();
  }
  function drawDriver(x, y, s, kind, t, excited) {
    // little critter driver: cat in the tractor, frog on the mower
    var bob = reducedMotion.matches ? 0 : Math.sin(t * 9 + x) * 2.4 * s;
    ctx.save(); ctx.translate(x, y + bob); ctx.scale(s, s);
    if (kind === 'cat') {
      tri(-26, -34, -30, -66, -6, -46, '#f59f00');
      tri(26, -34, 30, -66, 6, -46, '#f59f00');
      tri(-23, -42, -25, -59, -11, -46, '#ffc9dd');
      tri(23, -42, 25, -59, 11, -46, '#ffc9dd');
      circ(0, -22, 34, '#fab005');
      ell(0, -8, 20, 14, '#fff4d6');
      line(-30, -14, -48, -18, 3, '#e8e0cc'); line(-30, -8, -48, -6, 3, '#e8e0cc');
      line(30, -14, 48, -18, 3, '#e8e0cc'); line(30, -8, 48, -6, 3, '#e8e0cc');
      eye(-13, -28, 6.4, 0.7, excited); eye(13, -28, 6.4, 0.7, excited);
      tri(-5, -16, 5, -16, 0, -9, '#f783ac');
      ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-6, -8, 6.5, 0.3, 2.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(6, -8, 6.5, 0.7, 2.8); ctx.stroke();
      ell(-24, -14, 8, 5.4, 'rgba(244,114,182,.55)'); ell(24, -14, 8, 5.4, 'rgba(244,114,182,.55)');
      // cap
      ctx.fillStyle = '#1971c2'; ctx.beginPath(); ctx.arc(0, -40, 30, Math.PI, 0); ctx.fill();
      ell(16, -40, 30, 7.5, '#155a9e');
      circ(0, -68, 6, '#ffd93d');
    } else {
      circ(-19, -52, 13, '#51cf66'); circ(19, -52, 13, '#51cf66');
      circ(-19, -54, 9.4, '#ffffff'); circ(19, -54, 9.4, '#ffffff');
      circ(-17, -54, 4.8, '#212529'); circ(21, -54, 4.8, '#212529');
      circ(-15.6, -56, 1.8, '#fff'); circ(22.4, -56, 1.8, '#fff');
      ell(0, -22, 36, 30, '#69db7c');
      ell(0, -8, 24, 16, '#e6fcf5');
      ctx.strokeStyle = '#1e7a46'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, -24, 22, Math.PI * 0.22, Math.PI * 0.78); ctx.stroke();
      ell(-28, -20, 9, 6, 'rgba(244,114,182,.6)'); ell(28, -20, 9, 6, 'rgba(244,114,182,.6)');
      // straw hat
      ell(0, -46, 40, 9, '#f2c94c');
      ctx.fillStyle = '#e8b93e'; ctx.beginPath(); ctx.arc(0, -46, 23, Math.PI, 0); ctx.fill();
      rr(-23, -52, 46, 8, 4, '#e8590c');
    }
    ctx.restore();
  }
  function drawMachine(m, t) {
    var large = m.type === 'tractor';
    var y = m.lane;
    var born = m.born ? Math.min(1, (Date.now() - m.born) / 550) : 1;
    var pop = 1 + Math.sin(born * Math.PI) * 0.16 * (1 - born);
    var bounce = reducedMotion.matches ? 0 : Math.abs(Math.sin(t * 7 + m.x * 0.02)) * 3.4;
    // clipping spray behind the machine
    if (!reducedMotion.matches && Math.random() < 0.75) {
      clippings.push({ x: m.x - m.dir * (large ? 150 : 118), y: y + 34, vx: -m.dir * (1.6 + Math.random() * 2.6), vy: -2.4 - Math.random() * 2.6, life: 1, rot: Math.random() * 6.28 });
    }
    if (large && !reducedMotion.matches && Math.random() < 0.3) {
      fx.push({ kind: 'smoke', x: m.x + m.dir * 62, y: y - 168, vx: -m.dir * 0.7, vy: -1.5, life: 0.85, decay: 0.016, size: 11, rot: 0, vr: 0, color: '#fff' });
    }
    var drawX = Math.max(178, Math.min(902, m.x));
    shadow(drawX, y + 62, large ? 168 : 132, 22, 0.3);
    ctx.save();
    ctx.translate(drawX, y - bounce);
    ctx.scale(m.dir * pop * 1.18, pop * 1.18);
    if (large) {
      // rear fender + body
      ctx.fillStyle = '#c92a2a';
      ctx.beginPath(); ctx.arc(-72, 8, 62, Math.PI * 0.95, Math.PI * 2.02); ctx.lineTo(-10, 8); ctx.closePath(); ctx.fill();
      rr(-118, -34, 226, 52, 13, '#e03131');
      rr(-118, -34, 226, 17, 8, '#f04b4b');
      // hood + grille + headlights
      rr(38, -72, 84, 44, 11, '#e03131');
      rr(38, -72, 84, 14, 7, '#f04b4b');
      rr(104, -64, 20, 40, 6, '#343a40');
      for (var g = 0; g < 4; g++) line(108, -56 + g * 10, 120, -56 + g * 10, 3.6, '#868e96');
      circ(96, -52, 10.5, '#ffe873'); circ(96, -52, 6.4, '#fff9db');
      ell(140, -46, 26, 9, 'rgba(255,240,160,.4)');
      // exhaust stack
      rr(52, -138, 13, 70, 5, '#495057');
      rr(48, -146, 21, 13, 5, '#343a40');
      // cab with glass + driver
      rr(-96, -148, 118, 118, 16, '#a61e1e');
      rr(-86, -138, 98, 88, 12, '#bfe9ff');
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath(); ctx.moveTo(-78, -50); ctx.lineTo(-38, -138); ctx.lineTo(-14, -138); ctx.lineTo(-54, -50); ctx.closePath(); ctx.fill();
      drawDriver(-37, -58, 0.92, 'cat', t, likeBoost > 4);
      // steering wheel
      ctx.strokeStyle = '#343a40'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(2, -66, 17, 0, Math.PI * 2); ctx.stroke();
      line(2, -66, -12, -46, 5.5, '#343a40');
      rr(-104, -162, 134, 20, 9, '#7a1616');           // cab roof
      circ(-37, -172, 8.5, '#ffd93d');                  // beacon
      if (!reducedMotion.matches && Math.sin(t * 6) > 0.2) circ(-37, -172, 17, 'rgba(255,217,61,.35)');
      // step + fuel tank
      rr(-16, 16, 52, 12, 5, '#495057');
      rr(-8, -22, 44, 30, 12, '#868e96');
      drawWheel(-72, 16, 54, m.x / 54, '#f59f00');
      drawWheel(76, 30, 34, m.x / 34, '#f59f00');
    } else {
      // ride-on mower: grass bag, seat, driver frog, deck
      rr(-128, -76, 58, 74, 15, '#2b8a3e');
      rr(-128, -76, 58, 20, 10, '#37b24d');
      ctx.strokeStyle = 'rgba(20,80,35,.55)'; ctx.lineWidth = 4;
      for (g = 0; g < 3; g++) line(-120, -44 + g * 16, -78, -44 + g * 16, 4, 'rgba(20,80,35,.5)');
      rr(-96, -18, 196, 40, 15, '#2f9e44');
      rr(-96, -18, 196, 14, 7, '#40c057');
      // hood
      rr(48, -58, 66, 46, 13, '#37b24d');
      rr(48, -58, 66, 13, 6, '#51cf66');
      circ(104, -38, 9.5, '#ffe873'); circ(104, -38, 5.6, '#fff9db');
      ell(132, -33, 22, 8, 'rgba(255,240,160,.4)');
      rr(96, -24, 20, 18, 5, '#1e7a46');
      // seat + backrest
      rr(-72, -92, 20, 62, 9, '#343a40');
      rr(-76, -38, 62, 20, 9, '#495057');
      drawDriver(-34, -40, 0.88, 'frog', t, likeBoost > 4);
      // frog arms to wheel
      line(-16, -52, 22, -62, 11, '#51cf66');
      ctx.strokeStyle = '#343a40'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.ellipse(30, -66, 15, 17, 0.5, 0, Math.PI * 2); ctx.stroke();
      line(30, -58, 44, -26, 6, '#495057');
      // cutting deck + blade hint
      ell(6, 34, 86, 21, '#1e7a46');
      ell(6, 29, 86, 19, '#2b8a3e');
      ctx.save(); ctx.translate(6, 38); ctx.rotate(reducedMotion.matches ? 0 : t * 22);
      rr(-52, -4, 104, 8, 4, 'rgba(233,236,239,.85)');
      ctx.restore();
      drawWheel(-62, 22, 36, m.x / 36, '#ffd93d');
      drawWheel(72, 28, 27, m.x / 27, '#ffd93d');
    }
    ctx.restore();
    pillText((large ? '🚜 ' : '🌿 ') + m.viewer.name.slice(0, 16), drawX, y - (large ? 228 : 196), 27, 'rgba(20,60,35,.82)', '#ffffff');
  }

  // ---- flags
  function drawFlag(f, name, t) {
    var born = f.born ? Math.min(1, (Date.now() - f.born) / 480) : 1;
    var pop = born < 1 ? 1 + Math.sin(born * Math.PI) * 0.35 : 1;
    var depth = 0.72 + Math.max(0, (f.y - 700)) / 950 * 0.55;
    var s = depth * pop;
    shadow(f.x + 6 * s, f.y + 4, 30 * s, 8 * s, 0.25);
    ctx.save(); ctx.translate(f.x, f.y); ctx.scale(s, s);
    line(0, 0, 0, -96, 7, '#8a5a2b');
    circ(0, -102, 8, '#ffd93d'); circ(-2.4, -104.4, 2.8, '#fff3bf');
    // waving pennant
    var w1 = reducedMotion.matches ? 0 : Math.sin(t * 6 + f.x) * 7;
    var w2 = reducedMotion.matches ? 0 : Math.sin(t * 6 + f.x + 1.4) * 10;
    ctx.fillStyle = '#e03131'; ctx.beginPath();
    ctx.moveTo(2, -98);
    ctx.quadraticCurveTo(34, -96 + w1, 66, -84 + w2);
    ctx.quadraticCurveTo(34, -76 + w1, 2, -66);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f04b4b'; ctx.beginPath();
    ctx.moveTo(2, -98);
    ctx.quadraticCurveTo(34, -96 + w1, 66, -84 + w2);
    ctx.quadraticCurveTo(34, -88 + w1, 2, -82);
    ctx.closePath(); ctx.fill();
    circ(16, -84 + w1 * 0.4, 6.4, '#ffffff');
    // name pill with avatar initial
    var label = name.slice(0, 12);
    ctx.font = '800 25px system-ui, sans-serif';
    var w = ctx.measureText(label).width + 62;
    rr(8, -58, w, 42, 21, 'rgba(20,60,35,.85)');
    circ(31, -37, 16, '#1971c2');
    circ(31, -37, 16, 'rgba(255,255,255,0)');
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(31, -37, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 21px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((name.trim().charAt(0) || '?').toUpperCase(), 31, -36);
    ctx.font = '800 25px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(label, 56, -36);
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  // ---- gardener hero with the trimmer
  function drawGardener(t, speed) {
    var moving = Math.abs(trimmerX - gardenerX) > 6;
    gardenerX += (trimmerX - gardenerX) * 0.045;
    var gx = gardenerX, dir = trimmerDir;
    var bob = reducedMotion.matches ? 0 : Math.abs(Math.sin(t * (4 + Math.min(7, speed / 900)))) * (moving ? 9 : 4);
    var feet = 1578 - bob;
    var excited = likeBoost > 3 || speed > 6000;
    var headX = gx + dir * 168, headY = 1596;
    shadow(gx + dir * 40, 1602, 190, 30, 0.32);
    // cut strip glow + spinning line disc
    ell(headX, headY + 8, 150, 30, 'rgba(190,242,100,.30)');
    ctx.save(); ctx.translate(headX, headY);
    circ(0, 0, 96, 'rgba(255,255,255,.13)');
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 5;
    for (var k = 0; k < 3; k++) {
      ctx.beginPath(); ctx.arc(0, 0, 88 - k * 13, trimmerAngle + k * 2.1, trimmerAngle + k * 2.1 + 2.2); ctx.stroke();
    }
    ctx.restore();
    // legs (shuffle while sweeping)
    var step = reducedMotion.matches ? 0 : Math.sin(t * (5 + Math.min(8, speed / 800))) * (moving ? 26 : 7);
    [[-42, step], [42, -step]].forEach(function (leg) {
      var lx = gx + leg[0], fx2 = gx + leg[0] + leg[1];
      line(lx, feet - 128, fx2, feet - 26, 44, '#2f5aa8');           // overall leg
      line(lx, feet - 128, fx2, feet - 26, 44, 'rgba(0,0,0,0)');
      rr(fx2 - 30, feet - 34, 66, 30, 12, '#5b3a17');                  // boot
      rr(fx2 - 30, feet - 34, 66, 11, 5, '#7a4a21');
      rr(fx2 - 30, feet - 10, 66, 9, 4, '#3d2710');                    // sole
    });
    // torso: plaid shirt + overalls bib
    rr(gx - 84, feet - 308, 168, 196, 42, '#e03131');
    ctx.save();
    ctx.beginPath(); ctx.roundRect(gx - 84, feet - 308, 168, 196, 42); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 9;
    for (k = -3; k < 4; k++) { line(gx + k * 42, feet - 312, gx + k * 42, feet - 108, 9, 'rgba(255,255,255,.30)'); }
    for (k = 0; k < 5; k++) { line(gx - 88, feet - 292 + k * 42, gx + 88, feet - 292 + k * 42, 9, 'rgba(120,10,10,.35)'); }
    ctx.restore();
    rr(gx - 62, feet - 252, 124, 140, 20, '#2f5aa8');                  // bib
    rr(gx - 62, feet - 252, 124, 140, 20, 'rgba(255,255,255,0)');
    ctx.strokeStyle = '#f2c94c'; ctx.lineWidth = 4; ctx.setLineDash([9, 7]);
    ctx.strokeRect(gx - 50, feet - 240, 100, 116); ctx.setLineDash([]);
    rr(gx - 34, feet - 196, 68, 58, 10, '#274b8c');                    // pocket
    drawFlowerHead(gx, feet - 172, 0.85, '#ffb7d5', 5);                // flower in pocket
    circ(gx - 52, feet - 258, 10, '#ffd93d'); circ(gx + 52, feet - 258, 10, '#ffd93d'); // buttons
    line(gx - 52, feet - 262, gx - 66, feet - 306, 17, '#2f5aa8');      // straps
    line(gx + 52, feet - 262, gx + 66, feet - 306, 17, '#2f5aa8');
    // arms reaching to the shaft
    var grip1x = gx + dir * 84, grip1y = feet - 224;
    var grip2x = gx + dir * 128, grip2y = feet - 146;
    line(gx - dir * 72, feet - 282, gx - dir * 104, feet - 202, 40, '#c92a2a'); // back arm sleeve
    line(gx - dir * 104, feet - 202, gx - dir * 30, feet - 238, 29, '#f2b183'); // forearm up to grip
    line(gx - dir * 30, feet - 238, grip1x, grip1y, 29, '#f2b183');
    line(gx + dir * 72, feet - 282, gx + dir * 112, feet - 200, 40, '#e03131');
    line(gx + dir * 112, feet - 200, grip2x, grip2y, 29, '#f7c49b');
    // trimmer shaft + motor + guard head
    line(grip1x - dir * 34, grip1y - 30, headX, headY - 16, 17, '#495057');
    line(grip1x - dir * 34, grip1y - 30, headX, headY - 16, 7, '#868e96');
    rr(grip1x - dir * 62 - 24, grip1y - 62, 52, 42, 13, '#e8590c');    // motor
    rr(grip1x - dir * 62 - 24, grip1y - 62, 52, 14, 7, '#fd7e14');
    circ(grip1x, grip1y, 19, '#f2b183');                               // hands
    circ(grip2x, grip2y, 19, '#f7c49b');
    ctx.save(); ctx.translate(headX, headY);
    ctx.fillStyle = '#e8590c';
    ctx.beginPath(); ctx.arc(0, 6, 58, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fd7e14';
    ctx.beginPath(); ctx.arc(0, 6, 58, Math.PI, Math.PI * 1.55); ctx.lineTo(0, 6); ctx.closePath(); ctx.fill();
    circ(0, -8, 21, '#343a40'); circ(0, -8, 11, '#ffd93d');
    ctx.restore();
    // continuous clipping spray from the head
    if (!reducedMotion.matches && TikLive.isConnected() && Math.random() < 0.9) {
      clippings.push({ x: headX + (Math.random() - 0.5) * 70, y: headY - 6, vx: (Math.random() - 0.5) * 5 - dir * 1.4, vy: -2.6 - Math.random() * 3.4, life: 1, rot: Math.random() * 6.28 });
    }
    // head
    var hy = feet - 386, hx = gx + dir * 8;
    circ(hx - 76, hy + 8, 19, '#f2b183'); circ(hx + 76, hy + 8, 19, '#f2b183'); // ears
    circ(hx, hy, 80, '#f7c49b');
    ell(hx, hy + 34, 58, 42, '#fbd3ac');
    // hair tufts under the hat
    circ(hx - 62, hy - 34, 24, '#6b4226'); circ(hx + 62, hy - 34, 24, '#6b4226');
    circ(hx - 72, hy - 4, 17, '#6b4226'); circ(hx + 72, hy - 4, 17, '#6b4226');
    // straw hat
    ell(hx, hy - 52, 118, 27, '#f2c94c');
    ell(hx, hy - 58, 118, 24, '#f7d774');
    ctx.fillStyle = '#e8b93e';
    ctx.beginPath(); ctx.arc(hx, hy - 54, 64, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(hx, hy - 54, 64, Math.PI, 0); ctx.closePath(); ctx.clip();
    rr(hx - 64, hy - 82, 128, 26, 6, '#2f9e44');
    drawFlowerHead(hx + 44, hy - 72, 0.8, '#ffffff', 6);
    ctx.restore();
    // face
    var blink = !reducedMotion.matches && (t % 3.7) > 3.55;
    if (blink) {
      line(hx - 42, hy + 2, hx - 18, hy + 2, 6, '#263238');
      line(hx + 18, hy + 2, hx + 42, hy + 2, 6, '#263238');
    } else {
      eye(hx - 30, hy, 13.5, dir * 0.8, excited && likeBoost > 8);
      eye(hx + 30, hy, 13.5, dir * 0.8, excited && likeBoost > 8);
    }
    ctx.strokeStyle = '#6b4226'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(hx - 30, hy - 20, 15, Math.PI * 1.15, Math.PI * 1.8); ctx.stroke();
    ctx.beginPath(); ctx.arc(hx + 30, hy - 20, 15, Math.PI * 1.2, Math.PI * 1.85); ctx.stroke();
    ell(hx + dir * 4, hy + 20, 9, 12, '#eda06f');                       // nose
    ell(hx - 52, hy + 28, 17, 11, 'rgba(244,114,182,.6)');
    ell(hx + 52, hy + 28, 17, 11, 'rgba(244,114,182,.6)');
    if (excited) {
      ell(hx, hy + 46, 19, 15, '#8a3b2e');                              // open grin
      ell(hx, hy + 54, 12, 7, '#f783ac');
      rr(hx - 16, hy + 34, 32, 10, 4, '#ffffff');
    } else {
      ctx.strokeStyle = '#8a4b2a'; ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.arc(hx, hy + 34, 24, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    }
    if (speed > 9000 && !reducedMotion.matches) {                       // sweat drop at full tilt
      var sw = (t * 1.6) % 1;
      ctx.save(); ctx.translate(hx + 88, hy - 30 + sw * 60); ctx.globalAlpha = 1 - sw;
      ctx.fillStyle = '#74c0fc'; ctx.beginPath();
      ctx.moveTo(0, -13); ctx.quadraticCurveTo(10, 4, 0, 11); ctx.quadraticCurveTo(-10, 4, 0, -13); ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
    }
  }

  function draw(now) {
    var t = now / 1000;
    var speed = currentRate();
    // sky
    var sky = ctx.createLinearGradient(0, 0, 0, 760);
    sky.addColorStop(0, '#4dabf7'); sky.addColorStop(0.5, '#8fd3ff'); sky.addColorStop(1, '#e3f7d8');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 1080, 1920);
    drawSun(t);
    clouds.forEach(function (cl) {
      if (!reducedMotion.matches) { cl.x += cl.v; if (cl.x > 1260) cl.x = -200; }
      drawCloud(cl, t);
    });
    // birds
    if (!reducedMotion.matches) {
      for (var bd = 0; bd < 3; bd++) {
        var bx = ((t * 34 + bd * 340) % 1300) - 110;
        var by = 512 + bd * 34 + Math.sin(t * 1.4 + bd * 2) * 12;
        var flap = Math.sin(t * 9 + bd * 2.2) * 9;
        ctx.strokeStyle = 'rgba(38,60,90,.8)'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx - 17, by + flap); ctx.quadraticCurveTo(bx - 6, by - 7, bx, by);
        ctx.quadraticCurveTo(bx + 6, by - 7, bx + 17, by + flap);
        ctx.stroke();
      }
    }
    // far mountains with snow caps
    ctx.fillStyle = '#a5b8e8';
    ctx.beginPath();
    ctx.moveTo(0, 668); ctx.lineTo(150, 540); ctx.lineTo(300, 640); ctx.lineTo(470, 522);
    ctx.lineTo(640, 648); ctx.lineTo(820, 548); ctx.lineTo(980, 640); ctx.lineTo(1080, 584);
    ctx.lineTo(1080, 700); ctx.lineTo(0, 700); ctx.closePath(); ctx.fill();
    [[150, 540], [470, 522], [820, 548]].forEach(function (p) {
      tri(p[0] - 34, p[1] + 40, p[0] + 34, p[1] + 40, p[0], p[1], '#ffffff');
      tri(p[0] - 14, p[1] + 40, p[0] + 6, p[1] + 26, p[0], p[1], '#e7f0ff');
    });
    // rolling hills (two layers)
    ctx.fillStyle = '#7cc95e';
    ctx.beginPath(); ctx.moveTo(0, 672);
    ctx.quadraticCurveTo(300, 586, 580, 652);
    ctx.quadraticCurveTo(860, 714, 1080, 626);
    ctx.lineTo(1080, 760); ctx.lineTo(0, 760); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#67b84b';
    ctx.beginPath(); ctx.moveTo(0, 716);
    ctx.quadraticCurveTo(360, 650, 700, 706);
    ctx.quadraticCurveTo(920, 742, 1080, 700);
    ctx.lineTo(1080, 800); ctx.lineTo(0, 800); ctx.closePath(); ctx.fill();
    // tree line behind the fence
    crowdTrees.forEach(function (tr) { drawTree(tr.x, tr.y + 66, tr.s, tr.pine, tr.hue, t); });
    drawBarn(t);
    drawWindmill(t);
    drawFence();
    // field
    var field = ctx.createLinearGradient(0, 700, 0, 1920);
    field.addColorStop(0, '#74c24e'); field.addColorStop(0.45, '#57a83a'); field.addColorStop(1, '#357a24');
    ctx.fillStyle = field; ctx.fillRect(0, 742, 1080, 1178);
    // winding dirt path from the barn
    ctx.fillStyle = 'rgba(222,196,150,.32)';
    ctx.beginPath();
    ctx.moveTo(150, 742);
    ctx.bezierCurveTo(300, 920, 130, 1080, 260, 1280);
    ctx.bezierCurveTo(360, 1440, 240, 1600, 330, 1920);
    ctx.lineTo(520, 1920);
    ctx.bezierCurveTo(430, 1580, 540, 1420, 430, 1240);
    ctx.bezierCurveTo(320, 1060, 470, 900, 330, 742);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(190,160,110,.35)';
    for (var st = 0; st < 16; st++) {
      var py = 790 + st * 72, px = 300 + Math.sin(st * 1.15) * 95;
      ell(px, py, 15 + st * 1.6, 7 + st * 0.8, 'rgba(190,160,110,.35)');
    }
    drawHayBale(880, 860, 0.92);
    drawHayBale(150, 1010, 0.7);
    // cut swaths follow the counter
    var cutFrac = 1 - (state.grassLeft / state.startTotal);
    var cutCount = Math.floor(cutFrac * BLADES);
    for (var stripe = 0; stripe < 9; stripe++) {
      var cutWidth = Math.max(0, Math.min(1, cutFrac * 9 - stripe)) * 1080;
      var stripeY = 1800 - (stripe + 1) * 132;
      ctx.fillStyle = stripe % 2 ? 'rgba(214,242,164,.30)' : 'rgba(30,70,25,.20)';
      ctx.fillRect(stripe % 2 ? 1080 - cutWidth : 0, stripeY, cutWidth, 132);
    }
    // clover + daisies under the blades
    clover.forEach(function (c) {
      var s = c.s;
      circ(c.x - 6 * s, c.y, 6.4 * s, 'rgba(46,140,70,.8)');
      circ(c.x + 6 * s, c.y, 6.4 * s, 'rgba(46,140,70,.8)');
      circ(c.x, c.y - 6 * s, 6.4 * s, 'rgba(64,170,90,.85)');
    });
    daisies.forEach(function (d) {
      line(d.x, d.y + 16 * d.s, d.x, d.y, 3.4 * d.s, '#2f8f3e');
      drawFlowerHead(d.x, d.y - 4 * d.s, d.s * 0.82, d.c, 6);
    });
    // grass blades
    for (var i = 0; i < BLADES; i++) {
      var b = blades[i];
      var cut = cutRank[i] < cutCount;
      var deep = Math.max(.2, (b.y - 470) / 1360);
      var sway = reducedMotion.matches ? 0 : Math.sin(t * (1.2 + Math.min(3, speed / 4000)) + b.sway) * (cut ? 1 : 9) * deep;
      var h = (cut ? 12 : b.h) * deep;
      var g = Math.round((cut ? 150 : 132) * b.shade), r = Math.round((cut ? 76 : 42) * b.shade);
      ctx.fillStyle = 'rgb(' + r + ',' + g + ',40)';
      var tip = b.x + b.lean * deep + sway;
      var halfWidth = (3 + b.shade * 3.9) * deep;
      ctx.beginPath();
      ctx.moveTo(b.x - halfWidth, b.y);
      ctx.quadraticCurveTo(b.x + sway, b.y - h * .54, tip, b.y - h);
      ctx.quadraticCurveTo(b.x + sway + halfWidth, b.y - h * .48, b.x + halfWidth, b.y);
      ctx.fill();
      if (b.seedHead && !cut) {
        ell(tip, b.y - h - 7 * deep, 5.4 * deep, 12 * deep, '#e9d28a', b.lean * 0.012);
      }
    }
    // regrowth wave
    var age = Math.max(0, Date.now() - regrowthAt);
    if (!reducedMotion.matches && age < 1050) {
      var wave = age / 1050;
      ctx.strokeStyle = 'rgba(220,255,130,' + (1 - wave) * .65 + ')';
      ctx.lineWidth = 12 * (1 - wave) + 2;
      ctx.beginPath(); ctx.ellipse(540, 1370, 60 + wave * 620, 20 + wave * 230, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // wildflowers (share bursts): stem, leaves, petal head, pop-in
    state.flowers.forEach(function (f) {
      var born = f.born ? Math.min(1, (Date.now() - f.born) / 420) : 1;
      var s = (0.8 + Math.max(0, (f.y - 700)) / 900 * 0.7) * (born < 1 ? 1 + Math.sin(born * Math.PI) * 0.45 : 1);
      line(f.x, f.y + 30 * s, f.x, f.y, 5 * s, '#2f8f3e');
      ell(f.x - 13 * s, f.y + 20 * s, 13 * s, 6 * s, '#37b24d', -0.5);
      ell(f.x + 13 * s, f.y + 24 * s, 13 * s, 6 * s, '#40c057', 0.5);
      drawFlowerHead(f.x, f.y - 8 * s, s * 1.25, f.color, 7);
    });
    drawBunny(t);
    // viewer flags
    Object.keys(state.flags).forEach(function (name) { drawFlag(state.flags[name], name, t); });
    // machines
    state.machines.forEach(function (m) { drawMachine(m, t); });
    butterflies.forEach(function (b) { drawButterfly(b, t); });
    // clippings
    clippings = clippings.filter(function (p) { return p.life > 0; });
    clippings.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.24; p.life -= 0.02; p.rot = (p.rot || 0) + 0.18;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = 'rgba(190,242,100,' + Math.max(0, p.life) + ')';
      ctx.fillRect(-7, -2.6, 14, 5.2);
      ctx.fillStyle = 'rgba(120,200,70,' + Math.max(0, p.life) + ')';
      ctx.fillRect(-7, 0.6, 14, 2.6);
      ctx.restore();
    });
    // trimmer sweep drives the gardener
    if (!reducedMotion.matches && TikLive.isConnected()) trimmerX += trimmerDir * (2 + Math.min(18, speed / 600));
    if (trimmerX > 830) trimmerDir = -1;
    if (trimmerX < 250) trimmerDir = 1;
    if (!reducedMotion.matches && TikLive.isConnected()) trimmerAngle += .06 + Math.min(.63, speed / 9000);
    drawGardener(t, speed);
    drawFx();
    // drifting pollen sparkles
    pollen.forEach(function (p) {
      var px = p.x + (reducedMotion.matches ? 0 : Math.sin(t * 0.4 + p.ph) * 26);
      var py = p.y + (reducedMotion.matches ? 0 : Math.cos(t * 0.3 + p.ph) * 18 - ((t * p.v) % 60));
      var tw = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.2 + p.ph * 3));
      circ(px, py, p.s, 'rgba(255,246,180,' + tw + ')');
    });
    // foreground grass tufts framing the bottom
    tufts.forEach(function (tf) {
      var sway = reducedMotion.matches ? 0 : Math.sin(t * 1.5 + tf.ph) * 7;
      for (var bl = -2; bl <= 2; bl++) {
        ctx.fillStyle = bl % 2 ? '#2c7a33' : '#359544';
        ctx.beginPath();
        ctx.moveTo(tf.x + bl * 13 * tf.s - 6 * tf.s, tf.y + 60);
        ctx.quadraticCurveTo(tf.x + bl * 16 * tf.s + sway, tf.y - 30 * tf.s, tf.x + bl * 24 * tf.s + sway * 1.6, tf.y - 78 * tf.s);
        ctx.quadraticCurveTo(tf.x + bl * 16 * tf.s + sway + 7 * tf.s, tf.y - 26 * tf.s, tf.x + bl * 13 * tf.s + 6 * tf.s, tf.y + 60);
        ctx.fill();
      }
    });
    // soft vignette
    var vig = ctx.createRadialGradient(540, 980, 620, 540, 980, 1250);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(10,40,20,.20)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, 1080, 1920);
  }

  // ------------------------------------------------------------ cutting math
  function currentRate() {
    if (state.phase !== 'cutting') return 0;
    var r = SETTINGS.baseCutRate + likeBoost * SETTINGS.likeCutValue;
    state.machines.forEach(function (m) {
      r += m.type === 'tractor' ? SETTINGS.tractorCutRate : SETTINGS.mowerCutRate;
    });
    return r;
  }
  function cutGrass(amount, byViewer, points) {
    if (state.phase !== 'cutting') return;
    var before = state.grassLeft;
    state.grassLeft = Math.max(0, state.grassLeft - amount);
    state.totalCut += before - state.grassLeft;
    if (byViewer && points) {
      var c = state.contributions[byViewer.name] || { viewer: byViewer, points: 0 };
      c.points += points;
      state.contributions[byViewer.name] = c;
    }
    // chime every 100,000 cut
    var crossed = Math.floor(state.totalCut / SETTINGS.chimeEvery) - Math.floor((state.totalCut - (before - state.grassLeft)) / SETTINGS.chimeEvery);
    if (crossed > 0 && Date.now() - state.lastChimeAt > 2000) {
      state.lastChimeAt = Date.now();
      TikLive.audio.beep(1320, 200);
    }
    if (state.grassLeft <= 0) winMeadow();
  }
  function regrow(amount, viewer) {
    if (state.phase !== 'cutting') return false;
    if (!cooldowns.check('regrow', SETTINGS.regrowCooldownMs)) {
      feed.push({ viewer: viewer, text: 'regrow is on cooldown — try again in a bit! 🌱' });
      return false;
    }
    var before = state.grassLeft;
    state.grassLeft = Math.min(state.startTotal, state.grassLeft + amount); // never above the meadow total
    state.totalRegrown += state.grassLeft - before;
    if (state.grassLeft > before) regrowthAt = Date.now();
    feed.push({ viewer: viewer, text: '🌱 REGROWTH WAVE! +' + TikLive.fmtNum(state.grassLeft - before) + ' grass!' });
    for (var i = 0; i < 24; i++) {
      clippings.push({ x: 100 + Math.random() * 880, y: 700 + Math.random() * 600, vx: (Math.random() - 0.5) * 2, vy: -1 - Math.random() * 2, life: 1 });
    }
    for (i = 0; i < 14; i++) spawnFx('sprout', 120 + Math.random() * 840, 900 + Math.random() * 650, 1, '#51cf66');
    TikLive.audio.sad();
    save();
    return true;
  }
  function spawnMachine(type, viewer) {
    if (state.machines.length >= SETTINGS.maxMachines) {
      state.machineQueue.push({ type: type, viewer: viewer });
      feed.push({ viewer: viewer, text: '3 machines already out — your ' + type + ' is queued! 🚜' });
      return;
    }
    var lane = [1100, 1300, 1510].find(function (y) {
      return !state.machines.some(function (machine) { return machine.lane === y; });
    }) || 1650;
    state.machines.push({ type: type, viewer: viewer, lane: lane, born: Date.now(), until: Date.now() + (type === 'tractor' ? SETTINGS.tractorDurationMs : SETTINGS.mowerDurationMs), x: 100, dir: 1, speed: type === 'tractor' ? 3.2 : 2.2 });
    feed.push({ viewer: viewer, text: (type === 'tractor' ? '🚜 TRACTOR' : '🚜 MOWER') + ' rolling in — wide strip cutting!' });
    TikLive.audio.thud();
  }
  function winMeadow() {
    state.phase = 'won';
    state.winLeft = SETTINGS.winScreenSeconds;
    state.meadowTimeMs = Date.now() - state.meadowStartedAt;
    var top = Object.keys(state.contributions).map(function (k) { return state.contributions[k]; })
      .sort(function (a, b) { return b.points - a.points; }).slice(0, 3);
    var mins = Math.floor(state.meadowTimeMs / 60000);
    var secs = Math.floor((state.meadowTimeMs % 60000) / 1000);
    document.getElementById('gt-overlay-sub').textContent =
      'Meadow #' + state.meadow + ' cleared in ' + mins + ':' + String(secs).padStart(2, '0') +
      ' • ' + TikLive.fmtNum(state.totalCut) + ' blades cut';
    document.getElementById('gt-overlay-top').innerHTML = '<div class="gt-ov-head">TOP HELPERS</div>' +
      (top.length ? top.map(function (c, i) {
        return '<div class="gt-ov-row">' + (i + 1) + '. ' + TikLive.avatarHTML(c.viewer, 40) + ' ' +
          TikLive.escapeHtml(c.viewer.name) + ' — ' + TikLive.fmtNum(c.points) + ' pts</div>';
      }).join('') : '<div class="gt-ov-row">The trimmer did it solo this time</div>');
    document.getElementById('gt-overlay-note').textContent = 'Fresh meadow in ' + state.winLeft + 's — next one is bigger!';
    overlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    save();
  }
  function newMeadow() {
    state.meadow++;
    state.startTotal = SETTINGS.startGrass + (state.meadow - 1) * SETTINGS.meadowGrowth;
    state.grassLeft = state.startTotal;
    state.phase = 'cutting';
    state.totalCut = 0;
    state.totalRegrown = 0;
    state.contributions = {};
    state.machines = [];
    state.machineQueue = [];
    state.flags = {};
    state.flagOrder = [];
    state.flowers = [];
    state.meadowStartedAt = Date.now();
    overlayEl.classList.add('hidden');
    feed.push({ viewer: null, text: '🌿 Fresh meadow #' + state.meadow + ' — ' + TikLive.fmtNum(state.startTotal) + ' blades!' });
    save();
  }
  function save() {
    store.save({
      meadow: state.meadow, grassLeft: state.grassLeft, startTotal: state.startTotal,
      phase: state.phase, totalCut: state.totalCut, totalGifts: state.totalGifts,
      totalLikes: state.totalLikes, flags: Object.keys(state.flags).length
    });
  }

  // ------------------------------------------------------------ HUD
  function renderHud() {
    counterEl.textContent = TikLive.fmtNum(Math.ceil(state.grassLeft)) + ' left';
    bar.set(state.startTotal - state.grassLeft, state.startTotal);
    bar.setLabel('MEADOW #' + state.meadow + ' — ' + TikLive.fmtNum(state.startTotal) + ' blades');
    rateEl.textContent = state.phase === 'won'
      ? '🏆 MEADOW CLEARED!'
      : '✂️ cutting ' + TikLive.fmtNum(Math.round(currentRate())) + ' / sec' +
        (likeBoost > 0 ? '  •  ❤️ boost x' + likeBoost : '') +
        (state.machines.length ? '  •  🚜 ' + state.machines.length + ' machine' + (state.machines.length > 1 ? 's' : '') : '');
    machinesEl.innerHTML = state.machines.map(function (m) {
      var left = Math.max(0, Math.ceil((m.until - Date.now()) / 1000));
      return '<span class="gt-machine-chip">' + (m.type === 'tractor' ? '🚜 Tractor' : '🚜 Mower') + ' ' + left + 's</span>';
    }).join('') + (state.machineQueue.length ? '<span class="gt-machine-chip">⏳ ' + state.machineQueue.length + ' queued</span>' : '');
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    // first comment plants a named flag; commenting again repositions it
    if (Object.keys(state.flags).length >= SETTINGS.flagLimit && !state.flags[ev.viewer.name]) {
      var oldest = state.flagOrder.shift();
      delete state.flags[oldest];
    }
    state.flags[ev.viewer.name] = {
      viewer: ev.viewer,
      x: 60 + Math.random() * 900,
      y: 700 + Math.random() * 950,
      born: Date.now()
    };
    spawnFx('spark', state.flags[ev.viewer.name].x, state.flags[ev.viewer.name].y - 90, 7, '#ffd93d');
    if (state.flagOrder.indexOf(ev.viewer.name) === -1) state.flagOrder.push(ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: 'planted their flag in the meadow! 🚩' });
    TikLive.audio.pop();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeBoost += n;
    setTimeout(function () { likeBoost = Math.max(0, likeBoost - n); }, SETTINGS.likePowerMs);
    // trimmer visibly sweeps faster while boosted (handled in draw via rate)
    for (var i = 0; i < Math.min(n, 6); i++) {
      clippings.push({ x: trimmerX + (Math.random() - 0.5) * 200, y: 1700, vx: (Math.random() - 0.5) * 4, vy: -3 - Math.random() * 3, life: 1 });
    }
    spawnFx('heart', gardenerX, 1240, Math.min(3 + Math.floor(n / 25), 9), '#f43f5e');
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var wantsRegrow = /regrow|grow|weed|🌱|🌿/i.test(ev.text || '');
    queue.push({
      run: function () {
        if (wantsRegrow) {
          var amt = tier === 'small' ? SETTINGS.regrowSmall : tier === 'medium' ? SETTINGS.regrowMedium : SETTINGS.regrowLarge;
          regrow(amt, ev.viewer);
        } else if (tier === 'small') {
          regrow(SETTINGS.regrowSmall, ev.viewer);
        } else if (tier === 'medium') {
          spawnMachine('mower', ev.viewer);
          var c = state.contributions[ev.viewer.name] || { viewer: ev.viewer, points: 0 };
          c.points += 20; state.contributions[ev.viewer.name] = c;
        } else {
          spawnMachine('tractor', ev.viewer);
          var c2 = state.contributions[ev.viewer.name] || { viewer: ev.viewer, points: 0 };
          c2.points += 40; state.contributions[ev.viewer.name] = c2;
        }
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    // burst of cutting around your flag
    cutGrass(SETTINGS.followCutBurst, ev.viewer, 5);
    feed.push({ viewer: ev.viewer, text: 'followed — cutting burst around their flag! ✂️' });
    var flag = state.flags[ev.viewer.name] || { x: trimmerX, y: 1750 };
    for (var i = 0; i < 12; i++) {
      clippings.push({ x: flag.x + (Math.random() - .5) * 110, y: flag.y - Math.random() * 60, vx: (Math.random() - 0.5) * 5, vy: -2 - Math.random() * 3, life: 1 });
    }
    spawnFx('spark', flag.x, flag.y - 70, 10, '#a3e635');
  });
  TikLive.on('share', function (ev) {
    // wildflower burst (cosmetic)
    var colors = ['#f472b6', '#facc15', '#c084fc', '#fb923c', '#fff'];
    for (var i = 0; i < 8; i++) {
      state.flowers.push({ x: 80 + Math.random() * 920, y: 700 + Math.random() * 900, color: colors[i % colors.length], until: Date.now() + 30000, born: Date.now() });
    }
    spawnFx('petal', 540, 1050, 16, '#f9a8d4');
    feed.push({ viewer: ev.viewer, text: 'shared — wildflower burst! 🌸' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the meadow! Comment to plant YOUR flag 🚩' });
  });

  // ------------------------------------------------------------ main loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = (now - lastTick) / 1000;
    lastTick = now;
    if (!TikLive.isConnected()) { renderHud(); return; } // disconnect freezes the counter
    if (state.phase === 'won') {
      state.winLeft -= dt;
      document.getElementById('gt-overlay-note').textContent = 'Fresh meadow in ' + Math.max(0, Math.ceil(state.winLeft)) + 's — next one is bigger!';
      if (state.winLeft <= 0) newMeadow();
      renderHud();
      return;
    }
    // base cut rate always moves the counter, even in an empty room
    var cut = currentRate() * dt;
    if (cut > 0) cutGrass(cut, null, 0);
    // machine movement + expiry
    state.machines.forEach(function (m) {
      m.x += m.dir * m.speed;
      if (m.x > 1000) m.dir = -1;
      if (m.x < 80) m.dir = 1;
    });
    state.machines = state.machines.filter(function (m) { return m.until > now; });
    while (state.machines.length < SETTINGS.maxMachines && state.machineQueue.length) {
      var next = state.machineQueue.shift();
      spawnMachine(next.type, next.viewer);
    }
    // flowers fade
    state.flowers = state.flowers.filter(function (f) { return f.until > now; });
    renderHud();
    if (Math.floor(now / 15000) !== Math.floor((now - dt * 1000) / 15000)) save();
  }, 100);
  (function loop(now) {
    draw(now || 0);
    requestAnimationFrame(loop);
  })(0);

  // ------------------------------------------------------------ boot
  renderHud();
  var saved = store.load(5 * 60 * 1000); // disconnect persists the counter 5 min
  if (saved && saved.grassLeft > 0 && saved.phase === 'cutting') {
    state.grassLeft = saved.grassLeft;
    state.startTotal = saved.startTotal || state.startTotal;
    state.meadow = saved.meadow || 1;
    state.totalCut = saved.totalCut || 0;
  }

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'planting my flag!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'my patch here' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 100 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10, text: '🌱 regrow!' }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199, text: 'mower!' }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999, text: 'tractor!' }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'flag in the corner please' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, meadow: state.meadow, phase: state.phase,
        grassLeft: Math.ceil(state.grassLeft), startTotal: state.startTotal,
        totalCut: Math.floor(state.totalCut), totalRegrown: state.totalRegrown,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        flags: Object.keys(state.flags).length,
        machines: state.machines.map(function (m) { return m.type; }),
        machinesQueued: state.machineQueue.length,
        likeBoost: likeBoost, cutRate: Math.round(currentRate())
      };
    },
    reset: function () {
      state.meadow = 1;
      state.startTotal = SETTINGS.startGrass;
      state.grassLeft = SETTINGS.startGrass;
      state.phase = 'cutting';
      state.totalCut = 0;
      state.totalRegrown = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.contributions = {};
      state.machines = [];
      state.machineQueue = [];
      state.flags = {};
      state.flagOrder = [];
      state.flowers = [];
      state.meadowStartedAt = Date.now();
      overlayEl.classList.add('hidden');
      store.clear();
      renderHud();
    }
  });
})();

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 502, shape: 'leaf', physics: 'flutter', likeY: 1450,
  colors: ['#4ade80','#a3e635','#fde047','#f9a8d4','#ffffff'],
  mascot: {x:928,y:872,r:76,body:'#d9f99d',accent:'#16a34a',kind:'hat',label:'GNOME'},
  reactSel: null, muteBtn: true,
  teach: ['Tap LIKE = faster trimmer!','Comment = plant YOUR flag!','Medium gift = ride-on MOWER!','Big gift = TRACTOR! Small = regrow!'],
  target: function(){ return {x:460,y:1050}; },
  dizzy: function(ev){ return ev.type==='gift'&&(ev.tier==='small'||/regrow|grow/i.test(ev.text||'')); },
  label: function(ev){
    var reg=/regrow|grow|🌱|🌿/i.test(ev.text||'');
    if (ev.type==='gift'&&(reg||ev.tier==='small'))
      return '🌱 REGROW +'+(ev.tier==='large'?'10,000':ev.tier==='medium'?'5,000':'1,000')+'!';
    if (ev.type==='gift') return ev.tier==='large'?'🚜 TRACTOR ROLLING!':'🚜 MOWER DEPLOYED!';
    if (ev.type==='follow') return '✂️ −2,000 BLADES!';
    if (ev.type==='share') return '🌸 WILDFLOWER BURST!';
    if (ev.type==='comment') return '🚩 '+ev.viewer.name+"'s patch!";
    if (ev.type==='like') return '✂️ CUTTING FASTER!';
    return null; },
  hero: function(s){ return {text:'🌿 {v} BLADES LEFT', value:s.grassLeft||0}; },
  tension: function(s){ if (s.phase==='won') return null;
    var pct=s.startTotal? (s.grassLeft||0)/s.startTotal : 1;
    if (pct<0.05&&(s.grassLeft||0)>0) return '🏁 MEADOW ALMOST CLEAR — '+Math.round(pct*100)+'% LEFT!';
    if ((s.cutRate||0)>=15000) return '✂️ TURBO CUTTING — '+s.cutRate.toLocaleString()+'/sec!';
    if ((s.machinesQueued||0)>=2) return '🚜 MACHINE QUEUE x'+s.machinesQueued+'!';
    return null; },
  rank: null,
  watch: function(s,p){
    if (s.phase==='won'&&p.phase!=='won')
      return {celebrate:['🏆 MEADOW CLEARED!','Cut: '+(s.totalCut||0).toLocaleString()+
        ' blades · Regrown: '+(s.totalRegrown||0).toLocaleString()+' · '+(s.totalGifts||0)+
        ' gifts. A bigger meadow is next!']};
    var a=p.startTotal?Math.floor((1-(p.grassLeft||0)/p.startTotal)*10):0;
    var b=s.startTotal?Math.floor((1-(s.grassLeft||0)/s.startTotal)*10):0;
    if (b>a&&b>0&&b<10) return {toast:'🌿 '+(b*10)+'% OF MEADOW CUT!', mood:'happy'};
    return null; }
};
  var stage = document.getElementById('stage');
  if (!stage || !window.TikLive) return;
  function $(s){ return document.querySelector(s); }
  function clamp(v,a,b){ return v<a?a:v>b?b:v; }
  function rnd(a,b){ return a+Math.random()*(b-a); }
  function fmt(n){ return Math.round(n).toLocaleString('en-US'); }
  function state(){ try { return window.__tiklive.state()||{}; } catch(e){ return {}; } }

  /* ---------- DOM: hero pill, combo badge, rank toast, recap, flash, mute ---------- */
  var cv = document.createElement('canvas'); cv.width=1080; cv.height=1920; cv.className='p2-cv';
  stage.appendChild(cv);
  var ctx = cv.getContext('2d');
  var pill = document.createElement('div'); pill.className='p2-pill'; pill.style.top=CFG.heroTop+'px';
  pill.innerHTML='<span class="p2-pill-dot"></span><span class="p2-pill-txt"></span>';
  stage.appendChild(pill);
  var pillTxt = pill.querySelector('.p2-pill-txt');
  var comboEl = document.createElement('div'); comboEl.className='p2-combo'; comboEl.style.top=(CFG.heroTop+92)+'px';
  comboEl.innerHTML='<div class="p2-combo-n"></div><div class="p2-combo-bar"><i></i></div>';
  stage.appendChild(comboEl);
  var toast = document.createElement('div'); toast.className='p2-toast'; toast.style.top=(CFG.heroTop+92)+'px';
  stage.appendChild(toast);
  var recap = document.createElement('div'); recap.className='p2-recap'; recap.hidden=true;
  stage.appendChild(recap);
  var flash = document.createElement('div'); flash.className='p2-flash'; stage.appendChild(flash);
  if (CFG.muteBtn) {
    var mb=document.createElement('button'); mb.className='p2-mute'; mb.type='button';
    mb.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mb.title='Sound on/off';
    mb.addEventListener('click',function(){ TikLive.audio.setMuted(!TikLive.audio.isMuted());
      mb.textContent=TikLive.audio.isMuted()?'🔇':'🔊'; if(!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    stage.appendChild(mb);
  }

  /* ---------- particles / floaters / windup rings ---------- */
  var parts=[], floats=[], rings=[], ambient=[];
  var PHYS = CFG.physics; // gravity|flutter|bounce|magnet|rise
  for (var i=0;i<20;i++) ambient.push({x:rnd(0,1080),y:rnd(CFG.heroTop,CFG.heroTop+980),s:rnd(4,13),v:rnd(8,26),
    ph:rnd(0,6.28),far:i<13,col:CFG.colors[i%CFG.colors.length]});
  function burst(x,y,n,power,shape){
    for (var i=0;i<n && parts.length<340;i++){
      var a=rnd(0,6.283), sp=rnd(power*0.25,power);
      parts.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-power*0.35,s:rnd(5,14),
        rot:rnd(0,6.28),vr:rnd(-6,6),life:rnd(0.7,1.5),age:0,ph:rnd(0,6.28),
        col:CFG.colors[(Math.random()*CFG.colors.length)|0],shape:shape||CFG.shape});
    }
  }
  function confettiRain(n){
    for (var i=0;i<n;i++) parts.push({x:rnd(0,1080),y:rnd(-420,-20),vx:rnd(-40,40),vy:rnd(60,220),
      s:rnd(8,18),rot:rnd(0,6.28),vr:rnd(-8,8),life:rnd(2.2,3.6),age:0,ph:rnd(0,6.28),
      col:CFG.colors[(Math.random()*CFG.colors.length)|0],shape:'confetti',rain:true});
  }
  function floatText(x,y,text,col,size){
    floats.push({x:clamp(x+((floats.length%3)-1)*130,220,860),y:y-(floats.length%3)*64,text:text,col:col||'#fff',size:size||46,age:0,life:1.45});
    if (floats.length>4) floats.shift();
  }
  function drawShape(p,alpha){
    ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.rot); ctx.globalAlpha=alpha;
    ctx.fillStyle=p.col; ctx.strokeStyle=p.col; var s=p.s;
    ctx.beginPath();
    if (p.shape==='star'){ for(var k=0;k<10;k++){var r=k%2?s*0.45:s,a=k*Math.PI/5-Math.PI/2;
        k?ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r):ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r);} ctx.closePath(); ctx.fill(); }
    else if (p.shape==='coin'){ ctx.ellipse(0,0,s*Math.abs(Math.cos(p.rot*2))*0.9+2,s,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(-s*0.3,-s*0.35,s*0.22,s*0.34,0,0,6.29); ctx.fill(); }
    else if (p.shape==='bill'||p.shape==='paper'||p.shape==='confetti'||p.shape==='flag'){
      ctx.fillRect(-s,-s*0.58,s*2,s*1.16);
      if(p.shape==='bill'){ctx.fillStyle='rgba(255,255,255,.75)';ctx.beginPath();ctx.arc(0,0,s*0.34,0,6.29);ctx.fill();}
      if(p.shape==='paper'){ctx.fillStyle='rgba(0,0,0,.25)';ctx.fillRect(-s*0.7,-s*0.3,s*1.4,3);ctx.fillRect(-s*0.7,0,s*1.1,3);} }
    else if (p.shape==='leaf'){ ctx.moveTo(-s,s*0.5); ctx.quadraticCurveTo(-s,-s,s*1.3,-s*0.5);
      ctx.quadraticCurveTo(s*0.8,s*1.1,-s,s*0.5); ctx.fill(); }
    else if (p.shape==='heart'){ ctx.moveTo(0,s*0.9); ctx.bezierCurveTo(-2.2*s,-s*0.6,-s*0.6,-1.7*s,0,-s*0.65);
      ctx.bezierCurveTo(s*0.6,-1.7*s,2.2*s,-s*0.6,0,s*0.9); ctx.fill(); }
    else if (p.shape==='streak'){ ctx.ellipse(0,0,s*2.6,s*0.34,0,0,6.29); ctx.fill(); }
    else { ctx.arc(0,0,s,0,6.29); ctx.fill(); // ball / bubble / dot
      ctx.fillStyle='rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(-s*0.34,-s*0.36,s*0.28,0,6.29); ctx.fill(); }
    ctx.restore();
  }

  /* ---------- reactor mascot: expressions, look-at, idle variety, squash ---------- */
  var M = CFG.mascot; // {x,y,r,body,accent,kind,label} or null
  var mood='idle', moodUntil=0, lookX=0, lookY=0, lookTX=0, lookTY=0, squash=0, squashV=0;
  var nextIdleAct=Date.now()+rnd(3500,7000), idleAct='', idleActUntil=0;
  function setMood(m,ms){ mood=m; moodUntil=Date.now()+(ms||1400); }
  function drawMascot(now){
    if (!M) return;
    var t=now/1000, bob=Math.sin(t*2.1)*5;
    if (now>moodUntil && mood!=='idle') mood='idle';
    if (mood==='idle' && now>nextIdleAct){ idleAct=['yawn','lookL','lookR','hop','spin'][(Math.random()*5)|0];
      idleActUntil=now+1100; nextIdleAct=now+rnd(4000,8000); }
    var acting = mood==='idle' && now<idleActUntil;
    if (acting && idleAct==='hop') bob-=Math.abs(Math.sin((idleActUntil-now)/1100*Math.PI))*26;
    lookX+=(lookTX-lookX)*0.08; lookY+=(lookTY-lookY)*0.08;
    if (acting && idleAct==='lookL'){lookTX=-1;lookTY=0;} else if (acting && idleAct==='lookR'){lookTX=1;lookTY=0;}
    else if (now-lastEventAt>2600){ lookTX=Math.sin(t*0.5)*0.7; lookTY=Math.cos(t*0.37)*0.4; }
    squashV += (-squash*0.22 - squashV*0.16); squash += squashV; // spring follow-through
    var sy=1+squash, sx=1-squash*0.62, r=M.r;
    ctx.save(); ctx.translate(M.x,M.y+bob); ctx.scale(sx,sy);
    if (acting && idleAct==='spin') ctx.rotate(Math.sin((idleActUntil-now)/1100*Math.PI)*0.35);
    if (mood==='dizzy') ctx.rotate(Math.sin(t*14)*0.09);
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(0,r*1.04,r*0.86,r*0.2,0,0,6.29); ctx.fill();
    // body
    ctx.fillStyle=M.body; ctx.strokeStyle='rgba(0,0,0,.35)'; ctx.lineWidth=4;
    ctx.beginPath();
    if (M.kind==='phone'||M.kind==='printer') { var w=r*1.35,h=r*1.7;
      ctx.roundRect(-w/2,-h/2,w,h,r*0.32); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.92)'; ctx.beginPath(); ctx.roundRect(-w/2+9,-h/2+14,w-18,h-44,r*0.22); ctx.fill();
    } else { ctx.arc(0,0,r,0,6.29); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.9)'; ctx.beginPath(); ctx.ellipse(0,r*0.18,r*0.68,r*0.6,0,0,6.29); ctx.fill(); }
    // themed accessory
    ctx.fillStyle=M.accent; ctx.strokeStyle=M.accent;
    if (M.kind==='headband'){ ctx.fillRect(-r,-r*0.78,r*2,r*0.34);
      ctx.beginPath(); ctx.moveTo(r*0.8,-r*0.62); ctx.lineTo(r*1.35,-r*0.3); ctx.lineTo(r*0.85,-r*0.28); ctx.fill(); }
    else if (M.kind==='helmet'){ ctx.beginPath(); ctx.arc(0,-r*0.18,r*1.02,Math.PI,0); ctx.fill();
      ctx.fillRect(-r*1.05,-r*0.24,r*2.1,r*0.18); }
    else if (M.kind==='ears'){ [-0.62,0.62].forEach(function(e){ ctx.beginPath();
      ctx.moveTo(e*r-r*0.3,-r*0.72); ctx.lineTo(e*r,-r*1.42); ctx.lineTo(e*r+r*0.34,-r*0.66); ctx.closePath(); ctx.fill(); }); }
    else if (M.kind==='magnet'){ ctx.lineWidth=r*0.34; ctx.beginPath(); ctx.arc(0,-r*0.72,r*0.52,Math.PI,0); ctx.stroke();
      ctx.fillStyle='#e5e7eb'; ctx.fillRect(-r*0.69,-r*0.78,r*0.34,r*0.4); ctx.fillRect(r*0.35,-r*0.78,r*0.34,r*0.4); }
    else if (M.kind==='hat'){ ctx.beginPath(); ctx.ellipse(0,-r*0.74,r*1.05,r*0.26,0,0,6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(0,-r*0.78,r*0.62,Math.PI,0); ctx.fill(); }
    else if (M.kind==='cap'){ ctx.beginPath(); ctx.arc(0,-r*0.5,r*0.95,Math.PI,0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r*0.75,-r*0.52,r*0.62,r*0.16,0,0,6.29); ctx.fill(); }
    else if (M.kind==='antenna'){ ctx.lineWidth=6; ctx.beginPath(); ctx.moveTo(0,-r*0.95); ctx.lineTo(0,-r*1.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(0,-r*1.48,r*0.18,0,6.29); ctx.fill(); }
    // eyes (look-at + expression)
    var blink = (now%3400)<130, ey=-r*0.08, ex=r*0.34, px=lookX*r*0.13, py=lookY*r*0.1;
    ctx.strokeStyle='#1f2430'; ctx.fillStyle='#1f2430'; ctx.lineWidth=6; ctx.lineCap='round';
    [-ex,ex].forEach(function(cx){
      if (mood==='dizzy'){ ctx.beginPath();
        ctx.moveTo(cx-r*0.13,ey-r*0.13); ctx.lineTo(cx+r*0.13,ey+r*0.13);
        ctx.moveTo(cx+r*0.13,ey-r*0.13); ctx.lineTo(cx-r*0.13,ey+r*0.13); ctx.stroke(); }
      else if (mood==='excited'||mood==='happy'||blink||(acting&&idleAct==='yawn')){
        ctx.beginPath(); ctx.arc(cx,ey+r*0.05,r*0.15,Math.PI*1.08,Math.PI*1.92); ctx.stroke(); }
      else if (mood==='tense'||mood==='sad'){ ctx.beginPath(); ctx.arc(cx+px,ey+py,r*0.11,0,6.29); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx-r*0.16,ey-r*0.3); ctx.lineTo(cx+r*0.16,ey-r*0.18); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(cx+px,ey+py,mood==='shocked'?r*0.17:r*0.125,0,6.29); ctx.fill();
        ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(cx+px-r*0.04,ey+py-r*0.05,r*0.04,0,6.29); ctx.fill(); ctx.fillStyle='#1f2430'; }
    });
    // mouth
    ctx.beginPath();
    if (mood==='excited'||mood==='shocked'){ ctx.fillStyle='#7c2d12';
      ctx.ellipse(0,r*0.42,r*(mood==='shocked'?0.17:0.26),r*(mood==='shocked'?0.24:0.2),0,0,6.29); ctx.fill(); }
    else if (acting&&idleAct==='yawn'){ ctx.fillStyle='#7c2d12';
      ctx.ellipse(0,r*0.4,r*0.2,r*0.26,0,0,6.29); ctx.fill(); }
    else if (mood==='sad'||mood==='tense'){ ctx.arc(0,r*0.66,r*0.24,Math.PI*1.18,Math.PI*1.82); ctx.stroke(); }
    else if (mood==='dizzy'){ ctx.moveTo(-r*0.2,r*0.46);
      ctx.quadraticCurveTo(-r*0.07,r*0.32,0,r*0.46); ctx.quadraticCurveTo(r*0.07,r*0.6,r*0.2,r*0.46); ctx.stroke(); }
    else { ctx.arc(0,r*0.26,r*0.3,Math.PI*0.15,Math.PI*0.85); ctx.stroke(); }
    // cheeks
    ctx.fillStyle='rgba(244,114,182,.5)';
    [-r*0.58,r*0.58].forEach(function(cx){ ctx.beginPath(); ctx.ellipse(cx,r*0.3,r*0.15,r*0.09,0,0,6.29); ctx.fill(); });
    ctx.restore();
    if (M.label){ ctx.save(); ctx.font='800 29px system-ui,sans-serif'; ctx.textAlign='center';
      ctx.lineWidth=5; ctx.strokeStyle='rgba(0,0,0,.55)'; ctx.fillStyle='#fff';
      ctx.strokeText(M.label,M.x,M.y+r*1.32); ctx.fillText(M.label,M.x,M.y+r*1.32); ctx.restore(); }
  }

  /* ---------- shake / hit-stop / parallax sway (translate+scale props compose w/ stage fit) ---------- */
  var shakeAmp=0, hitStopUntil=0;
  function shake(a){ shakeAmp=Math.max(shakeAmp,a); }
  var reactEl = CFG.reactSel ? $(CFG.reactSel) : null;

  /* ---------- combo ---------- */
  var combo=0, comboUntil=0, lastEventAt=Date.now(), teachIdx=0;
  function bumpCombo(now){
    combo = now<comboUntil ? combo+1 : 1; comboUntil=now+4000;
    if (combo>=3){ comboEl.classList.add('on');
      comboEl.querySelector('.p2-combo-n').textContent='🔥 COMBO x'+combo;
      comboEl.classList.remove('pop'); void comboEl.offsetWidth; comboEl.classList.add('pop'); }
  }

  /* ---------- events: anticipation -> burst -> float; tiered SFX layer ---------- */
  var likeFloatAt=0;
  TikLive.on('*', function(ev){
    try{
      var now=Date.now(); lastEventAt=now;
      var pt = CFG.target(ev) || {x:540,y:820};
      lookTX=clamp((pt.x-540)/540,-1,1); lookTY=clamp((pt.y-960)/960,-1,1);
      var label = CFG.label(ev), dizzy = CFG.dizzy && CFG.dizzy(ev);
      if (ev.type==='like'){
        burst(rnd(180,900),CFG.likeY||1500,Math.min(9,3+(ev.count||1)/12),140,'heart');
        if (label && now-likeFloatAt>1600){ likeFloatAt=now; floatText(pt.x,pt.y-90,label,'#fda4af',38); }
        if (mood==='idle') setMood('happy',700);
        return;
      }
      bumpCombo(now);
      if (ev.type==='gift'){
        var tier=ev.tier||TikLive.tier(ev.coins);
        var wind = tier==='large'?330:tier==='medium'?230:150;      // anticipation
        rings.push({x:pt.x,y:pt.y,age:0,life:wind/1000,tier:tier});
        squashV -= tier==='large'?0.16:0.09;                        // inhale squash
        setMood(dizzy?'tense':'shocked',wind+500);
        setTimeout(function(){
          var n=tier==='large'?42:tier==='medium'?26:13, pw=tier==='large'?520:tier==='medium'?400:290;
          burst(pt.x,pt.y,n,pw); squashV += tier==='large'?0.2:0.12; // follow-through stretch
          shake(tier==='large'?17:tier==='medium'?8:3);
          if (tier==='large'){ hitStopUntil=Date.now()+70;
            flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
            if (reactEl){ reactEl.style.scale='1.015 0.985';
              setTimeout(function(){ reactEl.style.scale=''; },160); }
            TikLive.audio.thud(); }
          if (combo>=3) TikLive.audio.beep(Math.min(1180,520+combo*55),110); // rising combo pitch
          setMood(dizzy?'dizzy':tier==='large'?'excited':'happy',1500);
          if (label) floatText(pt.x,pt.y-120,label,
            tier==='large'?'#fde047':tier==='medium'?'#fbbf24':'#ffffff',
            tier==='large'?62:tier==='medium'?52:44);
        },wind);
      } else {
        burst(pt.x,pt.y,ev.type==='follow'||ev.type==='share'?18:9,300);
        squashV+=0.1; setMood(dizzy?'dizzy':'happy',1200);
        if (label) floatText(pt.x,pt.y-110,label,'#ffffff',44);
      }
    }catch(e){ /* juice must never break the game */ }
  });

  /* ---------- hero pill: count-up value, tension callouts, attract teaching ---------- */
  var heroVal=null, heroTarget=null, pillMode='', tensionKey='';
  function setPill(text,mode){
    if (pillTxt.textContent!==text) pillTxt.textContent=text;
    if (pillMode!==mode){ pillMode=mode; pill.className='p2-pill'+(mode?' '+mode:''); }
  }
  var prevState=null, prevRank={}, rankToastAt=0, recapUntil=0;
  function showToast(text){
    toast.textContent=text; toast.classList.remove('go'); void toast.offsetWidth; toast.classList.add('go');
  }
  function celebrate(title,sub){
    confettiRain(150); shake(10); setMood('excited',3200); squashV+=0.22;
    recap.innerHTML='<div class="p2-recap-t">'+title+'</div><div class="p2-recap-s">'+sub+'</div>';
    recap.hidden=false; recap.classList.remove('go'); void recap.offsetWidth; recap.classList.add('go');
    recapUntil=Date.now()+6500;
  }
  setInterval(function(){
    try{
      var now=Date.now(), s=state();
      if (recapUntil && now>recapUntil){ recap.hidden=true; recapUntil=0; }
      if (combo>=3 && now>comboUntil){
        if (combo>=5) floatText(540,CFG.heroTop+210,'COMBO x'+combo+' ENDED','#fca5a5',40);
        combo=0; comboEl.classList.remove('on');
      } else if (combo>=3) {
        comboEl.querySelector('.p2-combo-bar i').style.width=
          clamp((comboUntil-now)/4000*100,0,100)+'%';
      }
      // per-game watch: milestones / end celebration / recap
      if (prevState && CFG.watch){ var w=CFG.watch(s,prevState);
        if (w){ if (w.toast) showToast(w.toast);
          if (w.celebrate) celebrate(w.celebrate[0],w.celebrate[1]);
          if (w.mood) setMood(w.mood,1800); } }
      // rank-change animation (toast slide + pop)
      if (CFG.rank && now-rankToastAt>4500){
        var rows=(CFG.rank(s)||[]).filter(function(r){return r.value>0;})
          .sort(function(a,b){return b.value-a.value;});
        for (var i=0;i<rows.length;i++){
          var was=prevRank[rows[i].id];
          if (was!==undefined && was>i && i<3){
            showToast('▲ '+rows[i].label+' takes #'+(i+1)+'!');
            burst(240,CFG.heroTop+150,22,340,'star'); rankToastAt=now; break;
          }
        }
        prevRank={}; rows.forEach(function(r,i){ prevRank[r.id]=i; });
      }
      // pill content priority: tension > attract teaching > hero stat
      var ten = CFG.tension ? CFG.tension(s) : null;
      if (ten){
        if (ten!==tensionKey){ tensionKey=ten; TikLive.audio.beep(196,180); setMood('tense',1600); }
        setPill(ten,'tense');
      } else if (now-lastEventAt>12000){
        tensionKey='';
        var line=CFG.teach[teachIdx%CFG.teach.length];
        if (now%3500<260) teachIdx++;
        setPill('👉 '+line,'teach');
      } else {
        tensionKey='';
        var h=CFG.hero(s);
        if (h && typeof h.value==='number'){
          heroTarget=h.value;
          if (heroVal===null) heroVal=h.value;
          heroVal += (heroTarget-heroVal)*0.55;                    // count-up tween
          if (Math.abs(heroTarget-heroVal)<0.6) heroVal=heroTarget;
          setPill(h.text.replace('{v}',fmt(heroVal)),'');
        } else if (h) setPill(h.text,'');
      }
      prevState=s;
    }catch(e){ /* presentation only */ }
  },240);

  /* ---------- main loop: ambient parallax, physics, floaters, rings, mascot ---------- */
  var lastT=performance.now();
  function frame(now){
    requestAnimationFrame(frame);
    var dt=Math.min(0.05,(now-lastT)/1000); lastT=now;
    ctx.clearRect(0,0,1080,1920);
    var t=now/1000;
    // ambient: two depth layers drifting opposite = parallax depth
    ambient.forEach(function(p){
      p.y += (CFG.ambientDir||1)*p.v*dt*(p.far?0.45:1);
      p.x += Math.sin(t*0.7+p.ph)*(p.far?7:16)*dt;
      if (p.y>CFG.heroTop+1010){p.y=CFG.heroTop-30;p.x=rnd(0,1080);} if (p.y<CFG.heroTop-60){p.y=CFG.heroTop+980;p.x=rnd(0,1080);}
      drawShape({x:p.x,y:p.y,s:p.far?p.s*0.55:p.s,rot:p.ph+t*0.4,col:p.col,shape:CFG.shape},
        p.far?0.09:0.17);
    });
    var frozen = Date.now()<hitStopUntil;
    if (!frozen){
      parts=parts.filter(function(p){
        p.age+=dt; if (p.age>p.life||p.y>1980) return false;
        if (p.rain||PHYS==='flutter'){ p.vy+=260*dt; p.vx+=Math.sin(t*6+p.ph)*340*dt; p.vy*=0.985; }
        else if (PHYS==='magnet'&&!p.rain){ var dx=CFG.magnet.x-p.x,dy=CFG.magnet.y-p.y,
          d=Math.max(60,Math.hypot(dx,dy)); p.vx+=dx/d*1500*dt; p.vy+=dy/d*1500*dt; p.vx*=0.94; p.vy*=0.94;
          if (d<70) return false; }
        else if (PHYS==='rise'){ p.vy-=420*dt; p.vx*=0.96; p.vy*=0.97; }
        else { p.vy+=980*dt; p.vx*=0.99; }
        p.x+=p.vx*dt; p.y+=p.vy*dt; p.rot+=p.vr*dt;
        if (PHYS==='bounce'&&p.y>CFG.floorY&&p.vy>0){ p.y=CFG.floorY; p.vy*=-0.55; p.vx*=0.8; }
        return true;
      });
      floats=floats.filter(function(f){ f.age+=dt; return f.age<f.life; });
      rings=rings.filter(function(r){ r.age+=dt; return r.age<r.life; });
    }
    parts.forEach(function(p){ drawShape(p,clamp(1-p.age/p.life,0,1)); });
    rings.forEach(function(r){ // anticipation ring collapses onto target
      var k=r.age/r.life, rad=(1-k)*(r.tier==='large'?190:130)+26;
      ctx.save(); ctx.globalAlpha=0.25+k*0.65; ctx.lineWidth=5+k*7;
      ctx.strokeStyle=r.tier==='large'?'#fde047':'#ffffff';
      ctx.beginPath(); ctx.arc(r.x,r.y,rad,0,6.29); ctx.stroke(); ctx.restore();
    });
    floats.forEach(function(f){
      var k=f.age/f.life, pop=f.age<0.22?0.6+ (f.age/0.22)*0.55 : 1.15-Math.min(0.15,(f.age-0.22)*0.5);
      ctx.save(); ctx.globalAlpha=k>0.7?1-(k-0.7)/0.3:1;
      ctx.translate(f.x,f.y-k*150); ctx.scale(pop,pop);
      ctx.font='900 '+f.size+'px system-ui,sans-serif'; ctx.textAlign='center';
      ctx.lineWidth=9; ctx.strokeStyle='rgba(0,0,0,.6)'; ctx.strokeText(f.text,0,0);
      ctx.fillStyle=f.col; ctx.fillText(f.text,0,0); ctx.restore();
    });
    drawMascot(Date.now());
    // shake decay + slow parallax sway on the whole stage
    shakeAmp*=0.86; if (shakeAmp<0.2) shakeAmp=0;
    var sx2=Math.sin(t*0.45)*3+(shakeAmp?rnd(-shakeAmp,shakeAmp):0);
    var sy2=Math.cos(t*0.38)*2+(shakeAmp?rnd(-shakeAmp,shakeAmp)*0.7:0);
    stage.style.translate=sx2.toFixed(1)+'px '+sy2.toFixed(1)+'px';
  }
  requestAnimationFrame(frame);
})();

