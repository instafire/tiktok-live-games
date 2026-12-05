/* Cliff Hauler — haul a very long trailer along a narrow foggy cliff road.
   Chat builds guard rails or sends goats, rockfalls and fog. Reach the
   delivery point; falling off restarts from the last checkpoint. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '024-cliff-hauler',
    roadLengthM: 3000,        // one continuous road, metres per run (suggested default)
    checkpointCount: 3,       // checkpoints per run; falling restarts from the last one
    baseSpeedMps: 16,         // truck cruising speed, metres/second
    likeBoostMps: 6,          // extra speed while a like boost is active
    likeBoostMs: 4000,        // like boost duration after a like bucket
    autoDrive: true,          // true = truck steers itself toward centre; streamer can still nudge
    steeringSensitivity: 0.9, // how hard auto-drive / manual steering pulls toward centre
    driftPerSec: 0.35,        // random wander that pushes the truck toward the edge
    smallTierIsHelp: true,    // small gift = guard rail (help). Flip to false: small gift = fog (hazard)
    mediumTierAlternates: true, // medium gifts alternate goat / rockfall
    largeGiftRails: 3,        // large gift = road-crew convoy: this many rail segments + fog/rocks cleared
    railLengthM: 120,         // metres of cliff edge one rail segment protects
    railMaxAhead: 6,          // rails cap: at most this many segments ahead of the truck
    hazardCooldowns: { goat: 5000, rockfall: 4000, fog: 6000 }, // per-type rate limits (ms)
    fogBaseline: 0.25,        // baseline fog density 0..1
    fogMax: 0.85,             // fog can never exceed this — the road can't be permanently fogged
    fogDecayPerSec: 0.08,     // fog thins back toward baseline
    fallPenaltyMs: 3000,      // pause after a fall before restarting at the checkpoint
    deliveryPauseMs: 2500,    // fanfare pause before the next, harder run
    emptyRoomRailIntervalMs: 12000, // empty room: a baseline rail appears this often if few ahead
    checkpointRestart: true   // true = fall restarts at last checkpoint; false = full restart
  };

  // ------------------------------------------------------------ state
  var state = {
    distance: 0,          // metres along the road this run
    speed: 0,             // current m/s
    offset: 0,            // lateral position: -1 = cliff edge, +1 = mountain wall
    swing: 0,             // trailer swing: -1..1, |swing| > 1.25 = trailer falls
    checkpointIdx: 0,     // checkpoints passed this run
    deliveries: 0,        // completed runs tonight (session score)
    falls: 0,
    rails: [],            // {start, end, side:'left', gifter}
    goats: [],            // {pos, lane, gifter, phase}
    rocks: [],            // {pos, lane, gifter}
    fogLevel: SETTINGS.fogBaseline,
    boostUntil: 0,
    steerInput: 0,        // -1..1 manual nudge, decays to 0
    status: 'driving',    // 'driving' | 'fallen' | 'delivered'
    statusAt: Date.now(),
    graceUntil: 0,        // brief no-fall grace right after a checkpoint restart
    fallReason: '',
    difficulty: 1,
    totalLikes: 0,
    totalGifts: 0,
    totalRails: 0,
    totalHazards: 0,
    rateLimited: 0,
    lastGifter: '',
    lastBaselineRailAt: Date.now(),
    mediumFlip: false     // alternates goat / rockfall for medium gifts
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    state.boostUntil = Date.now() + SETTINGS.likeBoostMs;
    feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — tiny speed boost!' });
    renderHud();
  });
  var progress = TikLive.progressBar('Distance to delivery');

  var canvas = document.getElementById('ch-canvas');
  var ctx = canvas.getContext('2d');
  var statusEl = document.getElementById('ch-status');
  var warningEl = document.getElementById('ch-warning');
  var hazardsEl = document.getElementById('ch-hazards');
  var fogEl = document.getElementById('ch-fog');
  var deliveriesEl = document.getElementById('ch-deliveries');
  var checkpointEl = document.getElementById('ch-checkpoint');
  var speedEl = document.getElementById('ch-speed');
  var railsEl = document.getElementById('ch-rails');
  var fallsEl = document.getElementById('ch-falls');
  var fallOverlayEl = document.getElementById('ch-fall-overlay');
  var deliveryOverlayEl = document.getElementById('ch-delivery-overlay');
  document.getElementById('ch-feed').appendChild(feed.root);
  document.getElementById('ch-progress').appendChild(progress.root);

  var fx = { parts: [], smoke: [], dust: [], lastSmokeAt: 0 };
  function burst(x, y, colors, n, power) {
    for (var i = 0; i < (n || 26); i++) {
      var a = Math.random() * 6.283, v = (0.6 + Math.random()) * (power || 4.2);
      fx.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3.4,
        life: 1, decay: 0.011 + Math.random() * 0.012, size: 5 + Math.random() * 8,
        color: colors[i % colors.length], rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35 });
    }
  }
  var TRUCK_Y = 898;         // truck screen y on the canvas
  var PX_PER_M = 2.0;        // metres ahead -> screen px (visible ~450m)
  var EDGE_LIMIT = 1.0;

  function checkpointDistances() {
    var out = [];
    for (var i = 1; i <= SETTINGS.checkpointCount; i++) {
      out.push(Math.round(SETTINGS.roadLengthM * i / (SETTINGS.checkpointCount + 1)));
    }
    return out;
  }
  function railsAhead() {
    var n = 0;
    for (var i = 0; i < state.rails.length; i++) {
      if (state.rails[i].end > state.distance) n++;
    }
    return n;
  }
  function railCovering(dist) {
    for (var i = 0; i < state.rails.length; i++) {
      if (state.rails[i].side === 'left' && dist >= state.rails[i].start && dist <= state.rails[i].end) return state.rails[i];
    }
    return null;
  }

  // ------------------------------------------------------------ rendering
  // Road geometry: the road runs up the centre, narrow at the top (far).
  function roadHalfAt(y) {
    var t = Math.max(0, Math.min(1, (y - 60) / (TRUCK_Y - 60)));
    return 70 + t * 230;
  }
  function roadCentreX() { return 540; }
  function yForAhead(aheadM) { return TRUCK_Y - aheadM * PX_PER_M; }
  // ---- detailed scene art (presentation only; geometry/mechanics unchanged)
  function ell(x, y, rx, ry, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill();
  }
  function circ(x, y, r, color) { ell(x, y, r, r, color); }
  function rr(x, y, w, h, r, color) {
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
  }
  function limb(x1, y1, x2, y2, x3, y3, w, color) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(x2, y2, x3, y3); ctx.stroke();
  }
  function nameTag(text, x, y, scale) {
    if (!text) return;
    var fs = Math.max(17, Math.round(23 * scale));
    ctx.font = '900 ' + fs + 'px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 26;
    var cx = Math.max(w / 2 + 8, Math.min(1080 - w / 2 - 8, x));
    rr(cx - w / 2, y - fs - 8, w, fs + 15, (fs + 15) / 2, 'rgba(15,12,35,0.62)');
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, y - fs / 2);
    ctx.textBaseline = 'alphabetic';
  }
  function pine(x, y, s, dark) {
    ctx.fillStyle = '#5b3a1e'; ctx.fillRect(x - 3 * s, y - 16 * s, 6 * s, 16 * s);
    var cols = dark ? ['#14532d', '#166534', '#15803d'] : ['#166534', '#15803d', '#22c55e'];
    for (var i = 0; i < 3; i++) {
      var w = (34 - i * 8) * s, ty = y - (14 + i * 24) * s;
      ctx.fillStyle = cols[i];
      ctx.beginPath(); ctx.moveTo(x - w, ty); ctx.lineTo(x, ty - 40 * s); ctx.lineTo(x + w, ty);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.moveTo(x - w, ty); ctx.lineTo(x, ty - 40 * s); ctx.lineTo(x, ty); ctx.closePath(); ctx.fill();
    }
  }
  function wheel(x, y, r, t) {
    circ(x, y, r, '#111827');
    circ(x, y, r * 0.82, '#1f2937');
    circ(x, y, r * 0.46, '#d1d5db');
    circ(x, y, r * 0.20, '#6b7280');
    ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = Math.max(3, r * 0.13); ctx.lineCap = 'round';
    var rot = state.distance * 2.2;
    for (var i = 0; i < 5; i++) {
      var a = rot + i * 1.257;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r * 0.9, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke();
  }
  function drawGoat(x, y, s, t, phase) {
    ell(x, y + 34 * s, 52 * s, 11 * s, 'rgba(0,0,0,0.32)');
    var trot = Math.sin(t / 130 + phase) * 10 * s;
    var bob = Math.abs(Math.sin(t / 130 + phase)) * 5 * s;
    // legs (trot)
    [[-34, trot], [-14, -trot], [22, -trot], [40, trot]].forEach(function (lg) {
      limb(x + lg[0] * s, y + 8 * s - bob, x + (lg[0] + lg[1] * 0.4) * s, y + 24 * s,
           x + (lg[0] + lg[1]) * s, y + 38 * s, 11 * s, '#e7e0d2');
      ell(x + (lg[0] + lg[1]) * s, y + 39 * s, 8 * s, 5 * s, '#57534e');
    });
    // tail wag
    limb(x + 52 * s, y - 22 * s - bob, x + 72 * s, y - 40 * s - bob,
         x + (74 + Math.sin(t / 120 + phase) * 9) * s, y - 58 * s - bob, 10 * s, '#f5efe2');
    // body + spots + belly
    ell(x, y - 14 * s - bob, 58 * s, 38 * s, '#f5efe2');
    ell(x + 4 * s, y - 2 * s - bob, 44 * s, 24 * s, '#fffaf0');
    ell(x + 26 * s, y - 30 * s - bob, 19 * s, 13 * s, '#c9a87c');
    ell(x - 8 * s, y - 38 * s - bob, 13 * s, 9 * s, '#d9bc8f');
    // neck + head facing the truck
    limb(x - 44 * s, y - 26 * s - bob, x - 62 * s, y - 48 * s - bob, x - 70 * s, y - 66 * s - bob, 30 * s, '#f5efe2');
    var hx = x - 76 * s, hy = y - 78 * s - bob + Math.sin(t / 300 + phase) * 3 * s;
    // horns (curved, ridged)
    ctx.strokeStyle = '#a98a5f'; ctx.lineWidth = 9 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(hx + 16 * s, hy - 22 * s, 24 * s, Math.PI * 0.9, Math.PI * 1.95); ctx.stroke();
    ctx.beginPath(); ctx.arc(hx + 30 * s, hy - 18 * s, 20 * s, Math.PI * 0.9, Math.PI * 1.9); ctx.stroke();
    ctx.strokeStyle = 'rgba(90,65,35,0.7)'; ctx.lineWidth = 3 * s;
    for (var hi = 0; hi < 4; hi++) {
      var ha = Math.PI * (1.05 + hi * 0.24);
      ctx.beginPath();
      ctx.moveTo(hx + 16 * s + Math.cos(ha) * 19 * s, hy - 22 * s + Math.sin(ha) * 19 * s);
      ctx.lineTo(hx + 16 * s + Math.cos(ha) * 29 * s, hy - 22 * s + Math.sin(ha) * 29 * s); ctx.stroke();
    }
    // ears
    ell(hx + 26 * s, hy - 4 * s, 17 * s, 8 * s, '#e7d9c2');
    ell(hx - 24 * s, hy - 8 * s, 16 * s, 8 * s, '#efe4cf');
    ell(hx - 24 * s, hy - 8 * s, 9 * s, 4.5 * s, '#f9a8d4');
    // face
    ell(hx, hy, 27 * s, 31 * s, '#fffaf0');
    ell(hx - 4 * s, hy + 18 * s, 17 * s, 14 * s, '#f3e7d3');       // muzzle
    circ(hx - 10 * s, hy + 14 * s, 3.4 * s, '#8a6d4b');
    circ(hx + 2 * s, hy + 14 * s, 3.4 * s, '#8a6d4b');
    ctx.strokeStyle = '#8a6d4b'; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.arc(hx - 4 * s, hy + 20 * s, 8 * s, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    // beard
    ctx.fillStyle = '#e7d9c2';
    ctx.beginPath(); ctx.moveTo(hx - 12 * s, hy + 28 * s); ctx.lineTo(hx + 4 * s, hy + 28 * s);
    ctx.lineTo(hx - 4 * s, hy + 52 * s); ctx.closePath(); ctx.fill();
    // eyes: wide, staring at the truck; blink
    var blink = ((t + phase * 700) % 3200) < 130;
    if (blink) {
      ctx.strokeStyle = '#3b2c1a'; ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.moveTo(hx - 20 * s, hy - 6 * s); ctx.lineTo(hx - 8 * s, hy - 6 * s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(hx + 6 * s, hy - 6 * s); ctx.lineTo(hx + 18 * s, hy - 6 * s); ctx.stroke();
    } else {
      ell(hx - 14 * s, hy - 6 * s, 8 * s, 9.5 * s, '#fff');
      ell(hx + 12 * s, hy - 6 * s, 8 * s, 9.5 * s, '#fff');
      circ(hx - 15 * s, hy - 5 * s, 4.6 * s, '#2b1a0e');
      circ(hx + 11 * s, hy - 5 * s, 4.6 * s, '#2b1a0e');
      circ(hx - 13.5 * s, hy - 7.5 * s, 1.7 * s, '#fff');
      circ(hx + 12.5 * s, hy - 7.5 * s, 1.7 * s, '#fff');
    }
    ell(hx - 22 * s, hy + 8 * s, 7 * s, 4.5 * s, 'rgba(244,114,182,0.5)');
    // collar + bell
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 8 * s;
    ctx.beginPath(); ctx.arc(hx + 14 * s, hy + 30 * s, 20 * s, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
    circ(hx + 8 * s, hy + 52 * s, 8 * s, '#f59e0b');
    circ(hx + 5 * s, hy + 49 * s, 2.6 * s, '#fff7cc');
  }
  function drawRock(x, y, s, seed) {
    ell(x, y + 22 * s, 46 * s, 10 * s, 'rgba(0,0,0,0.35)');
    var pts = [[-42, 16], [-34, -14], [-12, -34], [16, -38], [38, -16], [44, 14], [18, 24], [-16, 24]];
    ctx.fillStyle = '#78716c'; ctx.beginPath();
    pts.forEach(function (pt, i) {
      var px = x + pt[0] * s, py = y + pt[1] * s;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a8a29e';                       // lit facet
    ctx.beginPath(); ctx.moveTo(x - 34 * s, y - 14 * s); ctx.lineTo(x - 12 * s, y - 34 * s);
    ctx.lineTo(x + 16 * s, y - 38 * s); ctx.lineTo(x + 6 * s, y - 6 * s); ctx.lineTo(x - 18 * s, y - 2 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#57534e';                       // shadow facet
    ctx.beginPath(); ctx.moveTo(x + 6 * s, y - 6 * s); ctx.lineTo(x + 38 * s, y - 16 * s);
    ctx.lineTo(x + 44 * s, y + 14 * s); ctx.lineTo(x + 18 * s, y + 24 * s); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(40,35,30,0.65)'; ctx.lineWidth = 2.6 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 8 * s, y - 26 * s); ctx.lineTo(x - 2 * s, y - 8 * s);
    ctx.lineTo(x - 12 * s, y + 8 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 20 * s, y - 24 * s); ctx.lineTo(x + 26 * s, y - 4 * s); ctx.stroke();
    circ(x - 20 * s, y - 20 * s, 4 * s, 'rgba(255,255,255,0.5)');
    // satellite pebbles
    [[-56, 20, 13], [58, 18, 11], [34, 26, 8]].forEach(function (pb) {
      ell(x + pb[0] * s, y + pb[1] * s, pb[2] * s, pb[2] * 0.72 * s, '#8a8378');
      ell(x + (pb[0] - 3) * s, y + (pb[1] - 3) * s, pb[2] * 0.45 * s, pb[2] * 0.3 * s, '#b8b0a2');
    });
    if (seed % 2 === 0) {                            // moss tuft
      circ(x - 26 * s, y - 16 * s, 8 * s, '#4d7c0f');
      circ(x - 16 * s, y - 20 * s, 6 * s, '#65a30d');
    }
  }
  function draw() {
    var W = 1080, H = 1092, t = Date.now();
    // ---- dusk sky
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#312e5e'); sky.addColorStop(0.30, '#6d5a9e');
    sky.addColorStop(0.52, '#c98a7d'); sky.addColorStop(0.66, '#e8b07d'); sky.addColorStop(1, '#5b7a5e');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    for (var sti = 0; sti < 70; sti++) {
      var sx = (sti * 167) % W, sy = (sti * 89) % 330;
      circ(sx, sy, 1.6 + (sti % 3), 'rgba(255,255,255,' + (0.25 + 0.55 * Math.abs(Math.sin(t / 900 + sti))).toFixed(2) + ')');
    }
    // crescent moon with a sleepy face
    ctx.fillStyle = '#fde68a'; ctx.beginPath();
    ctx.arc(128, 104, 46, Math.PI * 0.42, Math.PI * 1.58);
    ctx.quadraticCurveTo(150, 104, 128 + Math.cos(Math.PI * 0.42) * 46, 104 + Math.sin(Math.PI * 0.42) * 46);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(252,211,77,0.7)'; ctx.beginPath();
    ctx.arc(122, 100, 38, Math.PI * 0.45, Math.PI * 1.55);
    ctx.quadraticCurveTo(140, 100, 122 + Math.cos(Math.PI * 0.45) * 38, 100 + Math.sin(Math.PI * 0.45) * 38);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(97, 102, 8, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(95, 120, 10, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    ell(80, 118, 7, 4.5, 'rgba(244,114,182,0.6)');
    // drifting dusk clouds
    [[330, 92, 1], [720, 64, 0.8], [950, 150, 0.9]].forEach(function (cl, i) {
      var x = ((cl[0] + t / (140 + i * 50)) % 1300) - 110;
      [[-56, 8, 30], [-16, -10, 42], [28, -12, 46], [64, 8, 32]].forEach(function (pu) {
        circ(x + pu[0] * cl[2], cl[1] + pu[1] * cl[2], pu[2] * cl[2], 'rgba(88,70,130,0.55)');
      });
      ell(x, cl[1] + 22 * cl[2], 52 * cl[2], 10 * cl[2], 'rgba(253,186,116,0.35)');
    });
    // birds heading home
    ctx.strokeStyle = 'rgba(30,25,55,0.8)'; ctx.lineWidth = 4;
    for (var bi = 0; bi < 4; bi++) {
      var bx = ((bi * 320 + t / 16) % 1260) - 90, byy = 190 + bi * 36 + Math.sin(t / 520 + bi) * 8;
      var flap = Math.sin(t / 170 + bi * 2) * 8;
      ctx.beginPath(); ctx.moveTo(bx - 17, byy + flap); ctx.quadraticCurveTo(bx - 6, byy - 7, bx, byy);
      ctx.quadraticCurveTo(bx + 6, byy - 7, bx + 17, byy + flap); ctx.stroke();
    }
    // ---- layered ridges with snow caps + pine speckle
    function ridge(baseY, amp, color, snow) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, H);
      var peaks = [];
      for (var x = 0; x <= W; x += 90) {
        var y = baseY + Math.sin(x * 0.011 + baseY) * amp + Math.cos(x * 0.023) * amp * 0.4;
        peaks.push([x, y]); ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      if (snow) peaks.forEach(function (pk, i) {
        if (i % 2 === 0) {
          ctx.fillStyle = 'rgba(248,250,252,0.92)';
          ctx.beginPath(); ctx.moveTo(pk[0] - 22, pk[1] + 20); ctx.lineTo(pk[0], pk[1] - 2);
          ctx.lineTo(pk[0] + 22, pk[1] + 20); ctx.lineTo(pk[0] + 9, pk[1] + 13);
          ctx.lineTo(pk[0], pk[1] + 27); ctx.lineTo(pk[0] - 13, pk[1] + 16); ctx.closePath(); ctx.fill();
        }
      });
    }
    ridge(392, 62, 'rgba(96,84,150,0.75)', true);
    ridge(520, 54, 'rgba(74,92,120,0.85)', false);
    ridge(660, 48, 'rgba(56,96,80,0.92)', false);
    for (var pn = 0; pn < 26; pn++) {
      var px = (pn * 211) % W;
      if (px > 300 && px < 790) continue;
      pine(px, 700 + (pn * 67) % 260, 0.55 + (pn % 3) * 0.22, pn % 2 === 0);
    }
    // ---- valley far below (left): river, fields, village lights
    ctx.strokeStyle = 'rgba(147,197,253,0.85)'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(96, 760);
    ctx.bezierCurveTo(30, 880, 190, 940, 84, 1060); ctx.stroke();
    ctx.strokeStyle = 'rgba(219,234,254,0.8)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(96, 760);
    ctx.bezierCurveTo(30, 880, 190, 940, 84, 1060); ctx.stroke();
    for (var vi = 0; vi < 22; vi++) {
      var vx = 24 + (vi * 53) % 210, vy = 820 + (vi * 97) % 290;
      circ(vx, vy, 3.6, 'rgba(253,224,71,' + (0.55 + 0.4 * Math.sin(t / 700 + vi * 2)).toFixed(2) + ')');
      if (vi % 4 === 0) { ctx.fillStyle = 'rgba(60,45,80,0.8)'; ctx.fillRect(vx - 9, vy + 4, 18, 12); }
    }
    // ---- mountain wall (right): strata face + waterfall
    ctx.fillStyle = '#6b5a6e';
    ctx.beginPath(); ctx.moveTo(806, 300); ctx.lineTo(W, 210); ctx.lineTo(W, H); ctx.lineTo(852, H);
    ctx.closePath(); ctx.fill();
    ['rgba(255,205,160,0.20)', 'rgba(40,30,60,0.22)', 'rgba(255,205,160,0.14)', 'rgba(40,30,60,0.18)']
      .forEach(function (band, i) {
        ctx.fillStyle = band; ctx.beginPath();
        ctx.moveTo(820 + i * 8, 430 + i * 170); ctx.lineTo(W, 350 + i * 170);
        ctx.lineTo(W, 430 + i * 170); ctx.lineTo(836 + i * 8, 510 + i * 170); ctx.closePath(); ctx.fill();
      });
    ctx.strokeStyle = 'rgba(147,197,253,0.5)'; ctx.lineWidth = 21; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(1004, 470);
    ctx.bezierCurveTo(988, 640, 1016, 800, 996, 1000); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,242,254,0.8)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(1004, 470);
    ctx.bezierCurveTo(988, 640, 1016, 800, 996, 1000); ctx.stroke();
    ell(996, 1012, 42, 12, 'rgba(186,230,253,0.5)');
    for (var wf = 0; wf < 7; wf++) {
      var wfy = 520 + ((wf * 83 + t / 7) % 470);
      ell(1002 - Math.sin(wfy / 160) * 12, wfy, 7, 12, 'rgba(240,249,255,0.75)');
    }
    ctx.fillStyle = 'rgba(30,22,50,0.20)';
    [[850,640,960,470,1010,760],[900,1092,1010,760,1080,1092],[820,900,930,700,960,1092]].forEach(function (fc) {
      ctx.beginPath(); ctx.moveTo(fc[0], fc[1]); ctx.lineTo(fc[2], fc[3]); ctx.lineTo(fc[4], fc[5]);
      ctx.closePath(); ctx.fill();
    });
    pine(902, 560, 0.9, true); pine(1036, 660, 1.15, false); pine(928, 900, 1.3, true);
    // ---- cliff face (left of road): strata ledges
    var topY = 40, botY = H;
    ctx.fillStyle = '#7a5c48';
    ctx.beginPath(); ctx.moveTo(158, 626);
    ctx.lineTo(204, 598); ctx.lineTo(248, 620); ctx.lineTo(288, 602);
    ctx.lineTo(roadCentreX() - roadHalfAt(620), 620);
    ctx.lineTo(roadCentreX() - roadHalfAt(botY), botY); ctx.lineTo(96, botY); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,180,0.35)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(158, 626); ctx.lineTo(96, botY); ctx.stroke();
    ['rgba(255,220,180,0.18)', 'rgba(50,32,18,0.20)', 'rgba(255,220,180,0.12)'].forEach(function (band, i) {
      var yy = 740 + i * 150;
      ctx.fillStyle = band; ctx.beginPath();
      ctx.moveTo(150 - i * 18, yy); ctx.lineTo(roadCentreX() - roadHalfAt(yy) + 6, yy);
      ctx.lineTo(roadCentreX() - roadHalfAt(yy + 62) + 6, yy + 62); ctx.lineTo(142 - i * 18, yy + 62);
      ctx.closePath(); ctx.fill();
    });
    pine(196, 1010, 1.0, true); pine(52, 880, 0.8, false);
    // ---- road trapezoid with asphalt shading
    var roadGrad = ctx.createLinearGradient(0, topY, 0, botY);
    roadGrad.addColorStop(0, '#5b5b68'); roadGrad.addColorStop(1, '#3c3c46');
    ctx.beginPath();
    ctx.moveTo(roadCentreX() - roadHalfAt(topY), topY);
    ctx.lineTo(roadCentreX() + roadHalfAt(topY), topY);
    ctx.lineTo(roadCentreX() + roadHalfAt(botY), botY);
    ctx.lineTo(roadCentreX() - roadHalfAt(botY), botY);
    ctx.closePath(); ctx.fillStyle = roadGrad; ctx.fill();
    // scrolling asphalt speckle + cracks (deterministic by distance)
    for (var sp = 0; sp < 90; sp++) {
      var aheadM = ((sp * 37.7 - state.distance) % 460 + 460) % 460;
      var sy2 = yForAhead(aheadM);
      if (sy2 < topY || sy2 > botY) continue;
      var halfS = roadHalfAt(sy2);
      var sx2 = roadCentreX() + (((sp * 173) % 160) / 80 - 1) * halfS * 0.92;
      ell(sx2, sy2, 2 + halfS / 90, 1.4 + halfS / 140,
          sp % 3 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.22)');
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.30)'; ctx.lineWidth = 3;
    for (var cr = 0; cr < 5; cr++) {
      var ca2 = ((cr * 97 - state.distance) % 460 + 460) % 460;
      var cy2 = yForAhead(ca2), ch2 = roadHalfAt(cy2);
      var cx2 = roadCentreX() + ((cr % 3) - 1) * ch2 * 0.45;
      ctx.beginPath(); ctx.moveTo(cx2, cy2);
      ctx.lineTo(cx2 + ch2 * 0.16, cy2 + 14); ctx.lineTo(cx2 + ch2 * 0.05, cy2 + 30); ctx.stroke();
    }
    // edge lines: left red/white rumble strip, right solid white
    for (var seg = 0; seg < 24; seg++) {
      var a0 = seg * 20 - (state.distance % 40), a1 = a0 + 20;
      var y0 = yForAhead(a0), y1 = yForAhead(a1);
      if (y0 < topY - 30) continue;
      ctx.fillStyle = seg % 2 ? '#dc2626' : '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(roadCentreX() - roadHalfAt(Math.max(topY, y0)), Math.max(topY, y0));
      ctx.lineTo(roadCentreX() - roadHalfAt(Math.max(topY, y0)) + 13, Math.max(topY, y0));
      ctx.lineTo(roadCentreX() - roadHalfAt(Math.max(topY, y1)) + 13, Math.max(topY, y1));
      ctx.lineTo(roadCentreX() - roadHalfAt(Math.max(topY, y1)), Math.max(topY, y1));
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(248,250,252,0.9)'; ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(roadCentreX() + roadHalfAt(topY) - 8, topY);
    ctx.lineTo(roadCentreX() + roadHalfAt(botY) - 8, botY); ctx.stroke();
    // centre dashes as perspective quads, scrolling
    for (var dsh = 0; dsh < 16; dsh++) {
      var da0 = dsh * 30 - (state.distance % 30), da1 = da0 + 15;
      var dy0 = yForAhead(da0), dy1 = yForAhead(da1);
      if (dy0 < topY) continue;
      var dw0 = 3 + roadHalfAt(dy0) / 42, dw1 = 3 + roadHalfAt(Math.max(topY, dy1)) / 42;
      ctx.fillStyle = 'rgba(250,204,21,0.92)';
      ctx.beginPath();
      ctx.moveTo(roadCentreX() - dw0, dy0); ctx.lineTo(roadCentreX() + dw0, dy0);
      ctx.lineTo(roadCentreX() + dw1, Math.max(topY, dy1)); ctx.lineTo(roadCentreX() - dw1, Math.max(topY, dy1));
      ctx.closePath(); ctx.fill();
    }
    // reflector posts along the mountain side
    for (var rp = 0; rp < 8; rp++) {
      var ra2 = rp * 60 - (state.distance % 60);
      var ry = yForAhead(ra2);
      if (ry < 90) continue;
      var rx2 = roadCentreX() + roadHalfAt(ry) + 16, rs = roadHalfAt(ry) / 300;
      ctx.fillStyle = '#e5e7eb'; ctx.fillRect(rx2 - 4 * rs, ry - 44 * rs, 8 * rs, 46 * rs);
      circ(rx2, ry - 40 * rs, 7 * rs, '#ef4444');
      circ(rx2 - 2 * rs, ry - 42 * rs, 2.4 * rs, '#fff');
    }
    // curve warning sign (right, scrolling past)
    var signAhead = ((260 - state.distance) % 520 + 520) % 520;
    if (signAhead < 420) {
      var sgy = yForAhead(signAhead), sgs = Math.max(0.35, roadHalfAt(sgy) / 300);
      var sgx = roadCentreX() + roadHalfAt(sgy) + 74 * sgs;
      ctx.fillStyle = '#9ca3af'; ctx.fillRect(sgx - 4 * sgs, sgy - 66 * sgs, 8 * sgs, 68 * sgs);
      ctx.save(); ctx.translate(sgx, sgy - 96 * sgs); ctx.rotate(Math.PI / 4);
      rr(-34 * sgs, -34 * sgs, 68 * sgs, 68 * sgs, 9 * sgs, '#f59e0b');
      rr(-27 * sgs, -27 * sgs, 54 * sgs, 54 * sgs, 7 * sgs, '#fbbf24');
      ctx.restore();
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 7 * sgs; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sgx + 14 * sgs, sgy - 74 * sgs);
      ctx.quadraticCurveTo(sgx - 16 * sgs, sgy - 92 * sgs, sgx - 4 * sgs, sgy - 116 * sgs); ctx.stroke();
      ctx.fillStyle = '#1f2937';
      ctx.beginPath(); ctx.moveTo(sgx - 16 * sgs, sgy - 108 * sgs); ctx.lineTo(sgx - 2 * sgs, sgy - 128 * sgs);
      ctx.lineTo(sgx + 8 * sgs, sgy - 106 * sgs); ctx.closePath(); ctx.fill();
    }
    // ---- guard rails: posts, double beam, reflectors, name tags
    var railTags = 0;
    state.rails.forEach(function (r) {
      if (r.end < state.distance) return;
      var ry0 = yForAhead(Math.max(0, r.start - state.distance));
      var ry1 = yForAhead(Math.max(0, r.end - state.distance));
      if (ry1 < 40) return;
      ry0 = Math.min(botY, ry0); ry1 = Math.max(40, ry1);
      var ex0 = roadCentreX() - roadHalfAt(ry0) - 14;
      var ex1 = roadCentreX() - roadHalfAt(ry1) - 14;
      // posts
      for (var py = ry1; py <= ry0; py += 46) {
        var pxp = roadCentreX() - roadHalfAt(py) - 14, ps = roadHalfAt(py) / 300;
        rr(pxp - 6 * ps, py - 40 * ps, 12 * ps, 44 * ps, 3 * ps, '#78716c');
        rr(pxp - 8 * ps, py - 46 * ps, 16 * ps, 10 * ps, 3 * ps, '#57534e');
      }
      // double beam
      [38, 20].forEach(function (lift, bi) {
        ctx.strokeStyle = bi === 0 ? '#fbbf24' : '#f59e0b';
        ctx.lineWidth = bi === 0 ? 13 : 10; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex1, ry1 - lift * roadHalfAt(ry1) / 300);
        ctx.lineTo(ex0, ry0 - lift * roadHalfAt(ry0) / 300); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(ex1, ry1 - lift * roadHalfAt(ry1) / 300 - 4);
        ctx.lineTo(ex0, ry0 - lift * roadHalfAt(ry0) / 300 - 4); ctx.stroke();
      });
      for (var rpy = ry1 + 22; rpy <= ry0; rpy += 92) {
        var rpx = roadCentreX() - roadHalfAt(rpy) - 14;
        circ(rpx, rpy - 38 * roadHalfAt(rpy) / 300, 6.5, '#ef4444');
        circ(rpx - 2, rpy - 40 * roadHalfAt(rpy) / 300, 2.2, '#fff');
      }
      if (r.gifter && railTags < 2) { railTags++;
        nameTag('🛡️ ' + r.gifter, (ex0 + ex1) / 2 - 60, (ry0 + ry1) / 2 - 34 - railTags * 8, 0.95); }
    });
    // ---- checkpoint arches + delivery arch
    function arch(ahead, label, done, checkered) {
      if (ahead < 0 || ahead > 460) return;
      var y = yForAhead(ahead), half = roadHalfAt(y), s = Math.max(0.3, half / 300);
      var lx = roadCentreX() - half - 12, rx3 = roadCentreX() + half + 12;
      var topArch = y - 150 * s;
      ctx.fillStyle = done ? '#16a34a' : '#475569';
      ctx.fillRect(lx - 7 * s, topArch, 14 * s, 152 * s);
      ctx.fillRect(rx3 - 7 * s, topArch, 14 * s, 152 * s);
      if (checkered) {
        for (var ci = 0; ci < 12; ci++) {
          ctx.fillStyle = ci % 2 ? '#111827' : '#f8fafc';
          ctx.fillRect(lx + ci * (rx3 - lx) / 12, topArch - 26 * s, (rx3 - lx) / 12, 26 * s);
        }
      } else {
        rr(lx - 8 * s, topArch - 30 * s, rx3 - lx + 16 * s, 32 * s, 9 * s, done ? '#22c55e' : '#f8fafc');
      }
      var flagCols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'];
      for (var fi = 0; fi < 9; fi++) {
        var fx2 = lx + (fi + 0.5) * (rx3 - lx) / 9;
        ctx.fillStyle = flagCols[fi % 5];
        ctx.beginPath(); ctx.moveTo(fx2 - 13 * s, topArch + 2);
        ctx.lineTo(fx2 + 13 * s, topArch + 2); ctx.lineTo(fx2, topArch + 30 * s);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = done ? '#fff' : '#1e293b';
      if (checkered) {
        rr(roadCentreX() - 118 * s, topArch - 74 * s, 236 * s, 44 * s, 12 * s, 'rgba(15,12,35,0.78)');
        ctx.fillStyle = '#4ade80';
      }
      ctx.font = '900 ' + Math.round(30 * s) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, roadCentreX(), topArch - (checkered ? 42 : 7) * s);
      ctx.strokeStyle = done ? 'rgba(34,197,94,0.9)' : 'rgba(248,250,252,0.85)';
      ctx.lineWidth = 6 * s; ctx.setLineDash([18 * s, 12 * s]);
      ctx.beginPath(); ctx.moveTo(roadCentreX() - half, y); ctx.lineTo(roadCentreX() + half, y); ctx.stroke();
      ctx.setLineDash([]);
    }
    checkpointDistances().forEach(function (d, i) {
      arch(d - state.distance, '🚩 CP' + (i + 1), i < state.checkpointIdx, false);
    });
    arch(SETTINGS.roadLengthM - state.distance, '🏁 DELIVERY', false, true);
    // ---- rocks (one name tag per gifter)
    var rockTagged = {}, rockTagCount = 0;
    state.rocks.forEach(function (rk, idx) {
      var ahead = rk.pos - state.distance;
      if (ahead < -20 || ahead > 460) return;
      var y = yForAhead(ahead), half = roadHalfAt(y);
      var rx4 = roadCentreX() + rk.lane * half * 0.85;
      var s = Math.max(0.32, half / 290);
      drawRock(rx4, y, s, idx);
      if (rk.gifter && !rockTagged[rk.gifter] && ahead < 320 && rockTagCount < 3) {
        rockTagged[rk.gifter] = true; rockTagCount++;
        nameTag(rk.gifter, rx4, y - 52 * s, s);
      }
    });
    // ---- goats
    var goatTags = 0;
    state.goats.forEach(function (g) {
      var ahead = g.pos - state.distance;
      if (ahead < -20 || ahead > 460) return;
      var y = yForAhead(ahead), half = roadHalfAt(y);
      var gx = roadCentreX() + g.lane * half * 0.85;
      var s = Math.max(0.34, half / 285);
      drawGoat(gx, y, s, t, g.phase);
      if (ahead < 330 && goatTags < 2) { goatTags++; nameTag(g.gifter, gx, y - 118 * s, s); }
    });
    // ---- truck + very long trailer (chase cam)
    var truckHalf = roadHalfAt(TRUCK_Y);
    var truckX = roadCentreX() + state.offset * truckHalf * 0.85;
    var trailerX = roadCentreX() + (state.offset - state.swing * 0.55) * truckHalf * 0.85;
    var trailerY = TRUCK_Y - 205;
    var fallen = state.status === 'fallen';
    var delivered = state.status === 'delivered';
    var shake = fallen ? Math.sin(t / 60) * 4 : (state.speed > 2 ? Math.sin(t / 90) * 1.6 : 0);
    var rigTilt = fallen ? -0.16 : state.swing * 0.05;
    // exhaust smoke + wheel dust (spawned in draw, presentation only)
    if (state.status === 'driving' && state.speed > 3 && t - (fx.lastSmokeAt || 0) > 130) {
      fx.lastSmokeAt = t;
      fx.smoke.push({ x: truckX + 104, y: TRUCK_Y - 128, r: 9, life: 1,
                      vx: 0.7 + Math.random() * 0.7, vy: -(1.5 + Math.random()) });
      if (state.speed > 13) fx.dust.push({ x: trailerX - 120, y: trailerY + 96, r: 10, life: 1, vx: -1.6, vy: 0.7 });
    }
    fx.smoke = fx.smoke.filter(function (p) { return p.life > 0; });
    fx.smoke.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.r += 0.55; p.life -= 0.02;
      circ(p.x, p.y, p.r, 'rgba(226,232,240,' + (0.4 * p.life).toFixed(2) + ')');
    });
    fx.dust = fx.dust.filter(function (p) { return p.life > 0; });
    fx.dust.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.r += 0.8; p.life -= 0.028;
      circ(p.x, p.y, p.r, 'rgba(214,190,150,' + (0.35 * p.life).toFixed(2) + ')');
    });
    ctx.save();
    ctx.translate(540, TRUCK_Y); ctx.rotate(rigTilt); ctx.translate(-540, -TRUCK_Y + shake);
    ell(trailerX, trailerY + 104, 190, 24, 'rgba(0,0,0,0.38)');
    ell(truckX, TRUCK_Y + 84, 140, 20, 'rgba(0,0,0,0.4)');
    // trailer body (swings)
    ctx.save();
    ctx.translate(trailerX, trailerY); ctx.rotate(state.swing * 0.26 + (fallen ? -0.12 : 0));
    var tg = ctx.createLinearGradient(0, -92, 0, 84);
    tg.addColorStop(0, '#dc2626'); tg.addColorStop(0.5, '#b91c1c'); tg.addColorStop(1, '#7f1d1d');
    rr(-168, -92, 336, 176, 16, tg);
    rr(-168, -92, 336, 30, 16, '#f8fafc');                    // roof
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(-168, -66, 336, 7);
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 3;  // corrugation
    for (var cxx = -140; cxx <= 140; cxx += 28) {
      ctx.beginPath(); ctx.moveTo(cxx, -58); ctx.lineTo(cxx, 78); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.20)';
    for (var cxx2 = -126; cxx2 <= 140; cxx2 += 28) {
      ctx.beginPath(); ctx.moveTo(cxx2, -58); ctx.lineTo(cxx2, 78); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-3, -58, 6, 142);  // rear door seam
    [-150, 150].forEach(function (hx2) {                       // door hinges + handles
      rr(hx2 - 8, -44, 16, 26, 4, '#d1d5db'); rr(hx2 - 8, 34, 16, 26, 4, '#d1d5db');
    });
    rr(-34, 32, 14, 30, 6, '#e5e7eb'); rr(20, 32, 14, 30, 6, '#e5e7eb');
    // sign board
    rr(-132, -54, 264, 82, 13, '#fff7e6');
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 5; ctx.strokeRect(-132, -54, 264, 82);
    ctx.fillStyle = '#b91c1c'; ctx.font = '900 42px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LONG HAUL', 0, -12);
    ctx.fillStyle = '#92400e'; ctx.font = '800 19px system-ui, sans-serif';
    ctx.fillText('★ CLIFFSIDE DELIVERY CO. ★', 0, 16);
    // hazard stripes + taillights + plate
    for (var hz = 0; hz < 12; hz++) {
      ctx.fillStyle = hz % 2 ? '#111827' : '#f59e0b';
      ctx.save(); ctx.beginPath(); ctx.rect(-168 + hz * 28, 58, 28, 26); ctx.clip();
      ctx.translate(-168 + hz * 28 + 14, 71); ctx.rotate(0.7); ctx.fillRect(-22, -22, 44, 44);
      ctx.restore();
    }
    [-146, 146].forEach(function (lx2) {
      circ(lx2, 44, 17, 'rgba(239,68,68,0.35)');
      circ(lx2, 44, 11, '#ef4444'); circ(lx2 - 3, 40, 4, '#fecaca');
      circ(lx2, 70, 8, '#f59e0b');
    });
    // mudflaps + wheels
    rr(-158, 76, 52, 40, 7, '#1f2937'); rr(106, 76, 52, 40, 7, '#1f2937');
    ctx.fillStyle = '#f59e0b'; ctx.font = '900 19px system-ui, sans-serif';
    ctx.fillText('★', -132, 102); ctx.fillText('★', 132, 102);
    wheel(-122, 92, 34, t); wheel(122, 92, 34, t);
    ctx.restore();
    // hitch chains
    ctx.strokeStyle = '#374151'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(trailerX - 26, trailerY + 82); ctx.lineTo(truckX - 8, TRUCK_Y - 66); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(trailerX + 26, trailerY + 82); ctx.lineTo(truckX + 8, TRUCK_Y - 66); ctx.stroke();
    circ(truckX, TRUCK_Y - 66, 11, '#6b7280');
    // cab (rear view): exhaust stack, mirrors, window + driver, lights, bumper
    rr(truckX + 92, TRUCK_Y - 138, 17, 96, 7, '#9ca3af');
    rr(truckX + 88, TRUCK_Y - 148, 25, 16, 6, '#6b7280');
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 3;
    [TRUCK_Y - 118, TRUCK_Y - 96, TRUCK_Y - 74].forEach(function (ey) {
      ctx.beginPath(); ctx.moveTo(truckX + 92, ey); ctx.lineTo(truckX + 109, ey); ctx.stroke();
    });
    var cg = ctx.createLinearGradient(0, TRUCK_Y - 96, 0, TRUCK_Y + 74);
    cg.addColorStop(0, '#3b82f6'); cg.addColorStop(1, '#1e40af');
    rr(truckX - 102, TRUCK_Y - 96, 204, 168, 20, cg);
    rr(truckX - 102, TRUCK_Y - 96, 204, 24, 20, '#60a5fa');
    [-96, 96].forEach(function (mx) {                          // mirrors
      limb(truckX + mx * 0.92, TRUCK_Y - 70, truckX + mx * 1.18, TRUCK_Y - 82,
           truckX + mx * 1.24, TRUCK_Y - 62, 8, '#1f2937');
      rr(truckX + mx * 1.24 - 13, TRUCK_Y - 88, 26, 48, 8, '#111827');
      rr(truckX + mx * 1.24 - 9, TRUCK_Y - 84, 18, 40, 6, '#bae6fd');
    });
    // rear window with the driver
    rr(truckX - 78, TRUCK_Y - 82, 156, 82, 14, '#0f2a4a');
    rr(truckX - 78, TRUCK_Y - 82, 156, 82, 14, 'rgba(186,230,253,0.35)');
    var drvX = truckX - 8, drvY = TRUCK_Y - 34;
    ell(drvX, drvY + 44, 44, 30, '#f59e0b');                   // hi-vis shoulders
    ctx.fillStyle = '#d1d5db'; ctx.fillRect(drvX - 40, drvY + 34, 80, 9);
    circ(drvX - 40, drvY - 2, 11, '#eeb287'); circ(drvX + 40, drvY - 2, 11, '#eeb287');
    ell(drvX, drvY, 41, 45, '#f2c094');                        // face
    ctx.fillStyle = '#dc2626';                                 // cap
    ctx.beginPath(); ctx.ellipse(drvX, drvY - 26, 44, 27, 0, Math.PI, 0); ctx.fill();
    ell(drvX, drvY - 24, 52, 11, '#b91c1c');
    circ(drvX, drvY - 52, 8, '#f59e0b');
    ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('GO!', drvX, drvY - 34);
    var worried = Math.abs(state.offset) > 0.72 && state.status === 'driving';
    ctx.strokeStyle = '#3b2416'; ctx.lineCap = 'round';
    if (fallen) {                                              // dizzy X eyes
      ctx.lineWidth = 5;
      [[-17, -4], [17, -4]].forEach(function (ex) {
        ctx.beginPath(); ctx.moveTo(drvX + ex[0] - 8, drvY + ex[1] - 8);
        ctx.lineTo(drvX + ex[0] + 8, drvY + ex[1] + 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(drvX + ex[0] + 8, drvY + ex[1] - 8);
        ctx.lineTo(drvX + ex[0] - 8, drvY + ex[1] + 8); ctx.stroke();
      });
      circ(drvX, drvY + 24, 9, '#7c2d12');
    } else if (delivered) {                                    // happy closed eyes + grin
      ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.arc(drvX - 17, drvY + 2, 10, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(drvX + 17, drvY + 2, 10, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.fillStyle = '#7c2d12';
      ctx.beginPath(); ctx.arc(drvX, drvY + 16, 16, 0.08 * Math.PI, 0.92 * Math.PI); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(drvX - 13, drvY + 17, 26, 6);
    } else {
      var look = Math.max(-6, Math.min(6, state.offset * 8));
      ell(drvX - 17, drvY - 2, 10, 11, '#fff'); ell(drvX + 17, drvY - 2, 10, 11, '#fff');
      circ(drvX - 17 + look, drvY - 1, 5.4, '#2b1a0e'); circ(drvX + 17 + look, drvY - 1, 5.4, '#2b1a0e');
      circ(drvX - 15 + look, drvY - 4, 2, '#fff'); circ(drvX + 19 + look, drvY - 4, 2, '#fff');
      ctx.lineWidth = 5;
      if (worried) {
        ctx.beginPath(); ctx.moveTo(drvX - 27, drvY - 22); ctx.lineTo(drvX - 8, drvY - 15); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(drvX + 27, drvY - 22); ctx.lineTo(drvX + 8, drvY - 15); ctx.stroke();
        ctx.beginPath();                                       // wavy mouth
        for (var wm = 0; wm <= 4; wm++) {
          var wx2 = drvX - 16 + wm * 8, wy2 = drvY + 24 + (wm % 2 ? -4 : 4);
          if (wm === 0) ctx.moveTo(wx2, wy2); else ctx.lineTo(wx2, wy2);
        }
        ctx.stroke();
        ell(drvX + 46, drvY - 16 + (t / 6) % 26, 6, 9, 'rgba(125,211,252,0.95)'); // sweat drop
      } else {
        ctx.beginPath(); ctx.arc(drvX - 17, drvY - 12, 11, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
        ctx.beginPath(); ctx.arc(drvX + 17, drvY - 12, 11, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
        ctx.beginPath(); ctx.arc(drvX, drvY + 14, 15, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
      }
    }
    ell(drvX - 29, drvY + 15, 10, 6.5, 'rgba(244,114,182,0.55)');
    ell(drvX + 29, drvY + 15, 10, 6.5, 'rgba(244,114,182,0.55)');
    // window shine
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.beginPath(); ctx.moveTo(truckX - 70, TRUCK_Y - 82); ctx.lineTo(truckX - 28, TRUCK_Y - 82);
    ctx.lineTo(truckX - 58, TRUCK_Y); ctx.lineTo(truckX - 78, TRUCK_Y); ctx.closePath(); ctx.fill();
    // cab details: stripe, lights, plate, bumper, wheels
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(truckX - 102, TRUCK_Y + 8, 204, 13);
    [-80, 80].forEach(function (lx3) {
      circ(truckX + lx3, TRUCK_Y + 40, 16, 'rgba(239,68,68,0.35)');
      circ(truckX + lx3, TRUCK_Y + 40, 10.5, '#ef4444');
      circ(truckX + lx3 - 3, TRUCK_Y + 36, 3.6, '#fecaca');
    });
    rr(truckX - 40, TRUCK_Y + 28, 80, 28, 6, '#f8fafc');
    ctx.fillStyle = '#1e293b'; ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText('HAUL-1', truckX, TRUCK_Y + 49);
    rr(truckX - 112, TRUCK_Y + 60, 224, 22, 9, '#374151');
    rr(truckX - 112, TRUCK_Y + 60, 224, 8, 4, '#6b7280');
    wheel(truckX - 72, TRUCK_Y + 78, 30, t); wheel(truckX + 72, TRUCK_Y + 78, 30, t);
    // speed lines while boosted
    if (t < state.boostUntil && state.status === 'driving') {
      ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      for (var sli = 0; sli < 6; sli++) {
        var slx = truckX + (sli % 2 ? 1 : -1) * (150 + (sli * 37) % 70);
        var sly = TRUCK_Y - 180 + ((sli * 83 + t / 3) % 300);
        ctx.beginPath(); ctx.moveTo(slx, sly); ctx.lineTo(slx, sly + 58); ctx.stroke();
      }
    }
    // rail-save sparks
    if (state.offset <= -0.98 && railCovering(state.distance)) {
      for (var ski = 0; ski < 7; ski++) {
        var ska = (t / 90 + ski * 0.9) % 6.28;
        circ(truckX - 118 + Math.cos(ska) * 30, TRUCK_Y - 30 + Math.sin(ska) * 42,
             5.5, ski % 2 ? '#fbbf24' : '#fff7cc');
      }
    }
    ctx.restore();
    // dizzy stars circling after a fall
    if (fallen) {
      for (var dsi = 0; dsi < 5; dsi++) {
        var dsa = t / 420 + dsi * 1.257;
        var dsx = truckX + Math.cos(dsa) * 92, dsy = TRUCK_Y - 128 + Math.sin(dsa) * 24;
        ctx.fillStyle = '#fde047'; ctx.font = '34px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('★', dsx, dsy);
      }
    }
    // confetti / burst particles
    fx.parts = fx.parts.filter(function (pt) { return pt.life > 0; });
    fx.parts.forEach(function (pt) {
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.15; pt.vx *= 0.985;
      pt.life -= pt.decay; pt.rot += pt.vr;
      ctx.save(); ctx.globalAlpha = Math.max(0, pt.life);
      ctx.translate(pt.x, pt.y); ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color; ctx.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
      ctx.restore();
    });
    // ---- layered fog banks (density from state.fogLevel)
    var fogA = state.fogLevel;
    for (var fbi = 0; fbi < 5; fbi++) {
      var fy = 300 + fbi * 168;
      var fxOff = Math.sin(t / 3600 + fbi * 1.9) * 190;
      ell(540 + fxOff, fy, 470, 40, 'rgba(230,235,245,' + (fogA * 0.24).toFixed(2) + ')');
      ell(360 - fxOff * 0.7, fy + 30, 340, 32, 'rgba(230,235,245,' + (fogA * 0.18).toFixed(2) + ')');
    }
    var fogTop = ctx.createLinearGradient(0, 0, 0, 430);
    fogTop.addColorStop(0, 'rgba(226,232,240,' + (fogA * 0.5).toFixed(2) + ')');
    fogTop.addColorStop(1, 'rgba(226,232,240,0)');
    ctx.fillStyle = fogTop; ctx.fillRect(0, 0, W, 430);
    // vignette
    var vg = ctx.createRadialGradient(540, 560, 420, 540, 560, 860);
    vg.addColorStop(0, 'rgba(10,8,30,0)'); vg.addColorStop(1, 'rgba(10,8,30,0.34)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  function renderHud() {
    deliveriesEl.textContent = '📦 ' + state.deliveries + ' deliver' + (state.deliveries === 1 ? 'y' : 'ies');
    checkpointEl.textContent = '🚩 Checkpoint ' + state.checkpointIdx + '/' + SETTINGS.checkpointCount;
    speedEl.textContent = '💨 ' + Math.round(state.speed * 3.6) + ' km/h';
    railsEl.textContent = '🛡️ ' + railsAhead() + ' rails ahead';
    fallsEl.textContent = '💥 ' + state.falls + ' fall' + (state.falls === 1 ? '' : 's');
    progress.set(state.distance, SETTINGS.roadLengthM);
    progress.setLabel('Distance to delivery — run #' + (state.deliveries + 1) + (state.difficulty > 1 ? ' (harder ×' + state.difficulty + ')' : ''));
    fogEl.style.opacity = String(Math.min(0.85, state.fogLevel) * 0.35);
    warningEl.classList.toggle('hidden', !(state.status === 'driving' && Math.abs(state.offset) > 0.75));
    var icons = [];
    if (state.goats.length) icons.push('🐐 ×' + state.goats.length);
    if (state.rocks.length) icons.push('🪨 ×' + state.rocks.length);
    if (state.fogLevel > 0.5) icons.push('🌫️ thick fog');
    hazardsEl.textContent = icons.join('   ');
    hazardsEl.style.display = icons.length ? 'block' : 'none';
  }

  // ------------------------------------------------------------ actions
  function addRail(gifter) {
    if (railsAhead() >= SETTINGS.railMaxAhead) {
      feed.push({ viewer: null, text: '🛡️ rail cap reached (' + SETTINGS.railMaxAhead + ' ahead) — gift held, thank you!' });
      return false;
    }
    var start = state.distance + 40;
    state.rails.push({ start: start, end: start + SETTINGS.railLengthM, side: 'left', gifter: gifter || '' });
    state.totalRails++;
    burst(roadCentreX() - roadHalfAt(yForAhead(90)) - 14, yForAhead(90) - 40,
          ['#fbbf24', '#fde68a', '#fff'], 16, 3.2);
    return true;
  }
  function sendGoat(gifter) {
    state.goats.push({
      pos: state.distance + 180 + Math.random() * 120,
      lane: (Math.random() * 1.4 - 0.7), gifter: gifter || '', phase: Math.random() * 6
    });
    state.totalHazards++;
    feed.push({ viewer: null, text: '🐐 ' + (gifter || 'someone') + ' sent a GOAT onto the road!' });
    burst(540, 520, ['#d6be96', '#f5efe2', '#a8a29e'], 18, 3);
    TikLive.audio.beep(300, 200);
  }
  function sendRockfall(gifter) {
    for (var i = 0; i < 3; i++) {
      state.rocks.push({
        pos: state.distance + 150 + i * 55 + Math.random() * 30,
        lane: (Math.random() * 1.5 - 0.75), gifter: gifter || ''
      });
    }
    state.totalHazards++;
    feed.push({ viewer: null, text: '🪨 ' + (gifter || 'someone') + ' sent a ROCKFALL ahead!' });
    burst(540, 470, ['#a8a29e', '#78716c', '#d6be96'], 22, 3.6);
    TikLive.audio.thud();
  }
  function sendFog(gifter) {
    state.fogLevel = Math.min(SETTINGS.fogMax, state.fogLevel + 0.35);
    state.totalHazards++;
    feed.push({ viewer: null, text: '🌫️ ' + (gifter || 'someone') + ' thickened the fog — visibility down for a few seconds!' });
  }
  function fall(reason) {
    if (state.status !== 'driving') return;
    state.status = 'fallen';
    state.statusAt = Date.now();
    state.falls++;
    state.fallReason = reason;
    var at = Math.round(state.distance);
    document.getElementById('ch-fall-sub').textContent =
      (reason === 'trailer' ? 'The trailer swung too far and dragged the truck off!' : 'The truck went over the cliff edge!') +
      ' Distance reached: ' + TikLive.fmtNum(at) + ' m. Restarting from the last checkpoint…';
    fallOverlayEl.classList.remove('hidden');
    statusEl.textContent = '💥 OFF THE CLIFF at ' + TikLive.fmtNum(at) + ' m — restarting from checkpoint…';
    TikLive.audio.sad();
    setTimeout(function () { TikLive.audio.thud(); }, 400);
    feed.push({ viewer: null, text: '💥 OFF THE CLIFF at ' + TikLive.fmtNum(at) + ' m!' });
    burst(540, 820, ['#fde047', '#f59e0b', '#fff'], 30, 4.4);
    save();
  }
  function restartFromCheckpoint() {
    fallOverlayEl.classList.add('hidden');
    var cps = checkpointDistances();
    var restartAt = 0;
    if (SETTINGS.checkpointRestart && state.checkpointIdx > 0) restartAt = cps[state.checkpointIdx - 1];
    state.distance = restartAt;
    state.offset = 0;
    state.swing = 0;
    state.speed = 0;
    state.goats = [];
    state.rocks = [];
    state.fogLevel = SETTINGS.fogBaseline;
    state.status = 'driving';
    state.statusAt = Date.now();
    state.graceUntil = Date.now() + 2000; // brief no-fall grace so the restart isn't an instant re-fall
    statusEl.textContent = 'Back on the road at checkpoint ' + state.checkpointIdx + ' — drive carefully!';
    renderHud();
    save();
  }
  function deliver() {
    state.status = 'delivered';
    state.statusAt = Date.now();
    state.deliveries++;
    document.getElementById('ch-delivery-sub').textContent =
      'Run #' + state.deliveries + ' delivered! ' + TikLive.fmtNum(SETTINGS.roadLengthM) +
      ' m hauled with ' + state.falls + ' fall' + (state.falls === 1 ? '' : 's') + ' tonight. Next run: narrower road, thicker fog.';
    deliveryOverlayEl.classList.remove('hidden');
    statusEl.textContent = '🎉 DELIVERY COMPLETE! Next run gets harder…';
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎉 DELIVERY COMPLETE — run #' + state.deliveries + '!' });
    burst(540, 640, ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'], 80, 6.4);
    save();
  }
  function nextRun() {
    deliveryOverlayEl.classList.add('hidden');
    state.difficulty++;
    state.distance = 0;
    state.offset = 0;
    state.swing = 0;
    state.speed = 0;
    state.checkpointIdx = 0;
    state.goats = [];
    state.rocks = [];
    state.rails = [];
    state.fogLevel = Math.min(SETTINGS.fogMax, SETTINGS.fogBaseline + 0.1 * (state.difficulty - 1));
    state.status = 'driving';
    state.statusAt = Date.now();
    statusEl.textContent = 'Run #' + (state.deliveries + 1) + ' — harder road, thicker fog. Drive!';
    renderHud();
    save();
  }
  function save() {
    store.save({
      distance: Math.round(state.distance), deliveries: state.deliveries,
      falls: state.falls, checkpointIdx: state.checkpointIdx,
      totalGifts: state.totalGifts, totalLikes: state.totalLikes,
      difficulty: state.difficulty
    });
  }

  // ------------------------------------------------------------ main tick (100ms)
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses the truck; resume on reconnect
    var now = Date.now();
    if (state.status === 'fallen' && now - state.statusAt >= SETTINGS.fallPenaltyMs) { restartFromCheckpoint(); return; }
    if (state.status === 'delivered' && now - state.statusAt >= SETTINGS.deliveryPauseMs) { nextRun(); return; }
    if (state.status !== 'driving') { draw(); return; }
    var dt = 0.1;
    // speed: base + like boost, eased up from a stop
    var target = SETTINGS.baseSpeedMps + (now < state.boostUntil ? SETTINGS.likeBoostMps : 0);
    state.speed += (target - state.speed) * 0.08;
    state.distance += state.speed * dt;
    // steering: auto-drive pulls toward centre, manual input nudges, drift pushes out
    var drift = (Math.random() - 0.5) * 2 * SETTINGS.driftPerSec * state.difficulty * dt;
    var steer = 0;
    if (SETTINGS.autoDrive) steer = -state.offset * SETTINGS.steeringSensitivity * dt * 2;
    steer += state.steerInput * SETTINGS.steeringSensitivity * dt * 2.4;
    state.offset += drift + steer;
    state.steerInput *= 0.9;
    // trailer swing follows lateral movement, then settles
    state.swing += (state.offset - state.swing) * 0.12;
    state.swing *= 0.985;
    // mountain wall (right): bounce back with a speed penalty
    if (state.offset > EDGE_LIMIT) {
      state.offset = EDGE_LIMIT;
      state.speed *= 0.9;
      state.swing += 0.15;
    }
    // cliff edge (left): a rail (or restart grace) saves the truck, otherwise it falls
    if (state.offset < -EDGE_LIMIT) {
      var rail = railCovering(state.distance);
      if (rail || now < state.graceUntil) {
        state.offset = -EDGE_LIMIT;
        state.speed *= 0.95;
        state.swing += 0.1;
      } else {
        fall('cliff');
        draw(); renderHud(); return;
      }
    }
    if (Math.abs(state.swing) > 1.25 && now >= state.graceUntil) { fall('trailer'); draw(); renderHud(); return; }
    // goats wander; hitting one knocks the trailer
    for (var gi = state.goats.length - 1; gi >= 0; gi--) {
      var g = state.goats[gi];
      g.lane += Math.sin(now / 700 + g.phase) * 0.004;
      if (g.pos < state.distance - 50) { state.goats.splice(gi, 1); continue; }
      if (Math.abs(g.pos - state.distance) < 14 && Math.abs(g.lane - state.offset) < 0.35) {
        state.goats.splice(gi, 1);
        state.swing += (state.offset >= 0 ? 0.7 : -0.7);
        state.speed *= 0.7;
        feed.push({ viewer: null, text: '🐐 GOAT HIT! The trailer swings wildly!' });
        TikLive.audio.beep(500, 250);
      }
    }
    // rocks: hitting one slows the truck and whips the trailer
    for (var ri = state.rocks.length - 1; ri >= 0; ri--) {
      var rk = state.rocks[ri];
      if (rk.pos < state.distance - 50) { state.rocks.splice(ri, 1); continue; }
      if (Math.abs(rk.pos - state.distance) < 12 && Math.abs(rk.lane - state.offset) < 0.3) {
        state.rocks.splice(ri, 1);
        state.swing += (state.offset >= 0 ? 0.9 : -0.9);
        state.speed *= 0.6;
        feed.push({ viewer: null, text: '🪨 ROCK HIT! The trailer whips sideways!' });
        TikLive.audio.thud();
      }
    }
    // rails behind the truck are spent
    for (var li = state.rails.length - 1; li >= 0; li--) {
      if (state.rails[li].end < state.distance - 20) state.rails.splice(li, 1);
    }
    // fog thins back toward baseline
    if (state.fogLevel > SETTINGS.fogBaseline) {
      state.fogLevel = Math.max(SETTINGS.fogBaseline, state.fogLevel - SETTINGS.fogDecayPerSec * dt);
    }
    // empty room: a slow baseline of rails keeps the run winnable
    if (railsAhead() < 2 && now - state.lastBaselineRailAt >= SETTINGS.emptyRoomRailIntervalMs) {
      state.lastBaselineRailAt = now;
      if (addRail('Road Crew')) feed.push({ viewer: null, text: '🛡️ Road Crew bolts on a baseline rail segment.' });
    }
    // checkpoints
    var cps = checkpointDistances();
    if (state.checkpointIdx < cps.length && state.distance >= cps[state.checkpointIdx]) {
      state.checkpointIdx++;
      statusEl.textContent = '🚩 Checkpoint ' + state.checkpointIdx + '/' + SETTINGS.checkpointCount + ' reached — nice driving!';
      feed.push({ viewer: null, text: '🚩 Checkpoint ' + state.checkpointIdx + ' reached!' });
      burst(540, 560, ['#22c55e', '#fde68a', '#fff'], 34, 4.6);
      TikLive.audio.chaChing();
      save();
    }
    // delivery
    if (state.distance >= SETTINGS.roadLengthM) { deliver(); draw(); renderHud(); return; }
    statusEl.textContent = 'Hauling… ' + Math.round(state.distance) + ' m / ' + TikLive.fmtNum(SETTINGS.roadLengthM) + ' m' +
      (state.fogLevel > 0.5 ? ' — 🌫️ thick fog!' : '') +
      (Math.abs(state.offset) > 0.75 ? ' — ⚠️ edge!' : '');
    draw();
    renderHud();
  }, 100);

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.lastGifter = ev.viewer.name;
    var tier = ev.tier || TikLive.tier(ev.coins || 0);
    if (tier === 'small') {
      if (SETTINGS.smallTierIsHelp) {
        if (addRail(ev.viewer.name)) {
          feed.push({ viewer: ev.viewer, text: '🛡️ gifted a guard rail segment ahead of the truck!' });
          TikLive.audio.pop();
        }
      } else {
        if (!cooldowns.check('fog', SETTINGS.hazardCooldowns.fog)) {
          state.rateLimited++;
          feed.push({ viewer: ev.viewer, text: '🌫️ fog gift rate-limited — the road is already foggy enough!' });
        } else sendFog(ev.viewer.name);
      }
    } else if (tier === 'medium') {
      var kind;
      if (SETTINGS.mediumTierAlternates) { kind = state.mediumFlip ? 'rockfall' : 'goat'; state.mediumFlip = !state.mediumFlip; }
      else kind = 'goat';
      if (kind === 'goat') {
        if (!cooldowns.check('goat', SETTINGS.hazardCooldowns.goat)) {
          state.rateLimited++;
          feed.push({ viewer: ev.viewer, text: '🐐 goat gift rate-limited — one goat at a time!' });
        } else sendGoat(ev.viewer.name);
      } else {
        if (!cooldowns.check('rockfall', SETTINGS.hazardCooldowns.rockfall)) {
          state.rateLimited++;
          feed.push({ viewer: ev.viewer, text: '🪨 rockfall gift rate-limited — the cliff needs a breather!' });
        } else sendRockfall(ev.viewer.name);
      }
    } else {
      // large: road-crew convoy — rails + clear fog and rocks
      var added = 0;
      for (var i = 0; i < SETTINGS.largeGiftRails; i++) { if (addRail(ev.viewer.name)) added++; }
      state.rocks = [];
      state.fogLevel = SETTINGS.fogBaseline;
      feed.push({ viewer: ev.viewer, text: '🚚💨 ' + ev.viewer.name + ' sent the ROAD-CREW CONVOY: ' + added + ' rails, fog cleared, rocks cleared!' });
      burst(540, 700, ['#fbbf24', '#22c55e', '#3b82f6', '#fff'], 44, 5);
      TikLive.audio.fanfare();
    }
    renderHud();
    save();
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('comment', function (ev) {
    feed.push({ viewer: ev.viewer, text: '💬 "' + (ev.text.length > 60 ? ev.text.slice(0, 60) + '…' : ev.text) + '" — roadside ticker' });
  });
  TikLive.on('follow', function (ev) {
    if (addRail(ev.viewer.name)) {
      feed.push({ viewer: ev.viewer, text: '🎀 new follower — one FREE rail segment, on the house!' });
      TikLive.audio.pop();
    }
    renderHud();
    save();
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — the valley echoes! (ticker only)' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the cliffside — hold on tight! 🚚' });
  });

  // ------------------------------------------------------------ controls
  function steer(dir) { state.steerInput = dir; }
  var leftBtn = document.getElementById('ch-steer-left');
  var rightBtn = document.getElementById('ch-steer-right');
  leftBtn.addEventListener('pointerdown', function () { steer(-1); });
  rightBtn.addEventListener('pointerdown', function () { steer(1); });
  leftBtn.addEventListener('pointerup', function () { state.steerInput = 0; });
  rightBtn.addEventListener('pointerup', function () { state.steerInput = 0; });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') steer(-1);
    else if (e.key === 'ArrowRight') steer(1);
  });

  // ------------------------------------------------------------ boot
  var saved = store.load(1000 * 60 * 60 * 6);
  if (saved && saved.deliveries) state.deliveries = saved.deliveries;
  if (saved && saved.falls) state.falls = saved.falls;
  draw();
  renderHud();
  (function frame() { draw(); requestAnimationFrame(frame); })();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'careful, that trailer is so long!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'goat!! 🐐' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        distance: Math.round(state.distance),
        speed: Math.round(state.speed * 10) / 10,
        offset: Math.round(state.offset * 100) / 100,
        swing: Math.round(state.swing * 100) / 100,
        checkpointIdx: state.checkpointIdx,
        deliveries: state.deliveries,
        falls: state.falls,
        railsAhead: railsAhead(),
        totalRails: state.totalRails,
        totalHazards: state.totalHazards,
        rateLimited: state.rateLimited,
        fogLevel: Math.round(state.fogLevel * 100) / 100,
        goatsActive: state.goats.length,
        rocksActive: state.rocks.length,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        status: state.status,
        difficulty: state.difficulty,
        lastGifter: state.lastGifter
      };
    },
    reset: function () {
      state.distance = 0;
      state.speed = 0;
      state.offset = 0;
      state.swing = 0;
      state.checkpointIdx = 0;
      state.deliveries = 0;
      state.falls = 0;
      state.rails = [];
      state.goats = [];
      state.rocks = [];
      state.fogLevel = SETTINGS.fogBaseline;
      state.boostUntil = 0;
      state.steerInput = 0;
      state.status = 'driving';
      state.statusAt = Date.now();
      state.graceUntil = 0;
      state.difficulty = 1;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalRails = 0;
      state.totalHazards = 0;
      state.rateLimited = 0;
      state.lastGifter = '';
      state.lastBaselineRailAt = Date.now();
      state.mediumFlip = false;
      fallOverlayEl.classList.add('hidden');
      deliveryOverlayEl.classList.add('hidden');
      statusEl.textContent = 'Engine warming up…';
      store.clear();
      draw();
      renderHud();
    }
  });
})();
