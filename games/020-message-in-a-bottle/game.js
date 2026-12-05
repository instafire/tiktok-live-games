/* Message in a Bottle — a calm comment-reading game on a sunset beach. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '020-message-in-a-bottle',
    autoOpen: true,               // auto-open mode ON by default
    autoOpenIntervalMs: 20000,    // auto-open the oldest bottle every 20s
    sessionGoal: 50,              // optional session goal: bottles read tonight (0 = no goal)
    maxVisibleBottles: 10,        // cap on bottles shown bobbing in the queue; extras counted, not dropped
    displayDurationMs: 12000,     // how long an opened bottle stays centre-stage before the next auto-open can take it
    goldenGiftThreshold: 1,       // any gift of >= this many coins sends a golden bottle (jumps the queue)
    likeSparkleEvery: 10,         // every 10 likes adds one sparkle to the waves
    profanityFilter: [            // filtered bottles are held for review, never shown
      'damn', 'hell', 'shit', 'fuck', 'fucking', 'bitch', 'bastard',
      'asshole', 'crap', 'dick', 'piss', 'slut', 'whore'
    ],
    queueOverflow: 'count',       // queue past the visible cap: 'count' (show "+N more") — never drops bottles
    goalCelebrationMs: 6000       // goal celebration overlay length
  };

  // ------------------------------------------------------------ state
  var state = {
    queue: [],        // {id, viewer, text, kind:'comment'|'golden'|'follow'|'share', ribbon, count, createdAt}
    readPile: [],     // opened bottles, newest first (capped in render)
    current: null,    // bottle currently open centre-stage
    currentOpenedAt: 0,
    lastOpenedAt: 0,
    totalBottles: 0,
    readCount: 0,
    heldCount: 0,
    sparkle: 0,
    totalLikes: 0,
    totalGifts: 0,
    goalReached: false,
    bottleSeq: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);

  var queueEl = document.getElementById('mb-queue');
  var queueMoreEl = document.getElementById('mb-queue-more');
  var readPileEl = document.getElementById('mb-read-pile');
  var openedEl = document.getElementById('mb-opened');
  var currentEmptyEl = document.getElementById('mb-current-empty');
  var statusEl = document.getElementById('mb-status');
  var queueCountEl = document.getElementById('mb-queue-count');
  var readCountEl = document.getElementById('mb-read-count');
  var goalEl = document.getElementById('mb-goal');
  var goalFillEl = document.getElementById('mb-goal-fill');
  var goalBarEl = document.getElementById('mb-goal-bar');
  var heldEl = document.getElementById('mb-held');
  var heldCountEl = document.getElementById('mb-held-count');
  var goalOverlayEl = document.getElementById('mb-goal-overlay');
  var seaEl = document.getElementById('mb-sea');
  var paperEl = document.getElementById('mb-opened-card');
  var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  var lastBottleId = 0;
  var sparkleRemainder = 0;
  document.getElementById('mb-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function isFiltered(text) {
    var t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ') + ' ';
    for (var i = 0; i < SETTINGS.profanityFilter.length; i++) {
      if (t.indexOf(' ' + SETTINGS.profanityFilter[i].toLowerCase() + ' ') !== -1) return true;
    }
    return false;
  }
  function kindLabel(b) {
    if (b.kind === 'golden') return '⭐ GOLDEN BOTTLE — gift from ' + b.viewer.name;
    if (b.kind === 'follow') return '🎀 NEW FOLLOWER';
    if (b.kind === 'share') return '🎀 SHARED THE LIVE';
    return '🍾 message from ' + b.viewer.name;
  }
  // ------------------------------------------------------------ rendering
  function renderQueue() {
    var focus = document.activeElement && document.activeElement.dataset.bottleId;
    var scroll = queueEl.scrollLeft;
    queueEl.innerHTML = '';
    var visible = state.queue.slice(0, SETTINGS.maxVisibleBottles);
    visible.forEach(function (b) {
      var el = TikLive.el('button', 'mb-bottle' + (b.kind === 'golden' ? ' golden' : '') + (b.kind === 'follow' || b.kind === 'share' ? ' ribboned' : ''));
      el.type = 'button';
      el.setAttribute('data-bottle-id', String(b.id));
      el.setAttribute('aria-label', 'Open ' + b.viewer.name + '’s ' + (b.kind === 'golden' ? 'golden ' : '') + 'bottle');
      el.classList.toggle('glowing', b.id === lastBottleId && state.sparkle > 0);
      if (Date.now() - b.createdAt < 600) el.classList.add('mb-new');
      var ribbon = b.ribbon ? '<div class="mb-ribbon">' + TikLive.escapeHtml(b.ribbon) + '</div>' : '';
      var badge = b.count > 1 ? '<div class="mb-count-badge">×' + b.count + '</div>' : '';
      var label = b.text ? TikLive.escapeHtml(b.text.length > 42 ? b.text.slice(0, 42) + '…' : b.text) : '';
      el.innerHTML = '<div class="mb-bottle-body">' +
        '<div class="mb-bottle-neck"></div><div class="mb-bottle-cork"></div>' +
        '<div class="mb-bottle-label">' + TikLive.avatarHTML(b.viewer, 44) +
        '<div class="mb-bottle-text">' + label + '</div></div>' +
        '</div>' + ribbon + badge;
      el.addEventListener('click', function () { openBottleById(b.id); });
      queueEl.appendChild(el);
      if (el.dataset.bottleId === focus) el.focus({ preventScroll: true });
    });
    queueEl.scrollLeft = scroll;
    var extra = state.queue.length - visible.length;
    queueMoreEl.textContent = extra > 0 ? '+ ' + extra + ' more bottles riding in with the surf…' : '';
    renderHud();
  }
  function renderReadPile() {
    readPileEl.innerHTML = state.readPile.slice(0, 8).map(function (b) {
      return '<span class="mb-read-chip">' + TikLive.avatarHTML(b.viewer, 30) + ' ' + TikLive.escapeHtml(b.viewer.name) + '</span>';
    }).join('') + (state.readPile.length > 8 ? '<span class="mb-read-more">+' + (state.readPile.length - 8) + ' read</span>' : '');
  }
  function renderHud() {
    queueCountEl.textContent = '🌊 ' + state.queue.length + ' bottle' + (state.queue.length === 1 ? '' : 's') + ' waiting';
    readCountEl.textContent = '📖 ' + state.readCount + ' read tonight';
    if (SETTINGS.sessionGoal > 0) {
      goalEl.textContent = '🎯 goal: ' + state.readCount + ' / ' + SETTINGS.sessionGoal + ' bottles';
      goalFillEl.style.width = Math.min(100, (state.readCount / SETTINGS.sessionGoal) * 100) + '%';
      goalBarEl.style.display = 'block';
    } else {
      goalEl.textContent = '';
      goalBarEl.style.display = 'none';
    }
    heldCountEl.textContent = String(state.heldCount);
    heldEl.style.display = state.heldCount > 0 ? 'block' : 'none';
    seaEl.style.setProperty('--sparkle', String(Math.min(1, state.sparkle / 20)));
  }
  function renderCurrent() {
    var b = state.current;
    if (!b) {
      openedEl.classList.add('hidden');
      currentEmptyEl.style.display = 'block';
      return;
    }
    currentEmptyEl.style.display = 'none';
    openedEl.classList.remove('hidden');
    document.getElementById('mb-opened-who').innerHTML =
      TikLive.avatarHTML(b.viewer, 64) + '<span>' + TikLive.escapeHtml(b.viewer.name) + '</span>';
    var note = document.getElementById('mb-opened-text');
    note.replaceChildren();
    var messages = b.messages || [b.text];
    messages.forEach(function (message) {
      var paragraph = document.createElement('p');
      paragraph.textContent = message || '(a bottle with no message inside)';
      note.append(paragraph);
    });
    note.scrollTop = 0;
    if (!reducedMotion.matches) {
      paperEl.getAnimations().forEach(function (motion) { motion.cancel(); });
      paperEl.animate([
        { opacity: .25, transform: 'translateY(37px) rotate(-3deg) scale(.94)' },
        { opacity: 1, transform: 'translateY(0) rotate(0) scale(1)' }
      ], { duration: 420, easing: 'cubic-bezier(.19,.81,.34,1)' });
    }
    document.getElementById('mb-opened-kind').textContent = kindLabel(b);
    openedEl.classList.toggle('golden', b.kind === 'golden');
  }

  // ------------------------------------------------------------ bottles
  function addBottle(viewer, text, kind, ribbon) {
    var b = {
      id: ++state.bottleSeq, viewer: viewer, text: text || '',
      kind: kind || 'comment', ribbon: ribbon || '', count: 1, createdAt: Date.now()
    };
    if (kind === 'golden') {
      // Golden bottles go ahead of regular mail, in arrival order.
      var position = state.queue.findIndex(function (bottle) { return bottle.kind !== 'golden'; });
      state.queue.splice(position < 0 ? state.queue.length : position, 0, b);
      feed.push({ viewer: viewer, text: '⭐ sent a GOLDEN bottle — it jumps the queue!' });
      TikLive.audio.chaChing();
    } else {
      // One visible bottle per user: extras collapse into a count badge.
      var existing = null;
      for (var i = 0; i < state.queue.length; i++) {
        if (state.queue[i].viewer.name === viewer.name && state.queue[i].kind === kind) { existing = state.queue[i]; break; }
      }
      if (existing) {
        existing.count++;
        if (!existing.messages) existing.messages = [existing.text];
        existing.messages.push(b.text);
        lastBottleId = existing.id;
        feed.push({ viewer: viewer, text: 'sent another bottle — folded into their bottle (×' + existing.count + ')' });
      } else {
        state.queue.push(b);
        if (kind === 'follow') feed.push({ viewer: viewer, text: '🎀 new follower — a ribboned bottle washes up!' });
        else if (kind === 'share') feed.push({ viewer: viewer, text: '🎀 shared the LIVE — a ribboned bottle washes up!' });
        else feed.push({ viewer: viewer, text: '🍾 a bottle washes up: "' + (text.length > 60 ? text.slice(0, 60) + '…' : text) + '"' });
        TikLive.audio.pop();
      }
    }
    if (state.queue.includes(b)) lastBottleId = b.id;
    state.totalBottles++;
    renderQueue();
    save();
    return b;
  }
  function openBottleById(id) {
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].id === id) { openBottle(state.queue[i]); return; }
    }
  }
  function openBottle(b) {
    var idx = state.queue.indexOf(b);
    if (idx === -1) return;
    state.queue.splice(idx, 1);
    if (state.current) state.readPile.unshift(state.current);
    state.current = b;
    state.currentOpenedAt = Date.now();
    state.lastOpenedAt = Date.now();
    state.readCount++;
    statusEl.textContent = 'Reading ' + b.viewer.name + '’s bottle…';
    TikLive.audio.pop();
    renderQueue();
    renderReadPile();
    renderCurrent();
    checkGoal();
    save();
  }
  function openNext() {
    if (!state.queue.length) {
      statusEl.textContent = 'No bottles waiting — comment anything and it becomes one!';
      return;
    }
    openBottle(state.queue[0]);
  }
  function checkGoal() {
    if (SETTINGS.sessionGoal > 0 && !state.goalReached && state.readCount >= SETTINGS.sessionGoal) {
      state.goalReached = true;
      document.getElementById('mb-goal-sub').textContent =
        state.readCount + ' bottles read tonight — thank you, beach! The tide keeps coming.';
      goalOverlayEl.classList.remove('hidden');
      TikLive.audio.fanfare();
      setTimeout(function () { goalOverlayEl.classList.add('hidden'); }, SETTINGS.goalCelebrationMs);
    }
  }
  function save() {
    store.save({
      queueLength: state.queue.length, readCount: state.readCount,
      totalBottles: state.totalBottles, heldCount: state.heldCount,
      sparkle: state.sparkle, goalReached: state.goalReached
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    if (isFiltered(ev.text)) {
      state.heldCount++;
      feed.push({ viewer: ev.viewer, text: '🔒 bottle held for review (filtered word)' });
      renderHud();
      save();
      return;
    }
    queueFx.push({ run: function () { addBottle(ev.viewer, ev.text, 'comment', ''); } });
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var coins = ev.coins || 0;
    if (coins < SETTINGS.goldenGiftThreshold) {
      feed.push({ viewer: ev.viewer, text: 'sent a gift — thank you! 💛' });
      return;
    }
    queueFx.push({
      run: function () {
        addBottle(ev.viewer, 'A golden bottle, sent with ' + TikLive.fmtNum(coins) + ' coins — thank you!', 'golden', '⭐ GOLDEN');
      }
    });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    sparkleRemainder += n;
    var sparkles = Math.floor(sparkleRemainder / SETTINGS.likeSparkleEvery);
    sparkleRemainder %= SETTINGS.likeSparkleEvery;
    if (sparkles > 0) {
      state.sparkle += sparkles;
      var newest = queueEl.querySelector('[data-bottle-id="' + lastBottleId + '"]');
      feed.push({ viewer: ev.viewer, text: '❤️ the waves sparkle +' + sparkles + (newest ? ' — the newest bottle glows!' : '!') });
      if (newest) {
        newest.classList.add('glowing');
        setTimeout(function () { newest.classList.remove('glowing'); }, 2500);
      }
      renderHud();
    }
  });
  TikLive.on('follow', function (ev) {
    queueFx.push({ run: function () { addBottle(ev.viewer, 'Thanks for following the stream! 💛', 'follow', '🎀 NEW FOLLOWER'); } });
  });
  TikLive.on('share', function (ev) {
    queueFx.push({ run: function () { addBottle(ev.viewer, 'Shared the LIVE with friends! 🌊', 'share', '🎀 SHARED THE LIVE'); } });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the beach — comment anything and it becomes a bottle! 🍾' });
  });

  // ------------------------------------------------------------ controls + loop
  document.getElementById('mb-next-btn').addEventListener('click', function () { openNext(); });
  document.getElementById('mb-opened').addEventListener('click', function () { openNext(); });

  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the queue
    // Sparkle fades slowly so the sea calms between like bursts.
    if (state.sparkle > 0) { state.sparkle = Math.max(0, state.sparkle - 0.2); renderHud(); }
    if (SETTINGS.autoOpen && state.queue.length &&
        Date.now() - state.lastOpenedAt >= SETTINGS.autoOpenIntervalMs &&
        Date.now() - state.currentOpenedAt >= SETTINGS.displayDurationMs) {
      openNext();
    }
  }, 1000);

  // ------------------------------------------------------------ boot
  renderQueue();
  renderReadPile();
  renderCurrent();
  renderHud();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Hello from the beach! 🌊' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'This is my message in a bottle' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 25 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'damn this is great' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'second message from Ava' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, queueLength: state.queue.length,
        readCount: state.readCount, totalBottles: state.totalBottles,
        heldCount: state.heldCount, sparkle: Math.round(state.sparkle * 10) / 10,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        goal: SETTINGS.sessionGoal, goalReached: state.goalReached,
        currentBottle: state.current ? { viewer: state.current.viewer.name, text: state.current.text, kind: state.current.kind } : null,
        currentOpenedAt: state.currentOpenedAt
      };
    },
    reset: function () {
      state.queue = [];
      state.readPile = [];
      state.current = null;
      state.currentOpenedAt = 0;
      state.lastOpenedAt = 0;
      state.totalBottles = 0;
      state.readCount = 0;
      state.heldCount = 0;
      state.sparkle = 0;
      sparkleRemainder = 0; lastBottleId = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.goalReached = false;
      goalOverlayEl.classList.add('hidden');
      statusEl.textContent = 'The tide is in. Waiting for the first message…';
      store.clear();
      renderQueue();
      renderReadPile();
      renderCurrent();
      renderHud();
    }
  });
})();
