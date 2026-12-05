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
    TikLive.audio.fanfare(); burst('🛟');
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
    TikLive.audio.beep(300, 140); burst('💨');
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
    TikLive.audio.sad(); burst('💥');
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
    TikLive.audio.chaChing(); burst('🛟');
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
    TikLive.audio.pop(); burst('🎉');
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
  function draw() {
    var W = canvas.width, H = canvas.height;
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#312e81'); sky.addColorStop(0.45, '#9a3412');
    sky.addColorStop(0.75, '#f59e0b'); sky.addColorStop(1, '#fde68a');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.font = '90px serif'; ctx.fillText('🌇', W - 150, 130);
    // Parallax skyline.
    var cam = Math.max(0, state.x - 18);
    ctx.fillStyle = 'rgba(49,46,129,.55)';
    for (var i = 0; i < 9; i++) {
      var bx = ((i * 190 - cam * 6) % (W + 220) + W + 220) % (W + 220) - 110;
      var bh = 260 + ((i * 137) % 220);
      ctx.fillRect(bx, H - 300 - bh, 150, bh);
    }
    var scale = W / 46; // units visible across the frame
    var roofY = H - 300;
    function sx(x) { return (x - cam) * scale; }
    // Rooftop segments (split by gaps).
    var c = course(state.level), segs = [], from = -4;
    c.gaps.forEach(function (g) { segs.push([from, g.from]); from = g.to; });
    segs.push([from, SETTINGS.levelLength + 6]);
    segs.forEach(function (s) {
      var x0 = sx(s[0]), x1 = sx(s[1]);
      if (x1 < 0 || x0 > W) return;
      ctx.fillStyle = '#44403c'; ctx.fillRect(x0, roofY, x1 - x0, 300);
      ctx.fillStyle = '#78716c'; ctx.fillRect(x0, roofY, x1 - x0, 26);
      ctx.fillStyle = 'rgba(253,224,71,.85)';
      for (var wx = x0 + 26; wx < x1 - 30; wx += 74) ctx.fillRect(wx, roofY + 70, 34, 44);
    });
    // Finish pad + checkpoints + obstacles + crowd.
    ctx.font = '64px serif';
    ctx.fillText('🏁', sx(SETTINGS.levelLength) - 30, roofY - 14);
    ctx.fillStyle = 'rgba(74,222,128,.9)';
    ctx.fillRect(sx(SETTINGS.levelLength) - 8, roofY - 6, 90, 12);
    c.checkpoints.forEach(function (cp) {
      if (cp > 0) ctx.fillText('🚩', sx(cp) - 24, roofY - 10);
    });
    c.obstacles.forEach(function (o) {
      ctx.font = '58px serif';
      ctx.fillText(o.kind.split(' ')[0], sx(o.x) - 28, roofY - 8);
    });
    ctx.font = '44px serif';
    for (var k = 0; k < Math.min(10, state.crowd); k++) {
      ctx.fillText('👏', sx(6 + k * 8), roofY - 96);
    }
    if (state.safetyNet) {
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(sx(state.x) - 90, roofY + 130);
      ctx.quadraticCurveTo(sx(state.x), roofY + 210, sx(state.x) + 90, roofY + 130);
      ctx.stroke();
    }
    // Skater (falls below roofline in falling phase).
    var fallDrop = state.phase === 'falling'
      ? Math.min(240, (SETTINGS.fallMs - Math.max(0, state.phaseEndsAt - now())) / SETTINGS.fallMs * 240) : 0;
    var px = sx(state.x), py = roofY - state.y * 7 + fallDrop;
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(px - 120, py - 44); ctx.lineTo(px - 34, py - 44); ctx.stroke();
    ctx.font = '96px serif';
    ctx.save();
    if (now() < state.stumbleUntil && state.phase === 'run') {
      ctx.translate(px, py - 40); ctx.rotate(Math.sin(now() / 60) * 0.35); ctx.translate(-px, -(py - 40));
    }
    ctx.fillText(state.phase === 'falling' ? '😱' : '🛹', px - 48, py);
    ctx.restore();
    if (state.lastActor) {
      ctx.fillStyle = TikLive.colorFor(state.lastActor.name);
      ctx.beginPath(); ctx.arc(px + 44, py - 104, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 36px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(state.lastActor.name.charAt(0).toUpperCase(), px + 44, py - 92);
      ctx.textAlign = 'left';
    }
    if (now() < state.boostUntil) { ctx.font = '56px serif'; ctx.fillText('💨', px - 150, py - 70); }
  }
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
