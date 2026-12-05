/* Quiet Run — a first-person microphone horror run: stay quiet or SHE catches you. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '013-quiet-run',
    totalLevels: 100,             // survive 100 levels to win
    levelsLostOnCaught: 5,       // being caught sends you back this many levels
    levelDurationMs: 4000,       // auto-runner: one level every 4s, no key press needed
    meterSteps: 12,              // 12-step noise meter
    micMode: 'live',             // 'live' = try the real mic, fall back to simulated on any failure; 'simulated' = never touch the mic
    noiseFloor: 0.02,            // mic RMS below this reads as silence (calibrated at stream start when live)
    micSensitivity: 6,           // how fast RMS above the floor climbs the meter
    autoCalibrateSeconds: 1,     // live mic: sample this long at boot to set the noise floor
    soundGiftSteps: 2,           // sound gift (small/medium tier): +2 meter steps
    soundGiftDurationMs: 3000,   // sound-gift boost lasts 3s
    megaloudDurationMs: 5000,    // MEGALOUD (large tier): meter locked at max for 5s, SHE sprints
    megaloudCooldownMs: 30000,   // MEGALOUD cooldown
    likeStepEvery: 100,          // every 100 likes = +1 meter step
    likeStepDurationMs: 2000,    // like boost lasts 2s
    likeStep: 1,                 // like boost size in steps
    obstacleHitLunge: 15,        // hitting an obstacle while the meter is high: SHE lunges this many metres closer
    obstacleDangerStep: 6,       // meter at/above this step makes obstacle hits costly; below it they cost nothing
    sheApproachPerStep: 0.18,    // metres per 100ms tick SHE gains per meter step above the safe step
    sheSafeStep: 3,              // meter at/below this step: SHE holds or retreats
    sheRetreatPerTick: 0.3,      // metres per tick SHE falls back while the meter is low
    sheStartDistance: 100,       // metres behind you at run start / after being caught
    sheCaughtDistance: 70,       // distance reset to this after a jumpscare
    jumpscareMs: 2500,           // jumpscare overlay length before the run resumes
    jumpscareVolumeCap: 0.5,     // gain cap so a jumpscare cannot blow out the stream audio
    obstacleTravelMs: 2600,      // time for an obstacle to travel the corridor to the player
    jumpMs: 600,                 // jump airtime
    slideMs: 700,                // slide duration
    endlessAfterWin: true        // level 100 offers endless mode
  };

  // ------------------------------------------------------------ state
  var state = {
    level: 1,
    phase: 'running', // running | jumpscare | won
    endless: false,
    meterStep: 0,
    micLevel: 0,       // 0..1 mic loudness (live or simulated)
    micMode: 'simulated',
    sheDistance: SETTINGS.sheStartDistance,
    caughtCount: 0,
    totalGifts: 0,
    totalLikes: 0,
    likeAccum: 0,
    noiseMakers: {},   // name -> {viewer, points}
    boostUntil: 0, boostSteps: 0,          // sound-gift boost
    megaloudUntil: 0, megaloudCooldownUntil: 0,
    likeBoostUntil: 0, likeBoostSteps: 0,
    levelStartedAt: Date.now(),
    jumpscareUntil: 0,
    flickerUntil: 0,
    playerJumpUntil: 0,
    playerSlideUntil: 0,
    obstacles: [],     // {id, kind:'box'|'shutter', y:0..100, passed}
    obstacleSeq: 0,
    wonAt: 0,
    goalShown: false
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);

  var meterEl = document.getElementById('qr-meter');
  var levelEl = document.getElementById('qr-level');
  var micBadgeEl = document.getElementById('qr-mic-badge');
  var sheDistEl = document.getElementById('qr-she-dist');
  var sheFillEl = document.getElementById('qr-she-fill');
  var sheEl = document.getElementById('qr-she');
  var obstaclesEl = document.getElementById('qr-obstacles');
  var playerEl = document.getElementById('qr-player');
  var cueEl = document.getElementById('qr-action-cue');
  var corridorEl = document.getElementById('qr-corridor');
  var cueUntil = 0;
  var statusEl = document.getElementById('qr-status');
  var makersEl = document.getElementById('qr-noisemakers');
  var flickerEl = document.getElementById('qr-flicker');
  var vignetteEl = document.getElementById('qr-vignette');
  var jumpscareEl = document.getElementById('qr-jumpscare');
  var winEl = document.getElementById('qr-win');
  document.getElementById('qr-feed').appendChild(feed.root);

  // ------------------------------------------------------------ audio (guarded, gain-capped)
  var audioCtx = null;
  function ac() {
    if (!audioCtx) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      } catch (e) { return null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      try { audioCtx.resume().catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
    }
    return audioCtx;
  }
  function tone(freq, durMs, type, gain, slideTo) {
    try {
      if (TikLive.audio.isMuted()) return;
      var ctx = ac();
      if (!ctx) return;
      var g = Math.min(gain || 0.08, SETTINGS.jumpscareVolumeCap);
      var t0 = ctx.currentTime;
      var osc = ctx.createOscillator();
      var gn = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + durMs / 1000);
      gn.gain.setValueAtTime(g, t0);
      gn.gain.exponentialRampToValueAtTime(0.001, t0 + durMs / 1000);
      osc.connect(gn);
      gn.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) { /* audio must never break the game */ }
  }
  function sfxWhisper() { tone(1800, 500, 'sine', 0.03, 900); tone(2400, 400, 'sine', 0.02, 1200); }
  function sfxBang() { tone(90, 250, 'sine', 0.22, 40); tone(1200, 120, 'square', 0.05, 300); }
  function sfxScream() { tone(900, 500, 'sawtooth', 0.12, 1800); tone(1400, 400, 'sawtooth', 0.08, 700); }
  function sfxJumpscare() { tone(220, 900, 'sawtooth', 0.5, 55); tone(1800, 700, 'sawtooth', 0.3, 300); }
  function sfxLevelUp() { tone(660, 140, 'triangle', 0.07); tone(990, 200, 'triangle', 0.07, 0); }

  // ------------------------------------------------------------ microphone
  // Guarded end to end: a missing/denied mic can never throw, never log a
  // console error, and never freeze the game — it falls back to a simulated
  // mic level (a slowly drifting noise floor) so the run stays playable.
  var micAnalyser = null;
  var micData = null;
  var simPhase = 0;
  var calibrateUntil = 0;
  var calibrateSamples = [];
  var calibrated = false;

  function startSimulatedMic() {
    state.micMode = 'simulated';
    micBadgeEl.textContent = '🎙 SIMULATED MIC';
    micAnalyser = null;
  }
  function startLiveMic(stream) {
    try {
      var ctx = ac();
      if (!ctx) { startSimulatedMic(); return; }
      var src = ctx.createMediaStreamSource(stream);
      micAnalyser = ctx.createAnalyser();
      micAnalyser.fftSize = 512;
      src.connect(micAnalyser);
      micData = new Uint8Array(micAnalyser.fftSize);
      state.micMode = 'live';
      micBadgeEl.textContent = '🎙 LIVE MIC';
      calibrated = false;
      calibrateSamples = [];
      calibrateUntil = Date.now() + SETTINGS.autoCalibrateSeconds * 1000;
    } catch (e) { startSimulatedMic(); }
  }
  function initMic() {
    if (SETTINGS.micMode === 'simulated') { startSimulatedMic(); return; }
    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        startSimulatedMic();
        return;
      }
      var p = navigator.mediaDevices.getUserMedia({ audio: true });
      if (p && typeof p.then === 'function') {
        p.then(function (stream) { startLiveMic(stream); }, function () { startSimulatedMic(); });
      } else {
        startSimulatedMic();
      }
    } catch (e) { startSimulatedMic(); }
  }
  function readMicLevel() {
    var now = Date.now();
    if (state.micMode === 'live' && micAnalyser && micData) {
      try {
        micAnalyser.getByteTimeDomainData(micData);
        var sum = 0;
        for (var i = 0; i < micData.length; i++) {
          var v = (micData[i] - 128) / 128;
          sum += v * v;
        }
        var rms = Math.sqrt(sum / micData.length);
        if (!calibrated) {
          if (now < calibrateUntil) { calibrateSamples.push(rms); return 0; }
          if (calibrateSamples.length) {
            var avg = calibrateSamples.reduce(function (a, b) { return a + b; }, 0) / calibrateSamples.length;
            SETTINGS.noiseFloor = Math.max(0.005, Math.min(0.15, avg * 1.5));
          }
          calibrated = true;
        }
        return Math.max(0, Math.min(1, (rms - SETTINGS.noiseFloor) * SETTINGS.micSensitivity));
      } catch (e) { return 0; }
    }
    // Simulated mic: a slowly drifting noise floor — whisper range, steps 1-3.
    simPhase += 0.05;
    var drift = 0.14 + 0.08 * Math.sin(simPhase) + 0.04 * Math.sin(simPhase * 2.7);
    return Math.max(0.02, Math.min(0.4, drift));
  }

  // ------------------------------------------------------------ meter
  function computeMeterStep() {
    var now = Date.now();
    if (now < state.megaloudUntil) return SETTINGS.meterSteps; // MEGALOUD locks it red
    var base = Math.round(state.micLevel * SETTINGS.meterSteps);
    var extra = 0;
    if (now < state.boostUntil) extra += state.boostSteps;
    if (now < state.likeBoostUntil) extra += state.likeBoostSteps;
    return Math.max(0, Math.min(SETTINGS.meterSteps, base + extra));
  }
  function buildMeter() {
    meterEl.innerHTML = '';
    for (var i = 1; i <= SETTINGS.meterSteps; i++) {
      var seg = TikLive.el('div', 'qr-meter-seg' + (i <= 4 ? ' green' : i <= 8 ? ' amber' : ' red'));
      meterEl.appendChild(seg);
    }
  }
  function renderMeter() {
    var segs = meterEl.children;
    for (var i = 0; i < segs.length; i++) {
      segs[i].classList.toggle('on', i < state.meterStep);
    }
    meterEl.classList.toggle('maxed', state.meterStep >= SETTINGS.meterSteps);
  }
  function renderHud() {
    levelEl.textContent = 'LEVEL ' + state.level + ' / ' + SETTINGS.totalLevels + (state.endless ? ' ∞' : '');
    var d = Math.max(0, Math.round(state.sheDistance));
    sheDistEl.textContent = d <= 0 ? '👣 SHE IS HERE' : '👣 SHE is ' + d + 'm behind you';
    sheFillEl.style.width = Math.max(0, Math.min(100, state.sheDistance)) + '%';
    // SHE looms larger and clearer as she closes in.
    var closeness = 1 - Math.max(0, Math.min(100, state.sheDistance)) / 100;
    corridorEl.style.setProperty('--chase', closeness);
    sheEl.style.opacity = String(0.25 + closeness * 0.75);
    sheEl.style.transform = 'translateX(-50%) scale(' + (0.35 + closeness * 1.15) + ')';
    vignetteEl.style.opacity = String(closeness * closeness * 0.85);
    flickerEl.classList.toggle('on', Date.now() < state.flickerUntil);
    renderMeter();
  }
  function renderMakers() {
    var rows = Object.keys(state.noiseMakers).map(function (n) { return state.noiseMakers[n]; })
      .sort(function (a, b) { return b.points - a.points; }).slice(0, 5);
    makersEl.innerHTML = rows.length
      ? '<span class="qr-makers-label">🔊 LOUDEST VIEWERS</span>' + rows.map(function (m) {
        return '<span class="qr-maker">' + TikLive.avatarHTML(m.viewer, 34) + ' ' +
          TikLive.escapeHtml(m.viewer.name) + ' +' + m.points + '</span>';
      }).join('')
      : '<span class="qr-makers-label">🔊 LOUDEST VIEWERS — none yet. Make noise, SHE hears you!</span>';
  }
  function addNoiseMaker(viewer, points) {
    var m = state.noiseMakers[viewer.name] || { viewer: viewer, points: 0 };
    m.points += points;
    state.noiseMakers[viewer.name] = m;
    renderMakers();
  }

  // ------------------------------------------------------------ obstacles
  function spawnObstacle() {
    var kind = Math.random() < 0.5 ? 'box' : 'shutter';
    var id = ++state.obstacleSeq;
    state.obstacles.push({ id: id, kind: kind, y: 0, passed: false });
    var el = TikLive.el('div', 'qr-obstacle ' + kind);
    el.id = 'qr-ob-' + id;
    el.dataset.instruction = kind === 'box' ? 'JUMP' : 'SLIDE';
    el.setAttribute('aria-hidden', 'true');
    obstaclesEl.appendChild(el);
  }
  function updateObstacles(dtMs) {
    var now = Date.now();
    var jumping = now < state.playerJumpUntil;
    var sliding = now < state.playerSlideUntil;
    var next = null;
    state.obstacles = state.obstacles.filter(function (ob) {
      ob.y += (dtMs / SETTINGS.obstacleTravelMs) * 100;
      var el = document.getElementById('qr-ob-' + ob.id);
      if (el) {
        el.style.top = (8 + ob.y * 0.8) + '%';
        el.style.transform = 'translateX(-50%) scale(' + (0.4 + ob.y / 100 * 1.1) + ')';
        el.style.opacity = String(0.35 + ob.y / 100 * 0.65);
      }
      if (!ob.passed && ob.y >= 88) {
        ob.passed = true;
        var dodged = (ob.kind === 'box' && jumping) || (ob.kind === 'shutter' && sliding);
        if (dodged) {
          cueEl.textContent = ob.kind === 'box' ? 'JUMP CLEARED' : 'SLIDE CLEARED';
          cueEl.dataset.state = 'clear';
          cueUntil = now + 600;
        }
        if (!dodged && state.meterStep >= SETTINGS.obstacleDangerStep) {
          cueEl.textContent = 'COLLISION · SHE GAINED ' + SETTINGS.obstacleHitLunge + 'm';
          cueEl.dataset.state = 'hit';
          cueUntil = now + 1100;
          state.sheDistance = Math.max(0, state.sheDistance - SETTINGS.obstacleHitLunge);
          feed.push({ viewer: null, text: '💥 ' + (ob.kind === 'box' ? 'tripped over a box' : 'caught by a shutter') + ' — SHE lunges closer!' });
          TikLive.audio.thud();
        }
      }
      if (ob.y >= 100) { if (el) el.remove(); return false; }
      if (!ob.passed && (!next || ob.y > next.y)) next = ob;
      return true;
    });
    if (now >= cueUntil) {
      var ready = next && next.y >= 57;
      cueEl.dataset.state = ready ? 'ready' : 'idle';
      cueEl.textContent = ready ? (next.kind === 'box' ? '↑ JUMP OVER THE CRATE' : '↓ SLIDE UNDER THE SHUTTER') : '';
    }
    playerEl.classList.toggle('jumping', jumping);
    playerEl.classList.toggle('sliding', sliding);
  }

  // ------------------------------------------------------------ run flow
  function advanceLevel() {
    if (state.level >= SETTINGS.totalLevels && !state.endless) {
      winRun();
      return;
    }
    state.level++;
    state.levelStartedAt = Date.now();
    spawnObstacle();
    sfxLevelUp();
    if (state.level % 10 === 0) feed.push({ viewer: null, text: '🏃 Level ' + state.level + ' — the corridor gets darker…' });
    renderHud();
    save();
  }
  function getCaught() {
    state.phase = 'jumpscare';
    state.caughtCount++;
    state.jumpscareUntil = Date.now() + SETTINGS.jumpscareMs;
    document.getElementById('qr-jumpscare-sub').textContent =
      'Caught on level ' + state.level + ' — dropping back ' + SETTINGS.levelsLostOnCaught + ' levels…';
    jumpscareEl.classList.remove('hidden');
    sfxJumpscare();
    save();
  }
  function recoverFromCaught() {
    state.level = Math.max(1, state.level - SETTINGS.levelsLostOnCaught);
    state.sheDistance = SETTINGS.sheCaughtDistance;
    state.levelStartedAt = Date.now();
    state.phase = 'running';
    jumpscareEl.classList.add('hidden');
    statusEl.textContent = 'Back to level ' + state.level + '. Stay quiet — she is still behind you.';
    renderHud();
    save();
  }
  function winRun() {
    state.phase = 'won';
    state.wonAt = Date.now();
    document.getElementById('qr-win-sub').textContent =
      'Survived the corridor in ' + state.caughtCount + ' scare' + (state.caughtCount === 1 ? '' : 's') +
      ' • ' + TikLive.fmtNum(state.totalGifts) + ' gifts • ' + TikLive.fmtNum(state.totalLikes) + ' likes';
    winEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    save();
  }
  function startEndless() {
    state.endless = true;
    state.phase = 'running';
    state.level = SETTINGS.totalLevels + 1;
    state.levelStartedAt = Date.now();
    state.sheDistance = SETTINGS.sheStartDistance;
    winEl.classList.add('hidden');
    statusEl.textContent = 'Endless mode — how far can you run?';
    renderHud();
    save();
  }
  function save() {
    store.save({
      level: state.level, phase: state.phase, endless: state.endless,
      meterStep: state.meterStep, sheDistance: Math.round(state.sheDistance),
      caughtCount: state.caughtCount, totalGifts: state.totalGifts, totalLikes: state.totalLikes
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    // Comments are cosmetic: the viewer's name + photo go on a noise-maker
    // tag (loudest-viewers strip). No meter effect by default.
    addNoiseMaker(ev.viewer, 0);
    feed.push({ viewer: ev.viewer, text: '🔊 made noise: "' + ev.text + '"' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeAccum += n;
    var steps = Math.floor(state.likeAccum / SETTINGS.likeStepEvery);
    if (steps > 0) {
      state.likeAccum -= steps * SETTINGS.likeStepEvery;
      state.likeBoostSteps = steps * SETTINGS.likeStep;
      state.likeBoostUntil = Date.now() + SETTINGS.likeStepDurationMs;
      feed.push({ viewer: ev.viewer, text: '❤️ ' + TikLive.fmtNum(state.totalLikes) + ' likes — the room hums, meter +' + state.likeBoostSteps + '!' });
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    addNoiseMaker(ev.viewer, tier === 'large' ? 25 : tier === 'medium' ? 10 : 5);
    queue.push({
      run: function () {
        var now = Date.now();
        if (tier === 'large') {
          if (now < state.megaloudCooldownUntil) {
            feed.push({ viewer: ev.viewer, text: '📢 MEGALOUD on cooldown — queued as a sound gift instead' });
            state.boostSteps = SETTINGS.soundGiftSteps;
            state.boostUntil = now + SETTINGS.soundGiftDurationMs;
            sfxBang();
            return;
          }
          state.megaloudUntil = now + SETTINGS.megaloudDurationMs;
          state.megaloudCooldownUntil = now + SETTINGS.megaloudCooldownMs;
          feed.push({ viewer: ev.viewer, text: '📢📢 MEGALOUD! Meter locked RED — SHE SPRINTS!' });
          sfxScream();
        } else {
          state.boostSteps = SETTINGS.soundGiftSteps;
          state.boostUntil = now + SETTINGS.soundGiftDurationMs;
          feed.push({ viewer: ev.viewer, text: '💥 sound gift! Meter +' + SETTINGS.soundGiftSteps + ' for 3s!' });
          sfxBang();
        }
        TikLive.audio.pop();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    addNoiseMaker(ev.viewer, 1);
    feed.push({ viewer: ev.viewer, text: 'followed… a whisper curls down the corridor 👻' });
    sfxWhisper();
  });
  TikLive.on('share', function (ev) {
    state.flickerUntil = Date.now() + 1200;
    feed.push({ viewer: ev.viewer, text: 'shared — the corridor lights flicker 💡' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the run — make noise, SHE hears you!' });
  });

  // ------------------------------------------------------------ keyboard
  document.addEventListener('keydown', function (e) {
    if (state.phase !== 'running' || e.repeat ||
      (e.target instanceof HTMLElement && (e.target.matches('input, textarea, select, button') || e.target.isContentEditable))) return;
    var now = Date.now();
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      state.playerSlideUntil = 0;
      state.playerJumpUntil = now + SETTINGS.jumpMs;
      e.preventDefault();
    } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      state.playerJumpUntil = 0;
      state.playerSlideUntil = now + SETTINGS.slideMs;
      e.preventDefault();
    }
  });
  document.getElementById('qr-endless-btn').addEventListener('click', function () { if (SETTINGS.endlessAfterWin) startEndless(); });
  document.getElementById('qr-restart-btn').addEventListener('click', function () { window.__tiklive.reset(); });

  // ------------------------------------------------------------ main loop
  var lastTick = Date.now();
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses the run
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (state.phase === 'jumpscare') {
      if (now >= state.jumpscareUntil) recoverFromCaught();
      renderHud();
      return;
    }
    if (state.phase === 'won') { renderHud(); return; }

    state.micLevel = readMicLevel();
    state.meterStep = computeMeterStep();

    // SHE closes in when the meter is high, falls back when it is low.
    if (state.meterStep > SETTINGS.sheSafeStep) {
      state.sheDistance -= (state.meterStep - SETTINGS.sheSafeStep) * SETTINGS.sheApproachPerStep * (dt / 100);
    } else if (state.meterStep <= 2) {
      state.sheDistance = Math.min(SETTINGS.sheStartDistance, state.sheDistance + SETTINGS.sheRetreatPerTick * (dt / 100));
    }
    state.sheDistance = Math.max(0, state.sheDistance);

    updateObstacles(dt);

    if (now - state.levelStartedAt >= SETTINGS.levelDurationMs) advanceLevel();

    if (state.sheDistance <= 0) { getCaught(); renderHud(); return; }
    renderHud();
  }, 100);

  // ------------------------------------------------------------ boot
  buildMeter();
  renderMakers();
  renderHud();
  spawnObstacle();
  initMic();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'shh…' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BOO!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 120 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'she is right behind you' }, delayMs: 300 },
    { event: { type: 'join', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, level: state.level, phase: state.phase,
        endless: state.endless, meterStep: state.meterStep,
        micMode: state.micMode, micLevel: Math.round(state.micLevel * 100) / 100,
        sheDistance: Math.round(state.sheDistance * 10) / 10,
        caughtCount: state.caughtCount, totalGifts: state.totalGifts,
        totalLikes: state.totalLikes,
        noiseMakers: Object.keys(state.noiseMakers).length,
        megaloudActive: Date.now() < state.megaloudUntil
      };
    },
    reset: function () {
      state.level = 1;
      state.phase = 'running';
      state.endless = false;
      state.meterStep = 0;
      state.sheDistance = SETTINGS.sheStartDistance;
      state.caughtCount = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.likeAccum = 0;
      state.noiseMakers = {};
      state.boostUntil = 0; state.boostSteps = 0;
      state.megaloudUntil = 0; state.megaloudCooldownUntil = 0;
      state.likeBoostUntil = 0; state.likeBoostSteps = 0;
      state.levelStartedAt = Date.now();
      state.obstacles = [];
      state.playerJumpUntil = 0; state.playerSlideUntil = 0;
      cueEl.textContent = ''; cueUntil = 0;
      obstaclesEl.innerHTML = '';
      jumpscareEl.classList.add('hidden');
      winEl.classList.add('hidden');
      statusEl.textContent = 'Stay quiet. Jump the boxes, slide under the shutters. SHE hears everything.';
      store.clear();
      renderMakers();
      renderHud();
      spawnObstacle();
    }
  });
})();
