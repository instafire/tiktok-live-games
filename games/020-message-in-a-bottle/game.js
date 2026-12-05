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

  /* ---- pass-2 presentation juice (no mechanics/scoring changes) ---- */
  var mbJuice = { floaters: [], bursts: [], shakeUntil: 0, shakeMag: 0,
    mood: '', moodUntil: 0, anticipateUntil: 0, lookX: 700, lastEventAt: Date.now() };
  window.__mbJuice = mbJuice;
  var mbCombo = 0, mbBestCombo = 0, mbLastHelpAt = 0;
  var mbQueueShown = 0, mbReadShown = 0, mbGoalShown = 0;
  var mbPrevQueue = -1, mbPrevRead = -1, mbPrevOrder = [], mbTensionKey = '', mbCtaCache = '';
  var mbCalloutEl = document.getElementById('mb2-callout');
  var mbComboEl = document.getElementById('mb2-combo');
  var mbCtaEl = document.getElementById('mb-cta');
  var mbNextBtn = document.getElementById('mb-next-btn');
  var mbMuteEl = document.getElementById('mb2-mute');
  function mbSyncMute() { if (mbMuteEl) mbMuteEl.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  if (mbMuteEl) mbMuteEl.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); mbSyncMute(); });
  mbSyncMute();
  function mbFloater(x, y, text, color, size) { mbJuice.floaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 40 }); }
  function mbBurst(x, y, colors, n, shape) { mbJuice.bursts.push({ x: x, y: y, colors: colors, n: n || 24, shape: shape || 'star' }); }
  function mbShake(mag, ms) { mbJuice.shakeMag = Math.max(mbJuice.shakeMag, mag); mbJuice.shakeUntil = Math.max(mbJuice.shakeUntil, Date.now() + ms); }
  var mbCalloutTimer = null;
  function mbCallout(text) {
    if (!mbCalloutEl) return;
    mbCalloutEl.textContent = text;
    mbCalloutEl.className = 'show';
    clearTimeout(mbCalloutTimer);
    mbCalloutTimer = setTimeout(function () { mbCalloutEl.className = ''; }, 2600);
  }
  function mbComboBump(x, y) {
    var now = Date.now();
    mbCombo = now - mbLastHelpAt < 12000 ? mbCombo + 1 : 1;
    mbLastHelpAt = now;
    mbBestCombo = Math.max(mbBestCombo, mbCombo);
    if (mbCombo >= 3) {
      mbComboEl.textContent = '🌊 TIDE STREAK x' + mbCombo;
      mbComboEl.className = 'show';
      // combo badge carries the streak; no duplicate floater
      TikLive.audio.beep(620 + mbCombo * 55, 90);
      clearTimeout(mbComboEl._t);
      mbComboEl._t = setTimeout(function () { mbComboEl.className = ''; }, 2600);
    }
  }
  function mbNote(x, mood) {
    mbJuice.lastEventAt = Date.now();
    if (x != null) mbJuice.lookX = x;
    if (mood) { mbJuice.mood = mood; mbJuice.moodUntil = Date.now() + 2600; }
  }
  function mbPop(el) { if (!el) return; el.classList.add('mb2-pop'); setTimeout(function () { el.classList.remove('mb2-pop'); }, 220); }
  function mbTick(now) {
    if (Math.abs(state.queue.length - mbQueueShown) > .4) mbQueueShown += (state.queue.length - mbQueueShown) * .35;
    else mbQueueShown = state.queue.length;
    if (Math.abs(state.readCount - mbReadShown) > .4) mbReadShown += (state.readCount - mbReadShown) * .35;
    else mbReadShown = state.readCount;
    renderHud();
    var golden = state.queue.filter(function (b) { return b.kind === 'golden'; }).length;
    var cta;
    if (!state.queue.length && !state.current) cta = '💬 Comment anything = your bottle washes up • 🎁 gift = GOLDEN bottle jumps the queue';
    else if (SETTINGS.sessionGoal > 0 && state.readCount >= SETTINGS.sessionGoal - 5 && !state.goalReached)
      cta = '🎯 ' + (SETTINGS.sessionGoal - state.readCount) + ' bottles from the goal — comment or gift to push it over!';
    else if (state.queue.length >= 8) cta = '🌊 ' + state.queue.length + ' bottles waiting! 🎁 A gift sends a GOLDEN bottle to the front';
    else if (golden) cta = '⭐ Golden bottle in the queue — it opens before regular mail!';
    else if (state.queue.length) cta = '🍾 Next up: ' + state.queue[0].viewer.name + ' • 💬 comment to join the tide • ❤️ likes make it sparkle';
    else cta = '📖 Reading now — 💬 comment for the next bottle • 🎁 gift = golden queue-jump';
    if (cta !== mbCtaCache) { mbCtaCache = cta; mbCtaEl.textContent = cta; }
    mbCtaEl.classList.toggle('mb2-attract', !state.queue.length && now - mbJuice.lastEventAt > 6000);
    mbNextBtn.classList.toggle('mb2-ready', state.queue.length > 0);
    var key = '', msg = '';
    if (SETTINGS.sessionGoal > 0 && !state.goalReached && state.readCount >= SETTINGS.sessionGoal - 5 && state.readCount < SETTINGS.sessionGoal) {
      key = 'goal' + state.readCount; msg = '🎯 ' + (SETTINGS.sessionGoal - state.readCount) + ' TO THE GOAL!';
    } else if (state.queue.length >= 10) { key = 'queue' + state.queue.length; msg = '🌊 THE TIDE IS FULL — ' + state.queue.length + ' BOTTLES!'; }
    else if (state.queue.length && state.queue[0].kind === 'golden') { key = 'goldnext' + state.queue[0].id; msg = '⭐ GOLDEN BOTTLE IS NEXT!'; }
    else if (SETTINGS.autoOpen && state.queue.length) {
      var left = Math.ceil((SETTINGS.autoOpenIntervalMs - (now - state.lastOpenedAt)) / 1000);
      if (left <= 5 && left > 0 && now - state.currentOpenedAt >= SETTINGS.displayDurationMs) {
        key = 'auto' + state.queue[0].id; msg = '🍾 NEXT BOTTLE WASHES IN…';
      }
    }
    if (key && key !== mbTensionKey) mbCallout(msg);
    mbTensionKey = key;
  }
  setInterval(function () { mbTick(Date.now()); }, 250);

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
    if (b.kind === 'share') return '🎀 SHARED IT';
    return '🍾 message from ' + b.viewer.name;
  }
  // ------------------------------------------------------------ rendering
  function renderQueue() {
    var focus = document.activeElement && document.activeElement.dataset.bottleId;
    var scroll = queueEl.scrollLeft;
    queueEl.innerHTML = '';
    var visible = state.queue.slice(0, SETTINGS.maxVisibleBottles);
    visible.forEach(function (b, mbIdx) {
      var el = TikLive.el('button', 'mb-bottle' + (b.kind === 'golden' ? ' golden' : '') + (b.kind === 'follow' || b.kind === 'share' ? ' ribboned' : ''));
      el.type = 'button';
      el.setAttribute('data-bottle-id', String(b.id));
      el.setAttribute('aria-label', 'Open ' + b.viewer.name + '’s ' + (b.kind === 'golden' ? 'golden ' : '') + 'bottle');
      el.classList.toggle('glowing', b.id === lastBottleId && state.sparkle > 0);
      if (Date.now() - b.createdAt < 600) el.classList.add('mb-new');
      if (mbIdx === 0) el.classList.add('mb2-next');
      var mbPrevIdx = mbPrevOrder.indexOf(b.id);
      if (mbPrevIdx > mbIdx) el.classList.add('mb2-rankup');
      var ribbon = b.ribbon ? '<div class="mb-ribbon">' + TikLive.escapeHtml(b.ribbon) + '</div>' : '';
      var badge = b.count > 1 ? '<div class="mb-count-badge">×' + b.count + '</div>' : '';
      var label = b.text ? TikLive.escapeHtml(b.text.length > 58 ? b.text.slice(0, 58) + '…' : b.text) : '';
      el.innerHTML = (mbIdx === 0 ? '<div class="mb-next-badge">NEXT UP</div>' : '') + '<div class="mb-bottle-body">' +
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
    mbPrevOrder = state.queue.map(function (b) { return b.id; });
    renderHud();
  }
  function renderReadPile() {
    readPileEl.innerHTML = state.readPile.slice(0, 8).map(function (b) {
      return '<span class="mb-read-chip">' + TikLive.avatarHTML(b.viewer, 30) + ' ' + TikLive.escapeHtml(b.viewer.name) + '</span>';
    }).join('') + (state.readPile.length > 8 ? '<span class="mb-read-more">+' + (state.readPile.length - 8) + ' read</span>' : '');
  }
  function renderHud() {
    queueCountEl.textContent = '🌊 ' + Math.round(mbQueueShown) + ' waiting';
    readCountEl.textContent = '📖 ' + Math.round(mbReadShown) + ' read';
    if (state.queue.length !== mbPrevQueue) { mbPrevQueue = state.queue.length; mbPop(queueCountEl); }
    if (state.readCount !== mbPrevRead) { mbPrevRead = state.readCount; mbPop(readCountEl); mbPop(goalEl); }
    if (SETTINGS.sessionGoal > 0) {
      goalEl.textContent = '🎯 goal ' + Math.round(mbReadShown) + ' / ' + SETTINGS.sessionGoal;
      var mbGoalTarget = Math.min(100, (state.readCount / SETTINGS.sessionGoal) * 100);
      mbGoalShown += (mbGoalTarget - mbGoalShown) * .3;
      if (Math.abs(mbGoalTarget - mbGoalShown) < .6) mbGoalShown = mbGoalTarget;
      goalFillEl.style.width = mbGoalShown + '%';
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
      mbNote(540, 'excited'); mbJuice.anticipateUntil = Date.now() + 650;
      mbCallout('⭐ ' + viewer.name + ' — GOLDEN, QUEUE JUMP!');
      // callout + art floater carry the golden banner
      mbBurst(540, 700, ['#ffd166', '#ffb703', '#fff3b0'], 38, 'star');
      mbShake(3, 320); mbComboBump(540, 700);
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
        mbNote(700, 'excited'); mbFloater(700, 650, '🍾 ×' + existing.count + ' folded in!', '#cffafe', 44);
        mbBurst(700, 760, ['#cffafe', '#8fe3f0', '#ffffff'], 20, 'drop'); mbComboBump(700, 760);
        feed.push({ viewer: viewer, text: 'sent another bottle — folded into their bottle (×' + existing.count + ')' });
      } else {
        state.queue.push(b);
        if (kind === 'follow') feed.push({ viewer: viewer, text: '🎀 new follower — a ribboned bottle washes up!' });
        else if (kind === 'share') feed.push({ viewer: viewer, text: '🎀 shared the LIVE — a ribboned bottle washes up!' });
        else feed.push({ viewer: viewer, text: '🍾 a bottle washes up: "' + (text.length > 60 ? text.slice(0, 60) + '…' : text) + '"' });
        mbNote(700, kind === 'comment' ? '' : 'excited');
        mbFloater(700, 650, (kind === 'follow' ? '🎀 ' : kind === 'share' ? '🎀 ' : '🍾 ') + viewer.name + '!', kind === 'comment' ? '#e0fbff' : '#fbcfe8', 44);
        mbBurst(700, 780, ['#d9fbff', '#8fe3f0', '#ffffff'], 22, 'drop');
        mbComboBump(700, 760);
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
    mbNote(760, 'excited');
    mbFloater(700, 560, '📖 ' + b.viewer.name + '!', b.kind === 'golden' ? '#ffd166' : '#fff3d6', 50);
    mbBurst(300, 620, ['#f9a8d4', '#ff8a7a', '#ffd166'], 24, 'heart');
    if (b.kind === 'golden') { mbCallout('⭐ READING THE GOLDEN BOTTLE!'); mbShake(3, 320); }
    mbComboBump(700, 680);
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
      mbNote(540, 'sleepy'); mbCallout('💬 COMMENT ANYTHING — IT BECOMES A BOTTLE!');
      mbFloater(540, 620, '🍾 waiting for the tide…', '#e0fbff', 42);
      statusEl.textContent = 'No bottles waiting — comment anything and it becomes one!';
      return;
    }
    openBottle(state.queue[0]);
  }
  function checkGoal() {
    if (SETTINGS.sessionGoal > 0 && !state.goalReached && state.readCount >= SETTINGS.sessionGoal) {
      state.goalReached = true;
      document.getElementById('mb-goal-sub').textContent =
        state.readCount + ' bottles read tonight — thank you, beach! Best tide streak x' + Math.max(1, mbBestCombo) +
        ', ' + state.totalBottles + ' bottles washed up, ' + state.totalGifts + ' golden gifts. The tide keeps coming.';
      mbCallout('🎉 GOAL REACHED — ' + state.readCount + ' BOTTLES READ!');
      mbFloater(540, 520, '🎉 GOAL!', '#ffd166', 62);
      mbBurst(540, 620, ['#ffd166', '#ff8a7a', '#2fbf71', '#7dd3fc'], 52, 'star');
      mbShake(4, 420); mbNote(540, 'excited');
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
    mbNote(300, '');
    if (isFiltered(ev.text)) {
      state.heldCount++;
      mbJuice.mood = 'worried'; mbJuice.moodUntil = Date.now() + 2200;
      mbFloater(300, 600, '🔒 held for review', '#fca5a5', 38);
      feed.push({ viewer: ev.viewer, text: '🔒 bottle held for review (filtered word)' });
      renderHud();
      save();
      return;
    }
    mbJuice.anticipateUntil = Date.now() + 550;
    mbFloater(760, 600, '🍾 ' + ev.viewer.name + ' incoming…', '#e0fbff', 40);
    TikLive.audio.beep(560, 80);
    queueFx.push({ run: function () { addBottle(ev.viewer, ev.text, 'comment', ''); } });
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var coins = ev.coins || 0;
    mbNote(540, 'excited'); mbJuice.anticipateUntil = Date.now() + 700;
    mbFloater(540, 560, '⭐ golden bottle incoming…', '#ffd166', coins >= 500 ? 54 : coins >= 100 ? 48 : 42);
    TikLive.audio.beep(coins >= 500 ? 990 : coins >= 100 ? 820 : 700, 110);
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
      mbNote(700, '');
      if (n >= 20) { mbFloater(700, 620, '❤️ SPARKLE +' + sparkles + '!', '#f9a8d4', 46); mbBurst(700, 720, ['#fff3b0', '#f9a8d4', '#d9fbff'], 24, 'star'); mbComboBump(700, 740); }
      feed.push({ viewer: ev.viewer, text: '❤️ the waves sparkle +' + sparkles + (newest ? ' — the newest bottle glows!' : '!') });
      if (newest) {
        newest.classList.add('glowing');
        setTimeout(function () { newest.classList.remove('glowing'); }, 2500);
      }
      renderHud();
    }
  });
  TikLive.on('follow', function (ev) {
    mbNote(700, 'excited'); mbFloater(700, 600, '🎀 ' + ev.viewer.name + ' followed!', '#fbcfe8', 44); TikLive.audio.beep(880, 100);
    queueFx.push({ run: function () { addBottle(ev.viewer, 'Thanks for following the stream! 💛', 'follow', '🎀 NEW FOLLOWER'); } });
  });
  TikLive.on('share', function (ev) {
    mbNote(700, 'excited'); mbFloater(700, 600, '🎀 ' + ev.viewer.name + ' shared!', '#fbcfe8', 44); TikLive.audio.beep(760, 100);
    queueFx.push({ run: function () { addBottle(ev.viewer, 'Shared the LIVE with friends! 🌊', 'share', '🎀 SHARED IT'); } });
  });
  TikLive.on('join', function (ev) {
    mbNote(540, ''); mbFloater(540, 640, '👋 ' + ev.viewer.name + ' joined the beach!', '#fff3d6', 40);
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
      mbCombo = 0; mbBestCombo = 0; mbQueueShown = 0; mbReadShown = 0; mbGoalShown = 0;
      mbPrevQueue = -1; mbPrevRead = -1; mbPrevOrder = []; mbTensionKey = ''; mbCtaCache = '';
      mbJuice.floaters = []; mbJuice.bursts = [];
      statusEl.textContent = 'The tide is in. Waiting for the first message…';
      store.clear();
      renderQueue();
      renderReadPile();
      renderCurrent();
      renderHud();
    }
  });
})();

