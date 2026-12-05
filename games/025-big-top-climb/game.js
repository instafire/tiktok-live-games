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
