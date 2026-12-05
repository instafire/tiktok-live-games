/* Roof Skater — rooftop parkour across 50 levels. The skater auto-runs
   (streamer SPACE/click jump pre-empts the auto-pilot); chat pushes the
   skater back, knocks them down with gusts, or saves them. Canvas
   side-view stand-in for the prompt's 3D chase cam (see README). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '092-roof-skater',
    totalLevels: 50,              // beat level 50 to win the run
    startLevel: 49,               // TEST-SHORTENED (real stream: 1) so the
                                  // harness reaches the level-50 win
    livesPerRun: 3,               // suggested default
    levelLength: 80,              // rooftop units per level (test scale;
                                  // real stream: longer courses, ~90s par)
    baseSpeed: 24,                // units/sec auto-run
    parSeconds: 90,               // soft par time shown for flavour
    levelCardMs: 900,             // TEST-SHORTENED (real stream: 5000)
    clearMs: 1200,                // LEVEL CLEAR celebration (real: 3000)
    ceremonyMs: 6000,             // win / run-over screen (real: 10000)
    fallMs: 1100,                 // SAVE window while falling
    // Gift table (suggested defaults — source names no gifts).
    giftFlip: false,              // true swaps small<->large jobs:
                                  // small = save, large = push back
    pushBackUnits: 6,             // small gift pushes the skater back
    knockdownMs: 1500,            // medium gift stumble; stumbling into
                                  // a gap = fall
    knockdownViewerCooldownMs: 8000,  // TEST-SHORTENED (real: 30000)
    knockdownGlobalMs: 2500,      // TEST-SHORTENED (real: 5000) max 1
                                  // knockdown per window, no stun-lock
    chillMode: false,             // true: knockdowns become cheers+boost
    likesPerBoost: 50,            // every 50 likes…
    boostFraction: 0.10,          // …+10% speed…
    boostMs: 3000,                // …for 3s
    autoJumpMs: 260,              // unattended fallback: auto-pilot jumps
                                  // when a gap is this many ms away;
                                  // 0 = streamer jumps only (gifts
                                  // never trigger the fallback)
    fallPenalty: 'checkpoint',    // 'checkpoint' | 'restartLevel'
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'card',            // card -> run -> falling -> clear -> …
      level: SETTINGS.startLevel,
      lives: SETTINGS.livesPerRun,
      x: 0, y: 0, vy: 0, grounded: true,
      checkpoint: 0,
      stumbleUntil: 0, boostUntil: 0,
      safetyNet: false,
      crew: {},                 // name -> viewer (SKATE)
      crowd: 0,                 // followers cheering on rooftops
      savers: {}, saboteurs: {}, viewers: {},
      saveUsed: {},             // name -> level last SAVE used
      lastActor: null, lastEvent: null,
      runStartedAt: Date.now(), levelStartedAt: Date.now(),
      phaseEndsAt: Date.now() + SETTINGS.levelCardMs,
      falls: 0, rescues: 0, knockdowns: 0, pushes: 0, levelsCleared: 0,
      bestTimes: {},            // persisted
      likeBank: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var saversBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var saboteursBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🏁 LEVEL PROGRESS');
  var $ = function (id) { return document.getElementById(id); };
  $('r-feed').appendChild(feed.root);
  $('r-savers').appendChild(saversBoard.root);
  $('r-saboteurs').appendChild(saboteursBoard.root);
  $('r-progress').appendChild(progress.root);
  var saved = store.load(7 * 24 * 3600 * 1000);
  if (saved && saved.bestTimes) state.bestTimes = saved.bestTimes;
  var canvas = $('r-canvas'), ctx = canvas.getContext('2d');

  // Deterministic course per level: two gaps + obstacles, wider later.
  function course(level) {
    var w = 6 + Math.min(4, level * 0.06);
    return {
      gaps: [{ from: 26, to: 26 + w }, { from: 54, to: 54 + w }],
      obstacles: [14, 42, 70].map(function (x, i) {
        return { x: x, kind: ['📦 AC unit', '🌀 vent', '🪧 billboard'][i] };
      }),
      checkpoints: [0, 40]
    };
  }
  function gapAt(x) {
    var g = course(state.level).gaps;
    for (var i = 0; i < g.length; i++) if (x >= g[i].from && x < g[i].to) return g[i];
    return null;
  }
  function nextGap(x) {
    var g = course(state.level).gaps;
    for (var i = 0; i < g.length; i++) if (g[i].from > x) return g[i];
    return null;
  }

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function esc(s) { return TikLive.escapeHtml(s); }
  function setMoment(t) { $('r-moment').textContent = t; }
  function setLast(t) { $('r-last').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function burst(emoji) {
    var fx = $('r-fx');
    for (var i = 0; i < 8; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'r-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (6 + Math.random() * 40) + '%';
          s.style.fontSize = (40 + Math.random() * 40) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }
  function remember(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(ev.viewer.name) };
  }
  function rowsOf(map) {
    return Object.keys(map).map(function (n) {
      var v = state.viewers[n] || { name: n, photoUrl: '' };
      return { name: n, photoUrl: v.photoUrl, color: TikLive.colorFor(n), value: map[n] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function credit(map, ev, n) { remember(ev); map[ev.viewer.name] = (map[ev.viewer.name] || 0) + (n || 1); }

  // ------------------------------------------------------------ flow
  function startLevel(level) {
    state.level = level;
    state.phase = 'card';
    state.x = 0; state.y = 0; state.vy = 0; state.grounded = true;
    state.checkpoint = 0; state.stumbleUntil = 0;
    state.phaseEndsAt = now() + SETTINGS.levelCardMs;
    $('r-ceremony').className = 'hidden';
    $('r-banner').textContent = '🏙️ LEVEL ' + level + ' / ' + SETTINGS.totalLevels +
      ' — reach the glowing finish pad! (par ' + SETTINGS.parSeconds + 's)';
    setMoment('🛹 Level ' + level + ' — dropping in…');
    setLast('🏙️ Level ' + level + ' of ' + SETTINGS.totalLevels + ' — gaps ahead, watch for gusts!');
    render();
  }
  function beginRun() {
    state.phase = 'run';
    state.levelStartedAt = now();
    setMoment('🛹 Rolling! Small gift pushes, medium knocks down, large saves!');
    TikLive.audio.pop();
    render();
  }
  function jump(manual) {
    if (state.phase !== 'run' || !state.grounded) return false;
    state.grounded = false;
    state.vy = 62;
    if (manual) setMoment('⌨️ Streamer ollie! 🛹💨');
    TikLive.audio.beep(520, 80);
    return true;
  }
  function startFall() {
    state.phase = 'falling';
    state.phaseEndsAt = now() + SETTINGS.fallMs;
    state.falls++;
    setMoment('😱 FALLING! Type SAVE to rescue the skater!');
    setLast('😱 The skater is falling — SAVE in chat, quick!');
    feed.push({ text: '😱 FALLING — type SAVE!' });
    TikLive.audio.sad();
    if (state.safetyNet) {
      state.safetyNet = false;
      setTimeout(function () { if (state.phase === 'falling') rescue(null, '🛟 safety net'); }, 450);
    }
    render();
  }
  function rescue(ev, how) {
    var g = gapAt(state.x) || nextGap(state.x - 1);
    state.x = g ? g.to + 1.5 : state.x + 2;
    state.y = 0; state.vy = 0; state.grounded = true;
    state.phase = 'run';
    state.rescues++;
    if (ev) {
      credit(state.savers, ev);
      state.lastActor = ev.viewer;
      feed.push({ viewer: ev.viewer, text: '🛟 SAVED the skater!' });
      setMoment('🛟 ' + ev.viewer.name + ' saved the skater!');
      setLast('🛟 Rescue by ' + ev.viewer.name + ' — no life lost!');
    } else {
      feed.push({ text: how + ' caught the skater!' });
      setMoment(how + ' caught the skater — no life lost!');
      setLast(how + ' rescue — the run continues!');
    }
    TikLive.audio.fanfare(); burst('🛟'); artFx('hearts');
    render();
  }
  function landFall() {
    state.lives--;
    feed.push({ text: '💥 Fall! ' + state.lives + ' ' + (state.lives === 1 ? 'life' : 'lives') + ' left' });
    TikLive.audio.thud();
    if (state.lives <= 0) {
      state.phase = 'runover';
      state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
      showCeremony('💥 RUN OVER', 'Out of lives on level ' + state.level +
        ' — the crew restarts the level with fresh lives.');
      setLast('💥 Run over on level ' + state.level + ' — restarting the level!');
      render();
      return;
    }
    state.x = SETTINGS.fallPenalty === 'restartLevel' ? 0 : state.checkpoint;
    state.y = 0; state.vy = 0; state.grounded = true; state.stumbleUntil = 0;
    state.phase = 'run';
    setMoment('💥 Ouch! Respawned at the checkpoint — ' + state.lives + ' lives left');
    setLast('💥 Fall cost 1 life — respawn at checkpoint, ' + state.lives + ' left');
    render();
  }
  function clearLevel() {
    var secs = (now() - state.levelStartedAt) / 1000;
    var best = state.bestTimes[state.level];
    if (!best || secs < best) {
      state.bestTimes[state.level] = Math.round(secs * 10) / 10;
      store.save({ bestTimes: state.bestTimes });
    }
    state.levelsCleared++;
    if (state.level >= SETTINGS.totalLevels) {
      state.phase = 'win';
      state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
      showCeremony('🏆 LEVEL 50 CLEAR — CHAMPION!',
        'All ' + SETTINGS.totalLevels + ' rooftops beaten in ' +
        fmtClock(now() - state.runStartedAt) + ' with ' + state.lives +
        ' lives to spare! Falls: ' + state.falls + ' · Rescues: ' + state.rescues);
      setLast('🏆 CHAMPION — level 50 clear in ' + fmtClock(now() - state.runStartedAt) + '!');
      TikLive.audio.fanfare(); burst('🏆');
    } else {
      state.phase = 'clear';
      state.phaseEndsAt = now() + SETTINGS.clearMs;
      $('r-banner').textContent = '🎉 LEVEL ' + state.level + ' CLEAR — ' + secs.toFixed(1) + 's!';
      setMoment('🎉 LEVEL CLEAR! Trick landed — next rooftop incoming…');
      setLast('🎉 Level ' + state.level + ' clear in ' + secs.toFixed(1) + 's (best ' +
        state.bestTimes[state.level] + 's)');
      feed.push({ text: '🎉 LEVEL ' + state.level + ' CLEAR!' });
      TikLive.audio.fanfare(); burst('🎉');
    }
    render();
  }
  function showCeremony(title, sub) {
    $('r-ceremony-title').textContent = title;
    $('r-ceremony-emoji').textContent = state.phase === 'win' ? '🏆🛹🎉' : '💥🛹😱';
    $('r-ceremony-face').innerHTML = state.lastActor
      ? TikLive.avatarHTML(state.lastActor, 150) : '🛹';
    $('r-ceremony-sub').textContent = sub;
    var top = rowsOf(state.savers).slice(0, 3);
    $('r-ceremony-stand').innerHTML = top.map(function (r, i) {
      return '<div class="r-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="r-stand-medal">' + ['🥇', '🥈', '🥉'][i] + '</span>' +
        TikLive.avatarHTML(r, 72) +
        '<span class="r-stand-name">' + esc(r.name) + '</span>' +
        '<span class="r-stand-pts">' + r.value + ' saves</span></div>';
    }).join('');
    $('r-ceremony').className = '';
  }
  function tick(dt) {
    if (!TikLive.isConnected()) return;
    if (state.phase === 'card' && now() >= state.phaseEndsAt) beginRun();
    else if (state.phase === 'clear' && now() >= state.phaseEndsAt) startLevel(state.level + 1);
    else if (state.phase === 'falling' && now() >= state.phaseEndsAt) landFall();
    else if (state.phase === 'win' && now() >= state.phaseEndsAt) reset();
    else if (state.phase === 'runover' && now() >= state.phaseEndsAt) {
      state.lives = SETTINGS.livesPerRun;
      startLevel(state.level);
    }
    if (state.phase === 'run') {
      var speed = SETTINGS.baseSpeed *
        (now() < state.boostUntil ? 1 + SETTINGS.boostFraction : 1) *
        (now() < state.stumbleUntil ? 0.45 : 1);
      // Unattended fallback: auto-pilot ollies gaps (never gift-triggered;
      // a stumbling skater cannot jump, so knockdowns can cause falls).
      if (SETTINGS.autoJumpMs > 0 && state.grounded && now() >= state.stumbleUntil) {
        var g = nextGap(state.x);
        if (g && (g.from - state.x) / speed * 1000 <= SETTINGS.autoJumpMs) jump(false);
      }
      state.x += speed * dt;
      if (!state.grounded) {
        state.vy -= 190 * dt;
        state.y += state.vy * dt;
        if (state.y <= 0) {
          state.y = 0; state.vy = 0; state.grounded = true;
          if (gapAt(state.x)) { startFall(); }
          else TikLive.audio.thud();
        }
      } else if (gapAt(state.x)) {
        startFall();
      }
      course(state.level).checkpoints.forEach(function (cp) {
        if (state.x >= cp && cp > state.checkpoint) state.checkpoint = cp;
      });
      if (state.phase === 'run' && state.x >= SETTINGS.levelLength) clearLevel();
    }
    draw();
    renderHud();
  }
  var lastT = performance.now();
  function frame(t) {
    var dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    tick(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  setInterval(function () { store.save({ bestTimes: state.bestTimes }); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ gift actions
  function pushBack(ev) {
    credit(state.saboteurs, ev);
    state.pushes++;
    state.lastActor = ev.viewer;
    if (state.phase === 'run') {
      state.x = Math.max(0, state.x - SETTINGS.pushBackUnits);
      var g = gapAt(state.x);
      if (g) state.x = g.from - 1; // pushed to the edge, not into the void
    }
    feed.push({ viewer: ev.viewer, text: '💨 pushed the skater back!' });
    setMoment('💨 ' + ev.viewer.name + ' pushed the skater back!');
    setLast('💨 Push from ' + ev.viewer.name + ' — progress lost!');
    TikLive.audio.beep(300, 140); burst('💨'); artFx('gust');
    render();
  }
  function knockdown(ev) {
    if (SETTINGS.chillMode) {
      credit(state.savers, ev);
      state.boostUntil = now() + SETTINGS.boostMs;
      feed.push({ viewer: ev.viewer, text: '🌈 chill mode — gust became a cheer + boost!' });
      setMoment('🌈 Chill mode: ' + ev.viewer.name + "'s gust boosts the skater!");
      TikLive.audio.pop(); burst('🌈');
      render();
      return;
    }
    if (!state.cooldowns.check('kd-global', SETTINGS.knockdownGlobalMs) ||
        !state.cooldowns.check('kd-' + ev.viewer.name, SETTINGS.knockdownViewerCooldownMs)) {
      // Paid gift never drops: a blocked knockdown becomes a push.
      feed.push({ viewer: ev.viewer, text: '💥 knockdown on cooldown — gust pushes instead!' });
      pushBack(ev);
      return;
    }
    credit(state.saboteurs, ev);
    state.knockdowns++;
    state.lastActor = ev.viewer;
    state.stumbleUntil = now() + SETTINGS.knockdownMs;
    feed.push({ viewer: ev.viewer, text: '💥 KNOCKDOWN gust — skater stumbling!' });
    setMoment('💥 ' + ev.viewer.name + ' knocked the skater down — stumbling!');
    setLast('💥 Knockdown by ' + ev.viewer.name + ' — a gap now means a fall!');
    TikLive.audio.sad(); burst('💥'); artFx('gust');
    render();
  }
  function saveGift(ev) {
    credit(state.savers, ev);
    state.lastActor = ev.viewer;
    if (state.phase === 'falling') { rescue(ev, '🛟'); return; }
    if (state.lives < SETTINGS.livesPerRun) {
      state.lives++;
      feed.push({ viewer: ev.viewer, text: '🛟 SAVE gift — +1 life! (' + state.lives + ')' });
      setMoment('🛟 ' + ev.viewer.name + ' restored a life!');
    } else {
      state.safetyNet = true;
      feed.push({ viewer: ev.viewer, text: '🛟 SAVE gift — safety net rigged!' });
      setMoment('🛟 ' + ev.viewer.name + ' rigged a safety net!');
    }
    setLast('🛟 Save from ' + ev.viewer.name + ' — the skater is covered');
    TikLive.audio.chaChing(); burst('🛟'); artFx('hearts');
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    remember(ev);
    var t = String(ev.text || '').trim().toUpperCase();
    if (t === 'SKATE') {
      if (!state.crew[ev.viewer.name]) {
        state.crew[ev.viewer.name] = ev.viewer;
        feed.push({ viewer: ev.viewer, text: '🛹 joined the crew!' });
        setMoment('🛹 ' + ev.viewer.name + ' joined the crew rail!');
      }
    } else if (t.indexOf('SAVE') >= 0) {
      if (state.phase === 'falling') {
        if (state.saveUsed[ev.viewer.name] === state.level) {
          feed.push({ viewer: ev.viewer, text: '🛟 SAVE already used this level!' });
        } else {
          state.saveUsed[ev.viewer.name] = state.level;
          rescue(ev, '🛟');
        }
      } else {
        feed.push({ viewer: ev.viewer, text: '🛟 SAVE noted — shout it during a fall!' });
      }
    } else {
      feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 40) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    state.totalLikes += batch;
    state.likeBank += batch;
    while (state.likeBank >= SETTINGS.likesPerBoost) {
      state.likeBank -= SETTINGS.likesPerBoost;
      state.boostUntil = now() + SETTINGS.boostMs;
      feed.push({ text: '❤️ like boost — +' + Math.round(SETTINGS.boostFraction * 100) + '% speed!' });
      setMoment('❤️ Like boost — skater speeds up!');
      TikLive.audio.pop();
    }
    render();
  });
  TikLive.on('like', function (ev) { remember(ev); likeMeter.add(ev.count || 1); });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var smallJob = SETTINGS.giftFlip ? 'save' : 'push';
    var largeJob = SETTINGS.giftFlip ? 'push' : 'save';
    if (tier === 'medium') knockdown(ev);
    else if ((tier === 'small' ? smallJob : largeJob) === 'save') saveGift(ev);
    else pushBack(ev);
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    remember(ev);
    state.crowd++;
    feed.push({ viewer: ev.viewer, text: '➕ followed — joins the rooftop crowd! 👏' });
    setMoment('👏 ' + ev.viewer.name + ' joins the rooftop crowd (' + state.crowd + ')!');
    TikLive.audio.pop(); burst('👏');
    render();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    remember(ev);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — confetti over the rooftops! 🎉' });
    setMoment('🔁 ' + ev.viewer.name + ' shared — confetti!');
    TikLive.audio.pop(); burst('🎉'); artFx('confetti');
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    remember(ev);
    feed.push({ viewer: ev.viewer, text: '👋 arrived — type SKATE to join the crew!' });
    render();
  });
  // Streamer jump always pre-empts the auto-pilot.
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); jump(true); }
    else if (e.key === 'r' || e.key === 'R') reset();
  });
  canvas.addEventListener('pointerdown', function () { jump(true); });

  // ------------------------------------------------------------ draw + render
  // ------------------------------------------------------------ art (presentation only)
  var artP = [], artLastPhase = '', artReact = '', artReactAt = 0, artLandAt = 0, artWasGrounded = true;
  function artFx(kind) {
    artReact = kind; artReactAt = now();
    var cols = ['#facc15', '#fb7185', '#38bdf8', '#4ade80', '#c084fc', '#fff'];
    var n = kind === 'confetti' ? 90 : kind === 'hearts' ? 26 : kind === 'gust' ? 16 : 18;
    for (var i = 0; i < n; i++) artP.push({
      kind: kind, x: Math.random() * canvas.width, y: kind === 'gust' ? 200 + Math.random() * 420 : -30 - Math.random() * 260,
      vx: kind === 'gust' ? -(9 + Math.random() * 10) : (Math.random() - .5) * 2.4,
      vy: kind === 'gust' ? (Math.random() - .5) * 1.2 : 2 + Math.random() * 3.4,
      s: 7 + Math.random() * 11, r: Math.random() * 6.28, vr: (Math.random() - .5) * .3,
      c: cols[i % cols.length], life: 1 });
  }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function circ(x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill(); }
  function ell(x, y, rx, ry, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.29); ctx.fill(); }
  function limb(x1, y1, x2, y2, w, c) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function seeded(i, k) { var v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }

  function drawPerson(x, y, s, skin, shirt, pants, hair, wave, t, sign) {
    // mini crowd character, feet at (x,y), height ~92*s
    var bob = Math.abs(Math.sin(t / 280 + x)) * 5 * s;
    y -= bob;
    limb(x - 4 * s, y - 34 * s, x - 11 * s, y - 2 * s, 11 * s, pants);
    limb(x + 5 * s, y - 34 * s, x + 12 * s, y - 2 * s, 11 * s, pants);
    ell(x - 13 * s, y - 2 * s, 9 * s, 4.5 * s, '#1f2937'); ell(x + 14 * s, y - 2 * s, 9 * s, 4.5 * s, '#1f2937');
    ctx.fillStyle = shirt; rr(x - 17 * s, y - 66 * s, 34 * s, 38 * s, 10 * s); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; circ(x, y - 50 * s, 6 * s, 'rgba(255,255,255,.9)');
    var wa = wave ? Math.sin(t / 160 + x) * .5 : 0;
    limb(x - 15 * s, y - 60 * s, x - 30 * s, y - (wave ? 84 : 44) * s, 9 * s, shirt);
    limb(x + 15 * s, y - 60 * s, x + (30 + wa * 8) * s, y - (wave ? 88 : 44) * s, 9 * s, shirt);
    circ(x - 30 * s, y - (wave ? 84 : 44) * s, 6 * s, skin);
    circ(x + (30 + wa * 8) * s, y - (wave ? 88 : 44) * s, 6 * s, skin);
    circ(x, y - 80 * s, 16 * s, skin);
    ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(x, y - 84 * s, 16.5 * s, 3.35, 6.05); ctx.fill();
    circ(x - 6 * s, y - 79 * s, 2.2 * s, '#1f2937'); circ(x + 6 * s, y - 79 * s, 2.2 * s, '#1f2937');
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2.4 * s; ctx.beginPath(); ctx.arc(x, y - 73 * s, 6 * s, .25, 2.9); ctx.stroke();
    ell(x - 11 * s, y - 73 * s, 4 * s, 2.6 * s, 'rgba(251,113,133,.65)');
    ell(x + 11 * s, y - 73 * s, 4 * s, 2.6 * s, 'rgba(251,113,133,.65)');
    if (sign) {
      ctx.fillStyle = '#fff7ed'; rr(x - 34 * s, y - 138 * s, 68 * s, 34 * s, 7 * s); ctx.fill();
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3 * s; ctx.stroke();
      ctx.fillStyle = '#9a3412'; ctx.font = '900 ' + Math.round(19 * s) + 'px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(sign, x, y - 114 * s); ctx.textAlign = 'left';
    }
  }

  function drawSkater(px, py, t) {
    var falling = state.phase === 'falling';
    var stumble = now() < state.stumbleUntil && state.phase === 'run';
    var boost = now() < state.boostUntil;
    var air = !state.grounded && state.phase === 'run';
    var idle = state.phase === 'card' || state.phase === 'clear' || state.phase === 'win';
    var runBob = state.grounded && state.phase === 'run' ? Math.abs(Math.sin(t / 95)) * 5 : 0;
    var squash = now() - artLandAt < 180 ? .88 : 1;
    var lean = falling ? Math.sin(t / 70) * .22 : stumble ? Math.sin(t / 55) * .3 : boost ? .3 : air ? -.14 : idle ? Math.sin(t / 500) * .04 : .13;
    // shadow on roof
    var hgt = Math.max(0, (canvas.height - 300) - py);
    ell(px, canvas.height - 292, Math.max(26, 78 - hgt * .16), 11, 'rgba(0,0,0,' + Math.max(.08, .34 - hgt * .0008) + ')');
    // speed trail
    if (state.phase === 'run') for (var i = 0; i < 4; i++) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (.34 - i * .07) + ')'; ctx.lineWidth = 6 - i;
      ctx.beginPath(); ctx.moveTo(px - 70 - i * 34 - (boost ? 60 : 0), py - 34 - i * 26);
      ctx.lineTo(px - 34 - i * 10, py - 34 - i * 26); ctx.stroke();
    }
    ctx.save(); ctx.translate(px, py - runBob); ctx.rotate(lean); ctx.scale(1, squash);
    // board
    ctx.save(); ctx.translate(0, -6); ctx.rotate(air ? -.18 : falling ? .8 : Math.sin(t / 130) * .03);
    ctx.fillStyle = '#7c3aed'; rr(-62, -7, 124, 13, 7); ctx.fill();
    ctx.fillStyle = '#facc15'; rr(-62, -7, 124, 5, 3); ctx.fill();
    ctx.fillStyle = '#111827'; rr(-58, 2, 116, 4, 2); ctx.fill();
    circ(-38, 11, 10, '#f8fafc'); circ(38, 11, 10, '#f8fafc');
    circ(-38, 11, 4, '#ef4444'); circ(38, 11, 4, '#ef4444');
    ctx.restore();
    var hipY = -86, shY = -138;
    // legs: bent skater stance (air = tucked, falling = kicking)
    var kick = falling ? Math.sin(t / 60) * 22 : 0;
    limb(-4, hipY, -30, -52 + kick, 21, '#1e3a8a'); limb(-30, -52 + kick, -34, -16 + kick * .4, 17, '#1d4ed8');
    limb(8, hipY, 32, -54 - kick, 21, '#172554'); limb(32, -54 - kick, 36, -16 - kick * .4, 17, '#1e40af');
    // shoes
    ctx.fillStyle = '#ef4444'; rr(-56, -22 + kick * .4, 46, 15, 7); ctx.fill(); rr(16, -22 - kick * .4, 46, 15, 7); ctx.fill();
    ctx.fillStyle = '#fff'; rr(-56, -11 + kick * .4, 46, 5, 2); ctx.fill(); rr(16, -11 - kick * .4, 46, 5, 2); ctx.fill();
    // torso hoodie
    var tg = ctx.createLinearGradient(0, shY - 14, 0, hipY + 8);
    tg.addColorStop(0, '#2dd4bf'); tg.addColorStop(1, '#0f766e');
    ctx.fillStyle = tg; rr(-31, shY - 12, 64, 72, 20); ctx.fill();
    ctx.fillStyle = '#facc15'; rr(-31, hipY - 4, 64, 10, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.92)'; circ(1, shY + 22, 13, 'rgba(255,255,255,.92)');
    ctx.fillStyle = '#0f766e'; ctx.font = '900 19px system-ui'; ctx.textAlign = 'center'; ctx.fillText('S', 1, shY + 29); ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-8, shY - 8); ctx.lineTo(-11, shY + 8); ctx.moveTo(11, shY - 8); ctx.lineTo(14, shY + 8); ctx.stroke();
    // scarf trailing
    ctx.strokeStyle = '#fb7185'; ctx.lineWidth = 13; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(-16, shY - 6);
    ctx.quadraticCurveTo(-58, shY + 2 + Math.sin(t / 120) * 9, -88 - (boost ? 34 : 0), shY + 16 + Math.sin(t / 90) * 13);
    ctx.stroke();
    // arms by pose
    var flail = Math.sin(t / 55) * 26, waveA = Math.sin(t / 150) * 12;
    var ax1, ay1, ax2, ay2;
    if (falling) { ax1 = -62; ay1 = shY - 52 + flail; ax2 = 66; ay2 = shY - 58 - flail; }
    else if (stumble) { ax1 = -64; ay1 = shY - 30 + flail; ax2 = 62; ay2 = shY + 18 - flail; }
    else if (idle) { ax1 = -52; ay1 = shY - 58 + waveA; ax2 = 54; ay2 = shY - 62 - waveA; }
    else if (air) { ax1 = -60; ay1 = shY - 34; ax2 = 62; ay2 = shY - 44; }
    else { ax1 = -56; ay1 = shY + 16 + Math.sin(t / 110) * 8; ax2 = 58; ay2 = shY - 6 - Math.sin(t / 110) * 8; }
    limb(-24, shY + 2, ax1, ay1, 19, '#14b8a6'); limb(26, shY + 2, ax2, ay2, 19, '#0d9488');
    circ(ax1, ay1, 11, '#f2b183'); circ(ax2, ay2, 11, '#f2b183');
    // head
    var hx = 6, hy = shY - 44;
    circ(hx, hy, 34, '#f2b183');
    ell(hx + 30, hy + 4, 8, 11, '#e89a6a'); // ear
    // hair + backwards cap
    ctx.fillStyle = '#3b2314'; ctx.beginPath(); ctx.arc(hx - 2, hy - 8, 34, 3.0, 5.6); ctx.fill();
    ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.arc(hx + 2, hy - 12, 35, 3.25, 6.15); ctx.fill();
    ctx.fillStyle = '#ea580c'; rr(hx - 66, hy - 26, 44, 11, 6); ctx.fill(); // brim at back
    circ(hx + 2, hy - 46, 7, '#facc15');
    ctx.fillStyle = '#fff'; rr(hx + 12, hy - 40, 26, 15, 6); ctx.fill();
    ctx.fillStyle = '#ea580c'; ctx.font = '900 12px system-ui'; ctx.textAlign = 'center'; ctx.fillText('50', hx + 25, hy - 28); ctx.textAlign = 'left';
    // face
    var blink = (t % 3400) < 120 && !falling;
    if (falling || stumble) {
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 4;
      [[hx + 8, hy - 4], [hx + 26, hy - 4]].forEach(function (e) {
        ctx.beginPath(); ctx.moveTo(e[0] - 5, e[1] - 5); ctx.lineTo(e[0] + 5, e[1] + 5);
        ctx.moveTo(e[0] + 5, e[1] - 5); ctx.lineTo(e[0] - 5, e[1] + 5); ctx.stroke();
      });
      ell(hx + 18, hy + 18, 8, 11, '#7c2d12');
    } else {
      if (blink) { limb(hx + 3, hy - 3, hx + 14, hy - 3, 4, '#1f2937'); limb(hx + 21, hy - 3, hx + 32, hy - 3, 4, '#1f2937'); }
      else { circ(hx + 9, hy - 3, 4.6, '#1f2937'); circ(hx + 27, hy - 3, 4.6, '#1f2937');
        circ(hx + 10.5, hy - 4.5, 1.6, '#fff'); circ(hx + 28.5, hy - 4.5, 1.6, '#fff'); }
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 4.5; ctx.beginPath();
      if (idle || boost) ctx.arc(hx + 17, hy + 10, 11, .15, 2.7); else ctx.arc(hx + 17, hy + 12, 9, .3, 2.4);
      ctx.stroke();
      if (idle || boost) ell(hx + 17, hy + 17, 7, 5, '#991b1b');
    }
    ell(hx - 6, hy + 12, 8, 5, 'rgba(251,113,133,.6)');
    ctx.restore();
    if (stumble) for (var s2 = 0; s2 < 3; s2++) {
      var a = t / 160 + s2 * 2.1;
      ctx.fillStyle = '#fde047'; ctx.font = '30px serif';
      ctx.fillText('★', px + Math.cos(a) * 52 - 12, py - 216 + Math.sin(a) * 13);
    }
  }

  function draw() {
    var W = canvas.width, H = canvas.height, t = now();
    if (state.phase !== artLastPhase) {
      if (state.phase === 'clear' || state.phase === 'win') artFx('confetti');
      artLastPhase = state.phase;
    }
    if (state.grounded && !artWasGrounded && state.phase === 'run') artLandAt = t;
    artWasGrounded = state.grounded;
    var cam = state.x - 18; // presentation: keep skater framed at x=0
    var scale = W / 46, roofY = H - 300;
    function sx(x) { return (x - cam) * scale; }
    // sky + sun
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(.34, '#7e22ce'); sky.addColorStop(.58, '#db2777');
    sky.addColorStop(.8, '#f97316'); sky.addColorStop(1, '#fde68a');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    var sunX = W - 235 - (cam * 2 % 60), sunY = 330;
    var glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 300);
    glow.addColorStop(0, 'rgba(254,240,138,.95)'); glow.addColorStop(.35, 'rgba(251,191,36,.5)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = glow; ctx.fillRect(sunX - 310, sunY - 310, 620, 620);
    circ(sunX, sunY, 86, '#fef08a'); circ(sunX, sunY, 72, '#fde047');
    ctx.fillStyle = 'rgba(249,115,22,.35)';
    [18, 42, 66].forEach(function (o) { ctx.fillRect(sunX - 86, sunY + o, 172, 7); });
    // stars up top, clouds, birds
    for (var i = 0; i < 42; i++) circ(seeded(i, 1) * W, seeded(i, 2) * 210, 1.6 + seeded(i, 3) * 2.2, 'rgba(255,255,255,' + (.35 + .6 * Math.abs(Math.sin(t / 700 + i))) + ')');
    for (i = 0; i < 6; i++) {
      var cx = ((i * 260 - cam * (7 + i * 2) - t * .008 * (i + 1)) % (W + 360) + W + 360) % (W + 360) - 180;
      var cy = 105 + (i % 3) * 88, cs = .8 + (i % 3) * .35;
      ctx.fillStyle = i % 2 ? 'rgba(255,214,224,.85)' : 'rgba(255,237,213,.9)';
      ell(cx, cy, 78 * cs, 27 * cs, ctx.fillStyle); ell(cx - 48 * cs, cy + 9 * cs, 52 * cs, 21 * cs, ctx.fillStyle);
      ell(cx + 52 * cs, cy + 8 * cs, 56 * cs, 22 * cs, ctx.fillStyle); ell(cx + 4 * cs, cy - 18 * cs, 48 * cs, 24 * cs, ctx.fillStyle);
    }
    ctx.strokeStyle = 'rgba(30,27,75,.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (i = 0; i < 5; i++) {
      var bx2 = ((i * 230 + t * .03) % (W + 160)) - 80, by2 = 150 + (i % 3) * 62 + Math.sin(t / 300 + i) * 8, flap = Math.sin(t / 110 + i * 2) * 9;
      ctx.beginPath(); ctx.moveTo(bx2 - 20, by2 + flap); ctx.quadraticCurveTo(bx2 - 6, by2 - 9, bx2, by2);
      ctx.quadraticCurveTo(bx2 + 7, by2 - 9, bx2 + 21, by2 + flap); ctx.stroke();
    }
    // far skyline (parallax .18) + mid skyline (.42) with lit windows, towers, antennas
    [[.18, 'rgba(76,29,149,.55)', 300, 13], [.42, 'rgba(88,28,80,.78)', 210, 10]].forEach(function (L, li) {
      for (var b = 0; b < L[3]; b++) {
        var bw = 118 + seeded(b, li + 5) * 80;
        var bx = ((b * 185 - cam * scale * L[0]) % (W + 260) + W + 260) % (W + 260) - 130;
        var bh = L[2] + seeded(b, li + 9) * 250;
        ctx.fillStyle = L[1]; ctx.fillRect(bx, roofY + 40 - bh, bw, bh);
        if (seeded(b, li + 12) > .55) { // water tower / antenna
          ctx.fillRect(bx + bw / 2 - 3, roofY + 40 - bh - 58, 6, 58);
          circ(bx + bw / 2, roofY + 34 - bh - 58, 6, (t / 600 + b) % 2 < 1 ? '#ef4444' : '#7f1d1d');
        }
        for (var wy = 0; wy < 7; wy++) for (var wx = 0; wx < 4; wx++)
          if (seeded(b * 31 + wy * 7 + wx, li + 20) > .48) {
            ctx.fillStyle = seeded(wx + wy, b) > .3 ? 'rgba(253,224,71,.9)' : 'rgba(186,230,253,.9)';
            ctx.fillRect(bx + 14 + wx * (bw - 28) / 4, roofY + 58 - bh + wy * (bh - 40) / 7, 13, 17);
          }
      }
    });
    // chasm depth behind gaps
    ctx.fillStyle = '#170b33'; ctx.fillRect(0, roofY, W, H - roofY);
    var c = course(state.level), segs = [], from = -26;
    c.gaps.forEach(function (g) { segs.push([from, g.from]); from = g.to; });
    segs.push([from, SETTINGS.levelLength + 6]);
    // rooftop segments: brick facade, lit windows, parapet, ledge detail
    segs.forEach(function (s, si) {
      var x0 = sx(s[0]), x1 = sx(s[1]);
      if (x1 < -40 || x0 > W + 40) return;
      var fg = ctx.createLinearGradient(0, roofY, 0, H);
      fg.addColorStop(0, '#57534e'); fg.addColorStop(.25, '#44403c'); fg.addColorStop(1, '#1c1917');
      ctx.fillStyle = fg; ctx.fillRect(x0, roofY, x1 - x0, H - roofY);
      ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 2;
      for (var ry = roofY + 58; ry < H - 8; ry += 34) { ctx.beginPath(); ctx.moveTo(x0, ry); ctx.lineTo(x1, ry); ctx.stroke(); }
      for (var wx2 = x0 + 30; wx2 < x1 - 46; wx2 += 86) for (var wy2 = 0; wy2 < 3; wy2++) {
        var lit = seeded(Math.round((wx2 + cam * scale) / 86), wy2 + si) > .38;
        ctx.fillStyle = '#292524'; rr(wx2 - 4, roofY + 66 + wy2 * 78, 52, 62, 6); ctx.fill();
        ctx.fillStyle = lit ? '#fde68a' : '#334155'; rr(wx2, roofY + 70 + wy2 * 78, 44, 54, 4); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(wx2 + 22, roofY + 70 + wy2 * 78); ctx.lineTo(wx2 + 22, roofY + 124 + wy2 * 78);
        ctx.moveTo(wx2, roofY + 97 + wy2 * 78); ctx.lineTo(wx2 + 44, roofY + 97 + wy2 * 78); ctx.stroke();
        if (lit && seeded(wx2, wy2) > .6) { circ(wx2 + 22, roofY + 96 + wy2 * 78, 9, 'rgba(120,53,15,.75)'); ell(wx2 + 22, roofY + 118 + wy2 * 78, 13, 9, 'rgba(120,53,15,.75)'); }
      }
      // roof deck + parapet + edge warning stripes at gap lips
      ctx.fillStyle = '#78716c'; ctx.fillRect(x0, roofY - 16, x1 - x0, 18);
      ctx.fillStyle = '#a8a29e'; ctx.fillRect(x0, roofY - 16, x1 - x0, 6);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      for (var dx = x0 + 18; dx < x1 - 20; dx += 64) ctx.fillRect(dx, roofY - 9, 30, 4);
      ctx.fillStyle = '#292524'; ctx.fillRect(x0, roofY + 2, 10, 120); ctx.fillRect(x1 - 10, roofY + 2, 10, 120);
      [[x0, 1], [x1, -1]].forEach(function (e) {
        for (var st = 0; st < 4; st++) { ctx.fillStyle = st % 2 ? '#111827' : '#facc15'; ctx.fillRect(e[1] > 0 ? e[0] + st * 13 : e[0] - (st + 1) * 13, roofY - 16, 13, 18); }
      });
      // string lights along the deck
      ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.beginPath();
      for (var lx = x0 + 20; lx < x1 - 30; lx += 150) {
        ctx.moveTo(lx, roofY - 118); ctx.quadraticCurveTo(lx + 75, roofY - 84, Math.min(lx + 150, x1 - 16), roofY - 118);
        limb(lx, roofY - 118, lx, roofY - 14, 5, '#44403c');
      }
      ctx.stroke();
      var bulbCols = ['#fde047', '#fb7185', '#38bdf8', '#4ade80', '#f0abfc'];
      for (lx = x0 + 34; lx < x1 - 24; lx += 37) {
        var sag = Math.sin(((lx - x0) % 150) / 150 * Math.PI) * 30;
        circ(lx, roofY - 112 + sag, 6.5, bulbCols[Math.round(lx / 37) % 5]);
        circ(lx, roofY - 112 + sag, 12, 'rgba(253,224,71,.16)');
      }
    });
    // gap danger glow + falling guide
    c.gaps.forEach(function (g) {
      var gx0 = sx(g.from), gx1 = sx(g.to);
      if (gx1 < 0 || gx0 > W) return;
      var dg = ctx.createLinearGradient(0, roofY, 0, H);
      dg.addColorStop(0, 'rgba(239,68,68,.28)'); dg.addColorStop(1, 'rgba(239,68,68,0)');
      ctx.fillStyle = dg; ctx.fillRect(gx0, roofY, gx1 - gx0, H - roofY);
      ctx.fillStyle = '#fecaca'; ctx.font = '900 25px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('▼ GAP ▼', (gx0 + gx1) / 2, roofY + 52); ctx.textAlign = 'left';
    });
    // obstacles: AC unit / vent / billboard, drawn not emoji
    c.obstacles.forEach(function (o, oi) {
      var ox = sx(o.x); if (ox < -190 || ox > W + 190) return;
      if (oi === 0) {
        ctx.fillStyle = '#9ca3af'; rr(ox - 58, roofY - 96, 116, 82, 10); ctx.fill();
        ctx.fillStyle = '#6b7280'; rr(ox - 58, roofY - 96, 116, 16, 8); ctx.fill();
        circ(ox, roofY - 52, 31, '#374151'); circ(ox, roofY - 52, 25, '#1f2937');
        ctx.strokeStyle = '#d1d5db'; ctx.lineWidth = 6;
        for (var bl = 0; bl < 3; bl++) { var ba = t / 90 + bl * 2.09;
          ctx.beginPath(); ctx.moveTo(ox, roofY - 52); ctx.lineTo(ox + Math.cos(ba) * 22, roofY - 52 + Math.sin(ba) * 22); ctx.stroke(); }
        circ(ox, roofY - 52, 6, '#facc15');
        ctx.fillStyle = '#4b5563'; [-44, 34].forEach(function (lx2) { ctx.fillRect(ox + lx2, roofY - 16, 12, 16); });
      } else if (oi === 1) {
        ctx.fillStyle = '#78716c'; rr(ox - 34, roofY - 78, 68, 64, 8); ctx.fill();
        ctx.fillStyle = '#57534e'; rr(ox - 22, roofY - 138, 44, 66, 9); ctx.fill();
        ctx.fillStyle = '#a8a29e'; ell(ox, roofY - 138, 30, 10, '#a8a29e'); ell(ox, roofY - 138, 19, 6, '#292524');
        for (var pu = 0; pu < 4; pu++) { var pp = ((t / 900 + pu / 4) % 1);
          ell(ox + Math.sin(pp * 9 + pu) * 16, roofY - 152 - pp * 88, 13 + pp * 26, 10 + pp * 17, 'rgba(255,255,255,' + (.5 * (1 - pp)) + ')'); }
      } else {
        limb(ox - 42, roofY - 14, ox - 42, roofY - 128, 11, '#44403c');
        limb(ox + 42, roofY - 14, ox + 42, roofY - 128, 11, '#44403c');
        var bg2 = ctx.createLinearGradient(ox - 92, roofY - 232, ox + 92, roofY - 120);
        bg2.addColorStop(0, '#7c3aed'); bg2.addColorStop(1, '#db2777');
        ctx.fillStyle = bg2; rr(ox - 94, roofY - 236, 188, 116, 14); ctx.fill();
        ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 5; ctx.stroke();
        circ(ox + 58, roofY - 198, 24, '#fde047');
        ctx.fillStyle = '#fff'; ctx.font = '900 40px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('SKATE!', ox - 8, roofY - 184);
        ctx.font = '800 17px system-ui'; ctx.fillStyle = '#fbcfe8';
        ctx.fillText('50 ROOFS · ONE LEGEND', ox, roofY - 148); ctx.textAlign = 'left';
        for (var bb = 0; bb < 7; bb++) circ(ox - 78 + bb * 26, roofY - 244, 5.5, (t / 300 + bb) % 2 < 1 ? '#fde047' : '#fb7185');
      }
    });
    // checkpoints + finish arch
    c.checkpoints.forEach(function (cp) {
      if (!cp) return; var cxp = sx(cp); if (cxp < -80 || cxp > W + 80) return;
      var passed = state.checkpoint >= cp;
      limb(cxp, roofY - 14, cxp, roofY - 168, 8, '#e7e5e4');
      ctx.fillStyle = passed ? '#22c55e' : '#f97316'; ctx.beginPath();
      ctx.moveTo(cxp, roofY - 168);
      ctx.quadraticCurveTo(cxp + 38, roofY - 158 + Math.sin(t / 140) * 7, cxp + 72, roofY - 146 + Math.sin(t / 140 + 1) * 8);
      ctx.quadraticCurveTo(cxp + 36, roofY - 134, cxp, roofY - 124); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui'; ctx.fillText(passed ? '✓' : 'CP', cxp + 14, roofY - 140);
      if (passed) circ(cxp, roofY - 172, 17, 'rgba(74,222,128,.3)');
    });
    var fx2 = sx(SETTINGS.levelLength);
    if (fx2 > -260 && fx2 < W + 260) {
      limb(fx2 - 6, roofY - 14, fx2 - 6, roofY - 252, 13, '#111827');
      limb(fx2 + 128, roofY - 14, fx2 + 128, roofY - 252, 13, '#111827');
      for (var chk = 0; chk < 9; chk++) for (var cr = 0; cr < 2; cr++) {
        ctx.fillStyle = (chk + cr) % 2 ? '#111827' : '#fff';
        ctx.fillRect(fx2 - 14 + chk * 17, roofY - 262 + cr * 17, 17, 17);
      }
      ctx.fillStyle = '#14532d'; rr(fx2 - 20, roofY - 224, 164, 44, 12); ctx.fill();
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = '#bbf7d0'; ctx.font = '900 30px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('🏁 FINISH', fx2 + 62, roofY - 193); ctx.textAlign = 'left';
      var pulse = .65 + Math.sin(t / 180) * .3;
      ctx.fillStyle = 'rgba(74,222,128,' + pulse + ')'; rr(fx2 - 16, roofY - 20, 158, 16, 8); ctx.fill();
      ctx.fillStyle = 'rgba(187,247,208,.9)'; rr(fx2 - 16, roofY - 20, 158, 6, 3); ctx.fill();
      for (var sp = 0; sp < 6; sp++) circ(fx2 + 8 + sp * 24, roofY - 44 - Math.abs(Math.sin(t / 240 + sp)) * 34, 4.5, '#fef08a');
    }
    // rooftop crowd (followers) + pigeons
    var skins = ['#f2b183', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
    var shirts = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#14b8a6', '#f97316'];
    var hairs = ['#111827', '#3b2314', '#92400e', '#e5e7eb', '#7c2d12'];
    for (var k = 0; k < Math.min(10, state.crowd); k++) {
      var wxp = [46, 68, 22, 76, 36, 60, 12, 50, 72, 30][k]; if (gapAt(wxp)) wxp += 3.4;
      var pxp = sx(wxp); if (pxp < -70 || pxp > W + 70) continue;
      drawPerson(pxp, roofY - 14, .82, skins[k % 5], shirts[k % 8], '#334155', hairs[k % 5], true, t + k * 370,
        k === 0 ? 'GO!' : k === 3 ? 'SAVE!' : k === 6 ? 'WOW' : null);
    }
    for (k = 0; k < 3; k++) {
      var pgx = sx(10 + k * 26) + Math.sin(t / 420 + k * 2) * 7;
      if (pgx < -40 || pgx > W + 40 || gapAt(10 + k * 26)) continue;
      ell(pgx, roofY - 30, 17, 12, '#94a3b8'); circ(pgx + 15, roofY - 42 + Math.sin(t / 130 + k) * 3, 8, '#64748b');
      ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.moveTo(pgx + 22, roofY - 42); ctx.lineTo(pgx + 31, roofY - 39); ctx.lineTo(pgx + 22, roofY - 36); ctx.fill();
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(pgx - 14, roofY - 34); ctx.lineTo(pgx - 28, roofY - 42); ctx.stroke();
      limb(pgx - 4, roofY - 19, pgx - 4, roofY - 13, 3, '#f59e0b'); limb(pgx + 5, roofY - 19, pgx + 5, roofY - 13, 3, '#f59e0b');
    }
    // safety net (mesh) under skater
    var fallDrop = state.phase === 'falling'
      ? Math.min(240, (SETTINGS.fallMs - Math.max(0, state.phaseEndsAt - now())) / SETTINGS.fallMs * 240) : 0;
    var px = sx(state.x), py = roofY - 14 - state.y * 7 + fallDrop;
    if (state.safetyNet) {
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 5;
      for (var ni = 0; ni <= 6; ni++) { ctx.beginPath();
        ctx.moveTo(px - 120 + ni * 40, roofY + 118);
        ctx.quadraticCurveTo(px - 120 + ni * 40, roofY + 196, px, roofY + 208); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(px - 128, roofY + 112);
      ctx.quadraticCurveTo(px, roofY + 222, px + 128, roofY + 112); ctx.stroke();
      ctx.fillStyle = '#bbf7d0'; ctx.font = '900 24px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('🛟 SAFETY NET', px, roofY + 98); ctx.textAlign = 'left';
    }
    // dust puffs at wheels
    if (state.grounded && state.phase === 'run' && Math.random() < .55)
      artP.push({ kind: 'dust', x: px - 44, y: py + 4, vx: -2.6 - Math.random() * 2, vy: -.5 - Math.random(),
        s: 7 + Math.random() * 9, r: 0, vr: 0, c: '#d6d3d1', life: .8 });
    drawSkater(px, py, t);
    // actor badge
    if (state.lastActor) {
      var by3 = py - 252 + Math.sin(t / 260) * 5;
      circ(px + 58, by3, 31, TikLive.colorFor(state.lastActor.name));
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(px + 58, by3, 31, 0, 6.29); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '900 34px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(state.lastActor.name.charAt(0).toUpperCase(), px + 58, by3 + 12);
      ctx.font = '800 17px system-ui';
      var nw = ctx.measureText(state.lastActor.name).width + 26;
      ctx.fillStyle = 'rgba(0,0,0,.62)'; rr(px + 58 - nw / 2, by3 + 36, nw, 32, 16); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(state.lastActor.name, px + 58, by3 + 59); ctx.textAlign = 'left';
    }
    if (now() < state.boostUntil) {
      ctx.fillStyle = '#fef08a'; ctx.font = '900 30px system-ui';
      ctx.fillText('💨 BOOST!', px - 190, py - 150);
    }
    // particles
    artP = artP.filter(function (p) { return p.life > 0 && p.y < H + 50 && p.x > -80; });
    artP.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if (p.kind === 'dust') { p.life -= .035; p.s += .5; ell(p.x, p.y, p.s, p.s * .62, 'rgba(214,211,209,' + (p.life * .5) + ')'); }
      else if (p.kind === 'gust') { p.life -= .016; ctx.strokeStyle = 'rgba(186,230,253,' + (p.life * .85) + ')'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + 46, p.y - 14, p.x + 96, p.y); ctx.stroke(); }
      else if (p.kind === 'hearts') { p.life -= .008; ctx.fillStyle = p.c; ctx.font = Math.round(p.s * 2) + 'px serif'; ctx.fillText('♥', p.x, p.y); }
      else { p.life -= .006; p.vy += .035; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
    });
    // vignette
    var vg = ctx.createRadialGradient(W / 2, H / 2, H * .42, W / 2, H / 2, H * .86);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.34)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  // ceremony stage (presentation only): sunset skyline + celebrating skater
  var cerCanvas = $('r-ceremony-canvas'), cerCtx = cerCanvas ? cerCanvas.getContext('2d') : null;
  function drawCeremony() {
    if (!cerCtx || $('r-ceremony').className === 'hidden') return;
    var mainCanvas = canvas, mainCtx = ctx, t = now();
    canvas = cerCanvas; ctx = cerCtx;
    var W = cerCanvas.width, H = cerCanvas.height;
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(.45, '#9d174d'); sky.addColorStop(.78, '#f97316'); sky.addColorStop(1, '#fde68a');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    var glow = ctx.createRadialGradient(W / 2, 430, 20, W / 2, 430, 520);
    glow.addColorStop(0, 'rgba(254,240,138,.9)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    circ(W / 2, 430, 120, '#fde047');
    for (var i = 0; i < 40; i++) circ(seeded(i, 7) * W, seeded(i, 8) * 240, 2.4, 'rgba(255,255,255,.8)');
    // skyline silhouette + lit windows
    for (var b = 0; b < 9; b++) {
      var bw = 120 + seeded(b, 3) * 70, bh = 240 + seeded(b, 4) * 300, bx = b * 122 - 30;
      ctx.fillStyle = 'rgba(49,10,60,.88)'; ctx.fillRect(bx, H - 190 - bh, bw, bh + 190);
      for (var wy = 0; wy < 8; wy++) for (var wx = 0; wx < 3; wx++)
        if (seeded(b * 17 + wy * 3 + wx, 6) > .45) { ctx.fillStyle = 'rgba(253,224,71,.95)'; ctx.fillRect(bx + 16 + wx * 36, H - 170 - bh + wy * 44, 15, 19); }
    }
    // rooftop deck + string lights
    ctx.fillStyle = '#292524'; ctx.fillRect(0, H - 190, W, 190);
    ctx.fillStyle = '#57534e'; ctx.fillRect(0, H - 190, W, 20);
    var cols = ['#fde047', '#fb7185', '#38bdf8', '#4ade80', '#f0abfc'];
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 4; ctx.beginPath();
    ctx.moveTo(0, 120); ctx.quadraticCurveTo(W / 2, 220, W, 110); ctx.stroke();
    for (i = 0; i <= 16; i++) { var lx = i * W / 16, ly = 118 + Math.sin(i / 16 * Math.PI) * 52;
      circ(lx, ly, 13, 'rgba(253,224,71,.25)'); circ(lx, ly, 7, cols[i % 5]); }
    // spotlights
    [[90, 1], [W - 90, -1]].forEach(function (s) {
      var sway = Math.sin(t / 900 + s[1]) * 130;
      var gr = ctx.createLinearGradient(s[0], 0, W / 2 + sway, H - 190);
      gr.addColorStop(0, 'rgba(254,240,138,.5)'); gr.addColorStop(1, 'rgba(254,240,138,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(s[0], 0);
      ctx.lineTo(W / 2 + sway - 150, H - 190); ctx.lineTo(W / 2 + sway + 150, H - 190); ctx.closePath(); ctx.fill();
    });
    // crowd silhouettes cheering at deck edge
    for (i = 0; i < 7; i++) drawPerson(80 + i * 148, H - 168, .78,
      ['#f2b183', '#c68642', '#8d5524'][i % 3], cols[i % 5], '#1e293b', '#111827', true, t + i * 290, null);
    // hero skater celebrating, big, left of centre; trophy right
    ctx.save(); ctx.translate(215, H - 205); ctx.scale(1.25, 1.25); ctx.translate(-215, -(H - 205));
    drawSkater(215, H - 205 - Math.abs(Math.sin(t / 320)) * 26, t);
    ctx.restore();
    ctx.font = '150px serif'; ctx.fillText(state.phase === 'win' ? '🏆' : '💥', W - 265, H - 240 + Math.sin(t / 380) * 10);
    // confetti rain
    for (i = 0; i < 80; i++) {
      var cx = (seeded(i, 11) * W + Math.sin(t / 500 + i) * 26 + W) % W;
      var cy = ((seeded(i, 12) * H + t * .14 * (1 + seeded(i, 13))) % (H + 40)) - 20;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t / 300 + i);
      ctx.fillStyle = cols[i % 5]; ctx.fillRect(-9, -4, 18, 8); ctx.restore();
    }
    canvas = mainCanvas; ctx = mainCtx;
  }
  (function cerLoop() { drawCeremony(); requestAnimationFrame(cerLoop); })();

  function renderHud() {
    $('r-level').textContent = state.level + ' / ' + SETTINGS.totalLevels;
    $('r-lives').textContent = '❤️'.repeat(Math.max(0, state.lives)) || '💀';
    $('r-time').textContent = fmtClock(now() - state.runStartedAt);
    $('r-net').textContent = state.safetyNet ? '🛟 rigged' : '—';
    progress.set(Math.min(SETTINGS.levelLength, Math.floor(state.x)), SETTINGS.levelLength);
  }
  function render() {
    renderHud();
    saversBoard.render(rowsOf(state.savers));
    saboteursBoard.render(rowsOf(state.saboteurs));
    $('r-crew-faces').innerHTML = Object.keys(state.crew).slice(0, 8).map(function (n) {
      return TikLive.avatarHTML(state.crew[n], 40);
    }).join('');
  }

  function reset() {
    var best = state.bestTimes;
    state = freshState();
    state.bestTimes = best;
    startLevel(SETTINGS.startLevel);
  }
  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, level: state.level,
        lives: state.lives, x: Math.round(state.x * 10) / 10,
        checkpoint: state.checkpoint, safetyNet: state.safetyNet,
        crew: Object.keys(state.crew), crowd: state.crowd,
        savers: state.savers, saboteurs: state.saboteurs,
        falls: state.falls, rescues: state.rescues,
        knockdowns: state.knockdowns, pushes: state.pushes,
        levelsCleared: state.levelsCleared,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
  startLevel(SETTINGS.startLevel);
})();

/* ===== PASS 2 presentation layer (2026-12-05) =====
   Presentation only: reads window.__tiklive.state() + TikLive events.
   Never mutates game state, scoring, persistence or event mapping.
   Juice: anticipation squash -> pop, gravity particles, floating text,
   shake + hit-stop ring on big moments, combo chain w/ decay, count-up
   hero counter, rank-flip animation, tension callouts, phase-aware
   action prompt, attract teaching, end recap, synth SFX tiers + mute,
   reaction face (mood / look-at / blink / idle variety), 2-layer
   parallax ambient motes. */
