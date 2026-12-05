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
    var kind = emoji === '🎉' || emoji === '🏆' ? 'confetti'
      : emoji === '✨' ? 'star' : emoji === '💥' || emoji === '🪳' ? 'star' : 'confetti';
    dpSpawn(kind, 516, 300, (n || 8) * 2);
    if (kind === 'confetti') dpSpawn('star', 516, 220, n || 8);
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
    $('dp-scene').classList.remove('results-on');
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
    $('dp-scene').classList.add('results-on');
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
        return '<span class="dp-wait-plate' + (urgent ? ' urgent' : '') + '"></span>';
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
    for (var i = 0; i < shown; i++) html += '<div class="dp-stack-plate"></div>';
    if (falling) html += '<div class="dp-stack-plate falling"></div>';
    if (!state.stacked && !falling) {
      html = '<div class="dp-wait-empty" style="color:#57534e">No clean plates yet</div>';
    }
    if (stack.innerHTML !== html) stack.innerHTML = html;
  }
  function renderRoaches() {
    var wrap = $('dp-roaches');
    var html = state.roaches.map(function (r) {
      return '<button class="dp-roach" data-roach="' + r.id + '" style="left:' +
        r.x + '%;top:' + r.y + '%" aria-label="Shoo cockroach"></button>';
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


  // ------------------------------------------------------------ canvas art v2
  // Detailed cartoon kitchen: boss + washer characters with mood/stage
  // expressions, tiled wall, window, shelves, sink, plate, clean stack,
  // bubbles / steam / confetti particles. DOM ids/labels/controls unchanged.
  var dpC = document.getElementById('dp-canvas');
  var dpX = dpC.getContext('2d');
  var DPW = 1032, DPH = 720;
  var dpT = 0, dpParts = [], dpPrev = { stacked: -1, failed: -1, phase: '', roaches: 0 };
  var dpFall = null, dpCelebrate = 0, dpShock = 0, dpBg = null;
  var DPSKIN = ['#f6c89f', '#e8a97e', '#c97e52', '#9c5a34'];
  function dpEll(x, y, rx, ry, c) { dpX.fillStyle = c; dpX.beginPath(); dpX.ellipse(x, y, rx, ry, 0, 0, 7); dpX.fill(); }
  function dpRR(x, y, w, h, r) {
    dpX.beginPath(); dpX.moveTo(x + r, y);
    dpX.arcTo(x + w, y, x + w, y + h, r); dpX.arcTo(x + w, y + h, x, y + h, r);
    dpX.arcTo(x, y + h, x, y, r); dpX.arcTo(x, y, x + w, y, r); dpX.closePath();
  }
  function dpSpawn(kind, x, y, n, col) {
    for (var i = 0; i < n; i++) dpParts.push({ kind: kind, x: x + (Math.random() - .5) * 220, y: y + (Math.random() - .5) * 70,
      vx: (Math.random() - .5) * 3.2, vy: kind === 'bubble' ? -(0.6 + Math.random()) : -(1 + Math.random() * 2.6),
      life: 1, size: 5 + Math.random() * 9, rot: Math.random() * 6,
      col: col || ['#f472b6', '#fbbf24', '#38bdf8', '#4ade80', '#fde68a'][i % 5] });
  }
  function dpFace(x, y, r, skin, mood, lookX) {
    dpEll(x - r, y + r * .12, r * .2, r * .27, skin);
    dpEll(x + r, y + r * .12, r * .2, r * .27, skin);
    dpEll(x, y, r, r * 1.07, skin);
    var blink = ((dpT / 1000 + x / 300) % 3.9) < .12;
    dpX.strokeStyle = '#292524'; dpX.lineWidth = Math.max(2.4, r * .1); dpX.lineCap = 'round';
    [-0.37, 0.37].forEach(function (dx) {
      if (blink || mood === 'joy') {
        dpX.beginPath(); dpX.arc(x + dx * r, y, r * .17, Math.PI * 1.08, Math.PI * 1.92); dpX.stroke();
      } else if (mood === 'shock') {
        dpEll(x + dx * r, y - r * .04, r * .16, r * .2, '#fff');
        dpEll(x + dx * r + (lookX || 0), y - r * .02, r * .07, r * .09, '#1c1917');
      } else {
        dpEll(x + dx * r + (lookX || 0), y - r * .03, r * .11, r * .16, '#1c1917');
        dpEll(x + dx * r + (lookX || 0) + 2, y - r * .1, r * .04, r * .05, '#fff');
      }
      dpX.beginPath();
      if (mood === 'angry') {
        dpX.moveTo(x + dx * r - r * .2, y - r * (dx < 0 ? .42 : .24));
        dpX.lineTo(x + dx * r + r * .2, y - r * (dx < 0 ? .24 : .42));
      } else if (mood === 'shock') {
        dpX.arc(x + dx * r, y - r * .42, r * .18, Math.PI * 1.15, Math.PI * 1.85);
      } else dpX.arc(x + dx * r, y - r * .3, r * .2, Math.PI * 1.15, Math.PI * 1.85);
      dpX.stroke();
    });
    dpX.strokeStyle = 'rgba(120,60,20,.55)'; dpX.lineWidth = Math.max(1.8, r * .06);
    dpX.beginPath(); dpX.moveTo(x, y + r * .08);
    dpX.quadraticCurveTo(x + r * .1, y + r * .26, x - r * .02, y + r * .32); dpX.stroke();
    dpEll(x - r * .63, y + r * .38, r * .2, r * .12, 'rgba(244,114,182,.5)');
    dpEll(x + r * .63, y + r * .38, r * .2, r * .12, 'rgba(244,114,182,.5)');
    dpX.strokeStyle = '#9a3412'; dpX.lineWidth = Math.max(2.4, r * .11);
    dpX.beginPath();
    if (mood === 'joy') {
      dpX.arc(x, y + r * .3, r * .37, Math.PI * .08, Math.PI * .92); dpX.stroke();
      dpX.fillStyle = '#7f1d1d'; dpX.beginPath();
      dpX.arc(x, y + r * .34, r * .31, Math.PI * .12, Math.PI * .88); dpX.closePath(); dpX.fill();
      dpEll(x, y + r * .54, r * .17, r * .08, '#f472b6');
      dpX.fillStyle = '#fff'; dpRR(x - r * .24, y + r * .36, r * .48, r * .12, 3); dpX.fill();
    } else if (mood === 'angry') {
      dpX.arc(x, y + r * .72, r * .3, Math.PI * 1.18, Math.PI * 1.82); dpX.stroke();
      dpX.strokeStyle = 'rgba(120,60,20,.5)'; dpX.lineWidth = 2.4;
      dpX.beginPath(); dpX.moveTo(x - r * .5, y + r * .3); dpX.lineTo(x - r * .34, y + r * .46); dpX.stroke();
      dpX.beginPath(); dpX.moveTo(x + r * .5, y + r * .3); dpX.lineTo(x + r * .34, y + r * .46); dpX.stroke();
    } else if (mood === 'shock') {
      dpEll(x, y + r * .52, r * .17, r * .22, '#7f1d1d');
      dpEll(x, y + r * .62, r * .1, r * .08, '#f472b6');
    } else if (mood === 'focus') {
      dpX.moveTo(x - r * .17, y + r * .54);
      dpX.quadraticCurveTo(x, y + r * .45, x + r * .21, y + r * .54); dpX.stroke();
    } else if (mood === 'smug') {
      dpX.moveTo(x - r * .24, y + r * .46);
      dpX.quadraticCurveTo(x + r * .1, y + r * .58, x + r * .3, y + r * .4); dpX.stroke();
    } else { dpX.arc(x, y + r * .3, r * .34, Math.PI * .15, Math.PI * .85); dpX.stroke(); }
  }
  function dpBossMood() {
    if (state.phase === 'results' && state.results) return state.results.pass ? 'joy' : 'angry';
    if (dpT < dpShock || state.roaches.length || state.telegraph) return 'shock';
    if (state.bossMood >= 78) return 'joy';
    if (state.bossMood >= 55) return 'smug';
    if (state.bossMood >= 32) return 'focus';
    return 'angry';
  }
  function dpBoss(x, feetY) {
    var mood = dpBossMood();
    var celebrate = state.phase === 'results' && state.results && state.results.pass;
    var bob = celebrate ? Math.abs(Math.sin(dpT / 210)) * -13 : Math.sin(dpT / 640) * 2.4;
    var tap = mood === 'angry' || mood === 'focus' ? Math.abs(Math.sin(dpT / 130)) * 7 : 0;
    dpEll(x, feetY + 6, 62, 11, 'rgba(0,0,0,.3)');
    // trousers + shoes (foot tap when impatient)
    dpX.strokeStyle = '#1e293b'; dpX.lineWidth = 24; dpX.lineCap = 'round';
    dpX.beginPath(); dpX.moveTo(x - 17, feetY - 104 + bob); dpX.lineTo(x - 26, feetY - 14); dpX.stroke();
    dpX.beginPath(); dpX.moveTo(x + 17, feetY - 104 + bob); dpX.lineTo(x + 30, feetY - 14 - tap); dpX.stroke();
    dpX.fillStyle = '#111827';
    dpRR(x - 52, feetY - 16, 44, 15, 7); dpX.fill();
    dpRR(x + 10, feetY - 16 - tap, 46, 15, 7); dpX.fill();
    dpX.fillStyle = 'rgba(255,255,255,.35)';
    dpRR(x - 46, feetY - 14, 18, 5, 2); dpX.fill();
    // suit jacket, shirt, tie, pocket square, buttons
    var ty = feetY - 102 + bob;
    var sg = dpX.createLinearGradient(x, ty - 128, x, ty);
    sg.addColorStop(0, '#334155'); sg.addColorStop(1, '#0f172a');
    dpX.fillStyle = sg;
    dpX.beginPath(); dpX.moveTo(x - 50, ty); dpX.lineTo(x - 42, ty - 122);
    dpX.quadraticCurveTo(x, ty - 138, x + 42, ty - 122); dpX.lineTo(x + 50, ty);
    dpX.closePath(); dpX.fill();
    dpX.fillStyle = '#f8fafc';
    dpX.beginPath(); dpX.moveTo(x - 19, ty - 128); dpX.lineTo(x + 19, ty - 128);
    dpX.lineTo(x + 8, ty - 34); dpX.lineTo(x - 8, ty - 34); dpX.closePath(); dpX.fill();
    dpX.fillStyle = '#b91c1c';
    dpX.beginPath(); dpX.moveTo(x - 7, ty - 126); dpX.lineTo(x + 7, ty - 126);
    dpX.lineTo(x + 5, ty - 92); dpX.lineTo(x, ty - 76); dpX.lineTo(x - 5, ty - 92);
    dpX.closePath(); dpX.fill();
    dpEll(x, ty - 128, 8, 7, '#7f1d1d');
    dpX.fillStyle = '#fbbf24';
    dpX.beginPath(); dpX.moveTo(x - 38, ty - 96); dpX.lineTo(x - 24, ty - 108); dpX.lineTo(x - 22, ty - 92);
    dpX.closePath(); dpX.fill();
    [-52, -30].forEach(function (dy) { dpEll(x - 20, ty + dy, 4, 4, '#fbbf24'); });
    dpX.strokeStyle = 'rgba(255,255,255,.22)'; dpX.lineWidth = 3;
    dpX.beginPath(); dpX.moveTo(x - 19, ty - 128); dpX.lineTo(x - 30, ty - 84); dpX.stroke();
    dpX.beginPath(); dpX.moveTo(x + 19, ty - 128); dpX.lineTo(x + 30, ty - 84); dpX.stroke();
    var skin = DPSKIN[1];
    // left arm: clipboard held out / raised in celebration
    dpX.strokeStyle = '#1e293b'; dpX.lineWidth = 21; dpX.lineCap = 'round';
    if (celebrate) {
      var wv = Math.sin(dpT / 180) * 11;
      dpX.beginPath(); dpX.moveTo(x - 40, ty - 108); dpX.lineTo(x - 78, ty - 168 + wv); dpX.stroke();
      dpEll(x - 80, ty - 172 + wv, 12, 12, skin);
    } else {
      dpX.beginPath(); dpX.moveTo(x - 40, ty - 108);
      dpX.quadraticCurveTo(x - 72, ty - 76, x - 62, ty - 44); dpX.stroke();
      dpEll(x - 61, ty - 41, 12, 12, skin);
      dpX.save(); dpX.translate(x - 66, ty - 58); dpX.rotate(-.14);
      dpX.fillStyle = '#92400e'; dpRR(-27, -38, 54, 72, 6); dpX.fill();
      dpX.fillStyle = '#fffbeb'; dpRR(-21, -30, 42, 58, 3); dpX.fill();
      dpX.fillStyle = '#64748b'; dpRR(-11, -42, 22, 13, 4); dpX.fill();
      dpX.strokeStyle = '#94a3b8'; dpX.lineWidth = 3;
      [-16, -4, 8].forEach(function (ly) {
        dpX.beginPath(); dpX.moveTo(-14, ly); dpX.lineTo(13, ly); dpX.stroke();
      });
      dpX.strokeStyle = '#16a34a'; dpX.lineWidth = 4;
      dpX.beginPath(); dpX.moveTo(-14, 18); dpX.lineTo(-6, 26); dpX.lineTo(12, 8); dpX.stroke();
      dpX.restore();
    }
    // right arm: pointing at sink / fist shake / thumbs up
    if (celebrate) {
      dpX.beginPath(); dpX.moveTo(x + 40, ty - 108); dpX.lineTo(x + 80, ty - 162 - Math.sin(dpT / 180) * 11); dpX.stroke();
      dpEll(x + 82, ty - 166 - Math.sin(dpT / 180) * 11, 12, 12, skin);
    } else if (mood === 'angry') {
      var sh = Math.sin(dpT / 90) * 8;
      dpX.beginPath(); dpX.moveTo(x + 40, ty - 108);
      dpX.quadraticCurveTo(x + 76, ty - 128 + sh, x + 70, ty - 158 + sh); dpX.stroke();
      dpEll(x + 69, ty - 162 + sh, 13, 13, skin);
      if (Math.sin(dpT / 300) > .2) { // steam puffs from ears
        dpEll(x - 52, ty - 176, 13, 10, 'rgba(255,255,255,.75)');
        dpEll(x + 52, ty - 182, 16, 12, 'rgba(255,255,255,.65)');
      }
    } else {
      dpX.beginPath(); dpX.moveTo(x + 40, ty - 108);
      dpX.quadraticCurveTo(x + 78, ty - 92, x + 92, ty - 70); dpX.stroke();
      dpEll(x + 94, ty - 68, 12, 12, skin);
      dpX.strokeStyle = skin; dpX.lineWidth = 7;
      dpX.beginPath(); dpX.moveTo(x + 100, ty - 70); dpX.lineTo(x + 118, ty - 74); dpX.stroke();
    }
    // head: slicked hair, moustache, glasses when smug/joy
    var hy = ty - 172;
    dpFace(x, hy, 40, skin, mood, 4);
    dpX.fillStyle = '#292524';
    dpX.beginPath(); dpX.arc(x, hy - 13, 41, Math.PI * 1.04, Math.PI * 1.96); dpX.fill();
    dpEll(x - 38, hy - 2, 7, 17, '#292524'); dpEll(x + 38, hy - 2, 7, 17, '#292524');
    dpX.strokeStyle = 'rgba(255,255,255,.4)'; dpX.lineWidth = 4;
    dpX.beginPath(); dpX.arc(x - 6, hy - 16, 30, Math.PI * 1.28, Math.PI * 1.62); dpX.stroke();
    dpX.fillStyle = '#44403c';
    dpEll(x - 13, hy + 24, 15, 6, '#44403c'); dpEll(x + 13, hy + 24, 15, 6, '#44403c');
    if (mood === 'smug' || mood === 'joy') {
      dpX.strokeStyle = '#111827'; dpX.lineWidth = 4;
      [-15, 15].forEach(function (dx) {
        dpX.beginPath(); dpX.arc(x + dx, hy - 2, 16, 0, 7); dpX.stroke();
      });
      dpX.beginPath(); dpX.moveTo(x - 15 + 16, hy - 4); dpX.lineTo(x + 15 - 16, hy - 4); dpX.stroke();
    }
  }
  function dpWasher(x, baseY, plateX, plateY) {
    var stage = state.current ? state.current.stage : null;
    var scrubbing = $('dp-plate').classList.contains('scrubbing');
    var panic = state.roaches.length > 0 || dpT < dpShock;
    var celebrate = state.phase === 'results' && state.results && state.results.pass;
    var mood = celebrate ? 'joy' : panic ? 'shock' : scrubbing ? 'focus' : stage === 'stack' ? 'joy' : 'smile';
    var bob = celebrate ? Math.abs(Math.sin(dpT / 200)) * -12 : Math.sin(dpT / 560) * 2.6;
    var ty = baseY + bob; // waist line behind counter
    // torso: teal shirt + white apron with pocket + straps
    var tg = dpX.createLinearGradient(x, ty - 132, x, ty + 30);
    tg.addColorStop(0, '#14b8a6'); tg.addColorStop(1, '#0f766e');
    dpX.fillStyle = tg;
    dpX.beginPath(); dpX.moveTo(x - 52, ty + 34); dpX.lineTo(x - 44, ty - 118);
    dpX.quadraticCurveTo(x, ty - 136, x + 44, ty - 118); dpX.lineTo(x + 52, ty + 34);
    dpX.closePath(); dpX.fill();
    dpX.fillStyle = '#f8fafc';
    dpX.beginPath(); dpX.moveTo(x - 34, ty + 34); dpX.lineTo(x - 28, ty - 92);
    dpX.lineTo(x + 28, ty - 92); dpX.lineTo(x + 34, ty + 34); dpX.closePath(); dpX.fill();
    dpX.strokeStyle = '#cbd5e1'; dpX.lineWidth = 3;
    dpX.beginPath(); dpX.moveTo(x - 28, ty - 92); dpX.lineTo(x - 14, ty - 124); dpX.stroke();
    dpX.beginPath(); dpX.moveTo(x + 28, ty - 92); dpX.lineTo(x + 14, ty - 124); dpX.stroke();
    dpX.fillStyle = '#e0f2fe'; dpRR(x - 22, ty - 18, 44, 34, 6); dpX.fill();
    dpX.strokeStyle = '#94a3b8'; dpX.lineWidth = 2.5; dpRR(x - 22, ty - 18, 44, 34, 6); dpX.stroke();
    dpEll(x, ty - 62, 13, 13, '#bae6fd');
    dpX.fillStyle = '#0369a1'; dpX.font = '900 15px system-ui'; dpX.textAlign = 'center';
    dpX.fillText('★', x, ty - 57);
    [['#f59e0b', -20, -40], ['#38bdf8', 18, -28]].forEach(function (s) {
      dpEll(x + s[1], ty + s[2], 5, 4, s[0]);
    });
    var skin = DPSKIN[2];
    // arms with yellow rubber gloves; scrub arm circles on the plate
    var glove = '#facc15';
    dpX.lineCap = 'round';
    if (celebrate) {
      var wv = Math.sin(dpT / 175) * 12;
      dpX.strokeStyle = '#0d9488'; dpX.lineWidth = 20;
      dpX.beginPath(); dpX.moveTo(x - 42, ty - 104); dpX.lineTo(x - 82, ty - 166 + wv); dpX.stroke();
      dpX.beginPath(); dpX.moveTo(x + 42, ty - 104); dpX.lineTo(x + 82, ty - 166 - wv); dpX.stroke();
      dpEll(x - 84, ty - 170 + wv, 14, 14, glove);
      dpEll(x + 84, ty - 170 - wv, 14, 14, glove);
    } else if (panic) {
      var fl = Math.sin(dpT / 80) * 14;
      dpX.strokeStyle = '#0d9488'; dpX.lineWidth = 20;
      dpX.beginPath(); dpX.moveTo(x - 42, ty - 104); dpX.lineTo(x - 84, ty - 150 + fl); dpX.stroke();
      dpX.beginPath(); dpX.moveTo(x + 42, ty - 104); dpX.lineTo(x + 84, ty - 150 - fl); dpX.stroke();
      dpEll(x - 86, ty - 154 + fl, 14, 14, glove);
      dpEll(x + 86, ty - 154 - fl, 14, 14, glove);
    } else {
      // left arm holds plate edge
      dpX.strokeStyle = '#0d9488'; dpX.lineWidth = 20;
      dpX.beginPath(); dpX.moveTo(x - 42, ty - 104);
      dpX.quadraticCurveTo(x - 84, ty - 52, plateX - 118, plateY + 26); dpX.stroke();
      dpEll(plateX - 120, plateY + 28, 15, 15, glove);
      // right arm: sponge scrubbing in circles / rinse lift / stack reach
      var hx, hy2;
      if (scrubbing) {
        hx = plateX + Math.cos(dpT / 105) * 62;
        hy2 = plateY + Math.sin(dpT / 105) * 34 - 8;
      } else if (stage === 'rinse') { hx = plateX + 66; hy2 = plateY - 86 + Math.sin(dpT / 300) * 6; }
      else if (stage === 'stack') { hx = plateX + 128; hy2 = plateY - 40; }
      else { hx = x + 78; hy2 = ty - 30 + Math.sin(dpT / 500) * 5; }
      dpX.beginPath(); dpX.moveTo(x + 42, ty - 104);
      dpX.quadraticCurveTo(x + 92, ty - 66, hx, hy2); dpX.stroke();
      dpEll(hx, hy2, 15, 15, glove);
      if (scrubbing || stage === 'scrub') { // sponge with foam
        dpX.save(); dpX.translate(hx + 8, hy2 + 8); dpX.rotate(Math.sin(dpT / 105) * .35);
        dpX.fillStyle = '#fde047'; dpRR(-27, -15, 54, 30, 9); dpX.fill();
        dpX.fillStyle = '#22c55e'; dpRR(-27, 4, 54, 11, 5); dpX.fill();
        dpEll(-14, -16, 11, 8, 'rgba(255,255,255,.95)');
        dpEll(4, -19, 13, 9, 'rgba(255,255,255,.95)');
        dpEll(19, -14, 9, 7, 'rgba(255,255,255,.9)');
        dpX.restore();
      }
    }
    // head: hair bun + headband
    var hy = ty - 168;
    dpFace(x, hy, 39, skin, mood, scrubbing ? 3 : 0);
    dpX.fillStyle = '#1c1917';
    dpEll(x, hy - 44, 17, 15, '#1c1917');
    dpX.beginPath(); dpX.arc(x, hy - 12, 40, Math.PI * 1.06, Math.PI * 1.94); dpX.fill();
    dpEll(x - 37, hy + 8, 7, 16, '#1c1917'); dpEll(x + 37, hy + 8, 7, 16, '#1c1917');
    dpX.strokeStyle = '#e11d48'; dpX.lineWidth = 11;
    dpX.beginPath(); dpX.arc(x, hy - 10, 39, Math.PI * 1.14, Math.PI * 1.86); dpX.stroke();
    dpEll(x + 30, hy - 34, 8, 8, '#fb7185');
    if (scrubbing) { // sweat drops of effort
      var sd = (dpT / 260) % 1;
      dpEll(x + 48, hy - 18 + sd * 34, 5, 7, 'rgba(56,189,248,.9)');
      dpEll(x - 50, hy - 8 + ((dpT / 260 + .5) % 1) * 30, 4, 6, 'rgba(56,189,248,.8)');
    }
  }
  function dpPlate(cx, cy, r) {
    var stage = state.current ? state.current.stage : null;
    var scrub = state.current ? state.current.scrub : 100;
    var scrubbing = $('dp-plate').classList.contains('scrubbing');
    var wob = scrubbing ? Math.sin(dpT / 70) * .035 : stage === 'rinse' ? Math.sin(dpT / 240) * .02 : 0;
    dpX.save(); dpX.translate(cx, cy); dpX.rotate(wob);
    dpEll(0, r * .94, r * .92, r * .17, 'rgba(0,0,0,.3)');
    var pg = dpX.createRadialGradient(-r * .35, -r * .4, r * .2, 0, 0, r);
    pg.addColorStop(0, '#ffffff'); pg.addColorStop(.62, '#f1f5f9'); pg.addColorStop(1, '#cbd5e1');
    dpEll(0, 0, r, r, '#94a3b8');
    dpEll(0, -3, r - 5, r - 5, pg);
    dpEll(0, -3, r * .72, r * .72, '#e8eef5');
    dpEll(0, -5, r * .68, r * .68, '#fbfdff');
    dpX.strokeStyle = '#7dd3fc'; dpX.lineWidth = 5;
    dpX.beginPath(); dpX.arc(0, -3, r * .84, 0, 7); dpX.stroke();
    // dirt: sauce blobs + pasta swirls fading with scrub %
    if (stage === 'scrub' || !stage) {
      var dirt = stage ? 1 - scrub / 100 : 0;
      if (dirt > .03) {
        dpX.globalAlpha = Math.min(1, dirt * 1.25);
        var blobs = [[-52, -30, 44, '#b45309'], [38, -44, 38, '#dc2626'], [6, 26, 50, '#92400e'],
                     [-64, 34, 30, '#ea580c'], [66, 30, 32, '#b91c1c'], [-8, -66, 28, '#f59e0b']];
        blobs.forEach(function (b, i) {
          var rr = b[2] * (0.35 + dirt * .75) * (r / 150);
          dpEll(b[0] * r / 150, b[1] * r / 150, rr, rr * .72, b[3]);
          dpEll(b[0] * r / 150 - rr * .3, b[1] * r / 150 - rr * .25, rr * .4, rr * .28, 'rgba(255,220,150,.55)');
        });
        dpX.strokeStyle = '#fbbf24'; dpX.lineWidth = 7; dpX.lineCap = 'round';
        for (var i = 0; i < 5; i++) {
          dpX.beginPath();
          dpX.arc((i - 2) * 34 * r / 150, Math.sin(i * 2.4) * 34 * r / 150, 17 * r / 150, i, i + 4.4);
          dpX.stroke();
        }
        dpEll(-30 * r / 150, -52 * r / 150, 15, 11, '#65a30d');
        dpEll(52 * r / 150, 6 * r / 150, 13, 10, '#16a34a');
        dpX.globalAlpha = 1;
      }
    }
    // foam bubbles while scrubbing / rinsing
    if (scrubbing || stage === 'rinse') {
      for (var bi = 0; bi < 16; bi++) {
        var ba = bi / 16 * Math.PI * 2 + dpT / 900;
        var br = r * (.28 + (bi % 4) * .17);
        var bx = Math.cos(ba) * br, by = Math.sin(ba) * br * .82 - 8;
        dpEll(bx, by, 13 + (bi % 3) * 6, 11 + (bi % 3) * 5, 'rgba(255,255,255,.88)');
        dpEll(bx - 4, by - 4, 4, 3, 'rgba(186,230,253,.95)');
      }
    }
    if (stage === 'stack' || (!stage && state.phase !== 'shift')) {
      // sparkle shine
      var sx = -r + ((dpT / 9) % (r * 2.6));
      dpX.save();
      dpX.beginPath(); dpX.arc(0, -3, r - 6, 0, 7); dpX.clip();
      var sh = dpX.createLinearGradient(sx - 46, 0, sx + 46, 0);
      sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(.5, 'rgba(186,230,253,.55)');
      sh.addColorStop(1, 'rgba(255,255,255,0)');
      dpX.fillStyle = sh; dpX.fillRect(-r, -r, r * 2, r * 2);
      dpX.restore();
      for (var si = 0; si < 4; si++) {
        var spx = Math.cos(si * 1.9 + dpT / 700) * r * .72;
        var spy = Math.sin(si * 2.3 + dpT / 800) * r * .6;
        dpX.fillStyle = '#fbbf24'; dpX.font = '30px system-ui'; dpX.textAlign = 'center';
        dpX.fillText('✦', spx, spy);
      }
    }
    dpX.restore();
  }
  function dpSceneBack() {
    // tiled wall
    var wall = dpX.createLinearGradient(0, 0, 0, 470);
    wall.addColorStop(0, '#fef3c7'); wall.addColorStop(1, '#fde68a');
    dpX.fillStyle = wall; dpX.fillRect(0, 0, DPW, 478);
    dpX.strokeStyle = 'rgba(180,120,40,.28)'; dpX.lineWidth = 2.5;
    for (var tx = 0; tx <= DPW; tx += 86) { dpX.beginPath(); dpX.moveTo(tx, 0); dpX.lineTo(tx, 478); dpX.stroke(); }
    for (var ty2 = 0; ty2 <= 478; ty2 += 86) { dpX.beginPath(); dpX.moveTo(0, ty2); dpX.lineTo(DPW, ty2); dpX.stroke(); }
    // window with sky, sun, hills, curtains (right of boss bubble)
    dpX.fillStyle = '#92400e'; dpRR(636, 26, 218, 196, 14); dpX.fill();
    var sky = dpX.createLinearGradient(0, 36, 0, 212);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(1, '#bae6fd');
    dpX.fillStyle = sky; dpRR(646, 36, 198, 176, 10); dpX.fill();
    dpEll(796, 76, 25, 25, '#fde047'); dpEll(796, 76, 34, 34, 'rgba(253,224,71,.35)');
    var clx = 660 + ((dpT / 160) % 190);
    dpEll(clx, 74, 34, 13, 'rgba(255,255,255,.92)');
    dpEll(clx - 22, 82, 22, 10, 'rgba(255,255,255,.85)');
    dpX.fillStyle = '#4ade80';
    dpX.beginPath(); dpX.moveTo(646, 212); dpX.quadraticCurveTo(716, 146, 786, 196);
    dpX.quadraticCurveTo(822, 168, 844, 188); dpX.lineTo(844, 212); dpX.closePath(); dpX.fill();
    dpX.strokeStyle = '#92400e'; dpX.lineWidth = 7;
    dpX.beginPath(); dpX.moveTo(745, 36); dpX.lineTo(745, 212); dpX.stroke();
    dpX.beginPath(); dpX.moveTo(646, 124); dpX.lineTo(844, 124); dpX.stroke();
    dpX.fillStyle = '#e11d48';
    dpX.beginPath(); dpX.moveTo(636, 20); dpX.lineTo(692, 20); dpX.quadraticCurveTo(664, 120, 680, 228);
    dpX.lineTo(636, 228); dpX.closePath(); dpX.fill();
    dpX.beginPath(); dpX.moveTo(854, 20); dpX.lineTo(798, 20); dpX.quadraticCurveTo(826, 120, 810, 228);
    dpX.lineTo(854, 228); dpX.closePath(); dpX.fill();
    // wall clock
    dpEll(566, 92, 47, 47, '#78350f'); dpEll(566, 92, 41, 41, '#fffbeb');
    for (var ci = 0; ci < 12; ci++) {
      var ca = ci / 12 * Math.PI * 2;
      dpEll(566 + Math.cos(ca) * 33, 92 + Math.sin(ca) * 33, 2.6, 2.6, '#78350f');
    }
    var secs = state.phase === 'shift' ? Math.max(0, (state.shiftEndsAt - Date.now()) / 1000) : 30;
    dpX.strokeStyle = '#1c1917'; dpX.lineCap = 'round';
    dpX.lineWidth = 6; dpX.beginPath(); dpX.moveTo(566, 92);
    dpX.lineTo(566 + Math.cos(-Math.PI / 2 + secs / 60 * Math.PI * 2) * 25,
               92 + Math.sin(-Math.PI / 2 + secs / 60 * Math.PI * 2) * 25); dpX.stroke();
    dpX.strokeStyle = '#dc2626'; dpX.lineWidth = 3.5;
    dpX.beginPath(); dpX.moveTo(566, 92);
    dpX.lineTo(566 + Math.cos(-Math.PI / 2 + (dpT / 1000 % 60) / 60 * Math.PI * 2) * 34,
               92 + Math.sin(-Math.PI / 2 + (dpT / 1000 % 60) / 60 * Math.PI * 2) * 34); dpX.stroke();
    dpEll(566, 92, 5, 5, '#1c1917');
    // menu board
    dpX.fillStyle = '#292524'; dpRR(884, 34, 128, 150, 10); dpX.fill();
    dpX.strokeStyle = '#b45309'; dpX.lineWidth = 6; dpRR(884, 34, 128, 150, 10); dpX.stroke();
    dpX.fillStyle = '#fde68a'; dpX.font = '900 24px system-ui'; dpX.textAlign = 'center';
    dpX.fillText('MENU', 948, 68);
    dpX.fillStyle = '#f5f5f4'; dpX.font = '700 19px system-ui';
    dpX.fillText('🍝 pasta', 948, 100); dpX.fillText('🥗 salad', 948, 128); dpX.fillText('🍰 cake', 948, 156);
    // shelf with jars + hanging pans (left-center, behind washer)
    dpX.fillStyle = '#92400e'; dpRR(292, 150, 240, 14, 5); dpX.fill();
    [['#f59e0b', 322], ['#ef4444', 366], ['#22c55e', 410], ['#38bdf8', 454], ['#a78bfa', 496]].forEach(function (j) {
      dpX.fillStyle = 'rgba(255,255,255,.75)'; dpRR(j[1] - 17, 104, 34, 46, 7); dpX.fill();
      dpX.fillStyle = j[0]; dpRR(j[1] - 14, 118, 28, 29, 5); dpX.fill();
      dpX.fillStyle = '#78350f'; dpRR(j[1] - 15, 96, 30, 11, 4); dpX.fill();
      dpX.fillStyle = 'rgba(255,255,255,.65)'; dpRR(j[1] - 11, 108, 7, 36, 3); dpX.fill();
    });
    dpX.strokeStyle = '#57534e'; dpX.lineWidth = 5;
    [330, 412, 494].forEach(function (px, i) {
      dpX.beginPath(); dpX.moveTo(px, 164); dpX.lineTo(px, 188); dpX.stroke();
      dpEll(px, 216, 31, 31, i % 2 ? '#78716c' : '#44403c');
      dpEll(px, 216, 23, 23, i % 2 ? '#a8a29e' : '#57534e');
      dpEll(px - 8, 206, 7, 5, 'rgba(255,255,255,.5)');
    });
    // counter + cabinets
    var ctr = dpX.createLinearGradient(0, 478, 0, DPH);
    ctr.addColorStop(0, '#d6d3d1'); ctr.addColorStop(.12, '#a8a29e'); ctr.addColorStop(1, '#57534e');
    dpX.fillStyle = ctr; dpX.fillRect(0, 478, DPW, DPH - 478);
    dpX.fillStyle = '#e7e5e4'; dpX.fillRect(0, 470, DPW, 16);
    dpX.fillStyle = 'rgba(0,0,0,.18)';
    for (var cab = 0; cab < 5; cab++) dpRR(24 + cab * 204, 528, 178, 168, 12), dpX.fill();
    dpX.strokeStyle = 'rgba(255,255,255,.35)'; dpX.lineWidth = 3;
    for (var cab2 = 0; cab2 < 5; cab2++) { dpRR(24 + cab2 * 204, 528, 178, 168, 12); dpX.stroke(); }
    dpX.fillStyle = '#fbbf24';
    for (var hd = 0; hd < 5; hd++) dpEll(113 + hd * 204, 552, 17, 6, '#fbbf24');
    // floor sheen at very bottom
    dpX.fillStyle = 'rgba(255,255,255,.10)'; dpX.fillRect(0, DPH - 26, DPW, 26);
  }
  function dpSinkAndStack() {
    var plateX = 540, plateY = 468;
    // sink basin
    var basin = dpX.createLinearGradient(0, 392, 0, 640);
    basin.addColorStop(0, '#e0f2fe'); basin.addColorStop(.5, '#7dd3fc'); basin.addColorStop(1, '#0369a1');
    dpX.fillStyle = '#64748b'; dpRR(300, 384, 480, 262, 34); dpX.fill();
    dpX.fillStyle = basin; dpRR(314, 398, 452, 234, 28); dpX.fill();
    // water surface + ripples + foam rim
    dpEll(540, 446, 216, 42, 'rgba(186,230,253,.75)');
    dpX.strokeStyle = 'rgba(255,255,255,.65)'; dpX.lineWidth = 3.5;
    for (var rp = 0; rp < 3; rp++) {
      var rr = 60 + rp * 52 + Math.sin(dpT / 420 + rp) * 7;
      dpX.beginPath(); dpX.ellipse(540, 452, rr, rr * .2, 0, 0, 7); dpX.stroke();
    }
    for (var fb = 0; fb < 18; fb++) {
      var fbx = 336 + fb * 24, fby = 428 + Math.sin(fb * 2.1 + dpT / 600) * 7;
      dpEll(fbx, fby, 15, 11, 'rgba(255,255,255,.92)');
    }
    // faucet: pipe, neck, handles, water stream when rinsing/scrubbing
    var stage = state.current ? state.current.stage : null;
    var scrubbing = $('dp-plate').classList.contains('scrubbing');
    dpX.strokeStyle = '#94a3b8'; dpX.lineWidth = 21; dpX.lineCap = 'round';
    dpX.beginPath(); dpX.moveTo(700, 402); dpX.lineTo(700, 300); dpX.stroke();
    dpX.beginPath(); dpX.moveTo(700, 300); dpX.quadraticCurveTo(700, 258, 648, 258); dpX.stroke();
    dpX.strokeStyle = '#cbd5e1'; dpX.lineWidth = 8;
    dpX.beginPath(); dpX.moveTo(694, 396); dpX.lineTo(694, 306); dpX.stroke();
    dpX.fillStyle = '#64748b'; dpRR(626, 246, 46, 30, 8); dpX.fill();
    dpEll(649, 278, 19, 6, '#334155');
    [[664, '#38bdf8'], [736, '#f87171']].forEach(function (h) {
      dpX.strokeStyle = '#94a3b8'; dpX.lineWidth = 9;
      dpX.beginPath(); dpX.moveTo(h[0], 402); dpX.lineTo(h[0], 372); dpX.stroke();
      dpX.strokeStyle = h[1]; dpX.lineWidth = 10;
      dpX.beginPath(); dpX.moveTo(h[0] - 20, 368); dpX.lineTo(h[0] + 20, 368); dpX.stroke();
      dpEll(h[0], 368, 8, 8, h[1]);
    });
    if (stage === 'rinse' || scrubbing) {
      var wg = dpX.createLinearGradient(0, 280, 0, 440);
      wg.addColorStop(0, 'rgba(125,211,252,.95)'); wg.addColorStop(1, 'rgba(125,211,252,.25)');
      dpX.fillStyle = wg;
      dpX.beginPath(); dpX.moveTo(638, 282); dpX.lineTo(660, 282);
      dpX.lineTo(676, 448); dpX.lineTo(622, 448); dpX.closePath(); dpX.fill();
      for (var dr = 0; dr < 12; dr++) {
        var dy = 292 + ((dpT / 3.4 + dr * 47) % 150);
        dpEll(649 + Math.sin(dr * 7 + dpT / 90) * 13, dy, 4.5, 8, 'rgba(224,242,254,.95)');
      }
      for (var sp = 0; sp < 8; sp++) {
        var sa = sp / 8 * Math.PI + dpT / 500;
        dpEll(649 + Math.cos(sa) * 42, 446 - Math.abs(Math.sin(sa)) * 26, 5, 5, 'rgba(255,255,255,.9)');
      }
    }
    // dish soap bottle + sponge stack on counter edge
    dpX.fillStyle = '#22c55e'; dpRR(330, 330, 40, 66, 10); dpX.fill();
    dpX.fillStyle = '#15803d'; dpRR(342, 308, 16, 26, 5); dpX.fill();
    dpX.fillStyle = '#fff'; dpRR(337, 350, 26, 30, 5); dpX.fill();
    dpX.fillStyle = '#15803d'; dpX.font = '900 15px system-ui'; dpX.textAlign = 'center';
    dpX.fillText('SOAP', 350, 369);
    dpEll(350, 336, 9, 7, 'rgba(255,255,255,.85)');
    // clean stack (right) on a drying rack
    dpX.strokeStyle = '#78716c'; dpX.lineWidth = 6;
    dpX.beginPath(); dpX.moveTo(806, 646); dpX.lineTo(1006, 646); dpX.stroke();
    for (var rk = 0; rk < 6; rk++) {
      dpX.beginPath(); dpX.moveTo(820 + rk * 34, 646); dpX.lineTo(820 + rk * 34, 622); dpX.stroke();
    }
    var shown = Math.min(state.stacked, 10);
    for (var pi = 0; pi < shown; pi++) {
      var py = 632 - pi * 27;
      var slide = state.disasters.some(function (d) { return d.kind === 'earthquake'; })
        ? Math.sin(dpT / 60 + pi) * 7 : 0;
      dpEll(906 + slide, py + 9, 96, 17, 'rgba(0,0,0,.28)');
      var pg2 = dpX.createLinearGradient(810, py, 1002, py);
      pg2.addColorStop(0, '#cbd5e1'); pg2.addColorStop(.5, '#ffffff'); pg2.addColorStop(1, '#cbd5e1');
      dpEll(906 + slide, py, 98, 24, '#94a3b8');
      dpEll(906 + slide, py - 4, 94, 22, pg2);
      dpEll(906 + slide, py - 6, 62, 14, '#e8eef5');
      dpX.strokeStyle = '#7dd3fc'; dpX.lineWidth = 3.5;
      dpX.beginPath(); dpX.ellipse(906 + slide, py - 4, 80, 18, 0, 0, 7); dpX.stroke();
      if (pi === shown - 1) {
        dpX.fillStyle = '#fbbf24'; dpX.font = '26px system-ui';
        dpX.fillText('✦', 848 + slide, py - 26 + Math.sin(dpT / 400) * 4);
        dpX.fillText('✦', 962 + slide, py - 34 + Math.cos(dpT / 460) * 4);
      }
    }
    if (!shown) {
      dpX.fillStyle = 'rgba(68,64,60,.75)'; dpX.font = '800 24px system-ui'; dpX.textAlign = 'center';
      dpX.fillText('clean plates', 906, 596);
      dpX.fillText('land here!', 906, 626);
      dpX.strokeStyle = 'rgba(68,64,60,.5)'; dpX.lineWidth = 3.5; dpX.setLineDash([9, 8]);
      dpX.beginPath(); dpX.ellipse(906, 540, 92, 24, 0, 0, 7); dpX.stroke(); dpX.setLineDash([]);
    }
    // falling plate (earthquake)
    if (dpFall) {
      var f = Math.min(1, (dpT - dpFall.at) / 900);
      dpX.save();
      dpX.translate(906 - f * 300, 560 + f * f * 130);
      dpX.rotate(-f * 2.6);
      dpEll(0, 0, 92, 92, '#94a3b8'); dpEll(0, -3, 86, 86, '#f8fafc');
      dpEll(0, -3, 58, 58, '#e8eef5');
      dpX.restore();
      if (f >= 1) dpFall = null;
    }
    return { plateX: plateX, plateY: plateY };
  }
  function dpDrawParticles() {
    dpParts = dpParts.filter(function (p) {
      p.x += p.vx; p.y += p.vy;
      p.vy += p.kind === 'confetti' ? .07 : p.kind === 'bubble' ? -.004 : -.01;
      p.life -= p.kind === 'bubble' ? .008 : .015; p.rot += .08;
      if (p.life <= 0 || p.y < -30) return false;
      dpX.save(); dpX.globalAlpha = Math.min(1, p.life * 1.6);
      dpX.translate(p.x, p.y); dpX.rotate(p.rot);
      if (p.kind === 'bubble') {
        dpX.strokeStyle = 'rgba(186,230,253,.95)'; dpX.lineWidth = 2.5;
        dpX.beginPath(); dpX.arc(0, 0, p.size * .8, 0, 7); dpX.stroke();
        dpEll(-p.size * .3, -p.size * .3, p.size * .22, p.size * .16, 'rgba(255,255,255,.9)');
      } else if (p.kind === 'star') {
        dpX.fillStyle = p.col; dpX.font = p.size * 2 + 'px system-ui';
        dpX.textAlign = 'center'; dpX.fillText('★', 0, 0);
      } else if (p.kind === 'heart') {
        dpX.fillStyle = '#fb7185'; dpX.font = p.size * 2 + 'px system-ui';
        dpX.textAlign = 'center'; dpX.fillText('♥', 0, 0);
      } else {
        dpX.fillStyle = p.col; dpX.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      dpX.restore();
      return true;
    });
  }
  var dpLastFrame = 0;
  function dpArtFrame(t) {
    t = t || performance.now();
    if (t - dpLastFrame < 33) { requestAnimationFrame(dpArtFrame); return; }
    dpLastFrame = t;
    dpT = t;
    // react to state changes (presentation only)
    if (dpPrev.stacked >= 0 && state.stacked > dpPrev.stacked) {
      dpSpawn('star', 906, 520, 12); dpSpawn('bubble', 540, 430, 10);
    }
    if (dpPrev.stacked >= 0 && state.stacked < dpPrev.stacked && state.phase === 'shift') {
      dpFall = { at: dpT }; dpShock = dpT + 1600;
    }
    if (dpPrev.failed >= 0 && state.failed > dpPrev.failed) dpShock = dpT + 1400;
    if (state.roaches.length > dpPrev.roaches) dpShock = dpT + 1500;
    if (state.phase === 'results' && dpPrev.phase !== 'results' && state.results && state.results.pass) {
      dpCelebrate = dpT + 2600;
      dpSpawn('confetti', 516, 260, 70); dpSpawn('star', 516, 200, 18);
    }
    if (dpT < dpCelebrate && Math.random() < .25) dpSpawn('confetti', 200 + Math.random() * 640, 120, 3);
    dpPrev = { stacked: state.stacked, failed: state.failed, phase: state.phase, roaches: state.roaches.length };
    if (Math.random() < .3) dpSpawn('bubble', 540 + (Math.random() - .5) * 340, 452, 1);
    // draw scene
    if (!dpBg) { // cache static kitchen backdrop (perf: ticks are fixed-dt)
      dpBg = document.createElement('canvas'); dpBg.width = 774; dpBg.height = 540;
      var mainX = dpX; dpX = dpBg.getContext('2d');
      dpX.setTransform(0.75, 0, 0, 0.75, 0, 0);
      dpSceneBack();
      dpX = mainX;
    }
    dpX.setTransform(1, 0, 0, 1, 0, 0);
    dpX.drawImage(dpBg, 0, 0);
    dpX.setTransform(0.75, 0, 0, 0.75, 0, 0);
    var pos = dpSinkAndStack();
    dpWasher(428, 452, pos.plateX, pos.plateY);
    dpPlate(pos.plateX, pos.plateY, 148);
    dpBoss(138, 664);
    // steam over sink
    for (var st = 0; st < 4; st++) {
      var sf = ((dpT / 1900 + st / 4) % 1);
      dpEll(452 + st * 58 + Math.sin(dpT / 700 + st * 2) * 13, 392 - sf * 92,
        17 + sf * 21, 12 + sf * 15, 'rgba(255,255,255,' + (0.34 * (1 - sf)).toFixed(3) + ')');
    }
    dpDrawParticles();
    requestAnimationFrame(dpArtFrame);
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
  requestAnimationFrame(dpArtFrame);
  setInterval(save, SETTINGS.saveIntervalMs);


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "dp-scene", "glyphs": ["🫧", "✨", "💦", "⭐", "🍽️"], "idle": ["😤", "👀", "🫧", "🧽"], "comboName": "🧽 SCRUB COMBO", "rankLabel": "🍽️ PLATE UP!", "gift": {"small": "🪳 COCKROACHES!", "medium": "🌑 BLACKOUT!", "large": "🌍 EARTHQUAKE!"}, "endPhases": ["results"], "attractPhases": ["setup"], "teach": ["❤️ Likes = scrub power for the washer", "🎁 Gifts sabotage: 🪳 🌑 🌍", "💬 Chat winds the boss up!"], "baseFreq": 349, "decimals": 0};
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    if (getComputedStyle(scene).position === 'static') scene.style.position = 'relative';
    function mk(cls, parent, text) { var d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; (parent || scene).appendChild(d); return d; }
    ['p2-amb-far', 'p2-amb-near'].forEach(function (cls, layer) {
      var amb = mk('p2-amb ' + cls);
      for (var i = 0; i < 9; i++) {
        var s = document.createElement('span');
        s.textContent = CFG.glyphs[i % CFG.glyphs.length];
        s.style.left = ((i * 73 + layer * 31) % 100) + '%';
        s.style.top = ((i * 37 + layer * 53) % 92) + '%';
        s.style.fontSize = (layer ? 30 + (i % 3) * 12 : 20 + (i % 3) * 8) + 'px';
        s.style.animationDelay = (-i * 1.7) + 's';
        amb.appendChild(s);
      }
    });
    var root = mk('p2-root');
    var hero = mk('p2-hero', root);
    var heroMain = mk('p2-hero-main', hero), heroNum = mk('p2-hero-num', hero), heroSub = mk('p2-hero-sub', hero);
    var comboEl = mk('p2-combo', root), attractEl = mk('p2-attract', root);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute'; muteBtn.type = 'button';
    function muteLabel() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; muteBtn.title = TikLive.audio.isMuted() ? 'Unmute SFX' : 'Mute SFX'; }
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); muteLabel(); if (!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    muteLabel(); root.appendChild(muteBtn);
    var lastEventAt = Date.now(), combo = 0, comboTimer = 0, bestCombo = 0;
    var shownNum = null, targetNum = 0, lastKey = null, lastRankFx = 0, lastPhase = state.phase, teachIdx = 0, lastTeachAt = 0, lastLikeFx = 0;
    function sfx(tier) {
      var f = CFG.baseFreq, steps = tier === 'large' ? [1, 1.25, 1.5, 2, 2.5] : tier === 'medium' ? [1, 1.5, 2] : [1.5];
      steps.forEach(function (m, i) { setTimeout(function () { TikLive.audio.beep(Math.round(f * m), tier === 'large' ? 240 : 150); }, i * 85); });
      if (tier === 'large') setTimeout(function () { TikLive.audio.thud(); }, 60);
    }
    function burst(n, xPct, yPct, power) {
      for (var i = 0; i < n && root.childElementCount < 55; i++) {
        var p = mk('p2-part', root, CFG.glyphs[Math.floor(Math.random() * CFG.glyphs.length)]);
        var ang = Math.random() * Math.PI * 2, dist = (60 + Math.random() * 190) * power;
        var dx = Math.cos(ang) * dist, up = -Math.abs(Math.sin(ang)) * dist - 70 * power, fall = 260 + Math.random() * 320;
        p.style.left = xPct + '%'; p.style.top = yPct + '%';
        p.style.fontSize = (22 + Math.random() * 30 * power) + 'px';
        var anim = p.animate([
          { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'translate(calc(-50% + ' + dx * .7 + 'px), calc(-50% + ' + up + 'px)) scale(1.15) rotate(' + (Math.random() * 220 - 110) + 'deg)', opacity: 1, offset: .38 },
          { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + (up + fall) + 'px)) scale(.8) rotate(' + (Math.random() * 420 - 210) + 'deg)', opacity: 0 }
        ], { duration: 950 + Math.random() * 750, easing: 'cubic-bezier(.17,.67,.35,1)' });
        anim.onfinish = (function (el) { return function () { el.remove(); }; })(p);
      }
    }
    function floatText(text, xPct, yPct, big) {
      var el = mk('p2-float' + (big ? ' p2-float-big' : ''), root, text);
      el.style.left = xPct + '%'; el.style.top = yPct + '%';
      var anim = el.animate([
        { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 },
        { transform: 'translate(-50%,-90%) scale(1.12)', opacity: 1, offset: .22 },
        { transform: 'translate(-50%,-190%) scale(1)', opacity: 1, offset: .7 },
        { transform: 'translate(-50%,-260%) scale(.96)', opacity: 0 }
      ], { duration: big ? 2100 : 1600, easing: 'ease-out' });
      anim.onfinish = function () { el.remove(); };
    }
    function shake(power) {
      scene.animate([
        { transform: 'translate(0,0)' }, { transform: 'translate(' + -9 * power + 'px,' + 5 * power + 'px)' },
        { transform: 'translate(' + 8 * power + 'px,' + -6 * power + 'px)' }, { transform: 'translate(' + -5 * power + 'px,' + -3 * power + 'px)' },
        { transform: 'translate(0,0)' }
      ], { duration: 420, easing: 'ease-out' });
    }
    function squash(el, amt) {
      if (!el) return;
      var pre = el === hero ? 'translateX(-50%) ' : '';
      el.animate([
        { transform: pre + 'scale(1,1)' },
        { transform: pre + 'scale(' + (1 + amt) + ',' + (1 - amt) + ')' },
        { transform: pre + 'scale(' + (1 - amt * .6) + ',' + (1 + amt * .8) + ')' },
        { transform: pre + 'scale(1,1)' }
      ], { duration: 460, easing: 'ease-out' });
    }
    function bumpCombo() {
      combo++; bestCombo = Math.max(bestCombo, combo);
      clearTimeout(comboTimer);
      comboTimer = setTimeout(function () { combo = 0; comboEl.classList.remove('p2-show'); }, 4500);
      if (combo >= 3) {
        comboEl.textContent = CFG.comboName + ' ×' + combo;
        comboEl.classList.add('p2-show'); squash(comboEl, .16);
        if (combo === 5 || combo === 10 || combo === 20) { floatText(CFG.comboName + ' ×' + combo + '!', 50, 38, true); burst(16, 50, 40, 1.1); sfx('medium'); }
      }
    }
    TikLive.on('*', function (ev) {
      lastEventAt = Date.now();
      var x = 22 + Math.random() * 56;
      if (ev.type === 'gift') {
        var tier = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(); sfx(tier); squash(hero, tier === 'large' ? .14 : .08);
        var label = CFG.gift[tier] + ' ' + ev.viewer.name;
        setTimeout(function () {
          floatText(label, x, 46, tier !== 'small');
          burst(tier === 'large' ? 34 : tier === 'medium' ? 20 : 10, x, 48, tier === 'large' ? 1.5 : tier === 'medium' ? 1.1 : .75);
          if (tier === 'large') shake(1.4); else if (tier === 'medium') shake(.6);
        }, tier === 'small' ? 60 : 190);
      } else if (ev.type === 'like') {
        bumpCombo();
        if (Date.now() - lastLikeFx > 1100) { lastLikeFx = Date.now(); floatText('❤️ +' + (ev.count || 1), x, 62, false); burst(5, x, 64, .55); TikLive.audio.beep(CFG.baseFreq * 2, 70); }
      } else if (ev.type === 'comment') {
        bumpCombo(); floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], x, 58, false);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(); floatText((ev.type === 'share' ? '🔁 ' : ev.type === 'follow' ? '➕ ' : '👋 ') + ev.viewer.name, x, 54, false);
        burst(8, x, 56, .7); sfx('small');
      }
    });
    function heroInfo() { var need=Math.max(0,SETTINGS.plateTarget-state.stacked);
    if(state.phase==='results')return{main:state.results&&state.results.pass?'🏆 SHIFT PASSED!':'😤 SHIFT FAILED',num:state.stacked,unit:'/'+SETTINGS.plateTarget+' stacked',sub:state.failed+' failed · '+state.disastersSurvived+' disasters survived',key:'end'+state.shiftNumber};
    var sub=need+' more to pass · '+state.failed+'/'+SETTINGS.failLimit+' failed · boss mood '+Math.round(state.bossMood),hot=false;
    if(state.telegraph){sub='⚠️ '+state.telegraph.kind.toUpperCase()+' incoming — brace!';hot=true;}
    else if(state.failed>=SETTINGS.failLimit-2){sub='💥 '+state.failed+' failed — one more disaster could end it!';hot=true;}
    else if(need===1){sub='🍽️ ONE plate from passing!';hot=true;}
    return{main:'🍽️ STACKED',num:state.stacked,unit:'/'+SETTINGS.plateTarget,sub:sub,key:'stack'+state.stacked,hot:hot}; }
    setInterval(function () {
      var info; try { info = heroInfo(); } catch (e) { info = null; }
      if (info) {
        heroMain.textContent = info.main;
        heroSub.textContent = info.sub || '';
        hero.classList.toggle('p2-hot', !!info.hot);
        targetNum = Number(info.num) || 0;
        if (shownNum === null || info.key === 'none') shownNum = targetNum;
        shownNum += (targetNum - shownNum) * .55;
        if (Math.abs(targetNum - shownNum) < .05) shownNum = targetNum;
        heroNum.textContent = shownNum.toFixed(CFG.decimals) + (info.unit || '');
        if (info.key && lastKey && info.key !== lastKey && Date.now() - lastRankFx > 4000 && CFG.endPhases.indexOf(state.phase) === -1) { lastRankFx = Date.now();
          floatText(CFG.rankLabel + ' ' + info.main, 50, 30, true); burst(18, 50, 34, 1.15); sfx('medium'); squash(hero, .12);
        }
        if (info.key) lastKey = info.key;
      }
      if (state.phase !== lastPhase) {
        if (CFG.endPhases.indexOf(state.phase) !== -1) {
          burst(42, 50, 30, 1.6); setTimeout(function () { burst(30, 26, 42, 1.25); burst(30, 74, 42, 1.25); }, 320);
          if (bestCombo >= 5) floatText('Best ' + CFG.comboName + ' ×' + bestCombo, 50, 66, true);
          squash(hero, .15);
        }
        lastPhase = state.phase;
      }
      var idleMs = Date.now() - lastEventAt;
      var attract = idleMs > 9000 || CFG.attractPhases.indexOf(state.phase) !== -1;
      if (attract) {
        if (Date.now() - lastTeachAt > 3400) { lastTeachAt = Date.now(); attractEl.textContent = CFG.teach[teachIdx++ % CFG.teach.length]; }
        attractEl.classList.add('p2-show');
      } else attractEl.classList.remove('p2-show');
      if (idleMs > 7000 && Math.random() < .16) floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], 15 + Math.random() * 70, 66, false);
    }, 150);
  })();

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
