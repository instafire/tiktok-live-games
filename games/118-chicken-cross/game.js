/* Chicken Cross — voxel road-crossing runner. The chicken hops lane
   by lane across grass, roads, rivers and train tracks. Help gifts
   make it fly forward; sabotage gifts send a car with the gifter's
   name at it. Hit, drowned or eagle-snatched ends the run; reaching
   the far side is celebrated; either way a new chicken spawns. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every value the prompt flags "not stated / suggested default" is an
  // editable entry here. TEST-SHORTENED values keep the real-stream
  // value in the comment beside them.
  var SETTINGS = {
    gameId: '118-chicken-cross',
    // Gift help-vs-sabotage mapping (not stated on the source page).
    // Default 'cheapSabotage': small gifts troll (named car), medium /
    // large gifts help (fly forward), 2000+ is a golden mega-flight.
    // Flip to 'cheapHelp' to invert it: small helps, medium/large send
    // cars, 2000+ sends a two-car wave.
    giftMode: 'cheapSabotage',
    megaCoinsThreshold: 2000,
    flyLanes: { small: 2, medium: 2, large: 3, mega: 5 },
    sabotageCarSpeed: 2.1,        // columns/sec toward the chicken
    sabotageCarCap: 3,            // concurrent named cars; overflow
                                  // queues FIFO — paid gifts never drop
    goalLanes: 22,                // TEST-SHORTENED far-side finish
                                  // (real: 0 = endless, distance is the
                                  // score, milestones celebrate instead)
    milestones: [10],             // TEST-SHORTENED (real: [10, 25, 50])
    ceremonyMs: 4500,             // TEST-SHORTENED (real: 5000 recap /
                                  // countdown before the new chicken)
    // Unattended fallback: autopilot hops the chicken safely so an OBS
    // source never stalls. Streamer keys/buttons always pre-empt (and
    // pause autopilot briefly); gifts never trigger the fallback.
    autopilot: true,
    autoHopMs: 750,               // autopilot hop cadence
    streamerOverrideMs: 6000,     // autopilot pause after streamer input
    eagleMs: 12000,               // idle too long -> eagle swoops
                                  // (prompt suggested default: 10000)
    likeHopEvery: 100,            // every 100 likes = one free hop
    trafficSpeed: 1.0,            // ambient car speed multiplier
    difficultyRampPerLane: 0.012, // traffic speeds up with distance
    flightMs: 750,                // fly-forward animation duration
    giftGapMs: 400,               // FIFO gift queue pacing
    contributorStripSize: 8,
    rngSeed: 118,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var COLS = 7;
  var LANE_H = 96;
  var DEATH_LABEL = {
    car: '🚗 flattened by traffic', sabotage: '🚗 flattened by a named car',
    train: '🚂 flattened by the train', river: '🌊 fell in the river',
    eagle: '🦅 snatched by the eagle'
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'run',               // run -> ceremony -> run …
      runNumber: 1,
      distance: 0,                // lanes crossed this run
      bestDistance: 0,            // persisted
      runsCompleted: 0,           // far-side finishes, persisted
      runsEnded: 0,
      chickenX: 3,                // column 0..6 (float while log-drifting)
      visualLane: 0,
      hopAt: 0,
      flying: null,               // {from,to,startedAt,by,mega}
      flightQueue: [],            // help gifts FIFO, never dropped
      pendingHops: [],            // like/share hops FIFO
      giftQueue: [], nextGiftAt: 0,
      sabotageCars: [],           // {lane,x,dir,speed,name,counted}
      sabotageQueue: [],          // overflow named cars, never dropped
      lanes: {},                  // generated lane cache by index
      helpers: {}, saboteurs: {}, viewers: {},
      strip: [],                  // [{name, side}] contributor strip
      helpedCount: 0, sabotagedCount: 0,
      cheers: 0, hearts: 0, nearMisses: 0,
      likeProgress: 0,
      milestonesHit: [],
      outcome: null,              // 'far-side' | death cause
      killer: null,
      runStartedAt: Date.now(),
      lastProgressAt: Date.now(),
      nextAutoHopAt: Date.now() + SETTINGS.autoHopMs,
      streamerOverrideUntil: 0,
      ceremonyEndsAt: 0,
      landingGraceUntil: 0,
      lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var helpersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var saboteursBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var goalBar = TikLive.progressBar('🏁 TO THE FAR SIDE');
  var likeBar = TikLive.progressBar('❤️ LIKE HOP');
  var $ = function (id) { return document.getElementById(id); };
  $('cc-feed').appendChild(feed.root);
  $('cc-helpers').appendChild(helpersBoard.root);
  $('cc-saboteurs').appendChild(saboteursBoard.root);
  $('cc-goal-bar').appendChild(goalBar.root);
  $('cc-like-bar').appendChild(likeBar.root);
  var canvas = $('cc-canvas');
  // Pass-2 juice (presentation only).
  var shakeUntil = 0, shakeAmp = 0;
  var canvasFloats = [], prevBoardOrder = {}, shownBoardVals = {};
  var hopStreak = 0, hopStreakUntil = 0, lastHopStreakAt = 0;
  var attractStep = 0, lastAttractAt = 0;
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(210, Math.min(822, x)), y: y,
      vy: -150, born: now(), life: 1700, color: color || '#fff', size: size || 46 });
    if (canvasFloats.length > 20) canvasFloats.shift();
  }
  var ctx = canvas.getContext('2d');

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function laneRng(i) {
    var seed = (SETTINGS.rngSeed * 2654435761 + i * 40503) >>> 0;
    return function () {
      seed = (seed + 0x6D2B79F5) >>> 0;
      var t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function setStatus(t) { $('cc-status').textContent = t; }
  function setMoment(t) { $('cc-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('cc-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer, side) {
    if (!state.viewers[viewer.name]) {
      state.viewers[viewer.name] = { name: viewer.name,
        photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    } else if (viewer.photoUrl) {
      state.viewers[viewer.name].photoUrl = viewer.photoUrl;
    }
    if (side) {
      var found = null;
      state.strip.forEach(function (s) { if (s.name === viewer.name) found = s; });
      if (found) found.side = side;
      else {
        state.strip.push({ name: viewer.name, side: side });
        if (state.strip.length > SETTINGS.contributorStripSize) state.strip.shift();
      }
      renderStrip();
    }
    return state.viewers[viewer.name];
  }
  function boardRows(scores) {
    return Object.keys(scores).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: Math.round(scores[name]) };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function confetti(n, glyphs) {
    var fx = $('cc-fx');
    glyphs = glyphs || ['🪶', '✨', '🎉', '⭐'];
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'cc-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%';
      d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2900); })(d);
    }
  }
  function floatingText(text) {
    var el = document.createElement('div');
    el.className = 'cc-float';
    el.textContent = text;
    el.style.left = (28 + rng() * 44) + '%';
    el.style.top = (34 + rng() * 24) + '%';
    $('cc-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 2700);
  }
  function renderStrip() {
    $('cc-strip').innerHTML = state.strip.map(function (s) {
      var v = state.viewers[s.name] || { name: s.name, photoUrl: '' };
      return '<span class="cc-chip' + (s.side === 'saboteur' ? ' sab' : '') + '">' +
        TikLive.avatarHTML(v, 30) + (s.side === 'saboteur' ? '🚗 ' : '🪽 ') +
        TikLive.escapeHtml(s.name) + '</span>';
    }).join('');
  }

  // ------------------------------------------------------------ lanes
  function laneAt(i) {
    if (state.lanes[i]) return state.lanes[i];
    var r = laneRng(i);
    var type;
    if (i <= 0) type = 'grass';
    else if (SETTINGS.goalLanes > 0 && i >= SETTINGS.goalLanes) type = 'grass';
    else if (i % 8 === 7) type = 'track';
    else {
      var roll = r();
      if (roll < 0.42) type = 'road';
      else if (roll < 0.64 && laneAt(i - 1).type !== 'river') type = 'river';
      else type = 'grass';
    }
    var dir = r() < 0.5 ? 1 : -1;
    var lane = {
      index: i, type: type, dir: dir,
      speed: (0.85 + r() * 0.75) * SETTINGS.trafficSpeed,
      cars: [], logs: [],
      decoCol: Math.floor(r() * COLS),
      deco: ['🌳', '🌲', '🌻', '🪨', '🌷'][Math.floor(r() * 5)],
      trainX: -8, trainActive: false,
      nextTrainAt: now() + 2500 + r() * 7000
    };
    if (type === 'road') {
      var start = r() * 5 - 1;
      lane.cars = [start, start + 4.6];
    }
    if (type === 'river') {
      lane.speed = 0.5 + r() * 0.25;
      var ls = r() * 4 - 0.5;
      lane.logs = [ls, ls + 4.6]; // always logs — never a zero-log river
    }
    state.lanes[i] = lane;
    return lane;
  }
  function logAt(lane, x) {
    var found = null;
    lane.logs.forEach(function (lx) {
      if (Math.abs(x - lx) <= 1.25) found = lx;
    });
    return found;
  }
  function dangerOnLane(laneIdx, x, radius) {
    var lane = laneAt(laneIdx);
    var danger = false;
    if (lane.type === 'road') {
      lane.cars.forEach(function (cx) {
        if (Math.abs(cx - x) < radius) danger = true;
      });
    }
    if (lane.type === 'track' && lane.trainActive &&
        Math.abs(lane.trainX - x) < radius + 2.4) danger = true;
    state.sabotageCars.forEach(function (car) {
      if (car.lane === laneIdx && Math.abs(car.x - x) < radius) danger = true;
    });
    return danger;
  }

  // ------------------------------------------------------------ run lifecycle
  function startRun(reason) {
    state.phase = 'run';
    state.distance = 0;
    state.chickenX = 3;
    state.visualLane = 0;
    state.flying = null;
    state.sabotageCars = [];
    state.lanes = {};
    state.milestonesHit = [];
    state.outcome = null;
    state.killer = null;
    state.runStartedAt = now();
    state.lastProgressAt = now();
    state.nextAutoHopAt = now() + SETTINGS.autoHopMs;
    $('cc-ceremony').classList.add('hidden');
    $('cc-ceremony').classList.remove('dead');
    setBanner('🐔 RUN #' + state.runNumber + ' — WHY DID THE CHICKEN CROSS?');
    setStatus(reason || '🐔 New chicken, fresh road. Help it fly — or send a car!');
    setMoment(SETTINGS.giftMode === 'cheapSabotage'
      ? '🎁 small = car · med/large = fly · ❤️ ' +
        SETTINGS.likeHopEvery + ' likes = hop · 🔁 share = hop · 💬 go = cheer'
      : '🎁 small = fly · med/large = car · ❤️ ' +
        SETTINGS.likeHopEvery + ' likes = hop · 🔁 share = hop · 💬 go = cheer');
    feed.push({ text: '🐔 Run #' + state.runNumber + ' started' });
    TikLive.audio.pop();
    render();
  }
  function endRun(won, cause, killer) {
    state.phase = 'ceremony';
    state.outcome = won ? 'far-side' : cause;
    state.killer = killer || null;
    state.runsEnded++;
    if (won) state.runsCompleted++;
    if (state.distance > state.bestDistance) state.bestDistance = state.distance;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    var secs = Math.round((now() - state.runStartedAt) / 1000);
    var topHelper = boardRows(state.helpers)[0];
    var topSab = boardRows(state.saboteurs)[0];
    if (won) {
      setBanner('🏁🐔 THE CHICKEN MADE IT TO THE FAR SIDE! 🐔🏁', 'done');
      setStatus('🎉 Victory dance! ' + state.distance + ' lanes crossed in ' + secs + 's.');
      $('cc-ceremony-emoji').textContent = '🐔🏁🎉';
      $('cc-ceremony-title').textContent = 'FAR SIDE REACHED!';
      TikLive.audio.fanfare();
      confetti(30, ['🪶', '🎉', '⭐', '🏁']);
    } else {
      setBanner('💥 ' + DEATH_LABEL[cause].toUpperCase() + ' 💥', 'danger');
      setStatus('🪶 Run over at lane ' + state.distance +
        (killer ? ' — ' + killer + ' did it!' : '.') + ' New chicken soon…');
      $('cc-ceremony-emoji').textContent = cause === 'river' ? '🌊🐔💦'
        : cause === 'eagle' ? '🦅🐔' : '🚗🐔💥';
      $('cc-ceremony-title').textContent = 'RUN OVER!';
      $('cc-ceremony').classList.add('dead');
      TikLive.audio.thud();
      TikLive.audio.sad();
      confetti(14, ['🪶', '🪶', '💨']);
    }
    $('cc-ceremony-sub').textContent = 'Run #' + state.runNumber + ': ' +
      state.distance + ' lanes in ' + secs + 's' +
      (killer ? ' · ended by ' + killer : '') +
      ' · best ' + state.bestDistance;
    $('cc-ceremony-stand').innerHTML =
      '🪽 Top helper: <b>' + TikLive.escapeHtml(topHelper ? topHelper.name : '—') +
      '</b> (' + (topHelper ? topHelper.value : 0) + ' lanes)<br>' +
      '🚗 Top saboteur: <b>' + TikLive.escapeHtml(topSab ? topSab.name : '—') +
      '</b> (' + (topSab ? topSab.value : 0) + ' cars)<br>' +
      '🏁 Far-side finishes: <b>' + state.runsCompleted + '</b> · a new chicken spawns shortly…';
    addShake(won ? 9 : 15, won ? 460 : 620);
    canvasFloat(won ? '🏁 MADE IT!' : '💥 SPLAT!', 516, 300,
      won ? '#86efac' : '#fca5a5', 84);
    $('cc-ceremony-recap').textContent = '📊 Run recap: ' + state.nearMisses +
      ' near misses · ' + state.cheers + ' cheers · ' +
      TikLive.fmtNum(state.totalGifts) + ' gifts · ' +
      TikLive.fmtNum(state.totalLikes) + ' likes';
    $('cc-ceremony').classList.remove('hidden');
    feed.push({ text: won ? '🏁 Far side reached — ' + state.distance + ' lanes!'
      : DEATH_LABEL[cause] + ' at lane ' + state.distance });
    save();
    render();
  }
  function checkMilestonesAndGoal() {
    SETTINGS.milestones.forEach(function (m) {
      if (state.distance >= m && state.milestonesHit.indexOf(m) === -1) {
        state.milestonesHit.push(m);
        setMoment('🎉 Milestone: ' + m + ' lanes crossed! Victory dance!');
        feed.push({ text: '🎉 milestone ' + m + ' lanes' });
        TikLive.audio.fanfare();
        confetti(16);
        canvasFloat('🎉 ' + m + ' LANES!', 516, 260, '#fde047', 66);
      }
    });
    if (SETTINGS.goalLanes > 0 && state.distance >= SETTINGS.goalLanes &&
        state.phase === 'run') {
      endRun(true, 'far-side', null);
      return true;
    }
    return false;
  }
  function hopForward(cause) {
    if (state.phase !== 'run' || state.flying) return false;
    state.distance++;
    state.hopAt = now();
    state.lastProgressAt = now();
    state.landingGraceUntil = now() + 320;
    TikLive.audio.beep(740 + (state.distance % 5) * 60, 90); // bawk-ish
    // near-miss: dodged a named car by one lane
    state.sabotageCars.forEach(function (car) {
      if (!car.counted && car.lane === state.distance - 1 &&
          Math.abs(car.x - state.chickenX) < 1.6) {
        car.counted = true;
        state.nearMisses++;
        setMoment('😱 Near miss! ' + car.name + '’s car whiffed past the chicken!');
        addShake(6, 340);
        canvasFloat('😱 NEAR MISS!', 516, 300, '#fca5a5', 58);
        feed.push({ text: '😱 near miss vs ' + car.name + '’s car' });
        TikLive.audio.beep(1560, 160);
      }
    });
    hopStreak = (now() - lastHopStreakAt < 3200) ? hopStreak + 1 : 1;
    lastHopStreakAt = now(); hopStreakUntil = now() + 3200;
    if (hopStreak >= 4) canvasFloat('🐔 HOP STREAK x' + hopStreak, 516, 150, '#86efac', 50);
    if (cause) state.lastEvent = 'hop:' + cause;
    checkMilestonesAndGoal();
    render();
    return true;
  }
  function sidestep(dx, cause) {
    if (state.phase !== 'run' || state.flying) return false;
    var nx = Math.max(0, Math.min(COLS - 1, Math.round(state.chickenX) + dx));
    if (nx === Math.round(state.chickenX)) return false;
    state.chickenX = nx;
    state.hopAt = now();
    state.landingGraceUntil = now() + 320;
    TikLive.audio.beep(620, 80);
    if (cause) state.lastEvent = 'sidestep:' + cause;
    render();
    return true;
  }
  function startFlight(flight) {
    var target = state.distance + flight.lanes;
    // Wings carry over a logless river landing — never a cheap drown.
    var guard = 0;
    while (guard++ < 4) {
      var lane = laneAt(target);
      if (lane.type === 'river' && logAt(lane, state.chickenX) === null) target++;
      else break;
    }
    state.flying = { from: state.distance, to: target, startedAt: now(),
      by: flight.by, mega: !!flight.mega };
    state.lastProgressAt = now();
    setStatus((flight.mega ? '🌟 GOLDEN FLIGHT! ' : '🪽 ') + flight.by +
      ' flies the chicken forward ' + flight.lanes + ' lanes!');
    feed.push({ viewer: state.viewers[flight.by],
      text: (flight.mega ? '🌟 golden flight +' : '🪽 fly forward +') + flight.lanes });
    TikLive.audio.chaChing();
    canvasFloat((flight.mega ? '🌟 +' : '🪽 +') + flight.lanes + ' LANES!',
      516, 330, flight.mega ? '#fde047' : '#bae6fd', flight.mega ? 72 : 56);
    if (flight.mega) { confetti(18, ['🌟', '🪶', '✨']); addShake(8, 420); TikLive.audio.fanfare(); }
    render();
  }
  function spawnSabotageCar(job) {
    var fromLeft = state.chickenX > 3;
    var car = {
      lane: state.distance,
      x: fromLeft ? -1.4 : COLS + 0.4,
      dir: fromLeft ? 1 : -1,
      speed: SETTINGS.sabotageCarSpeed * (job.fast ? 1.35 : 1),
      name: job.by, counted: false
    };
    state.sabotageCars.push(car);
    setBanner('🚗 ' + job.by.toUpperCase() + ' SENT A CAR AT THE CHICKEN!', 'danger');
    setStatus('🚗💨 ' + job.by + '’s car is coming for lane ' + state.distance +
      ' — hop, chicken, hop!');
    feed.push({ viewer: state.viewers[job.by], text: '🚗 sabotage car sent!' });
    TikLive.audio.beep(392, 200); // horn
    TikLive.audio.beep(392, 200);
    canvasFloat('🚗 ' + job.by.toUpperCase() + '’S CAR!', 516, 190, '#fca5a5', 52);
    render();
  }

  // ------------------------------------------------------------ gifts
  function giftSide(tier, coins) {
    var mega = coins >= SETTINGS.megaCoinsThreshold;
    if (SETTINGS.giftMode === 'cheapHelp') {
      return { side: tier === 'small' && !mega ? 'help' : 'sabotage', mega: mega };
    }
    return { side: tier === 'small' && !mega ? 'sabotage' : 'help', mega: mega };
  }
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var tier = g.tier || TikLive.tier(g.coins);
    var verdict = giftSide(tier, g.coins || 0);
    if (verdict.side === 'help') {
      rememberViewer(g.viewer, 'helper');
      var lanes = verdict.mega ? SETTINGS.flyLanes.mega : SETTINGS.flyLanes[tier];
      state.helpedCount++;
      state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + lanes;
      state.lastEvent = 'gift-help:' + tier + ':' + viewer.name;
      state.flightQueue.push({ lanes: lanes, by: viewer.name, mega: verdict.mega });
      if (state.flying || state.phase !== 'run') {
        setMoment('🪽 ' + viewer.name + '’s flight queued — wings next!');
        feed.push({ viewer: viewer, text: '🪽 flight queued (+' + lanes + ')' });
      }
    } else {
      rememberViewer(g.viewer, 'saboteur');
      var cars = verdict.mega ? 2 : 1;
      state.sabotagedCount += cars;
      state.saboteurs[viewer.name] = (state.saboteurs[viewer.name] || 0) + cars;
      state.lastEvent = 'gift-sabotage:' + tier + ':' + viewer.name;
      for (var i = 0; i < cars; i++) {
        state.sabotageQueue.push({ by: viewer.name, fast: tier === 'large' || verdict.mega });
      }
      if (state.sabotageCars.length >= SETTINGS.sabotageCarCap || state.phase !== 'run') {
        setMoment('🚗 ' + viewer.name + '’s car queued — traffic jam of doom!');
        feed.push({ viewer: viewer, text: '🚗 sabotage car queued' });
      }
    }
    render();
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').trim().toLowerCase();
    if (text === 'go' || text.indexOf('go ') === 0 || text === 'go go go') {
      state.cheers++;
      state.lastEvent = 'cheer:' + viewer.name;
      floatingText('🪶 GO! ' + viewer.name);
      if (state.cheers % 5 === 0) confetti(10, ['🪶', '📣']);
      feed.push({ viewer: viewer, text: '📣 GO GO GO!' });
      TikLive.audio.pop();
    } else {
      state.lastEvent = 'comment:' + viewer.name;
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    state.likeProgress += batch;
    while (state.likeProgress >= SETTINGS.likeHopEvery) {
      state.likeProgress -= SETTINGS.likeHopEvery;
      state.pendingHops.push('likes');
      setMoment('❤️ ' + SETTINGS.likeHopEvery + ' likes — free hop for the chicken!');
      feed.push({ text: '❤️ like hop earned' });
    }
    render();
  });
  TikLive.on('like', function (ev) {
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer); // unjoined gifters register on the strip
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    state.hearts++;
    state.lastEvent = 'follow:' + viewer.name;
    floatingText('💖 ' + viewer.name);
    feed.push({ viewer: viewer, text: '➕ followed — heart for the chicken' });
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    state.pendingHops.push('share:' + viewer.name);
    setMoment('🔁 ' + viewer.name + ' shared — free hop!');
    feed.push({ viewer: viewer, text: '🔁 shared — hop earned' });
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    floatingText('👋 ' + viewer.name);
    feed.push({ viewer: viewer, text: '👋 joined the crossing' });
    render();
  });

  // ------------------------------------------------------------ streamer input
  function streamerMove(action) {
    state.streamerOverrideUntil = now() + SETTINGS.streamerOverrideMs;
    state.lastEvent = 'streamer:' + action;
    if (action === 'hop') hopForward('streamer');
    else if (action === 'left') sidestep(-1, 'streamer');
    else if (action === 'right') sidestep(1, 'streamer');
    else if (action === 'back' && state.phase === 'run' && !state.flying &&
             state.distance > 0) {
      state.distance--;
      state.hopAt = now();
      state.landingGraceUntil = now() + 320;
      render();
    }
  }
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      streamerMove('hop'); e.preventDefault();
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') streamerMove('left');
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') streamerMove('right');
    else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') streamerMove('back');
  });
  $('cc-btn-hop').addEventListener('click', function () { streamerMove('hop'); });
  $('cc-btn-left').addEventListener('click', function () { streamerMove('left'); });
  $('cc-btn-right').addEventListener('click', function () { streamerMove('right'); });
  var muteBtn = $('cc-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
  $('cc-btn-auto').addEventListener('click', function () {
    SETTINGS.autopilot = !SETTINGS.autopilot;
    this.textContent = '🤖 Autopilot: ' + (SETTINGS.autopilot ? 'ON' : 'OFF');
    if (!SETTINGS.autopilot) {
      setStatus('🐔 Autopilot off — streamer drives (↑ hop, ←/→ sidestep). Watch for the eagle!');
    }
    render();
  });

  // ------------------------------------------------------------ autopilot
  function autopilotStep(t) {
    if (!SETTINGS.autopilot || t < state.streamerOverrideUntil ||
        state.phase !== 'run' || state.flying) return;
    // Emergency dodge: danger bearing down on the current lane.
    if (dangerOnLane(state.distance, state.chickenX, 1.9)) {
      var target = laneAt(state.distance + 1);
      if (target.type === 'river' && logAt(target, state.chickenX) === null) {
        sidestep(state.chickenX < 3 ? 1 : -1, 'autopilot-dodge');
      } else {
        hopForward('autopilot-dodge');
      }
      state.nextAutoHopAt = t + SETTINGS.autoHopMs;
      return;
    }
    if (t < state.nextAutoHopAt) return;
    var next = laneAt(state.distance + 1);
    if (next.type === 'river' && logAt(next, state.chickenX) === null) {
      // Sidestep toward the nearest log, else wait for one to arrive.
      var best = null, bestDist = 99;
      next.logs.forEach(function (lx) {
        var d = Math.abs(lx - state.chickenX);
        if (d < bestDist) { bestDist = d; best = lx; }
      });
      if (best !== null && bestDist > 0.6 &&
          logAt(next, Math.round(state.chickenX) + (best > state.chickenX ? 1 : -1)) !== null) {
        sidestep(best > state.chickenX ? 1 : -1, 'autopilot-log');
      }
      state.nextAutoHopAt = t + 320;
      return;
    }
    if ((next.type === 'road' || next.type === 'track') &&
        dangerOnLane(state.distance + 1, state.chickenX, 1.45)) {
      state.nextAutoHopAt = t + 300; // wait for a survivable gap
      return;
    }
    hopForward('autopilot');
    state.nextAutoHopAt = t + SETTINGS.autoHopMs;
  }

  // ------------------------------------------------------------ drawing
  // Presentation only: a character chicken with a scarf, detailed
  // cars/train/logs, layered lane dressing and particles. Lane
  // geometry (colX/laneY) is unchanged; nothing here mutates game
  // state or touches the seeded rng.
  function colX(x) { return 76 + (canvas.width - 152) / COLS * (x + 0.5); }
  function laneY(laneIdx) { return 806 - (laneIdx - state.visualLane) * LANE_H; }
  var feathers = [], lastHopSeen = 0, lastDrawT = 0, lastCheersSeen = 0;
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  function ell(x, y, rx, ry, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
  }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function spawnPuff(x, y, n, colors, power, grav, size, shape) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random() * 0.85) * power;
      feathers.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.3,
        life: 0, ttl: 600 + Math.random() * 800, grav: grav,
        col: colors[Math.floor(Math.random() * colors.length)],
        size: size * (0.6 + Math.random() * 0.9), rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 0.018, shape: shape });
    }
    if (feathers.length > 320) feathers.splice(0, feathers.length - 320);
  }
  function stepPuffs(dt) {
    feathers = feathers.filter(function (p) {
      p.life += dt; p.x += p.vx * dt / 16.7; p.y += p.vy * dt / 16.7;
      p.vy += p.grav * dt / 16.7; p.rot += p.vr * dt;
      if (p.shape === 'feather') p.vx *= 0.985;                            // flutter drag
      if (p.life >= p.ttl) return false;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      ctx.fillStyle = p.col;
      if (p.shape === 'feather') {
        ell(0, 0, p.size, p.size * 0.38); ctx.fill();
        ctx.strokeStyle = 'rgba(120,90,40,.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-p.size, 0); ctx.lineTo(p.size, 0); ctx.stroke();
      } else if (p.shape === 'star') {
        ctx.beginPath();
        for (var i = 0; i < 8; i++) {
          var rad = i % 2 ? p.size * 0.42 : p.size, a = i * Math.PI / 4;
          if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath(); ctx.fill();
      } else if (p.shape === 'heart') {
        ctx.scale(p.size / 26, p.size / 26);
        ctx.beginPath(); ctx.moveTo(0, 20);
        ctx.bezierCurveTo(-34, -4, -20, -30, 0, -14);
        ctx.bezierCurveTo(20, -30, 34, -4, 0, 20); ctx.fill();
      } else { ell(0, 0, p.size / 2, p.size / 2); ctx.fill(); }
      ctx.restore();
      return true;
    });
    ctx.globalAlpha = 1;
  }
  function drawTree(x, y, s, pine) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ell(4, 34, 40, 10); ctx.fill();
    ctx.fillStyle = '#78350f'; rr(-8, 2, 16, 36, 6); ctx.fill();
    ctx.fillStyle = '#92400e'; rr(-8, 2, 7, 36, 5); ctx.fill();
    if (pine) {
      [['#166534', 52, 6], ['#15803d', 42, -26], ['#22c55e', 30, -56]].forEach(function (tier) {
        ctx.fillStyle = tier[0];
        ctx.beginPath(); ctx.moveTo(-tier[1], tier[2] + 26);
        ctx.lineTo(0, tier[2] - 34); ctx.lineTo(tier[1], tier[2] + 26);
        ctx.closePath(); ctx.fill();
      });
      ctx.fillStyle = '#fde047'; ell(0, -92, 7, 7); ctx.fill();
    } else {
      [['#15803d', 0, -34, 46], ['#22c55e', -34, -12, 34], ['#16a34a', 34, -12, 34],
       ['#4ade80', -14, -52, 30], ['#4ade80', 20, -48, 26]].forEach(function (c) {
        ctx.fillStyle = c[0]; ell(c[1], c[2], c[3], c[3] * 0.88); ctx.fill();
      });
      ctx.fillStyle = '#ef4444';
      [[-26, -30], [14, -58], [32, -18], [-6, -16]].forEach(function (a) {
        ell(a[0], a[1], 7, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.75)'; ell(a[0] - 2, a[1] - 2, 2.4, 2.4); ctx.fill();
        ctx.fillStyle = '#ef4444';
      });
    }
    ctx.restore();
  }
  function drawFlower(x, y, s, petal, center) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.strokeStyle = '#15803d'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 26); ctx.quadraticCurveTo(4, 4, 0, -12); ctx.stroke();
    ctx.fillStyle = '#22c55e'; ell(-11, 14, 12, 6, -0.6); ctx.fill(); ell(11, 8, 12, 6, 0.6); ctx.fill();
    ctx.fillStyle = petal;
    for (var i = 0; i < 6; i++) {
      var a = i * Math.PI / 3;
      ell(Math.cos(a) * 15, -24 + Math.sin(a) * 15, 12, 12); ctx.fill();
    }
    ctx.fillStyle = center; ell(0, -24, 11, 11); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    [[-4, -27], [4, -21], [0, -24]].forEach(function (d) { ell(d[0], d[1], 2.2, 2.2); ctx.fill(); });
    ctx.restore();
  }
  function drawRock(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ell(3, 24, 42, 10); ctx.fill();
    var g = ctx.createLinearGradient(0, -34, 0, 26);
    g.addColorStop(0, '#cbd5e1'); g.addColorStop(1, '#64748b');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-42, 24); ctx.lineTo(-34, -12); ctx.lineTo(-10, -32);
    ctx.lineTo(22, -26); ctx.lineTo(42, 4); ctx.lineTo(36, 24); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(51,65,85,.6)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath(); ctx.moveTo(-34, -12); ctx.lineTo(-10, -32); ctx.lineTo(6, -14);
    ctx.lineTo(-14, -2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4ade80'; ell(24, -22, 14, 7, 0.3); ctx.fill();       // moss cap
    ctx.restore();
  }
  function drawDeco(lane, y, t) {
    var x = colX(lane.decoCol), sway = Math.sin(t / 800 + lane.index) * 0.03;
    ctx.save(); ctx.translate(x, y + 16); ctx.rotate(sway); ctx.translate(-x, -(y + 16));
    if (lane.deco === '🌳') drawTree(x, y + 6, 0.92, false);
    else if (lane.deco === '🌲') drawTree(x, y + 8, 0.92, true);
    else if (lane.deco === '🌻') drawFlower(x, y + 8, 1.15, '#facc15', '#92400e');
    else if (lane.deco === '🌷') drawFlower(x, y + 10, 1.0, '#f472b6', '#fde047');
    else drawRock(x, y + 8, 0.95);
    ctx.restore();
    // scattered tufts + tiny blooms, stable per lane
    for (var i = 0; i < 7; i++) {
      var gx = 70 + hash(lane.index * 31 + i * 7) * (canvas.width - 140);
      var gy = y - 34 + hash(lane.index * 17 + i * 13) * 68;
      ctx.strokeStyle = 'rgba(21,128,61,.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var b = -1; b <= 1; b++) {
        ctx.beginPath(); ctx.moveTo(gx + b * 7, gy + 10);
        ctx.quadraticCurveTo(gx + b * 10, gy - 6, gx + b * 13, gy - 14); ctx.stroke();
      }
      if (hash(lane.index * 41 + i) > 0.62) {
        ctx.fillStyle = ['#f9a8d4', '#fde047', '#ffffff'][i % 3];
        ell(gx + 18, gy - 4, 6, 6); ctx.fill();
        ctx.fillStyle = '#f59e0b'; ell(gx + 18, gy - 4, 2.6, 2.6); ctx.fill();
      }
    }
  }
  function drawWheel(x, y, r, t, dir) {
    ctx.fillStyle = '#111827'; ell(x, y, r, r); ctx.fill();
    ctx.fillStyle = '#374151'; ell(x, y, r * 0.72, r * 0.72); ctx.fill();
    ctx.strokeStyle = '#d1d5db'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    var spin = t / 90 * dir;
    for (var i = 0; i < 3; i++) {
      var a = spin + i * Math.PI * 2 / 3;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62); ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc'; ell(x, y, r * 0.26, r * 0.26); ctx.fill();
  }
  function drawCar(x, y, dir, color, name, t, seedIdx) {
    var w = 152, h = 66, evil = !!name;
    ctx.save(); ctx.translate(x, y);
    if (dir < 0) ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(0,0,0,.32)'; ell(2, h / 2 + 10, w / 2 + 6, 13); ctx.fill();
    // headlight beam
    var beam = ctx.createLinearGradient(w / 2, 0, w / 2 + 120, 0);
    beam.addColorStop(0, 'rgba(253,224,71,.4)'); beam.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(w / 2 - 2, -8); ctx.lineTo(w / 2 + 122, -30);
    ctx.lineTo(w / 2 + 122, 26); ctx.lineTo(w / 2 - 2, 12); ctx.closePath(); ctx.fill();
    // body with shaded panels
    var body = ctx.createLinearGradient(0, -h / 2 - 26, 0, h / 2);
    body.addColorStop(0, color); body.addColorStop(1, 'rgba(0,0,0,.34)');
    ctx.fillStyle = color; rr(-w / 2, -h / 2 + 8, w, h - 8, 17); ctx.fill();
    ctx.fillStyle = body; rr(-w / 2, -h / 2 + 8, w, h - 8, 17); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; rr(-w / 2 + 8, -h / 2 + 13, w - 16, 10, 5); ctx.fill();
    // cabin + glass + driver
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-52, -h / 2 + 12); ctx.lineTo(-34, -h / 2 - 24);
    ctx.lineTo(30, -h / 2 - 24); ctx.lineTo(56, -h / 2 + 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath();
    ctx.moveTo(-52, -h / 2 + 12); ctx.lineTo(-34, -h / 2 - 24);
    ctx.lineTo(30, -h / 2 - 24); ctx.lineTo(56, -h / 2 + 12); ctx.closePath(); ctx.fill();
    var glass = ctx.createLinearGradient(-40, -58, 44, -20);
    glass.addColorStop(0, '#e0f2fe'); glass.addColorStop(0.55, '#7dd3fc'); glass.addColorStop(1, '#0369a1');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-42, -h / 2 + 8); ctx.lineTo(-28, -h / 2 - 18);
    ctx.lineTo(-4, -h / 2 - 18); ctx.lineTo(-4, -h / 2 + 8); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(4, -h / 2 + 8); ctx.lineTo(4, -h / 2 - 18);
    ctx.lineTo(26, -h / 2 - 18); ctx.lineTo(44, -h / 2 + 8); ctx.closePath(); ctx.fill();
    // driver silhouette with a face (angry for sabotage cars)
    ctx.fillStyle = '#fbbf24'; ell(16, -h / 2 - 2, 11, 12); ctx.fill();
    ctx.fillStyle = '#1f2937'; ell(16, -h / 2 - 11, 11, 6); ctx.fill();
    ctx.fillStyle = '#111827'; ell(20, -h / 2 - 3, 2.4, 2.4); ctx.fill();
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath();
    if (evil) { ctx.moveTo(12, -h / 2 - 8); ctx.lineTo(23, -h / 2 - 5); }
    else { ctx.arc(18, -h / 2 + 2, 5, Math.PI * 0.1, Math.PI * 0.8); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath(); ctx.moveTo(-38, -h / 2 + 8); ctx.lineTo(-16, -h / 2 - 18);
    ctx.lineTo(-6, -h / 2 - 18); ctx.lineTo(-26, -h / 2 + 8); ctx.closePath(); ctx.fill();
    // door line, handle, trim, bumpers, lights, plate
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 3.5;
    rr(-34, -h / 2 + 14, 62, h - 26, 9); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,.45)'; rr(12, -8, 18, 6, 3); ctx.fill();
    ctx.fillStyle = '#e5e7eb'; rr(w / 2 - 10, 12, 16, 15, 5); ctx.fill(); rr(-w / 2 - 6, 12, 16, 15, 5); ctx.fill();
    ctx.fillStyle = '#fde047'; ell(w / 2 - 6, -2, 9, 11); ctx.fill();
    ctx.fillStyle = '#fff7ed'; ell(w / 2 - 8, -5, 4, 5); ctx.fill();
    ctx.fillStyle = '#ef4444'; ell(-w / 2 + 6, -2, 7, 10); ctx.fill();
    ctx.fillStyle = '#f8fafc'; rr(w / 2 - 34, 14, 30, 15, 3); ctx.fill();
    ctx.fillStyle = '#1e3a8a'; ctx.font = '900 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(evil ? 'DOOM' : 'CLUCK', w / 2 - 19, 25);
    if (evil) {                                                          // warning stripes
      ctx.save(); rr(-w / 2, h / 2 - 16, w, 13, 6); ctx.clip();
      for (var st = 0; st < 9; st++) {
        ctx.fillStyle = st % 2 ? '#111827' : '#fde047';
        ctx.save(); ctx.translate(-w / 2 + st * 20, h / 2 - 10); ctx.rotate(0.6);
        ctx.fillRect(-7, -14, 14, 28); ctx.restore();
      }
      ctx.restore();
    }
    drawWheel(-w / 2 + 34, h / 2 - 2, 19, t, dir);
    drawWheel(w / 2 - 34, h / 2 - 2, 19, t, dir);
    ctx.restore();
    if (name) {
      ctx.font = '900 31px system-ui'; ctx.textAlign = 'center';
      var label = '🚗 ' + name;
      var tw = ctx.measureText(label).width + 34;
      var bob = Math.sin(t / 160) * 4;
      ctx.fillStyle = 'rgba(153,27,27,.95)'; rr(x - tw / 2, y - 118 + bob, tw, 46, 14); ctx.fill();
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 12, y - 72 + bob); ctx.lineTo(x + 12, y - 72 + bob);
      ctx.lineTo(x, y - 54 + bob); ctx.closePath();
      ctx.fillStyle = 'rgba(153,27,27,.95)'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(label, x, y - 85 + bob);
    }
    if (Math.random() < 0.16) {                                          // exhaust puffs
      spawnPuff(x - dir * (w / 2 + 8), y + 22, 1,
        ['rgba(226,232,240,.85)', 'rgba(148,163,184,.7)'], 0.7, -0.03, 17, 'dot');
    }
  }
  function drawTrain(lane, y, t) {
    var tx = colX(lane.trainX), dir = lane.dir;
    for (var seg = 3; seg >= 0; seg--) {
      var sx = tx - dir * seg * 168;
      if (sx < -190 || sx > canvas.width + 190) continue;
      ctx.save(); ctx.translate(sx, y); if (dir < 0) ctx.scale(-1, 1);
      ctx.fillStyle = 'rgba(0,0,0,.32)'; ell(0, 46, 88, 12); ctx.fill();
      if (seg === 0) {                                                   // locomotive
        var lg = ctx.createLinearGradient(0, -52, 0, 36);
        lg.addColorStop(0, '#ef4444'); lg.addColorStop(1, '#7f1d1d');
        ctx.fillStyle = lg; rr(-84, -30, 168, 66, 14); ctx.fill();
        ctx.fillStyle = '#991b1b'; rr(-84, -58, 74, 40, 10); ctx.fill();  // cab
        ctx.fillStyle = '#bae6fd'; rr(-74, -50, 54, 28, 7); ctx.fill();
        ctx.fillStyle = '#fbbf24'; ell(-47, -38, 12, 13); ctx.fill();    // driver
        ctx.fillStyle = '#1e3a8a'; rr(-60, -56, 26, 10, 5); ctx.fill();
        ctx.fillStyle = '#111827'; ell(-47, -40, 2.6, 2.6); ctx.fill();
        ctx.fillStyle = '#374151'; rr(38, -62, 26, 36, 7); ctx.fill();   // chimney
        ctx.fillStyle = '#111827'; ell(51, -62, 17, 8); ctx.fill();
        ctx.fillStyle = '#f59e0b'; ell(66, -8, 20, 24); ctx.fill();      // boiler face
        ctx.fillStyle = '#fef9c3'; ell(78, -8, 10, 12); ctx.fill();      // headlamp
        var beam = ctx.createLinearGradient(84, 0, 230, 0);
        beam.addColorStop(0, 'rgba(253,224,71,.45)'); beam.addColorStop(1, 'rgba(253,224,71,0)');
        ctx.fillStyle = beam;
        ctx.beginPath(); ctx.moveTo(82, -18); ctx.lineTo(232, -44);
        ctx.lineTo(232, 30); ctx.lineTo(82, 6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fde047';                                       // cowcatcher
        ctx.beginPath(); ctx.moveTo(84, 36); ctx.lineTo(84, 2); ctx.lineTo(122, 36);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#b45309'; ctx.lineWidth = 4;
        [92, 102, 112].forEach(function (cx2) {
          ctx.beginPath(); ctx.moveTo(cx2, 36); ctx.lineTo(84, 36 - (cx2 - 84) * 0.9); ctx.stroke();
        });
        ctx.fillStyle = '#f8fafc'; ctx.font = '900 25px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('CLUCK EXPRESS', -2, 16);
      } else {                                                           // passenger cars
        var cols = ['#2563eb', '#059669', '#7c3aed'];
        var cg = ctx.createLinearGradient(0, -48, 0, 36);
        cg.addColorStop(0, cols[seg - 1]); cg.addColorStop(1, 'rgba(0,0,0,.4)');
        ctx.fillStyle = cols[seg - 1]; rr(-82, -42, 164, 78, 13); ctx.fill();
        ctx.fillStyle = cg; rr(-82, -42, 164, 78, 13); ctx.fill();
        ctx.fillStyle = '#e5e7eb'; rr(-88, -54, 176, 16, 8); ctx.fill(); // roof
        for (var wn = 0; wn < 4; wn++) {
          ctx.fillStyle = '#fef9c3'; rr(-66 + wn * 38, -30, 28, 30, 6); ctx.fill();
          ctx.fillStyle = '#fbbf24'; ell(-52 + wn * 38, -12, 8, 9); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.6)'; rr(-66 + wn * 38, -30, 11, 30, 5); ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-82, 12, 164, 8);
      }
      drawWheel(-52, 38, 17, t, dir); drawWheel(52, 38, 17, t, dir);
      ctx.restore();
      if (seg === 0 && Math.random() < 0.55) {                           // steam
        spawnPuff(sx + dir * 51, y - 74, 2,
          ['rgba(255,255,255,.9)', 'rgba(226,232,240,.75)'], 1.1, -0.06, 26, 'dot');
      }
    }
  }
  function drawChicken(cx, cy, lift, t, opts) {
    var flying = opts.flying, dead = opts.dead, panic = opts.panic;
    var flap = flying ? Math.sin(t / 55) : opts.hopping ? Math.sin(t / 80) : Math.sin(t / 480) * 0.35;
    ctx.save(); ctx.translate(cx, cy - lift);
    if (dead) ctx.rotate(1.25);
    else ctx.rotate(Math.sin(t / 320) * 0.045 + (flying ? Math.sin(t / 140) * 0.06 : 0));
    var s = flying ? 1.14 : 1;
    ctx.scale(s, s);
    // tail feathers
    [[-38, -34, -0.85, '#e7e5e4'], [-46, -14, -1.25, '#f5f5f4'], [-40, 4, -1.6, '#e7e5e4']]
      .forEach(function (f) {
        ctx.save(); ctx.translate(f[0], f[1]); ctx.rotate(f[2] + flap * 0.12);
        ctx.fillStyle = f[3]; ell(0, -26, 15, 34); ctx.fill();
        ctx.strokeStyle = 'rgba(168,162,158,.7)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.restore();
      });
    // legs + feet (tucked while flying)
    if (!flying && !dead) {
      [-17, 17].forEach(function (lx, i) {
        var step = opts.hopping ? Math.sin(t / 70 + i * Math.PI) * 9 : 0;
        ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(lx, 40); ctx.lineTo(lx + step * 0.4, 62 - Math.abs(step)); ctx.stroke();
        ctx.fillStyle = '#f97316';
        [-13, 0, 13].forEach(function (toe) {
          ell(lx + step * 0.4 + toe, 66 - Math.abs(step), 10, 6, toe / 70); ctx.fill();
        });
      });
    }
    // body with feather scallops
    var bg = ctx.createRadialGradient(-18, -26, 12, 0, 4, 78);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.7, '#faf6ee'); bg.addColorStop(1, '#e3d5bd');
    ctx.fillStyle = bg; ell(0, 2, 56, 52); ctx.fill();
    ctx.strokeStyle = 'rgba(168,140,100,.55)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = 'rgba(214,195,165,.85)'; ctx.lineWidth = 3.5;
    for (var row = 0; row < 3; row++) {
      for (var sc = 0; sc < 4; sc++) {
        ctx.beginPath();
        ctx.arc(-33 + sc * 22 + (row % 2) * 10, 8 + row * 17, 12, Math.PI * 0.12, Math.PI * 0.88);
        ctx.stroke();
      }
    }
    // wings — big flapping pair in flight, tucked arms otherwise
    [-1, 1].forEach(function (side) {
      ctx.save(); ctx.translate(side * 42, -12);
      ctx.rotate(side * (flying ? 0.95 + flap * 0.75 : 0.5 + flap * 0.22));
      var wg = ctx.createLinearGradient(0, 0, side * 66, 30);
      wg.addColorStop(0, '#ffffff'); wg.addColorStop(1, '#e7dcc6');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * (flying ? 84 : 52), -16, side * (flying ? 96 : 58), 16);
      ctx.quadraticCurveTo(side * 60, 30, side * 38, 24);
      ctx.quadraticCurveTo(side * 52, 44, side * 22, 40);
      ctx.quadraticCurveTo(side * 8, 34, 0, 18);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(168,140,100,.6)'; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(214,195,165,.9)';
      [0.35, 0.6, 0.85].forEach(function (f) {
        ctx.beginPath(); ctx.moveTo(side * 8, 6);
        ctx.quadraticCurveTo(side * 44 * f + side * 14, 4, side * (flying ? 88 : 54) * f, 15);
        ctx.stroke();
      });
      ctx.restore();
    });
    // head
    ctx.fillStyle = bg; ell(0, -56, 40, 38); ctx.fill();
    ctx.strokeStyle = 'rgba(168,140,100,.55)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(-27, -42, 11, 7, -0.2); ctx.fill(); ell(27, -42, 11, 7, 0.2); ctx.fill();
    // comb
    ctx.fillStyle = '#dc2626';
    [[-20, -90, 14], [0, -99, 17], [20, -90, 14]].forEach(function (c) {
      ell(c[0], c[1], c[2], c[2] + 4); ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(-4, -104, 6, 8, -0.4); ctx.fill();
    // eyes: blink idle, wide in panic/flight, X when dead
    var blink = (t % 3200) > 3050 && !panic && !flying && !dead;
    [-16, 16].forEach(function (ex) {
      if (dead) {
        ctx.strokeStyle = '#451a03'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - 9, -72); ctx.lineTo(ex + 9, -54);
        ctx.moveTo(ex + 9, -72); ctx.lineTo(ex - 9, -54); ctx.stroke();
        return;
      }
      ctx.fillStyle = '#fff'; ell(ex, -63, panic || flying ? 13 : 11, blink ? 3 : (panic || flying ? 15 : 13)); ctx.fill();
      if (!blink) {
        var look = panic ? Math.sin(t / 70) * 3.5 : Math.sin(t / 1100) * 2.5;
        var threat = state.sabotageCars.filter(function (c) {
          return Math.abs(c.lane - state.distance) <= 1;
        })[0];
        if (threat && !dead) look = threat.x < state.chickenX ? -5 : 5;
        ctx.fillStyle = '#1c1917';
        ell(ex + look, -61, panic ? 5 : 6, panic ? 6 : 7); ctx.fill();
        ctx.fillStyle = '#fff'; ell(ex + look - 2, -65, 2.4, 2.4); ctx.fill();
      }
    });
    if (panic && !dead) {                                                // raised brows
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-28, -84); ctx.lineTo(-7, -77); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(28, -84); ctx.lineTo(7, -77); ctx.stroke();
    }
    // beak + wattle (open squawk in panic/flight)
    var squawk = panic || flying;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(-15, -50); ctx.lineTo(15, -50); ctx.lineTo(0, -34);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d97706';
    ctx.beginPath(); ctx.moveTo(-12, -39); ctx.lineTo(12, -39);
    ctx.lineTo(0, squawk ? -22 : -31); ctx.closePath(); ctx.fill();
    if (squawk) { ctx.fillStyle = '#7c2d12'; ell(0, -38, 8, 6); ctx.fill(); }
    ctx.fillStyle = '#ef4444'; ell(-9, -27, 8, 13, 0.25); ctx.fill(); ell(9, -27, 8, 13, -0.25); ctx.fill();
    // red scarf, fluttering behind in flight
    var flutter = flying ? Math.sin(t / 90) * 14 : Math.sin(t / 500) * 4;
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(-24, -22);
    ctx.quadraticCurveTo(-58, -14 + flutter, -82 - (flying ? 34 : 0), -2 + flutter * 1.5);
    ctx.quadraticCurveTo(-56, 4 + flutter, -26, -4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-84 - (flying ? 34 : 0), -8 + flutter * 1.4, 12, 7);
    ctx.fillStyle = '#dc2626'; rr(-30, -30, 60, 17, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; rr(-30, -30, 60, 6, 3); ctx.fill();
    ctx.fillStyle = '#991b1b'; ell(24, -16, 9, 10); ctx.fill();
    if (panic && !dead) {                                                // sweat
      ctx.fillStyle = 'rgba(56,189,248,.92)';
      [-46, 46].forEach(function (sx, i) {
        var fall = ((t / 5 + i * 60) % 74);
        ctx.beginPath();
        ctx.moveTo(sx, -88 + fall);
        ctx.quadraticCurveTo(sx + 8, -72 + fall, sx, -64 + fall);
        ctx.quadraticCurveTo(sx - 8, -72 + fall, sx, -88 + fall);
        ctx.fill();
      });
    }
    ctx.restore();
    if (dead) {                                                          // circling stars
      ctx.fillStyle = '#fde047';
      for (var st = 0; st < 3; st++) {
        var a = t / 380 + st * Math.PI * 2 / 3;
        var sx2 = cx + Math.cos(a) * 62, sy2 = cy - lift - 58 + Math.sin(a) * 16;
        ctx.save(); ctx.translate(sx2, sy2); ctx.rotate(a);
        ctx.beginPath();
        for (var i = 0; i < 8; i++) {
          var rad = i % 2 ? 7 : 16, aa = i * Math.PI / 4;
          if (i === 0) ctx.moveTo(Math.cos(aa) * rad, Math.sin(aa) * rad);
          else ctx.lineTo(Math.cos(aa) * rad, Math.sin(aa) * rad);
        }
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
    }
  }
  function draw() {
    var w = canvas.width, h = canvas.height;
    var t = now();
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 480);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    var dt = Math.min(80, t - (lastDrawT || t)); lastDrawT = t;
    // sky wash behind the lanes + distant hills at the top edge
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(0.4, '#7dd3fc'); sky.addColorStop(1, '#14532d');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    var first = Math.floor(state.visualLane) - 3;
    var last = Math.floor(state.visualLane) + 9;
    var carColors = ['#ef4444', '#3b82f6', '#f59e0b', '#a855f7', '#ec4899', '#14b8a6'];
    for (var i = last; i >= first; i--) {
      if (i < 0) continue;
      var lane = laneAt(i);
      var y = laneY(i);
      if (y < -LANE_H || y > h + LANE_H) continue;
      var top = y - LANE_H / 2;
      if (lane.type === 'grass') {
        var finish = SETTINGS.goalLanes > 0 && i === SETTINGS.goalLanes;
        for (var c = 0; c < COLS; c++) {
          var gx = 40 + c * ((w - 80) / COLS), gw = (w - 80) / COLS;
          var gg = ctx.createLinearGradient(0, top, 0, top + LANE_H);
          if (finish) {
            gg.addColorStop(0, (c + i) % 2 ? '#1f2937' : '#ffffff');
            gg.addColorStop(1, (c + i) % 2 ? '#030712' : '#d1d5db');
          } else {
            gg.addColorStop(0, (c + i) % 2 ? '#86efac' : '#4ade80');
            gg.addColorStop(0.12, (c + i) % 2 ? '#4ade80' : '#22c55e');
            gg.addColorStop(1, (c + i) % 2 ? '#22c55e' : '#16a34a');
          }
          ctx.fillStyle = gg; ctx.fillRect(gx, top, gw, LANE_H);
        }
        ctx.fillStyle = 'rgba(20,83,45,.55)'; ctx.fillRect(0, top + LANE_H - 7, w, 7);
        if (finish) {
          // banner arch + bunting over the far side
          ctx.fillStyle = '#78350f';
          ctx.fillRect(58, top - 74, 14, LANE_H + 74); ctx.fillRect(w - 72, top - 74, 14, LANE_H + 74);
          ctx.fillStyle = '#14532d'; rr(44, top - 104, w - 88, 56, 16); ctx.fill();
          ctx.strokeStyle = '#fde047'; ctx.lineWidth = 5; ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.font = '900 40px system-ui'; ctx.textAlign = 'center';
          ctx.fillText('🏁 FAR SIDE 🏁', w / 2, top - 65);
          var bunt = ['#ef4444', '#f59e0b', '#fde047', '#22c55e', '#38bdf8', '#a855f7'];
          for (var bn = 0; bn < 14; bn++) {
            var bx = 84 + bn * ((w - 168) / 13);
            var sag = Math.sin(bn / 13 * Math.PI) * 30;
            ctx.fillStyle = bunt[bn % bunt.length];
            ctx.beginPath(); ctx.moveTo(bx - 20, top - 44 + sag);
            ctx.lineTo(bx + 20, top - 44 + sag); ctx.lineTo(bx, top - 6 + sag);
            ctx.closePath(); ctx.fill();
          }
        } else if (i > 0) {
          drawDeco(lane, y, t);
        } else {
          drawFlower(colX(1), y + 8, 1.05, '#f472b6', '#fde047');
          drawFlower(colX(5), y + 8, 1.05, '#facc15', '#92400e');
          ctx.fillStyle = 'rgba(20,83,45,.85)'; ctx.font = '900 30px system-ui'; ctx.textAlign = 'center';
          ctx.fillText('START', w / 2, y + 42);
        }
      } else if (lane.type === 'road') {
        var ag = ctx.createLinearGradient(0, top, 0, top + LANE_H);
        ag.addColorStop(0, '#4b5563'); ag.addColorStop(0.5, '#374151'); ag.addColorStop(1, '#1f2937');
        ctx.fillStyle = ag; ctx.fillRect(0, top, w, LANE_H);
        for (var spk = 0; spk < 46; spk++) {                             // asphalt speckle
          ctx.fillStyle = hash(i * 91 + spk) > 0.5 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.3)';
          ell(hash(i * 57 + spk * 3) * w, top + hash(i * 71 + spk * 5) * LANE_H, 3.4, 2.2); ctx.fill();
        }
        ctx.fillStyle = '#d6d3d1'; ctx.fillRect(0, top, w, 8); ctx.fillRect(0, top + LANE_H - 8, w, 8);
        ctx.fillStyle = '#ef4444';
        for (var curb = 0; curb < 13; curb++) {
          if (curb % 2) { ctx.fillRect(curb * 82, top, 42, 8); ctx.fillRect(curb * 82 + 40, top + LANE_H - 8, 42, 8); }
        }
        for (var d = 0; d < 8; d++) {
          ctx.fillStyle = 'rgba(0,0,0,.4)'; rr(32 + d * 128, y - 1, 66, 9, 4); ctx.fill();
          ctx.fillStyle = '#fef9c3'; rr(30 + d * 128, y - 5, 66, 9, 4); ctx.fill();
        }
        ctx.fillStyle = '#1f2937'; ell(150 + hash(i * 13) * 700, y + 30, 26, 10); ctx.fill();
        ctx.strokeStyle = '#4b5563'; ctx.lineWidth = 4; ctx.stroke();
        lane.cars.forEach(function (cx, ci) {
          drawCar(colX(cx), y - 4, lane.dir,
            carColors[(i * 2 + ci) % carColors.length], null, t, i * 2 + ci);
        });
      } else if (lane.type === 'river') {
        var rg = ctx.createLinearGradient(0, top, 0, top + LANE_H);
        rg.addColorStop(0, '#38bdf8'); rg.addColorStop(0.45, '#0284c7'); rg.addColorStop(1, '#075985');
        ctx.fillStyle = rg; ctx.fillRect(0, top, w, LANE_H);
        ctx.strokeStyle = 'rgba(224,242,254,.75)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        for (var wv = 0; wv < 6; wv++) {
          var wx = ((wv * 190 + (t / 14 * lane.dir) % 190) + w) % (w + 120) - 60;
          var wy = y - 30 + (wv % 3) * 30;
          ctx.beginPath(); ctx.arc(wx, wy, 22, Math.PI * 1.08, Math.PI * 1.72); ctx.stroke();
          ctx.beginPath(); ctx.arc(wx + 34, wy + 4, 15, Math.PI * 1.08, Math.PI * 1.72); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,255,255,.65)';
        for (var fm = 0; fm < 16; fm++) {
          ell(hash(i * 37 + fm * 9) * w, top + 8 + hash(i * 43 + fm * 4) * (LANE_H - 16), 5, 3); ctx.fill();
        }
        // lily pads + reeds at the banks
        [120 + hash(i * 7) * 220, w - 320 + hash(i * 11) * 200].forEach(function (lx2, li) {
          ctx.fillStyle = '#16a34a'; ell(lx2, y + (li ? -24 : 26), 34, 15); ctx.fill();
          ctx.fillStyle = '#22c55e'; ell(lx2 - 6, y + (li ? -27 : 23), 24, 10); ctx.fill();
          if (li === 0) drawFlower(lx2 + 8, y + 34, 0.55, '#f9a8d4', '#fde047');
        });
        ctx.strokeStyle = '#15803d'; ctx.lineWidth = 6;
        [52, w - 52].forEach(function (rx2) {
          for (var reed = -1; reed <= 1; reed++) {
            ctx.beginPath(); ctx.moveTo(rx2 + reed * 13, top + LANE_H - 4);
            ctx.quadraticCurveTo(rx2 + reed * 18, y, rx2 + reed * 24 + Math.sin(t / 600 + reed) * 5, top + 8);
            ctx.stroke();
            ctx.fillStyle = '#92400e'; ell(rx2 + reed * 24, top + 14, 6, 14); ctx.fill();
          }
        });
        lane.logs.forEach(function (lx) {
          var logW = (w - 152) / COLS * 2.5, logX = colX(lx);
          ctx.fillStyle = 'rgba(0,0,0,.3)'; ell(logX, y + 34, logW / 2, 13); ctx.fill();
          ctx.strokeStyle = 'rgba(224,242,254,.8)'; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.ellipse(logX, y + 30, logW / 2 + 12, 15, 0, Math.PI * 0.08, Math.PI * 0.92); ctx.stroke();
          var lg2 = ctx.createLinearGradient(0, y - 32, 0, y + 32);
          lg2.addColorStop(0, '#b45309'); lg2.addColorStop(0.45, '#92400e'); lg2.addColorStop(1, '#5b2c0c');
          ctx.fillStyle = lg2; rr(logX - logW / 2, y - 31, logW, 62, 29); ctx.fill();
          ctx.strokeStyle = 'rgba(69,26,3,.75)'; ctx.lineWidth = 4;
          [-16, -2, 13].forEach(function (off) {
            ctx.beginPath();
            ctx.moveTo(logX - logW / 2 + 26, y + off);
            ctx.bezierCurveTo(logX - 60, y + off - 7, logX + 60, y + off + 7, logX + logW / 2 - 26, y + off);
            ctx.stroke();
          });
          [-logW / 2 + 24, logW / 2 - 24].forEach(function (end) {       // cut ends + rings
            ctx.fillStyle = '#e7c48a'; ell(logX + end, y, 20, 27); ctx.fill();
            ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3.5;
            [13, 7].forEach(function (ringR) { ell(logX + end, y, ringR, ringR * 1.35); ctx.stroke(); });
          });
          ctx.fillStyle = '#4ade80';                                     // moss + sprout
          ell(logX - 40, y - 27, 44, 11); ctx.fill(); ell(logX + 66, y - 25, 30, 9); ctx.fill();
          drawFlower(logX + 66, y - 16, 0.5, '#ffffff', '#f59e0b');
        });
      } else if (lane.type === 'track') {
        var tg = ctx.createLinearGradient(0, top, 0, top + LANE_H);
        tg.addColorStop(0, '#a8a29e'); tg.addColorStop(1, '#57534e');
        ctx.fillStyle = tg; ctx.fillRect(0, top, w, LANE_H);
        for (var gr = 0; gr < 52; gr++) {
          ctx.fillStyle = hash(i * 61 + gr) > 0.5 ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.28)';
          ell(hash(i * 47 + gr * 3) * w, top + hash(i * 53 + gr * 7) * LANE_H, 4.5, 3.2); ctx.fill();
        }
        for (var tie = 0; tie < 9; tie++) {
          var tieX = 24 + tie * 118;
          ctx.fillStyle = '#5b3a1e'; rr(tieX, top + 10, 54, LANE_H - 20, 7); ctx.fill();
          ctx.fillStyle = '#7c4a24'; rr(tieX + 5, top + 14, 16, LANE_H - 28, 6); ctx.fill();
          ctx.fillStyle = '#d6d3d1';
          ell(tieX + 27, y - 22, 5, 5); ctx.fill(); ell(tieX + 27, y + 22, 5, 5); ctx.fill();
        }
        [-26, 17].forEach(function (railOff) {
          ctx.fillStyle = '#78716c'; ctx.fillRect(0, y + railOff, w, 10);
          ctx.fillStyle = '#f5f5f4'; ctx.fillRect(0, y + railOff, w, 4);
        });
        // crossing signals both sides
        var warn = lane.trainActive || (lane.nextTrainAt - t < 1800);
        [64, w - 64].forEach(function (sigX) {
          ctx.fillStyle = '#374151'; ctx.fillRect(sigX - 6, top - 58, 12, LANE_H + 58);
          ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 9; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sigX - 26, top - 78); ctx.lineTo(sigX + 26, top - 40);
          ctx.moveTo(sigX + 26, top - 78); ctx.lineTo(sigX - 26, top - 40); ctx.stroke();
          ctx.fillStyle = '#111827'; rr(sigX - 34, top - 38, 68, 34, 10); ctx.fill();
          var blinkOn = Math.floor(t / 280) % 2 === 0;
          [[-17, warn && blinkOn], [17, warn && !blinkOn]].forEach(function (lamp) {
            ctx.fillStyle = lamp[1] ? '#ef4444' : '#7f1d1d';
            ell(sigX + lamp[0], top - 21, 12, 12); ctx.fill();
            if (lamp[1]) {
              ctx.fillStyle = 'rgba(239,68,68,.35)'; ell(sigX + lamp[0], top - 21, 24, 24); ctx.fill();
              ctx.fillStyle = 'rgba(255,255,255,.85)'; ell(sigX + lamp[0] - 4, top - 25, 4, 4); ctx.fill();
            }
          });
        });
        if (lane.trainActive) drawTrain(lane, y, t);
      }
      if (i > 0 && i % 5 === 0) {                                       // distance signpost
        ctx.fillStyle = '#78350f'; ctx.fillRect(84, top + 18, 10, 58);
        ctx.save(); ctx.translate(122, top + 26); ctx.rotate(-0.04);
        ctx.fillStyle = '#fef3c7'; rr(-46, -21, 92, 42, 10); ctx.fill();
        ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = '#7c2d12'; ctx.font = '900 29px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(i + 'm', 0, 10); ctx.restore();
      }
    }
    // hedge borders for depth — traffic slides behind them
    [0, 1].forEach(function (side) {
      var hx = side ? w - 42 : 0;
      ctx.fillStyle = '#14532d'; ctx.fillRect(hx, 0, 42, h);
      for (var bush = 0; bush < 16; bush++) {
        var by = bush * 72 + (hash(bush * 3 + side) * 26);
        ctx.fillStyle = bush % 2 ? '#166534' : '#15803d';
        ell(hx + 21, by, 30, 40); ctx.fill();
        ctx.fillStyle = '#22c55e'; ell(hx + 14, by - 14, 17, 22); ctx.fill();
        if (hash(bush * 7 + side * 3) > 0.55) {
          ctx.fillStyle = '#f9a8d4'; ell(hx + 26, by + 8, 6, 6); ctx.fill();
          ctx.fillStyle = '#fde047'; ell(hx + 26, by + 8, 2.6, 2.6); ctx.fill();
        }
      }
      ctx.fillStyle = 'rgba(253,224,71,.75)';
      ctx.fillRect(side ? w - 46 : 42, 0, 4, h);
    });
    // named sabotage cars (on top of their lane)
    state.sabotageCars.forEach(function (car) {
      drawCar(colX(car.x), laneY(car.lane) - 4, car.dir, '#991b1b', car.name, t, 99);
    });
    // chicken + reactions
    var cx = colX(state.chickenX);
    var cy = laneY(state.flying
      ? state.flying.from + (state.flying.to - state.flying.from) *
        Math.min(1, (t - state.flying.startedAt) / SETTINGS.flightMs)
      : state.distance);
    var hopP = Math.min(1, (t - state.hopAt) / 260);
    var hopping = hopP < 1 && !state.flying;
    var hopLift = state.flying ? 132 : Math.sin(hopP * Math.PI) * 38;
    var dead = state.phase === 'ceremony' && state.outcome !== 'far-side';
    var danger = false;
    if (state.phase === 'run' && !state.flying) {
      danger = dangerOnLane(state.distance, state.chickenX, 1.9);
    }
    if (state.hopAt !== lastHopSeen) {
      lastHopSeen = state.hopAt;
      spawnPuff(cx, cy + 34, 7, ['#ffffff', '#fef3c7', '#e7dcc6'], 2.4, 0.05, 15, 'feather');
      spawnPuff(cx, cy + 44, 5, ['rgba(214,195,165,.8)'], 1.8, 0.1, 16, 'dot');
    }
    if (state.cheers !== lastCheersSeen) {
      lastCheersSeen = state.cheers;
      spawnPuff(cx, cy - 90, 8, ['#ffffff', '#fde047'], 2.6, 0.04, 14, 'feather');
    }
    if (state.flying) {
      spawnPuff(cx + (Math.random() - 0.5) * 70, cy - hopLift + 46, 2,
        state.flying.mega ? ['#fde047', '#ffffff', '#fbbf24'] : ['#ffffff', '#e0f2fe'],
        1.2, 0.07, state.flying.mega ? 19 : 15, state.flying.mega ? 'star' : 'feather');
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      for (var sl = 0; sl < 5; sl++) {
        var slx = cx - 130 + sl * 64, sly = cy - hopLift + 96 + (sl % 2) * 34;
        ctx.beginPath(); ctx.moveTo(slx, sly); ctx.lineTo(slx, sly + 44 + Math.sin(t / 60 + sl) * 12); ctx.stroke();
      }
      if (state.flying.mega) {
        ctx.fillStyle = 'rgba(253,224,71,.3)'; ell(cx, cy - hopLift - 16, 118, 118); ctx.fill();
      }
    }
    // eagle shadow circles as the idle deadline nears
    var idleFor = t - state.lastProgressAt;
    if (state.phase === 'run' && !state.flying && idleFor > SETTINGS.eagleMs - 4500) {
      var ea = t / 420, ex2 = cx + Math.cos(ea) * 190, ey2 = cy - 150 + Math.sin(ea) * 42;
      ctx.fillStyle = 'rgba(30,20,10,.4)';
      ctx.save(); ctx.translate(ex2, ey2); ctx.rotate(Math.sin(ea) * 0.5);
      ell(0, 0, 26, 13); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-8, 0); ctx.quadraticCurveTo(-78, -34, -118, -6);
      ctx.quadraticCurveTo(-64, 10, -10, 8); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.quadraticCurveTo(78, -34, 118, -6);
      ctx.quadraticCurveTo(64, 10, 10, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ell(cx, cy + 46, Math.max(26, 56 - hopLift * 0.16), 14); ctx.fill();
    if (state.phase === 'ceremony' && state.outcome === 'far-side' && Math.random() < 0.6) {
      spawnPuff(cx + (Math.random() - 0.5) * 260, cy - 190, 3,
        ['#fde047', '#f472b6', '#38bdf8', '#4ade80'], 1.4, 0.09, 16, 'star');
    }
    drawChicken(cx, cy, hopLift + (state.flying ? 0 : Math.sin(t / 480) * 3), t,
      { flying: !!state.flying, dead: dead, panic: danger, hopping: hopping });
    if (state.hearts > 0 && state.phase === 'run') {
      var hs = 30 + Math.sin(t / 420) * 4;
      ctx.fillStyle = '#ec4899';
      ctx.save(); ctx.translate(cx + 82, cy - hopLift - 104 + Math.sin(t / 420) * 8);
      ctx.scale(hs / 26, hs / 26);
      ctx.beginPath(); ctx.moveTo(0, 20);
      ctx.bezierCurveTo(-34, -4, -20, -30, 0, -14);
      ctx.bezierCurveTo(20, -30, 34, -4, 0, 20); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.65)'; ell(-11, -12, 6, 9, -0.5); ctx.fill();
      ctx.restore();
    }
    stepPuffs(dt);
    var vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.44, w / 2, h / 2, h * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.26)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 140 * age * age;
      var pop = age < 0.14 ? 0.5 + (age / 0.14) * 0.65 : 1.15 - Math.min(0.15, (age - 0.14) * 0.24);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy); ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(5,46,22,.92)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    if (hopStreak >= 4 && t < hopStreakUntil) {
      ctx.fillStyle = 'rgba(5,46,22,.78)';
      rr(w / 2 - 150, 178, 300, 20, 10); ctx.fill();
      ctx.fillStyle = '#4ade80';
      rr(w / 2 - 150, 178, 300 * Math.max(0, (hopStreakUntil - t) / 3200), 20, 10); ctx.fill();
    }
    ctx.restore();
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ render / tick
  function render() {
    $('cc-distance').textContent = state.distance + ' lanes';
    $('cc-best').textContent = state.bestDistance + ' lanes';
    $('cc-helped').textContent = state.helpedCount;
    $('cc-sabotaged').textContent = state.sabotagedCount;
    if (SETTINGS.goalLanes > 0) {
      goalBar.set(state.distance, SETTINGS.goalLanes);
      goalBar.setValueText(state.distance + ' / ' + SETTINGS.goalLanes +
        ' lanes · run #' + state.runNumber);
    } else {
      var nextM = SETTINGS.milestones.filter(function (m) {
        return m > state.distance;
      })[0] || state.distance;
      goalBar.set(state.distance, nextM);
      goalBar.setValueText(state.distance + ' lanes · next milestone ' + nextM);
    }
    likeBar.set(state.likeProgress, SETTINGS.likeHopEvery);
    likeBar.setValueText(state.likeProgress + ' / ' + SETTINGS.likeHopEvery +
      ' likes to a hop');
    helpersBoard.render(boardRows(state.helpers));
    saboteursBoard.render(boardRows(state.saboteurs));
    [['cc-helpers', state.helpers], ['cc-saboteurs', state.saboteurs]].forEach(function (pair) {
      var rows = boardRows(pair[1]);
      var els = $(pair[0]).querySelectorAll('.tl-lb-row');
      rows.forEach(function (r, i) {
        var key = pair[0] + ':' + r.name;
        var shown = shownBoardVals[key];
        if (shown == null) shown = r.value;
        shown += (r.value - shown) * 0.4;
        if (Math.abs(r.value - shown) < 1) shown = r.value;
        shownBoardVals[key] = shown;
        if (!els[i]) return;
        var vEl = els[i].querySelector('.tl-lb-value');
        if (vEl) vEl.textContent = TikLive.fmtNum(Math.round(shown));
        var prev = (prevBoardOrder[pair[0]] || []).indexOf(r.name);
        if (prev > i) {
          els[i].style.background = 'rgba(253,224,71,.45)';
          var rk = els[i].querySelector('.tl-lb-rank');
          if (rk) rk.textContent = (i + 1) + '▲';
        }
      });
      prevBoardOrder[pair[0]] = rows.map(function (r) { return r.name; });
    });
    updateTensionAttractPrompt();
  }
  function updateTensionAttractPrompt() {
    var msg = '';
    if (state.phase === 'run') {
      var idleLeft = SETTINGS.eagleMs - (now() - state.lastProgressAt);
      var carNear = state.sabotageCars.filter(function (c) {
        return c.lane === state.distance && Math.abs(c.x - state.chickenX) < 3;
      })[0];
      var goalLeft = SETTINGS.goalLanes > 0 ? SETTINGS.goalLanes - state.distance : 99;
      if (carNear) msg = '🚗 ' + carNear.name + '’s car is ON the chicken’s lane — HOP!';
      else if (goalLeft <= 3 && goalLeft > 0)
        msg = '🏁 ' + goalLeft + ' lanes to the far side!';
      else if (idleLeft < 4500 && idleLeft > 0 && !state.flying)
        msg = '🦅 Eagle circling — keep the chicken moving!';
      else if (state.bestDistance > 0 && state.distance >= state.bestDistance - 2 &&
               state.distance < state.bestDistance)
        msg = '🏆 ' + (state.bestDistance - state.distance) + ' lanes from the best run!';
    }
    var tEl = $('cc-tension');
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    var cta = $('cc-cta');
    if (state.phase === 'ceremony')
      cta.innerHTML = '🐔 New chicken soon — pick a side: 🪽 help it fly or 🚗 send a car!';
    else if (state.sabotageCars.length)
      cta.innerHTML = '🚗 Sabotage car live! ❤️ likes / 🔁 share = hop · 🎁 medium+ = fly it out!';
    else
      cta.innerHTML = '🎁 small = named sabotage car · 🎁 medium/large = fly forward · ❤️ likes hop · 💬 “go” cheers';
    var attract = $('cc-attract');
    if (state.phase === 'run' && !state.strip.length && state.distance === 0) {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [['🪽', 'Help it fly', 'medium / large gifts carry it forward'],
          ['🚗', 'Or send a car', 'small gift = sabotage car with your name'],
          ['❤️', 'Likes make it hop', 'comment “go” to cheer it on']];
        $('cc-attract-emoji').textContent = lines[attractStep][0];
        $('cc-attract-big').textContent = lines[attractStep][1];
        $('cc-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
  }
  function moveWorld(dt, t) {
    var ramp = 1 + state.distance * SETTINGS.difficultyRampPerLane;
    for (var i = Math.max(0, state.distance - 3); i <= state.distance + 12; i++) {
      var lane = laneAt(i);
      if (lane.type === 'road' || lane.type === 'river') {
        var arr = lane.type === 'road' ? lane.cars : lane.logs;
        for (var j = 0; j < arr.length; j++) {
          arr[j] += lane.dir * lane.speed * (lane.type === 'road' ? ramp : 1) * dt;
          if (arr[j] > COLS + 2) arr[j] -= COLS + 4;
          if (arr[j] < -2) arr[j] += COLS + 4;
        }
      }
      if (lane.type === 'track') {
        if (!lane.trainActive && t >= lane.nextTrainAt) {
          lane.trainActive = true;
          lane.trainX = lane.dir > 0 ? -3 : COLS + 2;
          if (Math.abs(i - state.distance) <= 2) {
            feed.push({ text: '🚂 train coming on lane ' + i + '!' });
            TikLive.audio.beep(523, 240);
          }
        }
        if (lane.trainActive) {
          lane.trainX += lane.dir * 8.5 * dt;
          if (lane.trainX > COLS + 6 || lane.trainX < -7) {
            lane.trainActive = false;
            lane.nextTrainAt = t + 6000 + rng() * 6000;
          }
        }
      }
    }
    // named sabotage cars
    state.sabotageCars = state.sabotageCars.filter(function (car) {
      car.x += car.dir * car.speed * dt;
      return car.x > -2.4 && car.x < COLS + 1.4;
    });
    while (state.sabotageCars.length < SETTINGS.sabotageCarCap &&
           state.sabotageQueue.length && state.phase === 'run') {
      spawnSabotageCar(state.sabotageQueue.shift());
    }
  }
  function checkHazards(t, dt) {
    if (state.phase !== 'run' || state.flying) return;
    var lane = laneAt(state.distance);
    // named cars first — the killer gets credited
    for (var i = 0; i < state.sabotageCars.length; i++) {
      var car = state.sabotageCars[i];
      if (car.lane === state.distance && Math.abs(car.x - state.chickenX) < 0.62) {
        endRun(false, 'sabotage', car.name);
        return;
      }
    }
    if (lane.type === 'road') {
      for (var j = 0; j < lane.cars.length; j++) {
        if (Math.abs(lane.cars[j] - state.chickenX) < 0.62) {
          endRun(false, 'car', null);
          return;
        }
      }
    }
    if (lane.type === 'track' && lane.trainActive &&
        Math.abs(lane.trainX - state.chickenX) < 2.6) {
      endRun(false, 'train', null);
      return;
    }
    if (lane.type === 'river' && t >= state.landingGraceUntil) {
      if (logAt(lane, state.chickenX) !== null) {
        state.chickenX += lane.dir * lane.speed * dt; // ride the log
        if (state.chickenX < -0.45 || state.chickenX > COLS - 0.55) {
          endRun(false, 'river', null);
        }
      } else {
        endRun(false, 'river', null);
      }
      return;
    }
    if (t - state.lastProgressAt >= SETTINGS.eagleMs) {
      endRun(false, 'eagle', null);
    }
  }
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(0.25, (t - lastTick) / 1000);
    lastTick = t;
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.giftGapMs;
      applyGift(state.giftQueue.shift());
    }
    if (state.phase === 'ceremony') {
      moveWorld(dt, t);
      if (t >= state.ceremonyEndsAt) {
        state.runNumber++;
        startRun(); // queued flights/cars/hops carry into the new run
      }
    } else {
      moveWorld(dt, t);
      // flight progress / landing
      if (state.flying && t - state.flying.startedAt >= SETTINGS.flightMs) {
        state.distance = state.flying.to;
        state.hopAt = t;
        state.landingGraceUntil = t + 320;
        state.lastProgressAt = t;
        feed.push({ text: '🐔 landed at lane ' + state.distance });
        state.flying = null;
        if (!checkMilestonesAndGoal()) render();
      }
      if (state.phase === 'run' && !state.flying) {
        if (state.flightQueue.length) {
          startFlight(state.flightQueue.shift());
        } else if (state.pendingHops.length) {
          var nextLane = laneAt(state.distance + 1);
          if (nextLane.type === 'river' &&
              logAt(nextLane, state.chickenX) === null) {
            // free hop waits for a log — never a cheap drown
          } else {
            hopForward(state.pendingHops.shift());
          }
        }
      }
      autopilotStep(t);
      checkHazards(t, dt);
    }
    // camera follows the chicken (or its flight)
    var camTarget = state.flying
      ? state.flying.from + (state.flying.to - state.flying.from) *
        Math.min(1, (t - state.flying.startedAt) / SETTINGS.flightMs)
      : state.distance;
    state.visualLane += (camTarget - state.visualLane) * Math.min(1, dt * 7);
    draw();
    render();
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      bestDistance: state.bestDistance,
      runsCompleted: state.runsCompleted,
      runNumber: state.runNumber,
      helpers: state.helpers,
      saboteurs: state.saboteurs,
      helpedCount: state.helpedCount,
      sabotagedCount: state.sabotagedCount
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved) {
    state.bestDistance = saved.bestDistance || 0;
    state.runsCompleted = saved.runsCompleted || 0;
    state.runNumber = saved.runNumber || 1;
    state.helpers = saved.helpers || {};
    state.saboteurs = saved.saboteurs || {};
    state.helpedCount = saved.helpedCount || 0;
    state.sabotagedCount = saved.sabotagedCount || 0;
    startRun('🐔 Welcome back — best run ' + state.bestDistance +
      ' lanes. Help this chicken beat it, or send a car!');
  } else {
    startRun();
  }
  renderStrip();
  render();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      state = freshState();
      store.clear();
      $('cc-ceremony').classList.add('hidden');
      renderStrip();
      startRun();
      render();
    },
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        runNumber: state.runNumber,
        distance: state.distance,
        goalLanes: SETTINGS.goalLanes,
        bestDistance: state.bestDistance,
        chickenX: Math.round(state.chickenX * 100) / 100,
        laneType: laneAt(state.distance).type,
        flying: !!state.flying,
        flightQueue: state.flightQueue.length,
        pendingHops: state.pendingHops.length,
        sabotageCars: state.sabotageCars.map(function (c) { return c.name; }),
        sabotageQueue: state.sabotageQueue.length,
        giftQueue: state.giftQueue.length,
        giftMode: SETTINGS.giftMode,
        helpedCount: state.helpedCount,
        sabotagedCount: state.sabotagedCount,
        cheers: state.cheers,
        nearMisses: state.nearMisses,
        runsCompleted: state.runsCompleted,
        runsEnded: state.runsEnded,
        outcome: state.outcome,
        killer: state.killer,
        contributors: state.strip.map(function (s) { return s.name; }),
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
