/* Brick Box — cooperative block-stacking. Every comment drops a block with
   the commenter's photo; fill the glass box to the TOP line (100%). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '044-brick-box',
    fillPerComment: 1,        // % fill per normal block (configurable)
    bigWord: 'BIG',           // comment word for a double-size block
    bigBlockFill: 2,          // % fill of a BIG block (2x the normal block)
    bigCooldownMs: 60000,     // BIG once per minute per viewer
    likesPerGolden: 20,       // likes per golden bonus block
    goldenBlockFill: 2,       // % fill of a golden block
    smallGiftBlocks: 3,       // small gift = 3 blocks at once
    mediumGiftBlocks: 5,      // medium gift = crane drop of 5 blocks in a row
    largeGiftBoost: 10,       // large gift = builder boost, +% fill instantly
    shareBlocks: 1,           // share = +1 block
    followBlocks: 2,          // follow = +2 blocks, gold
    maxDropsPerSec: 5,        // global drop cap; excess drops queue
    celebrationMs: 20000,     // celebration before auto-reset (real stream: 20s)
    wobbleEnabled: false,     // wobble hazard: OFF by default
    wobbleTopplePercent: 5,   // fill lost when a wobble topples the top of the pile
    ambientIntervalMs: 15000, // ambient NPC block interval when the room is idle
    ambientWhenIdleMs: 15000, // no human event for this long = idle room
    maxLiveBlocks: 60,        // simulated falling blocks cap; the settled pile
                              // below is frozen as static bands, not simulated
    boxInnerHeightPx: 860,    // must match #bb-box height in style.css
    topLineYPx: 70,           // TOP line offset from the top of the box
    leaderboardRows: 5
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'building',        // 'building' | 'celebrating'
    fill: 0,                  // 0-100
    blocks: 0,                // blocks settled this box
    boxNumber: 1,
    boxesCompleted: 0,
    contributors: {},         // name -> {viewer, blocks, gold}
    contribOrder: [],
    bands: [],                // settled pile bands, bottom-up: {color, owner}
    celebrationStartedAt: 0,
    celebrationEndsAt: 0,
    coCompleters: [],
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    likeAcc: 0,
    lastLiker: null,
    lastHumanAt: Date.now(),
    lastAmbientAt: 0,
    lastWobbleBand: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var bigCooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeAcc += batch;
    while (state.likeAcc >= SETTINGS.likesPerGolden) {
      state.likeAcc -= SETTINGS.likesPerGolden;
      dropBlock({ viewer: state.lastLiker || TikLive.viewerFrom('Likes'), gold: true, fill: SETTINGS.goldenBlockFill, source: 'golden like block' });
    }
  });

  var falling = [];           // live falling blocks {spec, x, y, vy, rot, vr, el, w, h}
  var pendingDrops = [];      // queued block specs waiting on the 5/sec cap
  var dropsThisSecond = 0;
  var dropWindowStart = Date.now();
  var lastThunkAt = 0;
  var npcIdx = 0;
  var npcNames = ['Bobo', 'Pip', 'Momo', 'Ziggy'];

  var boxEl = document.getElementById('bb-box');
  var pileEl = document.getElementById('bb-pile');
  var fallingEl = document.getElementById('bb-falling');
  var heroEl = document.getElementById('bb-hero');
  var fxEl = document.getElementById('bb-fx');
  var celebrateEl = document.getElementById('bb-celebrate');
  document.getElementById('bb-feed').appendChild(feed.root);
  document.getElementById('bb-top').appendChild(board.root);

  var PILE_MAX_H = SETTINGS.boxInnerHeightPx - SETTINGS.topLineYPx; // 950
  var BAND_H = Math.floor(PILE_MAX_H / 20); // one band per 5% fill

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function markHuman() { state.lastHumanAt = Date.now(); }
  function creditContributor(viewer, gold) {
    var name = viewer.name;
    if (!state.contributors[name]) {
      state.contributors[name] = { viewer: viewer, blocks: 0, gold: 0 };
      state.contribOrder.push(name);
    }
    state.contributors[name].blocks++;
    if (gold) state.contributors[name].gold++;
  }
  function pileHeightPx() { return (state.fill / 100) * PILE_MAX_H; }
  function pileTopY() { return SETTINGS.boxInnerHeightPx - pileHeightPx(); }

  function shade(hex, f) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return hex;
    var n = parseInt(m[1], 16), out = '#';
    [16, 8, 0].forEach(function (sh) {
      var v = Math.max(0, Math.min(255, Math.round(((n >> sh) & 255) * f)));
      out += ('0' + v.toString(16)).slice(-2);
    });
    return out;
  }
  function renderPile() {
    // Static bands: one per 5% of fill, bottom-up, coloured by the dropper.
    // Each band renders as a course of toy bricks (studs, bevels, offset joints).
    var html = '';
    for (var i = 0; i < state.bands.length; i++) {
      var b = state.bands[i];
      html += '<div class="bb-band" style="height:' + BAND_H + 'px">';
      var bricks = 6, off = i % 2;
      for (var k = 0; k < bricks; k++) {
        var f = [1, .86, 1.12, .94, 1.05, .9][(k + off) % 6];
        html += '<span class="bb-brick" style="background-color:' + shade(b.color, f) + '"></span>';
      }
      html += '<span class="bb-band-owner">' + TikLive.escapeHtml((b.owner || '?').charAt(0).toUpperCase()) + '</span></div>';
    }
    pileEl.innerHTML = html;
    pileEl.style.height = (state.bands.length * BAND_H) + 'px';
  }
  function renderHud() {
    document.getElementById('bb-boxnum').textContent = '#' + state.boxNumber;
    document.getElementById('bb-blocks').textContent = String(state.blocks);
    document.getElementById('bb-completed').textContent = String(state.boxesCompleted);
    document.getElementById('bb-fill-num').textContent = Math.round(state.fill) + '%';
    document.getElementById('bb-fill-fill').style.width = Math.round(state.fill) + '%';
    var rows = state.contribOrder
      .map(function (n) { return state.contributors[n]; })
      .sort(function (a, b) { return b.blocks - a.blocks; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (c) { return { name: c.viewer.name, photoUrl: c.viewer.photoUrl || '', value: c.blocks, color: c.viewer.color }; });
    board.render(rows);
  }
  function heroTap() {
    heroEl.classList.remove('tap');
    void heroEl.offsetWidth;
    heroEl.classList.add('tap');
    setTimeout(function () { heroEl.classList.remove('tap'); }, 450);
  }
  function heroCheer() {
    heroEl.classList.add('cheer');
    setTimeout(function () { heroEl.classList.remove('cheer'); }, 2500);
  }
  function confetti(n) {
    var colors = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'bb-confetti';
          s.style.left = (5 + Math.random() * 90) + '%';
          s.style.background = colors[i % colors.length];
          s.style.animationDelay = (Math.random() * 0.4) + 's';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 3200);
        }, i * 40);
      })(i);
    }
  }
  function save() {
    store.save({
      fill: Math.round(state.fill), boxNumber: state.boxNumber,
      boxesCompleted: state.boxesCompleted, blocks: state.blocks,
      contributors: state.contribOrder.slice(0, 20).map(function (n) {
        return { name: n, blocks: state.contributors[n].blocks };
      })
    });
  }
  function restore() {
    var saved = store.load(60 * 60 * 1000);
    if (!saved) return;
    state.fill = Math.max(0, Math.min(100, Number(saved.fill) || 0));
    state.boxNumber = Number(saved.boxNumber) || 1;
    state.boxesCompleted = Number(saved.boxesCompleted) || 0;
    state.blocks = Number(saved.blocks) || 0;
    (saved.contributors || []).forEach(function (c) {
      var v = TikLive.viewerFrom(c.name);
      state.contributors[c.name] = { viewer: v, blocks: c.blocks || 0, gold: 0 };
      state.contribOrder.push(c.name);
    });
    // Rebuild pile bands from the restored fill (band owners unknown after a
    // reload, so bands render in a neutral toy-block palette).
    var palette = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'];
    var bandCount = Math.floor(state.fill / 5);
    for (var i = 0; i < bandCount; i++) {
      state.bands.push({ color: palette[i % palette.length], owner: '?' });
    }
  }

  // ------------------------------------------------------------ ART (presentation only)
  var art = { mood: 'wave', moodUntil: Date.now() + 2600, parts: [], craneUntil: 0, boostUntil: 0 };
  function setMood(m, ms) { art.mood = m; art.moodUntil = Date.now() + (ms || 2000); }
  function dust(x, y, n, colors) {
    for (var i = 0; i < n; i++) art.parts.push({
      x: x + (Math.random() - .5) * 130, y: y + (Math.random() - .5) * 24,
      vx: (Math.random() - .5) * 4.4, vy: -1 - Math.random() * 3.2,
      r: 3 + Math.random() * 7, life: .8, decay: .02 + Math.random() * .02,
      c: colors[i % colors.length], conf: false, rot: Math.random() * 6.3
    });
  }
  function confettiBurst(n) {
    var colors = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#fde68a'];
    for (var i = 0; i < n; i++) art.parts.push({
      x: 80 + Math.random() * 870, y: -30 - Math.random() * 220,
      vx: (Math.random() - .5) * 2.4, vy: 2.4 + Math.random() * 3,
      r: 6 + Math.random() * 8, life: 1, decay: .0035 + Math.random() * .004,
      c: colors[i % colors.length], conf: true, rot: Math.random() * 6.3
    });
  }
  (function drawSite() {
    var cv = document.getElementById('bb-canvas'); if (!cv) return;
    var ctx = cv.getContext('2d'), W = 1032, H = 980;
    var clouds = [{ x: 140, y: 90, s: 1, v: 7 }, { x: 560, y: 58, s: .75, v: 10 }, { x: 880, y: 130, s: 1.15, v: 6 }, { x: 330, y: 170, s: .6, v: 12 }];
    function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function ell(x, y, rx, ry, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.3); ctx.fill(); }
    function circ(x, y, r, c) { ell(x, y, r, r, c); }
    function limb(x, y, x2, y2, w, c) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); }
    function brickStack(x, y, cols, rows, s) {
      var colsC = ['#ef4444', '#f59e0b', '#3b82f6', '#22c55e', '#a855f7', '#ec4899'];
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
        var bx = x + c * 46 * s + (r % 2) * 14 * s, by = y - r * 30 * s;
        rr(bx, by, 42 * s, 27 * s, 5 * s); ctx.fillStyle = colsC[(r * cols + c) % colsC.length]; ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.4)'; rr(bx + 4 * s, by + 3 * s, 34 * s, 6 * s, 3 * s); ctx.fill();
        circ(bx + 13 * s, by + 13 * s, 5 * s, 'rgba(255,255,255,.35)'); circ(bx + 29 * s, by + 13 * s, 5 * s, 'rgba(255,255,255,.35)');
      }
    }
    function cone(x, y, s) {
      ell(x, y + 4, 34 * s, 8 * s, 'rgba(0,0,0,.22)');
      ctx.fillStyle = '#ea580c'; ctx.beginPath(); ctx.moveTo(x - 24 * s, y); ctx.lineTo(x, y - 72 * s); ctx.lineTo(x + 24 * s, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x - 15 * s, y - 26 * s); ctx.lineTo(x + 15 * s, y - 26 * s); ctx.lineTo(x + 10 * s, y - 44 * s); ctx.lineTo(x - 10 * s, y - 44 * s); ctx.closePath(); ctx.fill();
      rr(x - 32 * s, y - 4 * s, 64 * s, 10 * s, 4 * s); ctx.fillStyle = '#c2410c'; ctx.fill();
    }
    function builder(x, y, t, mood, opt) {
      var tap = heroEl.classList.contains('tap'), build = heroEl.classList.contains('build') || Date.now() < art.boostUntil;
      var cheer = heroEl.classList.contains('cheer') || mood === 'celebrate';
      var bob = Math.sin(t * 2.4 + (opt.phase || 0)) * 4, jump = cheer ? Math.abs(Math.sin(t * 7)) * -24 : 0;
      ctx.save(); ctx.translate(x, y + bob + jump); ctx.scale(opt.flip ? -1 : 1, 1);
      ell(0, 196 - bob - jump, 92, 17, 'rgba(0,0,0,.28)');
      limb(-28, 96, -40, 166, 38, opt.pants); limb(30, 96, 44, 166, 38, opt.pants2);
      ctx.fillStyle = '#78350f'; rr(-74, 158, 64, 29, 12); ctx.fill(); rr(16, 158, 64, 29, 12); ctx.fill();
      ctx.fillStyle = '#451a03'; rr(-74, 180, 64, 9, 4); ctx.fill(); rr(16, 180, 64, 9, 4); ctx.fill();
      // torso: shirt + hi-vis vest
      var g = ctx.createLinearGradient(-66, 0, 68, 0); g.addColorStop(0, opt.shirt); g.addColorStop(1, opt.shirt2);
      rr(-66, -50, 134, 156, 40); ctx.fillStyle = g; ctx.fill();
      ctx.fillStyle = opt.vest; ctx.beginPath(); ctx.moveTo(-66, -50); ctx.lineTo(-18, -50); ctx.lineTo(-26, 106); ctx.lineTo(-62, 106); ctx.quadraticCurveTo(-70, 30, -66, -50); ctx.fill();
      ctx.beginPath(); ctx.moveTo(68, -50); ctx.lineTo(20, -50); ctx.lineTo(28, 106); ctx.lineTo(64, 106); ctx.quadraticCurveTo(72, 30, 68, -50); ctx.fill();
      ctx.fillStyle = '#e2e8f0'; rr(-64, 22, 40, 15, 5); ctx.fill(); rr(26, 22, 40, 15, 5); ctx.fill();
      rr(-62, 62, 38, 13, 5); ctx.fill(); rr(26, 62, 38, 13, 5); ctx.fill();
      circ(0, -16, 15, '#f8fafc'); ctx.fillStyle = '#dc2626'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'center'; ctx.fillText(opt.badge, 0, -10);
      // tool belt
      ctx.fillStyle = '#92400e'; rr(-68, 92, 138, 24, 9); ctx.fill();
      rr(-52, 108, 34, 38, 7); ctx.fillStyle = '#b45309'; ctx.fill(); rr(24, 108, 34, 38, 7); ctx.fill();
      circ(0, 104, 13, '#fbbf24'); ctx.fillStyle = '#78350f'; rr(-8, 98, 16, 12, 3); ctx.fill();
      limb(-40, 104, -34, 76, 7, '#94a3b8'); circ(-33, 72, 8, '#dc2626');
      // arms: hammer arm (right) animated
      var swing = build ? Math.sin(t * 26) * .9 : tap ? Math.sin(Math.min(1, (t % .45) / .45) * 3.14) * -1.1 : 0;
      var wave = mood === 'wave' || cheer;
      if (opt.hammer) {
        var hx = wave ? 112 : 104, hy = wave ? -112 + Math.sin(t * 9) * 14 : 30 + swing * 44;
        limb(60, -30, hx, hy, 36, opt.shirt); circ(hx, hy, 22, opt.skin);
        if (!wave) { ctx.save(); ctx.translate(hx, hy); ctx.rotate(-.7 + swing * .8);
          rr(-6, -76, 13, 80, 6); ctx.fillStyle = '#b45309'; ctx.fill();
          rr(-30, -104, 62, 34, 8); ctx.fillStyle = '#64748b'; ctx.fill();
          ctx.fillStyle = '#94a3b8'; rr(-30, -104, 62, 11, 5); ctx.fill();
          ctx.restore(); }
        limb(-60, -30, cheer ? -112 : -96, cheer ? -100 + Math.cos(t * 9) * 12 : 56, 36, opt.shirt);
        circ(cheer ? -112 : -96, cheer ? -100 + Math.cos(t * 9) * 12 : 60, 21, opt.skin);
      } else {
        // blueprint worker: both hands hold a plan
        limb(-60, -30, -52, 44, 34, opt.shirt); limb(60, -30, 54, 44, 34, opt.shirt);
        ctx.save(); ctx.translate(0, 52); ctx.rotate(Math.sin(t * 1.8) * .05);
        rr(-76, -34, 152, 96, 8); ctx.fillStyle = '#eff6ff'; ctx.fill();
        ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 4; rr(-76, -34, 152, 96, 8); ctx.stroke();
        ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 3;
        for (var i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-62, -14 + i * 20); ctx.lineTo(62, -14 + i * 20); ctx.stroke(); }
        ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 5; rr(-34, -22, 68, 66, 4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-34, 12); ctx.lineTo(34, 12); ctx.stroke();
        ctx.restore();
        circ(-62, 48, 19, opt.skin); circ(62, 48, 19, opt.skin);
      }
      // head + face
      var fg = ctx.createRadialGradient(-20, -138, 12, 0, -106, 70); fg.addColorStop(0, opt.skinL); fg.addColorStop(1, opt.skin);
      circ(0, -104, 60, fg);
      circ(-54, -104, 12, opt.skin); circ(54, -104, 12, opt.skin);
      if (opt.beard) { ctx.fillStyle = '#4a2c17'; ctx.beginPath(); ctx.ellipse(0, -66, 46, 34, 0, 0, 3.14); ctx.fill();
        ctx.fillStyle = opt.skinL; ctx.beginPath(); ctx.ellipse(0, -76, 30, 18, 0, 0, 3.14); ctx.fill(); }
      var blink = (t % 3.1 + (opt.phase || 0)) % 3.1 > 2.94;
      if (blink || cheer || mood === 'happy') {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(-24, -106, 12, 3.3, 6.1); ctx.stroke(); ctx.beginPath(); ctx.arc(24, -106, 12, 3.3, 6.1); ctx.stroke();
        ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.ellipse(0, -74, 18, cheer ? 16 : 11, 0, 0, 3.14); ctx.fill();
        ctx.fillStyle = '#fff'; rr(-16, -76, 32, 8, 3); ctx.fill();
      } else {
        circ(-24, -108, 11.5, '#fff'); circ(24, -108, 11.5, '#fff');
        circ(-21, -106, 6, '#1f2937'); circ(27, -106, 6, '#1f2937');
        circ(-23, -109, 2.3, '#fff'); circ(25, -109, 2.3, '#fff');
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-38, -130); ctx.lineTo(-12, -134); ctx.moveTo(12, -134); ctx.lineTo(38, -130); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -84, 19, .25, 2.9); ctx.stroke();
      }
      ell(-40, -86, 12, 7.5, 'rgba(244,114,182,.5)'); ell(40, -86, 12, 7.5, 'rgba(244,114,182,.5)');
      circ(0, -94, 5, '#c97b4a');
      // hard hat
      ctx.fillStyle = opt.hat; ctx.beginPath(); ctx.ellipse(0, -140, 64, 48, 0, 3.14, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.ellipse(-24, -162, 26, 13, -.5, 0, 6.3); ctx.fill();
      rr(-14, -196, 28, 34, 10); ctx.fillStyle = opt.hat; ctx.fill();
      ell(0, -138, 78, 15, opt.hatD);
      circ(0, -158, 14, '#fff'); ctx.fillStyle = '#dc2626'; ctx.font = '900 16px system-ui'; ctx.textAlign = 'center'; ctx.fillText(opt.badge, 0, -152);
      ctx.restore();
    }
    function frame(now) {
      var t = now / 1000;
      var mood = now < art.moodUntil ? art.mood : (state.phase === 'celebrating' ? 'celebrate' : 'idle');
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#38bdf8'); g.addColorStop(.55, '#bae6fd'); g.addColorStop(.82, '#fef3c7'); g.addColorStop(1, '#fde68a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // sun
      ctx.save(); ctx.translate(942, 92); ctx.rotate(t * .05);
      ctx.fillStyle = 'rgba(253,224,71,.5)';
      for (var i = 0; i < 12; i++) { ctx.rotate(6.283 / 12); ctx.beginPath(); ctx.moveTo(52, -11); ctx.lineTo(92, 0); ctx.lineTo(52, 11); ctx.closePath(); ctx.fill(); }
      ctx.restore(); circ(942, 92, 50, '#fde047'); circ(942, 92, 40, '#fef08a');
      circ(928, 84, 5, '#a16207'); circ(956, 84, 5, '#a16207');
      ctx.strokeStyle = '#a16207'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(942, 96, 17, .3, 2.85); ctx.stroke();
      ell(916, 98, 8, 5, 'rgba(244,114,182,.65)'); ell(968, 98, 8, 5, 'rgba(244,114,182,.65)');
      clouds.forEach(function (c) {
        var cx = ((c.x + t * c.v) % (W + 260)) - 130;
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ell(cx, c.y, 62 * c.s, 30 * c.s, 'rgba(255,255,255,.92)'); ell(cx - 44 * c.s, c.y + 10 * c.s, 42 * c.s, 23 * c.s, 'rgba(255,255,255,.92)');
        ell(cx + 46 * c.s, c.y + 9 * c.s, 46 * c.s, 24 * c.s, 'rgba(255,255,255,.92)'); ell(cx + 4 * c.s, c.y - 20 * c.s, 40 * c.s, 27 * c.s, 'rgba(255,255,255,.95)');
      });
      // birds
      ctx.strokeStyle = 'rgba(30,58,138,.7)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var b = 0; b < 4; b++) { var bx = ((b * 270 + t * 34) % (W + 120)) - 60, by = 150 + b * 44 + Math.sin(t * 3 + b) * 8, flap = Math.sin(t * 9 + b * 2) * 9;
        ctx.beginPath(); ctx.moveTo(bx - 17, by + flap); ctx.quadraticCurveTo(bx - 6, by - 8, bx, by); ctx.quadraticCurveTo(bx + 6, by - 8, bx + 17, by + flap); ctx.stroke(); }
      // distant skyline + hills
      ctx.fillStyle = '#93c5fd';
      [[0, 560, 90, 340], [86, 620, 70, 280], [880, 590, 84, 310], [958, 540, 74, 360]].forEach(function (bd) {
        ctx.fillRect(bd[0], bd[1], bd[2], bd[3]);
        ctx.fillStyle = 'rgba(255,255,255,.75)';
        for (var wy = bd[1] + 26; wy < bd[1] + bd[3] - 20; wy += 44) for (var wx = bd[0] + 14; wx < bd[0] + bd[2] - 12; wx += 30) ctx.fillRect(wx, wy, 15, 20);
        ctx.fillStyle = '#93c5fd';
      });
      ctx.fillStyle = '#86c98f'; ctx.beginPath(); ctx.moveTo(0, 900); ctx.quadraticCurveTo(240, 838, 520, 892); ctx.quadraticCurveTo(800, 940, W, 884); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      // crane (left tower, jib over the box)
      var craneOn = now < art.craneUntil;
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      limb(96, 920, 96, 120, 15, '#d97706'); limb(148, 920, 148, 120, 15, '#d97706');
      ctx.lineWidth = 7; ctx.strokeStyle = '#b45309';
      for (var cy = 880; cy > 150; cy -= 62) { ctx.beginPath(); ctx.moveTo(96, cy); ctx.lineTo(148, cy - 62); ctx.moveTo(148, cy); ctx.lineTo(96, cy - 62); ctx.stroke(); }
      rr(66, 896, 112, 34, 8); ctx.fillStyle = '#78716c'; ctx.fill();
      limb(40, 118, 880, 118, 16, '#f59e0b'); limb(122, 58, 880, 118, 6, '#92400e'); limb(122, 58, 40, 118, 6, '#92400e');
      limb(122, 118, 122, 58, 14, '#d97706'); circ(122, 50, 13, Math.sin(t * 5) > 0 ? '#ef4444' : '#7f1d1d');
      rr(18, 118, 56, 74, 8); ctx.fillStyle = '#57534e'; ctx.fill();
      rr(78, 126, 84, 72, 12); ctx.fillStyle = '#fef3c7'; ctx.fill(); ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5; rr(78, 126, 84, 72, 12); ctx.stroke();
      rr(92, 138, 56, 40, 8); ctx.fillStyle = '#7dd3fc'; ctx.fill();
      circ(120, 156, 13, '#f2c094'); ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.ellipse(120, 146, 16, 11, 0, 3.14, 6.3); ctx.fill();
      circ(115, 155, 2.6, '#1f2937'); circ(125, 155, 2.6, '#1f2937');
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(120, 160, 7, .3, 2.85); ctx.stroke();
      var hookX = craneOn ? 516 + Math.sin(t * 2.2) * 120 : 330 + Math.sin(t * .8) * 26;
      var hookY = craneOn ? 330 + Math.sin(t * 3.1) * 60 : 252 + Math.sin(t * 1.6) * 12;
      limb(hookX, 118, hookX, hookY, 5, '#44403c');
      rr(hookX - 17, hookY, 34, 26, 6); ctx.fillStyle = '#44403c'; ctx.fill();
      ctx.strokeStyle = '#44403c'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(hookX, hookY + 40, 15, 3.4, 6.0); ctx.stroke();
      if (craneOn) { limb(hookX, hookY + 48, hookX - 56, hookY + 92, 5, '#78716c'); limb(hookX, hookY + 48, hookX + 56, hookY + 92, 5, '#78716c');
        brickStack(hookX - 68, hookY + 128, 3, 2, .92); }
      // ground / dirt / platform
      ctx.fillStyle = '#d6a860'; ctx.fillRect(0, 906, W, 74);
      ctx.fillStyle = '#b98343'; for (var di = 0; di < 46; di++) ell((di * 173) % W, 920 + (di * 37) % 52, 16 + (di % 4) * 7, 5, 'rgba(120,72,20,.35)');
      rr(150, 874, 732, 40, 10); ctx.fillStyle = '#a8a29e'; ctx.fill();
      ctx.fillStyle = '#78716c'; rr(150, 900, 732, 14, 6); ctx.fill();
      for (var px = 176; px < 870; px += 58) { ctx.fillStyle = 'rgba(68,64,60,.5)'; ctx.fillRect(px, 878, 5, 32); }
      // striped barriers + cones + stacks + mixer + sign
      [[8, 946], [884, 946]].forEach(function (bp) {
        rr(bp[0], bp[1] - 58, 140, 34, 8); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.save(); rr(bp[0], bp[1] - 58, 140, 34, 8); ctx.clip(); ctx.fillStyle = '#f97316';
        for (var si = -1; si < 6; si++) { ctx.save(); ctx.translate(bp[0] + si * 34, bp[1] - 58); ctx.rotate(.6); ctx.fillRect(0, -12, 17, 62); ctx.restore(); }
        ctx.restore(); limb(bp[0] + 16, bp[1] - 24, bp[0] + 8, bp[1] + 22, 9, '#57534e'); limb(bp[0] + 124, bp[1] - 24, bp[0] + 132, bp[1] + 22, 9, '#57534e');
      });
      cone(238, 958, .92); cone(806, 962, 1.02); cone(70, 872, .8);
      brickStack(872, 902, 3, 3, .9); brickStack(18, 806, 3, 2, .85);
      // cement mixer (left)
      ctx.save(); ctx.translate(56, 862); ctx.scale(.85, .85);
      limb(-34, 44, -52, 92, 10, '#57534e'); limb(34, 44, 52, 92, 10, '#57534e');
      circ(-52, 96, 17, '#292524'); circ(-52, 96, 8, '#a8a29e'); circ(52, 96, 17, '#292524'); circ(52, 96, 8, '#a8a29e');
      ctx.rotate(Math.sin(t * 2) * .04);
      var mg = ctx.createLinearGradient(-56, 0, 56, 0); mg.addColorStop(0, '#fb923c'); mg.addColorStop(1, '#c2410c');
      ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(0, 0, 58, 52, 0, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#7c2d12'; ctx.beginPath(); ctx.ellipse(0, -34, 34, 17, 0, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#d6d3d1'; ctx.beginPath(); ctx.ellipse(0, -36, 26, 12, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 8; ctx.beginPath(); ctx.ellipse(0, 4, 44, 38, 0, .4, 2.4); ctx.stroke();
      ctx.restore();
      // sign board
      ctx.save(); ctx.translate(950, 438); ctx.rotate(Math.sin(t * 1.6) * .02);
      limb(-52, 60, -58, 150, 10, '#92400e'); limb(52, 60, 58, 150, 10, '#92400e');
      rr(-88, -66, 176, 132, 14); ctx.fillStyle = '#fff7ed'; ctx.fill(); ctx.strokeStyle = '#92400e'; ctx.lineWidth = 7; rr(-88, -66, 176, 132, 14); ctx.stroke();
      ctx.fillStyle = '#dc2626'; ctx.font = '900 30px system-ui'; ctx.textAlign = 'center'; ctx.fillText('BUILD', 0, -26); ctx.fillText('SITE', 0, 8);
      ctx.fillStyle = '#1e3a8a'; ctx.font = '900 27px system-ui'; ctx.fillText(Math.round(state.fill) + '% FULL', 0, 48);
      ctx.restore();
      // speech bubble for hero
      var say = mood === 'celebrate' ? ['BOX', 'DONE! 🎉'] : Date.now() < art.boostUntil ? ['BOOST!', '🔨💨'] : craneOn ? ['Crane', 'drop! 🏗️'] : mood === 'happy' ? ['Nice', 'block!'] : mood === 'wave' ? ['Comment', '= block!'] : ['Fill it', 'to TOP!'];
      ctx.save(); ctx.translate(940, 262 + Math.sin(t * 2.4) * 5);
      rr(-86, -52, 172, 104, 23); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.strokeStyle = 'rgba(30,58,138,.35)'; ctx.lineWidth = 3; rr(-86, -52, 172, 104, 23); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(30, 50); ctx.lineTo(18, 104); ctx.lineTo(-24, 52); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.fillStyle = '#1e3a8a'; ctx.font = '900 30px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(say[0], 0, -6); ctx.fillText(say[1], 0, 32);
      ctx.restore();
      builder(116, 656, t, mood, { hammer: false, phase: 1.4, skin: '#8d5524', skinL: '#c68642', shirt: '#0ea5e9', shirt2: '#0369a1', vest: '#facc15', pants: '#334155', pants2: '#1e293b', hat: '#38bdf8', hatD: '#0284c7', badge: 'B', beard: false });
      builder(928, 706, t, mood, { hammer: true, phase: 0, skin: '#e8a06a', skinL: '#ffe0bd', shirt: '#f97316', shirt2: '#c2410c', vest: '#a3e635', pants: '#1d4ed8', pants2: '#1e3a8a', hat: '#facc15', hatD: '#eab308', badge: '★', beard: true });
      // particles
      art.parts = art.parts.filter(function (p) { return p.life > 0 && p.y < H + 40; });
      art.parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.vy += p.conf ? .045 : -.015; p.life -= p.decay; p.rot += .09;
        ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life)); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        if (p.conf) ctx.fillRect(-p.r / 2, -p.r, p.r, p.r * 1.7); else { ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.3); ctx.fill(); }
        ctx.restore();
      });
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  // ------------------------------------------------------------ drops
  function dropBlock(spec) {
    // Global cap: 5 drops/sec; excess queue in arrival order.
    var now = Date.now();
    if (now - dropWindowStart >= 1000) { dropWindowStart = now; dropsThisSecond = 0; }
    if (dropsThisSecond >= SETTINGS.maxDropsPerSec || falling.length >= SETTINGS.maxLiveBlocks) {
      pendingDrops.push(spec);
      return;
    }
    dropsThisSecond++;
    spawnFalling(spec);
  }
  function spawnFalling(spec) {
    var big = !!spec.big;
    var w = big ? 150 : 104;
    var h = big ? 96 : 68;
    var maxX = boxEl.clientWidth - w - 8;
    var el = document.createElement('div');
    el.className = 'bb-block' + (spec.gold ? ' gold' : '') + (big ? ' big' : '');
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.innerHTML = '<span class="bb-block-av">' + TikLive.avatarHTML(spec.viewer, big ? 44 : 36) + '</span>' +
      '<span class="bb-block-name">' + TikLive.escapeHtml(spec.viewer.name) + '</span>';
    fallingEl.appendChild(el);
    falling.push({
      spec: spec, el: el, w: w, h: h,
      x: 8 + Math.random() * Math.max(1, maxX),
      y: -h - 10, vy: 1.05 + Math.random() * 0.4,
      rot: (Math.random() - 0.5) * 40, vr: (Math.random() - 0.5) * 0.12
    });
    TikLive.audio.pop();
  }
  function settleBlock(f) {
    if (f.el.parentNode) f.el.parentNode.removeChild(f.el);
    state.blocks++;
    creditContributor(f.spec.viewer, f.spec.gold);
    heroTap();
    setMood('happy', 1400);
    dust(516, 14 + pileTopY(), f.spec.gold ? 16 : 9, f.spec.gold ? ['#fde68a','#f59e0b','#fff7ed'] : ['#e7e5e4','#d6d3d1','#fde68a']);
    var now = Date.now();
    if (now - lastThunkAt >= 200) { lastThunkAt = now; TikLive.audio.thud(); }
    applyFill(f.spec.fill, f.spec.viewer);
    renderHud(); save();
  }
  function applyFill(n, viewer) {
    if (state.phase === 'celebrating') {
      // A block already in flight when the box completed: credit a co-completer.
      if (Date.now() - state.celebrationStartedAt < 1000 && state.coCompleters.indexOf(viewer.name) === -1) {
        state.coCompleters.push(viewer.name);
        document.getElementById('bb-celebrate-sub').textContent =
          'Completed by ' + state.coCompleters.join(' + ') + ' — box #' + state.boxNumber + ' filled to the TOP line!';
      }
      return;
    }
    var before = state.fill;
    state.fill = Math.min(100, state.fill + n);
    // Add a pile band each time fill crosses a 5% boundary.
    var bandsBefore = Math.floor(before / 5);
    var bandsAfter = Math.floor(state.fill / 5);
    for (var i = bandsBefore; i < bandsAfter; i++) {
      state.bands.push({ color: viewer.color || TikLive.colorFor(viewer.name), owner: viewer.name });
    }
    renderPile();
    // Rising chime as the pile nears the TOP line.
    if (before < 90 && state.fill >= 90) TikLive.audio.beep(1047, 200);
    // Wobble hazard (off by default): crossing a 25% line shakes the pile and
    // the top 5% can topple off.
    if (SETTINGS.wobbleEnabled) {
      var band25 = Math.floor(state.fill / 25);
      if (band25 > state.lastWobbleBand) {
        state.lastWobbleBand = band25;
        state.fill = Math.max(0, state.fill - SETTINGS.wobbleTopplePercent);
        var dropBands = Math.floor(SETTINGS.wobbleTopplePercent / 5);
        state.bands.splice(Math.max(0, state.bands.length - dropBands), dropBands);
        boxEl.classList.remove('wobble');
        void boxEl.offsetWidth;
        boxEl.classList.add('wobble');
        feed.push({ viewer: null, text: '😬 WOBBLE! The pile shakes and the top ' + SETTINGS.wobbleTopplePercent + '% topples off!' });
        renderPile();
      }
    }
    if (state.fill >= 100) celebrate(viewer);
  }
  function celebrate(viewer) {
    state.phase = 'celebrating';
    state.fill = 100;
    state.boxesCompleted++;
    state.coCompleters = [viewer.name];
    state.celebrationStartedAt = Date.now();
    state.celebrationEndsAt = state.celebrationStartedAt + SETTINGS.celebrationMs;
    pendingDrops = [];
    document.getElementById('bb-celebrate-sub').textContent =
      'Completed by ' + viewer.name + ' — box #' + state.boxNumber + ' filled to the TOP line!';
    celebrateEl.classList.remove('hidden');
    document.getElementById('bb-status').textContent = '🎉 BOX #' + state.boxNumber + ' COMPLETE! New box in a moment…';
    confetti(48);
    confettiBurst(130);
    setMood('celebrate', 6000);
    heroCheer();
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎉 BOX #' + state.boxNumber + ' COMPLETE! ' + viewer.name + ' placed the final block!' });
    renderPile(); renderHud(); save();
  }
  function resetBox() {
    state.phase = 'building';
    state.fill = 0;
    state.blocks = 0;
    state.boxNumber++;
    state.bands = [];
    state.coCompleters = [];
    state.lastWobbleBand = 0;
    celebrateEl.classList.add('hidden');
    document.getElementById('bb-status').textContent = '💬 Box #' + state.boxNumber + ' — comment anything to drop a block!';
    renderPile(); renderHud(); save();
  }
  function builderBoost(viewer, pct) {
    // Large gift: the hero builds % of the box instantly, fast-forward style.
    heroEl.classList.add('build');
    art.boostUntil = Date.now() + 1600;
    dust(516, 14 + pileTopY(), 26, ['#fde68a','#f59e0b','#e7e5e4']);
    setTimeout(function () { heroEl.classList.remove('build'); }, 1200);
    applyFill(pct, viewer);
    feed.push({ viewer: viewer, text: '🎁 BUILDER BOOST! The hero builds +' + pct + '% instantly! 🔨' });
    TikLive.audio.chaChing();
    renderHud(); save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    if (!ev.text || !ev.text.trim()) return; // empty comments are ignored
    state.totalComments++;
    markHuman();
    var viewer = viewerObj(ev);
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (SETTINGS.bigWord && words.indexOf(SETTINGS.bigWord) !== -1) {
      if (bigCooldowns.check('big:' + viewer.name, SETTINGS.bigCooldownMs)) {
        dropBlock({ viewer: viewer, big: true, fill: SETTINGS.bigBlockFill, source: 'BIG' });
        feed.push({ viewer: viewer, text: '💬 BIG block! Double-size, +' + SETTINGS.bigBlockFill + '%!' });
      } else {
        dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'comment' });
        feed.push({ viewer: viewer, text: '💬 BIG is on cooldown (1/min) — normal block dropped.' });
      }
    } else {
      dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'comment' });
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.lastLiker = viewerObj(ev);
    markHuman();
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    markHuman();
    var viewer = viewerObj(ev);
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          for (var i = 0; i < SETTINGS.smallGiftBlocks; i++) {
            dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'small gift' });
          }
          feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.smallGiftBlocks + ' blocks!' });
        } else if (ev.tier === 'medium') {
          art.craneUntil = Date.now() + 2600;
          // Crane drop: 5 blocks in a neat row, staggered.
          for (var j = 0; j < SETTINGS.mediumGiftBlocks; j++) {
            (function (j) {
              setTimeout(function () {
                dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'crane' });
              }, j * 120);
            })(j);
          }
          feed.push({ viewer: viewer, text: '🎁 CRANE DROP! ' + SETTINGS.mediumGiftBlocks + ' blocks in a row! 🏗️' });
        } else {
          builderBoost(viewer, SETTINGS.largeGiftBoost);
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    markHuman();
    var viewer = viewerObj(ev);
    for (var i = 0; i < SETTINGS.shareBlocks; i++) {
      dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'share' });
    }
    setMood('wave', 2000);
    feed.push({ viewer: viewer, text: '🔁 shared the LIVE! +' + SETTINGS.shareBlocks + ' block!' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    markHuman();
    var viewer = viewerObj(ev);
    for (var i = 0; i < SETTINGS.followBlocks; i++) {
      dropBlock({ viewer: viewer, gold: true, fill: SETTINGS.fillPerComment, source: 'follow' });
    }
    setMood('wave', 2000);
    feed.push({ viewer: viewer, text: '➕ followed! +' + SETTINGS.followBlocks + ' GOLD blocks! ⭐' });
    save();
  });
  TikLive.on('join', function (ev) {
    // Join drops no block (only comments drop blocks, per the source).
    feed.push({ viewer: ev.viewer, text: 'joined the build site! 👋 (comment to drop a block)' });
  });

  // ------------------------------------------------------------ loops
  // Falling-block physics (fixed visual step via rAF).
  var lastFrameAt = 0;
  function frame(now) {
    if (!lastFrameAt) lastFrameAt = now;
    var dt = Math.min(50, now - lastFrameAt);
    lastFrameAt = now;
    if (TikLive.isConnected() && state.phase !== 'celebrating') {
      for (var i = falling.length - 1; i >= 0; i--) {
        var f = falling[i];
        f.y += f.vy * dt;
        f.rot += f.vr * dt;
        if (f.y + f.h >= pileTopY()) {
          falling.splice(i, 1);
          settleBlock(f);
        } else {
          f.el.style.transform = 'translate(' + f.x + 'px,' + f.y + 'px) rotate(' + f.rot + 'deg)';
        }
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Queue drain, ambient NPC blocks, celebration reset.
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze physics, queue holds
    var now = Date.now();
    // Drain the drop queue under the 5/sec cap.
    if (now - dropWindowStart >= 1000) { dropWindowStart = now; dropsThisSecond = 0; }
    while (pendingDrops.length && dropsThisSecond < SETTINGS.maxDropsPerSec && falling.length < SETTINGS.maxLiveBlocks) {
      dropsThisSecond++;
      spawnFalling(pendingDrops.shift());
    }
    // Ambient mode: one NPC block per interval while the room is idle.
    if (state.phase === 'building' && now - state.lastHumanAt >= SETTINGS.ambientWhenIdleMs &&
        now - state.lastAmbientAt >= SETTINGS.ambientIntervalMs) {
      state.lastAmbientAt = now;
      var npc = TikLive.viewerFrom(npcNames[npcIdx % npcNames.length] + ' 🤖');
      npcIdx++;
      dropBlock({ viewer: npc, fill: SETTINGS.fillPerComment, source: 'ambient' });
      feed.push({ viewer: null, text: '🤖 ' + npc.name + ' drops a block while the room is quiet…' });
    }
    // Celebration auto-reset.
    if (state.phase === 'celebrating' && now >= state.celebrationEndsAt) resetBox();
    renderHud();
  }, 200);

  // ------------------------------------------------------------ boot
  restore();
  renderPile(); renderHud();
  document.getElementById('bb-status').textContent =
    state.fill > 0 ? '💬 Box #' + state.boxNumber + ' resumed at ' + Math.round(state.fill) + '% — comment anything to drop a block!'
    : '💬 Comment anything to drop a block — fill the box to the TOP line!';

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'first block!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BIG' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 20 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'stack it up!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 40 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, fill: Math.round(state.fill),
        blocks: state.blocks, boxNumber: state.boxNumber,
        boxesCompleted: state.boxesCompleted,
        coCompleters: state.coCompleters.slice(),
        contributors: state.contribOrder.slice(0, SETTINGS.leaderboardRows).map(function (n) {
          return { name: n, blocks: state.contributors[n].blocks, gold: state.contributors[n].gold };
        }),
        falling: falling.length, queued: pendingDrops.length,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      falling.forEach(function (f) { if (f.el.parentNode) f.el.parentNode.removeChild(f.el); });
      falling = [];
      pendingDrops = [];
      state.phase = 'building';
      state.fill = 0;
      state.blocks = 0;
      state.boxNumber = 1;
      state.boxesCompleted = 0;
      state.contributors = {};
      state.contribOrder = [];
      state.bands = [];
      state.coCompleters = [];
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.likeAcc = 0;
      state.lastWobbleBand = 0;
      celebrateEl.classList.add('hidden');
      store.clear();
      renderPile(); renderHud();
    }
  });
})();
