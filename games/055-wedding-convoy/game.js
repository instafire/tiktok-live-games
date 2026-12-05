/* Wedding Convoy — every commenting viewer joins with their own car
   behind the bride and groom's decorated wedding car. Chat activity
   fills the party meter; each stage completes at 100%:
   ceremony -> city tour -> reception finale, then a new route. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '055-wedding-convoy',
    joinWords: [],            // empty = any comment joins; set e.g. ['JOIN','ME']
                              // to require a keyword instead
    stages: [                 // route stages, in order
      { name: 'Ceremony Departure', icon: '⛪' },
      { name: 'City Tour', icon: '🏙️' },
      { name: 'Reception Arrival', icon: '🥂' }
    ],
    stageTarget: 20,          // party points to complete a stage.
                              // TEST-FRIENDLY so the harness reaches the
                              // reception; real stream: 100 (= 100%)
    likesPerPartyPoint: 25,   // every 25 likes = +1 party point + honk wave
    giftPartyPoints: { small: 2, medium: 5, large: 25 },
    sharePartyPoints: 5,
    followPartyPoints: 2,
    commentCooldownMs: 6000,  // per-viewer cooldown for move-forward comments
    carCap: 20,               // on-screen cars; rest listed in the roster
    finaleMs: 6000,           // reception finale length (real stream: 30000)
    ambientPartyMs: 6000,     // empty-room ambient party tick interval
    ambientPartyPoints: 1,    // ambient points per tick (slow quiet drive)
    stageAutoAdvance: true,   // false = meter holds at full until reset
    aiCars: ['Pip 🤖', 'June 🤖', 'Marco 🤖'], // house cars keep the road alive
    leaderboardRows: 4
  };
  var CAR_EMOJI = ['🚗', '🚙', '🚕', '🛻', '🏎️', '🚘'];
  var CAR_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#ec4899', '#a855f7', '#f97316', '#14b8a6'];

  // ------------------------------------------------------------ state
  var state = {
    cars: {},                 // name -> {viewer, decorated, ai, joinedStage}
    carOrder: [],             // convoy order, front first (behind lead car)
    stageIndex: 0,
    partyPoints: 0,           // points toward current stage target
    routeNumber: 1,
    routesCompleted: 0,
    finale: false,
    finaleEndsAt: 0,
    honks: 0,
    ghostCars: 0,             // join cosmetics pulling in at the back
    gifters: {},              // name -> {viewer, coins}
    milestonesHit: {},        // stageIndex:25/50/75 -> true (honk waves)
    totalLikes: 0, likeRemainder: 0,
    totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0, totalJoins: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var celebrateQueue = TikLive.createQueue({ minGapMs: 650 });
  var cooldowns = TikLive.createCooldowns();
  var likeMeter = TikLive.createLikeMeter(800, function (batch) {
    state.likeRemainder += batch;
    var gain = Math.floor(state.likeRemainder / SETTINGS.likesPerPartyPoint);
    if (gain > 0) {
      state.likeRemainder -= gain * SETTINGS.likesPerPartyPoint;
      honkWave('❤️ likes');
      addParty(gain, 'likes');
    }
    renderHud();
  });

  var stageEl = document.getElementById('wc-stage');
  var carsEl = document.getElementById('wc-cars');
  var routeEl = document.getElementById('wc-route');
  var honksEl = document.getElementById('wc-honks');
  var routeStepsEl = document.getElementById('wc-route-steps');
  var convoyEl = document.getElementById('wc-convoy');
  var ghostsEl = document.getElementById('wc-ghosts');
  var rosterEl = document.getElementById('wc-roster');
  var finaleEl = document.getElementById('wc-finale');
  var fxEl = document.getElementById('wc-fx');
  var sceneEl = document.getElementById('wc-scene');
  var partyBar = TikLive.progressBar('🎉 Party meter');
  document.getElementById('wc-party').appendChild(partyBar.root);
  document.getElementById('wc-feed').appendChild(feed.root);
  document.getElementById('wc-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function hashOf(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return h;
  }
  function realCars() {
    return state.carOrder.filter(function (n) { return state.cars[n] && !state.cars[n].ai; });
  }
  function partyPct() {
    return Math.min(100, Math.round((state.partyPoints / SETTINGS.stageTarget) * 100));
  }
  function burst(emoji, n) {
    if (typeof wcFxBurst === 'function') wcFxBurst(emoji);
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'wc-burst';
          s.textContent = emoji;
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (4 + Math.random() * 55) + '%';
          s.style.fontSize = (40 + Math.random() * 46) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 130);
      })(i);
    }
  }
  function honkWave(why) {
    state.honks++;
    burst('📯', 4);
    TikLive.audio.beep(440, 140);
    setTimeout(function () { TikLive.audio.beep(554, 140); }, 160);
    renderHud();
  }
  function addCar(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var car = state.cars[name];
    if (car) {
      if (opts.decorated && !car.decorated) { car.decorated = true; renderConvoy(); }
      return car;
    }
    car = { viewer: viewerObj(ev), decorated: !!opts.decorated,
            ai: !!opts.ai, joinedStage: state.stageIndex };
    state.cars[name] = car;
    state.carOrder.push(name);
    if (typeof wcJoinAt === 'object' && wcJoinAt) wcJoinAt[name] = Date.now();
    renderConvoy(); renderRoster(); renderHud();
    return car;
  }
  function moveForward(name) {
    var i = state.carOrder.indexOf(name);
    if (i <= 0) return false;
    // Never leapfrog a house car at the very front into position 0 confusion:
    // a plain swap with the car ahead is the whole mechanic.
    var tmp = state.carOrder[i - 1];
    state.carOrder[i - 1] = state.carOrder[i];
    state.carOrder[i] = tmp;
    renderConvoy(); renderRoster();
    return true;
  }
  function sortedGifters() {
    return Object.keys(state.gifters).sort(function (a, b) {
      return state.gifters[b].coins - state.gifters[a].coins;
    });
  }

  // ------------------------------------------------------------ party / stages
  function addParty(points, why) {
    if (points <= 0 || state.finale) return;
    state.partyPoints += points;
    // Honk waves on 25/50/75% milestones of the current stage.
    [25, 50, 75].forEach(function (m) {
      var key = state.stageIndex + ':' + m;
      if (partyPct() >= m && !state.milestonesHit[key]) {
        state.milestonesHit[key] = true;
        honkWave(m + '%');
        feed.push({ viewer: null, text: '📯 Party meter ' + m + '% — honk wave down the convoy!' });
      }
    });
    while (SETTINGS.stageAutoAdvance && state.partyPoints >= SETTINGS.stageTarget && !state.finale) {
      state.partyPoints -= SETTINGS.stageTarget;
      advanceStage();
    }
    if (!SETTINGS.stageAutoAdvance) {
      state.partyPoints = Math.min(state.partyPoints, SETTINGS.stageTarget);
    }
    renderHud(); save();
  }
  function advanceStage() {
    if (state.stageIndex < SETTINGS.stages.length - 1) {
      state.stageIndex++;
      var stage = SETTINGS.stages[state.stageIndex];
      feed.push({ viewer: null, text: stage.icon + ' Stage complete! Now: ' + stage.name + '!' });
      burst('🎉', 7);
      honkWave('stage');
      TikLive.audio.fanfare();
    } else {
      startFinale();
    }
    renderHud(); save();
  }
  function startFinale() {
    state.finale = true;
    state.finaleEndsAt = Date.now() + SETTINGS.finaleMs;
    state.routesCompleted++;
    state.partyPoints = SETTINGS.stageTarget;
    var names = realCars();
    document.getElementById('wc-finale-sub').textContent =
      '🥂 The convoy arrives! Fireworks, dancing, and a group photo with ' +
      names.length + ' cars' + (names.length ? ': ' + names.slice(0, 8).join(', ') +
      (names.length > 8 ? '…' : '') : '') + ' 💐';
    finaleEl.classList.remove('hidden');
    burst('🎆', 12);
    burst('💐', 6);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎆 RECEPTION! Fireworks and the group photo! 📸' });
    renderHud(); save();
  }
  function newRoute() {
    state.finale = false;
    state.stageIndex = 0;
    state.partyPoints = 0;
    state.milestonesHit = {};
    state.routeNumber++;
    finaleEl.classList.add('hidden');
    feed.push({ viewer: null, text: '⛪ Route #' + state.routeNumber + ' — the convoy sets off again! 🚗💨' });
    honkWave('new route');
    renderHud(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderConvoy() {
    var shown = state.carOrder.slice(0, SETTINGS.carCap);
    convoyEl.innerHTML = shown.map(function (n) {
      var car = state.cars[n];
      var h = hashOf(n);
      return '<span class="wc-car' + (car.decorated ? ' wc-decorated' : '') +
        '" data-car="' + TikLive.escapeHtml(n) + '">' +
        '<span class="wc-car-roof">' + TikLive.avatarHTML(car.viewer, 44) +
        (car.decorated ? '<span class="wc-car-decor">🎀🎈</span>' : '') + '</span>' +
        '<span class="wc-car-emoji" style="filter:drop-shadow(0 0 10px ' +
        CAR_COLORS[h % CAR_COLORS.length] + ')">' + CAR_EMOJI[h % CAR_EMOJI.length] + '</span>' +
        '<span class="wc-car-plate">' + TikLive.escapeHtml(n) + '</span></span>';
    }).join('') || '<span class="wc-empty">The road is clear — comment to join the convoy!</span>';
  }
  function flashCar(name) {
    if (typeof wcFlash === 'object' && wcFlash) wcFlash[name] = Date.now();
    var nodes = convoyEl.querySelectorAll('.wc-car');
    nodes.forEach(function (node) {
      if (node.getAttribute('data-car') === name) {
        node.classList.add('wc-flash');
        setTimeout(function () { node.classList.remove('wc-flash'); }, 1400);
      }
    });
  }
  function renderRoster() {
    var all = state.carOrder.map(function (n) {
      return (state.cars[n].decorated ? '🎀 ' : '🚗 ') + n;
    });
    rosterEl.textContent = all.length
      ? all.slice(0, 14).join(' • ') + (all.length > 14 ? '  (+' + (all.length - 14) + ' more cars)' : '')
      : 'No cars yet — comment to join the convoy!';
  }
  function renderLeaderboard() {
    board.render(sortedGifters().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var g = state.gifters[n];
      return { name: n, photoUrl: g.viewer.photoUrl || '', value: g.coins, color: TikLive.colorFor(n) };
    }));
  }
  function renderHud() {
    var stage = SETTINGS.stages[state.stageIndex];
    stageEl.textContent = state.finale ? '🥂 Reception!' : stage.icon + ' ' + stage.name;
    carsEl.textContent = String(state.carOrder.length);
    routeEl.textContent = '#' + state.routeNumber;
    honksEl.textContent = String(state.honks);
    routeStepsEl.innerHTML = SETTINGS.stages.map(function (s, i) {
      var cls = state.finale || i < state.stageIndex ? 'wc-step-done'
        : i === state.stageIndex ? 'wc-step-now' : 'wc-step-next';
      return '<span class="' + cls + '">' + s.icon + ' ' + s.name + '</span>';
    }).join('<span class="wc-step-arrow"> ➜ </span>');
    partyBar.set(state.partyPoints, SETTINGS.stageTarget);
    partyBar.setLabel('🎉 Party meter — ' + (state.finale ? 'Reception!' : stage.name));
    partyBar.setValueText(partyPct() + '% (' + state.partyPoints + ' / ' +
      SETTINGS.stageTarget + ' party points)');
    // Convoy speed + honking scale with the party meter.
    sceneEl.style.setProperty('--wc-speed', (2.6 - partyPct() / 100 * 1.9) + 's');
    ghostsEl.textContent = state.ghostCars
      ? '🚗'.repeat(Math.min(state.ghostCars, 10)) + ' pulling in…' : '';
  }
  function save() {
    store.save({
      cars: state.carOrder.filter(function (n) { return !state.cars[n].ai; })
        .map(function (n) { return { name: n, decorated: state.cars[n].decorated }; }),
      stageIndex: state.stageIndex, partyPoints: state.partyPoints,
      routeNumber: state.routeNumber, routesCompleted: state.routesCompleted,
      honks: state.honks,
      gifters: sortedGifters().map(function (n) {
        return { name: n, coins: state.gifters[n].coins };
      }),
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.cars)) return;
    saved.cars.forEach(function (sc) {
      state.cars[sc.name] = { viewer: TikLive.viewerFrom(sc.name),
        decorated: !!sc.decorated, ai: false, joinedStage: 0 };
      state.carOrder.push(sc.name);
    });
    state.stageIndex = Math.min(saved.stageIndex || 0, SETTINGS.stages.length - 1);
    state.partyPoints = saved.partyPoints || 0;
    state.routeNumber = saved.routeNumber || 1;
    state.routesCompleted = saved.routesCompleted || 0;
    state.honks = saved.honks || 0;
    (saved.gifters || []).forEach(function (g) {
      state.gifters[g.name] = { viewer: TikLive.viewerFrom(g.name), coins: g.coins };
    });
    state.totalLikes = saved.totalLikes || 0;
    state.totalGifts = saved.totalGifts || 0;
    if (state.carOrder.length) feed.push({ viewer: null, text: '🚗 Convoy restored — ' + state.carOrder.length + ' cars on the road!' });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var isJoin = true;
    if (SETTINGS.joinWords.length) {
      var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      isJoin = SETTINGS.joinWords.some(function (w) { return words.indexOf(w.toUpperCase()) !== -1; });
    }
    if (!isJoin) return;
    var name = ev.viewer.name;
    if (!state.cars[name]) {
      addCar(ev);
      feed.push({ viewer: ev.viewer, text: '🚗 joined the convoy at #' + state.carOrder.length + '! 📯' });
      TikLive.audio.pop();
    } else if (cooldowns.check('comment:' + name, SETTINGS.commentCooldownMs)) {
      if (moveForward(name)) {
        feed.push({ viewer: ev.viewer, text: '🚗💨 moved forward in the convoy!' });
      }
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    addCar(ev);
    // Celebrations queue in arrival order so gift floods stay readable.
    celebrateQueue.push({
      run: function () {
        var name = ev.viewer.name;
        if (!state.gifters[name]) state.gifters[name] = { viewer: viewerObj(ev), coins: 0 };
        state.gifters[name].coins += ev.coins;
        state.gifters[name].viewer = viewerObj(ev);
        flashCar(name);
        var tier = TikLive.tier(ev.coins);
        if (tier === 'small') {
          burst('🎊', 6);
          feed.push({ viewer: ev.viewer, text: '🎁 confetti burst from their car! 🎊 +' + SETTINGS.giftPartyPoints.small + ' party' });
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          burst('🌸', 7);
          honkWave('melody');
          feed.push({ viewer: ev.viewer, text: '🎁 horn melody + flower petals! 🌸📯 +' + SETTINGS.giftPartyPoints.medium + ' party' });
        } else {
          burst('🎆', 10);
          if (typeof wcFlash === 'object' && wcFlash) wcFlash.__kiss = Date.now();
          feed.push({ viewer: ev.viewer, text: '🎁 FIREWORKS! 👰🤵 blow kisses! +' + SETTINGS.giftPartyPoints.large + ' party 🎆' });
          TikLive.audio.fanfare();
        }
        addParty(SETTINGS.giftPartyPoints[tier], 'gift');
        renderLeaderboard(); renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addCar(ev);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the convoy! +' + SETTINGS.sharePartyPoints + ' party 🎉' });
    TikLive.audio.pop();
    addParty(SETTINGS.sharePartyPoints, 'share');
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var existed = !!state.cars[ev.viewer.name];
    addCar(ev, { decorated: true });
    feed.push({ viewer: ev.viewer, text: existed
      ? '➕ followed — car decorated with ribbons and balloons! 🎀🎈'
      : '➕ followed and joins with a decorated car! 🎀🎈' });
    TikLive.audio.pop();
    addParty(SETTINGS.followPartyPoints, 'follow');
    save();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    state.ghostCars++;
    feed.push({ viewer: ev.viewer, text: 'a car pulls in at the back… 🚗' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze finale timer
    if (state.finale && Date.now() >= state.finaleEndsAt) newRoute();
  }, 250);
  // Ambient drive: even an empty room slowly parties (house cars + bride/groom).
  setInterval(function () {
    if (!TikLive.isConnected() || state.finale) return;
    addParty(SETTINGS.ambientPartyPoints, 'ambient');
  }, SETTINGS.ambientPartyMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics.
  var wcCanvas = document.getElementById('wc-canvas');
  var wctx = wcCanvas.getContext('2d');
  var WCW = 1032, WCH = 1008;
  var wcParticles = [], wcPos = {}, wcFlash = {}, wcJoinAt = {};
  var wcPrevHonks = 0, wcPrevFinale = false, wcLastFw = 0, wcScroll = 0, wcLastT = 0;
  var WC_SKIN = ['#f6c99b', '#eeb287', '#d99a68', '#b97a4e', '#8d5a36', '#ffd9b3'];
  var WC_HAIR = ['#1f130c', '#2d1a10', '#0f0f14', '#4a2c14', '#6b4423', '#9a3412', '#b45309', '#374151'];
  var WC_OUTFIT = ['#be123c', '#0369a1', '#0f766e', '#7c3aed', '#c2410c', '#15803d', '#db2777', '#b45309'];
  function wcHash(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function wcPick(a, h, sh) { return a[(h >>> (sh || 0)) % a.length]; }
  function wcRR(x, y, w, h, r) { wctx.beginPath(); wctx.moveTo(x + r, y); wctx.arcTo(x + w, y, x + w, y + h, r); wctx.arcTo(x + w, y + h, x, y + h, r); wctx.arcTo(x, y + h, x, y, r); wctx.arcTo(x, y, x + w, y, r); wctx.closePath(); }
  function wcCirc(x, y, r, f) { wctx.beginPath(); wctx.arc(x, y, r, 0, Math.PI * 2); wctx.fillStyle = f; wctx.fill(); }
  function wcEll(x, y, rx, ry, f) { wctx.beginPath(); wctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); wctx.fillStyle = f; wctx.fill(); }
  function wcLine(x1, y1, x2, y2, w, c) { wctx.beginPath(); wctx.moveTo(x1, y1); wctx.lineTo(x2, y2); wctx.lineWidth = w; wctx.strokeStyle = c; wctx.lineCap = 'round'; wctx.stroke(); }
  var wcImgCache = {};
  function wcPhoto(url) {
    if (!url) return null;
    if (!wcImgCache[url]) { var im = new Image(); im.src = url; wcImgCache[url] = im; }
    var i2 = wcImgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  function wcShade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f)), g = Math.min(255, Math.round(((n >> 8) & 255) * f)), b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function wcFirework() {
    var cx = 140 + Math.random() * (WCW - 280), cy = 70 + Math.random() * 240;
    var cols = ['#f472b6', '#fbbf24', '#38bdf8', '#a78bfa', '#fb7185', '#fde68a'];
    var col = cols[Math.floor(Math.random() * cols.length)];
    for (var i = 0; i < 48; i++) { var a = (i / 48) * Math.PI * 2 + Math.random() * .12, sp = 130 + Math.random() * 200; wcParticles.push({ kind: 'spark', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col: col, life: 1.2 + Math.random() * .5, t: 0, r: 3 + Math.random() * 3 }); }
    wcParticles.push({ kind: 'ring', x: cx, y: cy, col: col, life: .55, t: 0 });
  }
  function wcConfetti(n, petal) {
    var cols = petal ? ['#f9a8d4', '#f472b6', '#fbcfe8', '#fff1f2'] : ['#ec4899', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#fde047'];
    for (var i = 0; i < n; i++) wcParticles.push({ kind: petal ? 'petal' : 'conf', x: 60 + Math.random() * (WCW - 120), y: 40 + Math.random() * 300, vx: (Math.random() - .5) * 90, vy: 60 + Math.random() * 130, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 9, w: 9 + Math.random() * 9, h: 5 + Math.random() * 6, col: cols[i % cols.length], life: 3 + Math.random(), t: 0 });
  }
  function wcHearts(n, x, y) {
    for (var i = 0; i < n; i++) wcParticles.push({ kind: 'heart', x: x + (Math.random() - .5) * 130, y: y + (Math.random() - .5) * 30, vx: (Math.random() - .5) * 36, vy: -55 - Math.random() * 55, col: ['#ec4899', '#f472b6', '#e11d48'][i % 3], life: 1.8 + Math.random(), t: 0, sz: 17 + Math.random() * 15 });
  }
  function wcNotes(n) {
    var names = state.carOrder;
    for (var i = 0; i < n; i++) {
      var p = names.length ? wcPos[names[Math.floor(Math.random() * names.length)]] : null;
      wcParticles.push({ kind: 'note', x: p ? p.x + (Math.random() - .5) * 70 : 200 + Math.random() * 630, y: p ? p.y - 95 : 420, vx: (Math.random() - .5) * 44, vy: -80 - Math.random() * 50, col: '#be185d', life: 1.5 + Math.random() * .6, t: 0, sz: 30 + Math.random() * 16, ch: ['♪', '♫', '📯'][i % 3] });
    }
    wcParticles.push({ kind: 'ring', x: WCW / 2, y: 330, col: '#f59e0b', life: .7, t: 0 });
  }
  // Called from burst() — emoji tells us which celebration fired.
  function wcFxBurst(emoji) {
    if (emoji === '🎆') { wcFirework(); wcFirework(); wcHearts(7, WCW / 2, 300); }
    else if (emoji === '🌸') wcConfetti(34, true);
    else if (emoji === '🎊' || emoji === '🎉') wcConfetti(38, false);
    else if (emoji === '💐') { wcConfetti(26, true); wcHearts(6, WCW / 2, 320); }
    else if (emoji === '📯') wcNotes(5);
  }
  var wcPillQ = [];
  function wcPill(x, y, text, gold) { wcPillQ.push([x, y, text, gold]); }
  function wcPillNow(x, y, text, gold) {
    wctx.font = '800 20px system-ui, sans-serif';
    var w = Math.min(190, wctx.measureText(text).width + 26);
    wcRR(x - w / 2, y, w, 30, 15);
    wctx.fillStyle = gold ? 'rgba(131,24,67,.95)' : 'rgba(255,255,255,.94)'; wctx.fill();
    wctx.lineWidth = 2; wctx.strokeStyle = gold ? '#f9a8d4' : '#a16207'; wctx.stroke();
    wctx.fillStyle = gold ? '#fde68a' : '#500724'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
    wctx.save(); wctx.beginPath(); wctx.rect(x - w / 2 + 4, y, w - 8, 30); wctx.clip();
    wctx.fillText(text, x, y + 16); wctx.restore();
  }
  // Face with expression; mood: 'joy' | 'wow' | 'love'
  function wcFace(x, y, r, skin, hair, female, t, phase, mood, photo) {
    if (photo) {
      wctx.save(); wctx.beginPath(); wctx.arc(x, y, r, 0, 6.29); wctx.clip();
      wctx.drawImage(photo, x - r, y - r, r * 2, r * 2); wctx.restore();
      wctx.beginPath(); wctx.arc(x, y, r, 0, 6.29); wctx.lineWidth = 3; wctx.strokeStyle = '#fff'; wctx.stroke();
      return;
    }
    wcEll(x - r, y + r * .08, r * .22, r * .34, skin); wcEll(x + r, y + r * .08, r * .22, r * .34, skin);
    wcCirc(x, y, r, skin);
    if (female) {
      wctx.fillStyle = hair;
      wcRR(x - r * 1.08, y - r * .45, r * .38, r * 1.9, r * .18); wctx.fill();
      wcRR(x + r * .7, y - r * .45, r * .38, r * 1.9, r * .18); wctx.fill();
      wctx.beginPath(); wctx.arc(x, y - r * .14, r * 1.02, Math.PI, Math.PI * 2);
      wctx.quadraticCurveTo(x, y - r * 1.25, x - r, y - r * .14); wctx.closePath(); wctx.fillStyle = hair; wctx.fill();
    } else {
      wctx.beginPath(); wctx.arc(x, y - r * .1, r * 1.02, Math.PI * 1.03, Math.PI * 1.97);
      wctx.quadraticCurveTo(x, y - r * 1.22, x - r, y - r * .18); wctx.closePath(); wctx.fillStyle = hair; wctx.fill();
    }
    var blink = ((t * 0.55 + phase) % 3.4) < 0.11;
    if (mood === 'love') {
      wctx.fillStyle = '#e11d48'; wctx.font = Math.round(r * .72) + 'px system-ui'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
      wctx.fillText('♥', x - r * .38, y); wctx.fillText('♥', x + r * .38, y);
    } else if (blink) {
      wctx.fillStyle = '#221610'; wctx.fillRect(x - r * .56, y, r * .34, 2.6); wctx.fillRect(x + r * .22, y, r * .34, 2.6);
    } else {
      wcEll(x - r * .38, y + r * .03, r * .13, r * .18, '#221610'); wcEll(x + r * .38, y + r * .03, r * .13, r * .18, '#221610');
      wcCirc(x - r * .33, y - r * .04, r * .05, '#fff'); wcCirc(x + r * .43, y - r * .04, r * .05, '#fff');
    }
    wctx.beginPath();
    wctx.moveTo(x - r * .56, y - r * .3); wctx.quadraticCurveTo(x - r * .38, y - r * .44, x - r * .2, y - r * .3);
    wctx.moveTo(x + r * .2, y - r * .3); wctx.quadraticCurveTo(x + r * .38, y - r * .44, x + r * .56, y - r * .3);
    wctx.lineWidth = Math.max(2, r * .09); wctx.strokeStyle = 'rgba(34,22,16,.8)'; wctx.stroke();
    wcEll(x - r * .62, y + r * .38, r * .22, r * .14, 'rgba(244,114,182,.55)');
    wcEll(x + r * .62, y + r * .38, r * .22, r * .14, 'rgba(244,114,182,.55)');
    if (mood === 'wow') { wcEll(x, y + r * .5, r * .17, r * .22, '#7c2d12'); }
    else {
      wctx.beginPath(); wctx.arc(x, y + r * .3, r * .36, .15 * Math.PI, .85 * Math.PI);
      wctx.lineWidth = Math.max(2.4, r * .1); wctx.strokeStyle = '#7c2d12'; wctx.stroke();
      wctx.beginPath(); wctx.arc(x, y + r * .3, r * .3, .2 * Math.PI, .8 * Math.PI);
      wctx.fillStyle = '#fff'; wctx.fill();
    }
  }
  function wcWheel(x, y, r, t, hub) {
    wcCirc(x, y, r, '#1f2937'); wcCirc(x, y, r * .62, '#374151');
    for (var i = 0; i < 5; i++) {
      var a = t * 7 + i * (Math.PI * 2 / 5);
      wcLine(x, y, x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, r * .16, hub || '#d1d5db');
    }
    wcCirc(x, y, r * .22, '#f9fafb');
  }
  function wcBow(x, y, s, col) {
    wctx.save(); wctx.translate(x, y); wctx.scale(s, s);
    wctx.fillStyle = col;
    wctx.beginPath(); wctx.moveTo(0, 0); wctx.quadraticCurveTo(-26, -16, -30, 0); wctx.quadraticCurveTo(-26, 16, 0, 0); wctx.fill();
    wctx.beginPath(); wctx.moveTo(0, 0); wctx.quadraticCurveTo(26, -16, 30, 0); wctx.quadraticCurveTo(26, 16, 0, 0); wctx.fill();
    wctx.beginPath(); wctx.moveTo(-4, 4); wctx.lineTo(-14, 30); wctx.lineTo(-2, 26); wctx.lineTo(2, 34); wctx.lineTo(8, 6); wctx.closePath(); wctx.fill();
    wcCirc(0, 0, 7, wcShade(col.charAt(0) === '#' ? col : '#ec4899', .8));
    wctx.restore();
  }
  function wcBalloons(x, y, t, phase, s) {
    var cols = ['#ec4899', '#f59e0b', '#38bdf8'];
    for (var i = 0; i < 3; i++) {
      var bx = x + (i - 1) * 26 * s + Math.sin(t * 2.2 + phase + i) * 5, by = y - (i % 2) * 16 * s + Math.cos(t * 1.8 + phase + i * 2) * 4;
      wctx.beginPath(); wctx.moveTo(x, y + 52 * s); wctx.quadraticCurveTo(bx, by + 34 * s, bx, by + 22 * s);
      wctx.lineWidth = 2; wctx.strokeStyle = 'rgba(80,7,36,.55)'; wctx.stroke();
      wcEll(bx, by, 17 * s, 21 * s, cols[i]);
      wcEll(bx - 6 * s, by - 8 * s, 5 * s, 8 * s, 'rgba(255,255,255,.55)');
      wctx.beginPath(); wctx.moveTo(bx - 4 * s, by + 21 * s); wctx.lineTo(bx + 4 * s, by + 21 * s); wctx.lineTo(bx, by + 27 * s); wctx.closePath(); wctx.fillStyle = cols[i]; wctx.fill();
    }
  }
  function wcBouquet(x, y, s) {
    wcLine(x, y + 16 * s, x - 8 * s, y - 4 * s, 4 * s, '#15803d');
    wcLine(x, y + 16 * s, x + 8 * s, y - 4 * s, 4 * s, '#15803d');
    var cols = ['#f472b6', '#fff', '#fbbf24', '#fb7185', '#f9a8d4'];
    for (var i = 0; i < 7; i++) {
      var a = i / 7 * Math.PI * 2;
      wcCirc(x + Math.cos(a) * 11 * s, y - 8 * s + Math.sin(a) * 8 * s, 8.5 * s, cols[i % cols.length]);
      wcCirc(x + Math.cos(a) * 11 * s, y - 8 * s + Math.sin(a) * 8 * s, 3.4 * s, '#f59e0b');
    }
    wcCirc(x, y - 8 * s, 9 * s, '#fff'); wcCirc(x, y - 8 * s, 3.6 * s, '#ec4899');
  }
  // Detailed viewer car: type + colour + driver from name hash.
  function wcCar(x, baseY, w, name, car, t, phase) {
    var h = wcHash(name);
    var type = h % 5; // 0 sedan 1 taxi 2 SUV 3 truck 4 sports
    var col = type === 1 ? '#facc15' : CAR_COLORS[h % CAR_COLORS.length];
    var s = w / 190;
    var bob = Math.sin(t * 6 + phase) * 2.2;
    var pop = wcJoinAt[name] ? Math.min(1, (Date.now() - wcJoinAt[name]) / 450) : 1;
    s = s * (0.55 + 0.45 * pop);
    var flash = wcFlash[name] && Date.now() - wcFlash[name] < 1400;
    wcEll(x, baseY + 8 * s, w * .46, 11 * s, 'rgba(0,0,0,.35)');
    if (flash) {
      var fp = 1 + Math.sin(t * 10) * .06;
      wctx.beginPath(); wctx.ellipse(x, baseY - 52 * s, w * .56 * fp, 66 * s * fp, 0, 0, Math.PI * 2);
      wctx.lineWidth = 5; wctx.strokeStyle = 'rgba(253,224,71,.95)'; wctx.stroke();
      wctx.beginPath(); wctx.ellipse(x, baseY - 52 * s, w * .62 * fp, 74 * s * fp, 0, 0, Math.PI * 2);
      wctx.lineWidth = 3; wctx.strokeStyle = 'rgba(253,224,71,.45)'; wctx.stroke();
    }
    wctx.save(); wctx.translate(x, baseY + bob); wctx.scale(s, s);
    // exhaust puffs
    for (var e = 0; e < 3; e++) {
      var ep = ((t * 1.4 + phase + e / 3) % 1);
      wcCirc(-96 - ep * 30, -12 - ep * 12, 5 + ep * 8, 'rgba(255,255,255,' + (0.5 - ep * .42) + ')');
    }
    var bodyY = type === 4 ? -34 : -40, cabinTop = type === 2 || type === 3 ? -96 : type === 4 ? -66 : -84;
    // cabin / bed
    if (type === 3) { // pickup bed with flowers
      wctx.fillStyle = wcShade(col, .82); wcRR(-94, -72, 62, 36, 6); wctx.fill();
      for (var f = 0; f < 6; f++) wcCirc(-86 + f * 11, -74 - (f % 2) * 7, 8, ['#f472b6', '#fff', '#fbbf24'][f % 3]);
      wctx.fillStyle = col; wcRR(-30, cabinTop, 74, 62, 12); wctx.fill();
    } else if (type === 4) { // sports canopy
      wctx.beginPath(); wctx.moveTo(-52, bodyY - 4); wctx.quadraticCurveTo(-30, cabinTop, 18, cabinTop + 4);
      wctx.quadraticCurveTo(52, cabinTop + 12, 62, bodyY - 4); wctx.closePath(); wctx.fillStyle = wcShade(col, .85); wctx.fill();
    } else {
      var cx0 = type === 2 ? -72 : -58, cx1 = type === 2 ? 66 : 54;
      wctx.beginPath(); wctx.moveTo(cx0, bodyY - 2); wctx.lineTo(cx0 + 14, cabinTop + 8);
      wctx.quadraticCurveTo(cx0 + 20, cabinTop, cx0 + 34, cabinTop);
      wctx.lineTo(cx1 - 26, cabinTop); wctx.quadraticCurveTo(cx1 - 8, cabinTop + 2, cx1, bodyY - 2); wctx.closePath();
      wctx.fillStyle = col; wctx.fill();
      wctx.lineWidth = 3; wctx.strokeStyle = wcShade(col, .65); wctx.stroke();
    }
    // windows
    var winY = cabinTop + 9, winH = (bodyY - 8) - winY;
    var grad = wctx.createLinearGradient(0, winY, 0, winY + winH);
    grad.addColorStop(0, '#e0f2fe'); grad.addColorStop(1, '#7dd3fc');
    wctx.fillStyle = grad;
    if (type === 3) { wcRR(-20, winY, 54, winH, 8); wctx.fill(); }
    else if (type === 4) { wcRR(-30, winY + 4, 66, winH - 2, 10); wctx.fill(); }
    else if (type === 2) { wcRR(-58, winY, 52, winH, 7); wctx.fill(); wcRR(2, winY, 50, winH, 7); wctx.fill(); }
    else { wcRR(-44, winY, 42, winH, 7); wctx.fill(); wcRR(6, winY, 38, winH, 7); wctx.fill(); }
    // driver (+ passenger sometimes) inside window
    var skin = wcPick(WC_SKIN, h, 3), hair = wcPick(WC_HAIR, h, 7), female = (h % 2 === 0);
    var outfit = wcPick(WC_OUTFIT, h, 11);
    var drvX = type === 3 ? 8 : -22, drvY = winY + winH * .62;
    wctx.save();
    wctx.beginPath(); wctx.rect(-70, winY - 4, 140, winH + 8); wctx.clip();
    wctx.fillStyle = outfit; wcRR(drvX - 17, drvY + 12, 34, 30, 9); wctx.fill();
    wcFace(drvX, drvY - 6, 17, skin, hair, female, t, phase, flash ? 'wow' : 'joy', wcPhoto(car.viewer.photoUrl));
    if (h % 3 !== 0) { // passenger
      var pSkin = wcPick(WC_SKIN, h, 13), pHair = wcPick(WC_HAIR, h, 17);
      wctx.fillStyle = wcPick(WC_OUTFIT, h, 19); wcRR(drvX + 44, drvY + 14, 30, 28, 9); wctx.fill();
      wcFace(drvX + 59, drvY - 3, 15, pSkin, pHair, !female, t, phase + 2, 'joy', null);
    }
    wctx.restore();
    // waving arm out the window
    if (h % 2 === 1 || flash) {
      var wa = Math.sin(t * 7 + phase) * .45;
      wcLine(drvX - 14, drvY + 16, drvX - 34, drvY - 14 + wa * 16, 10, outfit);
      wcCirc(drvX - 36, drvY - 17 + wa * 16, 7.5, skin);
    }
    // body
    var bg = wctx.createLinearGradient(0, bodyY - 6, 0, 0);
    bg.addColorStop(0, wcShade(col, 1.18)); bg.addColorStop(.55, col); bg.addColorStop(1, wcShade(col, .72));
    wctx.beginPath();
    wctx.moveTo(-94, -8); wctx.lineTo(-94, bodyY + 6);
    wctx.quadraticCurveTo(-94, bodyY - 6, -78, bodyY - 6);
    wctx.lineTo(type === 4 ? 58 : 66, bodyY - 6);
    wctx.quadraticCurveTo(94, bodyY - 2, 96, -18);
    wctx.quadraticCurveTo(97, -8, 88, -8); wctx.closePath();
    wctx.fillStyle = bg; wctx.fill();
    wctx.lineWidth = 3; wctx.strokeStyle = wcShade(col, .6); wctx.stroke();
    // details: stripe, door, handle, lights, grille, bumper
    wctx.fillStyle = 'rgba(255,255,255,.35)'; wctx.fillRect(-92, bodyY + 8, 186, 6);
    if (type === 1) { // taxi checker + sign
      for (var c = 0; c < 12; c++) { wctx.fillStyle = c % 2 ? '#111827' : '#fff'; wctx.fillRect(-88 + c * 15, -22, 15, 11); }
      wctx.fillStyle = '#111827'; wcRR(-24, cabinTop - 20, 48, 19, 5); wctx.fill();
      wctx.fillStyle = '#fde047'; wctx.font = '900 14px system-ui'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
      wctx.fillText('TAXI', 0, cabinTop - 10);
    }
    if (type === 4) { // spoiler + racing stripe
      wctx.fillStyle = wcShade(col, .7); wctx.fillRect(-98, bodyY - 30, 34, 8); wctx.fillRect(-84, bodyY - 24, 7, 18);
      wctx.fillStyle = '#fff'; wctx.fillRect(-90, bodyY + 2, 182, 7);
    }
    wctx.strokeStyle = 'rgba(0,0,0,.28)'; wctx.lineWidth = 2.6;
    wcRR(-38, bodyY - 2, 62, 30, 8); wctx.stroke();
    wcLine(12, bodyY + 6, 22, bodyY + 6, 4, 'rgba(0,0,0,.45)');
    wcEll(90, bodyY + 8, 8, 6, '#fef9c3'); wcEll(-92, bodyY + 8, 6, 6, '#ef4444');
    wctx.fillStyle = '#e5e7eb'; wcRR(84, -14, 14, 9, 4); wctx.fill(); wcRR(-98, -14, 14, 9, 4); wctx.fill();
    wcWheel(-58, -6, 19, t + phase); wcWheel(58, -6, 19, t + phase);
    if (car.decorated) { wcBow(30, bodyY - 4, .8, '#ec4899'); }
    wctx.restore();
    if (car.decorated) wcBalloons(x + w * .38, baseY - 150 * s, t, phase, s);
    if (car.ai) wcPill(x, baseY + 14, name.replace(' 🤖', '') + ' 🤖', false);
    else wcPill(x, baseY + 14, name, flash);
  }
  // The bride & groom in their white convertible.
  function wcLeadCar(x, baseY, t) {
    var s = 1.72, bob = Math.sin(t * 5) * 2.4;
    wcEll(x, baseY + 12, 250, 17, 'rgba(0,0,0,.35)');
    // trailing cans on strings
    for (var i = 0; i < 5; i++) {
      var cxp = x - 185 - i * 34, cyp = baseY - 6 + Math.sin(t * 9 + i * 1.7) * 7 + i * 3;
      wcLine(x - 168, baseY - 34, cxp + 10, cyp - 12, 2.4, 'rgba(80,7,36,.5)');
      wctx.save(); wctx.translate(cxp, cyp); wctx.rotate(Math.sin(t * 8 + i) * .5);
      wctx.fillStyle = ['#f472b6', '#fbbf24', '#38bdf8', '#a78bfa', '#34d399'][i];
      wcRR(-9, -15, 18, 30, 4); wctx.fill();
      wctx.fillStyle = 'rgba(255,255,255,.75)'; wctx.fillRect(-9, -4, 18, 7);
      wctx.restore();
    }
    wctx.save(); wctx.translate(x, baseY + bob); wctx.scale(s, s);
    for (var e = 0; e < 3; e++) {
      var ep = ((t * 1.3 + e / 3) % 1);
      wcCirc(-104 - ep * 34, -12 - ep * 14, 6 + ep * 9, 'rgba(255,255,255,' + (0.55 - ep * .46) + ')');
    }
    // rear deck + seats
    wctx.fillStyle = '#fbcfe8'; wcRR(-96, -58, 192, 26, 12); wctx.fill();
    // bride (left) & groom (right), waving
    var kiss = state.finale || (wcFlash.__kiss && Date.now() - wcFlash.__kiss < 2200);
    var lean = kiss ? 7 : Math.sin(t * 2) * 2;
    // groom
    wctx.fillStyle = '#1f2937'; wcRR(18 - lean * .4, -96, 44, 52, 12); wctx.fill();
    wctx.beginPath(); wctx.moveTo(30 - lean * .4, -96); wctx.lineTo(50 - lean * .4, -96); wctx.lineTo(40 - lean * .4, -66); wctx.closePath(); wctx.fillStyle = '#fff'; wctx.fill();
    wcBow(40 - lean * .4, -88, .42, '#be123c');
    wcCirc(40 - lean * .4, -78, 3.4, '#fbbf24');
    var gWave = Math.sin(t * 6.5) * .5;
    wcLine(58 - lean * .4, -88, 84, -122 + gWave * 15, 12, '#1f2937');
    wcCirc(86, -125 + gWave * 15, 8.5, '#eeb287');
    wcFace(40 - lean * .4, -114, 21, '#eeb287', '#1f130c', false, t, 1.3, kiss ? 'love' : 'joy', null);
    // bride
    wctx.beginPath(); wctx.moveTo(-58 + lean, -44); wctx.quadraticCurveTo(-52 + lean, -96, -34 + lean, -98);
    wctx.quadraticCurveTo(-16 + lean, -96, -12 + lean, -44); wctx.closePath(); wctx.fillStyle = '#ffffff'; wctx.fill();
    wctx.lineWidth = 2.6; wctx.strokeStyle = '#f9a8d4'; wctx.stroke();
    for (var d = 0; d < 5; d++) wcCirc(-50 + lean + d * 9, -56 - (d % 2) * 8, 3.2, '#fbcfe8');
    wcLine(-50 + lean, -88, -78, -120 - gWave * 15, 11, '#f6c99b');
    wcCirc(-80, -123 - gWave * 15, 8.5, '#f6c99b');
    // veil behind bride head
    wctx.beginPath(); wctx.moveTo(-36 + lean, -142);
    wctx.quadraticCurveTo(-72 + lean, -110, -64 + lean, -58);
    wctx.quadraticCurveTo(-46 + lean, -78, -30 + lean, -96);
    wctx.quadraticCurveTo(-18 + lean, -122, -36 + lean, -142); wctx.closePath();
    wctx.fillStyle = 'rgba(255,255,255,.55)'; wctx.fill();
    wcFace(-35 + lean, -116, 21, '#f6c99b', '#4a2c14', true, t, 4.1, kiss ? 'love' : 'joy', null);
    // tiara
    wctx.beginPath(); wctx.moveTo(-50 + lean, -134); wctx.lineTo(-46 + lean, -146); wctx.lineTo(-38 + lean, -136);
    wctx.lineTo(-35 + lean, -149); wctx.lineTo(-31 + lean, -136); wctx.lineTo(-24 + lean, -146); wctx.lineTo(-20 + lean, -134);
    wctx.closePath(); wctx.fillStyle = '#fde68a'; wctx.fill();
    wctx.lineWidth = 2; wctx.strokeStyle = '#d97706'; wctx.stroke();
    wcCirc(-35 + lean, -138, 3.6, '#ec4899');
    wcBouquet(-8 + lean, -66, 1);
    // body: white convertible with pink ribbon swoosh
    var bg = wctx.createLinearGradient(0, -58, 0, 0);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(.6, '#fdf2f8'); bg.addColorStop(1, '#fbcfe8');
    wctx.beginPath();
    wctx.moveTo(-102, -8); wctx.lineTo(-102, -40);
    wctx.quadraticCurveTo(-102, -56, -82, -56); wctx.lineTo(62, -56);
    wctx.quadraticCurveTo(100, -52, 104, -24); wctx.quadraticCurveTo(105, -8, 94, -8); wctx.closePath();
    wctx.fillStyle = bg; wctx.fill();
    wctx.lineWidth = 3.4; wctx.strokeStyle = '#ec4899'; wctx.stroke();
    wctx.beginPath(); wctx.moveTo(-100, -30); wctx.quadraticCurveTo(0, -8, 102, -34);
    wctx.lineWidth = 9; wctx.strokeStyle = 'rgba(236,72,153,.75)'; wctx.stroke();
    // windshield
    wctx.beginPath(); wctx.moveTo(66, -56); wctx.lineTo(82, -92); wctx.lineTo(94, -92); wctx.lineTo(92, -56); wctx.closePath();
    wctx.fillStyle = 'rgba(186,230,253,.75)'; wctx.fill();
    wctx.lineWidth = 3; wctx.strokeStyle = '#9ca3af'; wctx.stroke();
    wcEll(98, -38, 9, 7, '#fef9c3'); wcEll(-100, -38, 7, 7, '#ef4444');
    wctx.fillStyle = '#e5e7eb'; wcRR(92, -16, 16, 10, 4); wctx.fill(); wcRR(-108, -16, 16, 10, 4); wctx.fill();
    // flower garland along the side
    for (var g = 0; g < 9; g++) {
      var gx = -84 + g * 21, gy = -48 + Math.sin(g * 1.1) * 4;
      wcCirc(gx, gy, 7.5, ['#f472b6', '#fff', '#fbbf24'][g % 3]);
      wcCirc(gx, gy, 3, '#f59e0b');
    }
    wcBow(-88, -52, .95, '#ec4899'); wcBow(84, -50, .8, '#f472b6');
    wcWheel(-62, -6, 22, t, '#f9a8d4'); wcWheel(64, -6, 22, t, '#f9a8d4');
    // JUST MARRIED plate
    wctx.fillStyle = '#fff'; wcRR(-44, 1, 88, 20, 6); wctx.fill();
    wctx.lineWidth = 2.4; wctx.strokeStyle = '#be185d'; wctx.stroke();
    wctx.fillStyle = '#be185d'; wctx.font = '900 12px system-ui'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
    wctx.fillText('♥ JUST MARRIED ♥', 0, 11.5);
    wctx.restore();
    wcBalloons(x + 215, baseY - 235, t, 2.2, 1.15);
    wcBalloons(x - 228, baseY - 215, t, 5.1, .95);
  }
  function wcBuilding(x, y, w, hgt, kind, seed) {
    var cols = ['#fde68a', '#fbcfe8', '#bae6fd', '#bbf7d0', '#fed7aa', '#e9d5ff'];
    var col = cols[seed % cols.length];
    wctx.fillStyle = col; wctx.fillRect(x, y, w, hgt);
    wctx.fillStyle = 'rgba(0,0,0,.14)'; wctx.fillRect(x, y, w, 10);
    wctx.strokeStyle = 'rgba(80,7,36,.25)'; wctx.lineWidth = 3; wctx.strokeRect(x, y, w, hgt);
    if (kind === 0) { // shop awning + sign + window
      for (var i = 0; i < 5; i++) { wctx.fillStyle = i % 2 ? '#fff' : '#ec4899'; wctx.fillRect(x + 6 + i * ((w - 12) / 5), y + 34, (w - 12) / 5, 20); }
      wctx.fillStyle = '#831843'; wcRR(x + 10, y + 8, w - 20, 22, 6); wctx.fill();
      wctx.fillStyle = '#fde68a'; wctx.font = '900 15px system-ui'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
      wctx.fillText(['CAFÉ', 'FLORIST', 'BAKERY', 'GIFTS'][seed % 4], x + w / 2, y + 20);
      wctx.fillStyle = '#e0f2fe'; wctx.fillRect(x + 12, y + 62, w - 24, hgt - 78);
      wctx.strokeStyle = '#831843'; wctx.lineWidth = 3; wctx.strokeRect(x + 12, y + 62, w - 24, hgt - 78);
      for (var f = 0; f < 4; f++) wcCirc(x + 24 + f * ((w - 48) / 3), y + hgt - 26, 8, ['#f472b6', '#fbbf24', '#fff'][f % 3]);
    } else if (kind === 1) { // church
      wctx.beginPath(); wctx.moveTo(x - 6, y + 44); wctx.lineTo(x + w / 2, y - 6); wctx.lineTo(x + w + 6, y + 44); wctx.closePath();
      wctx.fillStyle = '#9a3412'; wctx.fill();
      wctx.fillStyle = '#fff7ed'; wctx.fillRect(x + w / 2 - 15, y - 52, 30, 52);
      wctx.beginPath(); wctx.moveTo(x + w / 2 - 20, y - 52); wctx.lineTo(x + w / 2, y - 84); wctx.lineTo(x + w / 2 + 20, y - 52); wctx.closePath();
      wctx.fillStyle = '#7c2d12'; wctx.fill();
      wcLine(x + w / 2, y - 104, x + w / 2, y - 84, 5, '#fbbf24');
      wcLine(x + w / 2 - 8, y - 97, x + w / 2 + 8, y - 97, 5, '#fbbf24');
      wctx.beginPath(); wctx.arc(x + w / 2, y + 74, 21, Math.PI, 0); wctx.lineTo(x + w / 2 + 21, y + 112); wctx.lineTo(x + w / 2 - 21, y + 112); wctx.closePath();
      wctx.fillStyle = '#38bdf8'; wctx.fill();
      wctx.lineWidth = 3; wctx.strokeStyle = '#831843'; wctx.stroke();
      wcLine(x + w / 2, y + 53, x + w / 2, y + 112, 3, '#831843');
      wctx.fillStyle = '#5b3413'; wcRR(x + w / 2 - 17, y + hgt - 52, 34, 52, 14); wctx.fill();
    } else if (kind === 2) { // house
      wctx.beginPath(); wctx.moveTo(x - 8, y + 30); wctx.lineTo(x + w / 2, y - 22); wctx.lineTo(x + w + 8, y + 30); wctx.closePath();
      wctx.fillStyle = ['#b91c1c', '#7c3aed', '#0369a1'][seed % 3]; wctx.fill();
      wctx.fillStyle = '#fef9c3'; wctx.fillRect(x + 14, y + 48, 30, 34); wctx.fillRect(x + w - 44, y + 48, 30, 34);
      wctx.strokeStyle = '#831843'; wctx.lineWidth = 3; wctx.strokeRect(x + 14, y + 48, 30, 34); wctx.strokeRect(x + w - 44, y + 48, 30, 34);
      wctx.fillStyle = '#5b3413'; wcRR(x + w / 2 - 16, y + hgt - 56, 32, 56, 8); wctx.fill();
      wcCirc(x + w / 2 + 8, y + hgt - 28, 3.4, '#fbbf24');
      for (var f2 = 0; f2 < 5; f2++) wcCirc(x + 16 + f2 * ((w - 32) / 4), y + hgt - 8, 6.5, ['#f472b6', '#fff', '#fbbf24'][f2 % 3]);
    } else { // apartment block
      for (var r = 0; r < 3; r++) for (var c = 0; c < 2; c++) {
        wctx.fillStyle = (seed + r + c) % 3 ? '#fef9c3' : '#bae6fd';
        wctx.fillRect(x + 16 + c * (w / 2), y + 22 + r * 46, 34, 32);
        wctx.strokeStyle = 'rgba(80,7,36,.4)'; wctx.lineWidth = 2.6; wctx.strokeRect(x + 16 + c * (w / 2), y + 22 + r * 46, 34, 32);
      }
    }
  }
  function wcTree(x, baseY, s, t, phase) {
    wcLine(x, baseY, x, baseY - 52 * s, 13 * s, '#7c4a21');
    var sway = Math.sin(t * 1.6 + phase) * 4 * s;
    wcCirc(x + sway, baseY - 88 * s, 42 * s, '#16a34a');
    wcCirc(x - 34 * s + sway, baseY - 62 * s, 30 * s, '#22c55e');
    wcCirc(x + 34 * s + sway, baseY - 62 * s, 30 * s, '#15803d');
    wcCirc(x + sway, baseY - 112 * s, 28 * s, '#4ade80');
    for (var i = 0; i < 7; i++) wcCirc(x + sway + Math.sin(i * 2.4 + phase) * 34 * s, baseY - 78 * s + Math.cos(i * 1.9) * 30 * s, 5.5 * s, i % 2 ? '#f472b6' : '#fda4af');
  }
  function wcLamp(x, baseY, s, flip) {
    wcLine(x, baseY, x, baseY - 120 * s, 7 * s, '#334155');
    wcLine(x, baseY - 120 * s, x + flip * 30 * s, baseY - 132 * s, 6 * s, '#334155');
    wcCirc(x + flip * 34 * s, baseY - 128 * s, 15 * s, 'rgba(253,224,71,.35)');
    wcCirc(x + flip * 34 * s, baseY - 128 * s, 9 * s, '#fef9c3');
    wcBow(x, baseY - 74 * s, .55 * s, '#ec4899');
  }
  function wcDraw(now) {
    var t = now / 1000;
    var dt = Math.min(.05, wcLastT ? t - wcLastT : .016); wcLastT = t;
    var pct = partyPct();
    var speed = state.finale ? 26 : 55 + pct * 2.1;
    wcScroll = (wcScroll + speed * dt) % 100000;
    // reactions from state diffs
    if (state.honks > wcPrevHonks) { wcPrevHonks = state.honks; }
    if (state.finale && now - wcLastFw > 620) { wcLastFw = now; wcFirework(); if (Math.random() < .6) wcConfetti(16, false); }
    if (state.finale && !wcPrevFinale) wcHearts(10, WCW / 2, 300);
    wcPrevFinale = state.finale;
    if (Math.random() < dt * .8) wcParticles.push({ kind: 'petal', x: Math.random() * WCW, y: -16, vx: 14 + Math.random() * 26, vy: 34 + Math.random() * 40, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 4, w: 10, h: 6, col: '#f9a8d4', life: 7, t: 0 });

    // sky
    var sky = wctx.createLinearGradient(0, 0, 0, 340);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(.65, '#bae6fd'); sky.addColorStop(1, '#fdf2f8');
    wctx.fillStyle = sky; wctx.fillRect(0, 0, WCW, WCH);
    // sun + rays
    wcCirc(918, 86, 74, 'rgba(253,224,71,.32)'); wcCirc(918, 86, 48, '#fde047'); wcCirc(918, 86, 38, '#fef08a');
    wctx.save(); wctx.translate(918, 86); wctx.rotate(t * .12);
    for (var ri = 0; ri < 8; ri++) { wctx.rotate(Math.PI / 4); wcLine(56, 0, 74, 0, 7, 'rgba(253,224,71,.75)'); }
    wctx.restore();
    // clouds
    for (var ci = 0; ci < 5; ci++) {
      var clx = ((ci * 263 + t * (13 + ci * 4)) % (WCW + 260)) - 130, cly = 44 + (ci % 3) * 46;
      wcEll(clx, cly, 58, 24, 'rgba(255,255,255,.92)'); wcEll(clx - 38, cly + 8, 40, 18, 'rgba(255,255,255,.92)');
      wcEll(clx + 40, cly + 8, 44, 19, 'rgba(255,255,255,.92)'); wcEll(clx + 4, cly - 14, 38, 20, 'rgba(255,255,255,.95)');
    }
    // birds
    wctx.strokeStyle = 'rgba(30,58,95,.75)'; wctx.lineWidth = 3.4; wctx.lineCap = 'round';
    for (var bi = 0; bi < 4; bi++) {
      var bx = ((bi * 307 + t * 34) % (WCW + 160)) - 80, by = 92 + bi * 30 + Math.sin(t * 2 + bi) * 7, flap = Math.sin(t * 9 + bi * 2) * 7;
      wctx.beginPath(); wctx.moveTo(bx - 17, by - flap); wctx.quadraticCurveTo(bx - 6, by + 5, bx, by);
      wctx.quadraticCurveTo(bx + 6, by + 5, bx + 17, by - flap); wctx.stroke();
    }
    // distant skyline (slow parallax)
    wctx.fillStyle = 'rgba(125,160,205,.55)';
    for (var si = 0; si < 12; si++) {
      var sw = 76 + (si % 4) * 22, sh = 92 + ((si * 53) % 110);
      var sx = si * 92 - (wcScroll * .12 % 92);
      wctx.fillRect(sx, 300 - sh, sw, sh);
      wctx.fillStyle = 'rgba(255,255,255,.5)';
      for (var wy = 0; wy < 3; wy++) wctx.fillRect(sx + 12 + (wy % 2) * 30, 300 - sh + 16 + wy * 30, 15, 18);
      wctx.fillStyle = 'rgba(125,160,205,.55)';
    }
    // bunting across the top
    for (var bs = 0; bs < 2; bs++) {
      var y0 = 6 + bs * 4;
      wctx.beginPath(); wctx.moveTo(-10, y0);
      wctx.quadraticCurveTo(WCW / 2, y0 + 92, WCW + 10, y0);
      wctx.lineWidth = 3.4; wctx.strokeStyle = 'rgba(131,24,67,.65)'; wctx.stroke();
      var bcols = ['#ec4899', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#fff'];
      for (var bf = 0; bf < 15; bf++) {
        var u = (bf + .5) / 15, fx = u * WCW;
        var fy = y0 + 2 * u * (1 - u) * 92 + Math.sin(t * 3 + bf) * 2;
        wctx.beginPath(); wctx.moveTo(fx - 17, fy); wctx.lineTo(fx + 17, fy); wctx.lineTo(fx, fy + 36); wctx.closePath();
        wctx.fillStyle = bcols[(bf + bs * 3) % bcols.length]; wctx.fill();
      }
    }
    // ground: grass verges + sidewalks + road
    wctx.fillStyle = '#4ade80'; wctx.fillRect(0, 296, WCW, WCH - 296);
    wctx.fillStyle = '#22c55e';
    for (var gi = 0; gi < 26; gi++) wcEll((gi * 173) % WCW, 330 + ((gi * 211 + wcScroll) % 660), 42, 12, 'rgba(21,128,61,.35)');
    var road = wctx.createLinearGradient(150, 0, 882, 0);
    road.addColorStop(0, '#475569'); road.addColorStop(.18, '#64748b'); road.addColorStop(.82, '#64748b'); road.addColorStop(1, '#475569');
    wctx.fillStyle = road; wctx.fillRect(150, 296, 732, WCH - 296);
    wctx.fillStyle = '#e7e5e4'; wctx.fillRect(132, 296, 18, WCH - 296); wctx.fillRect(882, 296, 18, WCH - 296);
    wctx.fillStyle = 'rgba(0,0,0,.16)';
    for (var pv = 0; pv < 12; pv++) { var py = 300 + ((pv * 64 + wcScroll) % 720); wctx.fillRect(132, py, 18, 4); wctx.fillRect(882, py, 18, 4); }
    // kerb stripes
    for (var ki = 0; ki < 18; ki++) {
      var ky = 292 + ((ki * 46 + wcScroll) % 740);
      wctx.fillStyle = ki % 2 ? '#fff' : '#ec4899';
      wctx.fillRect(150, ky, 11, 42); wctx.fillRect(871, ky, 11, 42);
    }
    // lane dashes
    wctx.fillStyle = 'rgba(253,224,71,.95)';
    [333, 516, 699].forEach(function (lx) {
      for (var di = 0; di < 10; di++) {
        var dy = 300 + ((di * 84 + wcScroll * 1.6) % 750);
        wcRR(lx - 7, dy, 14, 46, 7); wctx.fill();
      }
    });
    // scrolling street furniture both sides
    var segH = 248;
    for (var side = 0; side < 2; side++) {
      for (var sgi = -1; sgi < 5; sgi++) {
        var segIdx = Math.floor(wcScroll / segH) + sgi;
        var segY = 292 + sgi * segH + (wcScroll % segH);
        var seed = Math.abs(segIdx * 7 + side * 13);
        var bx2 = side === 0 ? 8 : WCW - 132;
        if (seed % 4 === 3) wcTree(bx2 + 62, segY + 196, 1.05, t, seed);
        else wcBuilding(bx2, segY + 44, 124, 168, seed % 4, seed);
        if (sgi % 2 === 0) wcLamp(side === 0 ? 140 : WCW - 140, segY + 238, .92, side === 0 ? 1 : -1);
      }
    }
    for (var hi = 0; hi < 14; hi++) {
      var hy = 310 + ((hi * 58 + wcScroll) % 720);
      wcEll(122, hy, 11, 17, '#15803d'); wcEll(910, hy + 29, 11, 17, '#15803d');
      wcCirc(118, hy - 8, 5.5, '#f472b6'); wcCirc(128, hy + 6, 5, '#fff');
      wcCirc(906, hy + 21, 5.5, '#fbbf24'); wcCirc(916, hy + 35, 5, '#f9a8d4');
    }
    // route signpost
    wctx.fillStyle = '#831843'; wcRR(356, 250, 320, 46, 23); wctx.fill();
    wctx.lineWidth = 3; wctx.strokeStyle = '#f9a8d4'; wctx.stroke();
    wctx.fillStyle = '#fde68a'; wctx.font = '900 27px system-ui'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
    wctx.fillText((state.finale ? '🥂 RECEPTION!' : SETTINGS.stages[state.stageIndex].icon + ' ' + SETTINGS.stages[state.stageIndex].name.toUpperCase()), WCW / 2, 274);

    // lead wedding car
    wcLeadCar(WCW / 2, 496, t);

    // convoy cars in lanes
    var shown = state.carOrder.slice(0, SETTINGS.carCap);
    var lanes = shown.length > 9 ? 4 : shown.length > 4 ? 3 : Math.max(1, shown.length);
    var carW = lanes === 4 ? 158 : lanes === 3 ? 196 : 220;
    var rowPitch = lanes === 4 ? 108 : 124;
    var startY = 620;
    var rows = Math.ceil(shown.length / lanes);
    if (rows > 4) { rowPitch = Math.min(rowPitch, (WCH - startY - 58) / (rows - 1 || 1)); }
    shown.forEach(function (name, idx) {
      var row = Math.floor(idx / lanes), colI = idx % lanes;
      var inRow = Math.min(lanes, shown.length - row * lanes);
      var spacing = lanes === 4 ? 182 : lanes === 3 ? 238 : 252;
      var cx = WCW / 2 + (colI - (inRow - 1) / 2) * spacing + (row % 2 ? 14 : -14);
      var cy = startY + row * rowPitch;
      wcPos[name] = { x: cx, y: cy };
      wcCar(cx, cy, carW, name, state.cars[name], t, idx * 1.37);
    });
    if (!shown.length) {
      wctx.fillStyle = 'rgba(255,255,255,.95)'; wctx.font = '900 34px system-ui'; wctx.textAlign = 'center';
      wctx.fillText('The road is clear — comment to join the convoy!', WCW / 2, 700);
    }
    if (shown.length < state.carOrder.length) {
      wcPill(WCW / 2, WCH - 46, '+ ' + (state.carOrder.length - shown.length) + ' more cars in the roster 🚗', true);
    }
    // ghost cars pulling in at the back
    if (state.ghostCars > 0) {
      wctx.save(); wctx.globalAlpha = .55;
      for (var gh = 0; gh < Math.min(state.ghostCars, 3); gh++) {
        var gx2 = 300 + gh * 216 + Math.sin(t * 2 + gh) * 8;
        wcEll(gx2, WCH - 12, 84, 12, 'rgba(0,0,0,.3)');
        wctx.fillStyle = '#e2e8f0'; wcRR(gx2 - 82, WCH - 74, 164, 52, 16); wctx.fill();
        wctx.fillStyle = '#bae6fd'; wcRR(gx2 - 46, WCH - 104, 92, 38, 14); wctx.fill();
        wcWheel(gx2 - 48, WCH - 20, 17, t); wcWheel(gx2 + 48, WCH - 20, 17, t);
      }
      wctx.restore();
      wcPill(292, WCH - 132, '🚗 pulling in…', true);
    }
    wcPillQ.forEach(function (q) { wcPillNow(q[0], q[1], q[2], q[3]); }); wcPillQ = [];
    // particles
    wcParticles = wcParticles.filter(function (p) { return p.t < p.life; });
    wcParticles.forEach(function (p) {
      p.t += dt;
      var fade = Math.max(0, 1 - p.t / p.life);
      if (p.kind === 'spark') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; p.vx *= (1 - dt * 1.1);
        wctx.globalAlpha = fade; wcCirc(p.x, p.y, p.r, p.col);
        wcLine(p.x, p.y, p.x - p.vx * .045, p.y - p.vy * .045, p.r * .8, p.col);
      } else if (p.kind === 'ring') {
        var rr = 18 + (p.t / p.life) * 150;
        wctx.globalAlpha = fade * .8; wctx.beginPath(); wctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
        wctx.lineWidth = 4; wctx.strokeStyle = p.col; wctx.stroke();
      } else if (p.kind === 'conf' || p.kind === 'petal') {
        p.x += (p.vx + Math.sin(t * 3 + p.rot) * 34) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        wctx.save(); wctx.translate(p.x, p.y); wctx.rotate(p.rot); wctx.globalAlpha = Math.min(1, fade * 1.6);
        wctx.fillStyle = p.col;
        if (p.kind === 'petal') { wctx.beginPath(); wctx.ellipse(0, 0, p.w * .62, p.h * .62, 0, 0, Math.PI * 2); wctx.fill(); }
        else wctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        wctx.restore();
      } else if (p.kind === 'heart' || p.kind === 'note') {
        p.x += (p.vx + Math.sin(t * 4 + p.y * .02) * 22) * dt; p.y += p.vy * dt;
        wctx.globalAlpha = fade; wctx.fillStyle = p.col;
        wctx.font = '900 ' + Math.round(p.sz) + 'px system-ui'; wctx.textAlign = 'center'; wctx.textBaseline = 'middle';
        wctx.fillText(p.kind === 'heart' ? '♥' : p.ch, p.x, p.y);
      }
      wctx.globalAlpha = 1;
    });
    // finale photo flash vignette
    if (state.finale) {
      var vg = wctx.createRadialGradient(WCW / 2, 430, 240, WCW / 2, 430, 760);
      vg.addColorStop(0, 'rgba(255,255,255,0)'); vg.addColorStop(1, 'rgba(80,7,36,.42)');
      wctx.fillStyle = vg; wctx.fillRect(0, 0, WCW, WCH);
    }
    requestAnimationFrame(wcDraw);
  }
  requestAnimationFrame(wcDraw);

  // ------------------------------------------------------------ boot
  restore();
  SETTINGS.aiCars.forEach(function (name) {
    addCar({ viewer: { name: name, photoUrl: '' } }, { ai: true });
  });
  renderConvoy(); renderRoster(); renderLeaderboard(); renderHud();
  feed.push({ viewer: null, text: '💒 The wedding convoy is rolling! Comment to join with your car! 🚗💨' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'joining the convoy!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'honk honk!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'lets gooo' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 300 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'save me a spot!' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 300 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: 'party car here!' }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        stage: SETTINGS.stages[state.stageIndex].name,
        stageIndex: state.stageIndex,
        partyPoints: state.partyPoints,
        partyPct: partyPct(),
        routeNumber: state.routeNumber,
        routesCompleted: state.routesCompleted,
        finale: state.finale,
        cars: state.carOrder.length,
        realCars: realCars().length,
        convoy: state.carOrder.slice(),
        decorated: state.carOrder.filter(function (n) { return state.cars[n].decorated; }),
        honks: state.honks,
        ghostCars: state.ghostCars,
        topGifters: sortedGifters().slice(0, 3).map(function (n) {
          return { name: n, coins: state.gifters[n].coins };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state.cars = {}; state.carOrder = []; state.stageIndex = 0;
      state.partyPoints = 0; state.routeNumber = 1; state.routesCompleted = 0;
      state.finale = false; state.honks = 0; state.ghostCars = 0;
      state.gifters = {}; state.milestonesHit = {};
      state.totalLikes = 0; state.likeRemainder = 0; state.totalGifts = 0;
      state.totalComments = 0; state.totalShares = 0; state.totalFollows = 0;
      state.totalJoins = 0;
      finaleEl.classList.add('hidden');
      wcParticles = []; wcFlash = {}; wcJoinAt = {}; wcPrevHonks = 0;
      cooldowns.reset();
      store.clear();
      SETTINGS.aiCars.forEach(function (name) {
        addCar({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderConvoy(); renderRoster(); renderLeaderboard(); renderHud();
    }
  });
})();

/* ===== PASS-2 JUICE LAYER (presentation only — scoring/mechanics untouched) ===== */
(function(){
'use strict';
var CFG={"scene": "wc-scene", "canvas": "wc-canvas", "feed": "wc-feed", "lb": "wc-leaderboard", "cta": "wc-cta", "a": "#ffadd8", "b": "#ffda91", "glyphs": ["🌸", "💗", "🎉", "✨"], "faces": ["🥰", "😍", "👰"], "prompt": "💬 Comment to join the convoy with YOUR car! 🚗💨", "attract": ["1️⃣ Comment — your car joins the convoy", "2️⃣ ❤️ Likes = honk waves · comment again to move up", "3️⃣ 🎁 Big gift = fireworks for the couple!"], "fl": {"comment": "🚗 joins the convoy!", "giftS": "🎊 confetti!", "giftM": "🌸 petals + horns!", "giftL": "🎆 FIREWORKS!", "like": "📯 honk wave!", "share": "🔁 +5 party!", "follow": "🎀 ribbon car!"}, "base": 587, "wave": "sine", "gentle": 0,hero:function(s){return [Math.round(s.partyPct)+'%','🎉 PARTY METER · '+s.stage];},tension:function(s){if(s.partyPct>=75&&!s.finale) return '🎆 Almost there — one big gift to the finale!'; if(s.cars>=15) return '🚗💨 Convoy of '+s.cars+' cars rolling!'; return '';},recapKey:function(s){return 'r'+s.routesCompleted+(s.finale?'f':'');},recap:function(s){return '💒 RECEPTION ARRIVED! Routes done: '+s.routesCompleted+' · '+s.cars+' cars in the photo';}};
var scene=document.getElementById(CFG.scene); if(!scene||!window.TikLive) return;
if(getComputedStyle(scene).position==='static') scene.style.position='relative';
var cv=document.createElement('canvas'); cv.className='p2-fx'; scene.appendChild(cv);
var ctx=cv.getContext('2d'); var W=0,H=0;
function size(){W=cv.width=scene.clientWidth||1032;H=cv.height=scene.clientHeight||900;}
size(); window.addEventListener('resize',size);
var hero=document.createElement('div');hero.className='p2-hero';
hero.innerHTML='<div class="p2-hero-num">—</div><div class="p2-hero-lab"></div>';scene.appendChild(hero);
var tension=document.createElement('div');tension.className='p2-tension hidden';scene.appendChild(tension);
var prompt=document.createElement('div');prompt.className='p2-prompt';prompt.textContent=CFG.prompt;scene.appendChild(prompt);
var comboEl=document.createElement('div');comboEl.className='p2-combo hidden';scene.appendChild(comboEl);
var recapEl=document.createElement('div');recapEl.className='p2-recap hidden';scene.appendChild(recapEl);
var attract=document.createElement('div');attract.className='p2-attract';
attract.innerHTML='<div class="p2-attract-title">👋 NEW HERE? HOW IT WORKS</div>'+CFG.attract.map(function(s,i){return '<div class="p2-step" data-i="'+i+'">'+s+'</div>';}).join('');
scene.appendChild(attract);
var mute=document.createElement('button');mute.className='p2-mute';mute.title='Sound on/off';
function muteLabel(){mute.textContent=TikLive.audio.isMuted()?'🔇':'🔊';} muteLabel();
mute.addEventListener('click',function(){TikLive.audio.setMuted(!TikLive.audio.isMuted());muteLabel();});
scene.appendChild(mute);
/* --- synth SFX tiers (own scale per game, respects engine mute) --- */
var AC=null;
function tone(f,d,type,g,delay,slide){ if(TikLive.audio.isMuted())return;
 try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)(); if(AC.state==='suspended')AC.resume();
 var t=AC.currentTime+(delay||0),o=AC.createOscillator(),gn=AC.createGain();
 o.type=type||CFG.wave;o.frequency.setValueAtTime(f,t);
 if(slide)o.frequency.exponentialRampToValueAtTime(slide,t+d);
 gn.gain.setValueAtTime(g||0.05,t);gn.gain.exponentialRampToValueAtTime(0.001,t+d);
 o.connect(gn);gn.connect(AC.destination);o.start(t);o.stop(t+d+0.03);}catch(e){} }
