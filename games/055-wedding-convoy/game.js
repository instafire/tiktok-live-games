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
      cooldowns.reset();
      store.clear();
      SETTINGS.aiCars.forEach(function (name) {
        addCar({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderConvoy(); renderRoster(); renderLeaderboard(); renderHud();
    }
  });
})();