/* ================================================================
   ART LAYER (presentation only) — canvas sunset beach + reader.
   Reads existing DOM state (HUD counts, queue, opened card);
   never touches mechanics, scoring, persistence or events.
   ================================================================ */
(function () {
  'use strict';
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('mb-canvas');
  var seaEl = document.getElementById('mb-sea');
  var sandEl = document.getElementById('mb-sand');
  if (!stage || !canvas || !seaEl || !sandEl) return;
  var ctx = canvas.getContext('2d');
  var TAU = Math.PI * 2;
  var W = 1080, H = 1200, skyH = 300, seaBot = 900, sandBot = 1200;
  var J = window.__mbJuice || { floaters: [], bursts: [], shakeUntil: 0, shakeMag: 0, mood: '', moodUntil: 0, anticipateUntil: 0, lookX: 700, lastEventAt: Date.now() };
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function resize() {
    var w = stage.clientWidth;
    skyH = seaEl.offsetTop;
    seaBot = sandEl.offsetTop;
    sandBot = sandEl.offsetTop + sandEl.offsetHeight;
    if (w > 50 && sandBot > 50 && (canvas.width !== w || canvas.height !== sandBot)) {
      canvas.width = w; canvas.height = sandBot; W = w; H = sandBot;
    }
  }
  resize();
  // held badge joins the HUD row instead of overlapping the title
  var held = document.getElementById('mb-held');
  var hud = document.getElementById('mb-hud');
  if (held && hud && held.parentNode !== hud) hud.appendChild(held);

  function rr(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
  function ell(x, y, rx, ry, fill, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function poly(pts, fill) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function line(x1, y1, x2, y2, stroke, w) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
  }
  function limb(x1, y1, x2, y2, x3, y3, stroke, w) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(x2, y2, x3, y3);
    ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
  }
  function txt(s, x, y, size, fill) {
    ctx.font = '900 ' + size + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = fill; ctx.fillText(s, x, y);
  }
  function seeded(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  var parts = [], floats = [];
  function burst(x, y, n, colors, spd, life, size, grav, shape) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, s = (0.3 + Math.random() * 0.7) * spd;
      parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.4,
        life: 0, ttl: life * (0.6 + Math.random() * 0.7), size: size * (0.6 + Math.random() * 0.8),
        color: colors[(Math.random() * colors.length) | 0], grav: grav, shape: shape || 'dot',
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8 });
    }
    if (parts.length > 380) parts.splice(0, parts.length - 380);
  }
  function floater(x, y, s, color, size) {
    floats.push({ x: x, y: y, s: s, color: color, size: size || 32, life: 0 });
    if (floats.length > 4) floats.splice(0, floats.length - 4);
  }
  function drawParts(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life += dt;
      if (p.life >= p.ttl) { parts.splice(i, 1); continue; }
      p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      var t = 1 - p.life / p.ttl;
      ctx.save(); ctx.globalAlpha = Math.min(1, t * 1.7);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.shape === 'heart') {
        var s = p.size / 10; ctx.scale(s, s); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(0, 6);
        ctx.bezierCurveTo(-11, -4, -6, -12, 0, -5);
        ctx.bezierCurveTo(6, -12, 11, -4, 0, 6); ctx.fill();
      } else if (p.shape === 'star') {
        ctx.fillStyle = p.color; ctx.beginPath();
        for (var k = 0; k < 10; k++) {
          var r = k % 2 ? p.size * 0.45 : p.size, a = k * Math.PI / 5 - Math.PI / 2;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath(); ctx.fill();
      } else if (p.shape === 'drop') {
        ell(0, 0, p.size * 0.55, p.size, p.color);
      } else circ(0, 0, p.size * (0.4 + t * 0.6), p.color);
      ctx.restore();
    }
    for (var j = floats.length - 1; j >= 0; j--) {
      var f = floats[j]; f.life += dt; f.y -= 56 * dt;
      if (f.life > 1.2) { floats.splice(j, 1); continue; }
      ctx.save(); ctx.globalAlpha = clamp(1.35 - f.life, 0, 1);
      ctx.font = '900 ' + f.size + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(60,30,10,.8)';
      ctx.strokeText(f.s, f.x, f.y); ctx.fillStyle = f.color; ctx.fillText(f.s, f.x, f.y);
      ctx.restore();
    }
  }

  function snapshot() {
    var s = { queue: 0, read: 0, held: 0, golden: 0, sparkle: 0, who: '', goal: false };
    var q = document.getElementById('mb-queue-count');
    if (q) { var m = q.textContent.match(/(\d+)/); if (m) s.queue = +m[1]; }
    var r = document.getElementById('mb-read-count');
    if (r) { var m2 = r.textContent.match(/(\d+)/); if (m2) s.read = +m2[1]; }
    var h = document.getElementById('mb-held-count');
    if (h) s.held = parseInt(h.textContent, 10) || 0;
    s.golden = document.querySelectorAll('#mb-queue .mb-bottle.golden').length;
    s.sparkle = parseFloat(seaEl.style.getPropertyValue('--sparkle')) || 0;
    var who = document.getElementById('mb-opened-who');
    var opened = document.getElementById('mb-opened');
    if (who && opened && !opened.classList.contains('hidden')) s.who = who.textContent.trim();
    var ov = document.getElementById('mb-goal-overlay');
    s.goal = !!(ov && !ov.classList.contains('hidden'));
    return s;
  }

  // ---------- scenery ----------
  function cloud(x, y, sc, tint) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    ell(0, 10, 74, 30, tint); ell(-46, 16, 48, 24, tint); ell(48, 16, 52, 25, tint);
    ell(-14, -12, 46, 30, tint); ell(28, -6, 40, 26, tint);
    ell(0, 24, 70, 16, 'rgba(255,150,130,.35)');
    ctx.restore();
  }
  function bird(x, y, sc, t, seed) {
    var flap = Math.sin(t * 6 + seed) * 10;
    ctx.strokeStyle = 'rgba(70,45,70,.85)'; ctx.lineWidth = 4.5 * sc; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 26 * sc, y + flap * sc);
    ctx.quadraticCurveTo(x - 8 * sc, y - 9 * sc, x, y);
    ctx.quadraticCurveTo(x + 8 * sc, y - 9 * sc, x + 26 * sc, y + flap * sc);
    ctx.stroke();
  }
  function drawSkySeaSand(t, s) {
    // sunset sky
    var sky = ctx.createLinearGradient(0, 0, 0, skyH + 90);
    sky.addColorStop(0, '#ff8a5c'); sky.addColorStop(0.55, '#ffa26b');
    sky.addColorStop(0.85, '#ffc98a'); sky.addColorStop(1, '#ffe3ae');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, skyH + 2);
    // sun with sleepy face + slow rays
    var sunX = W - 134, sunY = 102;
    ctx.save(); ctx.translate(sunX, sunY);
    ctx.rotate(t * 0.05);
    ctx.fillStyle = 'rgba(255,214,120,.35)';
    for (var i = 0; i < 12; i++) {
      ctx.rotate(TAU / 12);
      poly([[0, -86], [13, -128], [-13, -128]], 'rgba(255,214,120,.35)');
    }
    ctx.restore();
    var sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 170);
    sg.addColorStop(0, 'rgba(255,240,180,.75)'); sg.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = sg; ctx.fillRect(sunX - 170, sunY - 170, 340, 340);
    var sgrad = ctx.createRadialGradient(sunX - 18, sunY - 20, 10, sunX, sunY, 72);
    sgrad.addColorStop(0, '#fff7ae'); sgrad.addColorStop(0.7, '#ffd166'); sgrad.addColorStop(1, '#ff9f1c');
    circ(sunX, sunY, 68, sgrad);
    // sleepy happy face
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(sunX - 24, sunY - 6, 11, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.beginPath(); ctx.arc(sunX + 24, sunY - 6, 11, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.beginPath(); ctx.arc(sunX, sunY + 8, 17, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    ell(sunX - 40, sunY + 14, 11, 7, 'rgba(255,120,90,.6)');
    ell(sunX + 40, sunY + 14, 11, 7, 'rgba(255,120,90,.6)');
    // clouds drifting
    var c1 = ((t * 13) % (W + 420)) - 210;
    cloud(c1 + ((J.lookX - 540) / 540) * -18, 84, 1.05, 'rgba(255,244,230,.92)');
    cloud(W - ((t * 9 + 300) % (W + 460)) + 230, 168, 0.8, 'rgba(255,230,214,.85)');
    cloud(((t * 7 + 640) % (W + 420)) - 210, 216, 0.62, 'rgba(255,238,222,.75)');
    // birds
    for (var b = 0; b < 5; b++) {
      var bx = ((t * (26 + b * 5) + b * 260) % (W + 160)) - 80;
      bird(bx + ((J.lookX - 540) / 540) * -26, 148 + b * 30 + Math.sin(t * 1.6 + b * 2) * 9, 0.85 + (b % 3) * 0.22, t, b * 1.9);
    }
    // sea
    var sea = ctx.createLinearGradient(0, skyH, 0, seaBot);
    sea.addColorStop(0, '#3aa79b'); sea.addColorStop(0.35, '#1d8a94');
    sea.addColorStop(0.75, '#17707f'); sea.addColorStop(1, '#2a9d8f');
    ctx.fillStyle = sea; ctx.fillRect(0, skyH, W, seaBot - skyH);
    // sun reflection column
    for (var ry = skyH + 14; ry < seaBot - 26; ry += 17) {
      var rw = 26 + (ry - skyH) * 0.16 + Math.sin(t * 2.6 + ry * 0.11) * 22;
      var rx = sunX + Math.sin(t * 1.9 + ry * 0.07) * 26;
      ctx.globalAlpha = 0.20 + 0.16 * Math.abs(Math.sin(t * 2.2 + ry));
      ctx.fillStyle = '#ffe9a8';
      rr(rx - rw / 2, ry, rw, 6, 3); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // distant wave lines
    ctx.strokeStyle = 'rgba(255,255,255,.20)'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    for (var wl = 0; wl < 26; wl++) {
      var wy = skyH + 26 + seeded(wl * 7) * (seaBot - skyH - 150);
      var wx = seeded(wl * 13) * W + Math.sin(t * 0.8 + wl) * 16;
      var ww = 34 + seeded(wl * 3) * 66;
      ctx.beginPath(); ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + ww / 2, wy - 7, wx + ww, wy); ctx.stroke();
    }
    // sparkle glints (likes) — density/brightness follow --sparkle
    var glints = 14 + Math.round(s.sparkle * 90);
    for (var g = 0; g < glints; g++) {
      var gx = seeded(g * 17 + 4) * W;
      var gy = skyH + 18 + seeded(g * 23 + 9) * (seaBot - skyH - 90);
      var tw = Math.abs(Math.sin(t * 3.2 + g * 1.7));
      if (tw < 0.55) continue;
      var gs = (3 + tw * 7) * (0.7 + s.sparkle * 0.8);
      ctx.save(); ctx.translate(gx, gy); ctx.globalAlpha = 0.35 + tw * 0.6;
      ctx.fillStyle = s.sparkle > 0.25 ? '#fff3b0' : '#d9fbff';
      poly([[0, -gs], [gs * 0.28, -gs * 0.28], [gs, 0], [gs * 0.28, gs * 0.28],
        [0, gs], [-gs * 0.28, gs * 0.28], [-gs, 0], [-gs * 0.28, -gs * 0.28]], ctx.fillStyle);
      ctx.restore();
    }
    // lighthouse island (right horizon)
    drawLighthouse(W - 158 + ((J.lookX - 540) / 540) * -10, skyH + 132, t);
    // sailboat (left horizon)
    drawBoat(336 + Math.sin(t * 0.35) * 26 + ((J.lookX - 540) / 540) * 14, skyH + 104 + Math.sin(t * 1.4) * 5, t);
    // distant island silhouette (centre horizon)
    ell(W * 0.52, skyH + 66, 150, 26, 'rgba(46,111,106,.55)');
    ell(W * 0.47, skyH + 52, 84, 22, 'rgba(61,138,125,.55)');
    limb(W * 0.52, skyH + 52, W * 0.535, skyH + 16, W * 0.555, skyH - 2, 'rgba(90,60,40,.7)', 7);
    for (var pf = 0; pf < 5; pf++) {
      var pfa = -2.7 + pf * 0.6;
      limb(W * 0.555, skyH - 2, W * 0.555 + Math.cos(pfa) * 30, skyH - 2 + Math.sin(pfa) * 24 - 10,
        W * 0.555 + Math.cos(pfa) * 50, skyH - 2 + Math.sin(pfa) * 36 + 8, 'rgba(46,140,100,.8)', 6);
    }
    // bunting flags strung over the water
    var buntCols = ['#e2543e', '#ffd166', '#2fbf71', '#3e9be2', '#f9a8d4'];
    ctx.strokeStyle = 'rgba(90,55,30,.65)'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(96, skyH + 6);
    ctx.quadraticCurveTo(W * 0.5, skyH + 92, W - 158, skyH + 2); ctx.stroke();
    for (var bf = 0; bf < 13; bf++) {
      var bt = (bf + 0.5) / 13;
      var bx2 = (1 - bt) * (1 - bt) * 96 + 2 * (1 - bt) * bt * W * 0.5 + bt * bt * (W - 158);
      var by2 = (1 - bt) * (1 - bt) * (skyH + 6) + 2 * (1 - bt) * bt * (skyH + 92) + bt * bt * (skyH + 2);
      var sway2 = Math.sin(t * 2.6 + bf * 1.4) * 5;
      poly([[bx2 - 17, by2], [bx2 + 17, by2], [bx2 + sway2, by2 + 40]], buntCols[bf % 5]);
    }
    // layered foam waves at the shore
    ctx.save(); ctx.translate(((J.lookX - 540) / 540) * 10, 0); waveBand(seaBot - 88, 26, t * 1.15, 'rgba(120,225,205,.34)'); ctx.restore();
    ctx.save(); ctx.translate(((J.lookX - 540) / 540) * -16, 0); waveBand(seaBot - 52, 30, -t * 1.5 + 4, 'rgba(190,245,230,.5)'); ctx.restore();
    ctx.save(); ctx.translate(((J.lookX - 540) / 540) * 22, 0); waveBand(seaBot - 20, 26, t * 1.9 + 8, 'rgba(255,252,240,.88)'); ctx.restore();
    // sand
    var sand = ctx.createLinearGradient(0, seaBot, 0, sandBot);
    sand.addColorStop(0, '#f2d49b'); sand.addColorStop(0.25, '#e9c46a'); sand.addColorStop(1, '#d9a05b');
    ctx.fillStyle = sand; ctx.fillRect(0, seaBot, W, sandBot - seaBot);
    // wet-sand sheen + foam edge
    ctx.fillStyle = 'rgba(255,240,200,.4)'; ctx.fillRect(0, seaBot, W, 20);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    for (var fx = 0; fx <= W; fx += 36) {
      var fy = seaBot + 8 + Math.sin(fx * 0.018 + t * 2.1) * 6;
      if (fx === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
    }
    ctx.stroke();
    // speckles, shells, starfish, footprints
    for (var sp = 0; sp < 130; sp++) {
      ctx.globalAlpha = 0.16 + seeded(sp) * 0.2;
      circ(seeded(sp * 7) * W, seaBot + 16 + seeded(sp * 11) * (sandBot - seaBot - 26),
        1.6 + seeded(sp * 3) * 2.2, seeded(sp * 5) > 0.5 ? '#fff3d0' : '#a86f35');
    }
    ctx.globalAlpha = 1;
    shell(120, sandBot - 34, 1, '#f4a9b8'); shell(W - 150, sandBot - 52, 0.85, '#f7d0a9');
    shell(W * 0.55, sandBot - 26, 0.7, '#e8b4d8');
    starfish(226, sandBot - 44, 21, '#f2845c', t);
    starfish(W - 84, seaBot + 58, 17, '#e76f8a', t + 2);
    ctx.fillStyle = 'rgba(150,100,50,.35)';
    for (var fp = 0; fp < 5; fp++) {
      ell(330 + fp * 44, sandBot - 30 - (fp % 2) * 16, 9, 15, 'rgba(150,100,50,.35)', 0.5);
    }
    // palm tree leaning in from the left
    drawPalm(t);
    // beach umbrella behind the queue (right)
    drawUmbrella(W - 118, sandBot - 6, t);
  }
  function waveBand(y, amp, phase, color) {
    ctx.beginPath(); ctx.moveTo(-10, y + amp);
    for (var x = -10; x <= W + 10; x += 30) {
      ctx.lineTo(x, y + Math.sin(x * 0.011 + phase) * amp * 0.42 + Math.sin(x * 0.004 - phase * 0.7) * amp * 0.3);
    }
    ctx.lineTo(W + 10, seaBot + 4); ctx.lineTo(-10, seaBot + 4); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
    // foam crest dots
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    for (var x2 = 14; x2 < W; x2 += 64) {
      var cy = y + Math.sin(x2 * 0.011 + phase) * amp * 0.42 + Math.sin(x2 * 0.004 - phase * 0.7) * amp * 0.3;
      ell(x2 + Math.sin(phase + x2) * 8, cy, 15, 4.5, 'rgba(255,255,255,.65)');
    }
  }
  function drawLighthouse(x, baseY, t) {
    // island
    ell(x, baseY + 16, 128, 30, '#2e6f6a');
    ell(x, baseY + 8, 104, 24, '#3d8a7d');
    poly([[x - 84, baseY + 18], [x - 40, baseY - 26], [x + 6, baseY + 14]], '#5e6b7a');
    poly([[x + 30, baseY + 16], [x + 74, baseY - 18], [x + 104, baseY + 18]], '#4a5766');
    // tower stripes
    var tw = 44, th = 104, tx = x - tw / 2, ty = baseY - th;
    for (var i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#e2543e' : '#fff7e6';
      var inset = i * 2.2;
      ctx.fillRect(tx + inset, ty + i * (th / 5), tw - inset * 2, th / 5 + 1);
    }
    ctx.fillStyle = '#33424f'; rr(tx - 8, ty - 16, tw + 16, 16, 5); ctx.fill();
    // lamp room + rotating beam
    var lampY = ty - 38;
    ctx.save(); ctx.translate(x, lampY);
    ctx.rotate(Math.sin(t * 0.55) * 0.5);
    var beam = ctx.createLinearGradient(0, 0, -300, 0);
    beam.addColorStop(0, 'rgba(255,240,170,.4)'); beam.addColorStop(1, 'rgba(255,240,170,0)');
    poly([[0, -8], [-310, -52], [-310, 44], [0, 8]], beam);
    ctx.restore();
    ctx.fillStyle = '#ffe9a8'; rr(x - 17, lampY - 16, 34, 32, 5); ctx.fill();
    ctx.strokeStyle = '#33424f'; ctx.lineWidth = 4; rr(x - 17, lampY - 16, 34, 32, 5); ctx.stroke();
    circ(x, lampY, 8, '#fff7d0');
    poly([[x - 26, lampY - 16], [x + 26, lampY - 16], [x, lampY - 46]], '#b91c1c');
    // door + window
    ctx.fillStyle = '#33424f'; rr(x - 10, baseY - 36, 20, 36, 9); ctx.fill();
    circ(x, ty + 52, 8, '#33424f');
    // tiny palm on island
    limb(x + 66, baseY + 4, x + 78, baseY - 44, x + 96, baseY - 74, '#7a5540', 9);
    for (var f = 0; f < 5; f++) {
      var fa = -2.6 + f * 0.62 + Math.sin(t * 1.8 + f) * 0.06;
      limb(x + 96, baseY - 74, x + 96 + Math.cos(fa) * 34, baseY - 74 + Math.sin(fa) * 30 - 14,
        x + 96 + Math.cos(fa) * 58, baseY - 74 + Math.sin(fa) * 44 + 8, '#2e9e6b', 7);
    }
  }
  function drawBoat(x, y, t) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 1.3) * 0.045);
    // sails
    poly([[4, -96], [4, -14], [58, -14]], '#fff7e6');
    poly([[-4, -84], [-4, -14], [-44, -14]], '#ffd9c2');
    poly([[4, -96], [34, -88], [4, -78]], '#e2543e');
    line(0, -100, 0, 2, '#6e4a2f', 6);
    // hull
    poly([[-62, -6], [66, -6], [46, 24], [-40, 24]], '#b4532a');
    ctx.fillStyle = '#8a3d1e'; ctx.fillRect(-62, -6, 128, 9);
    circ(-24, 10, 6, '#ffe9a8'); circ(4, 10, 6, '#ffe9a8'); circ(32, 10, 6, '#ffe9a8');
    // sailor cat silhouette head
    circ(-16, -18, 11, '#4a3428');
    poly([[-26, -24], [-28, -38], [-16, -30]], '#4a3428');
    poly([[-8, -28], [-2, -40], [2, -26]], '#4a3428');
    ctx.restore();
    ell(x, y + 32, 74, 8, 'rgba(255,255,255,.35)');
  }
  function drawPalm(t) {
    var baseX = 4, baseY = sandBot + 6;
    var topX = 98 + Math.sin(t * 0.9) * 7, topY = 134;
    // trunk segments
    ctx.strokeStyle = '#8a6248'; ctx.lineCap = 'round';
    var px = baseX, py = baseY;
    for (var i = 1; i <= 7; i++) {
      var tt = i / 7;
      var nx = baseX + (topX - baseX) * tt * tt, ny = baseY + (topY - baseY) * tt;
      ctx.lineWidth = 24 - tt * 11;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
      ctx.strokeStyle = i % 2 ? '#7a5540' : '#8a6248';
      px = nx; py = ny;
    }
    // coconuts
    circ(topX - 14, topY + 14, 15, '#6e8a3a'); circ(topX + 16, topY + 18, 14, '#7fa344');
    circ(topX + 2, topY + 28, 13, '#5e7a30');
    // fronds
    for (var f = 0; f < 8; f++) {
      var a = -2.95 + f * 0.42 + Math.sin(t * 1.5 + f * 1.3) * 0.05;
      var len = 116 + (f % 3) * 26;
      var ex = topX + Math.cos(a) * len, ey = topY + Math.sin(a) * len * 0.62 + 52;
      var mx = topX + Math.cos(a) * len * 0.55, my = topY + Math.sin(a) * len * 0.5 - 34;
      limb(topX, topY, mx, my, ex, ey, f % 2 ? '#2e9e6b' : '#35b57a', 11);
      // leaflets
      ctx.strokeStyle = 'rgba(46,158,107,.75)'; ctx.lineWidth = 4;
      for (var lf = 0.35; lf < 1; lf += 0.16) {
        var lx = topX + (ex - topX) * lf, ly = topY + (ey - topY) * lf - Math.sin(lf * Math.PI) * 26;
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 16, ly + 22); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx - 14, ly + 24); ctx.stroke();
      }
    }
  }
  function drawUmbrella(x, baseY, t) {
    line(x, baseY, x - 26, baseY - 238, '#8a6248', 9);
    var ux = x - 30, uy = baseY - 246 + Math.sin(t * 1.6) * 3;
    for (var i = 0; i < 6; i++) {
      var a1 = Math.PI + i * Math.PI / 6, a2 = Math.PI + (i + 1) * Math.PI / 6;
      ctx.fillStyle = i % 2 ? '#fff7e6' : '#e2543e';
      ctx.beginPath(); ctx.moveTo(ux, uy);
      ctx.arc(ux, uy, 118, a1, a2); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(120,50,20,.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ux, uy, 118, Math.PI, TAU); ctx.stroke();
    circ(ux, uy - 8, 8, '#b91c1c');
    // beach bag peeking behind bottles
    ctx.fillStyle = '#3e9be2'; rr(x - 138, baseY - 44, 62, 44, 9); ctx.fill();
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(x - 138, baseY - 30, 62, 8);
    ctx.strokeStyle = '#2277bb'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x - 107, baseY - 44, 17, Math.PI, TAU); ctx.stroke();
  }
  function shell(x, y, sc, color) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, 17, Math.PI, TAU); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(150,80,90,.55)'; ctx.lineWidth = 2.5;
    for (var i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(i * 8, -15 + Math.abs(i) * 2.5); ctx.stroke();
    }
    ctx.restore();
  }
  function starfish(x, y, r, color, t) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 0.7 + x) * 0.12);
    ctx.fillStyle = color; ctx.beginPath();
    for (var k = 0; k < 10; k++) {
      var rr2 = k % 2 ? r * 0.48 : r, a = k * Math.PI / 5 - Math.PI / 2;
      var px = Math.cos(a) * rr2, py = Math.sin(a) * rr2 * 0.82;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    circ(0, 0, 3.4, 'rgba(255,255,255,.75)');
    for (var d = 0; d < 5; d++) {
      var da = d * TAU / 5 - Math.PI / 2;
      circ(Math.cos(da) * r * 0.62, Math.sin(da) * r * 0.5, 2.4, 'rgba(255,255,255,.7)');
    }
    ctx.restore();
  }

  // ---------- characters ----------
  function drawReader(x, baseY, t, fx) {
    var happy = fx.happy > 0, shrug = fx.shrug > 0;
    var mood = Date.now() < J.moodUntil ? J.mood : (Date.now() - J.lastEventAt > 25000 ? 'sleepy' : 'happy');
    if (mood === 'excited') happy = true;
    if (mood === 'worried') shrug = true;
    var bob = Math.sin(t * 1.9) * 3.5;
    var y = baseY + bob;
    // rock she sits on
    ell(x, baseY + 16, 118, 30, 'rgba(90,60,40,.35)');
    poly([[x - 112, baseY + 22], [x - 96, baseY - 34], [x - 40, baseY - 56], [x + 44, baseY - 52],
      [x + 98, baseY - 26], [x + 112, baseY + 22]], '#7d8a99');
    poly([[x - 96, baseY - 34], [x - 40, baseY - 56], [x + 44, baseY - 52], [x + 20, baseY - 30],
      [x - 52, baseY - 26]], '#98a6b5');
    ell(x - 58, baseY - 8, 26, 13, '#6b7a8a'); ell(x + 66, baseY - 2, 30, 15, '#6b7a8a');
    starfish(x + 84, baseY - 34, 15, '#f2845c', t);
    // bucket beside rock
    poly([[x - 128, baseY - 6], [x - 92, baseY - 6], [x - 97, baseY + 34], [x - 123, baseY + 34]], '#e2543e');
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(x - 128, baseY - 6, 36, 8);
    ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x - 110, baseY - 8, 17, Math.PI, TAU); ctx.stroke();
    circ(x - 110, baseY - 12, 10, '#f2d49b');

    var hipY = y - 58;
    var squash = 1 + Math.sin(t * 1.9) * .012;
    if (Date.now() < J.anticipateUntil) squash *= .94;
    if (mood === 'sleepy') squash *= .98;
    ctx.save(); ctx.translate(x, baseY); ctx.scale(2 - squash, squash); ctx.translate(-x, -baseY);
    // dangling legs + sandals (swinging)
    var swing = Math.sin(t * 2.3) * 13, swing2 = Math.sin(t * 2.3 + Math.PI) * 13;
    limb(x - 26, hipY, x - 38, hipY + 52, x - 34 + swing, hipY + 104, '#f2c094', 25);
    limb(x + 28, hipY, x + 42, hipY + 52, x + 48 + swing2, hipY + 104, '#e8a87c', 25);
    ell(x - 30 + swing, hipY + 110, 21, 9, '#b4532a');
    ell(x + 52 + swing2, hipY + 110, 21, 9, '#b4532a');
    line(x - 42 + swing, hipY + 104, x - 22 + swing, hipY + 104, '#7a3b1e', 5);
    line(x + 40 + swing2, hipY + 104, x + 60 + swing2, hipY + 104, '#7a3b1e', 5);
    // dress skirt over hips
    var dg = ctx.createLinearGradient(x - 66, hipY - 60, x + 66, hipY + 30);
    dg.addColorStop(0, '#ff8a7a'); dg.addColorStop(1, '#e2543e');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(x - 40, hipY - 66); ctx.quadraticCurveTo(x - 78, hipY + 6, x - 66, hipY + 26);
    ctx.quadraticCurveTo(x, hipY + 44, x + 68, hipY + 26);
    ctx.quadraticCurveTo(x + 78, hipY + 2, x + 42, hipY - 66);
    ctx.closePath(); ctx.fill();
    // white polka dots on skirt
    ctx.fillStyle = 'rgba(255,247,230,.85)';
    [[-44, -8], [-14, 14], [20, -2], [48, 16], [-30, 26], [6, 30]].forEach(function (p) {
      circ(x + p[0], hipY + p[1], 6, 'rgba(255,247,230,.85)');
    });
    // torso
    ctx.fillStyle = '#ff7a66';
    ctx.beginPath();
    ctx.moveTo(x - 42, hipY - 58); ctx.quadraticCurveTo(x - 48, hipY - 128, x - 26, hipY - 142);
    ctx.lineTo(x + 28, hipY - 142); ctx.quadraticCurveTo(x + 48, hipY - 126, x + 42, hipY - 58);
    ctx.closePath(); ctx.fill();
    // white collar + shell necklace
    poly([[x - 24, hipY - 142], [x + 26, hipY - 142], [x + 2, hipY - 116]], '#fff7e6');
    ctx.strokeStyle = '#f7d0a9'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x + 1, hipY - 140, 24, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    shell(x + 1, hipY - 108, 0.62, '#f4a9b8');
    // arms: holding book (or shrug)
    var bookY = hipY - 74;
    if (shrug) {
      limb(x - 40, hipY - 128, x - 84, hipY - 150, x - 96, hipY - 196, '#f2c094', 23);
      limb(x + 42, hipY - 128, x + 86, hipY - 150, x + 98, hipY - 196, '#e8a87c', 23);
      circ(x - 97, hipY - 200, 13, '#f2c094'); circ(x + 99, hipY - 200, 13, '#e8a87c');
    } else {
      limb(x - 40, hipY - 128, x - 72, hipY - 92, x - 44, bookY + 16, '#f2c094', 23);
      limb(x + 42, hipY - 128, x + 74, hipY - 92, x + 46, bookY + 16, '#e8a87c', 23);
    }
    // open book
    ctx.save(); ctx.translate(x + 1, bookY + (shrug ? 26 : 0)); ctx.scale(0.9, 0.9); ctx.rotate(Math.sin(t * 1.9) * 0.02);
    poly([[-58, -34], [0, -22], [0, 34], [-58, 22]], '#2a7a8c');
    poly([[58, -34], [0, -22], [0, 34], [58, 22]], '#226a7a');
    poly([[-52, -38], [0, -26], [0, 28], [-52, 16]], '#fffaf0');
    poly([[52, -38], [0, -26], [0, 28], [52, 16]], '#fff3dc');
    ctx.strokeStyle = 'rgba(120,90,60,.65)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (var ln = 0; ln < 4; ln++) {
      var ly = -22 + ln * 13;
      ctx.beginPath(); ctx.moveTo(-44, ly); ctx.quadraticCurveTo(-22, ly + 5, -8, ly + 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(8, ly + 2); ctx.quadraticCurveTo(24, ly + 5, 44, ly); ctx.stroke();
    }
    // turning page when happy
    if (happy) {
      var pt = (t * 1.6) % 1;
      var px2 = Math.cos(pt * Math.PI) * 50;
      poly([[0, -26], [px2, -40 - Math.sin(pt * Math.PI) * 16], [px2, 14 - Math.sin(pt * Math.PI) * 8], [0, 28]],
        'rgba(255,250,240,.95)');
    }
    // little heart doodle on page
    ctx.save(); ctx.translate(26, -14); ctx.scale(0.55, 0.55); ctx.fillStyle = '#e2543e';
    ctx.beginPath(); ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-11, -4, -6, -12, 0, -5);
    ctx.bezierCurveTo(6, -12, 11, -4, 0, 6); ctx.fill(); ctx.restore();
    ctx.restore();
    if (!shrug) { circ(x - 46, bookY + 18, 12, '#f2c094'); circ(x + 48, bookY + 18, 12, '#e8a87c'); }
    // head + hair
    var hx = x + 1, hy = hipY - 196;
    // long hair behind shoulders
    ctx.fillStyle = '#5e3a22';
    ctx.beginPath();
    ctx.moveTo(hx - 46, hy - 30); ctx.quadraticCurveTo(hx - 66, hy + 60, hx - 52, hy + 108);
    ctx.quadraticCurveTo(hx - 30, hy + 88, hx - 34, hy + 40);
    ctx.lineTo(hx + 36, hy + 40); ctx.quadraticCurveTo(hx + 32, hy + 88, hx + 54, hy + 108);
    ctx.quadraticCurveTo(hx + 68, hy + 58, hx + 46, hy - 30);
    ctx.quadraticCurveTo(hx, hy - 62, hx - 46, hy - 30); ctx.closePath(); ctx.fill();
    var skin = ctx.createRadialGradient(hx - 12, hy - 16, 8, hx, hy, 54);
    skin.addColorStop(0, '#f7cfa3'); skin.addColorStop(1, '#f2c094');
    circ(hx, hy, 44, skin);
    circ(hx - 43, hy + 6, 9, '#f2c094'); circ(hx + 43, hy + 6, 9, '#f2c094');
    // fringe
    ctx.fillStyle = '#6e452a';
    ctx.beginPath(); ctx.arc(hx, hy - 8, 45, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(hx + 20, hy - 26, hx, hy - 30);
    ctx.quadraticCurveTo(hx - 22, hy - 26, hx - 45, hy - 8); ctx.closePath(); ctx.fill();
    // face: eyes look toward the opened card (right)
    var blink = (t % 3.9) > 3.72 || (mood === 'sleepy' && (t % 2.6) > 1.8);
    if (blink || happy) {
      ctx.strokeStyle = '#3a2415'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(hx - 16, hy + 2, 9, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(hx + 18, hy + 2, 9, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else {
      ell(hx - 16, hy, 8.5, 11, '#fff'); ell(hx + 18, hy, 8.5, 11, '#fff');
      var lookPx = clamp((J.lookX - x) / 150, -4, 5);
      circ(hx - 16 + lookPx, hy + 1, 4.6, '#3a2415'); circ(hx + 18 + lookPx, hy + 1, 4.6, '#3a2415');
      circ(hx - 10.5, hy - 1.5, 1.7, '#fff'); circ(hx + 23.5, hy - 1.5, 1.7, '#fff');
      // lashes
      line(hx - 24, hy - 7, hx - 29, hy - 12, '#3a2415', 3.5);
      line(hx + 26, hy - 7, hx + 31, hy - 12, '#3a2415', 3.5);
    }
    if (mood === 'worried') { line(hx - 26, hy - 12, hx - 8, hy - 20, '#5e3a22', 5); line(hx + 10, hy - 20, hx + 28, hy - 12, '#5e3a22', 5); }
    else if (mood === 'sleepy') { line(hx - 26, hy - 11, hx - 8, hy - 11, '#5e3a22', 5); line(hx + 10, hy - 11, hx + 28, hy - 11, '#5e3a22', 5); }
    else if (mood === 'excited') { line(hx - 26, hy - 21, hx - 8, hy - 24, '#5e3a22', 5); line(hx + 10, hy - 24, hx + 28, hy - 21, '#5e3a22', 5); }
    else { line(hx - 26, hy - 16, hx - 8, hy - 19, '#5e3a22', 5); line(hx + 10, hy - 19, hx + 28, hy - 16, '#5e3a22', 5); }
    line(hx + 3, hy + 6, hx + 7, hy + 14, '#d99a6b', 4);
    ell(hx - 30, hy + 16, 11, 7, 'rgba(240,120,110,.55)');
    ell(hx + 33, hy + 16, 11, 7, 'rgba(240,120,110,.55)');
    if (happy) {
      ell(hx + 2, hy + 24, 13, 11, '#8a3b2a');
      ell(hx + 2, hy + 29, 8, 5, '#e88a9a');
      ctx.fillStyle = '#fff'; rr(hx - 9, hy + 14, 22, 8, 3); ctx.fill();
    } else if (mood === 'sleepy') {
      ell(hx + 2, hy + 25, 8, 11, '#8a3b2a');
      txt('Z', hx + 54, hy - 38 - (t % 1.6) * 16, 28, '#7dd3fc');
    } else if (shrug) {
      ell(hx + 2, hy + 25, 8, 9, '#8a3b2a');
    } else {
      ctx.strokeStyle = '#a34a2a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(hx + 2, hy + 16, 14, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    }
    // straw sun hat with ribbon + flower
    ctx.save(); ctx.translate(hx, hy - 38); ctx.rotate(-0.06 + Math.sin(t * 1.9) * 0.015);
    ell(0, 8, 78, 19, '#e8c87a');
    ell(0, 4, 78, 18, '#f2d894');
    ctx.fillStyle = '#e8c87a';
    ctx.beginPath(); ctx.arc(0, 2, 42, Math.PI, TAU); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f7e2a8';
    ctx.beginPath(); ctx.ellipse(-13, -22, 20, 11, -0.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e2543e'; ctx.fillRect(-42, -8, 84, 13);
    // ribbon tails
    poly([[40, -4], [66, 16 + Math.sin(t * 3) * 5], [48, 20], [36, 6]], '#c2410c');
    // flower
    for (var fp2 = 0; fp2 < 5; fp2++) {
      var fa2 = fp2 * TAU / 5;
      ell(-34 + Math.cos(fa2) * 10, -4 + Math.sin(fa2) * 10, 9, 7, '#f9a8d4', fa2);
    }
    circ(-34, -4, 6, '#ffd166');
    ctx.restore();
    ctx.restore(); // squash
  }
  function drawCrab(x, y, t, fx) {
    var jump = fx.crab > 0 ? Math.sin(clamp(fx.crab, 0, 1) * Math.PI) * 44 : 0;
    var scuttle = Math.sin(t * 1.1) * 26;
    x += scuttle; y -= jump;
    ell(x, y + 26 + jump, 52 - jump * 0.3, 11, 'rgba(90,60,40,.3)');
    // legs
    ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    for (var i = 0; i < 3; i++) {
      var lp = Math.sin(t * 9 + i * 2.1) * 8;
      ctx.beginPath(); ctx.moveTo(x - 34, y + 8 + i * 4);
      ctx.lineTo(x - 62, y + 2 + i * 8 + lp); ctx.lineTo(x - 74, y + 24); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 34, y + 8 + i * 4);
      ctx.lineTo(x + 62, y + 2 + i * 8 - lp); ctx.lineTo(x + 74, y + 24); ctx.stroke();
    }
    // claws (waving)
    var wave = Math.sin(t * 3.4) * 0.35 + (fx.crab > 0 ? 0.5 : 0) + (Date.now() < J.moodUntil && J.mood === 'excited' ? .35 : 0);
    [-1, 1].forEach(function (dir) {
      ctx.save(); ctx.translate(x + dir * 42, y - 8); ctx.rotate(dir * (-0.5 - wave));
      limb(0, 0, dir * 26, -22, dir * 40, -44, '#e2543e', 15);
      circ(dir * 46, -52, 21, '#e2543e');
      poly([[dir * 46, -72], [dir * 74, -62], [dir * 50, -46]], '#c2410c');
      circ(dir * 40, -58, 6, 'rgba(255,255,255,.4)');
      ctx.restore();
    });
    // body
    var bg = ctx.createRadialGradient(x - 14, y - 18, 8, x, y, 58);
    bg.addColorStop(0, '#ff8a5c'); bg.addColorStop(1, '#d9481f');
    ell(x, y, 54, 38, bg);
    ell(x, y + 14, 40, 22, '#ffb08a');
    // shell spots
    circ(x - 26, y - 14, 6, 'rgba(255,220,190,.7)');
    circ(x + 22, y - 20, 5, 'rgba(255,220,190,.7)');
    circ(x + 4, y - 26, 4.4, 'rgba(255,220,190,.7)');
    // eye stalks
    line(x - 17, y - 30, x - 21, y - 58, '#c2410c', 8);
    line(x + 17, y - 30, x + 21, y - 58, '#c2410c', 8);
    var blink = (t % 4.3) > 4.14 || (Date.now() - J.lastEventAt > 25000 && (t % 2.8) > 2.0);
    if (blink) { line(x - 29, y - 62, x - 13, y - 62, '#3a1a0c', 5); line(x + 13, y - 62, x + 29, y - 62, '#3a1a0c', 5); }
    else {
      circ(x - 21, y - 64, 13, '#fff'); circ(x + 21, y - 64, 13, '#fff');
      var crabLook = clamp((J.lookX - x) / 120, -4, 5);
      circ(x - 21 + crabLook, y - 62, 6, '#2c1410'); circ(x + 21 + crabLook, y - 62, 6, '#2c1410');
      circ(x - 16, y - 65, 2.2, '#fff'); circ(x + 26, y - 65, 2.2, '#fff');
    }
    // smile + cheeks
    ctx.strokeStyle = '#7a2a10'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y + 2, 15, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    ell(x - 34, y + 8, 9, 6, 'rgba(255,150,130,.75)');
    ell(x + 34, y + 8, 9, 6, 'rgba(255,150,130,.75)');
  }
  function drawTurtle(t) {
    var span = W * 0.52;
    var x = W * 0.30 + (Math.sin(t * 0.16) * 0.5 + 0.5) * span;
    var dir = Math.cos(t * 0.16) >= 0 ? 1 : -1;
    var y = seaBot - 128 + Math.sin(t * 1.7) * 9;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ell(0, 26, 66, 11, 'rgba(10,60,70,.3)');
    // flippers
    var pad = Math.sin(t * 3.4) * 0.5;
    ctx.save(); ctx.translate(-34, 14); ctx.rotate(0.5 + pad);
    ell(-16, 8, 26, 11, '#3d8a6b', 0.5); ctx.restore();
    ctx.save(); ctx.translate(36, 14); ctx.rotate(-0.4 - pad);
    ell(16, 8, 26, 11, '#35916f', -0.4); ctx.restore();
    // shell
    var sh = ctx.createRadialGradient(-14, -22, 10, 0, 0, 70);
    sh.addColorStop(0, '#5cb58a'); sh.addColorStop(1, '#2e7a5c');
    ctx.fillStyle = sh;
    ctx.beginPath(); ctx.ellipse(0, 0, 64, 42, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
    ell(0, 2, 64, 9, '#e8d9a8');
    // shell pattern
    ctx.strokeStyle = 'rgba(20,70,50,.55)'; ctx.lineWidth = 3.5;
    [[-32, -22], [0, -32], [32, -22], [-16, -8], [18, -8]].forEach(function (p) {
      ctx.beginPath();
      for (var k = 0; k < 6; k++) {
        var a = k * TAU / 6;
        var px = p[0] + Math.cos(a) * 15, py = p[1] + Math.sin(a) * 11;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
    });
    // head
    circ(76, -15, 24, '#4aa87e');
    circ(82, -19, 4.4, '#14301f'); circ(83.5, -20.5, 1.6, '#fff');
    ell(88, -4, 7, 5, 'rgba(240,150,140,.6)');
    ctx.strokeStyle = '#1e5a40'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(80, -8, 8, Math.PI * 0.15, Math.PI * 0.7); ctx.stroke();
    // tiny bottle riding on shell
    ctx.save(); ctx.translate(-8, -52); ctx.rotate(-0.5 + Math.sin(t * 2.2) * 0.08);
    ctx.fillStyle = 'rgba(170,230,240,.9)'; rr(-13, -16, 26, 36, 9); ctx.fill();
    ctx.fillStyle = 'rgba(170,230,240,.9)'; ctx.fillRect(-6, -28, 12, 14);
    ctx.fillStyle = '#b08968'; rr(-7, -34, 14, 9, 3); ctx.fill();
    ctx.fillStyle = '#fffaf0'; rr(-9, -6, 18, 18, 4); ctx.fill();
    ctx.restore();
    ctx.restore();
    // bubbles
    for (var b = 0; b < 4; b++) {
      var by = y - 30 - ((t * 34 + b * 30) % 90);
      ctx.globalAlpha = 0.5;
      circ(x + dir * 84 + Math.sin(t * 3 + b) * 6, by, 4 + b * 1.6, 'rgba(220,250,255,.8)');
    }
    ctx.globalAlpha = 1;
  }
  function drawSurfBottle(t, s) {
    var x = W * 0.47 + Math.sin(t * 0.6) * 60;
    var y = seaBot - 58 + Math.sin(t * 2.1) * 9;
    ctx.save(); ctx.translate(x, y); ctx.rotate(0.85 + Math.sin(t * 1.7) * 0.14);
    ell(0, 40, 46, 9, 'rgba(255,255,255,.4)');
    var g = ctx.createLinearGradient(-22, 0, 22, 0);
    g.addColorStop(0, 'rgba(110,190,215,.92)'); g.addColorStop(0.4, 'rgba(215,248,255,.95)');
    g.addColorStop(1, 'rgba(90,170,200,.92)');
    ctx.fillStyle = g; rr(-23, -38, 46, 82, 16); ctx.fill();
    ctx.fillStyle = 'rgba(150,215,235,.95)';
    poly([[-14, -38], [14, -38], [8, -62], [-8, -62]], 'rgba(150,215,235,.95)');
    ctx.fillRect(-8, -76, 16, 16);
    ctx.fillStyle = '#b08968'; rr(-10, -88, 20, 15, 4); ctx.fill();
    ctx.fillStyle = '#fffaf0'; rr(-17, -22, 34, 44, 6); ctx.fill();
    ctx.save(); ctx.translate(0, -2); ctx.scale(0.8, 0.8); ctx.fillStyle = '#e2543e';
    ctx.beginPath(); ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-11, -4, -6, -12, 0, -5);
    ctx.bezierCurveTo(6, -12, 11, -4, 0, 6); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(120,90,60,.6)'; ctx.lineWidth = 3;
    line(-11, 12, 11, 12, 'rgba(120,90,60,.6)', 3);
    ctx.fillStyle = 'rgba(255,255,255,.65)'; rr(-18, -32, 8, 66, 4); ctx.fill();
    ctx.restore();
    if (s.sparkle > 0.15 && Math.sin(t * 5) > 0.6) {
      burst(x, y - 30, 1, ['#fff3b0'], 26, 0.7, 7, -30, 'star');
    }
  }

  // ---------- reactions ----------
  var prev = null;
  var fx = { happy: 0, shrug: 0, crab: 0 };
  var confettiAcc = 0;
  function react(s, dt) {
    while (J.floaters.length) { var jf = J.floaters.shift(); floater(jf.x, jf.y, jf.text, jf.color, jf.size); }
    while (J.bursts.length) { var jb = J.bursts.shift(); burst(jb.x, jb.y, jb.n, jb.colors, 170, 1.0, 8, jb.shape === 'heart' ? -50 : 260, jb.shape); }
    fx.happy = Math.max(0, fx.happy - dt * 0.45);
    fx.shrug = Math.max(0, fx.shrug - dt * 0.6);
    fx.crab = Math.max(0, fx.crab - dt * 1.1);
    if (prev) {
      if (s.queue > prev.queue) {
        fx.crab = 1;
        var sx = W * (0.38 + Math.random() * 0.45);
        burst(sx, seaBot - 34, 18, ['#d9fbff', '#8fe3f0', '#fff'], 150, 0.8, 7, 330, 'drop');
        floater(sx, seaBot - 130, '+1 bottle!', '#e0fbff', 33);
      }
      if (s.golden > prev.golden) {
        fx.happy = 1; fx.crab = 1;
        burst(W * 0.5, seaBot - 90, 30, ['#ffd166', '#ffb703', '#fff3b0'], 220, 1.1, 9, 200, 'star');
        floater(W * 0.5, seaBot - 210, 'GOLDEN BOTTLE!', '#ffd166', 40);
      }
      if (s.read > prev.read || (s.who && s.who !== prev.who)) {
        fx.happy = 1;
        burst(150, seaBot - 382, 14, ['#f9a8d4', '#ff8a7a', '#ffd166'], 110, 1.2, 13, -50, 'heart');
      }
      if (s.held > prev.held) {
        fx.shrug = 1;
        floater(168, seaBot - 432, 'held for review', '#fca5a5', 28);
      }
      if (s.sparkle > prev.sparkle + 0.04) {
        burst(W * (0.3 + Math.random() * 0.5), skyH + 120 + Math.random() * 160, 12,
          ['#fff3b0', '#d9fbff'], 90, 0.9, 8, -20, 'star');
      }
    }
    prev = s;
  }

  var last = performance.now(), start = last;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    var t = (now - start) / 1000;
    resize();
    var s = snapshot();
    react(s, dt);
    ctx.save();
    if (Date.now() < J.shakeUntil && !reduced) ctx.translate((Math.random() - .5) * J.shakeMag * 2, (Math.random() - .5) * J.shakeMag * 2);
    else J.shakeMag = 0;
    drawSkySeaSand(t, s);
    drawTurtle(t);
    drawSurfBottle(t, s);
    drawReader(148, seaBot - 78, t, fx);
    drawCrab(300, seaBot - 4, t, fx);
    if (s.goal) {
      confettiAcc += dt;
      if (confettiAcc > 0.1) {
        confettiAcc = 0;
        burst(W * (0.15 + Math.random() * 0.7), skyH + 40, 6,
          ['#ffd166', '#ff8a7a', '#2fbf71', '#7dd3fc', '#f9a8d4'], 70, 1.9, 9, 170, 'star');
      }
    }
    drawParts(dt);
    ctx.restore();
  }
  requestAnimationFrame(frame);
})();