function sfx(kind,tier,chain){ var b=CFG.base,up=Math.pow(2,Math.min(chain||0,8)/12);
 if(kind==='comment')tone(b*1.5*up,0.09,CFG.wave,0.025,0,b*2*up);
 else if(kind==='like')tone(b*2,0.07,'sine',0.02);
 else if(kind==='share'||kind==='follow'){tone(b,0.12,CFG.wave,0.04);tone(b*1.5,0.16,CFG.wave,0.04,0.08);}
 else if(kind==='gift'){ var n=tier==='large'?5:tier==='medium'?3:2;
   for(var i=0;i<n;i++)tone(b*Math.pow(2,[0,4,7,12,16][i]/12)*up,0.22,CFG.wave,0.05,i*0.09);
   if(tier==='large'&&!CFG.gentle)tone(b/2,0.4,'sine',0.09,0,b/4); }
 else if(kind==='recap'){[0,4,7,12].forEach(function(s,i){tone(b*Math.pow(2,s/12),0.35,'triangle',0.055,i*0.13);});}
 else if(kind==='leader')tone(b*2,0.18,'triangle',0.05,0,b*3); }
/* --- particles w/ gravity, floating text, ambient parallax --- */
var parts=[],floats=[],rings=[],shake=0,squash=0,flash=0;
var ambient=[]; for(var i=0;i<26;i++)ambient.push({x:Math.random(),y:Math.random(),d:i%2,ph:Math.random()*6.28,sp:0.4+Math.random()*0.8,g:CFG.glyphs[i%CFG.glyphs.length]});
function burst(x,y,n,power){ for(var i=0;i<n;i++){var a=Math.random()*6.28,v=(0.5+Math.random())*power;
 parts.push({x:x,y:y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-power*0.55,g:CFG.gentle?0.05:0.16+Math.random()*0.08,
 rot:Math.random()*6.28,vr:(Math.random()-0.5)*0.25,life:1,decay:0.012+Math.random()*0.012,
 size:15+Math.random()*19,glyph:CFG.glyphs[(Math.random()*CFG.glyphs.length)|0]});}
 if(parts.length>150)parts.splice(0,parts.length-150); }
