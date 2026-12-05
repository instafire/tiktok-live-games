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
  // ---- pass-2 juice state (presentation only; mechanics untouched)
  var qrFloaters = [], qrShakeUntil = 0, qrShakeMag = 0, qrFlashUntil = 0;
  var qrLastEventAt = Date.now(), qrEventCount = 0, qrQuietSince = Date.now(), qrQuietBest = 0;
  var qrDodgeCombo = 0, qrDistShown = null, qrTensionKey = '', qrPrevMakerOrder = [];
  var qrSheSnapUntil = 0, qrLastHeartbeat = 0, qrLandSquashUntil = 0, qrWasJumping = false;
  var qrCalloutEl = document.getElementById('qr-callout');
  var qrComboEl = document.getElementById('qr-combo');
  var qrCtaEl = document.getElementById('qr-cta');
  var qrCalloutTimer = null;
  function qrFloater(x, y, text, color, size) {
    qrFloaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 44, at: Date.now() });
    if (qrFloaters.length > 12) qrFloaters.shift();
  }
  function qrShake(mag, ms) { qrShakeMag = mag; qrShakeUntil = Date.now() + ms; }
  function qrCallout(text, good, ms) {
    qrCalloutEl.textContent = text;
    qrCalloutEl.className = 'show' + (good ? ' good' : '');
    clearTimeout(qrCalloutTimer);
    qrCalloutTimer = setTimeout(function () { qrCalloutEl.className = 'hidden'; }, ms || 2400);
  }
  function qrNoteEvent() { qrLastEventAt = Date.now(); qrEventCount++; }
  var qrMuteBtn = document.getElementById('qr-mute');
  function qrSyncMute() { qrMuteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  qrMuteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); qrSyncMute(); });
  qrSyncMute();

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
    if (qrDistShown === null) qrDistShown = state.sheDistance;
    var qrPrevDist = qrDistShown;
    qrDistShown += (state.sheDistance - qrDistShown) * 0.35; // distance tweens, never teleports
    if (Math.abs(state.sheDistance - qrDistShown) < 0.4) qrDistShown = state.sheDistance;
    sheDistEl.classList.toggle('qr-pop', Math.abs(qrDistShown - qrPrevDist) > 1.2);
    var d = Math.max(0, Math.round(qrDistShown));
    // quiet streak combo: seconds spent at whisper level
    if (state.meterStep <= 2 && state.phase === 'running') {
      var quietSecs = Math.floor((Date.now() - qrQuietSince) / 1000);
      qrQuietBest = Math.max(qrQuietBest, quietSecs);
      if (quietSecs >= 6) {
        qrComboEl.textContent = '🤫 QUIET x' + quietSecs + 's';
        qrComboEl.className = 'show';
      }
    } else {
      if (Date.now() - qrQuietSince > 6000 && state.meterStep > 4) qrFloater(540, 300, '🤫 streak broken!', '#fca5a5', 40);
      qrQuietSince = Date.now();
      qrComboEl.className = 'hidden';
    }
    // persistent prompt = current danger + next action, teaches while idle
    var megaCd = Math.max(0, Math.ceil((state.megaloudCooldownUntil - Date.now()) / 1000));
    qrCtaEl.textContent = state.phase !== 'running' ? '🤫 Stay quiet… she is listening'
      : Date.now() < state.megaloudUntil ? '📢 MEGALOUD! SHE SPRINTS — go quiet NOW!'
      : state.sheDistance < 25 ? '⚠️ SHE IS CLOSE — whisper! 🎁 gifts make it worse…'
      : '🎁 Sound gift = +noise • 📢 MEGALOUD' + (megaCd ? ' ready in ' + megaCd + 's' : ' READY') + ' • ❤️ 100 likes = +1 step • ↑ jump / ↓ slide';
    qrCtaEl.classList.toggle('qr-attract', Date.now() - qrLastEventAt > 18000 || qrEventCount === 0);
    var tKey = state.phase !== 'running' ? '' :
      state.sheDistance < 12 ? 'run' : state.sheDistance < 25 ? 'close' :
      !state.endless && state.level >= SETTINGS.totalLevels - 10 ? 'freedom' : '';
    if (tKey && tKey !== qrTensionKey) {
      if (tKey === 'run') { qrCallout('👣 RUN! SHE IS RIGHT THERE!'); qrShake(8, 400); }
      else if (tKey === 'close') qrCallout('👣 SHE IS CLOSE — GO QUIET!');
      else qrCallout('🏃 ' + (SETTINGS.totalLevels - state.level) + ' LEVELS TO FREEDOM!', true, 3000);
    }
    qrTensionKey = tKey;
    // heartbeat SFX tier as she closes (gain-capped tone, respects mute)
    if (state.phase === 'running' && state.sheDistance < 35 && Date.now() - qrLastHeartbeat > 420 + state.sheDistance * 16) {
      qrLastHeartbeat = Date.now();
      tone(58, 150, 'sine', 0.16, 40);
    }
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
    var qrOrder = rows.map(function (m) { return m.viewer.name; });
    makersEl.innerHTML = rows.length
      ? '<span class="qr-makers-label">🔊 LOUDEST VIEWERS</span>' + rows.map(function (m) {
        var qrPrevIdx = qrPrevMakerOrder.indexOf(m.viewer.name);
        var qrRankCls = qrPrevIdx > rows.indexOf(m) ? ' qr-rankup' : '';
        return '<span class="qr-maker' + qrRankCls + '">' + TikLive.avatarHTML(m.viewer, 34) + ' ' +
          TikLive.escapeHtml(m.viewer.name) + ' +' + m.points + '</span>';
      }).join('')
      : '<span class="qr-makers-label">🔊 LOUDEST VIEWERS — none yet. Make noise, SHE hears you!</span>';
    qrPrevMakerOrder = qrOrder;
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
          qrDodgeCombo++;
          qrFloater(700, 760, (ob.kind === 'box' ? '↑ CLEARED!' : '↓ CLEARED!') + (qrDodgeCombo >= 2 ? ' x' + qrDodgeCombo : ''), '#86efac', 46);
          if (state.meterStep >= SETTINGS.obstacleDangerStep) qrCallout('😱 NEAR MISS — SHE ALMOST HAD YOU!', true);
          tone(720 + qrDodgeCombo * 70, 110, 'triangle', 0.06);
          cueEl.textContent = ob.kind === 'box' ? 'JUMP CLEARED' : 'SLIDE CLEARED';
          cueEl.dataset.state = 'clear';
          cueUntil = now + 600;
        }
        if (!dodged && state.meterStep >= SETTINGS.obstacleDangerStep) {
          cueEl.textContent = 'COLLISION · SHE GAINED ' + SETTINGS.obstacleHitLunge + 'm';
          cueEl.dataset.state = 'hit';
          cueUntil = now + 1100;
          qrDodgeCombo = 0;
          qrShake(13, 500); qrFlashUntil = Date.now() + 260;
          qrFloater(560, 700, '💥 SHE LUNGES -' + SETTINGS.obstacleHitLunge + 'm!', '#fca5a5', 52);
          qrCallout('💥 COLLISION — SHE GAINED ' + SETTINGS.obstacleHitLunge + 'm!');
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
    levelEl.classList.remove('qr-pop'); void levelEl.offsetWidth; levelEl.classList.add('qr-pop');
    qrFloater(540, 250, 'LEVEL ' + state.level + '!', '#fde68a', 54);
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
    qrShake(18, 900); qrFlashUntil = Date.now() + 500; qrDodgeCombo = 0;
    qrCallout('👣 SHE FOUND YOU!');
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
    qrCallout('🏆 YOU OUTRAN HER!', true, 3600);
    document.getElementById('qr-win-sub').textContent += ' • best quiet streak ' + qrQuietBest + 's';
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
    qrNoteEvent();
    qrFloater(340 + Math.random() * 400, 340, '🔊 ' + ev.viewer.name, '#fde68a', 38);
    // Comments are cosmetic: the viewer's name + photo go on a noise-maker
    // tag (loudest-viewers strip). No meter effect by default.
    addNoiseMaker(ev.viewer, 0);
    feed.push({ viewer: ev.viewer, text: '🔊 made noise: "' + ev.text + '"' });
  });
  TikLive.on('like', function (ev) {
    qrNoteEvent();
    var n = ev.count || 1;
    if (n >= 25) qrFloater(430, 620, '❤️ the room hums…', '#f9a8d4', 40);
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
    qrNoteEvent();
    state.totalGifts++;
    qrSheSnapUntil = Date.now() + 900; // her head snaps toward the noise (anticipation)
    var qrTier0 = ev.tier || TikLive.tier(ev.coins);
    tone(qrTier0 === 'large' ? 220 : qrTier0 === 'medium' ? 330 : 440, 160, 'sawtooth', 0.05, 110);
    qrFloater(575, 330, qrTier0 === 'large' ? '📢📢 MEGALOUD…' : '💥 NOISE!', '#fca5a5', qrTier0 === 'large' ? 56 : 44);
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
          qrShake(15, 700); qrFlashUntil = now + 380; qrCallout('📢 MEGALOUD — SHE SPRINTS!');
          state.megaloudCooldownUntil = now + SETTINGS.megaloudCooldownMs;
          feed.push({ viewer: ev.viewer, text: '📢📢 MEGALOUD! Meter locked RED — SHE SPRINTS!' });
          sfxScream();
        } else {
          state.boostSteps = SETTINGS.soundGiftSteps;
          state.boostUntil = now + SETTINGS.soundGiftDurationMs;
          qrShake(7, 360); qrFloater(540, 430, '+' + SETTINGS.soundGiftSteps + ' NOISE', '#fca5a5', 50);
          feed.push({ viewer: ev.viewer, text: '💥 sound gift! Meter +' + SETTINGS.soundGiftSteps + ' for 3s!' });
          sfxBang();
        }
        TikLive.audio.pop();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    qrNoteEvent(); qrFloater(760, 300, '👻 whisper…', '#c4b5fd', 38);
    addNoiseMaker(ev.viewer, 1);
    feed.push({ viewer: ev.viewer, text: 'followed… a whisper curls down the corridor 👻' });
    sfxWhisper();
  });
  TikLive.on('share', function (ev) {
    qrNoteEvent(); qrShake(5, 300);
    state.flickerUntil = Date.now() + 1200;
    feed.push({ viewer: ev.viewer, text: 'shared — the corridor lights flicker 💡' });
  });
  TikLive.on('join', function (ev) {
    qrNoteEvent(); qrFloater(315, 640, '👋 ' + ev.viewer.name, '#bae6fd', 38);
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

  // ------------------------------------------------------------ canvas scene (presentation only)
  // Detailed horror corridor drawn from live state; no mechanics live here.
  // Reactions are detected by watching state deltas, so event handlers above
  // stay untouched.
  var qrCanvas = document.getElementById('qr-canvas');
  var qx = qrCanvas && qrCanvas.getContext ? qrCanvas.getContext('2d') : null;
  var qrParts = [], qrRings = [], qrBubbles = [];
  var qrSeen = { gifts: 0, likes: 0, makers: 0, cue: '', phase: 'running' };
  var qrReduced = false;
  try { qrReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* ignore */ }
  function qrHash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h; }
  function qrRnd(seed) { var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function qRR(x, y, w, h, r) { qx.beginPath(); qx.moveTo(x + r, y); qx.arcTo(x + w, y, x + w, y + h, r); qx.arcTo(x + w, y + h, x, y + h, r); qx.arcTo(x, y + h, x, y, r); qx.arcTo(x, y, x + w, y, r); qx.closePath(); }
  function qCirc(x, y, r, fill) { qx.beginPath(); qx.arc(x, y, r, 0, 6.2832); qx.fillStyle = fill; qx.fill(); }
  function qEll(x, y, rx, ry, fill, rot) { qx.beginPath(); qx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); qx.fillStyle = fill; qx.fill(); }
  function qLine(x1, y1, x2, y2, w, col) { qx.beginPath(); qx.moveTo(x1, y1); qx.lineTo(x2, y2); qx.lineWidth = w; qx.lineCap = 'round'; qx.strokeStyle = col; qx.stroke(); }
  function qPoly(pts, fill) { qx.beginPath(); qx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) qx.lineTo(pts[i][0], pts[i][1]); qx.closePath(); qx.fillStyle = fill; qx.fill(); }
  function qText(txt, x, y, size, col, align, weight) {
    qx.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    qx.textAlign = align || 'center'; qx.textBaseline = 'middle'; qx.fillStyle = col;
    qx.fillText(txt, x, y);
  }
  function qrBurst(x, y, n, cols, kind, power) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.2832, sp = (0.6 + Math.random() * 2.6) * (power || 1);
      qrParts.push({ x: x, y: y, vx: Math.cos(a) * sp * 60, vy: Math.sin(a) * sp * 60 - 70, life: 0, ttl: 0.7 + Math.random() * 0.9, size: 5 + Math.random() * 10, col: cols[i % cols.length], kind: kind || 'dot', rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9 });
    }
    if (qrParts.length > 320) qrParts.splice(0, qrParts.length - 320);
  }

  // SHE — tall, pale, hair over face, torn dress, claw arms. h = full height.
  function drawShe(cx, feetY, h, t, menace, scream) {
    var sway = Math.sin(t * 1.7) * h * 0.012;
    var twitch = (qrRnd(Math.floor(t * 3)) > 0.93) ? (qrRnd(Math.floor(t * 3) + 9) - 0.5) * h * 0.05 : 0;
    if (Date.now() < qrSheSnapUntil) twitch += Math.sin(Date.now() / 34) * h * 0.035; // head-snap toward gift noise
    if (qrRnd(Math.floor(t * 0.4)) > 0.86) sway += h * 0.03; // idle variety: slow head-cock drift
    var headR = h * 0.128, headY = feetY - h + headR * 1.15;
    var lean = menace * h * 0.05;
    cx += sway;
    qEll(cx, feetY + h * 0.012, h * 0.24, h * 0.032, 'rgba(0,0,0,.55)');
    // glow aura
    var aura = qx.createRadialGradient(cx, feetY - h * 0.55, h * 0.05, cx, feetY - h * 0.55, h * 0.62);
    aura.addColorStop(0, 'rgba(220,220,235,' + (0.10 + menace * 0.12) + ')');
    aura.addColorStop(1, 'rgba(220,220,235,0)');
    qx.fillStyle = aura; qx.fillRect(cx - h * 0.65, feetY - h * 1.15, h * 1.3, h * 1.2);
    // arms (behind dress) — long, reaching when menace is high
    var shY = headY + headR * 1.7, reach = menace * h * 0.16;
    [-1, 1].forEach(function (s) {
      var shX = cx + s * h * 0.115 + lean * 0.4;
      var elX = cx + s * (h * 0.165 + reach * 0.4), elY = shY + h * 0.23;
      var haX = cx + s * (h * 0.145 + reach), haY = shY + h * (0.43 - menace * 0.12) + Math.sin(t * 2.3 + s) * h * 0.012;
      qLine(shX, shY, elX, elY, h * 0.036, '#c9bcc2');
      qLine(elX, elY, haX, haY, h * 0.028, '#d8ccd2');
      qCirc(haX, haY, h * 0.026, '#e2d6da');
      for (var f = -1; f <= 1; f++) {
        qLine(haX + f * h * 0.018, haY + h * 0.02, haX + f * h * 0.045, haY + h * (0.085 + menace * 0.03), h * 0.011, '#e6dde0');
      }
    });
    // torn dress
    var waistY = headY + headR * 3.1, hemY = feetY - h * 0.028;
    var dress = qx.createLinearGradient(cx, shY, cx, hemY);
    dress.addColorStop(0, '#f2eef0'); dress.addColorStop(0.45, '#cbbec6'); dress.addColorStop(0.8, '#6e5a6b'); dress.addColorStop(1, '#332636');
    qx.beginPath();
    qx.moveTo(cx - h * 0.102 + lean * 0.4, shY - headR * 0.4);
    qx.quadraticCurveTo(cx - h * 0.072, waistY, cx - h * 0.152, hemY);
    var teeth = 7;
    for (var i = 0; i <= teeth; i++) {
      var fx = cx - h * 0.152 + (i / teeth) * h * 0.304;
      qx.lineTo(fx, hemY + ((i % 2) ? h * 0.035 : -h * 0.008) + Math.sin(t * 2 + i) * h * 0.006);
    }
    qx.quadraticCurveTo(cx + h * 0.072, waistY, cx + h * 0.102 + lean * 0.4, shY - headR * 0.4);
    qx.quadraticCurveTo(cx + lean * 0.4, shY - headR * 1.0, cx - h * 0.102 + lean * 0.4, shY - headR * 0.4);
    qx.fillStyle = dress; qx.fill();
    // dress folds + stains
    qx.save(); qx.clip();
    for (var k = -2; k <= 2; k++) {
      qx.beginPath();
      qx.moveTo(cx + k * h * 0.045 + lean * 0.3, waistY - h * 0.05);
      qx.quadraticCurveTo(cx + k * h * 0.075, (waistY + hemY) / 2, cx + k * h * 0.085, hemY + h * 0.03);
      qx.lineWidth = h * 0.014; qx.strokeStyle = 'rgba(40,25,45,.35)'; qx.stroke();
    }
    qEll(cx - h * 0.05, waistY + h * 0.16, h * 0.030, h * 0.052, 'rgba(90,20,30,.22)', 0.4);
    qEll(cx + h * 0.07, hemY - h * 0.10, h * 0.024, h * 0.042, 'rgba(60,15,25,.24)', -0.3);
    qx.restore();
    // bare feet
    [-1, 1].forEach(function (s) {
      var step = Math.sin(t * (2.2 + menace * 3.4) + (s > 0 ? 3.14 : 0)) * h * 0.02 * (0.4 + menace);
      qEll(cx + s * h * 0.062, feetY - Math.max(0, step), h * 0.034, h * 0.015, '#c4b2ba');
      for (var toe = 0; toe < 3; toe++) qCirc(cx + s * h * 0.07 + (toe - 1) * h * 0.02, feetY - Math.max(0, step) + h * 0.014, h * 0.008, '#cbbec6');
    });
    // neck + head
    var hx = cx + lean + twitch;
    // solid hair mass behind head/shoulders
    qx.beginPath();
    qx.moveTo(hx - headR * 1.08, headY + headR * 2.05);
    qx.quadraticCurveTo(hx - headR * 1.34, headY - headR * 0.6, hx - headR * 0.72, headY - headR * 1.22);
    qx.quadraticCurveTo(hx, headY - headR * 1.52, hx + headR * 0.72, headY - headR * 1.22);
    qx.quadraticCurveTo(hx + headR * 1.26, headY - headR * 0.6, hx + headR * 1.08, headY + headR * 2.05);
    qx.quadraticCurveTo(hx + headR * 0.55, headY + headR * 1.7, hx, headY + headR * 2.0);
    qx.quadraticCurveTo(hx - headR * 0.55, headY + headR * 1.7, hx - headR * 1.08, headY + headR * 2.05);
    qx.fillStyle = '#0d0a12'; qx.fill();
    qRR(hx - headR * 0.32, headY + headR * 0.55, headR * 0.64, headR * 1.0, headR * 0.3); qx.fillStyle = '#d9ccd2'; qx.fill();
    var skin = qx.createRadialGradient(hx - headR * 0.3, headY - headR * 0.4, headR * 0.2, hx, headY, headR * 1.25);
    skin.addColorStop(0, '#fbf6f4'); skin.addColorStop(0.7, '#e3d5da'); skin.addColorStop(1, '#b39aa6');
    qEll(hx, headY, headR * 0.88, headR * 1.12, skin);
    // hollow eyes (red glow with menace)
    [-1, 1].forEach(function (s) {
      var ex = hx + s * headR * 0.36, ey = headY - headR * 0.08;
      if (menace > 0.25) { qCirc(ex, ey, headR * (0.30 + menace * 0.22), 'rgba(239,68,68,' + (0.16 + menace * 0.3) + ')'); }
      qEll(ex, ey, headR * 0.20, headR * 0.27, '#0a0510');
      qCirc(ex - headR * 0.07, ey + headR * 0.05, headR * 0.055, menace > 0.4 ? '#ff2a2a' : '#3a2b3d'); // pupils track the player (left)
      // tear streaks
      qLine(ex, ey + headR * 0.24, ex + s * headR * 0.05, ey + headR * 0.85, headR * 0.075, 'rgba(45,20,40,.5)');
      // brow shadow
      qLine(ex - headR * 0.2, ey - headR * 0.36, ex + headR * 0.2, ey - headR * (0.30 + menace * 0.14), headR * 0.09, 'rgba(20,10,25,.75)');
    });
    // nose + mouth
    qLine(hx, headY + headR * 0.18, hx - headR * 0.07, headY + headR * 0.42, headR * 0.06, 'rgba(120,90,105,.8)');
    if (scream || menace > 0.72) {
      qEll(hx, headY + headR * 0.68, headR * 0.30, headR * 0.42, '#160408');
      qEll(hx, headY + headR * 0.88, headR * 0.18, headR * 0.16, '#7f1d2d');
      for (var th = -2; th <= 2; th++) qPoly([[hx + th * headR * 0.11 - headR * 0.045, headY + headR * 0.34], [hx + th * headR * 0.11 + headR * 0.045, headY + headR * 0.34], [hx + th * headR * 0.11, headY + headR * 0.52]], '#e8e2da');
    } else {
      qx.beginPath(); qx.arc(hx, headY + headR * 0.72, headR * 0.22, 3.5, 5.9);
      qx.lineWidth = headR * 0.085; qx.strokeStyle = '#4a2436'; qx.stroke();
    }
    qEll(hx - headR * 0.58, headY + headR * 0.40, headR * 0.14, headR * 0.09, 'rgba(150,110,130,.28)');
    qEll(hx + headR * 0.58, headY + headR * 0.40, headR * 0.14, headR * 0.09, 'rgba(150,110,130,.28)');
    // hair strands over face and shoulders
    for (var st = 0; st < 13; st++) {
      var fr = st / 12, sx = hx - headR * 1.02 + fr * headR * 2.04;
      var len = headR * (1.6 + qrRnd(st * 7 + 1) * 2.2);
      var wave = Math.sin(t * 1.9 + st * 1.3) * headR * 0.09;
      qx.beginPath();
      qx.moveTo(sx, headY - headR * (0.75 + Math.sin(fr * 3.14) * 0.45));
      qx.quadraticCurveTo(sx + wave, headY + len * 0.5, sx + wave * 1.6 + (fr - 0.5) * headR * 0.5, headY + len);
      qx.lineWidth = headR * (0.055 + qrRnd(st + 40) * 0.05);
      qx.strokeStyle = st % 3 ? 'rgba(16,12,24,.92)' : 'rgba(52,40,68,.9)';
      qx.stroke();
    }
  }

  // Player — scared runner, hoodie + backpack + flashlight, run/jump/slide poses.
  function drawPlayer(cx, feetY, h, t, mode, scare) {
    var runPh = t * 11;
    var bob = mode === 'run' ? Math.abs(Math.sin(runPh)) * h * 0.035 : 0;
    var hipY = feetY - h * 0.46 - bob, shY = feetY - h * 0.74 - bob;
    var lean = mode === 'slide' ? -0.5 : 0.16;
    qEll(cx, feetY + h * 0.015, h * 0.30, h * 0.04, 'rgba(0,0,0,.55)');
    if (mode === 'slide') {
      // low slide: legs forward, torso reclined, one hand trailing sparks
      qLine(cx - h * 0.05, feetY - h * 0.16, cx + h * 0.34, feetY - h * 0.10, h * 0.085, '#334155');
      qLine(cx - h * 0.02, feetY - h * 0.24, cx + h * 0.28, feetY - h * 0.26, h * 0.085, '#475569');
      qEll(cx + h * 0.38, feetY - h * 0.09, h * 0.075, h * 0.04, '#f8fafc');
      qEll(cx + h * 0.32, feetY - h * 0.27, h * 0.075, h * 0.04, '#f8fafc');
      qLine(cx - h * 0.16, feetY - h * 0.52, cx - h * 0.02, feetY - h * 0.20, h * 0.17, '#ea580c');
      qLine(cx - h * 0.14, feetY - h * 0.50, cx - h * 0.34, feetY - h * 0.14, h * 0.065, '#c2410c');
      qCirc(cx - h * 0.36, feetY - h * 0.12, h * 0.04, '#f2c49b');
      qLine(cx - h * 0.12, feetY - h * 0.52, cx + h * 0.10, feetY - h * 0.66, h * 0.065, '#ea580c');
      drawPlayerHead(cx - h * 0.20, feetY - h * 0.64, h * 0.135, t, scare, true);
      qRR(cx - h * 0.34, feetY - h * 0.58, h * 0.17, h * 0.24, h * 0.05); qx.fillStyle = '#0e7490'; qx.fill();
      return;
    }
    var air = mode === 'jump';
    // legs with knee joints
    [-1, 1].forEach(function (s) {
      var ph = runPh + (s > 0 ? 3.14 : 0);
      var fx, fy;
      if (air) { fx = cx + s * h * 0.16; fy = feetY - h * (s > 0 ? 0.10 : 0.22); }
      else { fx = cx + Math.sin(ph) * h * 0.24; fy = feetY - Math.max(0, Math.cos(ph)) * h * 0.16; }
      var kx = (cx + fx) / 2 + h * 0.09, ky = (hipY + fy) / 2;
      qLine(cx, hipY, kx, ky, h * 0.095, s > 0 ? '#334155' : '#1e293b');
      qLine(kx, ky, fx, fy - h * 0.03, h * 0.075, s > 0 ? '#475569' : '#334155');
      // shoe
      qEll(fx + h * 0.045, fy - h * 0.025, h * 0.085, h * 0.038, '#f8fafc');
      qEll(fx + h * 0.045, fy - h * 0.005, h * 0.085, h * 0.02, '#dc2626');
    });
    // torso hoodie leaning forward
    var shX = cx + lean * h * 0.5;
    qLine(cx, hipY, shX, shY, h * 0.20, '#ea580c');
    qLine(cx, hipY, shX, shY, h * 0.145, '#f97316');
    qEll(shX, shY - h * 0.01, h * 0.115, h * 0.07, '#c2410c'); // hood
    // backpack
    qx.save(); qx.translate(cx - h * 0.10, (hipY + shY) / 2); qx.rotate(lean * 0.8);
    qRR(-h * 0.11, -h * 0.17, h * 0.20, h * 0.32, h * 0.06); qx.fillStyle = '#0e7490'; qx.fill();
    qRR(-h * 0.11, -h * 0.17, h * 0.20, h * 0.10, h * 0.05); qx.fillStyle = '#155e75'; qx.fill();
    qCirc(0, h * 0.02, h * 0.045, '#fde68a');
    qText('★', 0, h * 0.025, h * 0.07, '#b45309');
    qRR(h * 0.045, -h * 0.05, h * 0.05, h * 0.13, h * 0.02); qx.fillStyle = '#38bdf8'; qx.fill(); // bottle
    qx.restore();
    // arms pumping; front arm holds flashlight
    [-1, 1].forEach(function (s) {
      var ph = runPh + (s > 0 ? 0 : 3.14);
      var hx2 = air ? shX + s * h * 0.20 : shX + Math.sin(ph) * h * 0.17;
      var hy2 = air ? shY - h * 0.16 : shY + h * 0.20 + Math.cos(ph) * h * 0.05;
      var ex2 = (shX + hx2) / 2 - h * 0.04, ey2 = (shY + hy2) / 2 + h * 0.06;
      qLine(shX, shY, ex2, ey2, h * 0.075, s > 0 ? '#ea580c' : '#c2410c');
      qLine(ex2, ey2, hx2, hy2, h * 0.06, '#f2c49b');
      qCirc(hx2, hy2, h * 0.042, '#f2c49b');
      if (s > 0) { qRR(hx2 - h * 0.01, hy2 - h * 0.035, h * 0.09, h * 0.06, h * 0.02); qx.fillStyle = '#1f2937'; qx.fill(); qCirc(hx2 + h * 0.085, hy2 - h * 0.005, h * 0.032, '#fef9c3'); }
    });
    drawPlayerHead(shX + h * 0.03, shY - h * 0.155, h * 0.14, t, scare, false);
    // sweat drops when she's close
    if (scare > 0.45) {
      for (var d = 0; d < 3; d++) {
        var dp = (t * 1.6 + d / 3) % 1;
        qEll(shX - h * 0.10 - dp * h * 0.16, shY - h * 0.24 + dp * h * 0.14, h * 0.018, h * 0.03, 'rgba(125,211,252,.9)', 0.6);
      }
    }
  }
  function drawPlayerHead(hx, hy, r, t, scare, sliding) {
    qCirc(hx - r * 0.92, hy + r * 0.05, r * 0.22, '#f2c49b'); // ear
    var skin = qx.createRadialGradient(hx - r * 0.3, hy - r * 0.4, r * 0.2, hx, hy, r * 1.2);
    skin.addColorStop(0, '#ffd9ae'); skin.addColorStop(1, '#e8a878');
    qEll(hx, hy, r * 0.92, r, skin);
    // hair: spiky top + bun
    qCirc(hx - r * 0.72, hy - r * 0.72, r * 0.42, '#3b2314');
    qx.beginPath();
    qx.moveTo(hx - r * 0.95, hy - r * 0.1);
    for (var i = 0; i <= 6; i++) {
      var a = 3.14 + (i / 6) * 3.14;
      var rr2 = r * (1.02 + (i % 2) * 0.22);
      qx.lineTo(hx + Math.cos(a) * rr2, hy + Math.sin(a) * rr2 * 0.92);
    }
    qx.quadraticCurveTo(hx, hy - r * 0.42, hx - r * 0.95, hy - r * 0.1);
    qx.fillStyle = '#4a2c17'; qx.fill();
    qCirc(hx + r * 0.45, hy - r * 0.78, r * 0.16, '#f59e0b'); // hair clip
    // scared face glancing back (toward viewer-left)
    var look = -r * 0.16;
    qEll(hx + r * 0.30, hy - r * 0.05, r * 0.21, r * 0.26, '#fff');
    qCirc(hx + r * 0.30 + look, hy - r * 0.05, r * 0.105, '#1f2937');
    qCirc(hx + r * 0.34 + look, hy - r * 0.13, r * 0.04, '#fff');
    qLine(hx + r * 0.08, hy - r * 0.48, hx + r * 0.52, hy - r * (0.38 + scare * 0.18), r * 0.11, '#3b2314');
    qEll(hx + r * 0.62, hy + r * 0.22, r * 0.13, r * 0.09, '#e8a878'); // nose
    if (scare > 0.35 || sliding) { qEll(hx + r * 0.38, hy + r * 0.55, r * 0.20, r * 0.26, '#7c2d12'); qEll(hx + r * 0.38, hy + r * 0.68, r * 0.12, r * 0.10, '#e11d48'); }
    else { qx.beginPath(); qx.arc(hx + r * 0.36, hy + r * 0.62, r * 0.2, 3.6, 5.8); qx.lineWidth = r * 0.1; qx.strokeStyle = '#7c2d12'; qx.stroke(); }
    qEll(hx + r * 0.05, hy + r * 0.38, r * 0.24, r * 0.15, 'rgba(244,114,182,.45)');
    // headphone band
    qx.beginPath(); qx.arc(hx, hy - r * 0.05, r * 1.02, 3.5, 5.9); qx.lineWidth = r * 0.14; qx.strokeStyle = '#111827'; qx.stroke();
    qRR(hx - r * 1.14, hy - r * 0.28, r * 0.34, r * 0.62, r * 0.14); qx.fillStyle = '#dc2626'; qx.fill();
    qCirc(hx - r * 0.97, hy + r * 0.03, r * 0.09, '#fca5a5');
  }

  function drawObstacle(ob, t) {
    var d = Math.max(0, Math.min(1, ob.y / 100));
    var lane = (ob.id % 2 ? -1 : 1) * (65 + 150 * d);
    var cx = 540 + lane, feetY = 600 + d * 415, s = 0.42 + d * 1.18;
    qEll(cx, feetY + 8 * s, 150 * s, 20 * s, 'rgba(0,0,0,.5)');
    if (ob.kind === 'box') {
      // stack of two wooden crates with tape, stencil, up-arrow sign
      [[0, 0, 250, 150], [-28, -128, 190, 128]].forEach(function (b, bi) {
        var x = cx + (b[0] - b[2] / 2) * s, y = feetY + (b[1] - b[3]) * s, w = b[2] * s, hh = b[3] * s;
        var wood = qx.createLinearGradient(x, y, x, y + hh);
        wood.addColorStop(0, bi ? '#b07a45' : '#9c6a38'); wood.addColorStop(1, '#6e4520');
        qRR(x, y, w, hh, 8 * s); qx.fillStyle = wood; qx.fill();
        qx.lineWidth = 5 * s; qx.strokeStyle = '#4a2c12'; qx.stroke();
        for (var p = 1; p < 3; p++) qLine(x + 6 * s, y + hh * p / 3, x + w - 6 * s, y + hh * p / 3, 4 * s, 'rgba(74,44,18,.75)');
        qLine(x, y, x + w, y + hh, 7 * s, 'rgba(74,44,18,.55)');
        qLine(x + w, y, x, y + hh, 7 * s, 'rgba(74,44,18,.55)');
        [[x + 14 * s, y + 14 * s], [x + w - 14 * s, y + 14 * s], [x + 14 * s, y + hh - 14 * s], [x + w - 14 * s, y + hh - 14 * s]].forEach(function (n) { qCirc(n[0], n[1], 5 * s, '#3f2a16'); });
        if (bi === 0) {
          qRR(cx - 62 * s, y + hh * 0.30, 124 * s, 52 * s, 6 * s); qx.fillStyle = '#fef3c7'; qx.fill();
          qText('FRAGILE', cx, y + hh * 0.30 + 27 * s, 30 * s, '#b91c1c');
          qLine(cx - w / 2, y + 10 * s, cx + w / 2, y + 10 * s, 12 * s, 'rgba(254,243,199,.55)');
        } else {
          qText('↑ JUMP ↑', cx + b[0] * s, y + hh * 0.52, 40 * s, '#fff7ed');
        }
      });
    } else {
      // metal shutter hanging from chains, hazard stripe, down-arrow sign
      var w2 = 430 * s, topY = feetY - 470 * s, botY = feetY - 205 * s;
      [-0.38, 0.38].forEach(function (f) {
        for (var lnk = 0; lnk < 6; lnk++) {
          qx.beginPath(); qx.ellipse(cx + f * w2, topY - lnk * 26 * s, 9 * s, 14 * s, lnk % 2 ? 0.5 : -0.5, 0, 6.2832);
          qx.lineWidth = 5 * s; qx.strokeStyle = '#9ca3af'; qx.stroke();
        }
      });
      var metal = qx.createLinearGradient(cx - w2 / 2, 0, cx + w2 / 2, 0);
      metal.addColorStop(0, '#4b5563'); metal.addColorStop(0.5, '#9ca3af'); metal.addColorStop(1, '#374151');
      qRR(cx - w2 / 2, topY, w2, botY - topY, 10 * s); qx.fillStyle = metal; qx.fill();
      qx.lineWidth = 6 * s; qx.strokeStyle = '#1f2937'; qx.stroke();
      for (var sl = 1; sl < 7; sl++) {
        var sy = topY + (botY - topY) * sl / 7;
        qLine(cx - w2 / 2 + 8 * s, sy, cx + w2 / 2 - 8 * s, sy, 6 * s, 'rgba(17,24,39,.65)');
        qLine(cx - w2 / 2 + 8 * s, sy + 6 * s, cx + w2 / 2 - 8 * s, sy + 6 * s, 3 * s, 'rgba(255,255,255,.35)');
      }
      qx.save(); qRR(cx - w2 / 2, botY - 44 * s, w2, 44 * s, 8 * s); qx.clip();
      for (var hz = -6; hz < 8; hz++) qPoly([[cx + hz * 56 * s, botY], [cx + hz * 56 * s + 28 * s, botY - 44 * s], [cx + hz * 56 * s + 56 * s, botY - 44 * s], [cx + hz * 56 * s + 28 * s, botY]], hz % 2 ? '#111827' : '#f59e0b');
      qx.restore();
      qRR(cx - 105 * s, topY + 52 * s, 210 * s, 58 * s, 10 * s); qx.fillStyle = '#fef3c7'; qx.fill();
      qx.lineWidth = 4 * s; qx.strokeStyle = '#b45309'; qx.stroke();
      qText('↓ SLIDE ↓', cx, topY + 82 * s, 38 * s, '#92400e');
      qCirc(cx - w2 / 2 + 26 * s, topY + 26 * s, 8 * s, '#ef4444');
      qCirc(cx + w2 / 2 - 26 * s, topY + 26 * s, 8 * s, Math.sin(t * 6) > 0 ? '#ef4444' : '#7f1d1d');
    }
  }

  function qrDraw(now) {
    if (!qx) return;
    var t = qrReduced ? 1.2 : now / 1000;
    var W = 1080, H = 1040;
    var closeness = 1 - Math.max(0, Math.min(100, state.sheDistance)) / 100;
    var menace = Math.max(closeness, state.meterStep / SETTINGS.meterSteps * 0.9);
    var flick = now < state.flickerUntil ? (Math.sin(now / 28) > 0 ? 0.55 : 0.12) : 1;
    qx.save();
    var qrWallNow = Date.now(); // shake/flash/floaters are stamped with Date.now(), rAF now is performance time
    if (qrWallNow < qrShakeUntil && !qrReduced) {
      var qrShK = Math.min(1, (qrShakeUntil - qrWallNow) / 700);
      qx.translate((Math.random() - .5) * qrShakeMag * 2 * qrShK, (Math.random() - .5) * qrShakeMag * 1.4 * qrShK);
    }
    var qrJumpingNow = now < state.playerJumpUntil;
    if (qrWasJumping && !qrJumpingNow) qrLandSquashUntil = now + 240; // landing squash
    qrWasJumping = qrJumpingNow;
    var lampFlick = 0.82 + 0.18 * Math.sin(t * 13) * Math.sin(t * 3.7) - (qrRnd(Math.floor(t * 7)) > 0.94 ? 0.4 : 0);
    // --- corridor shell
    var bg = qx.createRadialGradient(540, 430, 60, 540, 520, 900);
    bg.addColorStop(0, '#3a2b4a'); bg.addColorStop(0.45, '#1c1628'); bg.addColorStop(1, '#07050e');
    qx.fillStyle = bg; qx.fillRect(0, 0, W, H);
    // side walls
    var wallL = qx.createLinearGradient(0, 0, 360, 0);
    wallL.addColorStop(0, '#241a30'); wallL.addColorStop(1, '#3d2c44');
    qPoly([[0, 0], [345, 175], [345, 625], [0, H]], wallL);
    var wallR = qx.createLinearGradient(W, 0, 720, 0);
    wallR.addColorStop(0, '#201726'); wallR.addColorStop(1, '#382840');
    qPoly([[W, 0], [735, 175], [735, 625], [W, H]], wallR);
    // ceiling + floor
    qPoly([[0, 0], [W, 0], [735, 175], [345, 175]], '#14101e');
    var floorG = qx.createLinearGradient(0, 625, 0, H);
    floorG.addColorStop(0, '#241c2e'); floorG.addColorStop(1, '#0d0a16');
    qPoly([[345, 625], [735, 625], [W, H], [0, H]], floorG);
    // back wall + door with EXIT light
    qx.fillStyle = '#2e2138'; qx.fillRect(345, 175, 390, 450);
    qx.strokeStyle = 'rgba(0,0,0,.5)'; qx.lineWidth = 4; qx.strokeRect(345, 175, 390, 450);
    var doorGlow = qx.createRadialGradient(540, 480, 20, 540, 480, 300);
    doorGlow.addColorStop(0, 'rgba(167,243,208,' + (0.34 * flick) + ')'); doorGlow.addColorStop(1, 'rgba(167,243,208,0)');
    qx.fillStyle = doorGlow; qx.fillRect(240, 180, 600, 600);
    qRR(462, 300, 156, 325, 8); qx.fillStyle = '#17352a'; qx.fill();
    qx.lineWidth = 7; qx.strokeStyle = '#0b1f18'; qx.stroke();
    qRR(478, 322, 124, 120, 6); qx.fillStyle = 'rgba(167,243,208,' + (0.75 * flick) + ')'; qx.fill();
    qLine(540, 322, 540, 442, 7, '#0b1f18'); qLine(478, 382, 602, 382, 7, '#0b1f18');
    qCirc(592, 490, 10, '#fbbf24');
    qRR(462, 238, 156, 48, 10); qx.fillStyle = '#052e1b'; qx.fill();
    qx.lineWidth = 4; qx.strokeStyle = '#22c55e'; qx.stroke();
    qText('EXIT →', 540, 263, 36, 'rgba(134,239,172,' + flick + ')');
    qText('LEVEL ' + state.level, 540, 215, 30, 'rgba(253,230,138,.9)');
    // depth rings scrolling toward viewer (running feel)
    var scroll = (t * (0.14 + state.meterStep * 0.012)) % 1;
    for (var ri = 0; ri < 6; ri++) {
      var d = ((ri / 6) + scroll) % 1;
      var s = Math.pow(d, 1.7);
      var x1 = 345 - 345 * s, x2 = 735 + 345 * s, y1 = 175 - 175 * s, y2 = 625 + 415 * s;
      qx.beginPath();
      qx.moveTo(x1, y1); qx.lineTo(x2, y1); qx.lineTo(x2, y2); qx.lineTo(x1, y2);
      qx.lineWidth = 2 + s * 9; qx.strokeStyle = 'rgba(190,150,200,' + (0.05 + s * 0.16) + ')'; qx.stroke();
      // wall lamps on each ring
      [-1, 1].forEach(function (sd) {
        var lx = sd < 0 ? x1 + 26 * s + 8 : x2 - 26 * s - 8, ly = y1 + (y2 - y1) * 0.30;
        var lr = 5 + s * 17;
        qCirc(lx, ly, lr * 2.5, 'rgba(253,224,171,' + (0.10 * lampFlick * flick) + ')');
        qCirc(lx, ly, lr, 'rgba(254,243,199,' + (0.9 * lampFlick * flick) + ')');
        qRR(lx - lr * 0.9, ly - lr * 1.5, lr * 1.8, lr * 0.55, lr * 0.25); qx.fillStyle = '#3f2d20'; qx.fill();
      });
    }
    // floor checker tiles rushing past
    for (var fr2 = 0; fr2 < 7; fr2++) {
      var fd = ((fr2 / 7) + scroll) % 1, fs = Math.pow(fd, 1.7);
      var fy = 625 + 415 * fs, fx1 = 345 - 345 * fs, fx2 = 735 + 345 * fs;
      qLine(fx1, fy, fx2, fy, 2 + fs * 7, 'rgba(200,170,220,' + (0.08 + fs * 0.2) + ')');
      for (var fc = 0; fc < 4; fc++) {
        if ((fc + fr2) % 2) continue;
        var cx1 = fx1 + (fx2 - fx1) * fc / 4, cx2 = fx1 + (fx2 - fx1) * (fc + 1) / 4;
        qx.fillStyle = 'rgba(220,200,235,' + (0.03 + fs * 0.05) + ')';
        qx.fillRect(cx1, fy, cx2 - cx1, 60 * fs + 4);
      }
    }
    [-0.5, 0, 0.5].forEach(function (f) { qLine(540 + f * 130, 625, 540 + f * 1080, H, 3, 'rgba(200,170,220,.14)'); });
    // side doors + posters (static depth dressing)
    function sideDoor(sd, d, col, label) {
      var s = Math.pow(d, 1.5);
      var edgeX = sd < 0 ? 345 - 345 * s : 735 + 345 * s;
      var wdt = (46 + s * 150) * sd;
      var top = 300 - 130 * s, bot = 625 + 330 * s;
      qPoly([[edgeX, top], [edgeX + wdt, top - 60 * s], [edgeX + wdt, bot], [edgeX, bot - 40 * s]], col);
      qx.beginPath(); qx.moveTo(edgeX, top); qx.lineTo(edgeX + wdt, top - 60 * s); qx.lineTo(edgeX + wdt, bot); qx.lineTo(edgeX, bot - 40 * s); qx.closePath();
      qx.lineWidth = 3 + s * 6; qx.strokeStyle = 'rgba(0,0,0,.6)'; qx.stroke();
      if (label && s > 0.35) qText(label, edgeX + wdt / 2, (top + bot) / 2 - 60 * s, 15 + s * 30, 'rgba(254,243,199,.85)');
      qCirc(edgeX + wdt * 0.82, (top + bot) / 2, 4 + s * 8, '#d6c48f');
    }
    sideDoor(-1, 0.32, '#2c1f33', ''); sideDoor(1, 0.32, '#2a1d31', '');
    // wall posters, fully inside the frame
    [[-1, 'KEEP', 'QUIET', '#7f1d2d'], [1, 'SHE', 'LISTENS', '#17352a']].forEach(function (po) {
      var sd = po[0], px0 = sd < 0 ? 56 : W - 56, px1 = sd < 0 ? 216 : W - 216;
      qPoly([[px0, 318], [px1, 278], [px1, 512], [px0, 578]], '#e7dcc8');
      qPoly([[px0 + sd * -8, 336], [px1 + sd * 8, 300], [px1 + sd * 8, 492], [px0 + sd * -8, 552]], po[3]);
      qCirc((px0 + px1) / 2, 378, 34, 'rgba(254,243,199,.9)');
      qCirc((px0 + px1) / 2, 378, 15, '#111827');
      qText(po[1], (px0 + px1) / 2, 448, 34, '#fef3c7');
      qText(po[2], (px0 + px1) / 2, 488, 30, '#fef3c7');
    });
    // peeling wallpaper strips + cracks + cobwebs
    for (var pw = 0; pw < 8; pw++) {
      var px = qrRnd(pw * 3 + 2) * W, py = qrRnd(pw * 5 + 1) * 520;
      if (px > 330 && px < 750 && py > 160) continue;
      qPoly([[px, py], [px + 34, py + 8], [px + 22, py + 74], [px - 8, py + 60]], 'rgba(214,190,170,.16)');
    }
    qx.strokeStyle = 'rgba(0,0,0,.55)'; qx.lineWidth = 3;
    [[120, 60], [950, 40], [60, 420]].forEach(function (c, ci) {
      qx.beginPath(); qx.moveTo(c[0], c[1]);
      for (var seg = 1; seg <= 5; seg++) qx.lineTo(c[0] + Math.sin(seg * 2.1 + ci) * 34, c[1] + seg * 46);
      qx.stroke();
    });
    [[8, 8, 1], [W - 8, 8, -1]].forEach(function (cw) {
      qx.strokeStyle = 'rgba(226,232,240,.4)'; qx.lineWidth = 2.5;
      for (var web = 1; web <= 4; web++) { qx.beginPath(); qx.arc(cw[0], cw[1], web * 34, cw[2] > 0 ? 0 : 1.57, cw[2] > 0 ? 1.57 : 3.14); qx.stroke(); }
      for (var sp2 = 0; sp2 <= 4; sp2++) { var ang = sp2 / 4 * 1.57; qLine(cw[0], cw[1], cw[0] + cw[2] * Math.cos(ang) * 140, cw[1] + Math.sin(ang) * 140, 2, 'rgba(226,232,240,.35)'); }
    });
    // hanging bulb swinging on ceiling
    var bulbSwing = Math.sin(t * 1.4) * 46;
    qLine(540, 0, 540 + bulbSwing, 128, 5, '#0f0a16');
    qCirc(540 + bulbSwing, 150, 74, 'rgba(254,243,199,' + (0.14 * lampFlick * flick) + ')');
    qCirc(540 + bulbSwing, 150, 25, 'rgba(254,249,195,' + lampFlick * flick + ')');
    qRR(540 + bulbSwing - 13, 116, 26, 20, 5); qx.fillStyle = '#374151'; qx.fill();
    // puddle with her reflection shimmer
    qEll(760, 940, 150, 26, 'rgba(125,160,220,.20)');
    qEll(760 + Math.sin(t * 3) * 8, 938, 90, 13, 'rgba(220,230,250,.22)');
    // little rat scurrying across now and then
    var ratP = (t % 14) / 14;
    if (ratP < 0.16) {
      var rx = -60 + (ratP / 0.16) * (W + 120), ry = 985 + Math.sin(t * 22) * 3;
      qEll(rx, ry, 34, 17, '#4b4356'); qCirc(rx + 32, ry - 8, 14, '#5b5268');
      qCirc(rx + 24, ry - 20, 8, '#6b5f7a'); qCirc(rx + 38, ry - 6, 3.5, '#fda4af');
      qx.beginPath(); qx.moveTo(rx - 32, ry); qx.quadraticCurveTo(rx - 78, ry - 16, rx - 96, ry + 8);
      qx.lineWidth = 5; qx.strokeStyle = '#8a7a8f'; qx.stroke();
      qLine(rx - 14, ry + 14, rx - 20, ry + 26, 6, '#3a3344'); qLine(rx + 18, ry + 14, rx + 26, ry + 26, 6, '#3a3344');
    }
    // --- obstacles (far to near)
    
    // --- SHE looming by distance
    var sheH = 330 + closeness * 600;
    var sheFeet = 648 + closeness * 300;
    if (state.phase === 'jumpscare') { sheH = 1180; sheFeet = 1090; }
    drawShe(575 + Math.sin(t * 0.9) * 16, sheFeet, sheH, t, menace, state.phase === 'jumpscare');
    state.obstacles.slice().sort(function (a, b) { return a.y - b.y; }).forEach(function (ob) { drawObstacle(ob, t); });
    // --- player foreground + flashlight beam
    var mode = now < state.playerJumpUntil ? 'jump' : now < state.playerSlideUntil ? 'slide' : 'run';
    var jumpLift = 0;
    if (mode === 'jump') { var jp = 1 - (state.playerJumpUntil - now) / SETTINGS.jumpMs; jumpLift = Math.sin(Math.max(0, Math.min(1, jp)) * 3.14) * 150; }
    var pFeet = 1012 - jumpLift;
    var beam = qx.createLinearGradient(430, pFeet - 190, 800, 700);
    beam.addColorStop(0, 'rgba(254,249,195,' + (0.30 * flick) + ')'); beam.addColorStop(1, 'rgba(254,249,195,0)');
    qPoly([[428, pFeet - 196], [830, 610], [900, 830]], beam);
    qx.save();
    if (mode === 'jump') { qx.translate(315, pFeet); qx.scale(0.94, 1.07); qx.translate(-315, -pFeet); } // air stretch
    else if (now < qrLandSquashUntil && !qrReduced) { var qrSq = Math.sin((qrLandSquashUntil - now) / 240 * 3.14); qx.translate(315, pFeet); qx.scale(1 + qrSq * 0.13, 1 - qrSq * 0.15); qx.translate(-315, -pFeet); }
    drawPlayer(315, pFeet, 355, t, mode, closeness);
    qx.restore();
    if (mode === 'slide' && !qrReduced && Math.random() < 0.8) {
      qrParts.push({ x: 300, y: 1002, vx: -160 - Math.random() * 160, vy: -60 - Math.random() * 90, life: 0, ttl: 0.5, size: 5 + Math.random() * 6, col: '#fbbf24', kind: 'star', rot: 0, vr: 6 });
    }
    // foreground door-frame edges drift against the bulb = parallax depth
    var qrPar = qrReduced ? 0 : Math.sin(t * 1.4) * 10;
    qx.fillStyle = 'rgba(5,3,10,.88)';
    qx.fillRect(-30 + qrPar, 0, 64, H); qx.fillRect(W - 34 - qrPar, 0, 64, H);
    qx.fillStyle = 'rgba(190,150,200,.20)';
    qx.fillRect(30 + qrPar, 0, 5, H); qx.fillRect(W - 35 - qrPar, 0, 5, H);
    if (mode === 'run' && !qrReduced && Math.random() < 0.5) {
      qrParts.push({ x: 285 + Math.random() * 60, y: 1006, vx: -50 - Math.random() * 60, vy: -14 - Math.random() * 30, life: 0, ttl: 0.55, size: 7 + Math.random() * 9, col: 'rgba(203,190,215,.5)', kind: 'puff', rot: 0, vr: 0 });
    }
    // sound rings when loud
    if (state.meterStep >= 5 && !qrReduced && Math.random() < 0.11) qrRings.push({ x: 430, y: pFeet - 250, r: 16, life: 0 });
    qrRings = qrRings.filter(function (r) {
      r.life += 1 / 60; r.r += 4.6;
      qx.beginPath(); qx.arc(r.x, r.y, r.r, -0.9, 0.9);
      qx.lineWidth = 6; qx.strokeStyle = 'rgba(248,113,113,' + Math.max(0, 0.75 - r.life) + ')'; qx.stroke();
      qx.beginPath(); qx.arc(r.x, r.y, r.r * 0.66, -0.9, 0.9);
      qx.strokeStyle = 'rgba(253,224,171,' + Math.max(0, 0.6 - r.life) + ')'; qx.stroke();
      return r.life < 0.8;
    });
    // whisper wisps drifting
    for (var wi = 0; wi < 5; wi++) {
      var wx = (qrRnd(wi * 11) * W + t * (14 + wi * 5)) % (W + 160) - 80;
      var wy = 240 + qrRnd(wi * 7) * 480 + Math.sin(t * 1.3 + wi * 2) * 22;
      qEll(wx, wy, 54, 13, 'rgba(216,200,235,.10)');
      qEll(wx + 30, wy + 8, 36, 9, 'rgba(216,200,235,.08)');
    }
    if (qrRnd(Math.floor(t * 2)) > 0.55) qText('shh…', 150 + qrRnd(Math.floor(t * 2) + 5) * 780, 150 + qrRnd(Math.floor(t * 2) + 9) * 200, 34, 'rgba(226,214,245,.5)', 'center', 700);
    // dust motes
    for (var dm = 0; dm < 34; dm++) {
      var dx = (qrRnd(dm * 3) * W + Math.sin(t * 0.4 + dm) * 26 + W) % W;
      var dy = (qrRnd(dm * 7) * H + t * (6 + dm % 5)) % H;
      qCirc(dx, dy, 1.8 + (dm % 3), 'rgba(240,230,255,' + (0.12 + (dm % 4) * 0.05) + ')');
    }
    // speech bubbles from noise makers
    qrBubbles = qrBubbles.filter(function (b) {
      b.life += 1 / 60;
      var by = b.y - b.life * 42, alpha = Math.max(0, 1 - b.life / 2.4);
      qx.globalAlpha = alpha;
      qRR(b.x - 162, by - 34, 324, 62, 20); qx.fillStyle = 'rgba(255,255,255,.94)'; qx.fill();
      qPoly([[b.x - 14, by + 26], [b.x + 16, by + 26], [b.x - 2, by + 52]], 'rgba(255,255,255,.94)');
      qText(b.text, b.x, by - 2, 26, '#4a1030');
      qx.globalAlpha = 1;
      return b.life < 2.4;
    });
    // particles
    qrParts = qrParts.filter(function (p) {
      p.life += 1 / 60; p.x += p.vx / 60; p.y += p.vy / 60; p.vy += (p.kind === 'puff' ? -26 : 300) / 60; p.rot += p.vr / 60;
      var a = Math.max(0, 1 - p.life / p.ttl);
      qx.save(); qx.globalAlpha = a; qx.translate(p.x, p.y); qx.rotate(p.rot);
      if (p.kind === 'heart') {
        qx.beginPath(); qx.moveTo(0, p.size * 0.8);
        qx.bezierCurveTo(-p.size * 1.5, -p.size * 0.4, -p.size * 0.4, -p.size * 1.3, 0, -p.size * 0.4);
        qx.bezierCurveTo(p.size * 0.4, -p.size * 1.3, p.size * 1.5, -p.size * 0.4, 0, p.size * 0.8);
        qx.fillStyle = p.col; qx.fill();
      } else if (p.kind === 'note') {
        qText('♪', 0, 0, p.size * 2.6, p.col);
      } else if (p.kind === 'star') {
        qx.beginPath();
        for (var sp3 = 0; sp3 < 8; sp3++) { var aa = sp3 / 8 * 6.2832, rad = sp3 % 2 ? p.size * 0.45 : p.size * 1.25; qx.lineTo(Math.cos(aa) * rad, Math.sin(aa) * rad); }
        qx.closePath(); qx.fillStyle = p.col; qx.fill();
      } else { qCirc(0, 0, p.size * (p.kind === 'puff' ? 1 + p.life : 0.6), p.col); }
      qx.restore();
      return p.life < p.ttl;
    });
    // danger vignette + heartbeat pulse
    var vg = qx.createRadialGradient(540, 520, 300, 540, 520, 860);
    var pulse = 0.5 + 0.5 * Math.sin(t * (3 + menace * 6));
    vg.addColorStop(0, 'rgba(120,0,10,0)');
    vg.addColorStop(1, 'rgba(150,8,20,' + (closeness * closeness * (0.42 + pulse * 0.3)) + ')');
    qx.fillStyle = vg; qx.fillRect(0, 0, W, H);
    if (state.meterStep >= SETTINGS.meterSteps) {
      qx.strokeStyle = 'rgba(239,68,68,' + (0.55 + pulse * 0.45) + ')'; qx.lineWidth = 16;
      qRR(10, 10, W - 20, H - 20, 30); qx.stroke();
      qText('📢 MEGALOUD — SHE SPRINTS!', 540, 62, 44, '#fecaca');
    } else if (closeness > 0.72 && state.phase === 'running') {
      qText('⚠ SHE IS RIGHT BEHIND YOU', 540, 62, 40, 'rgba(254,202,202,' + (0.65 + pulse * 0.35) + ')');
    }
    // --- reaction detection (state deltas only)
    if (state.totalGifts !== qrSeen.gifts) {
      qrSeen.gifts = state.totalGifts;
      qrBurst(575, 420, 30, ['#fbbf24', '#ef4444', '#fff7ed', '#f472b6'], 'star', 1.5);
      qrRings.push({ x: 540, y: 520, r: 30, life: 0 });
    }
    if (state.totalLikes !== qrSeen.likes) {
      qrSeen.likes = state.totalLikes;
      qrBurst(430, 720, 14, ['#f472b6', '#fb7185', '#fda4af'], 'heart', 0.9);
    }
    var makerCount = Object.keys(state.noiseMakers).length;
    if (makerCount !== qrSeen.makers) {
      qrSeen.makers = makerCount;
      var names = Object.keys(state.noiseMakers);
      if (names.length) qrBubbles = [{ x: 340 + Math.random() * 400, y: 252, text: '🔊 ' + names[names.length - 1] + ' made noise!', life: 0 }];
    }
    var cueTxt = cueEl.textContent || '';
    if (cueTxt !== qrSeen.cue) {
      qrSeen.cue = cueTxt;
      if (cueEl.dataset.state === 'clear') qrBurst(700, 880, 22, ['#86efac', '#fde68a', '#ffffff'], 'star', 1.1);
      if (cueEl.dataset.state === 'hit') qrBurst(560, 860, 30, ['#ef4444', '#f59e0b', '#9ca3af'], 'dot', 1.4);
    }
    // floating horror text + hit flash (top layer)
    qrFloaters = qrFloaters.filter(function (f) { return qrWallNow - f.at < 1500; });
    qrFloaters.forEach(function (f) {
      var age = (qrWallNow - f.at) / 1500;
      var pop = age < 0.16 ? 0.6 + age / 0.16 * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      qx.save(); qx.translate(f.x, f.y - age * 104); qx.scale(pop, pop);
      qx.globalAlpha = age > 0.72 ? 1 - (age - 0.72) / 0.28 : 1;
      qx.font = '900 ' + f.size + 'px system-ui, sans-serif'; qx.textAlign = 'center';
      qx.lineWidth = 9; qx.strokeStyle = 'rgba(10,2,8,.9)'; qx.strokeText(f.text, 0, 0);
      qx.fillStyle = f.color; qx.fillText(f.text, 0, 0); qx.restore();
    });
    qx.restore();
    if (qrWallNow < qrFlashUntil && !qrReduced) {
      qx.fillStyle = 'rgba(220,38,38,' + Math.min(0.3, 0.30 * (qrFlashUntil - qrWallNow) / 400) + ')';
      qx.fillRect(0, 0, W, H);
    }
    if (state.phase !== qrSeen.phase) {
      qrSeen.phase = state.phase;
      if (state.phase === 'won') qrBurst(540, 420, 70, ['#fbbf24', '#86efac', '#f472b6', '#7dd3fc'], 'star', 1.8);
    }
  }
  if (qx) {
    var qrLastFrame = 0;
    var qrLoop = function (now) { if (now - qrLastFrame >= 33) { qrLastFrame = now; try { qrDraw(now); } catch (e) { /* art must never break the game */ } } requestAnimationFrame(qrLoop); };
    requestAnimationFrame(qrLoop);
  }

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
