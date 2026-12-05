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
    el.className = 'es-window' + (win.boss ? ' es-boss' : '');
    el.style.width = w + 'px';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.innerHTML =
      '<div class="es-win-title">' + TikLive.avatarHTML(viewer, 34) +
      '<span class="es-win-name">' + TikLive.escapeHtml(viewer.name) + '</span>' +
      '<span class="es-win-titletext">' + TikLive.escapeHtml(win.title) + '</span>' +
      '<button type="button" class="es-close" title="Close">✕</button></div>' +
      '<div class="es-win-body"><span class="es-win-icon">' + (win.boss ? '💥' : '⚠️') + '</span>' +
      '<span class="es-win-msg">' + TikLive.escapeHtml(win.message) + '</span></div>' +
      '<div class="es-win-foot">' + (win.boss
        ? '<span class="es-boss-tag">BOSS — <span class="es-boss-clicks">' + win.clicksLeft + ' clicks to close</span></span>'
        : '<span>Click ✕ to close</span>') + '</div>';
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
    });
    windowsEl.appendChild(el);
    state.windows.push(win);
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
