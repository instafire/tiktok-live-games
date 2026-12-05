/* Santa's House — talking 3D Santa in his house. Viewers line up, sit on his lap, tell a wish. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '026-santas-house',
    visitDurationMs: 45000,       // each lap visit lasts 30-60s before auto-advance
    quickWishesThreshold: 10,     // queue past ~10 enables faster "quick wishes" mode
    quickWishesDurationMs: 20000, // visit length in quick-wishes mode
    lineSkipMinCoins: 100,        // gift of >= this many coins skips the line (small tier and up)
    sleighRideMinCoins: 500,      // gift of >= this many coins buys a reindeer sleigh ride
    sleighRideDurationMs: 6000,   // sleigh-ride cutscene length
    queueLimit: 30,               // max children in line; extras counted, not dropped
    maxVisibleQueue: 8,           // queue circles shown down the side; extras counted
    niceListMax: 12,              // Nice List panel size
    niceListLikeThreshold: 1,     // likes needed from a viewer to join the Nice List
    sessionGoal: 25,              // optional session goal: wishes granted tonight (0 = no goal)
    scriptedAnswers: false,       // scripted Santa answers OFF by default (Santa's voice is the streamer's)
    scriptedReplies: [           // small set of warm replies the streamer can trigger
      'Ho ho ho! A wonderful wish — I shall do my very best!',
      'What a kind wish! The elves are already wrapping something special.',
      'Ho ho! That wish is going straight to the top of my list.',
      'Merry Christmas, little one — your wish is safe with me!',
      'The reindeer heard that one too — they send their love!'
    ],
    presents: [                   // random present per child
      '🎁 a shiny red toy train', '🧸 a soft teddy bear', '🪀 a wooden yo-yo',
      '📚 a storybook of winter tales', '🎨 a box of paints', '⚽ a football',
      '🚂 a clockwork train', '🪁 a bright red kite', '🍫 a box of chocolates',
      '🧩 a jigsaw puzzle', '🎈 a bunch of balloons', '🦌 a toy reindeer'
    ],
    goalCelebrationMs: 6000,
    musicVolume: 0.5              // warm Christmas music volume (WebAudio synth)
  };

  // ------------------------------------------------------------ state
  var state = {
    queue: [],        // {viewer, wish, badge, joinedAt}
    current: null,    // child currently on Santa's lap
    currentSince: 0,
    granted: 0,
    niceList: [],     // viewer names, newest first
    niceLikes: {},    // name -> like count
    sleighRides: 0,
    lineSkips: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    goalReached: false,
    quickWishes: false,
    answerIdx: 0,
    sleighRider: null
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    render();
    save();
  });

  var queueEl = document.getElementById('sh-queue');
  var queueMoreEl = document.getElementById('sh-queue-more');
  var queueCountEl = document.getElementById('sh-queue-count');
  var grantedEl = document.getElementById('sh-granted');
  var goalEl = document.getElementById('sh-goal');
  var niceListEl = document.getElementById('sh-nice-list');
  var currentWhoEl = document.getElementById('sh-current-who');
  var currentWishEl = document.getElementById('sh-current-wish');
  var currentPresentEl = document.getElementById('sh-current-present');
  var statusEl = document.getElementById('sh-status');
  var childEl = document.getElementById('sh-child');
  var quickEl = document.getElementById('sh-quick');
  var sleighEl = document.getElementById('sh-sleigh');
  var goalOverlayEl = document.getElementById('sh-goal-overlay');
  document.getElementById('sh-feed').appendChild(feed.root);

  // ------------------------------------------------------------ audio (WebAudio synth, no files)
  var audioCtx = null;
  function note(freq, durMs, type, gain, whenMs) {
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      if (TikLive.audio.isMuted()) return;
      var t0 = audioCtx.currentTime + (whenMs || 0) / 1000;
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime((gain || 0.04) * SETTINGS.musicVolume * 2, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + durMs / 1000);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) { /* audio never breaks the game */ }
  }
  function chime() { [880, 1175, 1568].forEach(function (f, i) { note(f, 300, 'sine', 0.05, i * 120); }); }
  function sleighBells() {
    for (var i = 0; i < 6; i++) note(1568 + (i % 2) * 300, 90, 'triangle', 0.04, i * 160);
  }
  // Gentle Christmas carol phrase, looped softly.
  var CAROL = [523, 659, 784, 784, 659, 523, 587, 659, 523, 523, 659, 784, 880, 784, 659, 587];
  var carolStep = 0;
  setInterval(function () {
    if (!TikLive.isConnected() || TikLive.audio.isMuted()) return;
    note(CAROL[carolStep % CAROL.length], 500, 'triangle', 0.02);
    carolStep++;
  }, 520);

  // ------------------------------------------------------------ rendering
  function render() {
    queueCountEl.textContent = '👧 ' + state.queue.length + ' child' + (state.queue.length === 1 ? '' : 'ren') + ' waiting';
    grantedEl.textContent = '🎁 ' + state.granted + ' wishes granted tonight';
    if (SETTINGS.sessionGoal > 0) {
      goalEl.textContent = '🎯 goal: ' + state.granted + ' / ' + SETTINGS.sessionGoal + ' wishes';
    } else {
      goalEl.textContent = '';
    }
    quickEl.style.display = state.quickWishes ? 'block' : 'none';
    renderQueue();
    renderNiceList();
    renderCurrent();
  }
  function renderQueue() {
    queueEl.innerHTML = '';
    state.queue.slice(0, SETTINGS.maxVisibleQueue).forEach(function (c, i) {
      var el = TikLive.el('div', 'sh-q-row');
      el.innerHTML = '<span class="sh-q-num">' + (i + 1) + '</span> ' +
        TikLive.avatarHTML(c.viewer, 52) +
        '<span class="sh-q-name">' + TikLive.escapeHtml(c.viewer.name) +
        (c.badge ? ' <span class="sh-q-badge">' + TikLive.escapeHtml(c.badge) + '</span>' : '') + '</span>';
      queueEl.appendChild(el);
    });
    var extra = state.queue.length - SETTINGS.maxVisibleQueue;
    queueMoreEl.textContent = extra > 0 ? '+ ' + extra + ' more children in line…' : '';
    if (!state.queue.length) queueMoreEl.textContent = 'No one in line — comment to join!';
  }
  function renderNiceList() {
    if (!state.niceList.length) {
      niceListEl.innerHTML = '<div class="sh-nice-empty">No names yet — like the stream to join!</div>';
      return;
    }
    niceListEl.innerHTML = state.niceList.slice(0, SETTINGS.niceListMax).map(function (name) {
      return '<span class="sh-nice-chip">😇 ' + TikLive.escapeHtml(name) + '</span>';
    }).join('');
  }
  function renderCurrent() {
    var c = state.current;
    if (!c) {
      currentWhoEl.textContent = 'Nobody yet — comment to join the line!';
      currentWishEl.textContent = '';
      currentPresentEl.textContent = '';
      childEl.style.display = 'none';
      return;
    }
    childEl.style.display = 'block';
    currentWhoEl.innerHTML = TikLive.avatarHTML(c.viewer, 56) + ' <span>' + TikLive.escapeHtml(c.viewer.name) + '</span>' +
      (c.badge ? ' <span class="sh-q-badge">' + TikLive.escapeHtml(c.badge) + '</span>' : '');
    currentWishEl.textContent = c.wish ? '“' + c.wish + '”' : '(no wish yet — comment your wish!)';
    currentPresentEl.textContent = c.present ? 'Santa is wrapping ' + c.present + '…' : '';
  }
  function save() {
    store.save({
      queueLength: state.queue.length, granted: state.granted,
      niceList: state.niceList, sleighRides: state.sleighRides,
      queue: state.queue.map(function (c) { return { name: c.viewer.name, wish: c.wish, badge: c.badge }; })
    });
  }
  function checkGoal() {
    if (SETTINGS.sessionGoal > 0 && !state.goalReached && state.granted >= SETTINGS.sessionGoal) {
      state.goalReached = true;
      document.getElementById('sh-goal-sub').textContent =
        state.granted + ' wishes granted tonight — Merry Christmas, everyone!';
      goalOverlayEl.classList.remove('hidden');
      TikLive.audio.fanfare();
      setTimeout(function () { goalOverlayEl.classList.add('hidden'); }, SETTINGS.goalCelebrationMs);
    }
  }

  // ------------------------------------------------------------ queue flow
  function findInQueue(name) {
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].viewer.name === name) return i;
    }
    return -1;
  }
  function joinQueue(viewer, wish, badge) {
    var idx = findInQueue(viewer.name);
    if (idx !== -1) {
      // One user, one queue slot: a repeat comment updates the wish text.
      if (wish) state.queue[idx].wish = wish;
      if (badge) state.queue[idx].badge = badge;
      feed.push({ viewer: viewer, text: 'updated their wish: “' + (wish || '') + '”' });
      render();
      save();
      return;
    }
    if (state.queue.length >= SETTINGS.queueLimit) {
      feed.push({ viewer: viewer, text: 'the line is full right now — try again soon!' });
      return;
    }
    state.queue.push({ viewer: viewer, wish: wish || '', badge: badge || '', joinedAt: Date.now() });
    feed.push({ viewer: viewer, text: 'joined the line! Position ' + state.queue.length + (wish ? ' — wish: “' + wish + '”' : '') });
    TikLive.audio.pop();
    updateQuickMode();
    render();
    save();
    seatNextIfEmpty();
  }
  function updateQuickMode() {
    state.quickWishes = state.queue.length > SETTINGS.quickWishesThreshold;
  }
  function seatNextIfEmpty() {
    if (state.current || !state.queue.length) return;
    seatNext();
  }
  function seatNext() {
    if (!state.queue.length) { state.current = null; render(); return; }
    var c = state.queue.shift();
    c.present = SETTINGS.presents[Math.floor(Math.random() * SETTINGS.presents.length)];
    state.current = c;
    state.currentSince = Date.now();
    statusEl.textContent = c.viewer.name + ' is sitting on Santa’s lap…';
    feed.push({ viewer: c.viewer, text: '🎅 is now on Santa’s lap! Wish: “' + (c.wish || '…') + '”' });
    updateQuickMode();
    render();
    save();
  }
  function finishVisit() {
    if (!state.current) { seatNext(); return; }
    var c = state.current;
    state.granted++;
    chime();
    statusEl.textContent = '🎁 ' + c.viewer.name + ' got ' + c.present + '! Merry Christmas!';
    feed.push({ viewer: c.viewer, text: '🎁 received ' + c.present + ' — wish granted!' });
    state.current = null;
    checkGoal();
    seatNext();
    render();
    save();
  }
  function santaAnswers() {
    if (!state.current) {
      statusEl.textContent = 'Santa is by the fire, waiting for the first child…';
      return;
    }
    var reply;
    if (SETTINGS.scriptedAnswers) {
      reply = SETTINGS.scriptedReplies[state.answerIdx % SETTINGS.scriptedReplies.length];
      state.answerIdx++;
    } else {
      reply = '🎅 Santa nods warmly at ' + state.current.viewer.name + ' — the streamer speaks as Santa!';
    }
    statusEl.textContent = reply;
    feed.push({ viewer: state.current.viewer, text: reply });
    TikLive.audio.pop();
  }
  function startSleighRide(viewer) {
    state.sleighRides++;
    state.sleighRider = viewer.name;
    document.getElementById('sh-sleigh-who').textContent = '🎅 ' + viewer.name + ' ';
    sleighEl.classList.remove('hidden');
    sleighBells();
    feed.push({ viewer: viewer, text: '🦌 took a REINDEER SLEIGH RIDE with Santa!' });
    setTimeout(function () {
      sleighEl.classList.add('hidden');
      state.sleighRider = null;
      render();
    }, SETTINGS.sleighRideDurationMs);
    render();
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    queueFx.push({ run: function () { joinQueue(ev.viewer, ev.text, ''); } });
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var coins = ev.coins || 0;
    if (coins >= SETTINGS.sleighRideMinCoins) {
      queueFx.push({ run: function () { startSleighRide(ev.viewer); } });
    } else if (coins >= SETTINGS.lineSkipMinCoins) {
      queueFx.push({
        run: function () {
          state.lineSkips++;
          var idx = findInQueue(ev.viewer.name);
          if (idx !== -1) {
            var c = state.queue.splice(idx, 1)[0];
            c.badge = '⭐ LINE SKIP';
            state.queue.unshift(c);
          } else {
            state.queue.unshift({ viewer: ev.viewer, wish: '', badge: '⭐ LINE SKIP', joinedAt: Date.now() });
          }
          feed.push({ viewer: ev.viewer, text: '⭐ skipped to the FRONT of the line!' });
          TikLive.audio.chaChing();
          updateQuickMode();
          render();
          save();
          seatNextIfEmpty();
        }
      });
    } else {
      feed.push({ viewer: ev.viewer, text: '🎁 sent a gift — thank you, Santa appreciates it!' });
      TikLive.audio.pop();
    }
  });
  TikLive.on('like', function (ev) {
    var name = ev.viewer.name;
    state.niceLikes[name] = (state.niceLikes[name] || 0) + (ev.count || 1);
    if (state.niceLikes[name] >= SETTINGS.niceListLikeThreshold && state.niceList.indexOf(name) === -1) {
      state.niceList.unshift(name);
      if (state.niceList.length > SETTINGS.niceListMax) state.niceList.pop();
      feed.push({ viewer: ev.viewer, text: '😇 is now on SANTA’S NICE LIST!' });
    }
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('follow', function (ev) {
    queueFx.push({ run: function () { joinQueue(ev.viewer, '', '🆕 NEW FOLLOWER'); } });
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — Santa waves hello!' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined Santa’s house — comment to get in line! 🎄' });
  });

  // ------------------------------------------------------------ controls + loop
  document.getElementById('sh-next-btn').addEventListener('click', finishVisit);
  document.getElementById('sh-answer-btn').addEventListener('click', santaAnswers);
  document.getElementById('sh-sleigh').addEventListener('click', function () {
    sleighEl.classList.add('hidden');
  });

  setInterval(function () {
    if (!TikLive.isConnected()) return; // queue persists across a short disconnect
    if (state.current) {
      var limit = state.quickWishes ? SETTINGS.quickWishesDurationMs : SETTINGS.visitDurationMs;
      if (Date.now() - state.currentSince >= limit) finishVisit();
    } else {
      seatNextIfEmpty();
    }
  }, 1000);

  // ------------------------------------------------------------ boot
  var saved = store.load(10 * 60 * 1000);
  if (saved && Array.isArray(saved.queue)) {
    saved.queue.forEach(function (q) {
      state.queue.push({ viewer: TikLive.viewerFrom(q.name), wish: q.wish || '', badge: q.badge || '', joinedAt: Date.now() });
    });
    state.granted = saved.granted || 0;
    state.niceList = saved.niceList || [];
    state.sleighRides = saved.sleighRides || 0;
  }
  updateQuickMode();
  render();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'I wish for a puppy!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'I wish for a bike!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'I wish for snow on Christmas!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 10 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Luna', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, queueLength: state.queue.length,
        queue: state.queue.map(function (c) { return { name: c.viewer.name, wish: c.wish, badge: c.badge }; }),
        currentChild: state.current ? { name: state.current.viewer.name, wish: state.current.wish, present: state.current.present } : null,
        wishesGranted: state.granted, niceList: state.niceList.slice(),
        niceListCount: state.niceList.length, sleighRides: state.sleighRides,
        lineSkips: state.lineSkips, quickWishes: state.quickWishes,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, goal: SETTINGS.sessionGoal, goalReached: state.goalReached
      };
    },
    reset: function () {
      state.queue = [];
      state.current = null;
      state.currentSince = 0;
      state.granted = 0;
      state.niceList = [];
      state.niceLikes = {};
      state.sleighRides = 0;
      state.lineSkips = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.goalReached = false;
      state.quickWishes = false;
      state.answerIdx = 0;
      state.sleighRider = null;
      sleighEl.classList.add('hidden');
      goalOverlayEl.classList.add('hidden');
      statusEl.textContent = 'Santa is by the fire, waiting for the first child…';
      store.clear();
      render();
    }
  });
})();
