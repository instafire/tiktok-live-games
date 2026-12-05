/* Paint Me! — a street painter paints viewer portraits, stroke by stroke.
   A true generative painting is not possible offline, so the "painting" is a
   stylised progressive reveal: the sitter's photo is rendered through a
   posterize / watercolour-style canvas filter and uncovered brush-stroke by
   brush-stroke. A missing photo falls back to a painted silhouette. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '023-paint-me',
    portraitDurationMs: 30000, // one portrait takes 30s of animated painting (suggested 30-60s)
    timelapseQueueThreshold: 8, // queue past this size -> timelapse mode
    timelapseSpeed: 3,          // timelapse paints this many times faster
    queueLimit: 40,             // hard queue cap; extras past it are counted, never crash the line
    allowRejoin: false,         // false = one slot per viewer; repeat comments fold into a count
    giftPriorityThreshold: 1,   // any gift of >= this many coins jumps to the front + gold frame
    goldFrameEnabled: true,     // gift portraits get a gold frame on the gallery line
    sessionGoal: 20,            // optional session goal: portraits painted (0 = no goal)
    galleryCapacity: 12,        // portraits pegged on the line; oldest fades away when full
    likeApplauseEvery: 10,      // every 10 likes adds applause energy (faster brush)
    applauseMax: 100,           // applause energy cap
    goalCelebrationMs: 6000,    // goal celebration overlay length
    samplePortraitDelayMs: 5000 // idle this long with an empty room -> paint one sample portrait
  };

  // ------------------------------------------------------------ state
  var state = {
    queue: [],        // {viewer, gold, badge, count, isSample}
    gallery: [],      // {viewer, gold, isSample, at}
    current: null,    // {viewer, gold, badge, isSample, source, mask, strokes, totalStrokes, progress}
    preparing: false,
    nextAt: 0,
    paintedCount: 0,
    totalComments: 0,
    extraComments: 0,
    totalLikes: 0,
    totalGifts: 0,
    applause: 0,
    goalReached: false,
    sampleDone: false
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var queueFx = TikLive.createQueue({ minGapMs: 120 });
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    var gain = Math.floor(batch / SETTINGS.likeApplauseEvery);
    if (gain > 0) {
      state.applause = Math.min(SETTINGS.applauseMax, state.applause + gain);
      feed.push({ viewer: null, text: '👏 applause +' + gain + ' — the brush speeds up!' });
      spawnHearts(210, 760, 6);
      renderHud();
    }
  });

  var canvas = document.getElementById('pm-canvas');
  var ctx = canvas.getContext('2d');
  var queueEl = document.getElementById('pm-queue');
  var queueMoreEl = document.getElementById('pm-queue-more');
  var galleryEl = document.getElementById('pm-gallery');
  var galleryEmptyEl = document.getElementById('pm-gallery-empty');
  var sitterWhoEl = document.getElementById('pm-sitter-who');
  var sitterNameEl = document.getElementById('pm-sitter-name');
  var progressFillEl = document.getElementById('pm-progress-fill');
  var progressLabelEl = document.getElementById('pm-progress-label');
  var statusEl = document.getElementById('pm-status');
  var queueCountEl = document.getElementById('pm-queue-count');
  var paintedCountEl = document.getElementById('pm-painted-count');
  var goalEl = document.getElementById('pm-goal');
  var goalFillEl = document.getElementById('pm-goal-fill');
  var goalBarEl = document.getElementById('pm-goal-bar');
  var goalOverlayEl = document.getElementById('pm-goal-overlay');
  var idleEl = document.getElementById('pm-idle');
  var badgeEl = document.getElementById('pm-painting-badge');
  var painterEl = document.getElementById('pm-painter');
  var fx = { parts: [], hearts: [], celebrateUntil: 0, lastStroke: null };
  function burst(x, y, colors, n, power) {
    for (var i = 0; i < (n || 26); i++) {
      var a = Math.random() * 6.283, v = (0.6 + Math.random()) * (power || 4.2);
      fx.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3.4,
        life: 1, decay: 0.011 + Math.random() * 0.012, size: 5 + Math.random() * 8,
        color: colors[i % colors.length], rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35 });
    }
  }
  function spawnHearts(x, y, n) {
    for (var i = 0; i < (n || 5); i++) {
      fx.hearts.push({ x: x + (Math.random() * 130 - 65), y: y + Math.random() * 30,
        vy: -(1.1 + Math.random() * 1.3), sway: Math.random() * 6.28, life: 1,
        size: 15 + Math.random() * 17, color: ['#ef4444', '#ec4899', '#f59e0b'][i % 3] });
    }
  }
  document.getElementById('pm-feed').appendChild(feed.root);

  var TOTAL_STROKES = 240;
  var maskCanvas = document.createElement('canvas');
  maskCanvas.width = 520; maskCanvas.height = 640;
  var maskCtx = maskCanvas.getContext('2d');
  var tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = 520; tmpCanvas.height = 640;
  var tmpCtx = tmpCanvas.getContext('2d');
  var sampleTimer = null;

  // ------------------------------------------------------------ source art
  // Posterize / watercolour-style render of the photo onto a small canvas.
  // Falls back to a painted silhouette whenever the photo is missing or
  // fails to load — the queue must never break on a bad photo.
  function prepareSource(viewer, done) {
    var sc = document.createElement('canvas');
    sc.width = 260; sc.height = 320;
    var sctx = sc.getContext('2d');
    var settled = false;
    function finish() { if (!settled) { settled = true; done(sc); } }
    function silhouette() {
      if (settled) return;
      settled = true;
      var color = TikLive.colorFor(viewer.name);
      var hash = 0;
      for (var hi = 0; hi < viewer.name.length; hi++) hash = (hash * 31 + viewer.name.charCodeAt(hi)) >>> 0;
      var skins = ['#f6c79b', '#eeb287', '#d99a63', '#b97a4a', '#8d5a33'];
      var hairs = ['#3b2416', '#14100d', '#6b4423', '#a16207', '#7c2d12', '#334155'];
      var skin = skins[hash % skins.length], hair = hairs[(hash >> 3) % hairs.length];
      // painted backdrop: sky wash, arch, sun, hills, flowers
      var g = sctx.createLinearGradient(0, 0, 0, 320);
      g.addColorStop(0, '#bae6fd'); g.addColorStop(0.55, '#fef3c7'); g.addColorStop(1, '#fde68a');
      sctx.fillStyle = g; sctx.fillRect(0, 0, 260, 320);
      sctx.fillStyle = 'rgba(255,255,255,0.5)';
      sctx.beginPath(); sctx.arc(130, 168, 118, Math.PI, 0); sctx.lineTo(248, 320); sctx.lineTo(12, 320); sctx.closePath(); sctx.fill();
      sctx.fillStyle = '#fbbf24'; sctx.beginPath(); sctx.arc(208, 52, 27, 0, 7); sctx.fill();
      sctx.strokeStyle = 'rgba(245,158,11,0.8)'; sctx.lineWidth = 4; sctx.lineCap = 'round';
      for (var ri = 0; ri < 8; ri++) { var ra = ri * 0.785;
        sctx.beginPath(); sctx.moveTo(208 + Math.cos(ra) * 34, 52 + Math.sin(ra) * 34);
        sctx.lineTo(208 + Math.cos(ra) * 44, 52 + Math.sin(ra) * 44); sctx.stroke(); }
      sctx.fillStyle = 'rgba(255,255,255,0.9)';
      [[52,58,24],[78,50,18],[30,50,15]].forEach(function (cl) {
        sctx.beginPath(); sctx.arc(cl[0], cl[1], cl[2], 0, 7); sctx.fill(); });
      sctx.fillStyle = '#86c06c';
      sctx.beginPath(); sctx.ellipse(30, 322, 130, 62, 0, Math.PI, 0); sctx.fill();
      sctx.fillStyle = '#5da24e';
      sctx.beginPath(); sctx.ellipse(238, 326, 120, 70, 0, Math.PI, 0); sctx.fill();
      for (var fi = 0; fi < 16; fi++) {
        sctx.fillStyle = ['#ef4444', '#ec4899', '#f59e0b', '#fff'][fi % 4];
        sctx.beginPath(); sctx.arc(14 + (fi * 53) % 234, 282 + (fi * 29) % 32, 4, 0, 7); sctx.fill();
      }
      // outfit: shoulders, collar, buttons, initial badge
      sctx.fillStyle = color;
      sctx.beginPath(); sctx.ellipse(130, 318, 102, 82, 0, Math.PI, 0); sctx.fill();
      sctx.fillStyle = 'rgba(0,0,0,0.16)';
      sctx.beginPath(); sctx.ellipse(130, 322, 102, 82, 0, Math.PI * 0.15, Math.PI * 0.85); sctx.fill();
      sctx.fillStyle = '#fff8e7';
      sctx.beginPath(); sctx.moveTo(104, 238); sctx.lineTo(130, 272); sctx.lineTo(156, 238);
      sctx.lineTo(144, 230); sctx.lineTo(130, 248); sctx.lineTo(116, 230); sctx.closePath(); sctx.fill();
      sctx.fillStyle = 'rgba(255,255,255,0.85)';
      [284, 302].forEach(function (by) { sctx.beginPath(); sctx.arc(130, by, 4.5, 0, 7); sctx.fill(); });
      // neck + ears + face
      sctx.fillStyle = skin; sctx.fillRect(116, 196, 28, 44);
      sctx.fillStyle = 'rgba(0,0,0,0.12)'; sctx.fillRect(116, 196, 28, 14);
      sctx.fillStyle = skin;
      sctx.beginPath(); sctx.arc(66, 146, 13, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.arc(194, 146, 13, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.ellipse(130, 142, 64, 72, 0, 0, 7); sctx.fill();
      // hair variants by name hash
      sctx.fillStyle = hair;
      var style = hash % 4;
      if (style === 0) { // long sides
        sctx.beginPath(); sctx.ellipse(130, 104, 70, 56, 0, Math.PI, 0); sctx.fill();
        sctx.fillRect(58, 96, 24, 118); sctx.fillRect(178, 96, 24, 118);
        sctx.beginPath(); sctx.arc(70, 214, 12, 0, 7); sctx.fill();
        sctx.beginPath(); sctx.arc(190, 214, 12, 0, 7); sctx.fill();
      } else if (style === 1) { // bun
        sctx.beginPath(); sctx.arc(130, 58, 27, 0, 7); sctx.fill();
        sctx.beginPath(); sctx.ellipse(130, 108, 68, 52, 0, Math.PI, 0); sctx.fill();
      } else if (style === 2) { // curly puffs
        for (var ci = 0; ci < 9; ci++) {
          var ca = Math.PI + ci * (Math.PI / 8);
          sctx.beginPath(); sctx.arc(130 + Math.cos(ca) * 58, 118 + Math.sin(ca) * 52, 21, 0, 7); sctx.fill();
        }
      } else { // short cap + fringe
        sctx.beginPath(); sctx.ellipse(130, 106, 67, 54, 0, Math.PI, 0); sctx.fill();
        sctx.beginPath(); sctx.ellipse(104, 96, 34, 17, -0.35, 0, 7); sctx.fill();
      }
      // face: brows, eyes, lashes, nose, blush, freckles, smile
      sctx.strokeStyle = 'rgba(60,35,15,0.85)'; sctx.lineWidth = 4.5; sctx.lineCap = 'round';
      sctx.beginPath(); sctx.arc(104, 128, 13, Math.PI * 1.15, Math.PI * 1.85); sctx.stroke();
      sctx.beginPath(); sctx.arc(156, 128, 13, Math.PI * 1.15, Math.PI * 1.85); sctx.stroke();
      sctx.fillStyle = '#fff';
      sctx.beginPath(); sctx.ellipse(104, 142, 11, 12, 0, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.ellipse(156, 142, 11, 12, 0, 0, 7); sctx.fill();
      sctx.fillStyle = '#2b1a0e';
      sctx.beginPath(); sctx.arc(105, 143, 6, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.arc(157, 143, 6, 0, 7); sctx.fill();
      sctx.fillStyle = '#fff';
      sctx.beginPath(); sctx.arc(107, 140, 2.2, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.arc(159, 140, 2.2, 0, 7); sctx.fill();
      sctx.strokeStyle = 'rgba(120,70,35,0.8)'; sctx.lineWidth = 3.5;
      sctx.beginPath(); sctx.moveTo(130, 148); sctx.quadraticCurveTo(136, 162, 129, 166); sctx.stroke();
      sctx.fillStyle = 'rgba(244,114,182,0.5)';
      sctx.beginPath(); sctx.ellipse(88, 168, 13, 8, 0, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.ellipse(172, 168, 13, 8, 0, 0, 7); sctx.fill();
      sctx.fillStyle = 'rgba(120,70,35,0.55)';
      [[112,160],[120,164],[140,164],[148,160]].forEach(function (fr) {
        sctx.beginPath(); sctx.arc(fr[0], fr[1], 1.8, 0, 7); sctx.fill(); });
      sctx.fillStyle = '#7c2d12';
      sctx.beginPath(); sctx.arc(130, 176, 21, 0.08 * Math.PI, 0.92 * Math.PI); sctx.closePath(); sctx.fill();
      sctx.fillStyle = '#fff'; sctx.fillRect(113, 177, 34, 7);
      sctx.fillStyle = '#f472b6';
      sctx.beginPath(); sctx.ellipse(130, 193, 11, 6, 0, 0, 7); sctx.fill();
      // earrings + initial badge on the outfit
      sctx.fillStyle = '#f59e0b';
      sctx.beginPath(); sctx.arc(66, 164, 5, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.arc(194, 164, 5, 0, 7); sctx.fill();
      sctx.fillStyle = 'rgba(255,255,255,0.92)';
      sctx.beginPath(); sctx.arc(186, 282, 19, 0, 7); sctx.fill();
      sctx.fillStyle = color; sctx.font = '900 24px system-ui, sans-serif';
      sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
      sctx.fillText(viewer.name.charAt(0).toUpperCase() || '?', 186, 284);
      done(sc);
    }
    if (!viewer.photoUrl) { silhouette(); return; }
    var img = new Image();
    img.onload = function () {
      if (settled) return;
      try {
        var tiny = document.createElement('canvas');
        tiny.width = 52; tiny.height = 64;
        var tctx = tiny.getContext('2d');
        tctx.drawImage(img, 0, 0, 52, 64);
        sctx.imageSmoothingEnabled = false;
        sctx.drawImage(tiny, 0, 0, 260, 320);
        // watercolour wash: translucent white blobs soften the posterize
        sctx.globalAlpha = 0.12; sctx.fillStyle = '#ffffff';
        for (var i = 0; i < 14; i++) {
          sctx.beginPath();
          sctx.arc(Math.random() * 260, Math.random() * 320, 12 + Math.random() * 26, 0, 7);
          sctx.fill();
        }
        sctx.globalAlpha = 1;
      } catch (e) { silhouette(); return; }
      finish();
    };
    img.onerror = function () { silhouette(); };
    try { img.src = viewer.photoUrl; } catch (e) { silhouette(); return; }
    setTimeout(function () { if (!settled) silhouette(); }, 4000);
  }

  // ------------------------------------------------------------ rendering
  function drawPaper() {
    var pg = ctx.createLinearGradient(0, 0, 520, 640);
    pg.addColorStop(0, '#fffdf4'); pg.addColorStop(1, '#ffedc2');
    ctx.fillStyle = pg; ctx.fillRect(0, 0, 520, 640);
    ctx.fillStyle = 'rgba(180,140,60,0.10)';
    for (var i = 0; i < 46; i++) ctx.fillRect((i * 137) % 520, (i * 211) % 640, 3, 3);
    ctx.strokeStyle = 'rgba(180,140,60,0.4)'; ctx.lineWidth = 3; ctx.setLineDash([12, 10]);
    ctx.beginPath(); ctx.ellipse(260, 285, 132, 158, 0, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(260, 600, 205, 105, 0, Math.PI, 0); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(253,224,171,0.9)';
    ctx.save(); ctx.translate(38, 18); ctx.rotate(-0.6); ctx.fillRect(-52, -14, 104, 28); ctx.restore();
    ctx.save(); ctx.translate(482, 18); ctx.rotate(0.6); ctx.fillRect(-52, -14, 104, 28); ctx.restore();
    ctx.fillStyle = 'rgba(146,64,14,0.55)';
    ctx.font = '800 25px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('~ a portrait by Maya ~', 260, 612);
  }
  function drawPortrait() {
    var c = state.current;
    if (!c || !c.source) { drawPaper(); return; }
    // reveal = source clipped by the accumulated brush-mask
    tmpCtx.clearRect(0, 0, 520, 640);
    tmpCtx.drawImage(c.source, 0, 0, 520, 640);
    tmpCtx.globalCompositeOperation = 'destination-in';
    tmpCtx.drawImage(maskCanvas, 0, 0);
    tmpCtx.globalCompositeOperation = 'source-over';
    drawPaper();
    ctx.drawImage(tmpCanvas, 0, 0);
    // wet-paint sheen on the freshest strokes + sparkle where the brush just dabbed
    if (c.progress < 1) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 0, 520, 640);
      if (fx.lastStroke && Date.now() - fx.lastStroke.at < 450) {
        var ls = fx.lastStroke, tw = 13 + Math.sin(Date.now() / 45) * 5;
        ctx.fillStyle = 'rgba(255,215,90,0.95)';
        ctx.beginPath();
        ctx.moveTo(ls.x, ls.y - tw); ctx.quadraticCurveTo(ls.x, ls.y, ls.x + tw, ls.y);
        ctx.quadraticCurveTo(ls.x, ls.y, ls.x, ls.y + tw); ctx.quadraticCurveTo(ls.x, ls.y, ls.x - tw, ls.y);
        ctx.quadraticCurveTo(ls.x, ls.y, ls.x, ls.y - tw); ctx.fill();
      }
    }
    if (c.gold) {
      ctx.strokeStyle = 'rgba(245,158,11,0.9)'; ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, 508, 628);
      ctx.strokeStyle = 'rgba(255,240,190,0.95)'; ctx.lineWidth = 3;
      ctx.strokeRect(15, 15, 490, 610);
    }
  }
  function addBrushStrokes(n) {
    var c = state.current;
    if (!c) return;
    maskCtx.fillStyle = '#ffffff';
    for (var i = 0; i < n; i++) {
      var x = Math.random() * 520;
      var y = Math.random() * 640;
      var r = 13 + Math.random() * 17;
      maskCtx.beginPath(); maskCtx.arc(x, y, r, 0, 7); maskCtx.fill();
      // bristle streak: a short smear from the dab
      maskCtx.beginPath();
      maskCtx.ellipse(x + (Math.random() * 24 - 12), y + (Math.random() * 10 - 5), r * 0.9, r * 0.45, Math.random() * 3, 0, 7);
      maskCtx.fill();
      fx.lastStroke = { x: x, y: y, at: Date.now() };
    }
  }
  function renderQueue() {
    queueEl.innerHTML = '';
    var visible = state.queue.slice(0, 9);
    visible.forEach(function (q, idx) {
      var el = TikLive.el('div', 'pm-q' + (q.gold ? ' gold' : '') + (idx === 0 ? ' next' : ''));
      var badge = q.badge ? '<div class="pm-q-badge">' + TikLive.escapeHtml(q.badge) + '</div>' : '';
      var count = q.count > 1 ? '<div class="pm-q-count">×' + q.count + '</div>' : '';
      el.innerHTML = TikLive.avatarHTML(q.viewer, 64) +
        '<div class="pm-q-body" style="background:' + TikLive.colorFor(q.viewer.name) + '"></div>' +
        '<div class="pm-q-name">' + TikLive.escapeHtml(q.viewer.name) + '</div>' + badge + count;
      queueEl.appendChild(el);
    });
    var extra = state.queue.length - visible.length;
    queueMoreEl.textContent = extra > 0 ? '+ ' + extra + ' more in line…' : '';
    renderHud();
  }
  function renderGallery() {
    galleryEl.innerHTML = '';
    galleryEmptyEl.style.display = state.gallery.length ? 'none' : 'block';
    state.gallery.forEach(function (g) {
      var el = TikLive.el('div', 'pm-g' + (g.gold ? ' gold' : ''));
      el.innerHTML = '<div class="pm-g-peg"></div><div class="pm-g-art">' +
        TikLive.avatarHTML(g.viewer, 72) +
        '<div class="pm-g-dots">🔴🟠🟡🟢🔵</div></div>' +
        '<div class="pm-g-name">' + TikLive.escapeHtml(g.viewer.name) + '</div>' +
        (g.isSample ? '<div class="pm-g-sample">SAMPLE</div>' : '');
      galleryEl.appendChild(el);
    });
  }
  function renderHud() {
    queueCountEl.textContent = '🪑 ' + state.queue.length + ' in line';
    paintedCountEl.textContent = '🖼️ ' + state.paintedCount + ' painted tonight';
    if (SETTINGS.sessionGoal > 0) {
      goalEl.textContent = '🎯 goal: ' + state.paintedCount + ' / ' + SETTINGS.sessionGoal;
      goalFillEl.style.width = Math.min(100, (state.paintedCount / SETTINGS.sessionGoal) * 100) + '%';
      goalBarEl.style.display = 'block';
    } else {
      goalEl.textContent = '';
      goalBarEl.style.display = 'none';
    }
  }
  function renderSitter() {
    var c = state.current;
    if (!c && !state.preparing) {
      sitterWhoEl.innerHTML = '';
      sitterNameEl.textContent = 'No sitter yet';
      progressFillEl.style.width = '0%';
      progressLabelEl.textContent = '';
      idleEl.classList.remove('hidden');
      badgeEl.textContent = '';
      painterEl.classList.remove('painting');
      return;
    }
    idleEl.classList.add('hidden');
    var v = c ? c.viewer : null;
    if (state.preparing) {
      sitterNameEl.textContent = 'Setting up the easel…';
      progressLabelEl.textContent = '';
    } else {
      sitterWhoEl.innerHTML = TikLive.avatarHTML(v, 56);
      sitterNameEl.textContent = 'Painting: ' + v.name + (c.isSample ? ' (sample)' : '');
      progressFillEl.style.width = Math.round(c.progress * 100) + '%';
      progressLabelEl.textContent = Math.round(c.progress * 100) + '% — ' +
        (state.queue.length > SETTINGS.timelapseQueueThreshold ? '⏩ timelapse mode, long line!' : 'stroke by stroke…');
      badgeEl.textContent = c.gold ? '⭐ GOLD FRAME' : (c.badge || '');
      painterEl.classList.add('painting');
    }
  }

  // ------------------------------------------------------------ queue
  function findSlot(name) {
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].viewer.name === name) return i;
    }
    return -1;
  }
  function joinLine(viewer, badge, kind) {
    var idx = findSlot(viewer.name);
    if (idx !== -1) {
      var existing = state.queue[idx];
      if (badge && !existing.badge) existing.badge = badge;
      if (kind === 'comment') {
        if (SETTINGS.allowRejoin) {
          // re-join allowed: the viewer moves to the back of the line
          state.queue.splice(idx, 1);
          state.queue.push(existing);
          feed.push({ viewer: viewer, text: 're-joins the line — moves to the back' });
        } else {
          existing.count++; state.extraComments++;
          feed.push({ viewer: viewer, text: 'is already in line — folded into their slot (×' + existing.count + ')' });
        }
      } else {
        feed.push({ viewer: viewer, text: 'is already in line — badge noted on their slot' });
      }
      renderQueue();
      save();
      return existing;
    }
    if (state.queue.length >= SETTINGS.queueLimit) {
      state.extraComments++;
      feed.push({ viewer: viewer, text: 'the line is full (' + SETTINGS.queueLimit + ') — counted, will join when a slot frees up' });
      renderQueue();
      save();
      return null;
    }
    var slot = { viewer: viewer, gold: false, badge: badge || '', count: 1, isSample: false };
    state.queue.push(slot);
    if (kind === 'follow') feed.push({ viewer: viewer, text: '🎀 new follower — joins the line with a follower badge!' });
    else if (kind === 'share') feed.push({ viewer: viewer, text: '🔁 shared the LIVE — joins the line with a shared badge!' });
    else feed.push({ viewer: viewer, text: '🪑 joins the portrait line (spot #' + state.queue.length + ')' });
    TikLive.audio.pop();
    if (Date.now() - (fx.lastJoinHeartAt || 0) > 750) {
      fx.lastJoinHeartAt = Date.now(); spawnHearts(540, 1205, 3);
    }
    renderQueue();
    save();
    return slot;
  }
  function giftPriority(viewer, coins) {
    state.totalGifts++;
    var idx = findSlot(viewer.name);
    if (idx !== -1) {
      var slot = state.queue.splice(idx, 1)[0];
      slot.gold = SETTINGS.goldFrameEnabled;
      slot.badge = '⭐ PRIORITY';
      state.queue.unshift(slot);
      feed.push({ viewer: viewer, text: '🎁 gifted ' + TikLive.fmtNum(coins) + ' coins — jumps to the FRONT of the line' + (SETTINGS.goldFrameEnabled ? ' with a gold frame!' : '!') });
    } else {
      state.queue.unshift({ viewer: viewer, gold: SETTINGS.goldFrameEnabled, badge: '⭐ PRIORITY', count: 1, isSample: false });
      feed.push({ viewer: viewer, text: '🎁 gifted ' + TikLive.fmtNum(coins) + ' coins — straight to the front of the line' + (SETTINGS.goldFrameEnabled ? ' with a gold frame!' : '!') });
    }
    TikLive.audio.chaChing();
    fx.celebrateUntil = Date.now() + 1400;
    burst(552, 640, ['#f59e0b', '#fde68a', '#ec4899', '#fff'], 34, 5);
    spawnHearts(210, 740, 7);
    renderQueue();
    save();
  }

  // ------------------------------------------------------------ painting loop
  function startNext() {
    if (state.current || state.preparing || !state.queue.length) return;
    if (Date.now() < state.nextAt) return;
    var slot = state.queue.shift();
    state.preparing = true;
    renderQueue();
    renderSitter();
    statusEl.textContent = 'Setting up the easel for ' + slot.viewer.name + '…';
    prepareSource(slot.viewer, function (source) {
      state.preparing = false;
      maskCtx.clearRect(0, 0, 520, 640);
      state.current = {
        viewer: slot.viewer, gold: slot.gold, badge: slot.badge,
        isSample: !!slot.isSample, source: source,
        strokes: 0, totalStrokes: TOTAL_STROKES, progress: 0
      };
      statusEl.textContent = 'Painting ' + slot.viewer.name + '’s portrait…';
      renderSitter();
      drawPortrait();
      save();
    });
  }
  function finishPortrait() {
    var c = state.current;
    if (!c) return;
    state.current = null;
    state.gallery.unshift({ viewer: c.viewer, gold: c.gold, isSample: c.isSample, at: Date.now() });
    if (state.gallery.length > SETTINGS.galleryCapacity) state.gallery.pop();
    if (!c.isSample) {
      state.paintedCount++;
      statusEl.textContent = 'Finished! ' + c.viewer.name + '’s portrait is pinned on the line 🖼️';
      if (c.gold) { TikLive.audio.fanfare(); feed.push({ viewer: c.viewer, text: '👏👏👏 GOLD FRAME portrait! The crowd goes wild!' }); }
      else { TikLive.audio.chaChing(); feed.push({ viewer: c.viewer, text: '🖼️ portrait finished and pinned on the gallery line!' }); }
      checkGoal();
    } else {
      statusEl.textContent = 'Sample portrait pinned — comment to get yours painted!';
      TikLive.audio.pop();
    }
    fx.celebrateUntil = Date.now() + 2000;
    burst(552, 560, ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'], 46, 5.6);
    burst(210, 700, ['#f59e0b', '#ec4899', '#fff'], 24, 4);
    state.nextAt = Date.now() + 900;
    renderGallery();
    renderSitter();
    renderHud();
    save();
  }
  function checkGoal() {
    if (SETTINGS.sessionGoal > 0 && !state.goalReached && state.paintedCount >= SETTINGS.sessionGoal) {
      state.goalReached = true;
      document.getElementById('pm-goal-sub').textContent =
        state.paintedCount + ' portraits painted tonight — thank you, street! The line keeps moving.';
      goalOverlayEl.classList.remove('hidden');
      burst(540, 760, ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'], 90, 7);
      TikLive.audio.fanfare();
      setTimeout(function () { goalOverlayEl.classList.add('hidden'); }, SETTINGS.goalCelebrationMs);
    }
  }
  function save() {
    store.save({
      queueLength: state.queue.length, paintedCount: state.paintedCount,
      totalComments: state.totalComments, totalLikes: state.totalLikes,
      totalGifts: state.totalGifts, galleryCount: state.gallery.length,
      goalReached: state.goalReached
    });
  }
  function scheduleSample() {
    if (sampleTimer) clearTimeout(sampleTimer);
    sampleTimer = setTimeout(function () {
      if (state.sampleDone || state.current || state.preparing || state.queue.length) return;
      state.sampleDone = true;
      state.queue.push({ viewer: { name: 'Sample Sitter', photoUrl: '', color: TikLive.colorFor('Sample Sitter') }, gold: false, badge: '', count: 1, isSample: true });
      statusEl.textContent = 'Quiet street… Maya paints a sample portrait while we wait.';
      renderQueue();
    }, SETTINGS.samplePortraitDelayMs);
  }

  // 100ms tick: advance the painting, start the next sitter when idle.
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the painter; queue persists
    var c = state.current;
    if (c) {
      var speed = 1 + state.applause / 50;
      if (state.queue.length > SETTINGS.timelapseQueueThreshold) speed *= SETTINGS.timelapseSpeed;
      var prev = c.progress;
      c.progress = Math.min(1, c.progress + (100 / SETTINGS.portraitDurationMs) * speed);
      var target = Math.floor(c.progress * c.totalStrokes);
      if (target > c.strokes) { addBrushStrokes(target - c.strokes); c.strokes = target; }
      if (Math.floor(c.progress * 20) !== Math.floor(prev * 20)) TikLive.audio.beep(440 + Math.floor(c.progress * 220), 40);
      drawPortrait();
      renderSitter();
      if (c.progress >= 1) finishPortrait();
    } else {
      startNext();
    }
    if (state.applause > 0) state.applause = Math.max(0, state.applause - 0.05);
  }, 100);

  // ------------------------------------------------------------ scene art
  // Detailed golden-hour street corner on #pm-bg (stage coords, 1080x1380).
  // Presentation only: reads state/fx, never touches mechanics.
  var bg = document.getElementById('pm-bg');
  var g = bg.getContext('2d');
  function ell(x, y, rx, ry, color) {
    g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill();
  }
  function circ(x, y, r, color) { ell(x, y, r, r, color); }
  function rr(x, y, w, h, r, color) {
    g.fillStyle = color; g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
  }
  function limb(x1, y1, x2, y2, x3, y3, w, color) {
    g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(x2, y2, x3, y3); g.stroke();
  }
  function heartPath(x, y, s, color, alpha) {
    g.save(); g.globalAlpha = alpha; g.fillStyle = color;
    g.beginPath(); g.moveTo(x, y + s * 0.9);
    g.bezierCurveTo(x - s * 1.25, y, x - s * 0.62, y - s * 1.05, x, y - s * 0.32);
    g.bezierCurveTo(x + s * 0.62, y - s * 1.05, x + s * 1.25, y, x, y + s * 0.9);
    g.fill(); g.restore();
  }
  function stringLights(y, sag, t, bulbs) {
    g.strokeStyle = 'rgba(90,45,10,0.75)'; g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(-10, y);
    g.quadraticCurveTo(540, y + sag * 2, 1090, y); g.stroke();
    var cols = ['#fde68a', '#fda4af', '#93c5fd', '#86efac', '#fca5a5'];
    for (var i = 0; i < bulbs; i++) {
      var u = (i + 0.5) / bulbs;
      var x = -10 + u * 1100;
      var yy = y + 2 * sag * 2 * u * (1 - u) + 8;
      var glow = 0.55 + 0.45 * Math.sin(t / 480 + i * 1.7);
      circ(x, yy + 9, 17, 'rgba(253,224,71,' + (0.20 * glow).toFixed(2) + ')');
      g.fillStyle = '#5b3a00'; g.fillRect(x - 3, yy - 3, 6, 8);
      circ(x, yy + 10, 8.5, cols[i % cols.length]);
      circ(x - 3, yy + 7, 2.8, 'rgba(255,255,255,0.9)');
    }
  }
  function bunting(y, sag) {
    var cols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899', '#fde68a'];
    g.strokeStyle = 'rgba(90,45,10,0.6)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(-10, y); g.quadraticCurveTo(540, y + sag * 2, 1090, y); g.stroke();
    for (var i = 0; i < 16; i++) {
      var u = (i + 0.5) / 16, x = -10 + u * 1100;
      var yy = y + 4 * sag * u * (1 - u);
      g.fillStyle = cols[i % cols.length];
      g.beginPath(); g.moveTo(x - 24, yy); g.lineTo(x + 24, yy); g.lineTo(x, yy + 46);
      g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.beginPath(); g.moveTo(x - 24, yy); g.lineTo(x, yy); g.lineTo(x, yy + 46); g.closePath(); g.fill();
    }
  }
  function building(x, y, w, h, wall, roof) {
    rr(x, y, w, h, 8, wall);
    g.fillStyle = roof;
    g.beginPath(); g.moveTo(x - 14, y + 6); g.lineTo(x + w / 2, y - 58); g.lineTo(x + w + 14, y + 6);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath(); g.moveTo(x - 14, y + 6); g.lineTo(x + w / 2, y - 58); g.lineTo(x + w / 2, y + 6);
    g.closePath(); g.fill();
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
      var wx = x + 22 + c * (w - 44) / 2 - 17, wy = y + 34 + r * (h - 70) / 2;
      rr(wx - 4, wy - 4, 42, 56, 6, 'rgba(90,45,10,0.55)');
      var lit = (r * 3 + c + Math.floor(x)) % 3 !== 0;
      rr(wx, wy, 34, 48, 4, lit ? '#fde68a' : '#93c5fd');
      g.fillStyle = 'rgba(90,45,10,0.6)';
      g.fillRect(wx + 15, wy, 4, 48); g.fillRect(wx, wy + 22, 34, 4);
      ell(wx + 17, wy + 58, 24, 7, '#b45309');
      circ(wx + 6, wy + 54, 6, '#ef4444'); circ(wx + 17, wy + 51, 6, '#ec4899'); circ(wx + 28, wy + 54, 6, '#f59e0b');
    }
  }
  function awning(x, y, w, c1, c2) {
    for (var i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? c1 : c2;
      var sx = x + i * w / 8;
      g.beginPath(); g.moveTo(sx, y); g.lineTo(sx + w / 8, y);
      g.lineTo(sx + w / 8 + 10, y + 52); g.lineTo(sx - 10, y + 52); g.closePath(); g.fill();
      g.beginPath(); g.arc(sx + w / 16, y + 52, w / 16, 0, Math.PI); g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x - 10, y + 46, w + 20, 9);
  }
  function tree(x, baseY, s, t) {
    ell(x, baseY + 8, 62 * s, 13 * s, 'rgba(90,45,10,0.30)');
    rr(x - 46 * s, baseY - 52 * s, 92 * s, 56 * s, 10 * s, '#b45309');
    rr(x - 52 * s, baseY - 62 * s, 104 * s, 18 * s, 8 * s, '#92400e');
    limb(x, baseY - 55 * s, x - 6 * s, baseY - 150 * s, x + Math.sin(t / 1400 + x) * 5, baseY - 215 * s, 17 * s, '#7c4a1e');
    var sway = Math.sin(t / 1200 + x * 0.1) * 6;
    var blobs = [[0, -265, 78], [-58, -228, 56], [58, -228, 56], [-30, -300, 54], [34, -302, 52], [0, -218, 58]];
    blobs.forEach(function (b, i) {
      circ(x + b[0] * s + sway, baseY + b[1] * s, b[2] * s, i % 2 ? '#3f9142' : '#2f7d3a');
    });
    blobs.forEach(function (b, i) {
      circ(x + (b[0] - 16) * s + sway, baseY + (b[1] - 18) * s, b[2] * 0.45 * s, 'rgba(134,239,172,0.55)');
      if (i % 2 === 0) { circ(x + (b[0] + 22) * s + sway, baseY + (b[1] + 12) * s, 8 * s, '#fda4af');
        circ(x + (b[0] - 30) * s + sway, baseY + (b[1] + 26) * s, 7 * s, '#fbcfe8'); }
    });
  }
  function drawCat(x, y, t) {
    ell(x, y + 6, 58, 11, 'rgba(90,45,10,0.32)');
    var wag = Math.sin(t / 380) * 16;
    limb(x + 34, y - 16, x + 82, y - 34, x + 76 + wag, y - 86, 15, '#e07b39');
    circ(x + 76 + wag, y - 88, 11, '#f4a259');
    ell(x, y - 34, 44, 38, '#f08c3c');                       // body
    ell(x - 4, y - 26, 27, 27, '#fbd9ae');                   // belly
    g.fillStyle = 'rgba(160,80,20,0.55)';                   // stripes
    [-52, -38, -24].forEach(function (dy) { rr(x - 40, y + dy, 26, 7, 3, 'rgba(160,80,20,0.55)'); });
    circ(x - 8, y - 88, 34, '#f4a259');                      // head
    g.fillStyle = '#f4a259';                                 // ears
    g.beginPath(); g.moveTo(x - 38, y - 106); g.lineTo(x - 30, y - 140); g.lineTo(x - 12, y - 114); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + 4, y - 114); g.lineTo(x + 20, y - 140); g.lineTo(x + 24, y - 104); g.closePath(); g.fill();
    g.fillStyle = '#fbcfe8';
    g.beginPath(); g.moveTo(x - 32, y - 110); g.lineTo(x - 29, y - 128); g.lineTo(x - 19, y - 112); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + 10, y - 112); g.lineTo(x + 18, y - 128); g.lineTo(x + 20, y - 108); g.closePath(); g.fill();
    var blink = (t % 3600) < 140;
    g.strokeStyle = '#5b3a00'; g.lineWidth = 4; g.lineCap = 'round';
    if (blink) {
      g.beginPath(); g.moveTo(x - 26, y - 90); g.lineTo(x - 14, y - 90); g.stroke();
      g.beginPath(); g.moveTo(x + 2, y - 90); g.lineTo(x + 14, y - 90); g.stroke();
    } else {
      circ(x - 20, y - 90, 6.5, '#263238'); circ(x + 8, y - 90, 6.5, '#263238');
      circ(x - 18, y - 93, 2.2, '#fff'); circ(x + 10, y - 93, 2.2, '#fff');
    }
    g.fillStyle = '#e11d63';
    g.beginPath(); g.moveTo(x - 11, y - 78); g.lineTo(x - 1, y - 78); g.lineTo(x - 6, y - 71); g.closePath(); g.fill();
    g.strokeStyle = '#8a4b12'; g.lineWidth = 3;
    g.beginPath(); g.arc(x - 12, y - 72, 7, 0.15 * Math.PI, 0.9 * Math.PI); g.stroke();
    g.beginPath(); g.arc(x + 1, y - 72, 7, 0.1 * Math.PI, 0.85 * Math.PI); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2.4;   // whiskers
    [[-1, -80], [-1, -73], [1, -80], [1, -73]].forEach(function (wk) {
      g.beginPath(); g.moveTo(x - 6 + wk[0] * 16, y + wk[1]);
      g.lineTo(x - 6 + wk[0] * 46, y + wk[1] - 4); g.stroke();
    });
    ell(x - 30, y - 2, 19, 9, '#f4a259'); ell(x + 16, y - 2, 19, 9, '#f4a259'); // paws
    g.strokeStyle = 'rgba(160,80,20,0.6)'; g.lineWidth = 2.6;
    [-38, -30, 8, 16].forEach(function (dx) {
      g.beginPath(); g.moveTo(x + dx, y - 8); g.lineTo(x + dx, y - 1); g.stroke(); });
    circ(x - 6, y - 58, 7, '#f59e0b'); circ(x - 8, y - 60, 2.4, '#fff7cc'); // bell
  }
  function drawMaya(t) {
    var painting = !!state.current;
    var celebrate = Date.now() < fx.celebrateUntil;
    var bob = Math.sin(t / 620) * 5;
    var jump = celebrate ? Math.abs(Math.sin(t / 190)) * 26 : 0;
    var cx = 203, feet = 1148 - jump, by = bob - jump;
    ell(cx + 6, 1156, 118, 20, 'rgba(90,45,10,0.34)');
    var skin = '#c68642', skinD = '#a96c33', hair = '#2e1a10';
    // legs + socks + shoes
    limb(cx - 34, feet - 168 + by * 0.4, cx - 40, feet - 84, cx - 42, feet - 16, 30, skin);
    limb(cx + 36, feet - 168 + by * 0.4, cx + 44, feet - 84, cx + 50, feet - 16, 30, skin);
    rr(cx - 57, feet - 52, 31, 34, 9, '#fff7e6'); rr(cx + 35, feet - 52, 31, 34, 9, '#fff7e6');
    g.fillStyle = '#ef4444'; g.fillRect(cx - 57, feet - 52, 31, 8); g.fillRect(cx + 35, feet - 52, 31, 8);
    ell(cx - 44, feet - 8, 34, 15, '#7c2d12'); ell(cx + 54, feet - 8, 34, 15, '#7c2d12');
    ell(cx - 52, feet - 15, 17, 8, '#a16207'); ell(cx + 46, feet - 15, 17, 8, '#a16207');
    // pleated teal skirt
    var sway = Math.sin(t / 700) * 6;
    g.fillStyle = '#0f766e';
    g.beginPath(); g.moveTo(cx - 62, feet - 300 + by);
    g.quadraticCurveTo(cx, feet - 330 + by, cx + 62, feet - 300 + by);
    g.lineTo(cx + 96 + sway, feet - 158 + by * 0.5);
    g.quadraticCurveTo(cx, feet - 132 + by * 0.5, cx - 96 + sway, feet - 158 + by * 0.5);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(4,60,55,0.55)'; g.lineWidth = 5;
    for (var pi = -3; pi <= 3; pi++) {
      g.beginPath(); g.moveTo(cx + pi * 17, feet - 298 + by);
      g.quadraticCurveTo(cx + pi * 23 + sway * 0.5, feet - 225, cx + pi * 27 + sway, feet - 152 + by * 0.5); g.stroke();
    }
    g.fillStyle = '#14b8a6'; g.fillRect(cx - 64, feet - 312 + by, 128, 17);
    circ(cx, feet - 303 + by, 9, '#f59e0b');
    // striped shirt torso
    g.save();
    g.beginPath();
    g.moveTo(cx - 66, feet - 300 + by); g.quadraticCurveTo(cx - 76, feet - 420 + by, cx - 52, feet - 452 + by);
    g.quadraticCurveTo(cx, feet - 472 + by, cx + 52, feet - 452 + by);
    g.quadraticCurveTo(cx + 76, feet - 420 + by, cx + 66, feet - 300 + by);
    g.closePath(); g.clip();
    g.fillStyle = '#fff7e6'; g.fillRect(cx - 82, feet - 480 + by, 164, 190);
    g.fillStyle = '#fb7185';
    for (var si = 0; si < 5; si++) g.fillRect(cx - 82, feet - 452 + by + si * 36, 164, 17);
    g.restore();
    // cream apron with paint splats, pocket, spare brushes
    g.fillStyle = '#fff3d6';
    g.beginPath(); g.moveTo(cx - 44, feet - 438 + by); g.lineTo(cx + 44, feet - 438 + by);
    g.lineTo(cx + 58, feet - 212 + by); g.quadraticCurveTo(cx, feet - 192 + by, cx - 58, feet - 212 + by);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(180,120,50,0.65)'; g.lineWidth = 4; g.stroke();
    g.strokeStyle = '#e11d63'; g.lineWidth = 9;
    g.beginPath(); g.moveTo(cx - 40, feet - 452 + by); g.quadraticCurveTo(cx, feet - 424 + by, cx + 40, feet - 452 + by); g.stroke();
    [['#ef4444', -30, -382, 11], ['#3b82f6', 26, -348, 9], ['#22c55e', -12, -316, 8],
     ['#f59e0b', 36, -402, 7], ['#a855f7', -38, -282, 7], ['#ec4899', 14, -262, 6]].forEach(function (sp) {
      circ(cx + sp[1], feet + sp[2] + by, sp[3], sp[0]);
      circ(cx + sp[1] + sp[3] + 5, feet + sp[2] + 6 + by, 3.4, sp[0]);
    });
    rr(cx - 34, feet - 296 + by, 68, 52, 9, '#fde9bd');
    g.strokeStyle = 'rgba(180,120,50,0.7)'; g.lineWidth = 3.5;
    g.strokeRect(cx - 34, feet - 296 + by, 68, 52);
    limb(cx - 16, feet - 292 + by, cx - 22, feet - 330 + by, cx - 26, feet - 352 + by, 7, '#8b5a2b');
    circ(cx - 27, feet - 358 + by, 8, '#3b82f6');
    limb(cx + 12, feet - 292 + by, cx + 18, feet - 326 + by, cx + 24, feet - 346 + by, 7, '#8b5a2b');
    circ(cx + 25, feet - 352 + by, 8, '#ef4444');
    heartPath(cx, feet - 398 + by, 13, '#e11d63', 0.95);
    // left arm + palette
    var palX = cx - 128, palY = feet - 262 + by + Math.sin(t / 800) * 4;
    limb(cx - 58, feet - 438 + by, cx - 104, feet - 372 + by, palX + 16, palY + 12, 27, skin);
    circ(cx - 62, feet - 434 + by, 31, '#fb7185');           // sleeve puff
    ell(palX, palY, 74, 52, '#b07a3f');
    ell(palX, palY - 4, 66, 45, '#c98f4e');
    circ(palX + 30, palY + 16, 11, '#8a5a33');               // thumb hole
    [['#ef4444', -44, -22], ['#f59e0b', -14, -34], ['#fde047', 18, -32], ['#22c55e', 44, -16],
     ['#3b82f6', -50, 8], ['#a855f7', -22, 16], ['#ec4899', 8, 22], ['#fff', -36, -2]].forEach(function (pb) {
      circ(palX + pb[1], palY + pb[2], 12.5, pb[0]);
      circ(palX + pb[1] - 4, palY + pb[2] - 4, 4, 'rgba(255,255,255,0.75)');
    });
    circ(palX + 16, palY + 12, 15, skin);                    // hand under palette
    // right arm + brush: dabs at the easel while painting, waves when idle/celebrating
    var shX = cx + 58, shY = feet - 438 + by;
    var handX, handY;
    if (celebrate) { handX = cx + 128; handY = feet - 560 + by + Math.sin(t / 150) * 14; }
    else if (painting) {
      handX = 322 + Math.sin(t / 430) * 15;
      handY = 716 + Math.sin(t / 310) * 62;
    } else { handX = cx + 122; handY = feet - 520 + by + Math.sin(t / 260) * 16; }
    limb(shX, shY, (shX + handX) / 2 + 14, (shY + handY) / 2 + 44, handX, handY, 27, skin);
    circ(cx + 62, feet - 434 + by, 31, '#fb7185');
    // brush from hand toward canvas (or up when waving)
    var bAng = painting && !celebrate ? -0.5 + Math.sin(t / 310) * 0.22 : -2.25;
    var tipX = handX + Math.cos(bAng) * 86, tipY = handY + Math.sin(bAng) * 86;
    limb(handX - Math.cos(bAng) * 26, handY - Math.sin(bAng) * 26,
         handX, handY, handX + Math.cos(bAng) * 52, handY + Math.sin(bAng) * 52, 11, '#8b5a2b');
    limb(handX + Math.cos(bAng) * 50, handY + Math.sin(bAng) * 50,
         handX + Math.cos(bAng) * 66, handY + Math.sin(bAng) * 66, tipX, tipY, 13, '#d6d3d1');
    circ(tipX, tipY, 10, painting ? '#ec4899' : '#3b82f6');
    circ(handX, handY, 16, skin);
    circ(handX - 5, handY - 5, 5.5, skinD);
    // neck, head, hair, beret
    var hy = feet - 540 + by;
    rr(cx - 19, hy + 58, 38, 46, 12, skin);
    ell(cx, hy + 66, 21, 10, skinD);
    circ(cx - 30, hy + 96, 6, '#f59e0b'); circ(cx, hy + 104, 7, '#e11d63'); circ(cx + 30, hy + 96, 6, '#f59e0b');
    circ(cx - 76, hy + 8, 17, skin); circ(cx + 76, hy + 8, 17, skin);   // ears
    g.strokeStyle = '#f59e0b'; g.lineWidth = 5;
    g.beginPath(); g.arc(cx - 78, hy + 30, 11, 0, 7); g.stroke();
    g.beginPath(); g.arc(cx + 78, hy + 30, 11, 0, 7); g.stroke();
    ell(cx, hy, 78, 86, skin);                               // face
    ell(cx - 30, hy - 34, 34, 24, 'rgba(255,220,190,0.5)');  // forehead light
    // hair: side locks + bun
    circ(cx + 52, hy - 82, 34, hair);
    circ(cx + 40, hy - 94, 13, '#4a2c17');
    g.fillStyle = hair;
    g.beginPath(); g.ellipse(cx, hy - 40, 82, 58, 0, Math.PI, 0); g.fill();
    rr(cx - 88, hy - 44, 27, 128, 13, hair); rr(cx + 61, hy - 44, 27, 128, 13, hair);
    circ(cx - 74, hy + 88, 14, hair); circ(cx + 74, hy + 88, 14, hair);
    g.fillStyle = '#4a2c17';
    g.beginPath(); g.ellipse(cx - 26, hy - 66, 42, 22, -0.4, 0, 7); g.fill();
    circ(cx - 66, hy - 18, 9, '#e11d63'); circ(cx - 66, hy - 18, 3.6, '#fde68a'); // hair flower
    // red beret, tilted
    g.save(); g.translate(cx - 16, hy - 84); g.rotate(-0.21);
    ell(0, 0, 76, 30, '#dc2626'); ell(-8, -9, 58, 20, '#ef4444');
    rr(-4, -34, 9, 15, 4, '#991b1b');
    g.restore();
    // face: brows, eyes (blink / happy), nose, blush, freckles, mouth
    var blink = (t % 3400) < 130 && !celebrate;
    g.strokeStyle = '#3b2416'; g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.arc(cx - 32, hy - 12, 17, Math.PI * 1.18, Math.PI * 1.82); g.stroke();
    g.beginPath(); g.arc(cx + 32, hy - 12, 17, Math.PI * 1.18, Math.PI * 1.82); g.stroke();
    if (celebrate) {
      g.lineWidth = 7;
      g.beginPath(); g.arc(cx - 32, hy + 10, 15, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
      g.beginPath(); g.arc(cx + 32, hy + 10, 15, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    } else if (blink) {
      g.lineWidth = 5.5;
      g.beginPath(); g.moveTo(cx - 46, hy + 6); g.quadraticCurveTo(cx - 32, hy + 12, cx - 18, hy + 6); g.stroke();
      g.beginPath(); g.moveTo(cx + 18, hy + 6); g.quadraticCurveTo(cx + 32, hy + 12, cx + 46, hy + 6); g.stroke();
    } else {
      var look = painting ? 6 : Math.sin(t / 1600) * 4;
      ell(cx - 32, hy + 4, 14, 16, '#fff'); ell(cx + 32, hy + 4, 14, 16, '#fff');
      circ(cx - 32 + look, hy + 6, 8, '#2b1a0e'); circ(cx + 32 + look, hy + 6, 8, '#2b1a0e');
      circ(cx - 29 + look, hy + 2, 3, '#fff'); circ(cx + 35 + look, hy + 2, 3, '#fff');
      g.lineWidth = 4.5;
      [[-46, -4], [-32, -11], [-18, -4], [18, -4], [32, -11], [46, -4]].forEach(function (la) {
        g.beginPath(); g.moveTo(cx + la[0], hy + la[1] + 2);
        g.lineTo(cx + la[0] + (la[0] < 0 ? -5 : 5), hy + la[1] - 6); g.stroke();
      });
    }
    g.strokeStyle = skinD; g.lineWidth = 4.5;
    g.beginPath(); g.moveTo(cx + 2, hy + 14); g.quadraticCurveTo(cx + 10, hy + 30, cx, hy + 36); g.stroke();
    ell(cx - 50, hy + 34, 17, 11, 'rgba(244,114,182,0.55)');
    ell(cx + 50, hy + 34, 17, 11, 'rgba(244,114,182,0.55)');
    g.fillStyle = 'rgba(90,50,20,0.6)';
    [[-24, 30], [-14, 35], [16, 35], [26, 30]].forEach(function (fr) {
      circ(cx + fr[0], hy + fr[1], 2.4, 'rgba(90,50,20,0.6)'); });
    if (celebrate || painting) {
      g.fillStyle = '#7c2d12';
      g.beginPath(); g.arc(cx, hy + 44, 24, 0.06 * Math.PI, 0.94 * Math.PI); g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.fillRect(cx - 19, hy + 45, 38, 9);
      ell(cx, hy + 63, 13, 7, '#f472b6');
    } else {
      g.strokeStyle = '#7c2d12'; g.lineWidth = 6;
      g.beginPath(); g.arc(cx, hy + 40, 22, 0.18 * Math.PI, 0.82 * Math.PI); g.stroke();
    }
    if (state.applause > 4 && t - (fx.lastHeartAt || 0) > 520) {
      fx.lastHeartAt = t; spawnHearts(cx + 105, hy - 30, 2);
    }
  }
  function drawScene(now) {
    var t = now;
    // sky
    var sky = g.createLinearGradient(0, 0, 0, 1440);
    sky.addColorStop(0, '#fda4af'); sky.addColorStop(0.22, '#fdba74');
    sky.addColorStop(0.48, '#fde68a'); sky.addColorStop(0.72, '#f7c873'); sky.addColorStop(1, '#d99a55');
    g.fillStyle = sky; g.fillRect(0, 0, 1080, 1440);
    // sun with a sleepy-happy face, top right
    var sunX = 962, sunY = 108;
    for (var ri = 0; ri < 12; ri++) {
      var ra = ri * 0.524 + t / 9000;
      g.strokeStyle = 'rgba(251,191,36,0.75)'; g.lineWidth = 9; g.lineCap = 'round';
      g.beginPath(); g.moveTo(sunX + Math.cos(ra) * 72, sunY + Math.sin(ra) * 72);
      g.lineTo(sunX + Math.cos(ra) * 94, sunY + Math.sin(ra) * 94); g.stroke();
    }
    circ(sunX, sunY, 64, '#fbbf24'); circ(sunX - 14, sunY - 16, 44, '#fcd34d');
    g.strokeStyle = '#92400e'; g.lineWidth = 5.5; g.lineCap = 'round';
    g.beginPath(); g.arc(sunX - 22, sunY - 6, 11, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.beginPath(); g.arc(sunX + 22, sunY - 6, 11, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.beginPath(); g.arc(sunX, sunY + 12, 17, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    ell(sunX - 38, sunY + 16, 11, 7, 'rgba(244,114,182,0.65)');
    ell(sunX + 38, sunY + 16, 11, 7, 'rgba(244,114,182,0.65)');
    // drifting clouds
    [[150, 88, 0.9], [420, 40, 0.55], [735, 176, 0.8]].forEach(function (cl, i) {
      var x = ((cl[0] + t / (90 + i * 40)) % 1260) - 90;
      [[-52,10,30],[-18,-8,40],[22,-12,44],[56,8,32],[0,14,38]].forEach(function (pu) {
        circ(x + pu[0] * cl[2], cl[1] + pu[1] * cl[2], pu[2] * cl[2], 'rgba(255,250,240,0.92)');
      });
      ell(x + 4, cl[1] + 26 * cl[2], 58 * cl[2], 13 * cl[2], 'rgba(253,186,116,0.45)');
    });
    // birds
    g.strokeStyle = 'rgba(90,45,10,0.75)'; g.lineWidth = 4;
    for (var bi = 0; bi < 4; bi++) {
      var bx = ((bi * 300 + t / 14) % 1240) - 80, byy = 168 + bi * 34 + Math.sin(t / 500 + bi) * 8;
      var flap = Math.sin(t / 160 + bi * 2) * 8;
      g.beginPath(); g.moveTo(bx - 17, byy + flap); g.quadraticCurveTo(bx - 6, byy - 7, bx, byy);
      g.quadraticCurveTo(bx + 6, byy - 7, bx + 17, byy + flap); g.stroke();
    }
    // distant rooftops + chimneys with smoke curls
    g.fillStyle = 'rgba(190,110,80,0.55)';
    g.beginPath(); g.moveTo(0, 470);
    [[0,470],[90,392],[180,470],[300,404],[420,470],[560,396],[700,470],[830,408],[950,470],[1080,400],[1080,560],[0,560]]
      .forEach(function (pt) { g.lineTo(pt[0], pt[1]); });
    g.closePath(); g.fill();
    [150, 640, 980].forEach(function (chx, i) {
      g.fillStyle = 'rgba(160,90,70,0.7)'; g.fillRect(chx, 372, 26, 52);
      for (var sm = 0; sm < 3; sm++) {
        var ph = ((t / 1600) + sm / 3 + i * 0.37) % 1;
        circ(chx + 13 + Math.sin(ph * 7 + i) * 12, 362 - ph * 64, 9 + ph * 15,
          'rgba(255,250,240,' + (0.55 * (1 - ph)).toFixed(2) + ')');
      }
    });
    // side buildings with lit windows + flower boxes
    building(-58, 520, 196, 430, '#f2c094', '#b45309');
    building(942, 520, 196, 430, '#f6d3a7', '#9a3412');
    awning(-30, 742, 168, '#e11d63', '#fff7e6');
    awning(942, 742, 168, '#0f766e', '#fff7e6');
    // cobblestone plaza
    var plaza = g.createLinearGradient(0, 1010, 0, 1380);
    plaza.addColorStop(0, '#d99a55'); plaza.addColorStop(1, '#a96c33');
    g.fillStyle = plaza; g.fillRect(0, 1010, 1080, 430);
    for (var row = 0; row < 7; row++) {
      var cy = 1036 + row * 52, rw = 62 + row * 13;
      for (var col = -1; col < 12; col++) {
        var cxx = col * rw * 1.62 + (row % 2) * rw * 0.8;
        ell(cxx, cy, rw * 0.74, 17 + row * 2.4, row % 2 ? 'rgba(255,220,170,0.20)' : 'rgba(120,70,30,0.16)');
      }
    }
    ell(540, 1168, 470, 58, 'rgba(255,235,200,0.30)');       // warm light pool
    // woven rug under Maya + easel
    ell(470, 1152, 360, 46, '#be3455');
    ell(470, 1152, 318, 38, '#e11d63');
    ell(470, 1152, 262, 30, '#f59e0b');
    ell(470, 1152, 200, 22, '#fff3d6');
    // bunting + string lights + washing line
    bunting(232, 26);
    stringLights(452, 30, t, 15);
    g.strokeStyle = 'rgba(90,45,10,0.85)'; g.lineWidth = 4.5;
    g.beginPath(); g.moveTo(18, 264); g.quadraticCurveTo(540, 304, 1062, 264); g.stroke();
    circ(18, 264, 8, '#7c2d12'); circ(1062, 264, 8, '#7c2d12');
    // trees in planters
    tree(64, 1160, 0.92, t);
    tree(1022, 1160, 0.92, t + 900);
    // stool with brush jar + paint pots by the easel
    ell(796, 1158, 62, 13, 'rgba(90,45,10,0.32)');
    rr(748, 1088, 96, 18, 8, '#8b5a2b');
    limb(762, 1104, 756, 1132, 752, 1156, 12, '#6b421c');
    limb(830, 1104, 836, 1132, 840, 1156, 12, '#6b421c');
    rr(772, 1036, 48, 54, 8, '#93c5fd');
    rr(772, 1036, 48, 14, 7, '#dbeafe');
    limb(786, 1042, 778, 1006, 772, 982, 7, '#8b5a2b'); circ(771, 976, 9, '#22c55e');
    limb(800, 1042, 802, 1002, 806, 976, 7, '#8b5a2b'); circ(807, 970, 9, '#ef4444');
    limb(812, 1042, 822, 1010, 830, 988, 7, '#8b5a2b'); circ(832, 982, 9, '#f59e0b');
    [['#ef4444', 706], ['#3b82f6', 752], ['#f59e0b', 798], ['#22c55e', 844]].forEach(function (pot) {
      rr(pot[1] - 21, 1118, 42, 40, 8, '#fff7e6');
      ell(pot[1], 1120, 21, 8, pot[0]);
      g.fillStyle = pot[0]; g.fillRect(pot[1] - 21, 1134, 42, 10);
    });
    // queue bench behind the waiting sitters
    rr(36, 1306, 1008, 20, 9, '#8b5a2b');
    rr(36, 1336, 1008, 16, 8, '#7c4a1e');
    [90, 360, 640, 920].forEach(function (lx) { rr(lx, 1350, 22, 30, 6, '#5f3714'); });
    g.fillStyle = 'rgba(255,220,170,0.5)';
    for (var sl = 0; sl < 12; sl++) g.fillRect(70 + sl * 84, 1312, 44, 5);
    drawCat(918, 1152, t);
    drawMaya(t);
    // drifting petals / sparkle motes
    for (var mi = 0; mi < 26; mi++) {
      var mx = ((mi * 173 + t / (26 + (mi % 5) * 7)) % 1140) - 30;
      var my = 300 + ((mi * 211 + t / 34) % 900);
      g.save(); g.translate(mx, my); g.rotate(t / 700 + mi);
      ell(0, 0, 8, 4.6, mi % 3 ? 'rgba(253,186,205,0.8)' : 'rgba(253,224,71,0.75)');
      g.restore();
    }
    // confetti / burst particles
    fx.parts = fx.parts.filter(function (pt) { return pt.life > 0; });
    fx.parts.forEach(function (pt) {
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.16; pt.vx *= 0.985;
      pt.life -= pt.decay; pt.rot += pt.vr;
      g.save(); g.globalAlpha = Math.max(0, pt.life);
      g.translate(pt.x, pt.y); g.rotate(pt.rot);
      g.fillStyle = pt.color; g.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
      g.restore();
    });
    // floating hearts
    fx.hearts = fx.hearts.filter(function (h) { return h.life > 0; });
    fx.hearts.forEach(function (h) {
      h.y += h.vy; h.sway += 0.06; h.life -= 0.011;
      heartPath(h.x + Math.sin(h.sway) * 15, h.y, h.size, h.color, Math.max(0, h.life));
    });
  }
  function sceneFrame(now) { drawScene(now); requestAnimationFrame(sceneFrame); }
  requestAnimationFrame(sceneFrame);

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    queueFx.push({ run: function () { joinLine(ev.viewer, '', 'comment'); } });
  });
  TikLive.on('gift', function (ev) {
    if ((ev.coins || 0) < SETTINGS.giftPriorityThreshold) {
      feed.push({ viewer: ev.viewer, text: 'sent a gift — thank you! 💛' });
      return;
    }
    queueFx.push({ run: function () { giftPriority(ev.viewer, ev.coins || 0); } });
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('follow', function (ev) {
    queueFx.push({ run: function () { joinLine(ev.viewer, '🎀 NEW FOLLOWER', 'follow'); } });
  });
  TikLive.on('share', function (ev) {
    queueFx.push({ run: function () { joinLine(ev.viewer, '🔁 SHARED', 'share'); } });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'wandered onto the street — comment anything to join the portrait line! 🎨' });
  });

  // ------------------------------------------------------------ boot
  var saved = store.load(1000 * 60 * 60 * 6);
  if (saved && saved.paintedCount) state.paintedCount = saved.paintedCount;
  drawPaper();
  renderQueue();
  renderGallery();
  renderSitter();
  renderHud();
  scheduleSample();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Paint me! 🎨' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'I want one too' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'again, please!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 25 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'this street corner is so cute' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        queueLength: state.queue.length,
        queueNames: state.queue.map(function (q) { return q.viewer.name; }),
        paintedCount: state.paintedCount,
        galleryCount: state.gallery.length,
        totalComments: state.totalComments,
        extraComments: state.extraComments,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        applause: Math.round(state.applause),
        currentSitter: state.current ? state.current.viewer.name : (state.preparing ? 'preparing' : null),
        currentGold: state.current ? !!state.current.gold : false,
        paintingProgress: state.current ? Math.round(state.current.progress * 100) / 100 : 0,
        goal: SETTINGS.sessionGoal,
        goalReached: state.goalReached
      };
    },
    reset: function () {
      state.queue = [];
      state.gallery = [];
      state.current = null;
      state.preparing = false;
      state.nextAt = 0;
      state.paintedCount = 0;
      state.totalComments = 0;
      state.extraComments = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.applause = 0;
      state.goalReached = false;
      state.sampleDone = false;
      maskCtx.clearRect(0, 0, 520, 640);
      goalOverlayEl.classList.add('hidden');
      statusEl.textContent = 'Waiting for the first comment…';
      store.clear();
      drawPaper();
      renderQueue();
      renderGallery();
      renderSitter();
      renderHud();
      scheduleSample();
    }
  });
})();
