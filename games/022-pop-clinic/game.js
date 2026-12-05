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
})();
