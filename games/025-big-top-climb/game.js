/* Big Top Climb — first-person circus parkour. Chat stops the music, the Hush Clown comes. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '025-big-top-climb',
    livesPerRun: 3,               // lives per run; falling costs one, restart from last drum
    clownCountdownMs: 8000,       // clown countdown once music stops (~8s)
    countdownShortenMs: 1000,     // each completed run shortens the countdown by this much
    minCountdownMs: 4000,         // countdown never goes below this
    musicStopMinCoins: 100,       // a gift of >= this many coins stops the music (medium+ by default)
    musicStopGlobalCooldownMs: 20000, // suggested global default 20s between music stops
    musicStopPerUserCooldownMs: 60000, // one user cannot chain stops
    musicMeterTarget: 50,         // likes needed (batched) to restart the band while music is stopped
    likeMeterValue: 1,            // each like adds this much to the music meter
    musicKeyword: 'music',        // comment keyword that counts toward the music meter
    commentCountsTowardMeter: true,
    commentMeterValue: 5,         // each matching comment adds this much to the meter
    followMeterValue: 5,          // a follow adds this many beats to the music meter
    banishBonusMs: 5000,          // a large gift while music is stopped also extends the next stop cooldown
    baseDrums: 12,                // drums in the first run's course
    drumsGrowthPerRun: 2,         // each completed run adds this many drums
    slipChanceStopped: 0.25,      // jump while music is stopped: chance of slipping off
    musicTrack: 'circus-march',   // WebAudio synth track selection ('circus-march' only for now)
    clownScareIntensity: 'full'   // 'full' or 'mild' (mild = clown walks, no giggle/sting)
  };

  // ------------------------------------------------------------ state
  var state = {
    lives: SETTINGS.livesPerRun,
    drumIndex: 0,                 // drums reached (0 = start platform)
    drumsTotal: SETTINGS.baseDrums,
    runsCompleted: 0,
    musicPlaying: true,
    clownActive: false,
    clownRemainingMs: 0,
    clownCountdownMs: SETTINGS.clownCountdownMs,
    stopper: null,
    musicMeter: 0,
    totalLikes: 0,
    totalGifts: 0,
    musicStops: 0,
    musicRestarts: 0,
    falls: 0,
    lastStopAt: 0,
    banishedUntil: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    if (state.musicPlaying) {
      state.musicMeter = Math.min(SETTINGS.musicMeterTarget, state.musicMeter + batch * SETTINGS.likeMeterValue * 0.2);
    } else {
      state.musicMeter += batch * SETTINGS.likeMeterValue;
      feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — music meter ' + Math.floor(state.musicMeter) + '/' + SETTINGS.musicMeterTarget });
      if (state.musicMeter >= SETTINGS.musicMeterTarget) restartMusic('the crowd liked the band back!');
    }
    render();
    save();
  });

  var stageEl = document.getElementById('stage');
  var livesEl = document.getElementById('bt-lives');
  var drumsEl = document.getElementById('bt-drums');
  var musicEl = document.getElementById('bt-music');
  var runEl = document.getElementById('bt-run');
  var clownBarEl = document.getElementById('bt-clown-bar');
  var clownFillEl = document.getElementById('bt-clown-fill');
  var stopperEl = document.getElementById('bt-stopper');
  var clownEl = document.getElementById('bt-clown');
  var drumsRowEl = document.getElementById('bt-drums-row');
  var playerEl = document.getElementById('bt-player');
  var statusEl = document.getElementById('bt-status');
  var meterFillEl = document.getElementById('bt-meter-fill');
  var overlayEl = document.getElementById('bt-overlay');
  document.getElementById('bt-feed').appendChild(feed.root);

  // ------------------------------------------------------------ audio (WebAudio synth, no files)
  var audioCtx = null;
  function ac() {
    if (!audioCtx) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      } catch (e) { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    return audioCtx;
  }
  function note(freq, durMs, type, gain, whenMs, slideTo) {
    try {
      var ctx = ac();
      if (!ctx || TikLive.audio.isMuted()) return;
      var t0 = ctx.currentTime + (whenMs || 0) / 1000;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + durMs / 1000);
      g.gain.setValueAtTime(gain || 0.05, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + durMs / 1000);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) { /* audio never breaks the game */ }
  }
  // Circus-march phrase, looped while the band plays.
  var MELODY = [523, 659, 784, 659, 880, 784, 659, 523, 587, 659, 784, 880, 784, 659, 587, 523];
  var melodyStep = 0;
  var melodyTimer = null;
  function startBand() {
    stopBand();
    melodyTimer = setInterval(function () {
      if (!state.musicPlaying || !TikLive.isConnected()) return;
      var f = MELODY[melodyStep % MELODY.length];
      melodyStep++;
      note(f, 220, 'square', 0.03);
      note(f / 2, 220, 'triangle', 0.04);
      if (melodyStep % 4 === 0) note(131, 300, 'sine', 0.06); // oom-pah bass
    }, 240);
  }
  function stopBand() { if (melodyTimer) { clearInterval(melodyTimer); melodyTimer = null; } }
  function sting() {
    if (SETTINGS.clownScareIntensity === 'mild') return;
    note(220, 500, 'sawtooth', 0.07, 0, 110);
    note(233, 500, 'sawtooth', 0.07, 0, 116);
  }
  function giggle() {
    if (SETTINGS.clownScareIntensity === 'mild') return;
    [880, 1047, 880, 1175].forEach(function (f, i) { note(f, 120, 'sine', 0.05, i * 140); });
  }
  function boing() { note(180, 220, 'sine', 0.09, 0, 520); }

  // ------------------------------------------------------------ rendering
  function render() {
    livesEl.textContent = '❤️'.repeat(Math.max(0, state.lives)) + '🖤'.repeat(Math.max(0, SETTINGS.livesPerRun - state.lives));
    var remaining = Math.max(0, state.drumsTotal - state.drumIndex);
    drumsEl.textContent = '🥁 ' + remaining + ' drum' + (remaining === 1 ? '' : 's') + ' to go';
    musicEl.textContent = state.musicPlaying ? '🎵 MUSIC PLAYING' : '🔇 MUSIC STOPPED';
    musicEl.classList.toggle('stopped', !state.musicPlaying);
    runEl.textContent = 'Run ' + (state.runsCompleted + 1) + ' • ' + state.runsCompleted + ' cleared';
    stageEl.classList.toggle('music-stopped', !state.musicPlaying);
    clownBarEl.classList.toggle('hidden', !state.clownActive);
    if (state.clownActive) {
      stopperEl.textContent = state.stopper ? state.stopper.name : '';
      clownFillEl.style.width = Math.max(0, (state.clownRemainingMs / state.clownCountdownMs) * 100) + '%';
      clownEl.classList.remove('hidden');
      // Clown descends from the top of the frame as the countdown runs out.
      var progress = 1 - state.clownRemainingMs / state.clownCountdownMs;
      clownEl.style.top = (8 + progress * 46) + '%';
    } else {
      clownEl.classList.add('hidden');
    }
    meterFillEl.style.width = Math.min(100, (state.musicMeter / SETTINGS.musicMeterTarget) * 100) + '%';
    renderDrums();
    playerEl.style.bottom = (150 + state.drumIndex * 0) + 'px';
    playerEl.style.left = (50 + Math.min(80, state.drumIndex * 3)) + '%';
  }
  function renderDrums() {
    var html = '';
    for (var i = 0; i < state.drumsTotal; i++) {
      var cls = 'bt-drum' + (i < state.drumIndex ? ' reached' : '') + (i === state.drumIndex ? ' current' : '');
      var h = 90 + ((i * 37) % 70);
      html += '<div class="' + cls + '" style="height:' + h + 'px"><span>🥁</span></div>';
    }
    drumsRowEl.innerHTML = html;
  }
  function showOverlay(emoji, title, sub, ms) {
    document.getElementById('bt-overlay-emoji').textContent = emoji;
    document.getElementById('bt-overlay-title').textContent = title;
    document.getElementById('bt-overlay-sub').textContent = sub;
    overlayEl.classList.remove('hidden');
    setTimeout(function () { overlayEl.classList.add('hidden'); }, ms || 4000);
  }
  function save() {
    store.save({
      lives: state.lives, drumIndex: state.drumIndex, drumsTotal: state.drumsTotal,
      runsCompleted: state.runsCompleted, musicPlaying: state.musicPlaying
    });
  }

  // ------------------------------------------------------------ music stop / restart
  function stopMusic(viewer) {
    if (!state.musicPlaying) return false;
    var now = Date.now();
    if (now < state.banishedUntil) {
      feed.push({ viewer: viewer, text: 'tried to stop the music — the clown is still banished!' });
      return false;
    }
    if (now - state.lastStopAt < SETTINGS.musicStopGlobalCooldownMs) {
      feed.push({ viewer: viewer, text: 'tried to stop the music — too soon, the band is safe for now.' });
      return false;
    }
    if (!cooldowns.check('stop:' + viewer.name, SETTINGS.musicStopPerUserCooldownMs)) {
      feed.push({ viewer: viewer, text: 'already stopped the music once — one stop per viewer per minute.' });
      return false;
    }
    state.musicPlaying = false;
    state.clownActive = true;
    state.clownCountdownMs = Math.max(SETTINGS.minCountdownMs,
      SETTINGS.clownCountdownMs - state.runsCompleted * SETTINGS.countdownShortenMs);
    state.clownRemainingMs = state.clownCountdownMs;
    state.stopper = viewer;
    state.musicMeter = 0;
    state.musicStops++;
    state.lastStopAt = now;
    stopBand();
    sting();
    setTimeout(giggle, 600);
    statusEl.textContent = '🤡 ' + viewer.name + ' stopped the music! The Hush Clown is coming…';
    feed.push({ viewer: viewer, text: '🤡 STOPPED THE MUSIC — the Hush Clown has been summoned!' });
    render();
    save();
    return true;
  }
  function restartMusic(reason) {
    if (state.musicPlaying) return;
    state.musicPlaying = true;
    state.clownActive = false;
    state.clownRemainingMs = 0;
    state.musicMeter = 0;
    state.musicRestarts++;
    startBand();
    TikLive.audio.fanfare();
    statusEl.textContent = '🎵 The band plays on! (' + reason + ')';
    feed.push({ viewer: null, text: '🎵 Music restarted — ' + reason });
    render();
    save();
  }
  function clownCatchesPlayer() {
    state.clownActive = false;
    state.musicPlaying = true; // band resumes after the clown strikes
    startBand();
    loseLife('The Hush Clown reached you and pushed you off the drum!');
  }
  function loseLife(reason) {
    state.lives--;
    state.falls++;
    state.drumIndex = Math.max(0, state.drumIndex - 1); // restart from last drum
    TikLive.audio.sad();
    statusEl.textContent = '💥 ' + reason + ' Lives left: ' + state.lives;
    feed.push({ viewer: null, text: '💥 ' + reason + ' (' + state.lives + ' lives left)' });
    if (state.lives <= 0) {
      showOverlay('🤡', 'RUN OVER', 'The clown wins this run. The drums reset — go again!', 4500);
      state.lives = SETTINGS.livesPerRun;
      state.drumIndex = 0;
      state.runsCompleted = 0;
      state.drumsTotal = SETTINGS.baseDrums;
      state.clownCountdownMs = SETTINGS.clownCountdownMs;
      statusEl.textContent = 'New run — the band is playing. Jump!';
    }
    render();
    save();
  }
  function jump() {
    if (!TikLive.isConnected()) return;
    if (state.drumIndex >= state.drumsTotal) return;
    if (!state.musicPlaying && Math.random() < SETTINGS.slipChanceStopped) {
      loseLife('You slipped on a silent drum!');
      return;
    }
    state.drumIndex++;
    boing();
    playerEl.classList.remove('jumping');
    void playerEl.offsetWidth; // restart the jump animation
    playerEl.classList.add('jumping');
    if (state.drumIndex >= state.drumsTotal) {
      state.runsCompleted++;
      state.drumsTotal = SETTINGS.baseDrums + state.runsCompleted * SETTINGS.drumsGrowthPerRun;
      state.clownCountdownMs = Math.max(SETTINGS.minCountdownMs,
        SETTINGS.clownCountdownMs - state.runsCompleted * SETTINGS.countdownShortenMs);
      state.drumIndex = 0;
      TikLive.audio.fanfare();
      showOverlay('🚪🎉', 'EXIT REACHED!', 'Run ' + state.runsCompleted + ' cleared! Next course: ' +
        state.drumsTotal + ' drums, clown countdown ' + Math.round(state.clownCountdownMs / 1000) + 's.', 4500);
      statusEl.textContent = '🎉 Exit reached! Next run is longer — the band plays on.';
      feed.push({ viewer: null, text: '🚪 EXIT REACHED — run ' + state.runsCompleted + ' cleared! Course grows to ' + state.drumsTotal + ' drums.' });
    } else {
      statusEl.textContent = '🥁 Drum ' + state.drumIndex + ' of ' + state.drumsTotal + ' — keep jumping!';
    }
    render();
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    if (!state.musicPlaying) {
      // Any gift while the music is stopped restarts it; larger gifts banish the clown longer.
      if (ev.tier === 'large') state.banishedUntil = Date.now() + SETTINGS.banishBonusMs + 10000;
      else if (ev.tier === 'medium') state.banishedUntil = Date.now() + SETTINGS.banishBonusMs;
      feed.push({ viewer: ev.viewer, text: '🎁 sent a gift — the band restarts!' });
      restartMusic(ev.viewer.name + ' gifted the band back');
      return;
    }
    if ((ev.coins || 0) >= SETTINGS.musicStopMinCoins) {
      stopMusic(ev.viewer);
    } else {
      state.musicMeter = Math.min(SETTINGS.musicMeterTarget, state.musicMeter + 2);
      feed.push({ viewer: ev.viewer, text: '🎁 sent a small gift — thank you! (+2 music meter)' });
      render();
    }
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('comment', function (ev) {
    var text = (ev.text || '').toLowerCase();
    if (SETTINGS.commentCountsTowardMeter && text.indexOf(SETTINGS.musicKeyword.toLowerCase()) !== -1) {
      if (!state.musicPlaying) {
        state.musicMeter += SETTINGS.commentMeterValue;
        feed.push({ viewer: ev.viewer, text: '💬 “' + ev.text + '” — +' + SETTINGS.commentMeterValue + ' to the music meter!' });
        if (state.musicMeter >= SETTINGS.musicMeterTarget) restartMusic('chat chanted the band back');
      } else {
        feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
      }
      render();
      save();
    } else {
      feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
    }
  });
  TikLive.on('follow', function (ev) {
    state.musicMeter = Math.min(SETTINGS.musicMeterTarget, state.musicMeter + SETTINGS.followMeterValue);
    feed.push({ viewer: ev.viewer, text: '🎉 new follower — +' + SETTINGS.followMeterValue + ' beats to the music meter!' });
    if (!state.musicPlaying && state.musicMeter >= SETTINGS.musicMeterTarget) restartMusic('a new follower joined the band');
    render();
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — the crowd grows!' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the big top — the band plays on! 🎪' });
  });

  // ------------------------------------------------------------ controls + loop
  document.getElementById('bt-jump-btn').addEventListener('click', jump);
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); jump(); }
  });

  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses mid-jump; resume on last safe drum
    if (state.clownActive && !state.musicPlaying) {
      state.clownRemainingMs -= 250;
      if (state.clownRemainingMs <= 0) {
        state.clownRemainingMs = 0;
        clownCatchesPlayer();
      }
      render();
    }
  }, 250);

  // ------------------------------------------------------------ canvas art (presentation only)
  // Detailed big-top scene. Reads state, never changes mechanics/scoring.
  var btCanvas = document.getElementById('bt-canvas');
  var bx = btCanvas.getContext('2d');
  var BW = btCanvas.width, BH = btCanvas.height;
  var btParts = [], btPrev = null, btJump = null, btFallAt = -9, btHushAt = -9, btCheerAt = -9;
  function brr(x, y, w, h, r) { bx.beginPath(); bx.moveTo(x + r, y); bx.arcTo(x + w, y, x + w, y + h, r); bx.arcTo(x + w, y + h, x, y + h, r); bx.arcTo(x, y + h, x, y, r); bx.arcTo(x, y, x + w, y, r); bx.closePath(); }
  function bcirc(x, y, r, c) { bx.fillStyle = c; bx.beginPath(); bx.arc(x, y, r, 0, 7); bx.fill(); }
  function bell(x, y, rx, ry, c) { bx.fillStyle = c; bx.beginPath(); bx.ellipse(x, y, rx, ry, 0, 0, 7); bx.fill(); }
  function bline(x1, y1, x2, y2, c, w) { bx.strokeStyle = c; bx.lineWidth = w || 4; bx.lineCap = 'round'; bx.beginPath(); bx.moveTo(x1, y1); bx.lineTo(x2, y2); bx.stroke(); }
  function bpoly(pts, c) { bx.fillStyle = c; bx.beginPath(); bx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) bx.lineTo(pts[i][0], pts[i][1]); bx.closePath(); bx.fill(); }
  function bstar(x, y, r, c, rot) { bx.fillStyle = c; bx.beginPath(); for (var i = 0; i < 10; i++) { var a = (rot || 0) + i * Math.PI / 5 - Math.PI / 2, rr2 = i % 2 ? r * 0.45 : r; var px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2; i ? bx.lineTo(px, py) : bx.moveTo(px, py); } bx.closePath(); bx.fill(); }
  function bheart(x, y, s, c) { bx.fillStyle = c; bx.beginPath(); bx.moveTo(x, y + s * 0.9); bx.bezierCurveTo(x - s * 1.4, y, x - s * 0.7, y - s * 1.1, x, y - s * 0.35); bx.bezierCurveTo(x + s * 0.7, y - s * 1.1, x + s * 1.4, y, x, y + s * 0.9); bx.fill(); }
  function bnote(x, y, s, c, a) { bx.save(); bx.globalAlpha = a == null ? 1 : a; bx.fillStyle = c; bx.strokeStyle = c; bx.beginPath(); bx.ellipse(x, y, s * 0.42, s * 0.3, -0.4, 0, 7); bx.fill(); bx.lineWidth = s * 0.14; bx.beginPath(); bx.moveTo(x + s * 0.38, y - s * 0.1); bx.lineTo(x + s * 0.38, y - s * 1.25); bx.quadraticCurveTo(x + s * 0.95, y - s * 1.05, x + s * 0.8, y - s * 0.55); bx.stroke(); bx.restore(); }
  function btBurst(x, y, n, kinds, cols, spd) {
    for (var i = 0; i < n && btParts.length < 340; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * (spd || 3);
      btParts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2.2, life: 1, decay: 0.008 + Math.random() * 0.014, kind: kinds[i % kinds.length], c: cols[i % cols.length], s: 7 + Math.random() * 11, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.25 });
    }
  }
  function drumPos(i) {
    var total = Math.max(2, state.drumsTotal);
    var dx = Math.min(62, 640 / (total - 1)), dy = Math.min(48, 492 / (total - 1));
    return { x: 152 + i * dx, y: 805 - i * dy };
  }
  function drawDrum(p, i, t) {
    var cur = i === state.drumIndex, done = i < state.drumIndex;
    var w = 66, h = 92, top = p.y;
    bell(p.x, top + h + 12, 44, 10, 'rgba(0,0,0,.35)');
    var g = bx.createLinearGradient(p.x - w / 2, 0, p.x + w / 2, 0);
    if (cur) { g.addColorStop(0, '#b45309'); g.addColorStop(0.5, '#fbbf24'); g.addColorStop(1, '#92400e'); }
    else if (done) { g.addColorStop(0, '#7c2d12'); g.addColorStop(0.5, '#ea580c'); g.addColorStop(1, '#7c2d12'); }
    else { g.addColorStop(0, '#7f1d2d'); g.addColorStop(0.5, i % 2 ? '#2563eb' : '#dc2626'); g.addColorStop(1, '#450a12'); }
    bx.fillStyle = g; brr(p.x - w / 2, top, w, h, 9); bx.fill();
    // rope tension zigzag + studs
    bx.strokeStyle = 'rgba(255,244,214,.85)'; bx.lineWidth = 3; bx.beginPath();
    for (var k = 0; k <= 4; k++) { var xx = p.x - w / 2 + 6 + k * (w - 12) / 4; k ? bx.lineTo(xx, top + (k % 2 ? h - 12 : 14)) : bx.moveTo(xx, top + 14); }
    bx.stroke();
    for (var s2 = 0; s2 < 5; s2++) bcirc(p.x - w / 2 + 8 + s2 * (w - 16) / 4, top + 8, 3, '#fde68a');
    // drum skin
    bell(p.x, top, w / 2 + 3, 15, cur ? '#fff7d6' : '#f5e6c8');
    bell(p.x, top, w / 2 - 8, 10, done ? '#fed7aa' : '#fffdf4');
    bx.strokeStyle = '#b45309'; bx.lineWidth = 3; bx.beginPath(); bx.ellipse(p.x, top, w / 2 + 3, 15, 0, 0, 7); bx.stroke();
    bx.fillStyle = 'rgba(120,53,15,.75)'; bx.font = '900 19px system-ui'; bx.textAlign = 'center';
    bx.fillText(String(i + 1), p.x, top + 7);
    if (cur && state.musicPlaying) { bx.save(); bx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 5); bx.strokeStyle = '#fde047'; bx.lineWidth = 5; bx.beginPath(); bx.ellipse(p.x, top, w / 2 + 13 + Math.sin(t * 5) * 4, 22, 0, 0, 7); bx.stroke(); bx.restore(); }
    if (done) bstar(p.x + 24, top - 16, 10, '#fde047', t);
  }
  function drawAcrobat(x, feetY, t, mode) {
    var bounce = mode === 'idle' ? Math.abs(Math.sin(t * 3.2)) * 7 : 0;
    var y = feetY - bounce;
    bx.save(); bx.translate(x, y); bx.scale(1.14, 1.14);
    if (mode === 'fall') bx.rotate(Math.sin(t * 14) * 0.5);
    // legs (teal leggings, gold shoes)
    var kick = mode === 'jump' ? 26 : Math.sin(t * 3.2) * 5;
    bline(-8, -62, -20 - kick * 0.4, -8, '#0f766e', 15); bline(10, -62, 22 + kick * 0.5, mode === 'jump' ? -34 : -8, '#14b8a6', 15);
    bell(-24 - kick * 0.4, -5, 13, 7, '#f59e0b'); bell(26 + kick * 0.5, mode === 'jump' ? -32 : -5, 13, 7, '#f59e0b');
    // tutu skirt
    for (var i = 0; i < 7; i++) { var a = Math.PI * (0.08 + i * 0.14); bell(Math.cos(a) * 34, -66 + Math.sin(a) * 13, 17, 10, i % 2 ? '#f472b6' : '#fbcfe8'); }
    // torso leotard with sequins
    var g = bx.createLinearGradient(0, -128, 0, -58); g.addColorStop(0, '#7c3aed'); g.addColorStop(1, '#0d9488');
    bx.fillStyle = g; bx.beginPath(); bx.moveTo(-21, -124); bx.quadraticCurveTo(0, -134, 21, -124); bx.lineTo(16, -60); bx.quadraticCurveTo(0, -52, -16, -60); bx.closePath(); bx.fill();
    bx.fillStyle = '#fbbf24'; bx.fillRect(-18, -72, 36, 9);
    for (var s3 = 0; s3 < 9; s3++) bstar(-14 + (s3 % 3) * 14, -116 + Math.floor(s3 / 3) * 15, 4.5, '#fef08a', s3);
    bcirc(0, -122, 7, '#f43f5e'); // brooch
    // arms balancing / up in jump / flailing in fall
    var wave = Math.sin(t * (mode === 'fall' ? 16 : 3.2)) * (mode === 'fall' ? 30 : 12);
    if (mode === 'jump') { bline(-18, -116, -46, -162, '#f2b183', 13); bline(18, -116, 46, -162, '#f2b183', 13); bcirc(-48, -165, 9, '#f2b183'); bcirc(48, -165, 9, '#f2b183'); }
    else { bline(-18, -116, -54, -104 + wave, '#f2b183', 13); bline(18, -116, 54, -104 - wave, '#f2b183', 13); bcirc(-57, -103 + wave, 9, '#f2b183'); bcirc(57, -103 - wave, 9, '#f2b183'); }
    bcirc(-20, -118, 11, '#7c3aed'); bcirc(20, -118, 11, '#7c3aed'); // puff sleeves
    // head
    bcirc(0, -152, 30, '#f7c59a');
    bx.fillStyle = '#3b2314'; bx.beginPath(); bx.arc(0, -160, 30, Math.PI * 1.02, Math.PI * 1.98); bx.fill(); // hair cap
    bcirc(0, -188, 15, '#3b2314'); // bun
    bpoly([[-4, -196], [-26, -210], [-22, -186]], '#f43f5e'); bpoly([[4, -196], [26, -210], [22, -186]], '#f43f5e'); bcirc(0, -196, 6, '#fbbf24'); // bow
    var blink = (t % 3.4) < 0.12;
    if (blink) { bline(-16, -152, -6, -152, '#262626', 3.5); bline(6, -152, 16, -152, '#262626', 3.5); }
    else { bcirc(-11, -152, 4.6, '#262626'); bcirc(11, -152, 4.6, '#262626'); bcirc(-9.5, -154, 1.6, '#fff'); bcirc(12.5, -154, 1.6, '#fff'); }
    var worried = mode === 'fall' || !state.musicPlaying;
    bline(-17, -164, -5, worried ? -160 : -166, '#3b2314', 3.5); bline(17, -164, 5, worried ? -160 : -166, '#3b2314', 3.5);
    bell(-19, -140, 7, 4.5, 'rgba(244,114,182,.65)'); bell(19, -140, 7, 4.5, 'rgba(244,114,182,.65)');
    bx.strokeStyle = '#9a3412'; bx.lineWidth = 3.5; bx.beginPath();
    if (worried) bx.arc(0, -128, 7, 0, 7); else bx.arc(0, -142, 11, 0.25, Math.PI - 0.25);
    bx.stroke();
    bcirc(-30, -146, 4, '#fbbf24'); bcirc(30, -146, 4, '#fbbf24');
    bx.restore();
  }
  function drawMusician(x, baseY, kind, t, phase, skin, coat) {
    var playing = state.musicPlaying;
    var bob = playing ? Math.abs(Math.sin(t * 4.4 + phase)) * 9 : 0;
    var y = baseY - bob;
    bx.save(); bx.translate(x, y);
    if (!playing) bx.rotate(Math.sin(phase) * 0.05);
    // coat body
    var g = bx.createLinearGradient(0, -118, 0, 0); g.addColorStop(0, coat); g.addColorStop(1, 'rgba(0,0,0,.45)');
    bx.fillStyle = g; bx.beginPath(); bx.moveTo(-34, 0); bx.lineTo(-27, -104); bx.quadraticCurveTo(0, -118, 27, -104); bx.lineTo(34, 0); bx.closePath(); bx.fill();
    bx.fillStyle = '#f8fafc'; bpoly([[-11, -108], [11, -108], [0, -58]], '#f8fafc');
    for (var i = 0; i < 3; i++) bcirc(0, -52 + i * 20, 4.5, '#fbbf24');
    bell(-30, -104, 13, 7, '#fbbf24'); bell(30, -104, 13, 7, '#fbbf24'); // epaulettes
    bx.fillStyle = 'rgba(0,0,0,.35)'; bx.fillRect(-34, -16, 68, 16);
    // head + shako hat
    bcirc(0, -136, 27, skin);
    bx.fillStyle = '#1f2937'; brr(-24, -188, 48, 42, 8); bx.fill();
    bx.fillStyle = '#fbbf24'; bx.fillRect(-24, -152, 48, 7); bcirc(0, -168, 8, '#fbbf24'); bstar(0, -168, 6, '#b45309', 0);
    bell(0, -196, 9, 16, kind % 2 ? '#38bdf8' : '#f43f5e'); // plume
    var blink = ((t + phase) % 3.9) < 0.12;
    if (!playing) { bcirc(-10, -138, 5.5, '#fff'); bcirc(10, -138, 5.5, '#fff'); bcirc(-10, -141, 2.6, '#111'); bcirc(10, -141, 2.6, '#111'); }
    else if (blink) { bline(-15, -138, -5, -138, '#262626', 3); bline(5, -138, 15, -138, '#262626', 3); }
    else { bcirc(-10, -138, 4, '#262626'); bcirc(10, -138, 4, '#262626'); }
    bell(-17, -126, 6.5, 4, 'rgba(244,114,182,.55)'); bell(17, -126, 6.5, 4, 'rgba(244,114,182,.55)');
    if (kind === 1 || kind === 3) { bx.strokeStyle = '#374151'; bx.lineWidth = 6; bx.beginPath(); bx.arc(0, -122, 13, 0.35, Math.PI - 0.35); bx.stroke(); } // moustache
    // instruments + arms
    if (kind === 0) { // trumpet
      bline(-24, -92, 6, -122, coat, 14); bline(24, -92, 34, -118, coat, 14);
      bline(2, -126, 62, -126, '#f59e0b', 9); bline(10, -114, 56, -114, '#d97706', 6);
      bpoly([[60, -142], [60, -110], [88, -100], [88, -152]], '#fbbf24'); bell(88, -126, 7, 27, '#fde68a');
      for (var v = 0; v < 3; v++) bx.fillStyle = '#b45309', bx.fillRect(22 + v * 13, -140, 7, 15);
      bcirc(8, -124, 8, skin); bcirc(36, -117, 8, skin);
    } else if (kind === 1) { // trombone, slide pumps
      var slide = playing ? Math.sin(t * 4.4 + phase) * 16 : 0;
      bline(-24, -92, 4, -120, coat, 14); bline(24, -92, 52 + slide, -104, coat, 14);
      bline(0, -124, 74 + slide, -124, '#f59e0b', 8); bline(0, -108, 74 + slide, -108, '#d97706', 6);
      bpoly([[-2, -142], [-2, -106], [-30, -96], [-30, -152]], '#fbbf24'); bell(-30, -124, 7, 29, '#fde68a');
      bcirc(6, -122, 8, skin); bcirc(54 + slide, -104, 8, skin);
    } else if (kind === 2) { // saxophone
      bline(-24, -92, -6, -70, coat, 14); bline(24, -92, 22, -58, coat, 14);
      bx.strokeStyle = '#f59e0b'; bx.lineWidth = 13; bx.beginPath(); bx.moveTo(4, -122); bx.quadraticCurveTo(34, -92, 26, -48); bx.quadraticCurveTo(20, -22, 44, -26); bx.stroke();
      bpoly([[40, -44], [66, -30], [52, -8], [34, -18]], '#fbbf24');
      for (var k2 = 0; k2 < 4; k2++) bcirc(27 - k2 * 2, -84 + k2 * 15, 4, '#fff7d6');
      bcirc(-6, -70, 8, skin); bcirc(22, -58, 8, skin);
    } else { // snare drum + sticks
      bline(-24, -92, -34, -62, coat, 14); bline(24, -92, 34, -62, coat, 14);
      var hit = playing ? Math.abs(Math.sin(t * 8.8 + phase)) * 22 : 0;
      bline(-34, -62, -16, -84 + hit, '#d6a05a', 5); bline(34, -62, 16, -84 + (22 - hit), '#d6a05a', 5);
      bx.fillStyle = '#dc2626'; brr(-42, -58, 84, 46, 8); bx.fill();
      bx.strokeStyle = '#fff7d6'; bx.lineWidth = 3; bx.beginPath(); for (var z = 0; z <= 4; z++) { var zx = -36 + z * 18; z ? bx.lineTo(zx, -18 - (z % 2) * 30) : bx.moveTo(zx, -48); } bx.stroke();
      bell(0, -58, 44, 12, '#fffdf4'); bx.strokeStyle = '#b45309'; bx.lineWidth = 3; bx.beginPath(); bx.ellipse(0, -58, 44, 12, 0, 0, 7); bx.stroke();
      bcirc(-34, -62, 8, skin); bcirc(34, -62, 8, skin);
    }
    bx.restore();
  }
  function drawClown(x, y, s, t, peek) {
    bx.save(); bx.translate(x, y); bx.scale(s, s);
    var sway = Math.sin(t * 2.1) * 0.06; bx.rotate(sway);
    if (!peek) {
      // long reaching arms, white gloves
      var reach = Math.sin(t * 3.4) * 14;
      bline(-38, 62, -96, 150 + reach, '#4b5563', 24); bline(38, 62, 96, 150 - reach, '#6b7280', 24);
      bcirc(-100, 158 + reach, 19, '#f8fafc'); bcirc(100, 158 - reach, 19, '#f8fafc');
      for (var f = -1; f <= 1; f++) { bline(-100 + f * 11, 168 + reach, -104 + f * 15, 192 + reach, '#f8fafc', 7); bline(100 + f * 11, 168 - reach, 104 + f * 15, 192 - reach, '#f8fafc', 7); }
      // patched suit
      var g = bx.createLinearGradient(0, 40, 0, 190); g.addColorStop(0, '#374151'); g.addColorStop(1, '#111827');
      bx.fillStyle = g; bx.beginPath(); bx.moveTo(-46, 190); bx.lineTo(-38, 58); bx.quadraticCurveTo(0, 42, 38, 58); bx.lineTo(46, 190); bx.closePath(); bx.fill();
      bx.fillStyle = '#7f1d1d'; bx.fillRect(-34, 118, 30, 30); bx.fillStyle = '#365314'; bx.fillRect(8, 140, 28, 28);
      bx.strokeStyle = 'rgba(255,255,255,.5)'; bx.lineWidth = 2; bx.setLineDash([5, 5]); bx.strokeRect(-34, 118, 30, 30); bx.strokeRect(8, 140, 28, 28); bx.setLineDash([]);
      bcirc(0, 84, 9, '#991b1b'); bcirc(0, 112, 9, '#991b1b'); bcirc(0, 140, 9, '#991b1b');
      // ruff collar
      for (var i = 0; i < 9; i++) { var a = Math.PI * (i / 8); bell(Math.cos(a) * 52, 48 - Math.sin(a) * 20, 17, 13, i % 2 ? '#e5e7eb' : '#9ca3af'); }
    }
    // head: white face, hollow eyes, painted grin
    bell(0, 0, 52, 58, '#f8fafc');
    bcirc(-54, -18, 20, '#991b1b'); bcirc(54, -18, 20, '#991b1b'); bcirc(-48, -42, 15, '#7f1d1d'); bcirc(48, -42, 15, '#7f1d1d'); // hair tufts
    bx.fillStyle = '#111827'; brr(-20, -96, 40, 42, 6); bx.fill(); bx.fillRect(-34, -58, 68, 9); // tiny hat
    bstar(0, -76, 9, '#6b7280', t * 0.5);
    bell(-20, -12, 11, 15, '#111827'); bell(20, -12, 11, 15, '#111827');
    bcirc(-20, -8, 3, '#f8fafc'); bcirc(20, -8, 3, '#f8fafc');
    bline(-32, -36, -8, -27, '#111827', 6); bline(32, -36, 8, -27, '#111827', 6);
    bline(-20, 4, -24, 30, '#2563eb', 5); bline(20, 4, 24, 30, '#2563eb', 5); // tear streaks
    bcirc(0, 8, 14, '#dc2626'); bcirc(-5, 3, 4.5, 'rgba(255,255,255,.75)');
    bx.strokeStyle = '#991b1b'; bx.lineWidth = 7; bx.beginPath(); bx.arc(0, 16, 34, 0.3, Math.PI - 0.3); bx.stroke();
    bx.fillStyle = '#fff'; for (var th = 0; th < 5; th++) bx.fillRect(-24 + th * 11, 38 - Math.abs(th - 2) * -3, 8, 11);
    bell(-38, 20, 10, 7, 'rgba(220,38,38,.4)'); bell(38, 20, 10, 7, 'rgba(220,38,38,.4)');
    bx.restore();
  }
  function drawExit(t) {
    var x = 902, y = 268;
    var glow = state.musicPlaying ? 0.55 + 0.3 * Math.sin(t * 3) : 0.15;
    var g = bx.createRadialGradient(x, y, 10, x, y, 170); g.addColorStop(0, 'rgba(253,224,71,' + glow + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
    bx.fillStyle = g; bx.fillRect(x - 180, y - 190, 360, 380);
    bx.fillStyle = '#78350f'; brr(x - 62, y - 108, 124, 216, 14); bx.fill();
    var dg = bx.createLinearGradient(x - 48, 0, x + 48, 0); dg.addColorStop(0, '#fef9c3'); dg.addColorStop(0.5, '#fde047'); dg.addColorStop(1, '#f59e0b');
    bx.fillStyle = dg; brr(x - 48, y - 94, 96, 202, 10); bx.fill();
    bx.fillStyle = 'rgba(255,255,255,.75)'; bx.fillRect(x - 4, y - 94, 8, 202);
    for (var i = 0; i < 4; i++) { bcirc(x - 56, y - 84 + i * 56, 6, i % 2 ? '#f43f5e' : '#38bdf8'); bcirc(x + 56, y - 84 + i * 56, 6, i % 2 ? '#38bdf8' : '#f43f5e'); }
    bx.fillStyle = '#451a03'; brr(x - 58, y - 152, 116, 44, 12); bx.fill();
    bx.strokeStyle = '#fbbf24'; bx.lineWidth = 3; brr(x - 58, y - 152, 116, 44, 12); bx.stroke();
    bx.fillStyle = '#fef08a'; bx.font = '900 31px system-ui'; bx.textAlign = 'center'; bx.fillText('EXIT', x, y - 120);
    bstar(x, y - 178, 17, '#fde047', t * 1.4);
    bx.fillStyle = '#92400e'; brr(x - 78, y + 108, 156, 20, 8); bx.fill(); // platform
    bline(x - 60, y + 128, x - 78, y + 210, '#78350f', 9); bline(x + 60, y + 128, x + 78, y + 210, '#78350f', 9);
  }
  function btFrame(nowMs) {
    var t = nowMs / 1000;
    // --- event reactions from state transitions (presentation only)
    var snap = { drum: state.drumIndex, lives: state.lives, music: state.musicPlaying, gifts: state.totalGifts, likes: state.totalLikes, runs: state.runsCompleted, clown: state.clownActive };
    if (btPrev) {
      if (snap.drum > btPrev.drum) { btJump = { from: btPrev.drum, to: snap.drum, at: t }; var lp = drumPos(snap.drum); btBurst(lp.x, lp.y - 6, 16, ['star', 'confetti'], ['#fde047', '#f472b6', '#38bdf8'], 2.6); }
      if (snap.runs > btPrev.runs) btBurst(850, 300, 90, ['confetti', 'star', 'heart'], ['#fde047', '#f472b6', '#38bdf8', '#4ade80'], 5);
      if (snap.lives < btPrev.lives) { btFallAt = t; var fp = drumPos(state.drumIndex); btBurst(fp.x, fp.y - 130, 22, ['star'], ['#fde047', '#f8fafc'], 3.4); }
      if (!snap.music && btPrev.music) { btHushAt = t; btBurst(516, 260, 34, ['dust'], ['#9ca3af', '#e5e7eb'], 3); }
      if (snap.music && !btPrev.music) { btCheerAt = t; btBurst(516, 760, 70, ['note', 'confetti', 'heart'], ['#fde047', '#f472b6', '#38bdf8', '#4ade80'], 4.6); }
      if (snap.gifts > btPrev.gifts && snap.music) btBurst(516, 880, 18, ['heart', 'star'], ['#f472b6', '#fde047'], 3);
      if (snap.likes > btPrev.likes && Math.random() < 0.7) btBurst(180 + Math.random() * 680, 930, 5, ['note', 'heart'], ['#fde68a', '#f9a8d4'], 1.8);
    }
    btPrev = snap;
    // ambient notes / confetti
    if (state.musicPlaying && Math.random() < 0.16) btParts.push({ x: 120 + Math.random() * 790, y: 940, vx: (Math.random() - 0.5) * 0.7, vy: -1.1 - Math.random(), life: 1, decay: 0.006, kind: 'note', c: ['#fde68a', '#f9a8d4', '#7dd3fc'][Math.floor(Math.random() * 3)], s: 13 + Math.random() * 9, rot: 0, vr: 0 });
    if (state.musicPlaying && Math.random() < 0.1) btParts.push({ x: Math.random() * BW, y: -12, vx: (Math.random() - 0.5) * 0.8, vy: 1 + Math.random() * 1.4, life: 1, decay: 0.0035, kind: 'confetti', c: ['#f43f5e', '#f59e0b', '#38bdf8', '#4ade80', '#a78bfa'][Math.floor(Math.random() * 5)], s: 7 + Math.random() * 7, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.2 });

    // --- tent interior: radial stripes
    bx.fillStyle = '#5b1220'; bx.fillRect(0, 0, BW, BH);
    for (var i = 0; i < 24; i++) {
      var a1 = Math.PI * i / 24, a2 = Math.PI * (i + 1) / 24;
      bx.fillStyle = i % 2 ? 'rgba(255,237,213,.14)' : 'rgba(190,24,60,.34)';
      bx.beginPath(); bx.moveTo(516, -140); bx.lineTo(516 + Math.cos(a1) * 1250, -140 + Math.sin(a1) * 1250); bx.lineTo(516 + Math.cos(a2) * 1250, -140 + Math.sin(a2) * 1250); bx.closePath(); bx.fill();
    }
    var vg = bx.createRadialGradient(516, 480, 180, 516, 560, 860); vg.addColorStop(0, 'rgba(255,214,140,.20)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
    bx.fillStyle = vg; bx.fillRect(0, 0, BW, BH);
    // spotlights
    if (state.musicPlaying) for (var sp = 0; sp < 3; sp++) {
      var sx = 190 + sp * 326, sway2 = Math.sin(t * 0.9 + sp * 2.1) * 130;
      var sg = bx.createLinearGradient(sx, 0, sx + sway2, 900); sg.addColorStop(0, 'rgba(255,240,180,.34)'); sg.addColorStop(1, 'rgba(255,240,180,0)');
      bx.fillStyle = sg; bpoly([[sx - 26, 0], [sx + 26, 0], [sx + sway2 + 150, 900], [sx + sway2 - 150, 900]], sg);
      bell(sx + sway2, 905, 150, 26, 'rgba(255,240,180,.13)');
    }
    // sawdust ring floor
    bell(516, 928, 520, 108, '#8a5a2b'); bell(516, 922, 500, 98, '#c98d4b'); bell(516, 918, 430, 80, '#e0aa63');
    bx.strokeStyle = 'rgba(255,247,214,.8)'; bx.lineWidth = 6; bx.beginPath(); bx.ellipse(516, 920, 468, 88, 0, 0, 7); bx.stroke();
    bx.strokeStyle = 'rgba(185,28,28,.65)'; bx.lineWidth = 5; bx.beginPath(); bx.ellipse(516, 920, 380, 68, 0, 0, 7); bx.stroke();
    for (var cf = 0; cf < 46; cf++) { var cxp = (cf * 197) % 980 + 26, cyp = 872 + (cf * 61) % 96; bx.save(); bx.translate(cxp, cyp); bx.rotate(cf); bx.fillStyle = ['#f43f5e', '#38bdf8', '#f59e0b', '#4ade80'][cf % 4]; bx.globalAlpha = 0.75; bx.fillRect(-6, -2.5, 12, 5); bx.restore(); }
    // bunting strings
    for (var bs = 0; bs < 2; bs++) {
      var y0 = 118 + bs * 74;
      bx.strokeStyle = 'rgba(255,244,214,.75)'; bx.lineWidth = 3; bx.beginPath(); bx.moveTo(-10, y0);
      bx.quadraticCurveTo(516, y0 + 96, BW + 10, y0); bx.stroke();
      for (var bf = 0; bf < 13; bf++) {
        var u = (bf + 0.5) / 13, fx = -10 + u * (BW + 20), fy = y0 + 2 * u * (1 - u) * 96 + 4;
        bpoly([[fx - 24, fy], [fx + 24, fy], [fx, fy + 46]], ['#dc2626', '#f59e0b', '#0ea5e9', '#22c55e', '#a855f7'][(bf + bs) % 5]);
      }
    }
    // trapeze artist upper-left (depth)
    var swing = Math.sin(t * 1.15) * 0.42, px2 = 215, py2 = 86, rl = 252;
    var tx = px2 + Math.sin(swing) * rl, ty = py2 + Math.cos(swing) * rl;
    bline(px2 - 34, py2, tx - 30, ty, 'rgba(255,244,214,.85)', 4); bline(px2 + 34, py2, tx + 30, ty, 'rgba(255,244,214,.85)', 4);
    bline(tx - 42, ty, tx + 42, ty, '#fbbf24', 8);
    bx.save(); bx.translate(tx, ty); bx.rotate(swing * 0.7);
    bline(-24, 2, -14, 52, '#8d5524', 12); bline(24, 2, 14, 52, '#8d5524', 12); // arms to bar
    bx.fillStyle = '#dc2626'; bx.beginPath(); bx.moveTo(-19, 48); bx.lineTo(19, 48); bx.lineTo(14, 104); bx.lineTo(-14, 104); bx.closePath(); bx.fill();
    bstar(0, 76, 10, '#fde047', 0);
    bline(-9, 104, -30, 158, '#8d5524', 13); bline(9, 104, 34, 146, '#8d5524', 13);
    bell(-33, 161, 11, 6, '#f8fafc'); bell(37, 149, 11, 6, '#f8fafc');
    bcirc(0, 30, 23, '#a9713f'); bx.fillStyle = '#111827'; bx.beginPath(); bx.arc(0, 24, 23, Math.PI, 7); bx.fill();
    bcirc(-8, 32, 3.6, '#111'); bcirc(8, 32, 3.6, '#111');
    bx.strokeStyle = '#7c2d12'; bx.lineWidth = 3; bx.beginPath(); bx.arc(0, 38, 8, 0.3, Math.PI - 0.3); bx.stroke();
    bx.restore();
    // juggling balls + hoop props right-mid
    bx.strokeStyle = '#e879f9'; bx.lineWidth = 9; bx.beginPath(); bx.arc(900, 620, 48, 0, 7); bx.stroke();
    bx.strokeStyle = 'rgba(255,255,255,.65)'; bx.lineWidth = 3; bx.beginPath(); bx.arc(900, 620, 48, -0.6, 0.7); bx.stroke();
    for (var jb = 0; jb < 3; jb++) { var ja = t * 2.6 + jb * 2.1; bcirc(178 + Math.cos(ja) * 46, 560 + Math.sin(ja) * 62, 17, ['#f43f5e', '#f59e0b', '#38bdf8'][jb]); bcirc(172 + Math.cos(ja) * 46, 553 + Math.sin(ja) * 62, 5, 'rgba(255,255,255,.8)'); }
    drawExit(t);
    // dotted jump path
    bx.save(); bx.setLineDash([3, 15]); bx.strokeStyle = 'rgba(254,240,138,.75)'; bx.lineWidth = 6; bx.lineCap = 'round'; bx.beginPath();
    for (var di = 0; di < state.drumsTotal; di++) { var dp = drumPos(di); di ? bx.quadraticCurveTo(dp.x - 34, dp.y - 74, dp.x, dp.y - 8) : bx.moveTo(dp.x, dp.y - 8); }
    bx.stroke(); bx.restore();
    for (var d2 = state.drumsTotal - 1; d2 >= 0; d2--) drawDrum(drumPos(d2), d2, t);
    // player (jump interpolation / fall tumble / idle)
    var cur2 = drumPos(Math.min(state.drumIndex, state.drumsTotal - 1));
    var mode = 'idle', plx = cur2.x, ply = cur2.y - 4;
    if (btJump && t - btJump.at < 0.5) {
      var ju = (t - btJump.at) / 0.5, from = drumPos(btJump.from);
      plx = from.x + (cur2.x - from.x) * ju; ply = from.y + (cur2.y - from.y) * ju - Math.sin(ju * Math.PI) * 118 - 4; mode = 'jump';
    } else if (t - btFallAt < 0.9) { mode = 'fall'; ply = cur2.y - 4 - Math.sin(Math.min(1, (t - btFallAt) / 0.9) * Math.PI) * 56; }
    bell(plx, cur2.y + 4, 42, 10, 'rgba(0,0,0,.32)');
    drawAcrobat(plx, ply, t, mode);
    if (!state.musicPlaying && !state.clownActive) { /* hush */ }
    // clown: full descent when active, peeking from curtain otherwise
    if (state.clownActive) {
      var prog = 1 - Math.max(0, state.clownRemainingMs) / Math.max(1, state.clownCountdownMs);
      var cy = 210 + prog * 300, cs = 1.05 + prog * 0.55;
      var shg = bx.createRadialGradient(516, cy + 60, 30, 516, cy + 60, 360); shg.addColorStop(0, 'rgba(0,0,0,.5)'); shg.addColorStop(1, 'rgba(0,0,0,0)');
      bx.fillStyle = shg; bx.fillRect(120, cy - 260, 792, 640);
      drawClown(516, cy, cs, t, false);
      // shhh bubble
      bx.fillStyle = 'rgba(248,250,252,.94)'; brr(648, cy - 118, 150, 56, 26); bx.fill();
      bpoly([[660, cy - 66], [622, cy - 34], [694, cy - 62]], 'rgba(248,250,252,.94)');
      bx.fillStyle = '#111827'; bx.font = '900 32px system-ui'; bx.textAlign = 'center'; bx.fillText('shhh…', 723, cy - 80);
    } else {
      drawClown(94, 430 + Math.sin(t * 0.8) * 8, 0.72, t, true);
    }
    // curtains (foreground sides, folded)
    [-1, 1].forEach(function (side) {
      var cx0 = side < 0 ? 0 : BW;
      for (var fold = 0; fold < 4; fold++) {
        var fw = 44 - fold * 7, fx2 = side < 0 ? fold * 22 : BW - fold * 22;
        var cg = bx.createLinearGradient(fx2 - fw, 0, fx2 + fw, 0);
        cg.addColorStop(0, '#450a12'); cg.addColorStop(0.5, fold % 2 ? '#991b2e' : '#b91c3a'); cg.addColorStop(1, '#450a12');
        bx.fillStyle = cg; bx.beginPath();
        bx.moveTo(fx2, 0); bx.quadraticCurveTo(fx2 + side * -fw, 430, fx2 + side * -14, BH);
        bx.lineTo(fx2 + side * 44, BH); bx.quadraticCurveTo(fx2 + side * 30, 430, fx2 + side * 44, 0); bx.closePath(); bx.fill();
      }
      bx.strokeStyle = '#fbbf24'; bx.lineWidth = 5; bx.beginPath();
      bx.moveTo(cx0 + side * -86, 0); bx.quadraticCurveTo(cx0 + side * -48, 430, cx0 + side * -76, BH); bx.stroke();
      // gold tieback tassel
      var txp = cx0 + side * -68;
      bline(txp, 640, txp, 706, '#fbbf24', 6); bpoly([[txp - 13, 706], [txp + 13, 706], [txp, 756]], '#f59e0b');
    });
    // top valance scallops + bulbs
    for (var sc = 0; sc < 9; sc++) {
      var scx = 58 + sc * 114;
      bx.fillStyle = sc % 2 ? '#991b2e' : '#b91c3a'; bx.beginPath(); bx.arc(scx, -6, 62, 0, Math.PI); bx.fill();
      bx.strokeStyle = '#fbbf24'; bx.lineWidth = 4; bx.beginPath(); bx.arc(scx, -6, 62, 0.15, Math.PI - 0.15); bx.stroke();
      var lit = state.musicPlaying && ((Math.floor(t * 2.4) + sc) % 2 === 0);
      bcirc(scx, 58, 10, lit ? '#fef08a' : '#a16207');
      if (lit) { var lg = bx.createRadialGradient(scx, 58, 2, scx, 58, 42); lg.addColorStop(0, 'rgba(254,240,138,.75)'); lg.addColorStop(1, 'rgba(254,240,138,0)'); bx.fillStyle = lg; bx.fillRect(scx - 44, 14, 88, 88); }
    }
    // brass band foreground
    bx.fillStyle = 'rgba(20,4,10,.55)'; bx.fillRect(0, 888, BW, BH - 888);
    bx.strokeStyle = 'rgba(251,191,36,.65)'; bx.lineWidth = 4; bline(0, 888, BW, 888, 'rgba(251,191,36,.65)', 4);
    var skins = ['#f7c59a', '#8d5524', '#c68642', '#f2b183'], coats = ['#b91c1c', '#1d4ed8', '#047857', '#7c3aed'];
    for (var m = 0; m < 4; m++) drawMusician(150 + m * 244, BH + 6, m, t, m * 1.7, skins[m], coats[m]);
    bx.fillStyle = 'rgba(20,4,10,.88)'; brr(386, 964, 260, 42, 21); bx.fill();
    bx.strokeStyle = 'rgba(251,191,36,.8)'; bx.lineWidth = 3; brr(386, 964, 260, 42, 21); bx.stroke();
    bx.fillStyle = '#fde68a'; bx.font = '900 27px system-ui'; bx.textAlign = 'center';
    bx.font = '900 23px system-ui'; bx.fillText(state.musicPlaying ? '♪ BRASS BAND ♪' : '✕ BAND SILENT ✕', 516, 993);
    if (t - btCheerAt < 1.2) { bx.save(); bx.globalAlpha = 1 - (t - btCheerAt) / 1.2; bx.fillStyle = '#fef08a'; bx.font = '900 54px system-ui'; bx.fillText('♪ MUSIC! ♪', 516, 560); bx.restore(); }
    // particles
    btParts = btParts.filter(function (p) { return p.life > 0; });
    btParts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.kind === 'confetti' ? 0.035 : -0.012; p.life -= p.decay; p.rot += p.vr;
      bx.save(); bx.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.kind === 'note') bnote(p.x, p.y, p.s, p.c, Math.max(0, p.life));
      else if (p.kind === 'heart') bheart(p.x, p.y, p.s * 0.62, p.c);
      else if (p.kind === 'star') bstar(p.x, p.y, p.s * 0.8, p.c, p.rot);
      else if (p.kind === 'dust') bcirc(p.x, p.y, p.s * (1.6 - p.life), p.c);
      else { bx.translate(p.x, p.y); bx.rotate(p.rot); bx.fillStyle = p.c; bx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      bx.restore();
    });
    requestAnimationFrame(btFrame);
  }
  requestAnimationFrame(btFrame);

  // ------------------------------------------------------------ boot
  var saved = store.load(10 * 60 * 1000);
  if (saved) {
    state.lives = saved.lives || SETTINGS.livesPerRun;
    state.drumIndex = saved.drumIndex || 0;
    state.drumsTotal = saved.drumsTotal || SETTINGS.baseDrums;
    state.runsCompleted = saved.runsCompleted || 0;
    state.musicPlaying = true; // a reconnect always resumes with the band playing
  }
  render();
  startBand();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'music music music!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 25 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 30 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'jump jump jump!' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, lives: state.lives, drumIndex: state.drumIndex,
        drumsTotal: state.drumsTotal, drumsRemaining: Math.max(0, state.drumsTotal - state.drumIndex),
        runsCompleted: state.runsCompleted, musicPlaying: state.musicPlaying,
        clownActive: state.clownActive, clownRemainingMs: state.clownRemainingMs,
        stopper: state.stopper ? state.stopper.name : null,
        musicMeter: Math.floor(state.musicMeter), musicMeterTarget: SETTINGS.musicMeterTarget,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        musicStops: state.musicStops, musicRestarts: state.musicRestarts, falls: state.falls
      };
    },
    reset: function () {
      state.lives = SETTINGS.livesPerRun;
      state.drumIndex = 0;
      state.drumsTotal = SETTINGS.baseDrums;
      state.runsCompleted = 0;
      state.musicPlaying = true;
      state.clownActive = false;
      state.clownRemainingMs = 0;
      state.clownCountdownMs = SETTINGS.clownCountdownMs;
      state.stopper = null;
      state.musicMeter = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.musicStops = 0;
      state.musicRestarts = 0;
      state.falls = 0;
      state.lastStopAt = 0;
      state.banishedUntil = 0;
      overlayEl.classList.add('hidden');
      statusEl.textContent = 'The band is playing. Jump!';
      store.clear();
      startBand();
      render();
    }
  });
})();