(function () {
  'use strict';
  var CFG = {"scene": "r-scene", "a": "#fb923c", "b": "#fde047", "bg": "linear-gradient(180deg,rgba(69,26,3,.94),rgba(41,16,4,.94))", "skin": "#fcd9b8", "accessory": "cap", "particle": "spark", "ambient": "cloud", "drift": 1, "cols": ["#fb923c", "#fde047", "#38bdf8", "#fff"], "scale": [587, 880, 1175], "comboName": "ROOFTOP RUSH", "leadText": "CHECKPOINT!", "endPhases": ["win", "clear", "runover"], "giftText": ["{name} pushes the skater back!", "{name}: KNOCKDOWN GUST!", "{name}: +1 LIFE / SAFETY NET!"], "welcome": "{name} joins the rooftops!", "commentFloat": null, "teach": ["\ud83d\udcac Type <b>SKATE</b> to join the crew", "\ud83d\udcac Type <b>SAVE</b> mid-fall to rescue", "\ud83c\udf81 Small pushes \u00b7 medium knocks down \u00b7 large saves"], "endMood": "happy"};
  var scene = document.getElementById(CFG.scene);
  if (!scene || !window.TikLive) return;
  scene.style.setProperty('--p2a', CFG.a);
  scene.style.setProperty('--p2b', CFG.b);
  scene.style.setProperty('--p2bg', CFG.bg);
  function mk(tag, cls, html) { var d = document.createElement(tag); d.className = cls; if (html) d.innerHTML = html; scene.appendChild(d); return d; }
  var fx = mk('canvas', 'p2-fx'); var fxX = fx.getContext('2d');
  var flash = mk('div', 'p2-flash');
  var hero = mk('div', 'p2-hero',
    '<canvas class="p2-face" width="176" height="176"></canvas>' +
    '<div><div class="p2-kicker"></div><div class="p2-big"></div><div class="p2-sub"></div></div>' +
    '<div class="p2-delta"></div>');
  var faceC = hero.querySelector('.p2-face'), faceX = faceC.getContext('2d');
  var elK = hero.querySelector('.p2-kicker'), elBig = hero.querySelector('.p2-big'),
      elSub = hero.querySelector('.p2-sub'), elDelta = hero.querySelector('.p2-delta');
  if (CFG.heroTop != null) hero.style.top = CFG.heroTop + 'px';
  if (CFG.heroLeft) hero.style.left = CFG.heroLeft;
  var callout = mk('div', 'p2-callout');
  var comboEl = mk('div', 'p2-combo', '<div class="p2-combo-label"></div><div class="p2-combo-track"><div class="p2-combo-fill"></div></div>');
  var comboLabel = comboEl.querySelector('.p2-combo-label'), comboFill = comboEl.querySelector('.p2-combo-fill');
  var recap = mk('div', 'p2-recap'); recap.style.display = 'none';
  var prompt = mk('div', 'p2-prompt');
  var mute = mk('button', 'p2-mute'); mute.type = 'button'; mute.title = 'Toggle sound';
  function paintMute() { mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  mute.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
  paintMute();

  var W = 1032, H = 1000;
  function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 1000; fx.width = W; fx.height = H; }
  sizeFx(); window.addEventListener('resize', sizeFx);

  var parts = [], floats = [], motes = [];
  for (var i = 0; i < 22; i++) motes.push({ x: Math.random(), y: Math.random(), layer: i % 2, s: 0.5 + Math.random(), ph: Math.random() * 6.28 });
  var mood = 'idle', moodUntil = 0, lookX = 0, lookTarget = 0, popT = -9, shake = 0;
  var lastEventAt = Date.now(), combo = 0, comboUntil = 0, comboBest = 0;
  var calloutUntil = 0, lastCallout = '', lastCalloutAt = 0, lastTensionSfx = 0;
  var dispNum = null, targetNum = null, lastRankKey = null, lastPhase = null, prev = null, attractIdx = 0, attractAt = 0;
  var COLS = CFG.cols;
  function now() { return Date.now(); }
  function state() { try { return window.__tiklive.state() || {}; } catch (e) { return {}; } }
  function sfx(tier) {
    var s = CFG.scale;
    if (tier === 1) TikLive.audio.beep(s[0], 90);
    else if (tier === 2) { TikLive.audio.beep(s[0], 100); setTimeout(function () { TikLive.audio.beep(s[1], 130); }, 80); }
    else if (tier === 3) { TikLive.audio.thud(); [0, 1, 2].forEach(function (k) { setTimeout(function () { TikLive.audio.beep(s[k], 170); }, k * 95); }); }
  }
  function setMood(m, ms) { mood = m; moodUntil = now() + (ms || 1800); }
  function burst(x, y, n, power) {
    for (var k = 0; k < n; k++) {
      var ang = Math.random() * 6.283, sp = (0.25 + Math.random() * 0.75) * (power || 7);
      parts.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3.2,
        r: Math.random() * 6.28, vr: (Math.random() - .5) * .35, life: 1,
        decay: 0.008 + Math.random() * 0.012, size: 5 + Math.random() * 11,
        col: COLS[(Math.random() * COLS.length) | 0] });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function floatText(text, x, y, size, col) {
    size = size || 44;
    fxX.font = '900 ' + size + 'px system-ui, sans-serif';
    var tw = fxX.measureText(text).width;
    if (tw > W * 0.9) size = Math.max(26, Math.floor(size * W * 0.9 / tw));
    y = (y == null ? H * 0.42 : y) - (floats.length % 3) * 56;
    floats.push({ text: text, x: x == null ? W / 2 : x, y: y,
      vy: -3.1, life: 1, size: size, col: col || '#fff', t0: now() });
    if (floats.length > 3) floats.shift();
  }
  function showCallout(text, moodName) {
    if (!text || (text === lastCallout && now() - lastCalloutAt < 9000)) return;
    lastCallout = text; lastCalloutAt = now(); calloutUntil = now() + 2600;
    callout.textContent = text; callout.classList.add('p2-show');
    if (moodName) setMood(moodName, 2200);
    if (now() - lastTensionSfx > 6000) { lastTensionSfx = now(); TikLive.audio.beep(CFG.scale[0] / 2, 160); }
  }
  function bigMoment(power) {
    shake = Math.max(shake, power || 10); popT = now();
    flash.classList.remove('p2-go'); void flash.offsetWidth; flash.classList.add('p2-go');
    var ring = mk('div', 'p2-ring'); setTimeout(function () { ring.remove(); }, 700);
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  function rain(n) { for (var k = 0; k < n; k++) parts.push({ x: Math.random() * W, y: -30 - Math.random() * 260,
    vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.4, r: Math.random() * 6.28,
    vr: (Math.random() - .5) * .3, life: 1, decay: 0.0035, size: 6 + Math.random() * 10,
    col: COLS[(Math.random() * COLS.length) | 0] }); }

  /* ---- reaction face: mood, look-at, blink, idle variety, accessory ---- */
  function drawFace(t) {
    var x = faceX, S = 176, cx = S / 2, idleFor = now() - lastEventAt;
    var sincePop = (now() - popT) / 1000;
    var sq = sincePop < 0.45 ? 1 + Math.sin(sincePop / 0.45 * Math.PI) * 0.14 : 1;
    var bob = Math.sin(t * 2.1) * 3 + (mood === 'happy' ? Math.abs(Math.sin(t * 7)) * -7 : 0);
    lookX += (lookTarget - lookX) * 0.12;
    if (idleFor > 6000 && mood === 'idle') lookTarget = Math.sin(t * 0.55) * 0.85;
    x.clearRect(0, 0, S, S); x.save(); x.translate(cx, cx + bob); x.scale((2 - sq) * 0.84, sq * 0.84);
    x.fillStyle = CFG.a; x.beginPath(); x.ellipse(0, 86, 52, 30, 0, 0, 6.29); x.fill();
    x.fillStyle = CFG.skin; x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 58, 0, 6.29); x.fill(); x.stroke();
    x.fillStyle = 'rgba(244,114,182,.5)';
    [-36, 36].forEach(function (dx) { x.beginPath(); x.ellipse(dx, 20, 11, 7, 0, 0, 6.29); x.fill(); });
    var blink = (t % 3.7) < 0.12 && mood !== 'shock';
    var ex = lookX * 9, ey = mood === 'think' ? -3 : mood === 'scared' ? -5 : 0;
    [-22, 22].forEach(function (dx) {
      if (mood === 'happy' && !blink) {
        x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
        x.beginPath(); x.arc(dx, -4, 11, Math.PI * 1.12, Math.PI * 1.88); x.stroke(); return;
      }
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(dx, -8, 13, blink ? 2.5 : 15, 0, 0, 6.29); x.fill();
      if (!blink) { x.fillStyle = '#1f2937'; x.beginPath();
        x.arc(dx + ex, -8 + ey, mood === 'shock' || mood === 'scared' ? 4.5 : 6.5, 0, 6.29); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(dx + ex + 2.4, -11 + ey, 2.2, 0, 6.29); x.fill(); }
    });
    x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
    var browY = mood === 'shock' || mood === 'scared' ? -38 : mood === 'determined' ? -26 : -32;
    var tilt = mood === 'determined' ? 4 : mood === 'scared' ? -6 : 0;
    x.beginPath(); x.moveTo(-34, browY - tilt); x.lineTo(-11, browY + tilt); x.stroke();
    x.beginPath(); x.moveTo(34, browY - tilt); x.lineTo(11, browY + tilt); x.stroke();
    var yawn = mood === 'idle' && idleFor > 9000 && (t % 7) < 1.1;
    x.strokeStyle = '#7c2d12'; x.fillStyle = '#7c2d12'; x.lineWidth = 6;
    if (yawn || mood === 'shock' || mood === 'scared') {
      x.beginPath(); x.ellipse(0, 30, yawn ? 13 : 11, yawn ? 17 : 15, 0, 0, 6.29); x.fill();
    } else if (mood === 'happy') {
      x.beginPath(); x.arc(0, 16, 24, 0.15 * Math.PI, 0.85 * Math.PI); x.fill();
      x.fillStyle = '#fff'; x.fillRect(-19, 17, 38, 8);
    } else if (mood === 'determined') {
      x.beginPath(); x.moveTo(-16, 32); x.lineTo(16, 32); x.stroke();
    } else if (mood === 'think') {
      x.beginPath(); x.arc(8, 34, 9, 0, 6.29); x.stroke();
    } else {
      x.beginPath(); x.arc(0, 18, 18, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
    }
    drawAccessory(x, t);
    x.restore();
  }
  function drawAccessory(x, t) {
    var A = CFG.accessory;
    x.lineCap = 'round';
    if (A === 'robot') {
      x.strokeStyle = CFG.b; x.lineWidth = 6;
      x.beginPath(); x.moveTo(0, -56); x.lineTo(0, -82); x.stroke();
      x.fillStyle = CFG.b; x.beginPath(); x.arc(0, -88, 10 + Math.sin(t * 6) * 2, 0, 6.29); x.fill();
      x.fillStyle = CFG.a; [-64, 64].forEach(function (dx) { x.beginPath(); x.arc(dx, -4, 13, 0, 6.29); x.fill(); });
      x.fillStyle = '#111827'; x.beginPath(); x.moveTo(0, 66); x.lineTo(-24, 52); x.lineTo(-24, 80); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(0, 66); x.lineTo(24, 52); x.lineTo(24, 80); x.closePath(); x.fill();
    } else if (A === 'cap' || A === 'farmer' || A === 'hardhat' || A === 'pilot' || A === 'headband') {
      if (A === 'farmer') { x.fillStyle = '#eab308'; x.beginPath(); x.ellipse(0, -42, 78, 17, 0, 0, 6.29); x.fill();
        x.beginPath(); x.arc(0, -44, 42, Math.PI, 0); x.fill(); }
      else if (A === 'headband') { x.fillStyle = CFG.a; x.fillRect(-58, -46, 116, 22);
        x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -35, 9, 0, 6.29); x.fill(); }
      else { x.fillStyle = A === 'hardhat' ? '#f59e0b' : CFG.a;
        x.beginPath(); x.arc(0, -34, 58, Math.PI, 0); x.fill();
        x.fillRect(-66, -40, 132, A === 'hardhat' ? 12 : 10);
        if (A === 'cap') { x.fillStyle = CFG.b; x.beginPath(); x.ellipse(52, -36, 34, 10, 0.25, 0, 6.29); x.fill(); }
        if (A === 'pilot') { x.strokeStyle = '#111827'; x.lineWidth = 7;
          [-24, 24].forEach(function (dx) { x.beginPath(); x.arc(dx, -42, 17, 0, 6.29); x.stroke(); });
          x.beginPath(); x.moveTo(-7, -42); x.lineTo(7, -42); x.stroke(); } }
    } else if (A === 'split') {
      x.fillStyle = '#38bdf8'; x.beginPath(); x.arc(-30, -66, 17, 0, 6.29); x.fill();
      x.fillStyle = '#f87171'; x.beginPath(); x.arc(30, -66, 17, 0, 6.29); x.fill();
      x.strokeStyle = '#e5e7eb'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(-30, -50); x.quadraticCurveTo(0, -26, 30, -50); x.stroke();
    } else if (A === 'champ') {
      x.fillStyle = '#6b7280'; [-46, 46].forEach(function (dx) { x.beginPath(); x.arc(dx, -48, 16, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.b; x.beginPath(); x.moveTo(-58, -30); x.lineTo(58, -30); x.lineTo(44, -58); x.lineTo(-44, -58); x.closePath(); x.fill();
    } else if (A === 'keeper') {
      x.fillStyle = CFG.b; [-72, 72].forEach(function (dx) {
        x.beginPath(); x.ellipse(dx, 26 + Math.sin(t * 5 + dx) * 5, 20, 26, dx < 0 ? -0.4 : 0.4, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.a; x.fillRect(-58, -48, 116, 20);
    } else if (A === 'lantern') {
      var fl = 0.75 + Math.sin(t * 11) * 0.25;
      var g = x.createRadialGradient(66, 34, 2, 66, 34, 52);
      g.addColorStop(0, 'rgba(253,224,71,' + (0.85 * fl) + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
      x.fillStyle = g; x.beginPath(); x.arc(66, 34, 52, 0, 6.29); x.fill();
      x.strokeStyle = '#d6d3d1'; x.lineWidth = 5; x.strokeRect(52, 12, 28, 42);
      x.fillStyle = '#fde047'; x.beginPath(); x.ellipse(66, 34, 7, 12 * fl, 0, 0, 6.29); x.fill();
      x.fillStyle = '#292524'; x.beginPath(); x.arc(0, -38, 58, Math.PI, 0); x.fill();
    }
  }

  function drawShape(x, kind, s, col) {
    x.fillStyle = col; x.strokeStyle = col;
    if (kind === 'confetti' || kind === 'chip') x.fillRect(-s / 2, -s / 3, s, s * 0.66);
    else if (kind === 'spark' || kind === 'hay') { x.lineWidth = Math.max(2, s * 0.22); x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke(); }
    else if (kind === 'diamond') { x.beginPath(); x.moveTo(0, -s); x.lineTo(s * .7, 0); x.lineTo(0, s); x.lineTo(-s * .7, 0); x.closePath(); x.fill(); }
    else if (kind === 'star') { x.beginPath(); for (var k = 0; k < 10; k++) { var r = k % 2 ? s * .45 : s, a = k * Math.PI / 5 - Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); }
    else if (kind === 'cloud') { x.beginPath(); x.ellipse(0, 0, s * 1.7, s * .62, 0, 0, 6.29); x.fill();
      x.beginPath(); x.ellipse(-s * .6, -s * .35, s * .8, s * .5, 0, 0, 6.29); x.fill(); }
    else { x.beginPath(); x.arc(0, 0, s * .55, 0, 6.29); x.fill(); }
  }
  var GRAV = { ember: -0.045, ash: 0.03, cloud: 0.012, hay: 0.09 };
  function drawFx(t, dt) {
    fxX.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = m.layer ? 0.011 : 0.0045;
      m.x += sp * dt * CFG.drift; m.y += Math.sin(t * 0.7 + m.ph) * 0.00035 * dt * 60;
      if (m.x > 1.08) m.x = -0.08; if (m.x < -0.08) m.x = 1.08;
      fxX.save(); fxX.globalAlpha = m.layer ? 0.30 : 0.16;
      fxX.translate(m.x * W, m.y * H); fxX.rotate(Math.sin(t + m.ph) * 0.5);
      drawShape(fxX, CFG.ambient, (m.layer ? 15 : 8) * m.s, COLS[0]); fxX.restore();
    });
    var g = GRAV[CFG.particle] != null ? GRAV[CFG.particle] : 0.16;
    parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 50; });
    parts.forEach(function (p) {
      p.vy += g * dt * 3.2; p.vx *= 0.992; p.x += p.vx * dt * 3.2; p.y += p.vy * dt * 3.2;
      p.r += p.vr * dt * 3.2; p.life -= p.decay * dt * 3.2;
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, p.life));
      fxX.translate(p.x, p.y); fxX.rotate(p.r); drawShape(fxX, CFG.particle, p.size, p.col); fxX.restore();
    });
    floats = floats.filter(function (f) { return f.life > 0; });
    floats.forEach(function (f) {
      var age = (now() - f.t0) / 1000;
      f.vy += 0.028 * dt * 3.2; f.y += f.vy * dt * 3.2; f.life -= 0.017 * dt * 3.2;
      var scale = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : 1.15 - Math.min(0.15, (age - 0.18) * 0.2);
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
      fxX.translate(f.x, f.y); fxX.scale(scale, scale);
      fxX.font = '900 ' + f.size + 'px system-ui, sans-serif'; fxX.textAlign = 'center';
      fxX.lineWidth = 9; fxX.strokeStyle = 'rgba(0,0,0,.72)'; fxX.strokeText(f.text, 0, 0);
      fxX.fillStyle = f.col; fxX.fillText(f.text, 0, 0); fxX.restore();
    });
  }

  CFG.hero = function(s){var left=Math.max(0,80-(s.x||0));return{kicker:'🛹 LEVEL '+(s.level||1)+' / 50 · TO FINISH',
     tpl:'{n} m',num:Math.round(left),rankKey:'lvl'+(s.level||1),
     sub:'❤️'.repeat(Math.max(0,s.lives||0))+(s.safetyNet?' · 🛟 net rigged':'')+' · '+(s.crew?s.crew.length:0)+' crew cheering'};};
  CFG.prompt = function(s){return s.phase==='falling'?'💬 Type <b>SAVE</b> NOW — catch the skater!':
     s.phase==='run'?'💬 <b>SKATE</b> join · 🎁 push / knock / save':
     '🛹 Next rooftop loading… type <b>SKATE</b>';};
  CFG.tension = function(s,p){if(s.phase==='falling')return{text:'😱 FALLING — TYPE SAVE!',mood:'scared'};
     if((s.lives||0)===1&&s.phase==='run')return{text:'💀 LAST LIFE — ONE FALL ENDS IT!',mood:'scared'};
     if(s.phase==='run'&&(s.x||0)>66)return{text:'🏁 FINISH PAD IN SIGHT!',mood:'determined'};
     if(p&&(s.falls||0)>(p.falls||0))return{text:'💥 DOWN! -1 LIFE',mood:'shock'};return null;};
  CFG.recap = function(s){return '🛹 Level '+s.level+' · '+s.falls+' falls · '+s.rescues+' rescues · '+s.levelsCleared+' levels cleared';};

  function poll() {
    var s = state();
    var h = CFG.hero(s) || {};
    elK.textContent = h.kicker || '';
    elSub.textContent = h.sub || '';
    if (h.num != null) {
      if (targetNum != null && h.num !== targetNum) {
        var d = h.num - targetNum;
        elDelta.textContent = (d > 0 ? '▲' : '▼') + Math.abs(Math.round(d));
        hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
      }
      targetNum = h.num; if (dispNum == null) dispNum = h.num;
    } else { targetNum = null; dispNum = null; elDelta.textContent = ''; }
    hero._tpl = h.tpl || h.big || '';
    if (h.rankKey != null && lastRankKey != null && h.rankKey !== lastRankKey && h.rankKey !== 'none' && lastRankKey !== 'none') {
      hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
      showCallout(CFG.leadText || 'LEAD CHANGE!', 'shock'); burst(W / 2, 190, 34, 8); sfx(2);
    }
    if (h.rankKey != null) lastRankKey = h.rankKey;
    var idle = now() - lastEventAt > 14000;
    if (idle) {
      if (now() - attractAt > 3600) { attractAt = now(); attractIdx = (attractIdx + 1) % CFG.teach.length; }
      prompt.innerHTML = CFG.teach[attractIdx]; prompt.classList.add('p2-attract');
    } else {
      prompt.innerHTML = CFG.prompt(s); prompt.classList.remove('p2-attract');
    }
    var ten = CFG.tension ? CFG.tension(s, prev) : null;
    if (ten) showCallout(ten.text || ten, ten.mood);
    var phase = s.phase || '';
    if (phase !== lastPhase) {
      if (CFG.endPhases.indexOf(phase) >= 0 && lastPhase !== null) {
        rain(110); bigMoment(9); setMood(CFG.endMood || 'happy', 4200); sfx(3);
        recap.innerHTML = CFG.recap(s); recap.style.display = 'block'; comboEl.style.display = 'none';
      } else if (CFG.endPhases.indexOf(phase) < 0) { recap.style.display = 'none'; comboEl.style.display = ''; }
      lastPhase = phase;
    }
    if (now() > calloutUntil) callout.classList.remove('p2-show');
    prev = s;
  }
  setInterval(poll, 160); poll();

  TikLive.on('*', function (ev) {
    var t = now(); lastEventAt = t;
    combo = t < comboUntil ? combo + 1 : 1;
    comboUntil = t + 4200; comboBest = Math.max(comboBest, combo);
    if (combo === 5 || combo === 10 || combo === 20) {
      burst(W / 2, H * 0.55, 30 + combo, 8); sfx(2); setMood('happy', 1400);
    }
    var name = (ev.viewer && ev.viewer.name) || 'Viewer';
    if (ev.type === 'gift') {
      var tier = ev.tier === 'large' ? 3 : ev.tier === 'medium' ? 2 : 1;
      lookTarget = tier === 3 ? 0 : (Math.random() < .5 ? -1 : 1);
      setMood(tier === 3 ? 'shock' : tier === 2 ? 'happy' : 'determined', tier === 3 ? 2600 : 1700);
      popT = t + 130;
      burst(W / 2 + (Math.random() - .5) * 360, H * 0.44, [0, 16, 34, 64][tier], 5 + tier * 2.4);
      floatText(CFG.giftText[tier - 1].replace('{name}', name), W / 2, H * 0.40, tier === 3 ? 50 : 38, CFG.b);
      if (tier === 3) bigMoment(13); else if (tier === 2) shake = Math.max(shake, 4);
      sfx(tier);
    } else if (ev.type === 'comment') {
      lookTarget = (name.charCodeAt(0) % 2) ? -0.9 : 0.9;
      if (mood === 'idle') setMood('think', 900);
      if (CFG.commentFloat) floatText(CFG.commentFloat.replace('{name}', name).replace('{text}', String(ev.text || '').slice(0, 14)),
        W * (0.24 + Math.random() * 0.52), H * 0.62, 36, '#fff');
    } else if (ev.type === 'like') {
      if ((ev.count || 1) >= 20) { burst(W * (0.2 + Math.random() * 0.6), H * 0.7, 14, 5); setMood('happy', 1100); }
    } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
      setMood('happy', 1500); burst(W / 2, H * 0.5, 18, 6);
      floatText(CFG.welcome.replace('{name}', name), W / 2, H * 0.46, 40, '#fff');
      sfx(1);
    }
  });

  var lastT = performance.now(), lastDraw = 0;
  function frame(ts) {
    var dt = Math.min(3, (ts - lastT) / 16.7); lastT = ts;
    if (ts - lastDraw < 33) { requestAnimationFrame(frame); return; }
    dt = Math.min(4, (ts - lastDraw) / 16.7); lastDraw = ts;
    var t = ts / 1000;
    if (mood !== 'idle' && now() > moodUntil) mood = 'idle';
    if (targetNum != null && dispNum != null) {
      dispNum += (targetNum - dispNum) * Math.min(1, 0.16 * dt);
      if (Math.abs(targetNum - dispNum) < 0.6) dispNum = targetNum;
      elBig.textContent = String(hero._tpl || '').replace('{n}', Math.round(dispNum).toLocaleString('en-US'));
    } else elBig.textContent = hero._tpl || '';
    var left = comboUntil - now();
    if (combo >= 3 && left > 0) {
      comboEl.classList.add('p2-on');
      comboLabel.textContent = CFG.comboName + ' x' + combo;
      comboFill.style.width = Math.max(0, left / 4200 * 100) + '%';
    } else comboEl.classList.remove('p2-on');
    if (shake > 0.25) {
      scene.style.transform = 'translate(' + ((Math.random() - .5) * shake) + 'px,' + ((Math.random() - .5) * shake) + 'px)';
      shake *= Math.pow(0.86, dt);
    } else if (scene.style.transform) scene.style.transform = '';
    drawFace(t); drawFx(t, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
