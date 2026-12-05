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

  // ------------------------------------------------------------ canvas art (presentation only)
  // Detailed Santa's house + sleigh cutscene. Reads state, never changes mechanics.
  var shCanvas = document.getElementById('sh-canvas');
  var sx2 = shCanvas.getContext('2d');
  var SW = shCanvas.width, SH = shCanvas.height;
  var slCanvas = document.getElementById('sh-sleigh-canvas');
  var lx = slCanvas.getContext('2d');
  var shParts = [], shPrev = null, shWaveAt = -9, shLaughAt = -9, shSeatAt = -9;
  function srr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function scirc(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  function sell(c, x, y, rx, ry, col) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 7); c.fill(); }
  function sline(c, x1, y1, x2, y2, col, w) { c.strokeStyle = col; c.lineWidth = w || 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  function spoly(c, pts, col) { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); c.fill(); }
  function sstar(c, x, y, r, col, rot) { c.fillStyle = col; c.beginPath(); for (var i = 0; i < 10; i++) { var a = (rot || 0) + i * Math.PI / 5 - Math.PI / 2, rr3 = i % 2 ? r * 0.45 : r; var px = x + Math.cos(a) * rr3, py = y + Math.sin(a) * rr3; i ? c.lineTo(px, py) : c.moveTo(px, py); } c.closePath(); c.fill(); }
  function sheart(c, x, y, s, col) { c.fillStyle = col; c.beginPath(); c.moveTo(x, y + s * 0.9); c.bezierCurveTo(x - s * 1.4, y, x - s * 0.7, y - s * 1.1, x, y - s * 0.35); c.bezierCurveTo(x + s * 0.7, y - s * 1.1, x + s * 1.4, y, x, y + s * 0.9); c.fill(); }
  function hashName(n) { var h = 0; n = String(n || 'kid'); for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0; return h; }
  var KID_SKINS = ['#f7c59a', '#c68642', '#8d5524', '#f2b183', '#a9713f'];
  var KID_HAIR = ['#3b2314', '#111827', '#92400e', '#d97706', '#6b21a8'];
  var KID_COATS = ['#dc2626', '#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed'];
  function shBurst(x, y, n, kinds, cols, spd) {
    for (var i = 0; i < n && shParts.length < 320; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * (spd || 3);
      shParts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: 1, decay: 0.008 + Math.random() * 0.013, kind: kinds[i % kinds.length], c: cols[i % cols.length], s: 7 + Math.random() * 11, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.25 });
    }
  }
  function drawPresent(c, x, y, w, h, col, ribbon) {
    c.fillStyle = col; srr(c, x - w / 2, y - h, w, h, 5); c.fill();
    c.fillStyle = ribbon; c.fillRect(x - 5, y - h, 10, h); c.fillRect(x - w / 2, y - h, w, 9);
    sell(c, x - 11, y - h - 6, 12, 7, ribbon); sell(c, x + 11, y - h - 6, 12, 7, ribbon);
    c.fillStyle = 'rgba(255,255,255,.28)'; c.fillRect(x - w / 2 + 5, y - h + 12, 7, h - 18);
  }
  function drawKidHead(c, x, y, r, h, t, happy) {
    var skin = KID_SKINS[h % KID_SKINS.length], hair = KID_HAIR[(h >> 3) % KID_HAIR.length];
    scirc(c, x, y, r, skin);
    var style = h % 3;
    c.fillStyle = hair;
    if (style === 0) { c.beginPath(); c.arc(x, y - r * 0.18, r, Math.PI * 1.02, Math.PI * 1.98); c.fill(); scirc(c, x - r * 0.95, y - r * 0.55, r * 0.34, hair); scirc(c, x + r * 0.95, y - r * 0.55, r * 0.34, hair); }
    else if (style === 1) { c.beginPath(); c.arc(x, y - r * 0.3, r * 0.96, Math.PI, 7); c.fill(); for (var i = 0; i < 4; i++) scirc(c, x - r * 0.6 + i * r * 0.4, y - r * 0.82, r * 0.3, hair); }
    else { c.beginPath(); c.arc(x, y - r * 0.22, r, Math.PI * 0.95, Math.PI * 2.05); c.fill(); srr(c, x - r * 1.02, y - r * 0.5, r * 0.36, r * 1.25, r * 0.16); c.fill(); srr(c, x + r * 0.66, y - r * 0.5, r * 0.36, r * 1.25, r * 0.16); c.fill(); }
    var blink = ((t + (h % 7)) % 3.6) < 0.12;
    if (blink) { sline(c, x - r * 0.52, y + r * 0.05, x - r * 0.2, y + r * 0.05, '#262626', 3); sline(c, x + r * 0.2, y + r * 0.05, x + r * 0.52, y + r * 0.05, '#262626', 3); }
    else { scirc(c, x - r * 0.36, y + r * 0.02, r * 0.13, '#262626'); scirc(c, x + r * 0.36, y + r * 0.02, r * 0.13, '#262626'); scirc(c, x - r * 0.31, y - r * 0.04, r * 0.045, '#fff'); scirc(c, x + r * 0.41, y - r * 0.04, r * 0.045, '#fff'); }
    sell(c, x - r * 0.62, y + r * 0.38, r * 0.24, r * 0.15, 'rgba(244,114,182,.65)');
    sell(c, x + r * 0.62, y + r * 0.38, r * 0.24, r * 0.15, 'rgba(244,114,182,.65)');
    c.strokeStyle = '#9a3412'; c.lineWidth = 3; c.beginPath();
    if (happy) c.arc(x, y + r * 0.3, r * 0.34, 0.2, Math.PI - 0.2); else c.arc(x, y + r * 0.42, r * 0.22, 0.35, Math.PI - 0.35);
    c.stroke();
    scirc(c, x, y + r * 0.24, r * 0.07, 'rgba(154,52,18,.55)');
  }
  function drawStandingKid(x, baseY, name, t, idx) {
    var h = hashName(name), coat = KID_COATS[h % KID_COATS.length];
    var sway = Math.sin(t * 2.2 + idx * 1.4) * 4;
    sell(sx2, x, baseY + 6, 40, 9, 'rgba(0,0,0,.3)');
    sline(sx2, x - 13, baseY - 58, x - 16, baseY - 6, '#374151', 15);
    sline(sx2, x + 13, baseY - 58, x + 17, baseY - 6, '#1f2937', 15);
    sell(sx2, x - 19, baseY - 3, 14, 7, '#111827'); sell(sx2, x + 20, baseY - 3, 14, 7, '#111827');
    var g = sx2.createLinearGradient(0, baseY - 140, 0, baseY - 52); g.addColorStop(0, coat); g.addColorStop(1, 'rgba(0,0,0,.4)');
    sx2.fillStyle = g; sx2.beginPath(); sx2.moveTo(x - 31, baseY - 52); sx2.lineTo(x - 25 + sway * 0.4, baseY - 132); sx2.quadraticCurveTo(x + sway * 0.4, baseY - 144, x + 25 + sway * 0.4, baseY - 132); sx2.lineTo(x + 31, baseY - 52); sx2.quadraticCurveTo(x, baseY - 42, x - 31, baseY - 52); sx2.fill();
    sx2.fillStyle = 'rgba(255,255,255,.85)'; sx2.fillRect(x - 4 + sway * 0.4, baseY - 134, 8, 78);
    sstar(sx2, x + sway * 0.4, baseY - 96, 11, '#fef08a', 0);
    // arms holding wish letter
    sline(sx2, x - 26, baseY - 122, x - 12, baseY - 88, coat, 14);
    sline(sx2, x + 26, baseY - 122, x + 13, baseY - 88, coat, 14);
    sx2.save(); sx2.translate(x, baseY - 92); sx2.rotate(Math.sin(t * 2.2 + idx) * 0.08);
    sx2.fillStyle = '#fffbeb'; srr(sx2, -25, -17, 50, 34, 4); sx2.fill();
    sx2.strokeStyle = '#d6a05a'; sx2.lineWidth = 2.5; sx2.beginPath(); sx2.moveTo(-25, -17); sx2.lineTo(0, 3); sx2.lineTo(25, -17); sx2.stroke();
    sheart(sx2, 0, 7, 7, '#e11d48'); sx2.restore();
    scirc(sx2, x - 13, baseY - 88, 8, KID_SKINS[h % KID_SKINS.length]); scirc(sx2, x + 14, baseY - 88, 8, KID_SKINS[h % KID_SKINS.length]);
    // scarf + head
    sx2.fillStyle = h % 2 ? '#f59e0b' : '#38bdf8'; srr(sx2, x - 24 + sway * 0.5, baseY - 150, 48, 17, 8); sx2.fill();
    sx2.fillRect(x + 8 + sway * 0.5, baseY - 138, 15, 34);
    drawKidHead(sx2, x + sway * 0.6, baseY - 176, 27, h, t, false);
    // name tag
    sx2.font = '900 19px system-ui'; var label = String(name || '').slice(0, 10);
    var tw = Math.max(52, sx2.measureText(label).width + 22);
    sx2.fillStyle = 'rgba(30,8,8,.85)'; srr(sx2, x - tw / 2, baseY - 232, tw, 30, 15); sx2.fill();
    sx2.strokeStyle = 'rgba(253,230,138,.8)'; sx2.lineWidth = 2; srr(sx2, x - tw / 2, baseY - 232, tw, 30, 15); sx2.stroke();
    sx2.fillStyle = '#fff'; sx2.textAlign = 'center'; sx2.fillText(label, x, baseY - 210);
  }
  function drawSantaHead(c, x, y, s, t, laugh) {
    c.save(); c.translate(x, y); c.scale(s, s);
    // beard (layered)
    c.fillStyle = '#f8fafc'; c.beginPath(); c.moveTo(-52, -18); c.quadraticCurveTo(-58, 62, -22, 104); c.quadraticCurveTo(0, 126, 22, 104); c.quadraticCurveTo(58, 62, 52, -18); c.quadraticCurveTo(0, 8, -52, -18); c.fill();
    c.strokeStyle = 'rgba(148,163,184,.55)'; c.lineWidth = 3;
    for (var i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(i * 17, 26); c.quadraticCurveTo(i * 21, 66, i * 12, 100 - Math.abs(i) * 9); c.stroke(); }
    scirc(c, 0, -26, 46, '#f7c59a');
    sell(c, -30, -8, 13, 9, 'rgba(244,114,182,.7)'); sell(c, 30, -8, 13, 9, 'rgba(244,114,182,.7)');
    // moustache
    sell(c, -19, 8, 22, 11, '#f8fafc'); sell(c, 19, 8, 22, 11, '#f8fafc');
    if (laugh) { sell(c, 0, 22, 15, 12, '#7f1d1d'); sell(c, 0, 27, 9, 6, '#f472b6'); }
    else { c.strokeStyle = '#9a3412'; c.lineWidth = 4; c.beginPath(); c.arc(0, 8, 17, 0.35, Math.PI - 0.35); c.stroke(); }
    scirc(c, 0, -6, 10, '#e8956d'); scirc(c, -3, -10, 3.5, 'rgba(255,255,255,.7)');
    var blink = (t % 3.8) < 0.12;
    if (blink) { sline(c, -30, -34, -12, -34, '#262626', 4); sline(c, 12, -34, 30, -34, '#262626', 4); }
    else { scirc(c, -21, -34, 5, '#262626'); scirc(c, 21, -34, 5, '#262626'); scirc(c, -19, -36, 1.8, '#fff'); scirc(c, 23, -36, 1.8, '#fff'); }
    // brows + glasses
    sline(c, -34, -50, -9, -54, '#f8fafc', 8); sline(c, 34, -50, 9, -54, '#f8fafc', 8);
    c.strokeStyle = '#b45309'; c.lineWidth = 3.5;
    c.beginPath(); c.arc(-21, -33, 16, 0, 7); c.stroke(); c.beginPath(); c.arc(21, -33, 16, 0, 7); c.stroke();
    sline(c, -5, -35, 5, -35, '#b45309', 3.5);
    // hat flopped to the side
    c.fillStyle = '#dc2626'; c.beginPath(); c.moveTo(-48, -58); c.quadraticCurveTo(-30, -116, 22, -118); c.quadraticCurveTo(74, -116, 78, -66); c.quadraticCurveTo(52, -84, 40, -58); c.closePath(); c.fill();
    c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.moveTo(18, -118); c.quadraticCurveTo(74, -116, 78, -66); c.quadraticCurveTo(52, -84, 40, -58); c.quadraticCurveTo(34, -92, 18, -118); c.fill();
    c.fillStyle = '#f8fafc'; srr(c, -52, -70, 104, 24, 12); c.fill();
    scirc(c, 80, -58, 17, '#f8fafc');
    sstar(c, -8, -92, 10, '#fde047', t * 0.6);
    c.restore();
  }
  function drawSantaSeated(t) {
    var x = 588, laugh = (t - shLaughAt) < 1.6;
    var breathe = Math.sin(t * 1.7) * 3, shake = laugh ? Math.sin(t * 22) * 3 : 0;
    // armchair: high back, wings, cushion, wooden feet
    sell(sx2, x, 786, 205, 26, 'rgba(0,0,0,.38)');
    var cg = sx2.createLinearGradient(x - 170, 0, x + 170, 0); cg.addColorStop(0, '#14532d'); cg.addColorStop(0.5, '#1d7a44'); cg.addColorStop(1, '#14532d');
    sx2.fillStyle = cg; srr(sx2, x - 168, 252, 336, 470, 58); sx2.fill();
    sx2.strokeStyle = '#b45309'; sx2.lineWidth = 9; srr(sx2, x - 168, 252, 336, 470, 58); sx2.stroke();
    sx2.fillStyle = '#166534'; srr(sx2, x - 138, 284, 276, 380, 44); sx2.fill();
    for (var tu = 0; tu < 12; tu++) scirc(sx2, x - 96 + (tu % 4) * 64, 340 + Math.floor(tu / 4) * 104, 6, 'rgba(251,191,36,.75)');
    sstar(sx2, x, 292, 17, '#fbbf24', 0);
    // legs + boots (seated, knees apart)
    sline(sx2, x - 58, 668, x - 104, 742, '#b91c1c', 52); sline(sx2, x + 62, 668, x + 112, 742, '#b91c1c', 52);
    sx2.fillStyle = '#f8fafc'; srr(sx2, x - 132, 726, 58, 24, 10); sx2.fill(); srr(sx2, x + 78, 726, 58, 24, 10); sx2.fill();
    sx2.fillStyle = '#1f2937'; srr(sx2, x - 140, 744, 76, 34, 13); sx2.fill(); srr(sx2, x + 70, 744, 76, 34, 13); sx2.fill();
    sell(sx2, x - 132, 754, 13, 6, 'rgba(255,255,255,.5)'); sell(sx2, x + 78, 754, 13, 6, 'rgba(255,255,255,.5)');
    // belly suit
    var bg = sx2.createRadialGradient(x - 30, 520, 40, x, 580, 210); bg.addColorStop(0, '#ef4444'); bg.addColorStop(1, '#991b1b');
    sx2.fillStyle = bg; sx2.beginPath(); sx2.ellipse(x + shake, 572 + breathe * 0.4, 128, 142, 0, 0, 7); sx2.fill();
    sx2.fillStyle = '#f8fafc'; sx2.fillRect(x - 13 + shake, 452, 26, 238);
    sx2.fillStyle = '#111827'; sx2.fillRect(x - 116, 618, 232, 42);
    sx2.strokeStyle = '#fbbf24'; sx2.lineWidth = 9; srr(sx2, x - 34, 612, 68, 54, 10); sx2.stroke();
    scirc(sx2, x + shake, 512, 9, '#fbbf24'); scirc(sx2, x + shake, 562, 9, '#fbbf24');
    // left arm around lap / holding list scroll
    sline(sx2, x - 108, 500, x - 158, 606, '#b91c1c', 46);
    sx2.fillStyle = '#f8fafc'; srr(sx2, x - 182, 590, 52, 30, 13); sx2.fill();
    scirc(sx2, x - 160, 630, 19, '#f7c59a');
    sx2.save(); sx2.translate(x - 176, 668); sx2.rotate(0.16);
    sx2.fillStyle = '#fffbeb'; srr(sx2, -34, -58, 68, 116, 8); sx2.fill();
    sx2.strokeStyle = '#d6a05a'; sx2.lineWidth = 3; srr(sx2, -34, -58, 68, 116, 8); sx2.stroke();
    sx2.fillStyle = '#b91c1c'; sx2.font = '900 17px system-ui'; sx2.textAlign = 'center'; sx2.fillText('NICE', 0, -34);
    for (var ln = 0; ln < 5; ln++) { sx2.fillStyle = ln % 2 ? '#cbd5e1' : '#94a3b8'; sx2.fillRect(-24, -20 + ln * 16, 48 - (ln % 3) * 9, 6); }
    sell(sx2, 0, -62, 36, 10, '#fde68a'); sell(sx2, 0, 60, 36, 10, '#fde68a');
    sx2.restore();
    // right arm: waving (recent join / periodic) or resting toward child
    var waving = (t - shWaveAt) < 2.2 || (t % 9) < 1.8;
    if (waving) {
      var wv = Math.sin(t * 7) * 22;
      sline(sx2, x + 108, 500, x + 168, 404, '#b91c1c', 46);
      sx2.fillStyle = '#f8fafc'; srr(sx2, x + 140, 382, 54, 30, 13); sx2.fill();
      scirc(sx2, x + 172 + wv, 366, 20, '#f7c59a');
      for (var fg = -1; fg <= 1; fg++) sline(sx2, x + 172 + wv + fg * 11, 352, x + 172 + wv + fg * 15, 326, '#f7c59a', 8);
    } else {
      sline(sx2, x + 108, 500, x + 150, 612, '#b91c1c', 46);
      sx2.fillStyle = '#f8fafc'; srr(sx2, x + 126, 596, 52, 30, 13); sx2.fill();
      scirc(sx2, x + 156, 636, 19, '#f7c59a');
    }
    drawSantaHead(sx2, x + shake, 386 + breathe, 1.22, t, laugh);
    // chair arms in front
    sx2.fillStyle = '#14532d'; srr(sx2, x - 196, 598, 62, 150, 26); sx2.fill(); srr(sx2, x + 134, 598, 62, 150, 26); sx2.fill();
    sell(sx2, x - 165, 602, 34, 18, '#1d7a44'); sell(sx2, x + 165, 602, 34, 18, '#1d7a44');
  }
  function drawLapChild(t) {
    var c = state.current; if (!c) return;
    var h = hashName(c.viewer.name), coat = KID_COATS[h % KID_COATS.length];
    var pop = Math.min(1, (t - shSeatAt) / 0.45), bounce = Math.abs(Math.sin(t * 3.4)) * 7 * pop;
    var x = 700, y = 664 - bounce;
    // dangling legs swinging
    var swing = Math.sin(t * 3.4) * 17;
    sline(sx2, x - 16, y + 42, x - 26 + swing, y + 112, '#374151', 17);
    sline(sx2, x + 20, y + 42, x + 30 - swing, y + 112, '#1f2937', 17);
    sell(sx2, x - 29 + swing, y + 116, 15, 8, '#111827'); sell(sx2, x + 33 - swing, y + 116, 15, 8, '#111827');
    var g = sx2.createLinearGradient(0, y - 66, 0, y + 52); g.addColorStop(0, coat); g.addColorStop(1, 'rgba(0,0,0,.4)');
    sx2.fillStyle = g; sx2.beginPath(); sx2.moveTo(x - 38, y + 50); sx2.lineTo(x - 31, y - 58); sx2.quadraticCurveTo(x, y - 72, x + 31, y - 58); sx2.lineTo(x + 38, y + 50); sx2.quadraticCurveTo(x, y + 62, x - 38, y + 50); sx2.fill();
    sstar(sx2, x, y - 6, 14, '#fef08a', 0);
    // arms up excited / holding letter
    var up = (t % 5) < 1.6;
    if (up) { sline(sx2, x - 30, y - 44, x - 62, y - 96, coat, 15); sline(sx2, x + 30, y - 44, x + 62, y - 96, coat, 15); scirc(sx2, x - 64, y - 100, 10, KID_SKINS[h % 5]); scirc(sx2, x + 64, y - 100, 10, KID_SKINS[h % 5]); }
    else { sline(sx2, x - 30, y - 44, x - 14, y + 6, coat, 15); sline(sx2, x + 30, y - 44, x + 15, y + 6, coat, 15);
      sx2.fillStyle = '#fffbeb'; srr(sx2, x - 28, y - 8, 56, 38, 5); sx2.fill(); sheart(sx2, x, y + 14, 8, '#e11d48'); }
    sx2.fillStyle = h % 2 ? '#f59e0b' : '#38bdf8'; srr(sx2, x - 27, y - 76, 54, 18, 9); sx2.fill();
    drawKidHead(sx2, x, y - 108, 34, h, t, true);
    // name bubble
    sx2.font = '900 23px system-ui'; var label = String(c.viewer.name || '').slice(0, 12);
    var tw = Math.max(70, sx2.measureText(label).width + 30);
    sx2.fillStyle = 'rgba(255,251,235,.96)'; srr(sx2, x - tw / 2, y - 196, tw, 40, 20); sx2.fill();
    spoly(sx2, [[x - 10, y - 158], [x + 12, y - 158], [x, y - 138]], 'rgba(255,251,235,.96)');
    sx2.fillStyle = '#7c2d12'; sx2.textAlign = 'center'; sx2.fillText(label, x, y - 168);
  }
  function drawElf(x, baseY, t) {
    var bob = Math.abs(Math.sin(t * 3)) * 6, y = baseY - bob;
    sell(sx2, x, baseY + 6, 38, 9, 'rgba(0,0,0,.3)');
    sline(sx2, x - 12, y - 54, x - 15, y - 8, '#166534', 15); sline(sx2, x + 12, y - 54, x + 16, y - 8, '#14532d', 15);
    // curled shoes with bells
    sx2.strokeStyle = '#b91c1c'; sx2.lineWidth = 11; sx2.beginPath(); sx2.moveTo(x - 15, y - 6); sx2.quadraticCurveTo(x - 36, y - 4, x - 34, y - 22); sx2.stroke();
    sx2.beginPath(); sx2.moveTo(x + 16, y - 6); sx2.quadraticCurveTo(x + 37, y - 4, x + 35, y - 22); sx2.stroke();
    scirc(sx2, x - 34, y - 26, 6, '#fbbf24'); scirc(sx2, x + 35, y - 26, 6, '#fbbf24');
    sx2.fillStyle = '#16a34a'; sx2.beginPath(); sx2.moveTo(x - 30, y - 50); sx2.lineTo(x - 24, y - 126); sx2.quadraticCurveTo(x, y - 138, x + 24, y - 126); sx2.lineTo(x + 30, y - 50); sx2.quadraticCurveTo(x, y - 40, x - 30, y - 50); sx2.fill();
    sx2.fillStyle = '#111827'; sx2.fillRect(x - 27, y - 76, 54, 15);
    sx2.strokeStyle = '#fbbf24'; sx2.lineWidth = 5; srr(sx2, x - 11, y - 79, 22, 21, 4); sx2.stroke();
    for (var i = 0; i < 5; i++) spoly(sx2, [[x - 28 + i * 14, y - 50], [x - 14 + i * 14, y - 50], [x - 21 + i * 14, y - 32]], i % 2 ? '#dc2626' : '#f8fafc');
    // clipboard + pencil arm
    sline(sx2, x - 24, y - 116, x - 40, y - 82, '#16a34a', 14);
    sx2.save(); sx2.translate(x - 44, y - 96); sx2.rotate(-0.14);
    sx2.fillStyle = '#92400e'; srr(sx2, -24, -34, 48, 68, 6); sx2.fill();
    sx2.fillStyle = '#fffbeb'; srr(sx2, -19, -27, 38, 56, 4); sx2.fill();
    for (var ln = 0; ln < 4; ln++) { sx2.fillStyle = '#94a3b8'; sx2.fillRect(-13, -17 + ln * 13, 26 - ln * 3, 5); }
    sx2.fillStyle = '#fbbf24'; srr(sx2, -10, -40, 20, 12, 4); sx2.fill(); sx2.restore();
    var scrib = Math.sin(t * 9) * 6;
    sline(sx2, x + 24, y - 116, x - 18 + scrib, y - 104, '#16a34a', 14);
    sline(sx2, x - 18 + scrib, y - 104, x - 30 + scrib, y - 122, '#f59e0b', 6);
    scirc(sx2, x - 18 + scrib, y - 104, 8, '#f7c59a');
    // head, pointy ears, hat
    spoly(sx2, [[x - 24, y - 158], [x - 52, y - 176], [x - 20, y - 140]], '#f7c59a');
    spoly(sx2, [[x + 24, y - 158], [x + 52, y - 176], [x + 20, y - 140]], '#f7c59a');
    scirc(sx2, x, y - 162, 27, '#f7c59a');
    sx2.fillStyle = '#92400e'; sx2.beginPath(); sx2.arc(x, y - 170, 27, Math.PI * 1.05, Math.PI * 1.95); sx2.fill();
    spoly(sx2, [[x - 30, y - 182], [x + 30, y - 182], [x + 44, y - 246]], '#16a34a');
    sx2.fillStyle = '#dc2626'; srr(sx2, x - 32, y - 192, 64, 17, 8); sx2.fill();
    scirc(sx2, x + 46, y - 250, 10, '#fbbf24');
    var blink = (t % 3.3) < 0.12;
    if (blink) { sline(sx2, x - 15, y - 162, x - 5, y - 162, '#262626', 3); sline(sx2, x + 5, y - 162, x + 15, y - 162, '#262626', 3); }
    else { scirc(sx2, x - 10, y - 162, 4, '#262626'); scirc(sx2, x + 10, y - 162, 4, '#262626'); }
    sell(sx2, x - 17, y - 150, 6.5, 4, 'rgba(244,114,182,.65)'); sell(sx2, x + 17, y - 150, 6.5, 4, 'rgba(244,114,182,.65)');
    sx2.strokeStyle = '#9a3412'; sx2.lineWidth = 3; sx2.beginPath(); sx2.arc(x, y - 152, 9, 0.3, Math.PI - 0.3); sx2.stroke();
  }
  function drawTree(t) {
    var x = 148, base = 792;
    sell(sx2, x, base + 8, 118, 17, 'rgba(0,0,0,.35)');
    sx2.fillStyle = '#78350f'; sx2.fillRect(x - 17, base - 58, 34, 58);
    var tiers = [[150, 128], [238, 104], [322, 82], [400, 60], [470, 40]];
    for (var i = 0; i < tiers.length; i++) {
      var ty = base - 44 - i * 104, hw = tiers[i][1];
      var g = sx2.createLinearGradient(x - hw, 0, x + hw, 0); g.addColorStop(0, '#14532d'); g.addColorStop(0.5, '#22c55e'); g.addColorStop(1, '#14532d');
      sx2.fillStyle = g; sx2.beginPath();
      sx2.moveTo(x, ty - 150); sx2.quadraticCurveTo(x + hw * 0.55, ty - 60, x + hw, ty);
      for (var sc = 4; sc >= 0; sc--) sx2.quadraticCurveTo(x - hw + (sc + 0.5) * hw * 0.4, ty + 22, x - hw + sc * hw * 0.4, ty);
      sx2.quadraticCurveTo(x - hw * 0.55, ty - 60, x, ty - 150); sx2.fill();
      sx2.fillStyle = 'rgba(255,255,255,.85)';
      for (var sn = 0; sn < 5; sn++) sell(sx2, x - hw * 0.7 + sn * hw * 0.35, ty - 16 - (sn % 2) * 26, 17, 7, 'rgba(255,255,255,.8)');
    }
    // ornaments + twinkling lights (deterministic)
    var cols = ['#ef4444', '#f59e0b', '#38bdf8', '#e879f9', '#fde047'];
    for (var o = 0; o < 34; o++) {
      var oy = base - 92 - (o * 53) % 470, spread = 26 + (base - oy) * 0.16;
      var ox = x + (((o * 97) % 200) / 100 - 1) * spread;
      var tw = 0.55 + 0.45 * Math.sin(t * 3.4 + o * 1.7);
      sx2.save(); sx2.globalAlpha = tw; scirc(sx2, ox, oy, o % 3 ? 7 : 9, cols[o % 5]);
      scirc(sx2, ox - 2.5, oy - 2.5, 2.4, 'rgba(255,255,255,.9)'); sx2.restore();
    }
    // garland swags
    sx2.strokeStyle = 'rgba(251,191,36,.85)'; sx2.lineWidth = 4;
    for (var gs = 0; gs < 3; gs++) { sx2.beginPath(); sx2.moveTo(x - 96 + gs * 22, base - 150 - gs * 128); sx2.quadraticCurveTo(x, base - 104 - gs * 128, x + 96 - gs * 22, base - 150 - gs * 128); sx2.stroke(); }
    var starY = base - 44 - 4 * 104 - 158;
    var sg = sx2.createRadialGradient(x, starY, 4, x, starY, 74); sg.addColorStop(0, 'rgba(253,224,71,.85)'); sg.addColorStop(1, 'rgba(253,224,71,0)');
    sx2.fillStyle = sg; sx2.fillRect(x - 78, starY - 78, 156, 156);
    sstar(sx2, x, starY, 30, '#fde047', Math.sin(t * 1.6) * 0.16);
    drawPresent(sx2, x - 86, base + 4, 62, 50, '#2563eb', '#fde047');
    drawPresent(sx2, x + 82, base + 4, 56, 44, '#db2777', '#fff');
    drawPresent(sx2, x + 30, base + 6, 46, 36, '#059669', '#fde047');
  }
  function drawWindow(t) {
    var x = 382, y = 104, w = 196, h = 308;
    sx2.fillStyle = '#5b3413'; srr(sx2, x - w / 2 - 14, y - 14, w + 28, h + 28, 26); sx2.fill();
    sx2.save(); srr(sx2, x - w / 2, y, w, h, 20); sx2.clip();
    var g = sx2.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#0b1e42'); g.addColorStop(0.65, '#1e4a7a'); g.addColorStop(1, '#7fa8c9');
    sx2.fillStyle = g; sx2.fillRect(x - w / 2, y, w, h);
    for (var st = 0; st < 26; st++) { var stx = x - w / 2 + (st * 67) % w, sty = y + (st * 41) % 190; sx2.save(); sx2.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.8 + st)); scirc(sx2, stx, sty, 2.4, '#fff'); sx2.restore(); }
    scirc(sx2, x + 56, y + 62, 30, '#fef9c3'); scirc(sx2, x + 44, y + 52, 7, 'rgba(217,180,90,.5)'); scirc(sx2, x + 66, y + 74, 5, 'rgba(217,180,90,.5)');
    // snowy hills + pines
    sx2.fillStyle = '#e8f2fb'; sx2.beginPath(); sx2.moveTo(x - w / 2, y + h); sx2.quadraticCurveTo(x - 40, y + h - 92, x + 30, y + h - 52); sx2.quadraticCurveTo(x + 80, y + h - 84, x + w / 2, y + h - 40); sx2.lineTo(x + w / 2, y + h); sx2.closePath(); sx2.fill();
    for (var pn = 0; pn < 4; pn++) { var px3 = x - 74 + pn * 48, py3 = y + h - 46 - (pn % 2) * 22;
      spoly(sx2, [[px3 - 17, py3], [px3 + 17, py3], [px3, py3 - 56]], '#14532d');
      spoly(sx2, [[px3 - 12, py3 - 30], [px3 + 12, py3 - 30], [px3, py3 - 70]], '#166534');
      sell(sx2, px3, py3 - 58, 10, 4, '#fff'); }
    // falling snow
    for (var sn2 = 0; sn2 < 34; sn2++) {
      var fx = x - w / 2 + ((sn2 * 59 + t * (14 + sn2 % 5 * 5)) % w);
      var fy = y + ((sn2 * 83 + t * (34 + sn2 % 4 * 13)) % h);
      scirc(sx2, fx, fy, 2.6 + (sn2 % 3), 'rgba(255,255,255,.9)');
    }
    sx2.restore();
    sx2.strokeStyle = '#5b3413'; sx2.lineWidth = 10;
    sline(sx2, x, y, x, y + h, '#5b3413', 10); sline(sx2, x - w / 2, y + h / 2, x + w / 2, y + h / 2, '#5b3413', 10);
    // curtains + valance
    [-1, 1].forEach(function (side) {
      var cx3 = x + side * (w / 2 + 6);
      var cg2 = sx2.createLinearGradient(cx3 - 34, 0, cx3 + 34, 0); cg2.addColorStop(0, '#7f1d2d'); cg2.addColorStop(0.5, '#dc2645'); cg2.addColorStop(1, '#7f1d2d');
      sx2.fillStyle = cg2; sx2.beginPath(); sx2.moveTo(cx3 - side * 8, y - 22); sx2.quadraticCurveTo(cx3 + side * 40, y + 130, cx3 + side * 16, y + h + 26);
      sx2.lineTo(cx3 - side * 30, y + h + 26); sx2.quadraticCurveTo(cx3 - side * 12, y + 130, cx3 - side * 34, y - 22); sx2.closePath(); sx2.fill();
      sline(sx2, cx3 + side * 14, y + 196, cx3 - side * 16, y + 216, '#fbbf24', 7);
    });
    for (var sc2 = 0; sc2 < 5; sc2++) { sx2.fillStyle = sc2 % 2 ? '#991b2e' : '#b91c3a'; sx2.beginPath(); sx2.arc(x - 88 + sc2 * 44, y - 26, 27, 0, Math.PI); sx2.fill(); }
    // sill candle
    sx2.fillStyle = '#92400e'; srr(sx2, x - w / 2 - 22, y + h + 12, w + 44, 16, 7); sx2.fill();
    sx2.fillStyle = '#fffbeb'; srr(sx2, x - 66, y + h - 30, 17, 42, 5); sx2.fill();
    var fl = Math.sin(t * 11) * 3;
    sell(sx2, x - 57 + fl * 0.4, y + h - 44, 7, 13, '#f59e0b'); sell(sx2, x - 57 + fl * 0.4, y + h - 40, 3.5, 7, '#fef08a');
  }
  function drawFireplace(t) {
    var x = 906, base = 792;
    sell(sx2, x, base + 8, 128, 16, 'rgba(0,0,0,.35)');
    // brick chimney breast
    sx2.fillStyle = '#7c3f2a'; srr(sx2, x - 116, 330, 232, base - 330, 14); sx2.fill();
    for (var row = 0; row < 15; row++) for (var col = 0; col < 4; col++) {
      var bx3 = x - 108 + col * 56 + (row % 2) * 26, by3 = 340 + row * 30;
      if (bx3 > x + 92) continue;
      sx2.fillStyle = (row + col) % 3 ? '#96503a' : '#a85f42'; srr(sx2, bx3, by3, 50, 24, 5); sx2.fill();
    }
    // firebox arch
    sx2.fillStyle = '#1c0f0a'; sx2.beginPath(); sx2.moveTo(x - 76, base); sx2.lineTo(x - 76, 596); sx2.quadraticCurveTo(x, 516, x + 76, 596); sx2.lineTo(x + 76, base); sx2.closePath(); sx2.fill();
    var glow = sx2.createRadialGradient(x, 700, 16, x, 700, 230); glow.addColorStop(0, 'rgba(251,146,60,.55)'); glow.addColorStop(1, 'rgba(251,146,60,0)');
    sx2.fillStyle = glow; sx2.fillRect(x - 240, 470, 480, 420);
    // logs
    sline(sx2, x - 56, base - 22, x + 44, base - 44, '#5b3413', 21);
    sline(sx2, x + 56, base - 20, x - 40, base - 48, '#6d421c', 19);
    scirc(sx2, x - 58, base - 22, 11, '#d6a05a'); scirc(sx2, x + 58, base - 20, 10, '#d6a05a');
    // flames (layered, flickering)
    for (var fl2 = 0; fl2 < 5; fl2++) {
      var fx3 = x - 44 + fl2 * 22, fh = 92 + Math.sin(t * 9 + fl2 * 2.2) * 26 + (fl2 === 2 ? 42 : 0);
      sx2.fillStyle = fl2 % 2 ? 'rgba(249,115,22,.92)' : 'rgba(220,38,38,.9)';
      sx2.beginPath(); sx2.moveTo(fx3 - 17, base - 34); sx2.quadraticCurveTo(fx3 - 14, base - 34 - fh * 0.55, fx3 + Math.sin(t * 7 + fl2) * 7, base - 34 - fh);
      sx2.quadraticCurveTo(fx3 + 15, base - 34 - fh * 0.5, fx3 + 17, base - 34); sx2.closePath(); sx2.fill();
      sx2.fillStyle = 'rgba(253,224,71,.95)';
      sx2.beginPath(); sx2.moveTo(fx3 - 8, base - 34); sx2.quadraticCurveTo(fx3, base - 34 - fh * 0.62, fx3 + 8, base - 34); sx2.closePath(); sx2.fill();
    }
    if (Math.random() < 0.35) shParts.push({ x: x + (Math.random() - 0.5) * 80, y: base - 60, vx: (Math.random() - 0.5) * 0.6, vy: -1.4 - Math.random(), life: 1, decay: 0.014, kind: 'ember', c: '#fbbf24', s: 3 + Math.random() * 4, rot: 0, vr: 0 });
    // mantel + garland + stockings + nutcracker + candles
    sx2.fillStyle = '#5b3413'; srr(sx2, x - 134, 452, 268, 30, 10); sx2.fill();
    sx2.fillStyle = '#7a4a1f'; srr(sx2, x - 134, 452, 268, 10, 5); sx2.fill();
    sx2.strokeStyle = '#166534'; sx2.lineWidth = 13; sx2.beginPath(); sx2.moveTo(x - 128, 492); sx2.quadraticCurveTo(x, 548, x + 128, 492); sx2.stroke();
    for (var gb = 0; gb < 9; gb++) { var gu = gb / 8, gx = x - 122 + gu * 244, gy = 494 + Math.sin(gu * Math.PI) * 38;
      scirc(sx2, gx, gy, 7, ['#ef4444', '#f59e0b', '#38bdf8'][gb % 3]); }
    var stockCols = ['#dc2626', '#16a34a', '#2563eb'];
    for (var sk = 0; sk < 3; sk++) {
      var skx = x - 72 + sk * 72, sway3 = Math.sin(t * 1.8 + sk * 2) * 4;
      sx2.save(); sx2.translate(skx, 500); sx2.rotate(sway3 * 0.01);
      sx2.fillStyle = stockCols[sk]; sx2.beginPath(); sx2.moveTo(-17, 0); sx2.lineTo(17, 0); sx2.lineTo(17, 52); sx2.quadraticCurveTo(44, 66, 38, 88); sx2.quadraticCurveTo(30, 106, 2, 98); sx2.lineTo(-17, 84); sx2.closePath(); sx2.fill();
      sx2.fillStyle = '#f8fafc'; srr(sx2, -19, -8, 38, 17, 7); sx2.fill();
      sstar(sx2, 0, 40, 10, '#fef08a', 0); sx2.restore();
    }
    // nutcracker on mantel
    var nx = x - 92, ny = 452;
    sx2.fillStyle = '#111827'; srr(sx2, nx - 15, ny - 118, 30, 34, 5); sx2.fill(); scirc(sx2, nx, ny - 100, 8, '#fbbf24');
    scirc(sx2, nx, ny - 72, 16, '#f7c59a'); sx2.fillStyle = '#f8fafc'; srr(sx2, nx - 12, ny - 62, 24, 26, 6); sx2.fill();
    scirc(sx2, nx - 6, ny - 76, 3, '#111'); scirc(sx2, nx + 6, ny - 76, 3, '#111');
    sx2.fillStyle = '#dc2626'; srr(sx2, nx - 17, ny - 48, 34, 48, 6); sx2.fill();
    sx2.fillStyle = '#fbbf24'; sx2.fillRect(nx - 17, ny - 30, 34, 7);
    for (var cd = 0; cd < 2; cd++) {
      var cdx = x + 62 + cd * 42;
      sx2.fillStyle = '#fffbeb'; srr(sx2, cdx - 8, 404, 16, 48, 5); sx2.fill();
      sell(sx2, cdx + Math.sin(t * 10 + cd * 3) * 2, 390, 6.5, 12, '#f59e0b'); sell(sx2, cdx, 394, 3, 6.5, '#fef08a');
      sx2.fillStyle = '#b45309'; srr(sx2, cdx - 14, 446, 28, 8, 4); sx2.fill();
    }
    drawPresent(sx2, x - 104, base + 4, 54, 44, '#7c3aed', '#fde047');
  }
  function shFrame(nowMs) {
    var t = nowMs / 1000;
    var snap = { q: state.queue.length, cur: state.current ? state.current.viewer.name : '', granted: state.granted, nice: state.niceList.length, gifts: state.totalGifts, skips: state.lineSkips, likes: state.totalLikes };
    if (shPrev) {
      if (snap.q > shPrev.q) { shWaveAt = t; shBurst(250, 640, 16, ['star', 'heart'], ['#fde047', '#f9a8d4'], 2.6); }
      if (snap.cur !== shPrev.cur && snap.cur) { shSeatAt = t; shWaveAt = t; shBurst(700, 560, 24, ['heart', 'star'], ['#f472b6', '#fde047', '#7dd3fc'], 3); }
      if (snap.granted > shPrev.granted) { shLaughAt = t; shBurst(620, 520, 64, ['confetti', 'star', 'heart'], ['#fde047', '#f472b6', '#38bdf8', '#4ade80'], 4.6); }
      if (snap.nice > shPrev.nice) shBurst(588, 330, 20, ['heart'], ['#f472b6', '#fda4af'], 2.6);
      if (snap.skips > shPrev.skips) shBurst(180, 620, 30, ['star'], ['#fde047', '#fff7d6'], 3.4);
      if (snap.gifts > shPrev.gifts) shBurst(880, 700, 16, ['star', 'heart'], ['#fde047', '#f9a8d4'], 2.8);
      if (snap.likes > shPrev.likes && Math.random() < 0.6) shBurst(430 + Math.random() * 320, 760, 5, ['heart'], ['#f9a8d4'], 1.7);
    }
    shPrev = snap;
    if (Math.random() < 0.12) shParts.push({ x: 90 + Math.random() * 850, y: 850, vx: (Math.random() - 0.5) * 0.5, vy: -0.7 - Math.random() * 0.7, life: 1, decay: 0.005, kind: 'spark', c: '#fde68a', s: 5 + Math.random() * 6, rot: Math.random() * 7, vr: 0.04 });

    // wall: warm planks + wainscot
    var wg = sx2.createLinearGradient(0, 0, 0, SH); wg.addColorStop(0, '#6d3423'); wg.addColorStop(0.72, '#5b2a1e'); wg.addColorStop(1, '#3d1a12');
    sx2.fillStyle = wg; sx2.fillRect(0, 0, SW, SH);
    sx2.strokeStyle = 'rgba(0,0,0,.22)'; sx2.lineWidth = 3;
    for (var pl = 0; pl < 12; pl++) { sx2.beginPath(); sx2.moveTo(pl * 94, 0); sx2.lineTo(pl * 94, 712); sx2.stroke(); }
    sx2.fillStyle = 'rgba(255,214,140,.07)'; sx2.fillRect(0, 0, SW, 120);
    sx2.fillStyle = '#4a2115'; sx2.fillRect(0, 700, SW, 16);
    // floor planks in perspective
    sx2.fillStyle = '#7a4a26'; sx2.fillRect(0, 716, SW, SH - 716);
    for (var fp = 0; fp < 9; fp++) { sx2.strokeStyle = 'rgba(60,32,12,.55)'; sx2.lineWidth = 4; sx2.beginPath(); sx2.moveTo(516 + (fp - 4) * 92, 716); sx2.lineTo(516 + (fp - 4) * 190, SH); sx2.stroke(); }
    for (var fh2 = 0; fh2 < 4; fh2++) { sx2.strokeStyle = 'rgba(60,32,12,.4)'; sx2.beginPath(); sx2.moveTo(0, 748 + fh2 * 44); sx2.lineTo(SW, 748 + fh2 * 44); sx2.stroke(); }
    // rug
    sell(sx2, 540, 828, 400, 66, '#7f1d2d'); sell(sx2, 540, 828, 368, 56, '#991b2e'); sell(sx2, 540, 828, 300, 42, '#b91c3a');
    sx2.strokeStyle = 'rgba(251,191,36,.8)'; sx2.lineWidth = 4; sx2.beginPath(); sx2.ellipse(540, 828, 334, 49, 0, 0, 7); sx2.stroke();
    for (var rd = 0; rd < 11; rd++) sstar(sx2, 252 + rd * 58, 828 + Math.sin(rd * 2.4) * 20, 8, 'rgba(253,230,138,.75)', rd);
    // garland + string lights across the top
    for (var sw2 = 0; sw2 < 3; sw2++) {
      var gx0 = sw2 * 352 - 10;
      sx2.strokeStyle = '#166534'; sx2.lineWidth = 12; sx2.beginPath(); sx2.moveTo(gx0, 18); sx2.quadraticCurveTo(gx0 + 176, 104, gx0 + 352, 18); sx2.stroke();
      for (var lb = 0; lb < 9; lb++) {
        var u2 = (lb + 0.5) / 9, lx2 = gx0 + u2 * 352, ly2 = 18 + 2 * u2 * (1 - u2) * 86 + 12;
        var lit2 = ((Math.floor(t * 2.2) + lb + sw2) % 2 === 0);
        scirc(sx2, lx2, ly2, 8, lit2 ? ['#fde047', '#f472b6', '#38bdf8', '#4ade80'][lb % 4] : '#78716c');
        if (lit2) { var lg2 = sx2.createRadialGradient(lx2, ly2, 2, lx2, ly2, 34); lg2.addColorStop(0, 'rgba(254,240,138,.6)'); lg2.addColorStop(1, 'rgba(254,240,138,0)'); sx2.fillStyle = lg2; sx2.fillRect(lx2 - 36, ly2 - 36, 72, 72); }
      }
      spoly(sx2, [[gx0 + 176 - 20, 66], [gx0 + 176 + 20, 66], [gx0 + 176, 96]], '#dc2626');
      scirc(sx2, gx0 + 176, 64, 9, '#b91c1c');
    }
    // wall clock + wreath + framed picture
    scirc(sx2, 742, 176, 52, '#5b3413'); scirc(sx2, 742, 176, 44, '#fffbeb');
    for (var ck = 0; ck < 12; ck++) { var ca = ck * Math.PI / 6; scirc(sx2, 742 + Math.sin(ca) * 35, 176 - Math.cos(ca) * 35, 3, '#92400e'); }
    sline(sx2, 742, 176, 742 + Math.sin(t * 0.5) * 26, 176 - Math.cos(t * 0.5) * 26, '#111827', 5);
    sline(sx2, 742, 176, 742 + Math.sin(t * 0.08 + 2) * 19, 176 - Math.cos(t * 0.08 + 2) * 19, '#111827', 7);
    scirc(sx2, 742, 176, 5, '#b91c1c');
    sx2.strokeStyle = '#166534'; sx2.lineWidth = 22; sx2.beginPath(); sx2.arc(540, 168, 44, 0, 7); sx2.stroke();
    for (var wr = 0; wr < 10; wr++) { var wa = wr * Math.PI / 5; scirc(sx2, 540 + Math.cos(wa) * 44, 168 + Math.sin(wa) * 44, 6, wr % 2 ? '#ef4444' : '#fbbf24'); }
    spoly(sx2, [[522, 214], [558, 214], [540, 244]], '#dc2626'); scirc(sx2, 540, 212, 8, '#b91c1c');
    drawWindow(t);
    drawFireplace(t);
    drawTree(t);
    // teddy by the tree
    var tdx = 292, tdy = 806;
    sell(sx2, tdx, tdy - 26, 30, 34, '#a9713f'); sell(sx2, tdx, tdy - 22, 18, 22, '#e8c39a');
    scirc(sx2, tdx, tdy - 74, 24, '#a9713f'); scirc(sx2, tdx - 20, tdy - 94, 11, '#a9713f'); scirc(sx2, tdx + 20, tdy - 94, 11, '#a9713f');
    scirc(sx2, tdx - 20, tdy - 94, 5.5, '#e8c39a'); scirc(sx2, tdx + 20, tdy - 94, 5.5, '#e8c39a');
    sell(sx2, tdx, tdy - 64, 12, 9, '#e8c39a'); scirc(sx2, tdx, tdy - 68, 4.5, '#3b2314');
    scirc(sx2, tdx - 9, tdy - 80, 3.4, '#111'); scirc(sx2, tdx + 9, tdy - 80, 3.4, '#111');
    sline(sx2, tdx - 26, tdy - 44, tdx - 46, tdy - 18, '#a9713f', 15); sline(sx2, tdx + 26, tdy - 44, tdx + 46, tdy - 18, '#a9713f', 15);
    sell(sx2, tdx - 24, tdy + 2, 16, 10, '#a9713f'); sell(sx2, tdx + 24, tdy + 2, 16, 10, '#a9713f');
    spoly(sx2, [[tdx - 4, tdy - 52], [tdx - 24, tdy - 62], [tdx - 22, tdy - 40]], '#dc2626');
    spoly(sx2, [[tdx + 4, tdy - 52], [tdx + 24, tdy - 62], [tdx + 22, tdy - 40]], '#dc2626');
    drawSantaSeated(t);
    drawLapChild(t);
    if (!state.current) {
      sx2.fillStyle = 'rgba(30,8,8,.82)'; srr(sx2, 618, 560, 252, 58, 18); sx2.fill();
      sx2.strokeStyle = 'rgba(253,230,138,.85)'; sx2.lineWidth = 3; srr(sx2, 618, 560, 252, 58, 18); sx2.stroke();
      sx2.fillStyle = '#fef3c7'; sx2.font = '900 24px system-ui'; sx2.textAlign = 'center';
      sx2.fillText('💬 comment to sit here!', 744, 597);
    }
    // queue children foreground (first 4 drawn; rest counted in the panel)
    var shown = state.queue.slice(0, 4);
    for (var qi = shown.length - 1; qi >= 0; qi--) drawStandingKid(96 + qi * 108, 884, shown[qi].viewer.name, t, qi);
    if (state.queue.length > 4) {
      sx2.fillStyle = 'rgba(30,8,8,.88)'; srr(sx2, 452, 800, 150, 46, 23); sx2.fill();
      sx2.strokeStyle = 'rgba(253,230,138,.85)'; sx2.lineWidth = 3; srr(sx2, 452, 800, 150, 46, 23); sx2.stroke();
      sx2.fillStyle = '#fde68a'; sx2.font = '900 26px system-ui'; sx2.textAlign = 'center';
      sx2.fillText('+' + (state.queue.length - 4) + ' in line', 527, 832);
    }
    drawElf(946, 888, t);
    // warm vignette
    var vg2 = sx2.createRadialGradient(516, 430, 260, 516, 500, 820); vg2.addColorStop(0, 'rgba(255,200,110,.10)'); vg2.addColorStop(1, 'rgba(0,0,0,.42)');
    sx2.fillStyle = vg2; sx2.fillRect(0, 0, SW, SH);
    // particles
    shParts = shParts.filter(function (p) { return p.life > 0; });
    shParts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.kind === 'confetti' ? 0.035 : -0.012; p.life -= p.decay; p.rot += p.vr;
      sx2.save(); sx2.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.kind === 'heart') sheart(sx2, p.x, p.y, p.s * 0.62, p.c);
      else if (p.kind === 'star' || p.kind === 'spark') sstar(sx2, p.x, p.y, p.s * 0.8, p.c, p.rot);
      else if (p.kind === 'ember') scirc(sx2, p.x, p.y, Math.max(0.1, p.s * Math.max(0, p.life)), p.c);
      else { sx2.translate(p.x, p.y); sx2.rotate(p.rot); sx2.fillStyle = p.c; sx2.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      sx2.restore();
    });
    drawSleigh(t);
    requestAnimationFrame(shFrame);
  }

  // ------------------------------------------------------------ sleigh cutscene art
  function drawReindeer(c, x, y, s, t, phase, lead) {
    c.save(); c.translate(x, y); c.scale(s, s);
    var gallop = Math.sin(t * 7 + phase);
    // far legs
    sline(c, -52, 34, -78 + gallop * 26, 92, '#7c4a26', 15);
    sline(c, 52, 34, 84 - gallop * 26, 90, '#7c4a26', 15);
    // tail
    spoly(c, [[-88, -18], [-116, -34], [-104, 2]], '#e8c39a');
    // body
    var g = c.createLinearGradient(0, -52, 0, 52); g.addColorStop(0, '#b07a45'); g.addColorStop(1, '#7c4a26');
    c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, 94, 50, -0.06, 0, 7); c.fill();
    sell(c, -6, 22, 62, 28, 'rgba(232,195,154,.75)');
    // harness strap + bells
    c.strokeStyle = '#b91c1c'; c.lineWidth = 13; c.beginPath(); c.ellipse(46, 0, 26, 50, 0.1, 0, 7); c.stroke();
    for (var bl = 0; bl < 4; bl++) scirc(c, 46 + Math.sin(bl * 1.7 + t * 7 + phase) * 4, -34 + bl * 24, 8, '#fbbf24');
    // neck + head
    sline(c, 74, -26, 118, -78, '#9a683a', 40);
    c.save(); c.translate(132, -92); c.rotate(0.32 + Math.sin(t * 7 + phase) * 0.05);
    sell(c, 0, 0, 42, 27, '#a9713f');
    sell(c, 36, 8, 24, 16, '#c98d5a');
    scirc(c, 56, 4, lead ? 13 : 9, lead ? '#ef4444' : '#5b3413');
    if (lead) { var ng = c.createRadialGradient(56, 4, 2, 56, 4, 44); ng.addColorStop(0, 'rgba(239,68,68,.8)'); ng.addColorStop(1, 'rgba(239,68,68,0)'); c.fillStyle = ng; c.fillRect(8, -44, 96, 96); scirc(c, 52, 0, 4, 'rgba(255,255,255,.85)'); }
    scirc(c, 8, -12, 6, '#1c0f0a'); scirc(c, 10, -14, 2, '#fff');
    c.strokeStyle = '#5b3413'; c.lineWidth = 3.5; c.beginPath(); c.arc(38, 14, 11, 0.3, 2.2); c.stroke();
    sell(c, -22, -24, 17, 9, '#8d5a30'); sell(c, -22, -24, 9, 4.5, '#e8c39a');
    // antlers
    c.strokeStyle = '#d6b48a'; c.lineWidth = 7; c.lineCap = 'round';
    [[-8, -22, -30, -86], [10, -24, 6, -94]].forEach(function (an) {
      c.beginPath(); c.moveTo(an[0], an[1]); c.quadraticCurveTo(an[0] - 12, (an[1] + an[3]) / 2, an[2], an[3]); c.stroke();
      c.lineWidth = 5;
      c.beginPath(); c.moveTo(an[0] - 8, -48); c.lineTo(an[0] - 34, -66); c.stroke();
      c.beginPath(); c.moveTo(an[0] - 12, -66); c.lineTo(an[0] - 38, -78); c.stroke();
      c.beginPath(); c.moveTo(an[2] + 4, an[3] + 14); c.lineTo(an[2] - 16, an[3] - 6); c.stroke();
      c.lineWidth = 7;
    });
    // breath puff
    c.save(); c.globalAlpha = 0.35 + 0.25 * Math.sin(t * 7 + phase);
    sell(c, 84, 16, 17, 10, '#e0f2fe'); sell(c, 104, 10, 12, 8, '#e0f2fe'); c.restore();
    c.restore();
    // near legs galloping
    sline(c, -46, 40, -62 - gallop * 34, 104, '#9a683a', 16);
    sline(c, 58, 40, 96 + gallop * 30, 98, '#9a683a', 16);
    sell(c, -64 - gallop * 34, 108, 12, 7, '#3b2314'); sell(c, 100 + gallop * 30, 102, 12, 7, '#3b2314');
    c.restore();
  }
  function drawSleigh(t) {
    if (sleighEl.classList.contains('hidden')) return;
    var c = lx, W = 1080, H = 1920;
    var g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#060b2e'); g.addColorStop(0.45, '#12265e'); g.addColorStop(0.78, '#1e4a7a'); g.addColorStop(1, '#7fa8c9');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // aurora ribbons
    for (var au = 0; au < 3; au++) {
      c.save(); c.globalAlpha = 0.16 - au * 0.035;
      c.fillStyle = au === 1 ? '#a78bfa' : '#34d399';
      c.beginPath(); c.moveTo(-40, 300 + au * 90);
      for (var ax = 0; ax <= W + 40; ax += 90) c.lineTo(ax, 300 + au * 90 + Math.sin(ax * 0.006 + t * 0.7 + au * 2) * 74);
      for (var ax2 = W + 40; ax2 >= -40; ax2 -= 90) c.lineTo(ax2, 430 + au * 90 + Math.sin(ax2 * 0.006 + t * 0.7 + au * 2) * 74);
      c.closePath(); c.fill(); c.restore();
    }
    // stars
    for (var st = 0; st < 150; st++) {
      var stx = (st * 173) % W, sty = (st * 271) % 1180;
      c.save(); c.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.6 + st * 1.3));
      if (st % 17 === 0) sstar(c, stx, sty, 9, '#fef9c3', st); else scirc(c, stx, sty, st % 5 ? 2.4 : 3.6, '#fff');
      c.restore();
    }
    // moon
    var mg = c.createRadialGradient(880, 240, 40, 880, 240, 300); mg.addColorStop(0, 'rgba(254,249,195,.75)'); mg.addColorStop(1, 'rgba(254,249,195,0)');
    c.fillStyle = mg; c.fillRect(560, -60, 640, 640);
    scirc(c, 880, 240, 112, '#fef9c3');
    scirc(c, 838, 204, 24, 'rgba(217,180,90,.45)'); scirc(c, 916, 282, 17, 'rgba(217,180,90,.45)');
    scirc(c, 894, 182, 12, 'rgba(217,180,90,.4)'); scirc(c, 856, 292, 10, 'rgba(217,180,90,.4)');
    sell(c, 846, 206, 17, 8, 'rgba(255,255,255,.55)');
    // drifting clouds
    for (var cl = 0; cl < 6; cl++) {
      var clx = ((cl * 330 - t * (22 + cl * 6)) % (W + 420) + W + 420) % (W + 420) - 210;
      var cly = 150 + cl * 150;
      c.save(); c.globalAlpha = 0.16;
      sell(c, clx, cly, 130, 34, '#dbeafe'); sell(c, clx - 74, cly + 14, 84, 26, '#dbeafe'); sell(c, clx + 80, cly + 12, 92, 28, '#dbeafe');
      c.restore();
    }
    // distant snowy mountains
    c.fillStyle = '#1d3a63'; c.beginPath(); c.moveTo(0, 1330);
    for (var mt = 0; mt <= 6; mt++) { c.lineTo(mt * 190 + 80, 1160 + (mt % 2) * 90); c.lineTo(mt * 190 + 190, 1330); }
    c.lineTo(W, 1450); c.lineTo(0, 1450); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.85)';
    for (var mt2 = 0; mt2 <= 6; mt2++) spoly(c, [[mt2 * 190 + 48, 1204 + (mt2 % 2) * 90], [mt2 * 190 + 112, 1204 + (mt2 % 2) * 90], [mt2 * 190 + 80, 1160 + (mt2 % 2) * 90]], 'rgba(255,255,255,.85)');
    // shooting star
    var shootU = (t % 7) / 1.4;
    if (shootU < 1) { var shx = 180 + shootU * 720, shy = 240 + shootU * 300;
      var shg2 = c.createLinearGradient(shx - 150, shy - 62, shx, shy); shg2.addColorStop(0, 'rgba(255,255,255,0)'); shg2.addColorStop(1, 'rgba(255,255,255,.95)');
      c.strokeStyle = shg2; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(shx - 150, shy - 62); c.lineTo(shx, shy); c.stroke();
      sstar(c, shx, shy, 11, '#fff', t * 3); }
    // distant village row (slow parallax)
    var scrollFar = (t * 62) % 240;
    for (var fv = -1; fv < 6; fv++) {
      var fvx = fv * 240 - scrollFar, fvy = 1318 + (fv % 2) * 22;
      c.fillStyle = '#1b2f55'; c.fillRect(fvx + 26, fvy, 150, 150);
      spoly(c, [[fvx + 8, fvy + 6], [fvx + 101, fvy - 76], [fvx + 194, fvy + 6]], '#16264a');
      spoly(c, [[fvx + 8, fvy + 6], [fvx + 101, fvy - 76], [fvx + 194, fvy + 6], [fvx + 176, fvy + 6], [fvx + 101, fvy - 58], [fvx + 26, fvy + 6]], 'rgba(244,248,255,.9)');
      for (var fw2 = 0; fw2 < 3; fw2++) { c.fillStyle = '#fbbf24'; c.fillRect(fvx + 48 + fw2 * 44, fvy + 36 + (fw2 % 2) * 48, 24, 32); }
      spoly(c, [[fvx + 196, fvy + 140], [fvx + 240, fvy + 140], [fvx + 218, fvy + 30]], '#123524');
      sell(c, fvx + 218, fvy + 52, 15, 6, 'rgba(255,255,255,.85)');
    }
    // scrolling rooftops + pines (parallax)
    var scroll = (t * 210) % 360;
    for (var hs = -1; hs < 5; hs++) {
      var hx = hs * 360 - scroll, hy = 1470 + (hs % 2 === 0 ? 26 : -14);
      c.fillStyle = hs % 2 ? '#3d2b4f' : '#46324a'; c.fillRect(hx + 30, hy, 240, 300);
      spoly(c, [[hx + 4, hy + 8], [hx + 150, hy - 118], [hx + 296, hy + 8]], '#2a1e38');
      spoly(c, [[hx + 4, hy + 8], [hx + 150, hy - 118], [hx + 296, hy + 8], [hx + 272, hy + 8], [hx + 150, hy - 94], [hx + 28, hy + 8]], '#f4f8ff');
      c.fillStyle = '#57406b'; c.fillRect(hx + 206, hy - 104, 42, 84);
      c.fillStyle = '#f4f8ff'; c.fillRect(hx + 200, hy - 116, 54, 16);
      for (var sm = 0; sm < 3; sm++) { c.save(); c.globalAlpha = 0.4 - sm * 0.1; sell(c, hx + 228 + Math.sin(t * 1.4 + sm * 2 + hs) * 12 + sm * 16, hy - 140 - sm * 42 - (t * 26 % 42), 22 + sm * 9, 15 + sm * 6, '#e2e8f0'); c.restore(); }
      for (var wn = 0; wn < 4; wn++) {
        var wnx = hx + 62 + (wn % 2) * 108, wny = hy + 52 + Math.floor(wn / 2) * 104;
        c.fillStyle = '#fbbf24'; srr(c, wnx, wny, 52, 66, 7); c.fill();
        c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(wnx + 6, wny + 6, 15, 54);
        sline(c, wnx + 26, wny, wnx + 26, wny + 66, '#92400e', 5); sline(c, wnx, wny + 33, wnx + 52, wny + 33, '#92400e', 5);
        c.fillStyle = '#f4f8ff'; srr(c, wnx - 5, wny - 9, 62, 12, 6); c.fill();
      }
      // pine between houses
      var pnx = hx + 326, pny = hy + 268;
      c.fillStyle = '#5b3413'; c.fillRect(pnx - 9, pny - 44, 18, 44);
      for (var pt = 0; pt < 3; pt++) { spoly(c, [[pnx - 62 + pt * 15, pny - 36 - pt * 62], [pnx + 62 - pt * 15, pny - 36 - pt * 62], [pnx, pny - 128 - pt * 62]], pt % 2 ? '#14532d' : '#166534');
        sell(c, pnx, pny - 112 - pt * 62, 26 - pt * 5, 8, 'rgba(255,255,255,.85)'); }
      for (var po = 0; po < 7; po++) scirc(c, pnx + ((po * 37) % 70) - 35, pny - 70 - po * 26, 6, ['#ef4444', '#fbbf24', '#38bdf8'][po % 3]);
      sstar(c, pnx, pny - 268, 14, '#fde047', t);
    }
    // snow ground
    c.fillStyle = '#e8f2fb'; c.beginPath(); c.moveTo(0, H); c.lineTo(0, 1740);
    c.quadraticCurveTo(300, 1678, 580, 1736); c.quadraticCurveTo(850, 1788, W, 1726); c.lineTo(W, H); c.closePath(); c.fill();
    c.fillStyle = 'rgba(147,197,253,.35)'; c.beginPath(); c.moveTo(0, H); c.lineTo(0, 1830); c.quadraticCurveTo(540, 1760, W, 1844); c.lineTo(W, H); c.closePath(); c.fill();

    // --- the flight: reindeer ahead (right), sleigh behind (left)
    var bobY = Math.sin(t * 2.3) * 22, swayX = Math.sin(t * 1.1) * 18;
    var sleighX = 322 + swayX, sleighY = 912 + bobY;
    // sparkle trail
    for (var tr = 0; tr < 26; tr++) {
      var trx = sleighX - 190 - tr * 17 - (t * 130 % 17), try2 = sleighY + 66 + Math.sin(tr * 1.4 + t * 5) * 30 + tr * 3;
      c.save(); c.globalAlpha = Math.max(0, 0.9 - tr * 0.034);
      sstar(c, trx, try2, 13 - tr * 0.34, tr % 3 ? '#fde047' : '#f9a8d4', t * 2 + tr); c.restore();
    }
    drawReindeer(c, 678 + swayX, 842 + Math.sin(t * 2.3 + 0.7) * 20, 1.08, t, 0, false);
    drawReindeer(c, 846 + swayX, 738 + Math.sin(t * 2.3 + 1.4) * 20, 1.0, t, 2.4, true);
    // reins
    c.strokeStyle = 'rgba(120,53,15,.9)'; c.lineWidth = 6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(sleighX + 96, sleighY - 128); c.quadraticCurveTo(540 + swayX, 748 + bobY, 778 + swayX, 780 + Math.sin(t * 2.3 + 0.7) * 20); c.stroke();
    c.beginPath(); c.moveTo(sleighX + 96, sleighY - 112); c.quadraticCurveTo(620 + swayX, 664 + bobY, 932 + swayX, 674 + Math.sin(t * 2.3 + 1.4) * 20); c.stroke();
    for (var rb = 0; rb < 7; rb++) scirc(c, sleighX + 150 + rb * 62, sleighY - 122 + Math.sin(rb * 1.2 + t * 6) * 9 - rb * 5, 8, '#fbbf24');
    // sack of presents behind Santa
    sell(c, sleighX - 138, sleighY - 66, 76, 88, '#166534');
    sell(c, sleighX - 138, sleighY - 66, 60, 72, '#1d7a44');
    spoly(c, [[sleighX - 162, sleighY - 140], [sleighX - 114, sleighY - 140], [sleighX - 138, sleighY - 104]], '#14532d');
    sline(c, sleighX - 164, sleighY - 128, sleighX - 112, sleighY - 128, '#fbbf24', 8);
    drawPresent(c, sleighX - 176, sleighY - 118, 58, 48, '#db2777', '#fff');
    drawPresent(c, sleighX - 104, sleighY - 126, 50, 42, '#2563eb', '#fde047');
    // sleigh body + runners
    c.strokeStyle = '#b45309'; c.lineWidth = 13;
    c.beginPath(); c.moveTo(sleighX - 212, sleighY + 118); c.lineTo(sleighX + 150, sleighY + 118); c.quadraticCurveTo(sleighX + 232, sleighY + 112, sleighX + 226, sleighY + 36); c.stroke();
    c.strokeStyle = '#fbbf24'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(sleighX - 212, sleighY + 106); c.lineTo(sleighX + 150, sleighY + 106); c.quadraticCurveTo(sleighX + 220, sleighY + 100, sleighX + 214, sleighY + 40); c.stroke();
    sline(c, sleighX - 150, sleighY + 52, sleighX - 150, sleighY + 112, '#92400e', 13);
    sline(c, sleighX + 60, sleighY + 52, sleighX + 60, sleighY + 112, '#92400e', 13);
    var sbg = c.createLinearGradient(0, sleighY - 60, 0, sleighY + 70); sbg.addColorStop(0, '#ef4444'); sbg.addColorStop(1, '#991b1b');
    c.fillStyle = sbg; c.beginPath();
    c.moveTo(sleighX - 206, sleighY - 34); c.quadraticCurveTo(sleighX - 60, sleighY + 6, sleighX + 96, sleighY - 20);
    c.quadraticCurveTo(sleighX + 196, sleighY - 44, sleighX + 204, sleighY - 108);
    c.quadraticCurveTo(sleighX + 150, sleighY - 64, sleighX + 120, sleighY + 8);
    c.quadraticCurveTo(sleighX - 40, sleighY + 74, sleighX - 170, sleighY + 56);
    c.quadraticCurveTo(sleighX - 216, sleighY + 40, sleighX - 206, sleighY - 34); c.fill();
    c.strokeStyle = '#fbbf24'; c.lineWidth = 8; c.beginPath();
    c.moveTo(sleighX - 206, sleighY - 34); c.quadraticCurveTo(sleighX - 60, sleighY + 6, sleighX + 96, sleighY - 20);
    c.quadraticCurveTo(sleighX + 196, sleighY - 44, sleighX + 204, sleighY - 108); c.stroke();
    for (var sst = 0; sst < 5; sst++) sstar(c, sleighX - 150 + sst * 72, sleighY + 26 + Math.sin(sst * 2) * 8, 15, '#fde047', sst);
    scirc(c, sleighX + 204, sleighY - 112, 15, '#fbbf24');
    // lantern at the prow
    var lg3 = c.createRadialGradient(sleighX + 216, sleighY - 66, 4, sleighX + 216, sleighY - 66, 92);
    lg3.addColorStop(0, 'rgba(253,224,71,.8)'); lg3.addColorStop(1, 'rgba(253,224,71,0)');
    c.fillStyle = lg3; c.fillRect(sleighX + 116, sleighY - 166, 200, 200);
    c.fillStyle = '#78350f'; srr(c, sleighX + 198, sleighY - 92, 38, 54, 9); c.fill();
    c.fillStyle = '#fef08a'; srr(c, sleighX + 205, sleighY - 84, 24, 38, 6); c.fill();
    sell(c, sleighX + 217, sleighY - 64, 7, 12, '#f59e0b');
    // Santa driving (torso + head + arms to reins)
    var santaX = sleighX + 34, santaY = sleighY - 52;
    c.fillStyle = '#b91c1c'; c.beginPath(); c.ellipse(santaX, santaY + 26, 74, 76, 0, 0, 7); c.fill();
    c.fillStyle = '#f8fafc'; c.fillRect(santaX - 10, santaY - 34, 20, 118);
    c.fillStyle = '#111827'; c.fillRect(santaX - 66, santaY + 52, 132, 26);
    c.strokeStyle = '#fbbf24'; c.lineWidth = 7; srr(c, santaX - 21, santaY + 47, 42, 36, 7); c.stroke();
    sline(c, santaX + 52, santaY - 6, sleighX + 104, sleighY - 122, '#b91c1c', 34);
    sline(c, santaX + 44, santaY + 22, sleighX + 98, sleighY - 104, '#991b1b', 30);
    scirc(c, sleighX + 106, sleighY - 124, 15, '#f7c59a'); scirc(c, sleighX + 100, sleighY - 102, 14, '#f7c59a');
    drawSantaHead(c, santaX, santaY - 74, 0.98, t, (t % 4) < 1.1);
    // rider child beside Santa, waving, scarf streaming
    var riderName = state.sleighRider || (state.current ? state.current.viewer.name : 'Rider');
    var rh = hashName(riderName), rcoat = KID_COATS[rh % KID_COATS.length];
    var rx = sleighX - 74, ry = sleighY - 44 + Math.abs(Math.sin(t * 3.6)) * -8;
    c.strokeStyle = '#f59e0b'; c.lineWidth = 17; c.lineCap = 'round';
    c.beginPath(); c.moveTo(rx - 8, ry - 52); c.quadraticCurveTo(rx - 78, ry - 66 + Math.sin(t * 6) * 13, rx - 142, ry - 44 + Math.sin(t * 6 + 1) * 18); c.stroke();
    c.fillStyle = rcoat; c.beginPath(); c.ellipse(rx, ry + 28, 44, 46, 0, 0, 7); c.fill();
    sstar(c, rx, ry + 18, 15, '#fef08a', 0);
    var wv2 = Math.sin(t * 7.5) * 17;
    sline(c, rx + 34, ry - 18, rx + 66, ry - 84, rcoat, 20);
    scirc(c, rx + 68 + wv2, ry - 94, 13, KID_SKINS[rh % 5]);
    for (var fg2 = -1; fg2 <= 1; fg2++) sline(c, rx + 68 + wv2 + fg2 * 8, ry - 104, rx + 68 + wv2 + fg2 * 11, ry - 126, KID_SKINS[rh % 5], 6);
    sline(c, rx - 36, ry - 14, rx - 52, ry + 38, rcoat, 20);
    c.fillStyle = '#f59e0b'; srr(c, rx - 30, ry - 66, 60, 20, 10); c.fill();
    drawKidHead(c, rx, ry - 98, 38, rh, t, true);
    // rider name tag
    c.font = '900 30px system-ui'; var rlabel = String(riderName).slice(0, 14);
    var rtw = Math.max(96, c.measureText(rlabel).width + 40);
    c.fillStyle = 'rgba(255,251,235,.96)'; srr(c, rx - rtw / 2, ry - 206, rtw, 50, 25); c.fill();
    spoly(c, [[rx - 12, ry - 158], [rx + 14, ry - 158], [rx, ry - 134]], 'rgba(255,251,235,.96)');
    c.fillStyle = '#7c2d12'; c.textAlign = 'center'; c.fillText(rlabel, rx, ry - 171);
    // falling snow foreground
    for (var sn3 = 0; sn3 < 130; sn3++) {
      var snx = ((sn3 * 149 + t * (36 + sn3 % 5 * 17)) % (W + 60)) - 30;
      var sny = (sn3 * 211 + t * (88 + sn3 % 4 * 34)) % H;
      c.save(); c.globalAlpha = 0.35 + (sn3 % 4) * 0.16;
      scirc(c, snx, sny, 2.6 + (sn3 % 4) * 1.5, '#fff'); c.restore();
    }
  }
  requestAnimationFrame(shFrame);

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
