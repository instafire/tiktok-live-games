/* Silent Ward — 3D-horror asylum escape as a CSS stand-in. The party
   flees room by room; chat votes LEFT/RIGHT at each fork (the
   streamer can overrule with clicks/keys), likes push the escape
   progress, and gifts are the masked killer's tools: whisper,
   appear behind you, attack, hunt. Reach the exit to win; lose all
   hits and he catches you. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '100-silent-ward',
    // Run structure (suggested defaults — not stated on the page).
    roomsPerRun: 4,               // prompt suggests 4–6 rooms per run
    roomNames: ['Reception', 'Ward A', 'Hydrotherapy', 'Morgue Corridor',
      'Isolation Wing', 'The Exit Hall'],
    walkMs: 1150,                 // TEST-SHORTENED (real: 30000 per room —
                                  // 2–4 minute runs)
    introAutoStartMs: 5000,       // unattended fallback: run auto-starts
                                  // (0 = wait for a viewer; may stall OBS)
    ceremonyMs: 3200,             // TEST-SHORTENED (real: 15000 results)
    // Join + vote keywords (suggested defaults, shown on screen).
    joinKeywords: ['escape', 'run'],
    leftKeyword: 'left',
    rightKeyword: 'right',
    // Fork voting: votes can be cast while walking the room; at the
    // fork, a side with voteLockVotes votes locks after a short delay.
    // Streamer click/arrow keys always pre-empt the vote. If nobody
    // decides, the auto-door fallback opens the majority door (tie or
    // no votes: autoDoorSide) so OBS never stalls. Gifts never
    // trigger the fallback. autoDoorMs 0 disables it.
    voteLockVotes: 3,
    voteLockDelayMs: 450,
    autoDoorMs: 2600,             // TEST-SHORTENED (real: 10000)
    autoDoorSide: 'left',         // flip to 'right' if you prefer
    showDoorClue: true,           // light under the safe door; flip false
                                  // for a blind 50/50 fork
    wrongDoorHits: 1,             // ambush cost, then you push through
    // Survival.
    hitsToCatch: 3,               // 3 hits = caught
    nerveMax: 100,
    appearNerveDamage: 25,        // medium gift: -25 nerve; nerve 0 = -1 hit
    attackHits: 1,                // large gift: -1 hit
    // Gift -> killer mapping (suggested defaults). Engine tiers are
    // small/medium/large; the prompt's "largest tier" hunt is a coin
    // threshold above large.
    huntCoinsThreshold: 2000,     // gift >= 2000 coins = hunt mode
    huntMs: 3000,                 // TEST-SHORTENED (real: 10000 chase)
    huntCooldownMs: 8000,         // TEST-SHORTENED (real: 30000 global)
    huntEnergyNeeded: 60,         // likes + RUN comments to outrun him
    runEnergy: 30,                // per RUN comment during a hunt
    streamerRunEnergy: 30,        // per Space press during a hunt
    killerEventGapMs: 650,        // min gap between killer events; extras
                                  // queue FIFO and carry over, never drop
    jumpScareEnabled: true,       // flip false for sensitive audiences:
                                  // appear becomes whisper + nerve only
    // Likes: escape progress. Every 100 likes unlocks the door sooner
    // (+50 room progress); likes also feed hunt energy.
    likesPerUnlock: 100,
    unlockProgress: 50,
    // Seeded safe doors: same seed = same door pattern, so the test
    // sequence votes correctly deterministically. The seed advances
    // across runs. Flip randomizeSeedOnLoad for a fresh pattern.
    rngSeed: 100,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var WHISPERS = ['…behind you…', '…stay quiet…', '…I can hear you…',
    '…no way out…', '…run…'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'intro',             // intro -> walk -> fork -> ceremony …
      room: 0,
      roomsCleared: 0,
      progress: 0,                // 0–100 across the current room
      safeDoor: 'left',
      votes: {},                  // name -> 'left' | 'right' (this room)
      forkOpenedAt: 0,
      lockAt: 0,
      forkResolved: false,
      hits: SETTINGS.hitsToCatch,
      nerve: SETTINGS.nerveMax,
      party: {},                  // name -> true (survivors)
      lanterns: {},               // name -> true (followers with lanterns)
      viewers: {},
      helpers: {},                // name -> helper score this run
      summoners: {},              // name -> coins summoning the killer
      killerQueue: [],            // pending killer events, never dropped
      killerBusyUntil: 0,
      lastKillerAt: 0,
      whisperIdx: 0,
      hunt: { active: false, endsAt: 0, energy: 0, summoner: null },
      huntCooldownUntil: 0,
      threatSpike: 0,
      revealUntil: 0,
      outcome: null,              // 'escaped' | 'caught'
      runsEscaped: 0, runsCaught: 0, bestRooms: 0, // persisted
      runNumber: 1,
      lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      introStartedAt: Date.now(),
      ceremonyEndsAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var summonersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var helpersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var escapeBar = TikLive.progressBar('🏃 ESCAPE PROGRESS');
  var threatBar = TikLive.progressBar('🎭 KILLER THREAT');
  var $ = function (id) { return document.getElementById(id); };
  $('sw-feed').appendChild(feed.root);
  $('sw-summoners').appendChild(summonersBoard.root);
  $('sw-helpers').appendChild(helpersBoard.root);
  $('sw-escape-bar').appendChild(escapeBar.root);
  $('sw-threat-bar').appendChild(threatBar.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('sw-moment').textContent = t; }
  function setStatus(t) { $('sw-status').textContent = t; }
  function now() { return Date.now(); }
  function rng() { // mulberry32, state carried in state.rngState
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function addHelper(name, pts) {
    state.helpers[name] = (state.helpers[name] || 0) + pts;
  }
  function burst(emoji) {
    var fx = $('sw-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sw-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function voteTally() {
    var t = { left: 0, right: 0 };
    Object.keys(state.votes).forEach(function (n) { t[state.votes[n]]++; });
    return t;
  }
  function threat() {
    var base = state.phase === 'intro' ? 8 : 14 + state.room * 11;
    if (state.hunt.active) base += 38;
    return Math.max(0, Math.min(100, Math.round(base + state.threatSpike)));
  }

  // ------------------------------------------------------------ run flow
  function startRun() {
    state.room = 1;
    state.roomsCleared = 0;
    state.hits = SETTINGS.hitsToCatch;
    state.nerve = SETTINGS.nerveMax;
    state.helpers = {};
    state.summoners = {};
    state.hunt = { active: false, endsAt: 0, energy: 0, summoner: null };
    state.outcome = null;
    $('sw-ceremony').classList.add('hidden');
    $('sw-scene').classList.remove('hunting');
    feed.push({ viewer: null, text: '🏥 Run #' + state.runNumber +
      ' — escape ' + SETTINGS.roomsPerRun + ' rooms. He is listening…' });
    startRoom();
  }
  function startRoom() {
    state.phase = 'walk';
    state.progress = 0;
    state.votes = {};
    state.forkOpenedAt = 0;
    state.lockAt = 0;
    state.forkResolved = false;
    state.safeDoor = rng() < 0.5 ? 'left' : 'right';
    var name = SETTINGS.roomNames[Math.min(state.room - 1,
      SETTINGS.roomNames.length - 1)];
    $('sw-room-name').textContent = '🚪 Room ' + state.room + ' — ' + name +
      (state.room >= SETTINGS.roomsPerRun ? ' (EXIT beyond!)' : '');
    setStatus('🏃 Crossing ' + name + '… vote LEFT or RIGHT for the fork!' +
      (SETTINGS.showDoorClue ? ' Watch for light under a door.' : ''));
    setMoment('🎭 He stalks somewhere in the dark — gifts make him act!');
    renderAll();
  }
  function openFork() {
    state.phase = 'fork';
    state.progress = 100;
    state.forkOpenedAt = now();
    var t = voteTally();
    if (Math.max(t.left, t.right) >= SETTINGS.voteLockVotes) {
      state.lockAt = now() + SETTINGS.voteLockDelayMs;
    }
    setStatus('🚪🚪 FORK! Comment LEFT or RIGHT — ' + SETTINGS.voteLockVotes +
      ' votes locks the door!' +
      (SETTINGS.showDoorClue ? ' One door has light beneath it…' : ''));
    setMoment('🤔 Which door? The wrong one has him behind it…');
    TikLive.audio.beep(330, 180);
    renderAll();
  }
  function resolveDoor(side, source) {
    if (state.phase !== 'fork' || state.forkResolved) return;
    state.forkResolved = true;
    var correct = side === state.safeDoor;
    Object.keys(state.votes).forEach(function (n) {
      if (state.votes[n] === state.safeDoor) addHelper(n, 5);
    });
    state.roomsCleared = state.room;
    state.lastEvent = { type: 'door', side: side, correct: correct,
      source: source, room: state.room };
    if (correct) {
      feed.push({ viewer: null, text: '✅ ' + side.toUpperCase() +
        ' door — clear! Room ' + state.room + ' escaped (' + source + ').' });
      $('sw-last').textContent = '✅ The ' + side +
        ' door creaks open on an empty corridor — room ' + state.room +
        ' cleared!';
      setMoment('😮‍💨 Clear! Keep moving…');
      TikLive.audio.pop();
      burst('✅');
    } else {
      state.hits -= SETTINGS.wrongDoorHits;
      state.nerve = Math.max(0, state.nerve - 20);
      state.threatSpike = 34;
      showKiller('lunge', 950);
      feed.push({ viewer: null, text: '🎭 AMBUSH behind the ' +
        side.toUpperCase() + ' door! -' + SETTINGS.wrongDoorHits +
        ' hit (' + state.hits + ' left).' });
      $('sw-last').textContent = '🎭 He was behind the ' + side +
        ' door! The party shoves past — ' + state.hits + ' hit(s) left!';
      setMoment('😱 AMBUSH! He nearly had you!');
      TikLive.audio.sad();
      burst('🎭');
    }
    if (state.hits <= 0) { endRun('caught'); return; }
    if (state.room >= SETTINGS.roomsPerRun) { endRun('escaped'); return; }
    state.room++;
    startRoom();
  }
  function endRun(outcome) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.outcome = outcome;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    state.hunt.active = false;
    $('sw-scene').classList.remove('hunting');
    if (outcome === 'escaped') state.runsEscaped++; else state.runsCaught++;
    state.bestRooms = Math.max(state.bestRooms, state.roomsCleared);
    var helpers = Object.keys(state.helpers).sort(function (a, b) {
      return state.helpers[b] - state.helpers[a];
    }).slice(0, 3);
    var summoners = Object.keys(state.summoners).sort(function (a, b) {
      return state.summoners[b] - state.summoners[a];
    });
    var hero = helpers.length ? helpers[0] : null;
    var cer = $('sw-ceremony');
    cer.className = outcome === 'caught' ? 'caught' : '';
    $('sw-ceremony-emoji').textContent = outcome === 'escaped'
      ? '🌅🏃🎉' : '🎭😱🌑';
    $('sw-ceremony-title').textContent = outcome === 'escaped'
      ? 'YOU ESCAPED THE WARD!' : 'CAUGHT IN THE WARD!';
    $('sw-ceremony-face').innerHTML = hero && state.viewers[hero]
      ? TikLive.avatarHTML(state.viewers[hero], 190) : '';
    $('sw-ceremony-sub').textContent = (outcome === 'escaped'
      ? '🌅 Dawn air! All ' + SETTINGS.roomsPerRun +
        ' rooms cleared with ' + state.hits + ' hit(s) to spare.'
      : '🎭 The mask fills the doorway… ' + state.roomsCleared + ' of ' +
        SETTINGS.roomsPerRun + ' rooms cleared.') +
      (summoners.length ? ' Top summoner: ' + summoners[0] + ' (' +
        state.summoners[summoners[0]] + ' coins).' : '') +
      (hero ? ' Top helper: ' + hero + '.' : '') +
      ' Escapes ' + state.runsEscaped + ' · Caught ' + state.runsCaught +
      '. Next run soon' +
      (state.killerQueue.length ? ' — ' + state.killerQueue.length +
        ' killer event(s) carry over!' : '!');
    var medals = ['🥇', '🥈', '🥉'];
    $('sw-ceremony-stand').innerHTML = helpers.map(function (n, i) {
      return '<div class="sw-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="sw-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[n] ? TikLive.avatarHTML(state.viewers[n], 60) : '') +
        '<span class="sw-stand-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="sw-stand-val">🔦 ' + state.helpers[n] + ' help</span></div>';
    }).join('');
    cer.classList.remove('hidden');
    $('sw-last').innerHTML = (hero && state.viewers[hero]
      ? TikLive.avatarHTML(state.viewers[hero], 52) : '') +
      '<span>' + (outcome === 'escaped'
        ? '🌅 <b>ESCAPED!</b> The party bursts into the dawn!'
        : '🎭 <b>CAUGHT!</b> The ward keeps its secret…') +
      ' Rooms ' + state.roomsCleared + '/' + SETTINGS.roomsPerRun + '</span>';
    setMoment(outcome === 'escaped' ? '🌅 FREEDOM!' : '🎭 He got you…');
    feed.push({ viewer: null, text: outcome === 'escaped'
      ? '🌅 ESCAPED run #' + state.runNumber + '!'
      : '🎭 CAUGHT on run #' + state.runNumber + ' in room ' + state.room + '.' });
    if (outcome === 'escaped') { TikLive.audio.fanfare(); burst('🌅'); }
    else TikLive.audio.sad();
    renderAll(); save();
  }
  function checkCaught() {
    if (state.hits <= 0 && (state.phase === 'walk' || state.phase === 'fork')) {
      endRun('caught');
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ killer events
  function showKiller(cls, ms) {
    var k = $('sw-killer');
    k.className = cls;
    setTimeout(function () {
      if (!state.hunt.active && now() >= state.revealUntil) {
        k.className = 'hidden';
      }
    }, ms || 950);
  }
  function flashSummoner(viewer, label) {
    var s = $('sw-summoner');
    s.textContent = '🎭 ' + viewer.name + ' ' + label;
    s.classList.remove('hidden');
    setTimeout(function () { s.classList.add('hidden'); }, 1800);
  }
  function enqueueKiller(viewer, kind, coins) {
    rememberViewer(viewer);
    state.killerQueue.push({ viewer: { name: viewer.name,
      photoUrl: viewer.photoUrl || '' }, kind: kind, coins: coins });
    feed.push({ viewer: viewer, text: '🎁 summoned the killer (' + kind +
      ') — queue #' + state.killerQueue.length });
    renderAll();
  }
  function processKillerQueue() {
    if (state.phase !== 'walk' && state.phase !== 'fork') return;
    if (!state.killerQueue.length) return;
    var t = now();
    if (t < state.killerBusyUntil) return;
    if (t - state.lastKillerAt < SETTINGS.killerEventGapMs) return;
    // First ready event: a hunt on cooldown waits in queue (paid gifts
    // never drop) while later whispers/attacks still fire.
    var idx = -1;
    for (var i = 0; i < state.killerQueue.length; i++) {
      var item = state.killerQueue[i];
      if (item.kind === 'hunt' &&
          (state.hunt.active || t < state.huntCooldownUntil)) continue;
      idx = i;
      break;
    }
    if (idx === -1) return;
    var ev = state.killerQueue.splice(idx, 1)[0];
    state.lastKillerAt = t;
    state.killerBusyUntil = t + 900;
    state.lastEvent = { type: 'killer', kind: ev.kind,
      name: ev.viewer.name, coins: ev.coins };
    if (ev.kind === 'whisper') {
      var w = $('sw-whisper');
      w.textContent = WHISPERS[state.whisperIdx % WHISPERS.length];
      state.whisperIdx++;
      w.classList.remove('hidden');
      setTimeout(function () { w.classList.add('hidden'); }, 1600);
      $('sw-scene').classList.add('flicker');
      setTimeout(function () { $('sw-scene').classList.remove('flicker'); }, 1500);
      state.threatSpike = Math.max(state.threatSpike, 12);
      flashSummoner(ev.viewer, 'made him whisper…');
      feed.push({ viewer: ev.viewer, text: '👂 a whisper in the dark… lights flicker.' });
      setMoment('👂 ' + ev.viewer.name + '\'s gift — he whispers somewhere close…');
      TikLive.audio.beep(196, 420);
    } else if (ev.kind === 'appear') {
      state.nerve -= SETTINGS.appearNerveDamage;
      state.threatSpike = 30;
      flashSummoner(ev.viewer, 'made him APPEAR!');
      if (SETTINGS.jumpScareEnabled) showKiller('appear', 950);
      else {
        var w2 = $('sw-whisper');
        w2.textContent = '…right behind you…';
        w2.classList.remove('hidden');
        setTimeout(function () { w2.classList.add('hidden'); }, 1600);
      }
      feed.push({ viewer: ev.viewer, text: '😱 HE APPEARS behind the party! Nerve -' +
        SETTINGS.appearNerveDamage + '.' });
      setMoment('😱 ' + ev.viewer.name + ' summoned him — RIGHT BEHIND YOU!');
      TikLive.audio.thud();
      burst('😱');
      if (state.nerve <= 0) {
        state.hits--;
        state.nerve = Math.round(SETTINGS.nerveMax / 2);
        feed.push({ viewer: null, text: '💔 Nerve shattered — -1 hit (' +
          state.hits + ' left)!' });
        if (checkCaught()) { renderAll(); return; }
      }
    } else if (ev.kind === 'attack') {
      state.hits -= SETTINGS.attackHits;
      state.threatSpike = 40;
      flashSummoner(ev.viewer, 'made him ATTACK!');
      showKiller('lunge', 950);
      feed.push({ viewer: ev.viewer, text: '🩸 ATTACK! -' + SETTINGS.attackHits +
        ' hit (' + state.hits + ' left)!' });
      $('sw-last').innerHTML = TikLive.avatarHTML(
        state.viewers[ev.viewer.name] || ev.viewer, 52) +
        '<span>🩸 <b>' + TikLive.escapeHtml(ev.viewer.name) +
        '</b> sent the killer in — <b>' + state.hits + ' hit(s) left!</b></span>';
      setMoment('🩸 ATTACK! ' + ev.viewer.name + ' unleashed him!');
      TikLive.audio.thud();
      burst('🩸');
      if (checkCaught()) { renderAll(); return; }
    } else if (ev.kind === 'hunt') {
      state.hunt = { active: true, endsAt: t + SETTINGS.huntMs,
        energy: 0, summoner: ev.viewer.name };
      state.huntCooldownUntil = t + SETTINGS.huntCooldownMs;
      state.threatSpike = 45;
      flashSummoner(ev.viewer, 'started the HUNT!');
      $('sw-scene').classList.add('hunting');
      showKiller('hunting', SETTINGS.huntMs);
      feed.push({ viewer: ev.viewer, text: '🏃 HUNT MODE! Likes + RUN comments to outrun him (' +
        SETTINGS.huntEnergyNeeded + ' energy)!' });
      setStatus('🏃 HUNT! Tap likes and comment RUN — ' +
        SETTINGS.huntEnergyNeeded + ' energy to escape his grasp!');
      setMoment('🏃 ' + ev.viewer.name + ' started the hunt — RUN!');
      TikLive.audio.sad();
      burst('🏃');
    }
    renderAll();
  }
  function resolveHunt() {
    if (!state.hunt.active) return;
    var energy = state.hunt.energy;
    var summoner = state.hunt.summoner;
    state.hunt.active = false;
    $('sw-scene').classList.remove('hunting');
    if (now() >= state.revealUntil) $('sw-killer').className = 'hidden';
    if (state.phase === 'ceremony') return;
    if (energy >= SETTINGS.huntEnergyNeeded) {
      feed.push({ viewer: null, text: '😮‍💨 Outran the hunt! (' + energy +
        '/' + SETTINGS.huntEnergyNeeded + ' energy)' });
      setMoment('😮‍💨 You outran him — this time.');
      TikLive.audio.pop();
      burst('😮‍💨');
    } else {
      state.hits--;
      feed.push({ viewer: null, text: '🎭 The hunt ends in his grip — -1 hit (' +
        state.hits + ' left)! Summoned by ' + summoner + '.' });
      setMoment('🎭 He caught up during the hunt — -1 hit!');
      TikLive.audio.sad();
      burst('🎭');
      checkCaught();
    }
    renderAll();
  }

  // ------------------------------------------------------------ party
  function joinParty(viewer, withLantern) {
    rememberViewer(viewer);
    var isNew = !state.party[viewer.name];
    state.party[viewer.name] = true;
    if (isNew) addHelper(viewer.name, 10);
    if (withLantern && !state.lanterns[viewer.name]) {
      state.lanterns[viewer.name] = true;
      addHelper(viewer.name, 10);
    }
    return isNew;
  }
  function ensureRunning() {
    if (state.phase === 'intro') startRun();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('sw-room').textContent = state.phase === 'intro'
      ? '– / ' + SETTINGS.roomsPerRun
      : Math.min(state.room, SETTINGS.roomsPerRun) + ' / ' + SETTINGS.roomsPerRun;
    var hearts = '';
    for (var i = 0; i < SETTINGS.hitsToCatch; i++) {
      hearts += i < state.hits ? '❤️' : '🖤';
    }
    $('sw-hits').textContent = hearts;
    $('sw-phase').textContent = state.hunt.active ? '🏃 HUNT!'
      : state.phase === 'intro' ? '🌑 INTRO'
      : state.phase === 'walk' ? '🏃 FLEEING'
      : state.phase === 'fork' ? '🚪 FORK!' : '🏁 RESULT';
    $('sw-party-count').textContent = Object.keys(state.party).length;
    var escapePct = state.phase === 'intro' ? 0
      : ((state.roomsCleared + (state.phase === 'walk'
          ? state.progress / 100 : state.phase === 'fork' ? 1 : 0)) /
          SETTINGS.roomsPerRun) * 100;
    if (state.phase === 'ceremony' && state.outcome === 'escaped') escapePct = 100;
    escapeBar.set(Math.round(escapePct), 100);
    escapeBar.setLabel('🏃 ESCAPE — room ' + Math.max(1, state.room) +
      ' · nerve ' + Math.max(0, Math.round(state.nerve)));
    var th = threat();
    threatBar.set(th, 100);
    threatBar.setLabel(state.hunt.active
      ? '🏃 HUNT — energy ' + state.hunt.energy + '/' + SETTINGS.huntEnergyNeeded
      : '🎭 KILLER THREAT' + (now() < state.revealUntil ? ' (revealed!)' : ''));
    var banner = $('sw-banner');
    banner.className = state.hunt.active ? 'hunt'
      : state.phase === 'fork' ? 'fork'
      : state.phase === 'ceremony'
        ? (state.outcome === 'caught' ? 'caught' : 'ceremony') : '';
    banner.textContent = state.hunt.active
      ? '🏃 HUNT MODE — likes + RUN to outrun him!'
      : state.phase === 'intro' ? '💬 TYPE ESCAPE TO JOIN THE PARTY!'
      : state.phase === 'walk' ? '🏃 FLEE! Vote LEFT or RIGHT for the fork!'
      : state.phase === 'fork' ? '🚪🚪 FORK — comment LEFT or RIGHT!'
      : state.outcome === 'escaped' ? '🌅 ESCAPED — next run soon!'
      : '🎭 CAUGHT — next run soon…';
    // Doors: clue + vote counts + leading highlight.
    var t = voteTally();
    [['left', t.left], ['right', t.right]].forEach(function (pair) {
      var door = $('sw-door-' + pair[0]);
      door.className = 'sw-door' +
        (SETTINGS.showDoorClue && state.phase !== 'intro'
          ? (state.safeDoor === pair[0] ? ' safe-clue' : ' danger-clue') : '') +
        (pair[1] > 0 && pair[1] >= Math.max(t.left, t.right) ? ' leading' : '');
      $('sw-votes-' + pair[0]).textContent = pair[1] + ' vote' +
        (pair[1] === 1 ? '' : 's');
    });
    $('sw-dark').style.opacity = String(0.14 +
      Math.max(0, state.room - 1) * 0.09);
    var lanternCount = Object.keys(state.lanterns).length;
    $('sw-beam').style.width = (520 + lanternCount * 70) + 'px';
    // Party avatars following the player (cap 8 shown).
    var names = Object.keys(state.party);
    $('sw-party').innerHTML = names.slice(0, 8).map(function (n) {
      return TikLive.avatarHTML(state.viewers[n] || { name: n, photoUrl: '' }, 48);
    }).join('') + (names.length > 8
      ? '<span class="sw-party-more">+' + (names.length - 8) + '</span>' : '');
    if (now() < state.revealUntil && !state.hunt.active &&
        state.phase !== 'ceremony') {
      $('sw-killer').className = 'revealed';
    }
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    summonersBoard.render(rows(state.summoners));
    helpersBoard.render(rows(state.helpers));
  }
  function renderAll() { renderHud(); renderBoards(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ runNumber: state.runNumber, runsEscaped: state.runsEscaped,
      runsCaught: state.runsCaught, bestRooms: state.bestRooms });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.runNumber = saved.runNumber || 1;
    state.runsEscaped = saved.runsEscaped || 0;
    state.runsCaught = saved.runsCaught || 0;
    state.bestRooms = saved.bestRooms || 0;
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    if (state.phase === 'walk') {
      state.progress = Math.min(100, state.progress +
        batch * (SETTINGS.unlockProgress / SETTINGS.likesPerUnlock));
      if (batch >= SETTINGS.likesPerUnlock) {
        feed.push({ viewer: null, text: '❤️ ' + batch +
          ' likes — the next door unlocks sooner!' });
      }
    }
    if (state.hunt.active) state.hunt.energy += batch;
    renderAll();
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var isJoin = SETTINGS.joinKeywords.some(function (k) {
      return words.indexOf(k) !== -1;
    });
    if (isJoin) {
      ensureRunning();
      var isNew = joinParty(ev.viewer, false);
      if (words.indexOf('run') !== -1 && state.hunt.active) {
        state.hunt.energy += SETTINGS.runEnergy;
        feed.push({ viewer: ev.viewer, text: '🏃 RUN! Hunt energy +' +
          SETTINGS.runEnergy + ' (' + state.hunt.energy + '/' +
          SETTINGS.huntEnergyNeeded + ')' });
      } else if (isNew) {
        feed.push({ viewer: ev.viewer, text: '🔦 joined the escape party!' });
        setMoment('🔦 ' + name + ' joins the party — stay close to the light!');
      }
      renderAll();
      return;
    }
    var side = null;
    if (words.indexOf(SETTINGS.leftKeyword) !== -1 &&
        (words.indexOf(SETTINGS.rightKeyword) === -1 ||
         words.indexOf(SETTINGS.leftKeyword) < words.indexOf(SETTINGS.rightKeyword))) {
      side = 'left';
    } else if (words.indexOf(SETTINGS.rightKeyword) !== -1) {
      side = 'right';
    }
    if (side) {
      if (state.phase !== 'walk' && state.phase !== 'fork') {
        feed.push({ viewer: ev.viewer, text: '🚪 votes open once the run starts — type ESCAPE!' });
        return;
      }
      rememberViewer(ev.viewer);
      var prev = state.votes[name];
      state.votes[name] = side;
      if (prev !== side) {
        feed.push({ viewer: ev.viewer, text: '🗳️ votes ' + side.toUpperCase() +
          ' (' + voteTally().left + '–' + voteTally().right + ')' });
      }
      if (state.phase === 'fork' && !state.lockAt) {
        var t = voteTally();
        if (Math.max(t.left, t.right) >= SETTINGS.voteLockVotes) {
          state.lockAt = now() + SETTINGS.voteLockDelayMs;
          setStatus('🗳️ ' + SETTINGS.voteLockVotes +
            ' votes — the door is about to open…');
        }
      }
      renderAll();
      return;
    }
    if (state.cooldowns.check('cheer:' + name, 3000)) {
      feed.push({ viewer: ev.viewer, text: state.party[name]
        ? '🤫 whispers encouragement…' : '🏥 type ESCAPE to join the party!' });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    ensureRunning();
    state.summoners[ev.viewer.name] =
      (state.summoners[ev.viewer.name] || 0) + (ev.coins || 0);
    var kind = (ev.coins || 0) >= SETTINGS.huntCoinsThreshold ? 'hunt'
      : TikLive.tier(ev.coins) === 'large' ? 'attack'
      : TikLive.tier(ev.coins) === 'medium' ? 'appear' : 'whisper';
    enqueueKiller(ev.viewer, kind, ev.coins);
    TikLive.audio.chaChing();
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    rememberViewer(ev.viewer);
    addHelper(ev.viewer.name, 10);
    state.revealUntil = now() + 2500;
    feed.push({ viewer: ev.viewer, text: '🔦 shared — flashlight flickers, the killer is revealed!' });
    setMoment('🔦 ' + ev.viewer.name + '\'s share reveals him — threat ' +
      threat() + '%!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    ensureRunning();
    joinParty(ev.viewer, true);
    feed.push({ viewer: ev.viewer, text: '🏮 followed — survivor joins with a lantern! Light grows.' });
    setMoment('🏮 ' + ev.viewer.name + ' brings a lantern — the beam widens!');
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    ensureRunning();
    feed.push({ viewer: ev.viewer, text: '✨ arrived — type ESCAPE to join the party! 🏥' });
    burst('✨');
  });

  // ------------------------------------------------------------ streamer controls
  function streamerDoor(side) {
    if (state.phase === 'fork') resolveDoor(side, 'streamer');
  }
  function streamerRun() {
    if (state.hunt.active) {
      state.hunt.energy += SETTINGS.streamerRunEnergy;
      feed.push({ viewer: null, text: '🏃 Streamer sprints! Hunt energy +' +
        SETTINGS.streamerRunEnergy + '.' });
    } else if (state.phase === 'walk') {
      state.progress = Math.min(100, state.progress + 6);
    }
    renderAll();
  }
  $('sw-door-left').addEventListener('click', function () { streamerDoor('left'); });
  $('sw-door-right').addEventListener('click', function () { streamerDoor('right'); });
  $('sw-btn-left').addEventListener('click', function () { streamerDoor('left'); });
  $('sw-btn-right').addEventListener('click', function () { streamerDoor('right'); });
  $('sw-btn-run').addEventListener('click', streamerRun);
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); streamerRun(); }
    else if (e.key === 'ArrowLeft') streamerDoor('left');
    else if (e.key === 'ArrowRight') streamerDoor('right');
  });

  // ------------------------------------------------------------ loops
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze room + killer state
      if (state.ceremonyEndsAt) state.ceremonyEndsAt += dt;
      if (state.hunt.endsAt) state.hunt.endsAt += dt;
      if (state.forkOpenedAt) state.forkOpenedAt += dt;
      if (state.lockAt) state.lockAt += dt;
      state.introStartedAt += dt;
      return;
    }
    state.threatSpike = Math.max(0, state.threatSpike - dt * 0.012);
    if (state.phase === 'intro') {
      if (SETTINGS.introAutoStartMs > 0 &&
          t - state.introStartedAt >= SETTINGS.introAutoStartMs) {
        startRun(); // unattended fallback: the ward never stalls
      }
    } else if (state.phase === 'walk') {
      var speed = state.hunt.active ? 1.3 : 1;
      state.progress += (dt / SETTINGS.walkMs) * 100 * speed;
      var lanternCount = Object.keys(state.lanterns).length;
      state.nerve = Math.min(SETTINGS.nerveMax,
        state.nerve + dt * 0.002 * (1 + lanternCount * 0.25));
      if (state.progress >= 100) openFork();
    } else if (state.phase === 'fork') {
      if (state.lockAt && t >= state.lockAt) {
        var tally = voteTally();
        resolveDoor(tally.right > tally.left ? 'right' : 'left', 'vote');
      } else if (SETTINGS.autoDoorMs > 0 &&
          t - state.forkOpenedAt >= SETTINGS.autoDoorMs) {
        var tally2 = voteTally();
        var side = tally2.left === tally2.right ? SETTINGS.autoDoorSide
          : tally2.left > tally2.right ? 'left' : 'right';
        feed.push({ viewer: null, text: '🚪 Nobody decided — the ' + side +
          ' door creaks open on its own…' });
        resolveDoor(side, 'auto-door fallback');
      }
    } else if (state.phase === 'ceremony' && t >= state.ceremonyEndsAt) {
      state.runNumber++;
      startRun();
    }
    if (state.hunt.active && t >= state.hunt.endsAt) resolveHunt();
    processKillerQueue();
    renderHud();
  }, 100);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🏥 Welcome to Silent Ward! Type ESCAPE to join the party — gifts summon the masked killer!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'ESCAPE' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'RUN' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'LEFT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'LEFT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'LEFT' }, delayMs: 250 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'LEFT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'LEFT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'LEFT' }, delayMs: 250 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Luna', photoUrl: '' }, coins: 2500 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RIGHT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'RIGHT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'RIGHT' }, delayMs: 250 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 100 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'RUN' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'RUN' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RIGHT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'RIGHT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'RIGHT' }, delayMs: 250 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'we made it!' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'ESCAPE' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'again! again!' }, delayMs: 1600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'LEFT' }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      function table(t) {
        return Object.keys(t).map(function (n) {
          return { name: n, value: t[n] };
        }).sort(function (a, b) { return b.value - a.value; });
      }
      return {
        game: SETTINGS.gameId, phase: state.phase, room: state.room,
        roomsPerRun: SETTINGS.roomsPerRun, roomsCleared: state.roomsCleared,
        progress: Math.round(state.progress), hits: state.hits,
        nerve: Math.round(state.nerve), threat: threat(),
        votes: voteTally(), partySize: Object.keys(state.party).length,
        party: Object.keys(state.party),
        lanterns: Object.keys(state.lanterns).length,
        huntActive: state.hunt.active, huntEnergy: state.hunt.energy,
        killerQueueLength: state.killerQueue.length,
        helpers: table(state.helpers), summoners: table(state.summoners),
        outcome: state.outcome, runNumber: state.runNumber,
        runsEscaped: state.runsEscaped, runsCaught: state.runsCaught,
        bestRooms: state.bestRooms, lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('sw-ceremony').classList.add('hidden');
      $('sw-killer').className = 'hidden';
      $('sw-whisper').classList.add('hidden');
      $('sw-summoner').classList.add('hidden');
      $('sw-scene').classList.remove('hunting');
      $('sw-room-name').textContent = '🏥 St. Silence Asylum';
      setStatus('🏥 The ward is silent… type ESCAPE, gifts wake the killer.');
      setMoment('🎭 Small gift = whisper · medium = he appears · large = attack · biggest = HUNT!');
      $('sw-last').textContent = '🏥 Flee room by room — vote LEFT or RIGHT at every fork, watch for the light under the safe door!';
      store.clear();
      renderAll();
    }
  });
})();
