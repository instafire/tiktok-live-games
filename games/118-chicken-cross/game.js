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
        feed.push({ text: '😱 near miss vs ' + car.name + '’s car' });
        TikLive.audio.beep(1560, 160);
      }
    });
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
    if (flight.mega) confetti(18, ['🌟', '🪶', '✨']);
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
  function colX(x) { return 76 + (canvas.width - 152) / COLS * (x + 0.5); }
  function laneY(laneIdx) { return 806 - (laneIdx - state.visualLane) * LANE_H; }
  function drawCar(x, y, dir, color, name) {
    var w = 118, h = 62;
    ctx.save();
    ctx.translate(x, y);
    if (dir < 0) ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath(); ctx.ellipse(0, h / 2 + 8, w / 2, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, 14);
    else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(-w / 2 + 14, -h / 2 + 10, w - 52, 20); // voxel cabin glass
    ctx.fillStyle = '#1f2937';
    [[-w / 2 + 18, h / 2 - 4], [w / 2 - 30, h / 2 - 4]].forEach(function (p) {
      ctx.beginPath(); ctx.arc(p[0] + 6, p[1], 13, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = '#fde047';
    ctx.fillRect(w / 2 - 8, -12, 8, 12); // headlight
    ctx.restore();
    if (name) {
      ctx.font = '900 30px system-ui'; ctx.textAlign = 'center';
      var label = '🚗 ' + name;
      var tw = ctx.measureText(label).width + 30;
      ctx.fillStyle = 'rgba(153,27,27,.92)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x - tw / 2, y - 96, tw, 42, 12);
      else ctx.rect(x - tw / 2, y - 96, tw, 42);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x, y - 64);
    }
  }
  function draw() {
    var w = canvas.width, h = canvas.height;
    var t = now();
    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(0, 0, w, h);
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
          ctx.fillStyle = finish
            ? ((c + i) % 2 ? '#111827' : '#f8fafc')
            : ((c + i) % 2 ? '#4ade80' : '#22c55e');
          ctx.fillRect(40 + c * ((w - 80) / COLS), top, (w - 80) / COLS, LANE_H);
        }
        ctx.fillStyle = '#16a34a';
        ctx.fillRect(0, top, 40, LANE_H); ctx.fillRect(w - 40, top, 40, LANE_H);
        if (finish) {
          ctx.font = '900 44px system-ui'; ctx.textAlign = 'center';
          ctx.fillStyle = '#111827';
          ctx.fillText('🏁 FAR SIDE 🏁', w / 2, y + 14);
        } else if (i > 0) {
          ctx.font = '58px system-ui'; ctx.textAlign = 'center';
          ctx.fillText(lane.deco, colX(lane.decoCol), y + 20);
        }
      } else if (lane.type === 'road') {
        ctx.fillStyle = '#374151';
        ctx.fillRect(0, top, w, LANE_H);
        ctx.fillStyle = '#f8fafc';
        for (var d = 0; d < 8; d++) ctx.fillRect(30 + d * 128, y - 4, 64, 8);
        lane.cars.forEach(function (cx, ci) {
          drawCar(colX(cx), y, lane.dir,
            carColors[(i * 2 + ci) % carColors.length], null);
        });
      } else if (lane.type === 'river') {
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(0, top, w, LANE_H);
        ctx.font = '40px system-ui'; ctx.textAlign = 'center';
        for (var wv = 0; wv < 5; wv++) {
          ctx.fillText('〰️', 110 + wv * 210 + Math.sin(t / 500 + i + wv) * 12, y + 14);
        }
        lane.logs.forEach(function (lx) {
          var logW = (w - 152) / COLS * 2.5;
          ctx.fillStyle = '#92400e';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(colX(lx) - logW / 2, y - 30, logW, 60, 26);
          else ctx.rect(colX(lx) - logW / 2, y - 30, logW, 60);
          ctx.fill();
          ctx.strokeStyle = '#78350f'; ctx.lineWidth = 5;
          for (var ring = -1; ring <= 1; ring++) {
            ctx.beginPath();
            ctx.ellipse(colX(lx) + ring * logW / 3.4, y, 16, 20, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        });
      } else if (lane.type === 'track') {
        ctx.fillStyle = '#78716c';
        ctx.fillRect(0, top, w, LANE_H);
        ctx.fillStyle = '#57534e';
        for (var tie = 0; tie < 9; tie++) ctx.fillRect(24 + tie * 118, top + 12, 52, LANE_H - 24);
        ctx.fillStyle = '#d6d3d1';
        ctx.fillRect(0, y - 26, w, 9); ctx.fillRect(0, y + 17, w, 9);
        // crossing lights blink when a train is coming
        var warn = lane.trainActive || (lane.nextTrainAt - t < 1800);
        ctx.font = '52px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(warn && Math.floor(t / 280) % 2 ? '🔴' : '🚦', 52, y + 18);
        ctx.fillText(warn && Math.floor(t / 280) % 2 ? '🔴' : '🚦', w - 52, y + 18);
        if (lane.trainActive) {
          var tx = colX(lane.trainX);
          for (var seg = 0; seg < 4; seg++) {
            var sx = tx - lane.dir * seg * 150;
            ctx.fillStyle = seg === 0 ? '#dc2626' : '#2563eb';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(sx - 72, y - 38, 144, 76, 12);
            else ctx.rect(sx - 72, y - 38, 144, 76);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,.85)';
            ctx.fillRect(sx - 52, y - 26, 104, 22);
          }
          ctx.font = '76px system-ui';
          ctx.fillText('🚂', tx + lane.dir * 60, y + 26);
        }
      }
      if (i > 0 && i % 5 === 0) {
        ctx.font = '900 30px system-ui'; ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.fillText(i + 'm', 12, top + 36);
      }
    }
    // named sabotage cars (on top of their lane)
    state.sabotageCars.forEach(function (car) {
      drawCar(colX(car.x), laneY(car.lane), car.dir, '#991b1b', car.name);
    });
    // chicken
    var cx = colX(state.chickenX);
    var cy = laneY(state.flying
      ? state.flying.from + (state.flying.to - state.flying.from) *
        Math.min(1, (t - state.flying.startedAt) / SETTINGS.flightMs)
      : state.distance);
    var hopP = Math.min(1, (t - state.hopAt) / 260);
    var hopLift = state.flying ? 130 : Math.sin(hopP * Math.PI) * 34;
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 40, 52 - hopLift * 0.12, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    if (state.flying) {
      ctx.font = '84px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('🪽', cx - 78, cy - hopLift + 16 + Math.sin(t / 90) * 10);
      ctx.fillText('🪽', cx + 78, cy - hopLift + 16 - Math.sin(t / 90) * 10);
      if (state.flying.mega) {
        ctx.font = '64px system-ui';
        ctx.fillText('🌟', cx, cy - hopLift - 84);
      }
    }
    ctx.font = '104px system-ui'; ctx.textAlign = 'center';
    var dead = state.phase === 'ceremony' && state.outcome !== 'far-side';
    ctx.save();
    ctx.translate(cx, cy - hopLift + 36);
    if (dead) ctx.rotate(Math.PI / 2);
    else ctx.rotate(Math.sin(t / 300) * 0.06);
    ctx.fillText(dead ? '🍗' : '🐔', 0, 0);
    ctx.restore();
    if (state.hearts > 0 && t - state.runStartedAt < 999999 && state.phase === 'run') {
      ctx.font = '44px system-ui';
      ctx.fillText('💖', cx + 66, cy - hopLift - 52 + Math.sin(t / 420) * 7);
    }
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