function floatText(txt,x,y,big,color){ var est=txt.length*(big?24:17);x=Math.max(est/2+10,Math.min(W-est/2-10,x)); floats.push({txt:txt,x:x,y:y,life:1,big:!!big,color:color||'#fff',vy:CFG.gentle?-0.55:-1.15});
 if(floats.length>6)floats.shift(); }
var gameCanvas=document.getElementById(CFG.canvas);
function applyShake(){ if(!gameCanvas)return;
 var dx=(Math.random()-0.5)*shake,dy=(Math.random()-0.5)*shake;
 var sy=1-squash*0.045,sx=1+squash*0.03;
 gameCanvas.style.transform='translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')';
 gameCanvas.style.transformOrigin='50% 100%'; }
var lastT=performance.now();
function frame(now){ requestAnimationFrame(frame); var dt=Math.min(50,now-lastT)/16.7; lastT=now;
 if(!W||document.hidden)return; ctx.clearRect(0,0,W,H); var t=now/1000;
 /* parallax ambient: far layer small/slow, near layer bigger/faster */
 ambient.forEach(function(p){ var drift=(p.y+t*0.008*p.sp*(p.d?1.8:0.7))%1;
   var x=(p.x+Math.sin(t*p.sp+p.ph)*0.012*(p.d?2:1))*W, y=(CFG.gentle?1-drift:drift)*H;
   ctx.save();ctx.globalAlpha=p.d?0.16:0.08;ctx.font=(p.d?30:18)+'px serif';
   ctx.textAlign='center';ctx.fillText(p.g,x,y);ctx.restore(); });
 /* light sweep */
 var sw=((t*0.05)%1.6)-0.3, grd=ctx.createLinearGradient(sw*W,0,(sw+0.25)*W,H);
 grd.addColorStop(0,'rgba(255,255,255,0)');grd.addColorStop(0.5,'rgba(255,255,255,0.05)');grd.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=grd;ctx.fillRect(0,0,W,H);
 /* anticipation rings */
 rings=rings.filter(function(r){return r.life>0;});
 rings.forEach(function(r){r.life-=0.045*dt;ctx.save();ctx.globalAlpha=Math.max(0,r.life)*0.9;
  ctx.strokeStyle=CFG.a;ctx.lineWidth=5;ctx.beginPath();
  ctx.arc(r.x,r.y,30+(1-r.life)*r.max,0,6.29);ctx.stroke();ctx.restore();});
 /* particles */
 parts=parts.filter(function(p){return p.life>0&&p.y<H+60;});
 parts.forEach(function(p){p.vy+=p.g*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.life-=p.decay*dt;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.globalAlpha=Math.min(1,p.life*1.6);
  ctx.font=p.size+'px serif';ctx.textAlign='center';ctx.fillText(p.glyph,0,0);ctx.restore();});
 /* floating score text w/ squash-pop */
 floats=floats.filter(function(f){return f.life>0;});
 floats.forEach(function(f){f.y+=f.vy*dt;f.life-=0.017*dt;
  var age=1-f.life,pop=age<0.18?0.6+ (age/0.18)*0.55:1.15-Math.min(0.15,(age-0.18)*0.4);
  ctx.save();ctx.translate(f.x,f.y);ctx.scale(pop,2-pop>1.25?1.25:2-pop);
  ctx.globalAlpha=Math.min(1,f.life*2);ctx.font='900 '+(f.big?42:28)+'px system-ui,sans-serif';
  ctx.textAlign='center';ctx.lineWidth=7;ctx.strokeStyle='rgba(0,0,0,0.65)';
  ctx.strokeText(f.txt,0,0);ctx.fillStyle=f.color;ctx.fillText(f.txt,0,0);ctx.restore();});
 if(flash>0){ctx.fillStyle='rgba(255,240,200,'+(flash*0.35)+')';ctx.fillRect(0,0,W,H);flash-=0.06*dt;}
 if(shake>0.2||Math.abs(squash)>0.02){applyShake();shake*=Math.pow(0.82,dt);squash*=Math.pow(0.80,dt);
  if(shake<=0.2&&Math.abs(squash)<=0.02&&gameCanvas)gameCanvas.style.transform='';}
}
requestAnimationFrame(frame);
/* --- combo chain --- */
var chain=0,lastEv=0,lastBlip=0,interacted=false,idleSince=Date.now();
function bumpCombo(now){ chain=(now-lastEv<3500)?chain+1:1; lastEv=now;
 if(chain>=3){comboEl.textContent=CFG.gentle?('🤍 x'+chain+' TOGETHER'):('🔥 x'+chain+' COMBO');comboEl.classList.remove('hidden');
  comboEl.classList.remove('p2-pop');void comboEl.offsetWidth;comboEl.classList.add('p2-pop');}
 else comboEl.classList.add('hidden'); }
