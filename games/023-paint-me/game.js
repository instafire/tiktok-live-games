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
      var g = sctx.createLinearGradient(0, 0, 0, 320);
      g.addColorStop(0, '#fef3c7'); g.addColorStop(1, '#fde68a');
      sctx.fillStyle = g; sctx.fillRect(0, 0, 260, 320);
      // soft sun wash
      sctx.fillStyle = 'rgba(255,255,255,0.35)';
      sctx.beginPath(); sctx.arc(200, 50, 46, 0, 7); sctx.fill();
      // shoulders + head silhouette in the viewer's colour
      sctx.fillStyle = color;
      sctx.beginPath(); sctx.ellipse(130, 300, 95, 70, 0, Math.PI, 0); sctx.fill();
      sctx.fillStyle = '#f2c89b';
      sctx.beginPath(); sctx.arc(130, 140, 62, 0, 7); sctx.fill();
      // hair
      sctx.fillStyle = color;
      sctx.beginPath(); sctx.arc(130, 128, 64, Math.PI, 0); sctx.fill();
      sctx.beginPath(); sctx.arc(130, 118, 58, Math.PI * 1.05, Math.PI * 1.95); sctx.fill();
      // smile + eyes
      sctx.strokeStyle = '#5b3a00'; sctx.lineWidth = 4; sctx.lineCap = 'round';
      sctx.beginPath(); sctx.arc(130, 152, 20, 0.15 * Math.PI, 0.85 * Math.PI); sctx.stroke();
      sctx.fillStyle = '#3d2c00';
      sctx.beginPath(); sctx.arc(108, 132, 5, 0, 7); sctx.fill();
      sctx.beginPath(); sctx.arc(152, 132, 5, 0, 7); sctx.fill();
      // initial on the shirt
      sctx.fillStyle = '#fff'; sctx.font = 'bold 44px system-ui, sans-serif';
      sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
      sctx.fillText(TikLive.escapeHtml(viewer.name).charAt(0).toUpperCase() || '?', 130, 272);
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
    ctx.fillStyle = '#fff8e7'; ctx.fillRect(0, 0, 520, 640);
    ctx.strokeStyle = 'rgba(180,140,60,0.25)'; ctx.lineWidth = 2;
    for (var i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(20 + i * 3, 600); ctx.lineTo(500 - i * 3, 600); ctx.stroke();
    }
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
    // wet-paint sheen on the freshest strokes
    if (c.progress < 1) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 0, 520, 640);
    }
  }
  function addBrushStrokes(n) {
    var c = state.current;
    if (!c) return;
    maskCtx.fillStyle = '#ffffff';
    for (var i = 0; i < n; i++) {
      var x = Math.random() * 520;
      var y = Math.random() * 640;
      var r = 18 + Math.random() * 22;
      maskCtx.beginPath(); maskCtx.arc(x, y, r, 0, 7); maskCtx.fill();
      // bristle streak: a short smear from the dab
      maskCtx.beginPath();
      maskCtx.ellipse(x + (Math.random() * 24 - 12), y + (Math.random() * 10 - 5), r * 0.9, r * 0.45, Math.random() * 3, 0, 7);
      maskCtx.fill();
    }
  }
  function renderQueue() {
    queueEl.innerHTML = '';
    var visible = state.queue.slice(0, 10);
    visible.forEach(function (q, idx) {
      var el = TikLive.el('div', 'pm-q' + (q.gold ? ' gold' : '') + (idx === 0 ? ' next' : ''));
      var badge = q.badge ? '<div class="pm-q-badge">' + TikLive.escapeHtml(q.badge) + '</div>' : '';
      var count = q.count > 1 ? '<div class="pm-q-count">×' + q.count + '</div>' : '';
      el.innerHTML = TikLive.avatarHTML(q.viewer, 64) +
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
      el.innerHTML = '<div class="pm-g-peg"></div>' +
        TikLive.avatarHTML(g.viewer, 72) +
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
