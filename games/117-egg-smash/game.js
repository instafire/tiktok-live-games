/* Egg Smash — giant egg over a steel tray. Viewers hit it by name:
   "hit"/"smash" comments swing the spike, gifts drop the steel ball,
   likes tap, shares drop a ball, follows welcome-tap. Cracks spread
   in stages, yolk leaks, and whoever lands the breaking hit is
   crowned on screen. Then a new egg drops and the loop restarts. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every value the prompt flags "not stated / suggested default" is an
  // editable entry here. TEST-SHORTENED values keep the real-stream
  // value in the comment beside them.
  var SETTINGS = {
    gameId: '117-egg-smash',
    eggHp: 32,                    // TEST-SHORTENED (real: 100 HP per egg;
                                  // raise this, not the damage values)
    commentHitDamage: 1,          // spike strike ("hit" / "smash")
    giftDamage: { small: 5, medium: 7, large: 10 }, // steel ball by
                                  // tier; prompt default gift=5, large=10,
                                  // medium interpolated. Large also drops
                                  // a visible BIG ball.
    likeTapEvery: 50,             // every 50 likes = one tap…
    likeTapDamage: 1,             // …credited to the window's top liker
    followTapDamage: 1,           // welcome tap, follower's name
    shareBallDamage: 5,           // share = steel-ball hit for sharer
    hitCooldownMs: 3000,          // per-viewer comment-hit cooldown
    hitGapMs: 200,                // global hit-rate cap: hits queue FIFO
                                  // and land one per gap, never dropped;
                                  // overflow carries onto the next egg
    ceremonyMs: 4500,             // TEST-SHORTENED (real: 10000 crown
                                  // ceremony before the new egg drops)
    crackStages: [0.01, 0.34, 0.67, 0.9], // damage fraction thresholds:
                                  // hairline / spiderweb / leaking /
                                  // critical (yolk dripping)
    eggTimerMs: 0,                // optional per-egg timer; 0 = off
                                  // (prompt default). On expiry the egg
                                  // is swapped uncrowned.
    hallOfFameSize: 5,            // crown holders shown / kept
    hitterStripSize: 8,           // named hitters shown on the strip
    // Unattended fallback: if nobody hits for idleTapMs the studio
    // spike taps once so an OBS source never stalls forever. Streamer
    // spike (Space/button) always pre-empts and resets the idle clock;
    // gifts never trigger the fallback (they reset the clock instead).
    idleAutoTap: true,
    idleTapMs: 25000,             // real-stream suggestion: 45000
    idleTapDamage: 1,
    rngSeed: 117,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var STAGE_NAMES = ['pristine', 'hairline cracks', 'spiderweb cracks',
    'yolk leaking', 'CRITICAL — about to break'];
  var HIT_LABEL = { spike: '🗡️ spike', ball: '⚪ steel ball',
    bigball: '🔴 BIG steel ball', tap: '👆 tap', welcome: '👋 welcome tap',
    shareball: '⚪ share ball', studio: '🤖 studio spike' };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'hanging',           // hanging -> ceremony -> hanging …
      eggNumber: 1,
      hp: SETTINGS.eggHp,
      hitsThisEgg: 0,
      eggsBroken: 0,              // persisted
      breaker: null,              // name of current/last breaker
      hallOfFame: [],             // [{name, egg}] newest first, persisted
      damageBy: {},               // session damage per viewer, persisted
      viewers: {},
      strip: [],                  // hitter names, first-action order
      hitQueue: [],               // FIFO hits, overflow carries over
      nextHitAt: 0,
      lastHitAt: Date.now(),
      eggSpawnedAt: Date.now(),
      ceremonyEndsAt: 0,
      fx: null,                   // {kind, name, at} last impact visual
      wobble: 0,                  // impact wobble amplitude, decays
      likeWindow: {},             // likes per viewer in current window
      likeProgress: 0,            // likes banked toward the next tap
      lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      blockedHits: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var hittersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var hpBar = TikLive.progressBar('🥚 EGG HP');
  var likeBar = TikLive.progressBar('❤️ LIKE TAP');
  var $ = function (id) { return document.getElementById(id); };
  $('es-feed').appendChild(feed.root);
  $('es-hitters').appendChild(hittersBoard.root);
  $('es-hp-bar').appendChild(hpBar.root);
  $('es-like-bar').appendChild(likeBar.root);
  var canvas = $('es-canvas');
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
  function setStatus(t) { $('es-status').textContent = t; }
  function setMoment(t) { $('es-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('es-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer) {
    if (!state.viewers[viewer.name]) {
      state.viewers[viewer.name] = { name: viewer.name,
        photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
      // First action per viewer: name goes on the hitters strip.
      if (state.strip.indexOf(viewer.name) === -1) {
        state.strip.push(viewer.name);
        if (state.strip.length > SETTINGS.hitterStripSize) state.strip.shift();
        renderStrip();
      }
    } else if (viewer.photoUrl) {
      state.viewers[viewer.name].photoUrl = viewer.photoUrl;
    }
    return state.viewers[viewer.name];
  }
  function damageFraction() {
    return Math.max(0, Math.min(1, 1 - state.hp / SETTINGS.eggHp));
  }
  function crackStage() {
    if (state.phase === 'ceremony') return 5;
    var f = damageFraction(), stage = 0;
    SETTINGS.crackStages.forEach(function (th, i) { if (f >= th) stage = i + 1; });
    return stage;
  }
  function boardRows() {
    return Object.keys(state.damageBy).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: Math.round(state.damageBy[name]) };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function confetti(n) {
    var fx = $('es-fx');
    var glyphs = ['👑', '✨', '🎉', '🍳', '⭐'];
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'es-fall';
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
    el.className = 'es-float';
    el.textContent = text;
    el.style.left = (30 + rng() * 40) + '%';
    el.style.top = (30 + rng() * 22) + '%';
    $('es-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 2700);
  }
  function renderStrip() {
    $('es-strip').innerHTML = state.strip.map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return '<span class="es-chip">' + TikLive.avatarHTML(v, 30) +
        TikLive.escapeHtml(name) + '</span>';
    }).join('');
  }

  // ------------------------------------------------------------ egg lifecycle
  function spawnEgg(reason) {
    state.phase = 'hanging';
    state.hp = SETTINGS.eggHp;
    state.hitsThisEgg = 0;
    state.eggSpawnedAt = now();
    state.lastHitAt = now();
    state.fx = null;
    state.wobble = 0;
    $('es-ceremony').classList.add('hidden');
    setBanner('🥚 EGG #' + state.eggNumber + ' — COMMENT “HIT” TO SMASH IT!');
    setStatus(reason || '🥚 A fresh egg drops over the steel tray. Who breaks this one?');
    setMoment('🗡️ hit/smash spike · 🎁 gift ball · ❤️ ' +
      SETTINGS.likeTapEvery + ' likes tap · 🔁 share ball · ➕ follow tap');
    feed.push({ text: '🥚 Egg #' + state.eggNumber + ' dropped — ' +
      SETTINGS.eggHp + ' HP' });
    TikLive.audio.pop();
    render();
  }
  function breakEgg(breakerName) {
    state.phase = 'ceremony';
    state.hp = 0;
    state.breaker = breakerName;
    state.eggsBroken++;
    state.hallOfFame.unshift({ name: breakerName, egg: state.eggNumber });
    state.hallOfFame = state.hallOfFame.slice(0, SETTINGS.hallOfFameSize);
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    var v = state.viewers[breakerName] || { name: breakerName, photoUrl: '' };
    setBanner('👑 ' + breakerName.toUpperCase() + ' BROKE THE EGG! 👑', 'broken');
    setStatus('🍳 SPLAT! Yolk everywhere — ' + breakerName + ' takes the golden crown!');
    $('es-ceremony-avatar').innerHTML = TikLive.avatarHTML(v, 170);
    $('es-ceremony-sub').textContent = '👑 ' + breakerName +
      ' broke egg #' + state.eggNumber + ' with hit #' + state.hitsThisEgg + '!';
    var top = boardRows()[0];
    $('es-ceremony-stand').innerHTML =
      '🍳 Eggs broken this session: <b>' + state.eggsBroken + '</b><br>' +
      '💥 Top hitter: <b>' + TikLive.escapeHtml(top ? top.name : '—') + '</b> (' +
      (top ? top.value : 0) + ' damage)<br>' +
      '🥚 Next egg drops in a few seconds — queued hits carry over!';
    $('es-ceremony').classList.remove('hidden');
    feed.push({ viewer: v, text: '👑 BROKE THE EGG — crowned!' });
    TikLive.audio.thud();
    TikLive.audio.fanfare();
    confetti(28);
    save();
    render();
  }
  function applyHit(hit) {
    var before = crackStage();
    state.hp = Math.max(0, state.hp - hit.dmg);
    state.hitsThisEgg++;
    state.lastHitAt = now();
    state.damageBy[hit.name] = (state.damageBy[hit.name] || 0) + hit.dmg;
    state.fx = { kind: hit.kind, name: hit.name, at: now(), dmg: hit.dmg };
    state.wobble = Math.min(1, 0.35 + hit.dmg * 0.09);
    state.lastEvent = 'hit:' + hit.kind + ':' + hit.name;
    var v = state.viewers[hit.name] || { name: hit.name, photoUrl: '' };
    floatingText((HIT_LABEL[hit.kind] || '💥') + ' ' + hit.name + ' −' + hit.dmg);
    if (hit.kind === 'ball' || hit.kind === 'bigball' || hit.kind === 'shareball') {
      TikLive.audio.thud();
      TikLive.audio.beep(hit.kind === 'bigball' ? 220 : 330, 220);
    } else if (hit.kind === 'tap' || hit.kind === 'welcome') {
      TikLive.audio.pop();
    } else {
      TikLive.audio.beep(1180, 70); // spike "thock"
      TikLive.audio.thud();
    }
    if (state.hp <= 0) {
      feed.push({ viewer: v, text: (HIT_LABEL[hit.kind] || '💥') +
        ' final hit −' + hit.dmg });
      breakEgg(hit.name);
      return;
    }
    var after = crackStage();
    if (after > before) {
      setBanner('🥚 ' + STAGE_NAMES[after].toUpperCase() + ' — ' +
        state.hp + ' HP LEFT!', 'cracked');
      setStatus('💥 ' + hit.name + ' hit for ' + hit.dmg + ' — ' +
        STAGE_NAMES[after] + '! The egg is giving way…');
      TikLive.audio.beep(180, 320); // creak
    } else {
      setStatus('💥 ' + hit.name + ' ' + (HIT_LABEL[hit.kind] || 'hit') +
        ' −' + hit.dmg + ' HP · ' + state.hp + ' HP left (' +
        STAGE_NAMES[after] + ')');
    }
    feed.push({ viewer: v, text: (HIT_LABEL[hit.kind] || '💥') + ' −' + hit.dmg +
      ' · ' + state.hp + ' HP' });
    render();
  }
  function queueHit(name, kind, dmg) {
    // Paid hits never drop: everything queues FIFO, lands one per
    // hitGapMs while an egg hangs, and carries onto the next egg.
    state.hitQueue.push({ name: name, kind: kind, dmg: dmg });
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').trim().toLowerCase();
    if (text === 'hit' || text === 'smash' || text.indexOf('hit ') === 0 ||
        text.indexOf('smash ') === 0) {
      if (state.cooldowns.check('hit:' + viewer.name, SETTINGS.hitCooldownMs)) {
        state.lastEvent = 'comment-hit:' + viewer.name;
        queueHit(viewer.name, 'spike', SETTINGS.commentHitDamage);
      } else {
        state.blockedHits++;
        state.lastEvent = 'cooldown:' + viewer.name;
        feed.push({ viewer: viewer, text: '⏳ spike cooling down (' +
          Math.round(SETTINGS.hitCooldownMs / 1000) + 's)' });
        render();
      }
    } else {
      state.lastEvent = 'comment:' + viewer.name;
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
      render();
    }
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    state.likeProgress += batch;
    while (state.likeProgress >= SETTINGS.likeTapEvery) {
      state.likeProgress -= SETTINGS.likeTapEvery;
      // Credit the top liker of the window; window then resets.
      var topName = null, topCount = -1;
      Object.keys(state.likeWindow).forEach(function (n) {
        if (state.likeWindow[n] > topCount) { topCount = state.likeWindow[n]; topName = n; }
      });
      state.likeWindow = {};
      if (topName) {
        setMoment('❤️ ' + SETTINGS.likeTapEvery + ' likes — like-hammer tap for ' + topName + '!');
        queueHit(topName, 'tap', SETTINGS.likeTapDamage);
      }
    }
    render();
  });
  TikLive.on('like', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    var n = ev.count || 1;
    state.likeWindow[viewer.name] = (state.likeWindow[viewer.name] || 0) + n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    var viewer = rememberViewer(ev.viewer); // unjoined gifters register
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var kind = tier === 'large' ? 'bigball' : 'ball';
    state.lastEvent = 'gift:' + tier + ':' + viewer.name;
    setMoment('🎁 ' + viewer.name + ' sent a ' + tier + ' gift — ' +
      HIT_LABEL[kind] + ' incoming (−' + SETTINGS.giftDamage[tier] + ' HP)!');
    feed.push({ viewer: viewer, text: '🎁 ' + tier + ' gift (' +
      TikLive.fmtNum(ev.coins || 0) + ' coins) — steel ball!' });
    queueHit(viewer.name, kind, SETTINGS.giftDamage[tier]);
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    feed.push({ viewer: viewer, text: '➕ followed — welcome tap!' });
    queueHit(viewer.name, 'welcome', SETTINGS.followTapDamage);
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    setMoment('🔁 ' + viewer.name + ' shared — steel ball for the sharer!');
    feed.push({ viewer: viewer, text: '🔁 shared — steel-ball hit!' });
    queueHit(viewer.name, 'shareball', SETTINGS.shareBallDamage);
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    floatingText('👋 ' + viewer.name + ' — comment HIT!');
    feed.push({ viewer: viewer, text: '👋 joined the smash' });
    render();
  });

  // ------------------------------------------------------------ streamer input
  function streamerSpike() {
    rememberViewer({ name: 'Streamer', photoUrl: '' });
    state.lastHitAt = now(); // streamer input pre-empts the idle fallback
    state.lastEvent = 'streamer-spike';
    queueHit('Streamer', 'spike', SETTINGS.commentHitDamage);
  }
  function streamerNewEgg() {
    if (state.phase === 'ceremony') {
      state.eggNumber++;
      spawnEgg('🥚 Streamer dropped the next egg early. Comment HIT!');
    } else {
      state.eggNumber++;
      spawnEgg('🥚 Streamer swapped in a fresh egg. Comment HIT!');
    }
  }
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { streamerSpike(); e.preventDefault(); }
    else if (e.key === 'n' || e.key === 'N') streamerNewEgg();
  });
  $('es-btn-spike').addEventListener('click', streamerSpike);
  $('es-btn-new').addEventListener('click', streamerNewEgg);
  $('es-btn-auto').addEventListener('click', function () {
    SETTINGS.idleAutoTap = !SETTINGS.idleAutoTap;
    this.textContent = '🤖 Idle tap: ' + (SETTINGS.idleAutoTap ? 'ON' : 'OFF');
    if (!SETTINGS.idleAutoTap) setStatus('🥚 Idle tap off — the egg waits for real hits.');
    render();
  });

  // ------------------------------------------------------------ drawing
  // Deterministic crack polylines per stage (seeded, stable per egg).
  function crackLines(stage) {
    var lines = [];
    var seed = SETTINGS.rngSeed + state.eggNumber * 7919;
    function r() {
      seed = (seed + 0x6D2B79F5) >>> 0;
      var t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var branches = [0, 2, 6, 11, 16][Math.min(4, stage)] || 0;
    for (var i = 0; i < branches; i++) {
      var ang = r() * Math.PI * 2;
      var x = Math.cos(ang) * 60, y = Math.sin(ang) * 40 - 60;
      var pts = [[x, y]];
      var steps = 3 + Math.floor(r() * 4);
      for (var s = 0; s < steps; s++) {
        ang += (r() - 0.5) * 1.5;
        x += Math.cos(ang) * (46 + r() * 60);
        y += Math.sin(ang) * (46 + r() * 60);
        pts.push([x, y]);
      }
      lines.push(pts);
    }
    return lines;
  }
  function draw() {
    var w = canvas.width, h = canvas.height;
    var t = now();
    // studio backdrop + spotlight
    var bg = ctx.createRadialGradient(w / 2, 380, 80, w / 2, 520, 760);
    bg.addColorStop(0, '#fef9c3');
    bg.addColorStop(0.55, '#f59e0b');
    bg.addColorStop(1, '#7c2d12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.font = '54px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('💡', 120, 190); ctx.fillText('💡', w - 120, 190);
    ctx.fillText('✨', 210, 300); ctx.fillText('✨', w - 210, 330);
    // steel tray
    var trayY = 872;
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.ellipse(w / 2, trayY + 46, 400, 74, 0, 0, Math.PI * 2);
    ctx.fill();
    var steel = ctx.createLinearGradient(0, trayY - 30, 0, trayY + 60);
    steel.addColorStop(0, '#e2e8f0'); steel.addColorStop(0.5, '#94a3b8');
    steel.addColorStop(1, '#64748b');
    ctx.fillStyle = steel;
    ctx.beginPath();
    ctx.ellipse(w / 2, trayY, 400, 72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(w / 2, trayY - 4, 360, 58, 0, Math.PI * 1.08, Math.PI * 1.55);
    ctx.stroke();

    var stage = crackStage();
    var sway = Math.sin(t / 1400) * 0.035;
    var wob = Math.sin(t / 55) * 0.09 * state.wobble;
    var eggX = w / 2, eggY = 520;
    if (state.phase === 'ceremony') {
      // broken shell halves + yolk pool on the tray
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.ellipse(w / 2, trayY - 6, 300, 52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.ellipse(w / 2 - 40, trayY - 18, 130, 40, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '190px system-ui';
      ctx.fillText('🍳', w / 2, trayY - 30);
      ctx.save();
      ctx.translate(w / 2 - 300, trayY - 60); ctx.rotate(-0.7);
      ctx.font = '150px system-ui'; ctx.fillText('🥚', 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(w / 2 + 300, trayY - 60); ctx.rotate(0.7);
      ctx.font = '150px system-ui'; ctx.fillText('🥚', 0, 0);
      ctx.restore();
      ctx.font = '120px system-ui';
      ctx.fillText('👑', w / 2, 330 + Math.sin(t / 400) * 14);
    } else {
      // chain + hook
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 10;
      ctx.setLineDash([16, 12]);
      ctx.beginPath();
      ctx.moveTo(eggX + Math.sin(sway + wob) * 240, 60);
      ctx.lineTo(eggX, eggY - 300);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '64px system-ui';
      ctx.fillText('🪝', eggX, eggY - 268);
      // glossy egg, wobbling around its hang point
      ctx.save();
      ctx.translate(eggX, eggY - 300);
      ctx.rotate(sway + wob);
      ctx.translate(0, 300);
      var shell = ctx.createRadialGradient(-90, -130, 40, 0, 0, 360);
      shell.addColorStop(0, '#ffffff');
      shell.addColorStop(0.55, '#fef3c7');
      shell.addColorStop(1, '#d6a860');
      ctx.fillStyle = shell;
      ctx.beginPath();
      ctx.ellipse(0, 0, 252, 318, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(146,64,14,.55)'; ctx.lineWidth = 6; ctx.stroke();
      // gloss highlight
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.beginPath();
      ctx.ellipse(-96, -150, 52, 110, -0.35, 0, Math.PI * 2);
      ctx.fill();
      // cracks, clipped to the shell
      if (stage > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, 0, 252, 318, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.strokeStyle = 'rgba(69,26,3,.85)';
        ctx.lineWidth = stage >= 3 ? 6 : 4;
        crackLines(stage).forEach(function (pts) {
          ctx.beginPath();
          pts.forEach(function (p, i) {
            if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
          });
          ctx.stroke();
        });
        if (stage >= 3) { // yolk leaking through the cracks
          ctx.fillStyle = 'rgba(245,158,11,.85)';
          ctx.beginPath();
          ctx.ellipse(30, 120, 90, 130, 0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(251,191,36,.9)';
          ctx.beginPath();
          ctx.ellipse(-70, 60, 46, 80, -0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
      // yolk drips onto the tray when leaking / critical
      if (stage >= 3) {
        ctx.fillStyle = '#f59e0b';
        for (var d = 0; d < 3; d++) {
          var dy = ((t / 7 + d * 90) % 150);
          ctx.beginPath();
          ctx.ellipse(eggX - 70 + d * 70, eggY + 300 + dy * 0.35, 13, 20, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.ellipse(w / 2, trayY - 8, 120 + stage * 26, 26, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // impact fx: spike jab or steel-ball drop, named
      if (state.fx && t - state.fx.at < 650) {
        var p = (t - state.fx.at) / 650;
        if (state.fx.kind === 'spike' || state.fx.kind === 'studio') {
          var sx = eggX + 330 - Math.sin(p * Math.PI) * 150;
          ctx.save();
          ctx.translate(sx, eggY - 90); ctx.rotate(2.35);
          ctx.font = '170px system-ui';
          ctx.fillText('🗡️', 0, 0);
          ctx.restore();
          ctx.font = '84px system-ui';
          ctx.fillText('💥', eggX + 215, eggY - 110);
        } else if (state.fx.kind === 'ball' || state.fx.kind === 'bigball' ||
                   state.fx.kind === 'shareball') {
          var big = state.fx.kind === 'bigball';
          var by = 120 + (eggY - 330 - 120) * Math.min(1, p * 1.6);
          var grad = ctx.createRadialGradient(eggX - 30, by - 30, 8, eggX, by, big ? 120 : 78);
          grad.addColorStop(0, '#f8fafc'); grad.addColorStop(0.6, '#94a3b8');
          grad.addColorStop(1, '#334155');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(eggX, by, big ? 118 : 76, 0, Math.PI * 2);
          ctx.fill();
          if (p > 0.55) {
            ctx.font = (big ? 130 : 92) + 'px system-ui';
            ctx.fillText('💥', eggX, eggY - 240);
          }
        } else {
          ctx.font = '96px system-ui';
          ctx.fillText(state.fx.kind === 'welcome' ? '👋' : '👆',
            eggX - 300 + Math.sin(p * Math.PI) * 90, eggY - 40);
          ctx.font = '72px system-ui';
          ctx.fillText('💢', eggX - 225, eggY - 90);
        }
        ctx.font = '900 40px system-ui';
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 7;
        var label = state.fx.name + ' −' + state.fx.dmg;
        ctx.strokeText(label, eggX, 168);
        ctx.fillText(label, eggX, 168);
      }
    }
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ render / tick
  function render() {
    $('es-hp').textContent = state.hp + ' / ' + SETTINGS.eggHp;
    $('es-hits').textContent = state.hitsThisEgg;
    $('es-broken').textContent = state.eggsBroken;
    $('es-crown').textContent = state.breaker ? '👑 ' + state.breaker : '—';
    hpBar.set(state.hp, SETTINGS.eggHp);
    hpBar.setValueText(state.hp + ' HP · ' + STAGE_NAMES[crackStage()] +
      ' · egg #' + state.eggNumber);
    likeBar.set(state.likeProgress, SETTINGS.likeTapEvery);
    likeBar.setValueText(state.likeProgress + ' / ' + SETTINGS.likeTapEvery +
      ' likes to a tap');
    hittersBoard.render(boardRows());
    var fw = $('es-fame');
    fw.innerHTML = state.hallOfFame.length
      ? state.hallOfFame.map(function (f) {
          return '<div class="es-fame-row">👑 ' + TikLive.escapeHtml(f.name) +
            ' <span style="opacity:.75">egg #' + f.egg + '</span></div>';
        }).join('')
      : '<div class="tl-lb-empty">Break the egg to enter</div>';
  }
  var lastTick = now();
  setInterval(function () {
    var t = now();
    lastTick = t;
    if (state.wobble > 0) state.wobble = Math.max(0, state.wobble - 0.03);
    if (state.phase === 'ceremony') {
      if (t >= state.ceremonyEndsAt) {
        state.eggNumber++;
        spawnEgg(); // queued hits now land on the fresh egg
      }
    } else {
      // hit queue pacing (global rate cap; overflow never drops)
      if (state.hitQueue.length && t >= state.nextHitAt) {
        state.nextHitAt = t + SETTINGS.hitGapMs;
        applyHit(state.hitQueue.shift());
      }
      // unattended fallback — only when the room has gone quiet
      if (SETTINGS.idleAutoTap && state.phase === 'hanging' &&
          !state.hitQueue.length && t - state.lastHitAt >= SETTINGS.idleTapMs) {
        state.lastHitAt = t;
        rememberViewer({ name: 'Studio Spike', photoUrl: '' });
        feed.push({ text: '🤖 quiet room — studio spike taps the egg' });
        queueHit('Studio Spike', 'studio', SETTINGS.idleTapDamage);
      }
      // optional per-egg timer (default off)
      if (SETTINGS.eggTimerMs > 0 && state.phase === 'hanging' &&
          t - state.eggSpawnedAt >= SETTINGS.eggTimerMs) {
        state.eggNumber++;
        spawnEgg('⏰ Time! That egg survived — a fresh one drops. Comment HIT!');
      }
    }
    draw();
    render();
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      eggsBroken: state.eggsBroken,
      eggNumber: state.eggNumber,
      breaker: state.breaker,
      hallOfFame: state.hallOfFame,
      damageBy: state.damageBy
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved) {
    state.eggsBroken = saved.eggsBroken || 0;
    state.eggNumber = saved.eggNumber || 1;
    state.breaker = saved.breaker || null;
    state.hallOfFame = saved.hallOfFame || [];
    state.damageBy = saved.damageBy || {};
    spawnEgg('🥚 Welcome back — egg #' + state.eggNumber +
      ' hangs fresh. ' + state.eggsBroken + ' broken so far. Comment HIT!');
  } else {
    spawnEgg('🥚 The egg hangs over the steel tray, swaying. Comment HIT or SMASH!');
  }
  renderStrip();
  render();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      state = freshState();
      store.clear();
      $('es-ceremony').classList.add('hidden');
      renderStrip();
      spawnEgg('🥚 Fresh egg, fresh crown race. Comment HIT or SMASH!');
      render();
    },
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        eggNumber: state.eggNumber,
        hp: state.hp,
        eggHp: SETTINGS.eggHp,
        crackStage: crackStage(),
        crackStageName: STAGE_NAMES[crackStage()],
        hitsThisEgg: state.hitsThisEgg,
        eggsBroken: state.eggsBroken,
        breaker: state.breaker,
        hallOfFame: state.hallOfFame.map(function (f) { return f.name; }),
        hitQueue: state.hitQueue.length,
        blockedHits: state.blockedHits,
        likeProgress: state.likeProgress,
        hitters: state.strip.slice(),
        outcome: state.phase === 'ceremony' ? 'broken-by-' + state.breaker : null,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
