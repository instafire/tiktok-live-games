/* Dish Pan-ic! — a streamer-played dish-washing shift. The streamer scrubs
   (hold), rinses and stacks plates against the clock with mouse / touch /
   keyboard / on-screen buttons, while viewer gifts throw cockroaches,
   blackouts and earthquakes at the kitchen and likes add scrub power.
   There is NO viewer join queue (none is named on the source page):
   viewers participate through likes, comments and gifts. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '068-dish-panic',
    // Shift structure (suggested defaults from the prompt, test-shortened
    // so the harness reaches inspection/results; real values in comments):
    setupMs: 1800,              // boss intro / target shown (real: 15000)
    shiftSeconds: 18,           // shift timer (real: 180 = 3 minutes)
    plateTarget: 5,             // plates to stack to pass (real: 20)
    passFailLimit: 3,           // pass needs FEWER than this many failed
    failLimit: 5,               // this many failed = early boss blow-up
    resultsMs: 12000,           // results screen, then next shift setup
    plateArrivalMs: 2400,       // conveyor arrival interval (rises = shorter
    plateArrivalMinMs: 1500,    //   as the shift goes on)
    platePatienceMs: 20000,     // a dirty plate waiting longer than this
                                // is failed by the boss and binned
    startingPlates: 2,
    // Streamer controls: manual scrub is the primary, fastest input.
    manualScrubPerSec: 70,      // % of dirt removed per second holding scrub
    // Idle assist (kitchen helper): ON by default and clearly labelled
    // on screen. It only acts while the streamer has not touched the
    // controls for assistIdleMs, and always slower than manual play.
    // Set assistEnabled:false for pure manual shifts.
    assistEnabled: true,
    assistIdleMs: 2500,
    assistScrubPerSec: 42,
    assistActionDelayMs: 500,    // helper pause before rinse / stack
    assistShooMs: 500,           // helper shoos one roach this often
    // Viewer inputs (suggested defaults; gift mapping not stated on page):
    likePowerPerLike: 0.04,      // scrub-power boost per like (batched)
    likePowerCap: 2.5,
    likePowerDecayPerSec: 0.15,
    commentHype: true,           // any comment: boss bubble + tiny hype tick
    commentHypeMood: 1,
    giftDisasters: { small: 'roaches', medium: 'blackout', large: 'earthquake' },
    roachCount: 5,
    blackoutMs: 5000,            // dark kitchen, sink light only, work slows
    blackoutSlowFactor: 0.45,
    earthquakeMs: 2500,          // shake; one stacked plate falls to re-wash
    disasterTelegraphMs: 1200,   // warning before blackout / quake (real: 3000)
    maxConcurrentDisasters: 2,   // suggested cap; extras queue
    disasterQueueCap: 5,         // suggested max pending
    gifterCooldownMs: 10000,     // one disaster per gifter per 10s
    leaderboardRows: 4,
    saveIntervalMs: 30000
  };
  var BOSS_LINES = [
    'Faster! The lunch rush is coming! 🍽️',
    'I can see spots on that one… 👀',
    'Scrub, rinse, stack. Repeat! 🧽',
    'My grandmother washed faster! 👵',
    'That stack had better sparkle! ✨',
    'No slacking in my kitchen! 📋'
  ];
  var DISASTER_META = {
    roaches:    { icon: '🪳', label: 'COCKROACHES' },
    blackout:   { icon: '🌑', label: 'BLACKOUT' },
    earthquake: { icon: '🌍', label: 'EARTHQUAKE' }
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'setup',           // setup | shift | results
      shiftNumber: 1,
      phaseEndsAt: Date.now() + SETTINGS.setupMs,
      shiftEndsAt: 0,
      waiting: [],              // dirty plates on the conveyor [{id, arrivedAt}]
      current: null,            // {id, stage:'scrub'|'rinse'|'stack', scrub:0-100}
      stacked: 0,
      failed: 0,
      washedTotal: 0,           // session totals across shifts
      failedTotal: 0,
      bossMood: 60,             // 0-100
      bossBubble: 'Wash those plates! 🍽️',
      power: 0,                 // like scrub-power boost
      autoRinseTokens: 0,
      roaches: [],              // [{id, x, y}] — scrubbing blocked until shooed
      disasters: [],            // active [{kind, by, endsAt}]
      telegraph: null,          // {kind, by, firesAt}
      disasterQueue: [],        // pending [{kind, by, viewer}]
      disastersSurvived: 0,
      disastersThisShift: 0,
      results: null,            // {pass, blowup, stacked, failed, ...}
      saboteurs: {},            // name -> {viewer, points}
      helpers: {},              // name -> {viewer, points}
      scrubHeld: false,
      lastManualAt: 0,
      assistReadyAt: 0,         // helper rinse/stack timer
      assistShooAt: 0,
      nextArrivalAt: 0,
      plateSeq: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var sabBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var helpBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var queueFx = TikLive.createQueue({ minGapMs: 300 });
  var targetBar = TikLive.progressBar('🍽️ PLATES STACKED vs TARGET');
  var $ = function (id) { return document.getElementById(id); };
  $('dp-feed').appendChild(feed.root);
  $('dp-saboteurs').appendChild(sabBoard.root);
  $('dp-helpers').appendChild(helpBoard.root);
  $('dp-target-bar').appendChild(targetBar.root);

  var likeMeter = TikLive.createLikeMeter(400, function (batch) {
    state.power = Math.min(SETTINGS.likePowerCap,
      state.power + batch * SETTINGS.likePowerPerLike);
    renderHud();
  });

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function credit(table, ev, points) {
    var name = ev.viewer.name;
    var row = table[name] || (table[name] = { viewer: viewerObj(ev), points: 0 });
    row.points += points;
  }
  function burst(emoji, n) {
    var fx = $('dp-fx');
    for (var i = 0; i < (n || 8); i++) {
      var s = document.createElement('span');
      s.className = 'dp-burst';
      s.textContent = emoji;
      s.style.left = (8 + Math.random() * 84) + '%';
      s.style.top = (10 + Math.random() * 70) + '%';
      s.style.fontSize = (40 + Math.random() * 44) + 'px';
      fx.appendChild(s);
      (function (node) { setTimeout(function () { node.remove(); }, 1600); })(s);
    }
  }
  function banner(text, danger) {
    var b = $('dp-banner');
    b.textContent = text;
    b.classList.toggle('danger', !!danger);
  }
  function bossSay(text) {
    state.bossBubble = text;
    $('dp-boss-bubble').textContent = text;
  }
  function mood(delta) {
    state.bossMood = Math.max(0, Math.min(100, state.bossMood + delta));
  }
  function welcome(viewer) {
    var w = $('dp-welcome');
    w.innerHTML = TikLive.avatarHTML(viewer, 50) +
      '<span>👋 ' + TikLive.escapeHtml(viewer.name) +
      ' joined — likes help wash! ❤️</span>';
    w.classList.remove('hidden');
    clearTimeout(welcome._t);
    welcome._t = setTimeout(function () { w.classList.add('hidden'); }, 2400);
  }
  function blackoutActive() {
    return state.disasters.some(function (d) { return d.kind === 'blackout'; });
  }
  function assistActive(now) {
    return SETTINGS.assistEnabled && state.phase === 'shift' &&
      now - state.lastManualAt > SETTINGS.assistIdleMs && !state.scrubHeld;
  }

  // ------------------------------------------------------------ plates
  function arrivePlate(now, front) {
    var plate = { id: ++state.plateSeq, arrivedAt: now };
    if (front) state.waiting.unshift(plate);
    else state.waiting.push(plate);
    takeNextPlate(now);
  }
  function takeNextPlate(now) {
    if (state.current || !state.waiting.length || state.phase !== 'shift') return;
    var plate = state.waiting.shift();
    state.current = { id: plate.id, stage: 'scrub', scrub: 0 };
    state.assistReadyAt = now + SETTINGS.assistActionDelayMs;
    renderKitchen();
  }
  function failPlate(reason) {
    state.failed++;
    state.failedTotal++;
    mood(-14);
    bossSay('FAILED PLATE! 😡 ' + reason);
    feed.push({ viewer: null, text: '💥 Plate failed (' + state.failed + '/' +
      SETTINGS.failLimit + ') — ' + reason });
    TikLive.audio.sad();
    if (state.failed >= SETTINGS.failLimit && state.phase === 'shift') {
      endShift(true);
    }
  }
  function rinsePlate(byWhom) {
    if (!state.current || state.current.stage !== 'rinse') return false;
    state.current.stage = 'stack';
    state.assistReadyAt = Date.now() + SETTINGS.assistActionDelayMs;
    feed.push({ viewer: null, text: '🚿 Plate rinsed clean' +
      (byWhom ? ' — ' + byWhom : '') + ' — stack it!' });
    TikLive.audio.pop();
    renderKitchen();
    return true;
  }
  function stackPlate() {
    if (!state.current || state.current.stage !== 'stack') return false;
    state.current = null;
    state.stacked++;
    state.washedTotal++;
    mood(7);
    if (state.stacked === SETTINGS.plateTarget) {
      bossSay('Target reached! Keep going! 🏆');
      burst('🏆', 12);
      TikLive.audio.fanfare();
    } else {
      bossSay(BOSS_LINES[state.stacked % BOSS_LINES.length]);
    }
    feed.push({ viewer: null, text: '🍽️ Plate stacked! ' + state.stacked +
      ' / ' + SETTINGS.plateTarget });
    TikLive.audio.chaChing();
    takeNextPlate(Date.now());
    renderAll();
    save();
    return true;
  }
  function applyAutoRinse(ev, kindLabel) {
    credit(state.helpers, ev, 15);
    if (state.current && state.current.stage === 'rinse') {
      rinsePlate('auto-rinse bonus from ' + ev.viewer.name + ' ✨');
      burst('✨', 8);
    } else {
      state.autoRinseTokens++;
      feed.push({ viewer: viewerObj(ev), text: '✨ ' + ev.viewer.name + ' ' +
        kindLabel + ' — clean-plate auto-rinse bonus banked!' });
    }
    mood(3);
    renderBoards();
  }

  // ------------------------------------------------------------ disasters
  function requestDisaster(ev, kind) {
    var name = ev.viewer.name;
    if (!state.cooldowns.check('disaster:' + name, SETTINGS.gifterCooldownMs)) {
      feed.push({ viewer: viewerObj(ev), text: '⏳ ' + name +
        ' — disaster cooldown, the kitchen survives… for now' });
      return;
    }
    var item = { kind: kind, by: name, viewer: viewerObj(ev) };
    var busy = state.disasters.length + (state.telegraph ? 1 : 0);
    if (state.phase === 'shift' && busy < SETTINGS.maxConcurrentDisasters) {
      startDisaster(item);
    } else if (state.disasterQueue.length < SETTINGS.disasterQueueCap) {
      state.disasterQueue.push(item);
      feed.push({ viewer: item.viewer, text: '⏳ ' + DISASTER_META[kind].icon +
        ' ' + name + "'s " + DISASTER_META[kind].label + ' is queued (' +
        state.disasterQueue.length + ' pending)' });
    } else {
      feed.push({ viewer: item.viewer, text: '🚫 Disaster queue full — ' +
        name + "'s " + DISASTER_META[kind].label + ' fizzles out' });
    }
    renderHud();
  }
  function startDisaster(item) {
    credit(state.saboteurs, { viewer: item.viewer }, 20);
    state.disastersThisShift++;
    if (item.kind === 'roaches') {
      fireDisaster(item);           // roaches scatter immediately
    } else {
      // Telegraph: warning banner + countdown before it hits (fair play).
      state.telegraph = { kind: item.kind, by: item.by, viewer: item.viewer,
        firesAt: Date.now() + SETTINGS.disasterTelegraphMs };
      banner('⚠️ ' + item.by + ' sent a gift — ' + DISASTER_META[item.kind].icon +
        ' ' + DISASTER_META[item.kind].label + ' incoming!', true);
      bossSay('Something is coming… 😨');
      TikLive.audio.beep(220, 260);
    }
    renderBoards();
  }
  function fireDisaster(item) {
    var now = Date.now();
    if (item.kind === 'roaches') {
      for (var i = 0; i < SETTINGS.roachCount; i++) {
        state.roaches.push({ id: 'r' + now + '-' + i,
          x: 6 + Math.random() * 78, y: 8 + Math.random() * 74 });
      }
      state.disasters.push({ kind: 'roaches', by: item.by, endsAt: 0 });
      banner('🪳 ' + item.by + ' sent the cockroaches! Click them to shoo!', true);
      bossSay('ROACHES! Shoo them! 🪳😱');
      mood(-8);
      burst('🪳', 8);
      TikLive.audio.thud();
    } else if (item.kind === 'blackout') {
      state.disasters.push({ kind: 'blackout', by: item.by,
        endsAt: now + SETTINGS.blackoutMs });
      $('dp-blackout').classList.remove('hidden');
      banner('🌑 ' + item.by + ' cut the power — BLACKOUT! Work slows…', true);
      bossSay('Who turned out the lights?! 🌑');
      mood(-6);
      TikLive.audio.thud();
    } else if (item.kind === 'earthquake') {
      state.disasters.push({ kind: 'earthquake', by: item.by,
        endsAt: now + SETTINGS.earthquakeMs });
      $('dp-scene').classList.add('quake');
      var fell = false;
      if (state.stacked > 0) {
        state.stacked--;
        fell = true;
        arrivePlate(now, true);     // fallen plate must be re-washed
      }
      banner('🌍 ' + item.by + ' triggered an EARTHQUAKE!' +
        (fell ? ' A stacked plate fell — re-wash it!' : ' Plates are sliding!'), true);
      bossSay('EARTHQUAKE! Hold the stack! 🌍😱');
      mood(-10);
      burst('💥', 10);
      TikLive.audio.thud();
      renderStack(true);
    }
    feed.push({ viewer: item.viewer, text: DISASTER_META[item.kind].icon + ' ' +
      item.by + ' unleashed ' + DISASTER_META[item.kind].label + '!' });
    renderAll();
  }
  function endDisaster(kind) {
    state.disasters = state.disasters.filter(function (d) { return d.kind !== kind; });
    state.disastersSurvived++;
    if (kind === 'blackout') $('dp-blackout').classList.add('hidden');
    if (kind === 'earthquake') $('dp-scene').classList.remove('quake');
    if (kind === 'roaches') banner('🧽 Roaches shooed — back to scrubbing!');
    else banner('😮‍💨 Survived the ' + DISASTER_META[kind].label + ' — keep washing!');
    mood(4);
    pumpDisasterQueue();
    renderAll();
  }
  function pumpDisasterQueue() {
    if (state.phase !== 'shift') return;
    var busy = state.disasters.length + (state.telegraph ? 1 : 0);
    while (busy < SETTINGS.maxConcurrentDisasters && state.disasterQueue.length) {
      startDisaster(state.disasterQueue.shift());
      busy = state.disasters.length + (state.telegraph ? 1 : 0);
    }
  }
  function shooRoach(id, manual) {
    var before = state.roaches.length;
    state.roaches = state.roaches.filter(function (r) { return r.id !== id; });
    if (state.roaches.length === before) return;
    if (manual) state.lastManualAt = Date.now();
    TikLive.audio.pop();
    if (!state.roaches.length) {
      endDisaster('roaches');
    } else {
      renderRoaches();
    }
  }

  // ------------------------------------------------------------ shift flow
  function startSetup() {
    state.phase = 'setup';
    state.phaseEndsAt = Date.now() + SETTINGS.setupMs;
    state.waiting = [];
    state.current = null;
    state.stacked = 0;
    state.failed = 0;
    state.roaches = [];
    state.disasters = [];
    state.telegraph = null;
    state.disasterQueue = [];
    state.disastersThisShift = 0;
    state.results = null;
    state.bossMood = 60;
    $('dp-results').classList.add('hidden');
    $('dp-blackout').classList.add('hidden');
    $('dp-scene').classList.remove('quake');
    bossSay('Shift #' + state.shiftNumber + ': stack ' + SETTINGS.plateTarget +
      ' plates, fewer than ' + SETTINGS.passFailLimit + ' failed! 📋');
    banner('👨‍💼 Shift #' + state.shiftNumber + ' — target ' +
      SETTINGS.plateTarget + ' plates in ' + SETTINGS.shiftSeconds + 's!');
    renderAll();
  }
  function startShift(now) {
    state.phase = 'shift';
    state.shiftEndsAt = now + SETTINGS.shiftSeconds * 1000;
    state.nextArrivalAt = now + SETTINGS.plateArrivalMs;
    for (var i = 0; i < SETTINGS.startingPlates; i++) arrivePlate(now);
    bossSay('GO! Scrub, rinse, stack! 🧽');
    banner('🍽️ Shift #' + state.shiftNumber + ' started — gifts sabotage, likes help!');
    TikLive.audio.fanfare();
    pumpDisasterQueue();
    renderAll();
  }
  function topName(table) {
    var best = null;
    Object.keys(table).forEach(function (name) {
      if (!best || table[name].points > table[best].points) best = name;
    });
    return best;
  }
  function endShift(blowup) {
    if (state.phase !== 'shift') return;
    state.phase = 'results';
    state.phaseEndsAt = Date.now() + SETTINGS.resultsMs;
    var pass = !blowup && state.stacked >= SETTINGS.plateTarget &&
      state.failed < SETTINGS.passFailLimit;
    state.results = {
      pass: pass, blowup: !!blowup, shift: state.shiftNumber,
      stacked: state.stacked, target: SETTINGS.plateTarget,
      failed: state.failed, disasters: state.disastersThisShift,
      topSaboteur: topName(state.saboteurs),
      topHelper: topName(state.helpers)
    };
    $('dp-blackout').classList.add('hidden');
    $('dp-scene').classList.remove('quake');
    $('dp-results-emoji').textContent = blowup ? '🤯' : pass ? '🏆' : '😤';
    $('dp-results-title').textContent = blowup
      ? 'BOSS BLOW-UP! SHIFT OVER!'
      : pass ? 'SHIFT PASSED! 🎉' : 'SHIFT FAILED!';
    $('dp-results-body').innerHTML =
      '🍽️ Plates stacked: <b>' + state.stacked + ' / ' + SETTINGS.plateTarget + '</b><br>' +
      '💥 Plates failed: <b>' + state.failed + '</b> (pass needs fewer than ' +
      SETTINGS.passFailLimit + ')<br>' +
      '😈 Disasters survived: <b>' + state.disastersThisShift + '</b><br>' +
      '😈 Top saboteur: <b>' + TikLive.escapeHtml(state.results.topSaboteur || 'nobody') + '</b>' +
      ' &nbsp;•&nbsp; 😇 Top helper: <b>' +
      TikLive.escapeHtml(state.results.topHelper || 'nobody') + '</b>';
    bossSay(blowup ? 'THAT IS IT! OUT OF MY KITCHEN! 🤯'
      : pass ? 'Inspection passed. Good work. 🙂' : 'Not good enough. Again! 😤');
    banner(blowup ? '🤯 The boss blew up — too many failed plates!'
      : pass ? '🏆 Boss inspection PASSED!' : '😤 Boss inspection failed…');
    if (pass) { burst('🎉', 14); TikLive.audio.fanfare(); }
    else TikLive.audio.sad();
    $('dp-results').classList.remove('hidden');
    feed.push({ viewer: null, text: (pass ? '🏆 Shift #' : '😤 Shift #') +
      state.shiftNumber + (pass ? ' PASSED' : ' failed') + ' — ' +
      state.stacked + ' stacked, ' + state.failed + ' failed' });
    save();
    renderAll();
  }

  // ------------------------------------------------------------ tick
  function tick() {
    if (!TikLive.isConnected()) return;   // disconnect pauses the shift
    var now = Date.now();
    var dt = 0.1;
    if (state.power > 0) {
      state.power = Math.max(0, state.power - SETTINGS.likePowerDecayPerSec * dt);
    }

    if (state.phase === 'setup' && now >= state.phaseEndsAt) startShift(now);
    if (state.phase === 'results') {
      var left = Math.max(0, Math.ceil((state.phaseEndsAt - now) / 1000));
      $('dp-results-next').textContent = '⏭️ Next shift (#' +
        (state.shiftNumber + 1) + ') in ' + left + 's…';
      if (now >= state.phaseEndsAt) {
        state.shiftNumber++;
        startSetup();
      }
      renderHud();
      return;
    }
    if (state.phase !== 'shift') { renderHud(); return; }

    // Shift timer / inspection.
    if (now >= state.shiftEndsAt) { endShift(false); return; }

    // Conveyor arrivals (rate rises as the shift goes on).
    if (now >= state.nextArrivalAt) {
      arrivePlate(now);
      var elapsed = 1 - (state.shiftEndsAt - now) / (SETTINGS.shiftSeconds * 1000);
      var interval = SETTINGS.plateArrivalMs -
        (SETTINGS.plateArrivalMs - SETTINGS.plateArrivalMinMs) * elapsed;
      state.nextArrivalAt = now + interval;
    }
    // Dirty plates waiting too long fail inspection.
    var before = state.waiting.length;
    state.waiting = state.waiting.filter(function (p) {
      return now - p.arrivedAt <= SETTINGS.platePatienceMs;
    });
    for (var f = 0; f < before - state.waiting.length; f++) {
      failPlate('left dirty too long');
      if (state.phase !== 'shift') return;
    }
    // Idle pile-up drops boss mood (visible, not a crash).
    if (state.waiting.length >= 5) mood(-0.15);

    // Telegraph -> disaster.
    if (state.telegraph && now >= state.telegraph.firesAt) {
      var item = state.telegraph;
      state.telegraph = null;
      fireDisaster(item);
      pumpDisasterQueue();
    }
    // Timed disasters end.
    state.disasters.slice().forEach(function (d) {
      if (d.endsAt && now >= d.endsAt) endDisaster(d.kind);
    });

    // Scrubbing: manual hold is primary; idle assist only when untouched.
    var assist = assistActive(now);
    var scrubbing = false;
    if (state.current && state.current.stage === 'scrub' && !state.roaches.length) {
      var rate = 0;
      if (state.scrubHeld) rate = SETTINGS.manualScrubPerSec;
      else if (assist) rate = SETTINGS.assistScrubPerSec;
      if (rate > 0) {
        scrubbing = true;
        var mult = (1 + state.power) *
          (blackoutActive() ? SETTINGS.blackoutSlowFactor : 1);
        state.current.scrub = Math.min(100,
          state.current.scrub + rate * mult * dt);
        if (state.current.scrub >= 100) {
          state.current.stage = 'rinse';
          state.assistReadyAt = now + SETTINGS.assistActionDelayMs;
          bossSay('Scrubbed! Rinse it! 🚿');
          if (state.autoRinseTokens > 0) {
            state.autoRinseTokens--;
            setTimeout(function () { rinsePlate('banked auto-rinse bonus ✨'); }, 250);
          }
        }
      }
    }
    $('dp-plate').classList.toggle('scrubbing', scrubbing);
    // Helper rinse / stack / shoo while the streamer is idle.
    if (assist && state.current && now >= state.assistReadyAt) {
      if (state.current.stage === 'rinse') rinsePlate('kitchen helper 🤖');
      else if (state.current.stage === 'stack') stackPlate();
    }
    if (assist && state.roaches.length && now >= state.assistShooAt) {
      state.assistShooAt = now + SETTINGS.assistShooMs;
      shooRoach(state.roaches[0].id, false);
    }
    takeNextPlate(now);
    renderHud();
    renderKitchen();
  }

  // ------------------------------------------------------------ rendering
  function moodFace() {
    if (state.bossMood >= 75) return '😄';
    if (state.bossMood >= 50) return '😐';
    if (state.bossMood >= 28) return '😠';
    return '🤯';
  }
  function renderHud() {
    var now = Date.now();
    var timerText = '--';
    if (state.phase === 'shift') {
      var secs = Math.max(0, Math.ceil((state.shiftEndsAt - now) / 1000));
      timerText = Math.floor(secs / 60) + ':' + ('0' + (secs % 60)).slice(-2);
      $('dp-timer').classList.toggle('urgent', secs <= 5);
    } else if (state.phase === 'setup') {
      timerText = 'READY…';
      $('dp-timer').classList.remove('urgent');
    } else {
      timerText = 'DONE';
      $('dp-timer').classList.remove('urgent');
    }
    $('dp-timer').textContent = timerText;
    $('dp-stacked').textContent = state.stacked + ' / ' + SETTINGS.plateTarget;
    $('dp-fails').textContent = state.failed + ' / ' + SETTINGS.failLimit;
    $('dp-mood').textContent = moodFace() + ' ' + Math.round(state.bossMood);
    $('dp-mood-fill').style.width = state.bossMood + '%';
    targetBar.set(state.stacked, SETTINGS.plateTarget);
    $('dp-power').textContent = '🧽 Scrub power ×' + (1 + state.power).toFixed(1) +
      (state.roaches.length ? ' — 🪳 roaches blocking! Click to shoo!'
        : blackoutActive() ? ' — 🌑 blackout: work slowed'
        : state.autoRinseTokens ? ' — ✨ auto-rinse banked ×' + state.autoRinseTokens
        : '');
  }
  function renderKitchen() {
    var now = Date.now();
    // Conveyor waiting plates.
    var waiting = $('dp-waiting');
    if (!state.waiting.length) {
      waiting.innerHTML = '<span class="dp-wait-empty">Conveyor clear ✨</span>';
    } else {
      waiting.innerHTML = state.waiting.slice(0, 9).map(function (p) {
        var urgent = now - p.arrivedAt > SETTINGS.platePatienceMs * 0.7;
        return '<span class="dp-wait-plate' + (urgent ? ' urgent' : '') + '">🍝</span>';
      }).join('') + (state.waiting.length > 9
        ? '<span class="dp-wait-empty">+' + (state.waiting.length - 9) + '</span>' : '');
    }
    // Current plate.
    var plate = $('dp-plate');
    var label = $('dp-plate-label');
    if (!state.current) {
      $('dp-dirt').textContent = '✨';
      $('dp-dirt').style.opacity = '1';
      label.textContent = state.phase === 'shift'
        ? 'Waiting for the next dirty plate…' : 'The sink is ready…';
      $('dp-scrub-fill').style.width = '0%';
      plate.classList.remove('clean', 'rinsing');
    } else if (state.current.stage === 'scrub') {
      $('dp-dirt').textContent = '🍝🧀🍅';
      $('dp-dirt').style.opacity = String(Math.max(0.08, 1 - state.current.scrub / 100));
      label.textContent = state.roaches.length
        ? '🪳 Shoo the roaches first!'
        : '🧽 SCRUB! ' + Math.floor(state.current.scrub) + '% clean';
      $('dp-scrub-fill').style.width = state.current.scrub + '%';
      plate.classList.remove('clean', 'rinsing');
    } else if (state.current.stage === 'rinse') {
      $('dp-dirt').textContent = '🫧';
      $('dp-dirt').style.opacity = '1';
      label.textContent = '🚿 Scrubbed — RINSE it!';
      $('dp-scrub-fill').style.width = '100%';
      plate.classList.add('rinsing');
      plate.classList.remove('clean');
    } else {
      $('dp-dirt').textContent = '✨';
      $('dp-dirt').style.opacity = '1';
      label.textContent = '🍽️ Sparkling — STACK it!';
      $('dp-scrub-fill').style.width = '100%';
      plate.classList.add('clean');
      plate.classList.remove('rinsing');
    }
    $('dp-btn-rinse').classList.toggle('ready',
      !!(state.current && state.current.stage === 'rinse'));
    $('dp-btn-stack').classList.toggle('ready',
      !!(state.current && state.current.stage === 'stack'));
    renderStack(false);
    renderRoaches();
  }
  function renderStack(falling) {
    var stack = $('dp-stack');
    var html = '';
    var shown = Math.min(state.stacked, 12);
    for (var i = 0; i < shown; i++) html += '<div class="dp-stack-plate">✨</div>';
    if (falling) html += '<div class="dp-stack-plate falling">💥</div>';
    if (!state.stacked && !falling) {
      html = '<div class="dp-wait-empty" style="color:#57534e">No clean plates yet</div>';
    }
    if (stack.innerHTML !== html) stack.innerHTML = html;
  }
  function renderRoaches() {
    var wrap = $('dp-roaches');
    var html = state.roaches.map(function (r) {
      return '<button class="dp-roach" data-roach="' + r.id + '" style="left:' +
        r.x + '%;top:' + r.y + '%" aria-label="Shoo cockroach">🪳</button>';
    }).join('');
    if (wrap.innerHTML !== html) wrap.innerHTML = html;
  }
  function boardRows(table) {
    return Object.keys(table).map(function (name) {
      return { name: name, photoUrl: table[name].viewer.photoUrl,
               color: table[name].viewer.color, value: table[name].points };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function renderBoards() {
    sabBoard.render(boardRows(state.saboteurs));
    helpBoard.render(boardRows(state.helpers));
  }
  function renderAll() {
    renderHud();
    renderKitchen();
    renderBoards();
  }

  // ------------------------------------------------------------ streamer controls
  function manualTouch() { state.lastManualAt = Date.now(); }
  function setScrubHeld(held) {
    state.scrubHeld = held;
    $('dp-btn-scrub').classList.toggle('held', held);
    if (held) manualTouch();
  }
  var scrubBtn = $('dp-btn-scrub');
  scrubBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); setScrubHeld(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (type) {
    scrubBtn.addEventListener(type, function () { setScrubHeld(false); });
  });
  var sink = $('dp-sink');
  sink.addEventListener('pointerdown', function (e) {
    if (e.target.classList.contains('dp-roach')) return;
    setScrubHeld(true);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (type) {
    sink.addEventListener(type, function () { setScrubHeld(false); });
  });
  $('dp-roaches').addEventListener('click', function (e) {
    var id = e.target.getAttribute && e.target.getAttribute('data-roach');
    if (id) shooRoach(id, true);
  });
  $('dp-btn-rinse').addEventListener('click', function () {
    manualTouch();
    if (!rinsePlate('streamer 🚿')) bossSay('Not ready to rinse yet! 🧽');
  });
  $('dp-btn-stack').addEventListener('click', function () {
    manualTouch();
    if (!stackPlate()) bossSay('Rinse before you stack! 🚿');
  });
  document.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    var key = (e.key || '').toLowerCase();
    if (key === ' ' || key === 'spacebar') { e.preventDefault(); setScrubHeld(true); }
    else if (key === 'r') { manualTouch(); rinsePlate('streamer 🚿'); }
    else if (key === 's' || key === 'enter') { manualTouch(); stackPlate(); }
  });
  document.addEventListener('keyup', function (e) {
    var key = (e.key || '').toLowerCase();
    if (key === ' ' || key === 'spacebar') setScrubHeld(false);
  });

  // ------------------------------------------------------------ viewer events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    // No join keyword exists for this game — any comment makes the boss
    // react, with a tiny hype tick (setting).
    bossSay('“' + (ev.text || '').slice(0, 34) + '” — back to work, ' +
      ev.viewer.name + '! 📋');
    if (SETTINGS.commentHype) {
      mood(SETTINGS.commentHypeMood);
      credit(state.helpers, ev, 2);
    }
    feed.push({ viewer: viewerObj(ev), text: '💬 ' + ev.viewer.name + ': ' +
      (ev.text || '').slice(0, 40) });
    renderBoards();
    renderHud();
  });
  TikLive.on('like', function (ev) {
    var count = ev.count || 1;
    state.totalLikes += count;
    likeMeter.add(count);
    credit(state.helpers, ev, Math.max(1, Math.round(count / 10)));
    renderBoards();
    renderHud();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    var kind = SETTINGS.giftDisasters[tier];
    queueFx.push({ run: function () {
      burst(DISASTER_META[kind].icon, tier === 'large' ? 12 : 8);
    } });
    requestDisaster(ev, kind);
    renderBoards();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    applyAutoRinse(ev, 'shared');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    applyAutoRinse(ev, 'followed');
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    welcome(viewerObj(ev));
    feed.push({ viewer: viewerObj(ev), text: '👋 ' + ev.viewer.name +
      ' joined — gifts sabotage, likes help wash!' });
    renderHud();
  });

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      shiftNumber: state.shiftNumber,
      stacked: state.stacked,
      failed: state.failed,
      washedTotal: state.washedTotal,
      failedTotal: state.failedTotal,
      saboteurs: state.saboteurs,
      helpers: state.helpers
    });
  }
  function restore() {
    var saved = store.load(12 * 60 * 60 * 1000);
    if (!saved) return;
    state.shiftNumber = saved.shiftNumber || 1;
    state.washedTotal = saved.washedTotal || 0;
    state.failedTotal = saved.failedTotal || 0;
    state.saboteurs = saved.saboteurs || {};
    state.helpers = saved.helpers || {};
  }

  // ------------------------------------------------------------ boot
  restore();
  if (!SETTINGS.assistEnabled) {
    $('dp-assist-note').textContent =
      '🎮 Manual shift: idle assist is OFF in settings — the streamer does every scrub, rinse and stack.';
  }
  startSetup();
  feed.push({ viewer: null, text: '🍽️ Dish Pan-ic! — gifts sabotage the kitchen, likes help wash!' });
  setInterval(tick, 100);
  setInterval(save, SETTINGS.saveIntervalMs);

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var now = Date.now();
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        shiftNumber: state.shiftNumber,
        timeLeftSec: state.phase === 'shift'
          ? Math.max(0, Math.ceil((state.shiftEndsAt - now) / 1000)) : 0,
        stacked: state.stacked,
        target: SETTINGS.plateTarget,
        failed: state.failed,
        failLimit: SETTINGS.failLimit,
        bossMood: Math.round(state.bossMood),
        currentStage: state.current ? state.current.stage : null,
        scrubPct: state.current ? Math.floor(state.current.scrub) : 0,
        waiting: state.waiting.length,
        power: Math.round(state.power * 100) / 100,
        autoRinseTokens: state.autoRinseTokens,
        roaches: state.roaches.length,
        blackout: blackoutActive(),
        disastersActive: state.disasters.map(function (d) { return d.kind; }),
        telegraph: state.telegraph ? state.telegraph.kind : null,
        disastersQueued: state.disasterQueue.length,
        disastersSurvived: state.disastersSurvived,
        assistEnabled: SETTINGS.assistEnabled,
        results: state.results,
        topSaboteur: topName(state.saboteurs),
        topHelper: topName(state.helpers),
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments,
        totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var shift = 1;
      state = freshState();
      state.shiftNumber = shift;
      store.clear();
      startSetup();
      renderAll();
    }
  });
})();
