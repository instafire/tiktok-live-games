/* Pop Clinic — a satisfying close-up clinic: pop every spot, say the name. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '022-pop-clinic',
    maxSpotsOnScreen: 12,       // cap on spots shown; overflow waits in the queue
    spotTypeByTier: {            // spot type varies by gift tier (prompt: tier or random)
      small: ['pimple'],
      medium: ['ingrown', 'splinter'],
      large: ['tick']
    },
    followSpotType: 'pimple',    // follow = small spot
    toolMode: 'auto',            // 'auto' picks the right tool per spot; 'manual' needs the streamer to pick
    timedMode: false,            // false = endless, no fail state; true = timed rounds
    roundLengthMs: 180000,       // 3-minute timed rounds (only when timedMode is true)
    likePressurePerLike: 0.6,    // pressure added per batched like on the active spot
    squeezePressure: 25,         // pressure per squeeze click with the right tool
    wrongToolFactor: 0.5,        // pressure multiplier with the wrong tool (manual mode)
    autoSpotIntervalMs: 25000,   // empty room: a few auto-spots appear slowly
    autoSpotMax: 3,              // auto-spots only fill up to this many on screen
    contentSafety: true,         // true = soft, stream-safe pop effects; false = bigger splats
    showNameLabels: true,        // name tag on the active spot (gifter name + photo circle)
    popCelebrationMs: 5000,      // board-clear celebration overlay length
    spotMinDistance: 130,        // spots never spawn closer than this (px) — no overlaps
    storeMaxAgeMs: 24 * 3600 * 1000 // board state persists across disconnects / reloads for a day
  };

  // ------------------------------------------------------------ state
  var state = {
    spots: [],            // {id, type, viewer, x, y, size, pressure, threshold, priority, createdAt}
    queue: [],            // pending spot specs {type, viewer, priority}
    activeId: null,
    tool: 'squeezer',     // current tool
    poppedTonight: 0,
    round: 1,
    timeLeftMs: SETTINGS.roundLengthMs,
    roundPopped: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    spotSeq: 0,
    lastAutoSpotAt: Date.now(),
    lastEventAt: Date.now(),
    celebrationAt: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var pressureBar = TikLive.progressBar('💪 PRESSURE');
  var queueFx = TikLive.createQueue({ minGapMs: 200 });

  var skinEl = document.getElementById('pc-skin');
  var spotsEl = document.getElementById('pc-spots');
  var splatsEl = document.getElementById('pc-splats');
  var toolEl = document.getElementById('pc-tool-el');
  var emptyEl = document.getElementById('pc-empty');
  var remainingEl = document.getElementById('pc-remaining');
  var poppedEl = document.getElementById('pc-popped');
  var toolHudEl = document.getElementById('pc-tool');
  var modeEl = document.getElementById('pc-mode');
  var activeWhoEl = document.getElementById('pc-active-who');
  var activeTypeEl = document.getElementById('pc-active-type');
  var queueEl = document.getElementById('pc-queue');
  var overlayEl = document.getElementById('pc-overlay');
  var squeezeBtn = document.getElementById('pc-squeeze-btn');
  var squeezerBtn = document.getElementById('pc-tool-squeezer');
  var tweezersBtn = document.getElementById('pc-tool-tweezers');
  document.getElementById('pc-feed').appendChild(feed.root);
  document.getElementById('pc-pressure-bar').appendChild(pressureBar.root);

  var SKIN_W = 1020, SKIN_H = 680;
  var TOOL_FOR_TYPE = { pimple: 'squeezer', ingrown: 'tweezers', splinter: 'tweezers', tick: 'tweezers' };
  var TYPE_LABEL = { pimple: 'pimple', ingrown: 'ingrown hair', splinter: 'splinter', tick: 'tick' };
  var TYPE_EMOJI = { pimple: '🔴', ingrown: '🌀', splinter: '🪵', tick: '🕷️' };

  // ------------------------------------------------------------ helpers
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function markEvent() { state.lastEventAt = Date.now(); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function activeSpot() {
    for (var i = 0; i < state.spots.length; i++) {
      if (state.spots[i].id === state.activeId) return state.spots[i];
    }
    return null;
  }
  function save() {
    store.save({
      spots: state.spots.map(function (s) {
        return { id: s.id, type: s.type, viewer: s.viewer, x: s.x, y: s.y, size: s.size, pressure: s.pressure, threshold: s.threshold, priority: s.priority };
      }),
      queue: state.queue,
      poppedTonight: state.poppedTonight,
      round: state.round,
      spotSeq: state.spotSeq
    });
  }

  // ------------------------------------------------------------ spots
  function freePosition() {
    for (var tries = 0; tries < 30; tries++) {
      var x = 90 + Math.random() * (SKIN_W - 180);
      var y = 90 + Math.random() * (SKIN_H - 180);
      var ok = true;
      for (var i = 0; i < state.spots.length; i++) {
        if (Math.hypot(state.spots[i].x - x, state.spots[i].y - y) < SETTINGS.spotMinDistance) { ok = false; break; }
      }
      if (ok) return { x: Math.round(x), y: Math.round(y) };
    }
    return null; // no free slot right now — stays queued, retried later
  }
  function spawnSpot(spec) {
    if (state.spots.length >= SETTINGS.maxSpotsOnScreen) {
      state.queue.push(spec);
      renderHud();
      save();
      return false;
    }
    var pos = freePosition();
    if (!pos) {
      state.queue.push(spec);
      renderHud();
      save();
      return false;
    }
    var size = 0.8 + Math.random() * 0.6;
    var spot = {
      id: ++state.spotSeq,
      type: spec.type,
      viewer: spec.viewer,
      x: pos.x, y: pos.y,
      size: Math.round(size * 100) / 100,
      pressure: 0,
      threshold: Math.round(40 + size * 45), // bigger spots need more pressure
      priority: !!spec.priority,
      createdAt: Date.now()
    };
    state.spots.push(spot);
    if (spec.priority) state.activeId = spot.id;
    feed.push({ viewer: spec.viewer, text: TYPE_EMOJI[spec.type] + ' a new ' + TYPE_LABEL[spec.type] + ' appeared — ' + spec.viewer.name + '\'s spot!' });
    renderSpots();
    renderHud();
    save();
    return true;
  }
  function processQueue() {
    while (state.queue.length && state.spots.length < SETTINGS.maxSpotsOnScreen) {
      var spec = state.queue[0];
      var before = state.spots.length;
      spawnSpot(spec);
      if (state.spots.length === before) break; // no free position — wait
      state.queue.shift();
    }
    renderHud();
  }
  function selectSpot(spot) {
    state.activeId = spot.id;
    if (SETTINGS.toolMode === 'auto') state.tool = TOOL_FOR_TYPE[spot.type];
    renderSpots();
    renderActive();
  }
  function addPressure(spot, amount) {
    if (!spot) return;
    spot.pressure = Math.min(spot.threshold, spot.pressure + amount);
    renderActive();
    if (spot.pressure >= spot.threshold) popSpot(spot);
  }
  function popSpot(spot) {
    var idx = state.spots.indexOf(spot);
    if (idx === -1) return;
    state.spots.splice(idx, 1);
    state.poppedTonight++;
    if (SETTINGS.timedMode) state.roundPopped++;
    if (state.activeId === spot.id) state.activeId = null;
    // Pop effect: soft (stream-safe) or bigger splat.
    var splat = TikLive.el('div', 'pc-splat' + (SETTINGS.contentSafety ? ' soft' : ' real'));
    splat.style.left = (spot.x - 70) + 'px';
    splat.style.top = (spot.y - 70) + 'px';
    splat.innerHTML = '<span class="pc-pop-text">POP!</span>';
    splatsEl.appendChild(splat);
    setTimeout(function () { if (splat.parentNode) splat.parentNode.removeChild(splat); }, 900);
    feed.push({ viewer: spot.viewer, text: '💥 POP! ' + spot.viewer.name + '\'s ' + TYPE_LABEL[spot.type] + ' is clear! ' });
    TikLive.audio.pop();
    TikLive.audio.chaChing();
    // Next priority spot (e.g. from a share) becomes active automatically.
    var next = null;
    for (var i = 0; i < state.spots.length; i++) {
      if (state.spots[i].priority) { next = state.spots[i]; break; }
    }
    if (next) selectSpot(next);
    processQueue();
    renderSpots();
    renderActive();
    renderHud();
    save();
    // Board clear: every spot popped, nothing queued.
    if (!state.spots.length && !state.queue.length && state.poppedTonight > 0) {
      celebrateClear();
    }
  }
  function celebrateClear() {
    state.celebrationAt = Date.now();
    document.getElementById('pc-overlay-emoji').textContent = '✨';
    document.getElementById('pc-overlay-title').textContent = 'SKIN CLEAR!';
    document.getElementById('pc-overlay-sub').textContent =
      'Every spot popped — ' + state.poppedTonight + ' popped tonight! New gifts plant fresh spots.';
    overlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    setTimeout(function () { overlayEl.classList.add('hidden'); state.celebrationAt = 0; }, SETTINGS.popCelebrationMs);
  }

  // ------------------------------------------------------------ rendering
  function spotInnerHTML(spot) {
    if (spot.type === 'pimple') {
      return '<div class="pc-bump"></div><div class="pc-whitehead"></div>';
    }
    if (spot.type === 'ingrown') {
      return '<div class="pc-hair"></div><div class="pc-bump small"></div>';
    }
    if (spot.type === 'splinter') {
      return '<div class="pc-splinter"></div>';
    }
    // tick: dark body + 8 legs
    var legs = '';
    for (var i = 0; i < 8; i++) legs += '<span class="pc-leg" style="transform: rotate(' + (i * 45) + 'deg)"></span>';
    return '<div class="pc-tick-body"></div>' + legs;
  }
  function renderSpots() {
    spotsEl.innerHTML = '';
    state.spots.forEach(function (spot) {
      var el = TikLive.el('div', 'pc-spot ' + spot.type + (spot.id === state.activeId ? ' active' : '') + (spot.priority ? ' priority' : ''));
      var d = Math.round(64 * spot.size);
      el.style.left = (spot.x - d / 2) + 'px';
      el.style.top = (spot.y - d / 2) + 'px';
      el.style.width = d + 'px';
      el.style.height = d + 'px';
      el.setAttribute('data-spot-id', String(spot.id));
      el.innerHTML = spotInnerHTML(spot) +
        '<span class="pc-dot" style="background:' + TikLive.colorFor(spot.viewer.name) + '"></span>';
      el.addEventListener('click', function () {
        if (state.activeId === spot.id) {
          // Second tap on the active spot squeezes it.
          var correct = TOOL_FOR_TYPE[spot.type] === state.tool;
          addPressure(spot, SETTINGS.squeezePressure * (correct ? 1 : SETTINGS.wrongToolFactor));
          TikLive.audio.thud();
        } else {
          selectSpot(spot);
        }
      });
      spotsEl.appendChild(el);
    });
    emptyEl.style.display = state.spots.length ? 'none' : 'block';
    // Clinical tool enters from the edge toward the active spot.
    var active = activeSpot();
    if (active) {
      toolEl.classList.remove('hidden');
      toolEl.style.left = (active.x - 30) + 'px';
      toolEl.style.top = (active.y - 150) + 'px';
      toolEl.querySelector('.pc-tool-label').textContent = state.tool === 'squeezer' ? '🗜️' : '🔧';
      toolEl.classList.toggle('tweezers', state.tool === 'tweezers');
    } else {
      toolEl.classList.add('hidden');
    }
  }
  function renderActive() {
    var spot = activeSpot();
    if (!spot) {
      activeWhoEl.innerHTML = 'Tap a spot to work on it';
      activeTypeEl.textContent = '';
      pressureBar.set(0, 100);
      pressureBar.setLabel('💪 PRESSURE');
      squeezeBtn.disabled = true;
      return;
    }
    squeezeBtn.disabled = false;
    activeWhoEl.innerHTML = SETTINGS.showNameLabels
      ? TikLive.avatarHTML(spot.viewer, 56) + '<span>' + TikLive.escapeHtml(spot.viewer.name) + '</span>'
      : '<span>' + TikLive.escapeHtml(spot.viewer.name) + '</span>';
    activeTypeEl.textContent = TYPE_EMOJI[spot.type] + ' ' + TYPE_LABEL[spot.type] +
      (spot.priority ? ' — ⭐ PRIORITY (shared)' : '') +
      ' • tool: ' + (state.tool === 'squeezer' ? '🗜️ Squeezer' : '🔧 Tweezers') +
      (TOOL_FOR_TYPE[spot.type] !== state.tool ? ' (wrong tool — half pressure)' : '');
    pressureBar.set(spot.pressure, spot.threshold);
    pressureBar.setLabel('💪 PRESSURE — ' + TYPE_LABEL[spot.type].toUpperCase());
  }
  function renderHud() {
    remainingEl.textContent = '🔴 ' + state.spots.length + ' spot' + (state.spots.length === 1 ? '' : 's');
    poppedEl.textContent = '💥 ' + state.poppedTonight + ' popped tonight';
    toolHudEl.textContent = state.tool === 'squeezer' ? '🗜️ Squeezer' : '🔧 Tweezers';
    if (SETTINGS.timedMode) {
      modeEl.textContent = '⏱ ROUND ' + state.round + ' — ' + fmtTime(state.timeLeftMs) + ' • ' + state.roundPopped + ' popped';
    } else {
      modeEl.textContent = 'ENDLESS • ROUND ' + state.round;
    }
    queueEl.textContent = '⏳ ' + state.queue.length + ' spot' + (state.queue.length === 1 ? '' : 's') + ' waiting in the queue' +
      (state.spots.length >= SETTINGS.maxSpotsOnScreen ? ' (screen full — max ' + SETTINGS.maxSpotsOnScreen + ')' : '');
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    // Likes power the next squeeze: batched likes add pressure to the active spot.
    var spot = activeSpot();
    if (spot) {
      addPressure(spot, batch * SETTINGS.likePressurePerLike);
      feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — powering the squeeze on ' + spot.viewer.name + '\'s ' + TYPE_LABEL[spot.type] + '!' });
    } else {
      feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — tap a spot to put that power to work!' });
    }
    markEvent();
  });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    markEvent();
    // Waiting-room ticker: name shown, no gameplay effect.
    feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    markEvent();
    var types = SETTINGS.spotTypeByTier[ev.tier] || SETTINGS.spotTypeByTier.small;
    var type = pick(types);
    queueFx.push({
      run: function () {
        spawnSpot({ type: type, viewer: ev.viewer, priority: false });
        TikLive.audio.chaChing();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    markEvent();
    queueFx.push({
      run: function () {
        spawnSpot({ type: SETTINGS.followSpotType, viewer: ev.viewer, priority: false });
        feed.push({ viewer: ev.viewer, text: '➕ followed — a small spot joins the clinic!' });
      }
    });
  });
  TikLive.on('share', function (ev) {
    markEvent();
    queueFx.push({
      run: function () {
        spawnSpot({ type: 'pimple', viewer: ev.viewer, priority: true });
        feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — a ⭐ PRIORITY spot, popped next!' });
      }
    });
  });
  TikLive.on('join', function (ev) {
    markEvent();
    feed.push({ viewer: ev.viewer, text: 'joined the waiting room — gifts plant spots with your name on them!' });
  });

  // ------------------------------------------------------------ controls + loop
  squeezeBtn.addEventListener('click', function () {
    var spot = activeSpot();
    if (!spot) return;
    var correct = TOOL_FOR_TYPE[spot.type] === state.tool;
    var gain = SETTINGS.squeezePressure * (correct ? 1 : SETTINGS.wrongToolFactor);
    if (!correct) feed.push({ viewer: null, text: '⚠️ Wrong tool for a ' + TYPE_LABEL[spot.type] + ' — half pressure!' });
    TikLive.audio.thud();
    addPressure(spot, gain);
    markEvent();
  });
  function setTool(tool) {
    state.tool = tool;
    squeezerBtn.classList.toggle('active', tool === 'squeezer');
    tweezersBtn.classList.toggle('active', tool === 'tweezers');
    renderActive();
    renderSpots();
  }
  squeezerBtn.addEventListener('click', function () { setTool('squeezer'); });
  tweezersBtn.addEventListener('click', function () { setTool('tweezers'); });
  document.getElementById('pc-reset-btn').addEventListener('click', function () {
    state.spots = [];
    state.queue = [];
    state.activeId = null;
    feed.push({ viewer: null, text: '🧹 Board reset by the streamer — fresh skin, same tonight count.' });
    renderSpots();
    renderActive();
    renderHud();
    save();
  });
  // (Tap-tap on a spot squeezes it — handled in the per-spot click listener
  // in renderSpots, so a first tap only selects and never double-fires.)

  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the board — state persists
    processQueue();
    // Timed mode: round clock.
    if (SETTINGS.timedMode && state.celebrationAt === 0) {
      state.timeLeftMs -= 500;
      if (state.timeLeftMs <= 0) {
        document.getElementById('pc-overlay-emoji').textContent = '⏱️';
        document.getElementById('pc-overlay-title').textContent = 'TIME!';
        document.getElementById('pc-overlay-sub').textContent =
          'Round ' + state.round + ' over — ' + state.roundPopped + ' spots popped. Fresh round starting!';
        overlayEl.classList.remove('hidden');
        TikLive.audio.fanfare();
        setTimeout(function () { overlayEl.classList.add('hidden'); }, SETTINGS.popCelebrationMs);
        state.spots = [];
        state.queue = [];
        state.activeId = null;
        state.round++;
        state.roundPopped = 0;
        state.timeLeftMs = SETTINGS.roundLengthMs;
        renderSpots();
        renderActive();
        save();
      }
      renderHud();
    }
    // Empty room: a few auto-spots appear slowly so the clinic never sits empty.
    var now = Date.now();
    if (now - state.lastEventAt > SETTINGS.autoSpotIntervalMs &&
        now - state.lastAutoSpotAt > SETTINGS.autoSpotIntervalMs &&
        state.spots.length + state.queue.length < SETTINGS.autoSpotMax) {
      state.lastAutoSpotAt = now;
      spawnSpot({ type: pick(['pimple', 'ingrown', 'splinter']), viewer: TikLive.viewerFrom('Walk-in'), priority: false });
    }
  }, 500);

  // ------------------------------------------------------------ boot
  var saved = store.load(SETTINGS.storeMaxAgeMs);
  if (saved && Array.isArray(saved.spots)) {
    state.spots = saved.spots.filter(function (s) { return s && s.type && s.viewer; });
    state.queue = Array.isArray(saved.queue) ? saved.queue : [];
    state.poppedTonight = saved.poppedTonight || 0;
    state.round = saved.round || 1;
    state.spotSeq = saved.spotSeq || state.spots.length;
    if (state.spots.length) state.activeId = state.spots[0].id;
  }
  renderSpots();
  renderActive();
  renderHud();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'pop the big one!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 30 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'so satisfying' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var active = activeSpot();
      return {
        game: SETTINGS.gameId,
        spotsRemaining: state.spots.length,
        queued: state.queue.length,
        poppedTonight: state.poppedTonight,
        activeSpot: active ? { name: active.viewer.name, type: active.type, pressure: Math.round(active.pressure), threshold: active.threshold, priority: active.priority } : null,
        tool: state.tool,
        toolMode: SETTINGS.toolMode,
        timedMode: SETTINGS.timedMode,
        round: state.round,
        timeLeftMs: SETTINGS.timedMode ? Math.max(0, state.timeLeftMs) : null,
        contentSafety: SETTINGS.contentSafety,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments
      };
    },
    reset: function () {
      state.spots = [];
      state.queue = [];
      state.activeId = null;
      state.tool = 'squeezer';
      state.poppedTonight = 0;
      state.round = 1;
      state.timeLeftMs = SETTINGS.roundLengthMs;
      state.roundPopped = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.spotSeq = 0;
      state.celebrationAt = 0;
      state.lastEventAt = Date.now();
      state.lastAutoSpotAt = Date.now();
      overlayEl.classList.add('hidden');
      squeezerBtn.classList.add('active');
      tweezersBtn.classList.remove('active');
      store.clear();
      renderSpots();
      renderActive();
      renderHud();
    }
  });

  // ------------------------------------------------------------ ART LAYER
  // Presentation only: canvas clinic + characters behind the DOM.
  // Reads state; never writes it. DOM spots stay the tap targets.
  (function art() {
    var canvas = document.getElementById('pc-canvas');
    var stage = document.getElementById('stage');
    if (!canvas || !stage) return;
    var ctx = canvas.getContext('2d');
    var W = 1080, H = 1920;
    var parts = [], floats = [];
    var seen = {}, prevSpots = {}, prev = { popped: 0, gifts: 0, likes: 0, activeId: null };
    var cheerUntil = 0, start = performance.now();

    function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
    function ell(x, y, rx, ry, fill, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
    function line(x1, y1, x2, y2, col, w) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke(); }
    function grad(x, y, r, stops) { var g = ctx.createRadialGradient(x, y, 4, x, y, r); stops.forEach(function (s) { g.addColorStop(s[0], s[1]); }); return g; }
    function burst(x, y, n, cols, spd, shape) {
      for (var i = 0; i < n; i++) { var a = Math.random() * 6.283, s = spd * (0.35 + Math.random());
        parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.5, life: 1, decay: 0.012 + Math.random() * 0.014, r: 5 + Math.random() * 9, col: cols[i % cols.length], shape: shape || 'c', rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3 }); }
    }
    function heart(x, y, s, col, a) { ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(0, 10); ctx.bezierCurveTo(-16, -4, -8, -18, 0, -8); ctx.bezierCurveTo(8, -18, 16, -4, 0, 10); ctx.fillStyle = col; ctx.fill(); ctx.restore(); ctx.globalAlpha = 1; }
    function star(x, y, r, col, a, rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.globalAlpha = a; ctx.beginPath(); for (var i = 0; i < 8; i++) { var rad = i % 2 ? r * 0.42 : r, an = i * Math.PI / 4; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(an) * rad, Math.sin(an) * rad); } ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.restore(); ctx.globalAlpha = 1; }
    function eyes(x, y, dx, r, lookX, lookY, blink, happy, col) {
      col = col || '#33241a';
      [-1, 1].forEach(function (s) {
        if (happy) { ctx.beginPath(); ctx.arc(x + s * dx, y + 3, r * 1.15, Math.PI * 1.08, Math.PI * 1.92); ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke(); }
        else if (blink) line(x + s * dx - r, y, x + s * dx + r, y, col, 5);
        else { circ(x + s * dx, y, r + 3.5, '#fff'); circ(x + s * dx + lookX * r * 0.45, y + lookY * r * 0.45, r * 0.62, col); circ(x + s * dx + lookX * r * 0.45 + 2.5, y + lookY * r * 0.45 - 2.5, r * 0.24, '#fff'); }
      });
    }
    function blush(x, y, dx, r) { ell(x - dx, y, r, r * 0.55, 'rgba(244,114,90,.45)'); ell(x + dx, y, r, r * 0.55, 'rgba(244,114,90,.45)'); }

    function drawRoom(t, skin) {
      var g = ctx.createLinearGradient(0, 0, 0, 1120);
      g.addColorStop(0, '#d9f4ee'); g.addColorStop(0.5, '#bfe9df'); g.addColorStop(1, '#9fd8cb');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 1120);
      ctx.strokeStyle = 'rgba(40,130,120,.13)'; ctx.lineWidth = 3;
      for (var x = 0; x <= W; x += 90) line(x, 0, x, 1120, 'rgba(40,130,120,.11)', 3);
      for (var y = 45; y < 1120; y += 90) line(0, y, W, y, 'rgba(40,130,120,.11)', 3);
      // window with blinds top-left
      ctx.save(); rr(24, 22, 236, 250, 22); ctx.clip();
      var wg = ctx.createLinearGradient(0, 22, 0, 272); wg.addColorStop(0, '#bdeaff'); wg.addColorStop(1, '#eafcff');
      ctx.fillStyle = wg; ctx.fillRect(24, 22, 236, 250);
      circ(196, 84, 40, grad(196, 84, 56, [[0, '#fff3a6'], [1, '#ffb703']]));
      eyes(196, 80, 13, 5, 0, 0, false, true, '#8a5a00');
      ctx.beginPath(); ctx.arc(196, 92, 13, 0.15 * Math.PI, 0.85 * Math.PI); ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.stroke();
      ell(92, 150, 46, 19, 'rgba(255,255,255,.92)'); ell(120, 138, 32, 17, 'rgba(255,255,255,.92)');
      ctx.fillStyle = '#7ec850'; ctx.beginPath(); ctx.moveTo(24, 272); ctx.quadraticCurveTo(120, 214, 190, 248); ctx.quadraticCurveTo(232, 230, 260, 250); ctx.lineTo(260, 272); ctx.closePath(); ctx.fill();
      for (var bl = 0; bl < 6; bl++) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(24, 30 + bl * 26, 236, 13); }
      ctx.restore();
      rr(24, 22, 236, 250, 22); ctx.strokeStyle = '#2a7a72'; ctx.lineWidth = 11; ctx.stroke();
      line(142, 22, 142, 272, '#2a7a72', 7);
      // poster top-right: big cross + chart lines
      ctx.save(); ctx.translate(936, 140); ctx.rotate(0.03);
      rr(-104, -118, 208, 236, 16); ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.strokeStyle = 'rgba(42,122,114,.5)'; ctx.lineWidth = 5; ctx.stroke();
      rr(-26, -92, 52, 104, 12); ctx.fillStyle = '#ef476f'; ctx.fill();
      rr(-52, -66, 104, 52, 12); ctx.fillStyle = '#ef476f'; ctx.fill();
      [34, 62, 90].forEach(function (yy, i) { rr(-72, yy, 144 - i * 34, 15, 7); ctx.fillStyle = '#bfe9df'; ctx.fill(); });
      circ(58, 88, 17, '#ffd166'); star(58, 88, 11, '#fff', 0.95, t);
      ctx.restore();
      // shelf with bottles right, under poster
      rr(902, 300, 162, 16, 8); ctx.fillStyle = '#2a7a72'; ctx.fill();
      var bottles = [[932, '#38bdf8', 58], [982, '#f4b942', 72], [1032, '#f497b6', 64]];
      bottles.forEach(function (b, i) {
        var bob = Math.sin(t * 1.7 + i * 1.9) * 2;
        rr(b[0] - 21, 300 - b[2] + bob, 42, b[2], 10); ctx.fillStyle = b[1]; ctx.fill();
        rr(b[0] - 10, 284 - b[2] + bob, 20, 18, 5); ctx.fillStyle = '#134e4a'; ctx.fill();
        rr(b[0] - 15, 300 - b[2] * 0.62 + bob, 30, 24, 5); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill();
        line(b[0] - 9, 300 - b[2] * 0.62 + 12 + bob, b[0] + 9, 300 - b[2] * 0.62 + 12 + bob, '#2a7a72', 4);
        line(b[0], 300 - b[2] * 0.62 + 3 + bob, b[0], 300 - b[2] * 0.62 + 21 + bob, '#2a7a72', 4);
      });
      // floor + lower panel
      var fg = ctx.createLinearGradient(0, 1060, 0, 1200);
      fg.addColorStop(0, '#8fd0c2'); fg.addColorStop(1, '#5ea99a');
      ctx.fillStyle = fg; ctx.fillRect(0, 1060, W, 140);
      for (var fx = -80; fx < W + 80; fx += 120) line(fx, 1200, fx + 60, 1060, 'rgba(20,90,80,.18)', 4);
      var bg = ctx.createLinearGradient(0, 1200, 0, H);
      bg.addColorStop(0, '#175e57'); bg.addColorStop(0.4, '#114a45'); bg.addColorStop(1, '#0a3330');
      ctx.fillStyle = bg; ctx.fillRect(0, 1200, W, H - 1200);
      for (var d = 0; d < 3; d++) { rr(36 + d * 352, 1246, 316, 600, 22); ctx.strokeStyle = 'rgba(160,240,225,.12)'; ctx.lineWidth = 5; ctx.stroke(); }
      // plant bottom-left of scene
      rr(38, 1004, 64, 60, 9); ctx.fillStyle = '#c65d3a'; ctx.fill();
      rr(30, 990, 80, 20, 8); ctx.fillStyle = '#a34a2c'; ctx.fill();
      for (var lf = 0; lf < 7; lf++) {
        var la = -Math.PI / 2 + (lf - 3) * 0.42 + Math.sin(t * 1.8 + lf) * 0.05;
        ell(70 + Math.cos(la) * 46, 984 + Math.sin(la) * 46, 13, 31, lf % 2 ? '#2f9e63' : '#43b96e', la + Math.PI / 2);
      }
      // waiting chairs hint bottom-right
      [872, 978].forEach(function (cx) {
        rr(cx - 44, 1002, 88, 66, 16); ctx.fillStyle = '#2a9d8f'; ctx.fill();
        rr(cx - 44, 1062, 88, 20, 9); ctx.fillStyle = '#1f7a6e'; ctx.fill();
        line(cx - 34, 1082, cx - 34, 1126, '#38635e', 9); line(cx + 34, 1082, cx + 34, 1126, '#38635e', 9);
      });
    }

    function drawSkin(t, skin) {
      // exam table under skin
      ell(skin.cx, skin.y + skin.h + 26, skin.w * 0.52, 34, 'rgba(10,60,55,.28)');
      rr(skin.x - 14, skin.y + skin.h - 6, skin.w + 28, 46, 20); ctx.fillStyle = '#e8f6f3'; ctx.fill();
      ctx.strokeStyle = 'rgba(42,122,114,.4)'; ctx.lineWidth = 4; ctx.stroke();
      line(skin.x + 90, skin.y + skin.h + 40, skin.x + 70, skin.y + skin.h + 108, '#5b7a76', 16);
      line(skin.x + skin.w - 90, skin.y + skin.h + 40, skin.x + skin.w - 70, skin.y + skin.h + 108, '#5b7a76', 16);
      circ(skin.x + 68, skin.y + skin.h + 116, 17, '#38635e'); circ(skin.x + skin.w - 68, skin.y + skin.h + 116, 17, '#38635e');
      // the back (skin panel)
      ctx.save(); rr(skin.x, skin.y, skin.w, skin.h, 64); ctx.clip();
      var g = ctx.createLinearGradient(skin.x, skin.y, skin.x + skin.w, skin.y + skin.h);
      g.addColorStop(0, '#f6cfA4'.toLowerCase()); g.addColorStop(0.45, '#efba8b'); g.addColorStop(1, '#e2a06e');
      ctx.fillStyle = g; ctx.fillRect(skin.x, skin.y, skin.w, skin.h);
      ell(skin.cx - 120, skin.y + skin.h * 0.34, skin.w * 0.42, skin.h * 0.4, 'rgba(255,240,215,.4)');
      // shoulder blades + spine shading
      ell(skin.cx - 230, skin.y + 190, 170, 120, 'rgba(190,110,60,.16)', -0.4);
      ell(skin.cx + 230, skin.y + 190, 170, 120, 'rgba(190,110,60,.16)', 0.4);
      ctx.beginPath(); ctx.moveTo(skin.cx, skin.y + 60);
      ctx.quadraticCurveTo(skin.cx + 16, skin.y + skin.h * 0.5, skin.cx, skin.y + skin.h - 90);
      ctx.strokeStyle = 'rgba(170,95,50,.22)'; ctx.lineWidth = 15; ctx.lineCap = 'round'; ctx.stroke();
      // freckles + pores (fixed pseudo-random)
      for (var i = 0; i < 90; i++) {
        var px = skin.x + 40 + ((i * 173) % (skin.w - 80));
        var py = skin.y + 36 + ((i * 211) % (skin.h - 130));
        circ(px, py, i % 9 === 0 ? 5 : 2.6, i % 9 === 0 ? 'rgba(150,85,45,.4)' : 'rgba(170,100,55,.22)');
      }
      // fine hairs
      ctx.strokeStyle = 'rgba(120,70,35,.3)'; ctx.lineWidth = 2.4;
      for (var hh = 0; hh < 26; hh++) {
        var hx = skin.x + 60 + ((hh * 229) % (skin.w - 120));
        var hy = skin.y + 60 + ((hh * 157) % (skin.h - 180));
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(hx + 7, hy - 12, hx + 15, hy - 14); ctx.stroke();
      }
      // breathing sheen
      ell(skin.cx + Math.sin(t * 0.9) * 26, skin.y + skin.h * 0.42, skin.w * 0.34, skin.h * 0.3, 'rgba(255,255,255,.10)');
      heart(skin.x + 300, skin.y + 300, 1.5, 'rgba(190,100,60,.4)', 1);
      heart(skin.x + skin.w - 210, skin.y + skin.h - 240, 1.1, 'rgba(190,100,60,.35)', 1);
      for (var sp = 0; sp < 8; sp++) star(skin.x + 140 + ((sp * 271) % (skin.w - 280)), skin.y + 120 + ((sp * 193) % (skin.h - 280)), 11 + (sp % 3) * 4, 'rgba(255,255,255,.5)', 0.55 + 0.4 * Math.sin(t * 2.6 + sp * 1.8), t + sp);
      // towel drape at bottom
      ctx.beginPath(); ctx.moveTo(skin.x, skin.y + skin.h);
      ctx.lineTo(skin.x, skin.y + skin.h - 74);
      for (var wv = 0; wv <= 8; wv++) ctx.quadraticCurveTo(skin.x + (wv + 0.5) * skin.w / 8, skin.y + skin.h - 74 + (wv % 2 ? 20 : -14), skin.x + (wv + 1) * skin.w / 8, skin.y + skin.h - 74);
      ctx.lineTo(skin.x + skin.w, skin.y + skin.h); ctx.closePath();
      ctx.fillStyle = '#a8e6dd'; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.65)';
      for (var ts = 0; ts < 10; ts++) ctx.fillRect(skin.x + 30 + ts * (skin.w - 60) / 9, skin.y + skin.h - 58, 12, 58);
      ctx.restore();
      rr(skin.x, skin.y, skin.w, skin.h, 64); ctx.strokeStyle = 'rgba(150,85,45,.35)'; ctx.lineWidth = 5; ctx.stroke();
    }

    function drawPatient(t, skin, active) {
      // head turned toward viewer at top-left of the back, hair bun
      var cheer = Date.now() < cheerUntil;
      var press = active ? active.pressure / active.threshold : 0;
      var x = skin.x + 112, y = skin.y + 98 + Math.sin(t * 0.9) * 4;
      // neck + shoulder into panel
      ell(x + 58, y + 66, 74, 46, '#efba8b', 0.5);
      circ(x - 8, y - 78, 40, '#4a2c17'); // bun
      circ(x - 20, y - 92, 14, '#6b4226');
      star(x + 22, y - 96, 15, '#ffd166', 0.95, t * 1.4);
      circ(x - 62, y + 8, 16, '#f2b98a');
      circ(x, y, 74, grad(x - 26, y - 30, 130, [[0, '#ffd9b3'], [1, '#eda96f']]));
      // hair cap
      ctx.beginPath(); ctx.arc(x, y - 8, 74, Math.PI * 0.95, Math.PI * 2.02);
      ctx.quadraticCurveTo(x + 30, y - 58, x, y - 52);
      ctx.quadraticCurveTo(x - 44, y - 60, x - 74, y - 14); ctx.closePath();
      ctx.fillStyle = '#4a2c17'; ctx.fill();
      ell(x - 66, y + 26, 15, 42, '#4a2c17');
      // face: wince with pressure, relief on pop
      var blink = (t % 3.7) > 3.54;
      line(x - 44, y - 24 + press * 8, x - 15, y - 28 - press * 4, '#4a2c17', 8);
      line(x + 44, y - 24 + press * 8, x + 15, y - 28 - press * 4, '#4a2c17', 8);
      eyes(x, y - 4, 28, 9.5, active ? 0.55 : 0.15, 0.25, blink || press > 0.72, cheer);
      ell(x, y + 16, 11, 14, '#e89a5f');
      blush(x, y + 26, 48, 16);
      if (cheer) { ell(x, y + 50, 18, 15, '#7c2d12'); ell(x, y + 57, 12, 8, '#e88bb0'); }
      else if (press > 0.45) { // gritted teeth
        rr(x - 24, y + 38, 48, 20, 9); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 4; ctx.stroke();
        [-12, 0, 12].forEach(function (off) { line(x + off, y + 39, x + off, y + 57, 'rgba(124,45,18,.5)', 3); });
        line(x - 23, y + 48, x + 23, y + 48, 'rgba(124,45,18,.5)', 3);
        var dy = (t * 0.9 % 1) * 38; ell(x + 76, y - 30 + dy, 8, 12, 'rgba(56,189,248,.95)');
      } else { ctx.beginPath(); ctx.arc(x, y + 34, 20, 0.15 * Math.PI, 0.85 * Math.PI); ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke(); }
      // earring
      circ(x - 62, y + 30, 7, '#ffd166');
    }

    function drawSpot(t, skin, spot, isActive) {
      var x = skin.x + spot.x * skin.sx, y = skin.y + spot.y * skin.sy;
      var born = seen[spot.id] || (seen[spot.id] = performance.now());
      var age = Math.min(1, (performance.now() - born) / 320);
      var popIn = 0.4 + 0.6 * (1 - Math.pow(1 - age, 3)) + Math.sin(age * Math.PI) * 0.14;
      var press = spot.pressure / spot.threshold;
      var wob = 1 + Math.sin(t * (3 + press * 9) + spot.id * 2.1) * (0.03 + press * 0.07);
      var r = 46 * spot.size * popIn * wob * (1 + press * 0.22);
      // contact shadow + inflamed halo
      ell(x, y + r * 0.72, r * 1.02, r * 0.34, 'rgba(150,80,40,.3)');
      circ(x, y, r * 1.5, grad(x, y, r * 1.6, [[0, 'rgba(239,90,80,.4)'], [1, 'rgba(239,90,80,0)']]));
      ctx.save(); ctx.translate(x, y);
      if (spot.type === 'pimple') {
        circ(0, 0, r, grad(-r * 0.32, -r * 0.38, r * 1.5, [[0, '#ffb3a0'], [0.5, '#f26d5b'], [1, '#c73e33']]));
        circ(0, -r * 0.16, r * (0.34 + press * 0.2), grad(-r * 0.1, -r * 0.3, r * 0.6, [[0, '#fffdf0'], [0.6, '#fef3c7'], [1, '#f6d67c']]));
        ell(-r * 0.36, -r * 0.44, r * 0.24, r * 0.12, 'rgba(255,255,255,.75)', -0.5);
        // grumpy face
        line(-r * 0.52, -r * 0.02 + press * 6, -r * 0.18, r * 0.1, '#7c2318', 6);
        line(r * 0.52, -r * 0.02 + press * 6, r * 0.18, r * 0.1, '#7c2318', 6);
        eyes(0, r * 0.24, r * 0.34, Math.max(5, r * 0.13), 0, 0, press > 0.7, false, '#5c1a10');
        ctx.beginPath(); ctx.arc(0, r * 0.72, r * 0.24, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = '#7c2318'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke();
        blush(0, r * 0.44, r * 0.62, r * 0.2);
      } else if (spot.type === 'ingrown') {
        circ(0, 0, r * 0.86, grad(-r * 0.3, -r * 0.36, r * 1.3, [[0, '#ffc9a8'], [0.55, '#f08a63'], [1, '#cf5b3d']]));
        ctx.beginPath(); ctx.arc(0, -r * 0.12, r * 0.52, Math.PI * 0.15, Math.PI * 1.75);
        ctx.strokeStyle = '#3f2d20'; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(r * 0.44, -r * 0.42); ctx.quadraticCurveTo(r * 0.78, -r * 0.72, r * 0.66, -r * 1.02);
        ctx.strokeStyle = '#3f2d20'; ctx.lineWidth = 7; ctx.stroke();
        circ(0, -r * 0.12, r * 0.2, '#fef3c7');
        eyes(0, r * 0.34, r * 0.3, Math.max(5, r * 0.12), 0.4, -0.4, press > 0.7, false, '#5c2a10');
        ell(0, r * 0.62, r * 0.14, r * 0.1, '#7c2d12');
        blush(0, r * 0.5, r * 0.56, r * 0.18);
      } else if (spot.type === 'splinter') {
        circ(0, 0, r * 0.8, grad(-r * 0.3, -r * 0.36, r * 1.2, [[0, '#ffd2ae'], [1, '#e88a5f']]));
        ctx.save(); ctx.rotate(0.62 + Math.sin(t * 2.4 + spot.id) * 0.03);
        ctx.beginPath(); ctx.moveTo(-r * 1.15, 7); ctx.lineTo(r * 0.95, -6); ctx.lineTo(r * 1.3, 0); ctx.lineTo(r * 0.95, 8); ctx.lineTo(-r * 1.15, 15); ctx.closePath();
        ctx.fillStyle = grad(0, 0, r * 1.4, [[0, '#d99a55'], [1, '#8a5a24']]); ctx.fill();
        line(-r * 0.9, 6, r * 0.8, 0, 'rgba(90,50,15,.65)', 4);
        line(-r * 0.6, 11, r * 0.5, 5, 'rgba(90,50,15,.45)', 3);
        ctx.restore();
        circ(r * 0.32, -r * 0.2, r * 0.17, '#fef3c7');
        eyes(0, r * 0.36, r * 0.3, Math.max(5, r * 0.12), -0.5, -0.3, press > 0.7, false, '#5c2a10');
        ctx.beginPath(); ctx.arc(0, r * 0.74, r * 0.2, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      } else { // tick
        for (var leg = 0; leg < 8; leg++) {
          var side = leg < 4 ? -1 : 1, li = leg % 4;
          var wig = Math.sin(t * 9 + leg * 1.7 + spot.id) * 7;
          ctx.beginPath(); ctx.moveTo(side * r * 0.42, -r * 0.42 + li * r * 0.3);
          ctx.quadraticCurveTo(side * r * 0.95, -r * 0.55 + li * r * 0.34 + wig, side * r * 1.12, -r * 0.2 + li * r * 0.36 + wig);
          ctx.strokeStyle = '#292524'; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.stroke();
        }
        ell(0, 0, r * 0.62, r * 0.78, grad(-r * 0.2, -r * 0.3, r * 1.1, [[0, '#8a7a68'], [0.55, '#4a3f34'], [1, '#241d18']]));
        ell(0, r * 0.08, r * 0.42, r * 0.56, 'rgba(200,170,140,.35)');
        [-0.28, 0, 0.28].forEach(function (off) { ctx.beginPath(); ctx.arc(0, off * r, r * 0.5, Math.PI * 0.2, Math.PI * 0.8); ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 4; ctx.stroke(); });
        circ(0, -r * 0.82, r * 0.3, '#33291f');
        eyes(0, -r * 0.86, r * 0.16, Math.max(4.5, r * 0.1), 0, -0.4, false, false, '#120d0a');
        line(-r * 0.14, -r * 1.02, -r * 0.4, -r * 1.3 + Math.sin(t * 7) * 4, '#292524', 6);
        line(r * 0.14, -r * 1.02, r * 0.4, -r * 1.3 + Math.cos(t * 7) * 4, '#292524', 6);
        blush(0, -r * 0.62, r * 0.3, r * 0.13);
      }
      ctx.restore();
      // priority star
      if (spot.priority) star(x, y - r - 30 + Math.sin(t * 4) * 5, 27, '#ffd60a', 1, t * 1.6);
      // active ring + pressure arc
      if (isActive) {
        ctx.beginPath(); ctx.arc(x, y, r + 24, 0, 6.283);
        ctx.setLineDash([18, 14]); ctx.lineDashOffset = -t * 46;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7; ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(x, y, r + 24, -Math.PI / 2, -Math.PI / 2 + press * 6.283);
        ctx.strokeStyle = press > 0.75 ? '#ef476f' : '#ffb703'; ctx.lineWidth = 11; ctx.lineCap = 'round'; ctx.stroke();
      }
      // name chip
      var name = spot.viewer.name || '?';
      ctx.font = '800 27px system-ui';
      var tw = Math.min(260, ctx.measureText(name).width + 82);
      var chipY = Math.min(y + r + 34, skin.y + skin.h - 96);
      rr(x - tw / 2, chipY - 24, tw, 48, 24);
      ctx.fillStyle = isActive ? 'rgba(19,78,74,.94)' : 'rgba(255,255,255,.92)'; ctx.fill();
      ctx.strokeStyle = isActive ? '#ffd166' : 'rgba(42,122,114,.45)'; ctx.lineWidth = 3; ctx.stroke();
      circ(x - tw / 2 + 26, chipY, 14, TikLive.colorFor(name));
      ctx.fillStyle = isActive ? '#ffffff' : '#134e4a'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      var label = name; while (ctx.measureText(label).width > tw - 70 && label.length > 2) label = label.slice(0, -1);
      ctx.fillText(label, x - tw / 2 + 48, chipY + 1);
      return { x: x, y: y, r: r };
    }

    function drawDoctor(t, skin, activePos) {
      var cheer = Date.now() < cheerUntil;
      var jump = cheer ? Math.abs(Math.sin(t * 7)) * 26 : 0;
      var bob = Math.sin(t * 2.1) * 5;
      var x = 952, feet = 1166 - jump, hipY = feet - 162 + bob;
      ell(x, 1172, 88, 16, 'rgba(10,60,55,.3)');
      line(x - 32, hipY, x - 42, feet - 16, '#2f4f6f', 33);
      line(x + 32, hipY, x + 46, feet - 16, '#2f4f6f', 33);
      ell(x - 50, feet - 8, 33, 15, '#134e4a'); ell(x + 56, feet - 8, 33, 15, '#134e4a');
      // coat
      ctx.beginPath(); ctx.moveTo(x - 84, hipY + 30); ctx.quadraticCurveTo(x - 94, hipY - 146, x - 50, hipY - 192);
      ctx.lineTo(x + 50, hipY - 192); ctx.quadraticCurveTo(x + 94, hipY - 146, x + 84, hipY + 30);
      ctx.quadraticCurveTo(x, hipY + 56, x - 84, hipY + 30); ctx.closePath();
      ctx.fillStyle = grad(x - 38, hipY - 156, 230, [[0, '#ffffff'], [1, '#dcebe8']]); ctx.fill();
      ctx.strokeStyle = 'rgba(42,122,114,.4)'; ctx.lineWidth = 4; ctx.stroke();
      // scrubs V + coat opening
      ctx.beginPath(); ctx.moveTo(x - 40, hipY - 194); ctx.lineTo(x + 40, hipY - 194); ctx.lineTo(x, hipY - 96); ctx.closePath();
      ctx.fillStyle = '#14b8a6'; ctx.fill();
      line(x, hipY - 96, x, hipY + 40, 'rgba(42,122,114,.45)', 5);
      rr(x - 66, hipY - 30, 46, 40, 8); ctx.strokeStyle = 'rgba(42,122,114,.5)'; ctx.lineWidth = 4; ctx.stroke();
      line(x - 58, hipY - 44, x - 46, hipY - 18, '#ef476f', 8); // pen
      // stethoscope
      ctx.beginPath(); ctx.moveTo(x - 34, hipY - 186); ctx.quadraticCurveTo(x - 52, hipY - 96, x - 6, hipY - 74);
      ctx.quadraticCurveTo(x + 34, hipY - 60, x + 40, hipY - 104);
      ctx.strokeStyle = '#374151'; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.stroke();
      circ(x + 42, hipY - 112, 17, grad(x + 36, hipY - 118, 26, [[0, '#e5e7eb'], [1, '#6b7280']]));
      circ(x + 42, hipY - 112, 8, '#38bdf8');
      // left arm: thumbs up / cheer
      var shY = hipY - 172;
      var lx = x - 112, ly = shY - (cheer ? 104 : 30) + Math.sin(t * 9) * (cheer ? 14 : 3);
      line(x - 70, shY, lx, ly, '#f2f7f5', 35);
      circ(lx, ly, 22, '#7dd3fc'); // glove
      line(lx, ly - 8, lx - 4, ly - 40, '#7dd3fc', 14);
      // right arm reaches to active spot with tool (or rests)
      var handX, handY;
      if (activePos) { handX = activePos.x + activePos.r + 66; handY = activePos.y - activePos.r - 58; }
      else { handX = x + 104; handY = shY + 96 + Math.sin(t * 2.1) * 6; }
      var elbowX = (x + 70 + handX) / 2 + 34, elbowY = (shY + handY) / 2 + 92;
      ctx.beginPath(); ctx.moveTo(x + 70, shY); ctx.quadraticCurveTo(elbowX, elbowY, handX, handY);
      ctx.strokeStyle = '#f2f7f5'; ctx.lineWidth = 31; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 70, shY + 12); ctx.quadraticCurveTo(elbowX, elbowY + 12, handX, handY + 10);
      ctx.strokeStyle = 'rgba(42,122,114,.28)'; ctx.lineWidth = 9; ctx.stroke();
      circ(handX, handY, 23, '#7dd3fc');
      // tool in hand, aimed at spot
      var aim = activePos ? Math.atan2(activePos.y - handY, activePos.x - handX) : 0.9;
      ctx.save(); ctx.translate(handX, handY); ctx.rotate(aim);
      if (state.tool === 'squeezer') {
        line(0, 0, 52, 0, '#94a3b8', 13);
        ctx.beginPath(); ctx.arc(74, 0, 24, 0, 6.283); ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 11; ctx.stroke();
        ctx.beginPath(); ctx.arc(74, 0, 24, Math.PI * 1.1, Math.PI * 1.6); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 6; ctx.stroke();
        rr(-34, -13, 38, 26, 9); ctx.fillStyle = '#0891b2'; ctx.fill();
      } else {
        line(0, -7, 88, -2, '#cbd5e1', 9);
        line(0, 7, 88, 2, '#94a3b8', 9);
        rr(-40, -15, 44, 30, 10); ctx.fillStyle = '#7c5cbf'; ctx.fill();
        circ(-18, 0, 6, '#fff');
      }
      ctx.restore();
      // head
      var hy = hipY - 256 + bob * 0.6;
      circ(x - 60, hy + 6, 16, '#c98a5a'); circ(x + 60, hy + 6, 16, '#c98a5a');
      circ(x, hy, 63, grad(x - 22, hy - 26, 114, [[0, '#e8b083'], [1, '#c98a5a']]));
      // hair: dark bob
      ctx.beginPath(); ctx.arc(x, hy - 6, 66, Math.PI * 0.92, Math.PI * 2.08);
      ctx.quadraticCurveTo(x + 58, hy + 40, x + 44, hy + 52);
      ctx.quadraticCurveTo(x + 20, hy - 34, x - 6, hy - 36);
      ctx.quadraticCurveTo(x - 48, hy - 30, x - 52, hy + 48);
      ctx.quadraticCurveTo(x - 68, hy + 34, x - 66, hy - 10); ctx.closePath();
      ctx.fillStyle = '#2b2118'; ctx.fill();
      // head mirror
      line(x - 52, hy - 52, x + 52, hy - 52, '#38635e', 13);
      circ(x, hy - 56, 27, grad(x - 8, hy - 64, 40, [[0, '#ffffff'], [1, '#9fb8b2']]));
      circ(x, hy - 56, 10, '#38635e');
      star(x - 12, hy - 68, 10, '#fff', 0.9, t * 2);
      // mask pulled under chin
      rr(x - 34, hy + 52, 68, 30, 14); ctx.fillStyle = '#a5e8f5'; ctx.fill();
      ctx.strokeStyle = 'rgba(8,145,178,.5)'; ctx.lineWidth = 3; ctx.stroke();
      line(x - 34, hy + 60, x - 58, hy + 18, 'rgba(255,255,255,.9)', 5);
      line(x + 34, hy + 60, x + 58, hy + 18, 'rgba(255,255,255,.9)', 5);
      // face: eyes track active spot
      var lookX = activePos ? Math.max(-1, Math.min(1, (activePos.x - x) / 460)) : -0.2;
      var lookY = activePos ? Math.max(-1, Math.min(1, (activePos.y - hy) / 460)) : 0.1;
      var blink = (t % 4.1) > 3.94;
      line(x - 40, hy - 22, x - 14, hy - 26, '#2b2118', 7);
      line(x + 40, hy - 22, x + 14, hy - 26, '#2b2118', 7);
      eyes(x, hy - 4, 26, 8.5, lookX, lookY, blink, cheer, '#2b1a10');
      ell(x, hy + 14, 10, 13, '#b5794a');
      blush(x, hy + 22, 44, 14);
      if (cheer) { ell(x, hy + 42, 16, 13, '#7c2d12'); ell(x, hy + 48, 10, 7, '#e88bb0'); }
      else { ctx.beginPath(); ctx.arc(x, hy + 30, 18, 0.15 * Math.PI, 0.85 * Math.PI); ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke(); }
    }

    function frame(nowMs) {
      var t = (nowMs - start) / 1000;
      var sr = stage.getBoundingClientRect(), kr = skinEl.getBoundingClientRect();
      var sxu = sr.width / W, syu = sr.height / H;
      var skin = {
        x: (kr.left - sr.left) / sxu, y: (kr.top - sr.top) / syu,
        w: kr.width / sxu, h: kr.height / syu,
        sx: (kr.width / sxu) / SKIN_W, sy: (kr.height / syu) / SKIN_H
      };
      skin.cx = skin.x + skin.w / 2;
      var active = activeSpot();
      // reactions: popped spots burst at last position
      var nowIds = {};
      state.spots.forEach(function (s) { nowIds[s.id] = s; });
      Object.keys(prevSpots).forEach(function (id) {
        if (!nowIds[id]) {
          var p = prevSpots[id];
          var px = skin.x + p.x * skin.sx, py = skin.y + p.y * skin.sy;
          burst(px, py, SETTINGS.contentSafety ? 30 : 44,
            SETTINGS.contentSafety ? ['#ffd166', '#fff3b0', '#95d5b2', '#f497b6'] : ['#a3d65c', '#d9f99d', '#65a30d'],
            SETTINGS.contentSafety ? 6 : 8, 's');
          floats.push({ x: px, y: py - 60, text: 'POP! ' + (p.viewer.name || ''), life: 1 });
          cheerUntil = Date.now() + 1600;
          delete seen[id];
        }
      });
      prevSpots = {};
      state.spots.forEach(function (s) { prevSpots[s.id] = { x: s.x, y: s.y, viewer: s.viewer }; });
      if (state.totalGifts > prev.gifts && state.spots.length) {
        var newest = state.spots[state.spots.length - 1];
        burst(skin.x + newest.x * skin.sx, skin.y + newest.y * skin.sy, 18, ['#ffd166', '#f497b6', '#8ecae6'], 4.5, 's');
      }
      if (state.totalLikes > prev.likes) {
        for (var i = 0; i < 5; i++) parts.push({ x: 140 + Math.random() * 800, y: 1140, vx: (Math.random() - 0.5) * 1.6, vy: -3.4 - Math.random() * 2, life: 1, decay: 0.008, r: 13 + Math.random() * 9, col: '#ff5d8f', shape: 'h', rot: 0, vr: 0 });
      }
      if (!state.spots.length && !state.queue.length && state.poppedTonight > prev.popped && state.poppedTonight > 0) {
        burst(540, 640, 100, ['#ffd60a', '#14b8a6', '#f497b6', '#8ecae6'], 10, 'r');
      }
      prev = { popped: state.poppedTonight, gifts: state.totalGifts, likes: state.totalLikes, activeId: state.activeId };

      ctx.clearRect(0, 0, W, H);
      drawRoom(t, skin);
      drawSkin(t, skin);
      var cone = ctx.createLinearGradient(880, skin.y, 640, skin.y + skin.h);
      cone.addColorStop(0, 'rgba(255,244,190,.30)'); cone.addColorStop(1, 'rgba(255,244,190,0)');
      ctx.beginPath(); ctx.moveTo(838, skin.y + 6); ctx.lineTo(924, skin.y + 6); ctx.lineTo(1020, skin.y + skin.h); ctx.lineTo(430, skin.y + skin.h); ctx.closePath();
      ctx.fillStyle = cone; ctx.fill();
      var activePos = null;
      state.spots.forEach(function (s) {
        var pos = drawSpot(t, skin, s, s.id === state.activeId);
        if (s.id === state.activeId) activePos = pos;
      });
      drawPatient(t, skin, active);
      drawDoctor(t, skin, activePos);
      // particles + floaters
      parts = parts.filter(function (p) { return p.life > 0; });
      parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.vy += p.shape === 'h' ? -0.012 : 0.15; p.life -= p.decay; p.rot += p.vr;
        if (p.shape === 'h') heart(p.x, p.y, p.r / 16, p.col, Math.min(1, p.life));
        else if (p.shape === 's') star(p.x, p.y, p.r, p.col, Math.min(1, p.life), p.rot);
        else if (p.shape === 'r') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, p.life); ctx.fillStyle = p.col; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore(); ctx.globalAlpha = 1; }
        else circ(p.x, p.y, p.r * p.life, p.col);
      });
      floats = floats.filter(function (f) { return f.life > 0; });
      floats.forEach(function (f) {
        f.y -= 1.7; f.life -= 0.014;
        ctx.save(); ctx.globalAlpha = Math.min(1, f.life * 1.4);
        ctx.font = '900 46px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(19,78,74,.9)'; ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = '#ffe066'; ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      });
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();
})();