setInterval(function(){ if(Date.now()-lastEv>3500){chain=0;comboEl.classList.add('hidden');}
 /* attract teaching: show until first interaction, re-show after 45s idle */
 var show=!interacted||(Date.now()-idleSince>45000);
 attract.classList.toggle('hidden',!show);
 if(show){var step=((Date.now()/2600)|0)%3;
  attract.querySelectorAll('.p2-step').forEach(function(el,i){el.classList.toggle('on',i===step);});}
},400);
/* --- event reactions: anticipation -> burst -> follow-through --- */
TikLive.on('*',function(ev){ var now=Date.now(); interacted=true; idleSince=now;
 var name=(ev.viewer&&ev.viewer.name)||'Viewer';
 var x=W*(0.25+Math.random()*0.5), y=H*(0.35+Math.random()*0.3);
 if(ev.type==='gift'){ bumpCombo(now); var tier=ev.tier||'small';
   var label=tier==='large'?CFG.fl.giftL:tier==='medium'?CFG.fl.giftM:CFG.fl.giftS;
   var face=tier==='large'?CFG.faces[2]:tier==='medium'?CFG.faces[1]:CFG.faces[0];
   var wind=tier==='large'?450:tier==='medium'?300:0;
   if(wind){rings.push({x:x,y:y,life:1,max:tier==='large'?190:120});
     floatText(face+' '+name+'…',x,y-70,tier==='large',CFG.a);}
   setTimeout(function(){ sfx('gift',tier,chain);
     burst(x,y,tier==='large'?22:tier==='medium'?13:7,tier==='large'?7.5:tier==='medium'?5:3.2);
     floatText(name+' '+label,x,y-40,tier!=='small',tier==='large'?CFG.a:'#fff');
     if(!CFG.gentle){shake=tier==='large'?16:tier==='medium'?8:3;squash=tier==='large'?1:0.55;}
     else squash=0.25;
     if(tier==='large')flash=1;
     hero.classList.remove('p2-pop');void hero.offsetWidth;hero.classList.add('p2-pop');
   },wind);
 } else if(ev.type==='comment'){ bumpCombo(now);
   if(now-lastBlip>350){sfx('comment',null,chain);lastBlip=now;}
   burst(x,y,4,2.0); if(chain%2===1)floatText(name+' '+CFG.fl.comment,x,y,false,CFG.b);
 } else if(ev.type==='like'){ if(now-lastBlip>600){sfx('like');lastBlip=now;}
   burst(W*(0.15+Math.random()*0.7),H*0.75,Math.min(10,3+((ev.count||1)/10|0)),2.6);
 } else if(ev.type==='share'||ev.type==='follow'){ bumpCombo(now); sfx(ev.type,null,chain);
   burst(x,y,16,4.2); floatText(name+' '+(ev.type==='share'?CFG.fl.share:CFG.fl.follow),x,y-30,true,CFG.b);
   squash=CFG.gentle?0.2:0.6;
 } else if(ev.type==='join'){ floatText('👋 '+name,x,H*0.8,false,'#fff'); }
});
/* --- hero counter (count-up tween), tension, recap, rank-change --- */
var lastLeaderFloat=0; var heroNum=hero.querySelector('.p2-hero-num'),heroLab=hero.querySelector('.p2-hero-lab');
var shownVal=null,targetVal=null,prevRecapKey=null,prevLeader='',recapTimer=0;
function state(){ try{return window.__tiklive.state();}catch(e){return null;} }
setInterval(function(){ var s=state(); if(!s)return;
 try{ var h=CFG.hero(s); heroLab.textContent=h[1];
   var m=String(h[0]).match(/-?\d[\d,]*/);
   if(m&&String(h[0]).replace(/[\d,]+/g,'#').split('#').length<=2){
     targetVal=parseFloat(m[0].replace(/,/g,''));
     if(shownVal===null)shownVal=targetVal;
     heroNum.dataset.tpl=String(h[0]).replace(/[\d,]+/,'{n}');
   } else { heroNum.textContent=h[0]; shownVal=targetVal=null; }
 }catch(e){}
 try{ var tn=CFG.tension(s)||'';
   tension.textContent=tn; tension.classList.toggle('hidden',!tn);
 }catch(e){}
 try{ var k=CFG.recapKey(s);
   if(prevRecapKey!==null&&k&&k!==prevRecapKey){ var txt=CFG.recap(s);
     recapEl.textContent=txt; recapEl.classList.remove('hidden');
     recapEl.classList.remove('p2-pop');void recapEl.offsetWidth;recapEl.classList.add('p2-pop');
     sfx('recap'); burst(W*0.18,H*0.55,CFG.gentle?10:24,6); burst(W*0.82,H*0.55,CFG.gentle?10:24,6);
     if(!CFG.gentle)shake=10; flash=0.8;
     clearTimeout(recapTimer); recapTimer=setTimeout(function(){recapEl.classList.add('hidden');},5200);
   }
   if(k)prevRecapKey=k; else if(prevRecapKey===null)prevRecapKey='';
 }catch(e){}
 var lb=document.getElementById(CFG.lb);
 if(lb&&lb.children.length){ var lead=(lb.children[0].textContent||'').replace(/\s+/g,' ').trim();
   if(prevLeader&&lead&&lead!==prevLeader){ lb.classList.remove('p2-rankflash');void lb.offsetWidth;
     lb.classList.add('p2-rankflash'); if(Date.now()-lastLeaderFloat>3000){lastLeaderFloat=Date.now();floatText(CFG.gentle?'🕊️ with gratitude':'👑 NEW LEADER!',W/2,H*0.30,true,CFG.a);sfx('leader');} }
   if(lead)prevLeader=lead; }
},300);
setInterval(function(){ if(targetVal===null||shownVal===null)return;
 var d=targetVal-shownVal; if(Math.abs(d)<0.6){shownVal=targetVal;}
 else shownVal+=d*(Math.abs(d)>25?0.65:0.38);
 heroNum.textContent=(heroNum.dataset.tpl||'{n}').replace('{n}',Math.round(shownVal).toLocaleString('en-US'));
},50);
})();
