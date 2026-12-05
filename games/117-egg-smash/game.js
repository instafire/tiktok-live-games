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
  // Pass-2 juice (presentation only).
  var shakeUntil = 0, shakeAmp = 0, hitStopUntil = 0;
  var canvasFloats = [], prevBoardOrder = [], shownBoardVals = {};
  var hitCombo = 0, hitComboUntil = 0, lastComboHitAt = 0;
  var attractStep = 0, lastAttractAt = 0;
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(200, Math.min(832, x)), y: y,
      vy: -150, born: now(), life: 1600, color: color || '#fff', size: size || 46 });
    if (canvasFloats.length > 20) canvasFloats.shift();
  }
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
    addShake(16, 640); hitStopUntil = now() + 130;
    canvasFloat('🍳 SPLAT!', 516, 300, '#fde047', 92);
    $('es-ceremony-recap').textContent = '📊 Egg #' + state.eggNumber + ' recap: ' +
      state.hitsThisEgg + ' hits · ' + TikLive.fmtNum(state.totalGifts) + ' gifts · ' +
      TikLive.fmtNum(state.totalLikes) + ' likes · ' + state.strip.length + ' hitters';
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
    addShake(Math.min(15, 2.5 + hit.dmg * 1.15), hit.dmg >= 7 ? 520 : 300);
    if (hit.dmg >= 7) hitStopUntil = now() + 90;
    canvasFloat('−' + hit.dmg, 516 + (Math.random() - 0.5) * 260,
      250 + Math.random() * 60, hit.dmg >= 7 ? '#fca5a5' : '#fde68a',
      44 + hit.dmg * 4);
    hitCombo = (now() - lastComboHitAt < 2600) ? hitCombo + 1 : 1;
    lastComboHitAt = now(); hitComboUntil = now() + 2600;
    if (hitCombo >= 5) canvasFloat('🔥 HIT COMBO x' + hitCombo, 516, 140, '#fdba74', 52);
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
  var muteBtn = $('es-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
  $('es-btn-auto').addEventListener('click', function () {
    SETTINGS.idleAutoTap = !SETTINGS.idleAutoTap;
    this.textContent = '🤖 Idle tap: ' + (SETTINGS.idleAutoTap ? 'ON' : 'OFF');
    if (!SETTINGS.idleAutoTap) setStatus('🥚 Idle tap off — the egg waits for real hits.');
    render();
  });

  // ------------------------------------------------------------ drawing
  // Presentation only: a TV-studio stage, a character egg with a face
  // that panics as the cracks spread, drawn props and particles.
  // Nothing here mutates game state or touches the seeded rng.
  var sparks = [];              // shell chips / confetti / dust motes
  var lastFxAt = 0, lastDrawT = 0;
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  function ell(x, y, rx, ry, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
  }
  function star(x, y, r, rot, points) {
    ctx.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var rad = i % 2 ? r * 0.45 : r, a = rot + i * Math.PI / points;
      var px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function spawnBurst(x, y, n, colors, power, grav, size, shape) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random() * 0.9) * power;
      sparks.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.35,
        life: 0, ttl: 550 + Math.random() * 750, grav: grav,
        col: colors[Math.floor(Math.random() * colors.length)],
        size: size * (0.6 + Math.random() * 0.9), rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 0.02, shape: shape });
    }
    if (sparks.length > 340) sparks.splice(0, sparks.length - 340);
  }
  function stepSparks(dt) {
    sparks = sparks.filter(function (p) {
      p.life += dt; p.x += p.vx * dt / 16.7; p.y += p.vy * dt / 16.7;
      p.vy += p.grav * dt / 16.7; p.rot += p.vr * dt;
      if (p.life >= p.ttl) return false;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      ctx.fillStyle = p.col;
      if (p.shape === 'rect') ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      else if (p.shape === 'star') { star(0, 0, p.size, 0, 4); ctx.fill(); }
      else if (p.shape === 'shard') {
        ctx.beginPath(); ctx.moveTo(0, -p.size); ctx.lineTo(p.size * 0.8, p.size * 0.7);
        ctx.lineTo(-p.size * 0.7, p.size * 0.5); ctx.closePath(); ctx.fill();
      } else { ell(0, 0, p.size / 2, p.size / 2); ctx.fill(); }
      ctx.restore();
      return true;
    });
    ctx.globalAlpha = 1;
  }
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
      // a short offshoot twig halfway along longer cracks
      if (stage >= 2 && pts.length > 3) {
        var mid = pts[Math.floor(pts.length / 2)], ta = ang + (r() < 0.5 ? 1.1 : -1.1);
        lines.push([mid, [mid[0] + Math.cos(ta) * 52, mid[1] + Math.sin(ta) * 52],
          [mid[0] + Math.cos(ta + 0.5) * 92, mid[1] + Math.sin(ta + 0.5) * 92]]);
      }
    }
    return lines;
  }
  function eggPath(rx, ry) {
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx * 0.78, -ry, rx, -ry * 0.28, rx, ry * 0.22);
    ctx.bezierCurveTo(rx, ry * 0.78, rx * 0.55, ry, 0, ry);
    ctx.bezierCurveTo(-rx * 0.55, ry, -rx, ry * 0.78, -rx, ry * 0.22);
    ctx.bezierCurveTo(-rx, -ry * 0.28, -rx * 0.78, -ry, 0, -ry);
    ctx.closePath();
  }
  function drawCrown(x, y, s, t) {
    ctx.save(); ctx.translate(x, y + Math.sin(t / 420) * 6 * s); ctx.scale(s, s);
    ctx.rotate(Math.sin(t / 600) * 0.05);
    var g = ctx.createLinearGradient(0, -46, 0, 34);
    g.addColorStop(0, '#fbbf24'); g.addColorStop(0.5, '#f97316'); g.addColorStop(1, '#9a3412');
    ctx.fillStyle = g; ctx.strokeStyle = '#78350f'; ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-58, 30); ctx.lineTo(-64, -34); ctx.lineTo(-30, -6); ctx.lineTo(0, -52);
    ctx.lineTo(30, -6); ctx.lineTo(64, -34); ctx.lineTo(58, 30); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#dc2626'; rr(-58, 18, 116, 16, 7); ctx.fill();
    [[-64, -40, '#fde047'], [0, -58, '#fde047'], [64, -40, '#fde047']].forEach(function (p) {
      ctx.fillStyle = p[2]; ell(p[0], p[1], 10, 10); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3; ctx.stroke();
    });
    [['#ef4444', -32, 2], ['#38bdf8', 0, -8], ['#a78bfa', 32, 2]].forEach(function (p) {
      ctx.fillStyle = p[0]; ell(p[1], p[2], 10, 13); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ell(p[1] - 3, p[2] - 4, 3.5, 5); ctx.fill();
    });
    ctx.restore();
  }
  function drawGlove(x, y, s, flip, rot) {
    ctx.save(); ctx.translate(x, y); ctx.scale(flip * s, s); ctx.rotate(rot);
    ctx.fillStyle = '#f8fafc'; rr(-16, 26, 40, 30, 9); ctx.fill();       // cuff
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3; ctx.stroke();
    var g = ctx.createRadialGradient(-14, -22, 8, 0, 0, 62);
    g.addColorStop(0, '#fca5a5'); g.addColorStop(0.45, '#ef4444'); g.addColorStop(1, '#991b1b');
    ctx.fillStyle = g;
    ell(0, -4, 46, 50); ctx.fill();                                      // fist
    ell(38, 14, 20, 26, 0.5); ctx.fill();                                // thumb
    ctx.strokeStyle = 'rgba(127,29,29,.65)'; ctx.lineWidth = 4;
    [-24, -6, 12].forEach(function (fx) {                                // finger seams
      ctx.beginPath(); ctx.arc(fx, -34, 13, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
    });
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ell(-18, -30, 13, 20, -0.5); ctx.fill();
    ctx.restore();
  }
  function drawEggFace(stage, t, hitP) {
    var blink = (t % 3400) > 3250 && stage < 4;
    var dart = stage >= 4 ? Math.sin(t / 90) * 7 : Math.sin(t / 900) * 5;
    if (state.fx && t - state.fx.at < 700) {
      dart = state.fx.kind === 'spike' || state.fx.kind === 'studio' ? 13
        : state.fx.kind === 'tap' || state.fx.kind === 'welcome' ? -13 : dart;
    }
    var bigQueued = state.hitQueue.some(function (q) { return q.dmg >= 7; });
    if (bigQueued) dart = Math.sin(t / 60) * 10; // panicked tracking of the big ball
    var lookY = stage >= 3 ? -4 : 2;
    // brows — rising panic with the stage
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    var browLift = [0, -6, -14, -22, -30][stage];
    var browTilt = [4, -6, -14, -20, -26][stage];
    ctx.beginPath(); ctx.moveTo(-118, -118 + browLift);
    ctx.lineTo(-42, -118 + browLift + browTilt); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(118, -118 + browLift);
    ctx.lineTo(42, -118 + browLift + browTilt); ctx.stroke();
    // eyes
    [-80, 80].forEach(function (ex) {
      if (stage === 2 && hitP > 0) {                                     // dizzy X on impact
        ctx.strokeStyle = '#451a03'; ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(ex - 24, -84); ctx.lineTo(ex + 24, -36);
        ctx.moveTo(ex + 24, -84); ctx.lineTo(ex - 24, -36); ctx.stroke();
        return;
      }
      ctx.fillStyle = '#fff'; ell(ex, -58, 37, blink ? 6 : 43); ctx.fill();
      ctx.strokeStyle = 'rgba(146,64,14,.5)'; ctx.lineWidth = 4; ctx.stroke();
      if (!blink) {
        var pr = stage >= 3 ? 12 : 16;
        ctx.fillStyle = '#292524'; ell(ex + dart, -54 + lookY, pr, pr + 3); ctx.fill();
        ctx.fillStyle = '#fff'; ell(ex + dart - 5, -62 + lookY, 5.5, 5.5); ctx.fill();
        ell(ex + dart + 6, -46 + lookY, 3, 3); ctx.fill();
      }
    });
    // blush + freckle speckles
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ell(-138, 6, 34, 19, -0.15); ctx.fill(); ell(138, 6, 34, 19, 0.15); ctx.fill();
    ctx.fillStyle = 'rgba(217,119,6,.35)';
    [[-118, -16], [-100, -4], [104, -14], [122, -2]].forEach(function (p) {
      ell(p[0], p[1], 4.5, 4.5); ctx.fill();
    });
    // mouth by stage
    ctx.lineCap = 'round';
    if (stage === 0) {
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(0, 6, 46, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
      ctx.fillStyle = '#fff'; rr(-26, 34, 52, 15, 6); ctx.fill();        // grin teeth
    } else if (stage === 1) {
      ctx.fillStyle = '#7c2d12'; ell(0, 30, 17, 23); ctx.fill();
      ctx.fillStyle = '#fda4af'; ell(0, 42, 11, 9); ctx.fill();
    } else if (stage === 2) {
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 10; ctx.beginPath();
      for (var i = 0; i <= 6; i++) {
        var mx = -52 + i * 17.3, my = 30 + (i % 2 ? -11 : 11);
        if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
      }
      ctx.stroke();
    } else {
      var open = stage === 4 ? 46 + Math.sin(t / 70) * 7 : 34;           // scream / grimace
      ctx.fillStyle = '#7c2d12'; ell(0, 38, 42, open); ctx.fill();
      ctx.fillStyle = '#fff'; rr(-38, 38 - open + 2, 76, 17, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(120,53,15,.6)'; ctx.lineWidth = 3;
      [-19, 0, 19].forEach(function (tx) {
        ctx.beginPath(); ctx.moveTo(tx, 40 - open); ctx.lineTo(tx, 55 - open); ctx.stroke();
      });
      ctx.fillStyle = '#fda4af'; ell(0, 38 + open - 13, 25, 13); ctx.fill();
    }
    // sweat drops once leaking
    if (stage >= 2) {
      ctx.fillStyle = 'rgba(56,189,248,.9)';
      for (var d = 0; d < 3; d++) {
        var side = d % 2 ? 1 : -1;
        var fall = ((t / 6 + d * 130) % 190);
        var sx = side * (150 + d * 26), sy = -150 + fall;
        ctx.beginPath();
        ctx.moveTo(sx, sy - 20);
        ctx.quadraticCurveTo(sx + 13, sy + 6, sx, sy + 16);
        ctx.quadraticCurveTo(sx - 13, sy + 6, sx, sy - 20);
        ctx.fill();
      }
    }
    // bowtie — dressed for the show
    ctx.save(); ctx.translate(0, 128);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-58, -30); ctx.lineTo(-58, 30); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(58, -30); ctx.lineTo(58, 30); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ell(-36, -8, 12, 7, -0.4); ctx.fill(); ell(36, -8, 12, 7, 0.4); ctx.fill();
    ctx.fillStyle = '#991b1b'; ell(0, 0, 17, 19); ctx.fill();
    ctx.restore();
  }
  function drawStageBackdrop(w, h, t) {
    var bg = ctx.createRadialGradient(w / 2, 400, 60, w / 2, 560, 820);
    bg.addColorStop(0, '#fef9c3'); bg.addColorStop(0.38, '#fbbf24');
    bg.addColorStop(0.72, '#b45309'); bg.addColorStop(1, '#451a03');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    // slow-rotating show rays
    ctx.save(); ctx.translate(w / 2, 520); ctx.rotate(t / 26000);
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (var i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(900, -90); ctx.lineTo(900, 90);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // backdrop arch of marquee bulbs
    for (var b = 0; b <= 22; b++) {
      var a = Math.PI + (b / 22) * Math.PI;
      var bx = w / 2 + Math.cos(a) * 452, by = 560 + Math.sin(a) * 452;
      var on = Math.floor(t / 320 + b) % 2 === 0;
      ctx.fillStyle = on ? '#fde047' : '#b45309';
      ell(bx, by, on ? 13 : 10, on ? 13 : 10); ctx.fill();
      if (on) { ctx.fillStyle = 'rgba(253,224,71,.18)'; ell(bx, by, 21, 21); ctx.fill(); }
    }
    // spotlight cones
    [[130, 96, 1], [w - 130, 96, -1]].forEach(function (s) {
      var cone = ctx.createLinearGradient(s[0], s[1], w / 2, 620);
      cone.addColorStop(0, 'rgba(254,249,195,.5)'); cone.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.fillStyle = cone;
      ctx.beginPath(); ctx.moveTo(s[0], s[1]);
      ctx.lineTo(w / 2 - s[2] * 60, 860); ctx.lineTo(w / 2 + s[2] * 330, 860);
      ctx.closePath(); ctx.fill();
      ctx.save(); ctx.translate(s[0], s[1]); ctx.rotate(s[2] * 0.6);
      ctx.fillStyle = '#1f2937'; rr(-34, -26, 68, 52, 12); ctx.fill();
      ctx.fillStyle = '#fef9c3'; ell(0, 24, 26, 12); ctx.fill();
      ctx.restore();
    });
    // stage floor planks
    var floorY = 918;
    var fg = ctx.createLinearGradient(0, floorY, 0, h);
    fg.addColorStop(0, '#92400e'); fg.addColorStop(1, '#451a03');
    ctx.fillStyle = fg; ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 4;
    for (var p = -6; p <= 6; p++) {
      ctx.beginPath(); ctx.moveTo(w / 2 + p * 46, floorY);
      ctx.lineTo(w / 2 + p * 150, h); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, floorY + 52); ctx.lineTo(w, floorY + 52); ctx.stroke();
    ctx.fillStyle = 'rgba(253,224,71,.85)'; ctx.fillRect(0, floorY - 5, w, 7);
    // side curtains with folds + gold trim
    [0, 1].forEach(function (side) {
      var x0 = side ? w - 96 : 0;
      for (var f = 0; f < 4; f++) {
        var fx = x0 + (side ? 96 - (f + 1) * 24 : f * 24);
        var cg = ctx.createLinearGradient(fx, 0, fx + 24, 0);
        cg.addColorStop(0, '#7f1d1d'); cg.addColorStop(0.5, '#dc2626'); cg.addColorStop(1, '#7f1d1d');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(fx, 0); ctx.lineTo(fx + 24, 0);
        ctx.quadraticCurveTo(fx + 30, h * 0.55, fx + 16, h);
        ctx.lineTo(fx - 4, h);
        ctx.quadraticCurveTo(fx - 6, h * 0.55, fx, 0);
        ctx.fill();
      }
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(side ? w - 102 : 96, 0, 6, h);
      // tieback tassel
      var tx = side ? w - 88 : 88;
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(tx, 640); ctx.quadraticCurveTo(tx + (side ? 34 : -34), 700, tx, 752); ctx.stroke();
      ctx.fillStyle = '#fbbf24'; ell(tx, 766, 13, 22); ctx.fill();
    });
    // valance scallops across the top
    for (var v = 0; v < 9; v++) {
      var vx = 60 + v * 114;
      var vg = ctx.createLinearGradient(0, 0, 0, 96);
      vg.addColorStop(0, '#991b1b'); vg.addColorStop(1, '#dc2626');
      ctx.fillStyle = vg;
      ctx.beginPath(); ctx.arc(vx, 0, 62, 0, Math.PI); ctx.fill();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(vx, 0, 62, Math.PI * 0.08, Math.PI * 0.92); ctx.stroke();
    }
    // drifting dust motes in the light
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (var m = 0; m < 26; m++) {
      var mx = hash(m) * w, my = (hash(m + 40) * h + t / 90 * (0.4 + hash(m + 80))) % h;
      ell(mx + Math.sin(t / 700 + m) * 14, my, 3, 3); ctx.fill();
    }
  }
  function drawProps(w, t, trayY) {
    // left: pyramid of spare steel balls on a stand
    ctx.fillStyle = '#78350f'; rr(96, trayY + 34, 150, 20, 8); ctx.fill();
    ctx.fillRect(112, trayY + 54, 18, 66); ctx.fillRect(212, trayY + 54, 18, 66);
    [[128, 0], [176, 0], [224, 0], [152, -44], [200, -44], [176, -88]].forEach(function (p) {
      var g = ctx.createRadialGradient(p[0] - 12, trayY + p[1] - 14, 5, p[0], trayY + p[1], 34);
      g.addColorStop(0, '#f8fafc'); g.addColorStop(0.55, '#94a3b8'); g.addColorStop(1, '#334155');
      ctx.fillStyle = g; ell(p[0], trayY + p[1], 30, 30); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ell(p[0] - 11, trayY + p[1] - 13, 7, 10, -0.5); ctx.fill();
    });
    ctx.save(); ctx.translate(186, trayY - 168); ctx.rotate(-0.06);
    ctx.fillStyle = '#fef3c7'; rr(-86, -30, 172, 58, 12); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = '#7c2d12'; ctx.font = '900 26px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('STEEL BALLS', 0, 11); ctx.restore();
    // right: the golden crown waits on its pedestal
    var px = w - 171;
    ctx.fillStyle = 'rgba(124,45,18,.3)'; ell(px, trayY - 128, 104, 104); ctx.fill();
    var pg = ctx.createLinearGradient(px - 62, 0, px + 62, 0);
    pg.addColorStop(0, '#7c2d12'); pg.addColorStop(0.5, '#b45309'); pg.addColorStop(1, '#7c2d12');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.moveTo(px - 46, trayY - 62); ctx.lineTo(px + 46, trayY - 62);
    ctx.lineTo(px + 62, trayY + 118); ctx.lineTo(px - 62, trayY + 118); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#dc2626'; ell(px, trayY - 62, 74, 20); ctx.fill();
    ctx.fillStyle = '#991b1b'; ell(px, trayY - 56, 74, 18); ctx.fill();
    ctx.fillStyle = '#fde68a'; ctx.font = '900 27px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('WINNER', px, trayY + 22); ctx.fillText('TAKES IT', px, trayY + 56);
    drawCrown(px, trayY - 118, 1.05, t);
    if (Math.random() < 0.25) {
      spawnBurst(px + (Math.random() - 0.5) * 130, trayY - 140 + (Math.random() - 0.5) * 70,
        1, ['#fde047', '#fff7ed'], 0.5, -0.012, 15, 'star');
    }
  }
  function drawTray(w, trayY, stage, t) {
    // pedestal stem + base
    var sg = ctx.createLinearGradient(w / 2 - 60, 0, w / 2 + 60, 0);
    sg.addColorStop(0, '#334155'); sg.addColorStop(0.5, '#cbd5e1'); sg.addColorStop(1, '#334155');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.moveTo(w / 2 - 42, trayY + 40); ctx.lineTo(w / 2 + 42, trayY + 40);
    ctx.lineTo(w / 2 + 86, trayY + 128); ctx.lineTo(w / 2 - 86, trayY + 128);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#475569'; ell(w / 2, trayY + 132, 150, 26); ctx.fill();
    ctx.fillStyle = '#94a3b8'; ell(w / 2, trayY + 124, 150, 24); ctx.fill();
    // tray dish with rim, bolts and a brushed-steel sheen
    ctx.fillStyle = '#334155'; ell(w / 2, trayY + 44, 402, 76); ctx.fill();
    var steel = ctx.createLinearGradient(0, trayY - 34, 0, trayY + 58);
    steel.addColorStop(0, '#f1f5f9'); steel.addColorStop(0.45, '#aebfd2');
    steel.addColorStop(0.8, '#64748b'); steel.addColorStop(1, '#475569');
    ctx.fillStyle = steel; ell(w / 2, trayY, 402, 74); ctx.fill();
    ctx.fillStyle = '#7d93ad'; ell(w / 2, trayY - 4, 356, 58); ctx.fill();
    var inner = ctx.createRadialGradient(w / 2 - 90, trayY - 22, 30, w / 2, trayY, 380);
    inner.addColorStop(0, '#e8eef5'); inner.addColorStop(1, '#8fa5bc');
    ctx.fillStyle = inner; ell(w / 2, trayY - 4, 338, 52); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(w / 2, trayY - 6, 368, 62, 0, Math.PI * 1.06, Math.PI * 1.5); ctx.stroke();
    ctx.fillStyle = '#334155';
    for (var i = 0; i < 9; i++) {
      var a = Math.PI * (0.08 + i * 0.105);
      ell(w / 2 + Math.cos(a) * 378, trayY + Math.sin(a) * 62, 8, 6); ctx.fill();
    }
    if (stage >= 3) {                                                    // leaked yolk pool
      ctx.fillStyle = 'rgba(245,158,11,.92)';
      ell(w / 2, trayY - 8, 118 + stage * 30, 30); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ell(w / 2 - 34, trayY - 16, 74, 22); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.65)'; ell(w / 2 - 62, trayY - 24, 26, 8, -0.2); ctx.fill();
    }
  }
  function draw() {
    var w = canvas.width, h = canvas.height;
    var t = now();
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 480);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    var dt = Math.min(80, t - (lastDrawT || t)); lastDrawT = t;
    var stage = crackStage();
    var trayY = 856, eggX = w / 2, eggY = 512;
    drawStageBackdrop(w, h, t);
    // crane beam the egg hangs from
    ctx.fillStyle = '#1f2937'; rr(70, 58, w - 140, 30, 10); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    for (var s = 0; s < 12; s++) {
      ctx.save(); ctx.translate(96 + s * 76, 73); ctx.rotate(0.6);
      ctx.fillRect(-9, -15, 18, 30); ctx.restore();
    }
    ctx.fillStyle = '#374151'; rr(eggX - 52, 48, 104, 52, 12); ctx.fill();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 5; ctx.stroke();
    drawTray(w, trayY, stage, t);
    drawProps(w, t, trayY);

    var sway = Math.sin(t / 1400) * 0.032;
    var wob = Math.sin(t / 52) * 0.085 * state.wobble;
    var hitP = state.fx && t - state.fx.at < 650 ? (t - state.fx.at) / 650 : 0;
    // impact burst the moment a hit lands
    if (state.fx && state.fx.at !== lastFxAt) {
      lastFxAt = state.fx.at;
      var big = state.fx.kind === 'bigball';
      var ix = state.fx.kind === 'spike' || state.fx.kind === 'studio' ? eggX + 218
        : state.fx.kind === 'tap' || state.fx.kind === 'welcome' ? eggX - 228 : eggX;
      var iy = state.fx.kind === 'ball' || big || state.fx.kind === 'shareball'
        ? eggY - 272 : eggY - 96;
      spawnBurst(ix, iy, big ? 42 : 24,
        ['#fff7ed', '#fde68a', '#d6a860', '#f59e0b'], big ? 7.5 : 5, 0.16, 17, 'shard');
      spawnBurst(ix, iy, 12, ['#fde047', '#ffffff'], 4.2, 0.02, 20, 'star');
    }

    if (state.phase === 'ceremony') {
      if (Math.random() < 0.7) {
        spawnBurst(140 + Math.random() * (w - 280), 130 + Math.random() * 160, 3,
          ['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#ffffff'], 1.6, 0.09, 19, 'rect');
      }
      // yolk splat with a dizzy face
      ctx.fillStyle = '#f59e0b'; ell(w / 2, trayY - 10, 318, 56); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ell(w / 2 - 30, trayY - 30, 196, 58); ctx.fill();
      ctx.fillStyle = '#f59e0b'; ell(w / 2 - 30, trayY - 44, 104, 46); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ell(w / 2 - 78, trayY - 66, 40, 14, -0.3); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      [-58, 2].forEach(function (ex) {
        ctx.beginPath();
        ctx.moveTo(w / 2 + ex - 16, trayY - 66); ctx.lineTo(w / 2 + ex + 16, trayY - 34);
        ctx.moveTo(w / 2 + ex + 16, trayY - 66); ctx.lineTo(w / 2 + ex - 16, trayY - 34);
        ctx.stroke();
      });
      ctx.beginPath(); ctx.arc(w / 2 - 28, trayY - 6, 26, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      // jagged shell halves flung to the sides
      [-1, 1].forEach(function (side) {
        ctx.save(); ctx.translate(w / 2 + side * 318, trayY - 66); ctx.rotate(side * 0.85);
        var sh = ctx.createRadialGradient(-30, -50, 14, 0, 0, 190);
        sh.addColorStop(0, '#ffffff'); sh.addColorStop(1, '#d6a860');
        ctx.fillStyle = sh; ctx.strokeStyle = 'rgba(146,64,14,.6)'; ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(-128, 30);
        ctx.bezierCurveTo(-128, -110, -60, -168, 0, -168);
        ctx.bezierCurveTo(60, -168, 128, -110, 128, 30);
        var teeth = 7;
        for (var i = teeth; i >= 0; i--) {
          ctx.lineTo(-128 + (256 / teeth) * i, 30 + (i % 2 ? 34 : -6));
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      });
      ctx.fillStyle = 'rgba(124,45,18,.45)'; ell(w / 2, 300, 200, 158); ctx.fill();
      drawCrown(w / 2, 300, 1.9, t);
    } else {
      // chain links + hook, swinging with the egg
      var hangX = eggX + Math.sin(sway + wob) * 230;
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 9;
      for (var link = 0; link < 5; link++) {
        var ly = 104 + link * 30;
        var lx = hangX + (eggX - hangX) * (link / 5);
        ctx.save(); ctx.translate(lx, ly); ctx.rotate(link % 2 ? 0.5 : -0.5);
        ell(0, 0, 13, 19); ctx.stroke(); ctx.restore();
      }
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 11; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(eggX, eggY - 292, 30, Math.PI * 0.9, Math.PI * 2.25); ctx.stroke();
      ctx.fillStyle = '#92400e'; ell(eggX, eggY - 316, 15, 15); ctx.fill();

      // the egg character
      ctx.save();
      ctx.translate(eggX, eggY - 300);
      ctx.rotate(sway + wob);
      var dropAge = t - state.eggSpawnedAt;
      var dropY = dropAge < 750 ? -Math.pow(1 - dropAge / 750, 2) * 340 : 0;
      var tremble = state.hitQueue.some(function (q) { return q.dmg >= 7; })
        ? Math.sin(t / 34) * 3.2 : 0;
      ctx.translate(tremble, 300 + Math.sin(t / 620) * 5 + dropY);
      var squash = 1 + Math.sin(t / 620) * 0.012 - state.wobble * Math.sin(t / 52) * 0.03;
      ctx.scale(2 - squash > 1.06 ? 1.03 : 1 / Math.sqrt(squash), squash);
      // dangling orange feet
      [-1, 1].forEach(function (side) {
        var kick = Math.sin(t / 300 + (side > 0 ? Math.PI : 0)) * (6 + stage * 5);
        ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 17; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(side * 82, 292); ctx.lineTo(side * 92, 330 + kick); ctx.stroke();
        ctx.fillStyle = '#f97316';
        [-22, 0, 22].forEach(function (toe) {
          ell(side * 92 + toe, 342 + kick, 17, 10, toe / 60); ctx.fill();
        });
      });
      var shell = ctx.createRadialGradient(-96, -150, 40, 0, 10, 380);
      shell.addColorStop(0, '#ffffff'); shell.addColorStop(0.5, '#fff7dd');
      shell.addColorStop(0.85, '#f3d9a4'); shell.addColorStop(1, '#d6a860');
      ctx.fillStyle = shell; eggPath(254, 320); ctx.fill();
      ctx.strokeStyle = 'rgba(146,64,14,.55)'; ctx.lineWidth = 6; ctx.stroke();
      ctx.save(); eggPath(254, 320); ctx.clip();
      // speckles + warm shading low on the shell
      ctx.fillStyle = 'rgba(217,119,6,.16)';
      for (var sp = 0; sp < 30; sp++) {
        var sa = hash(sp + state.eggNumber * 57) * 6.28, sr2 = 90 + hash(sp + 90) * 165;
        ell(Math.cos(sa) * sr2, Math.sin(sa) * sr2 * 1.18, 5 + hash(sp + 7) * 8, 4 + hash(sp + 3) * 6);
        ctx.fill();
      }
      var shade = ctx.createLinearGradient(0, 90, 0, 320);
      shade.addColorStop(0, 'rgba(180,83,9,0)'); shade.addColorStop(1, 'rgba(180,83,9,.34)');
      ctx.fillStyle = shade; ctx.fillRect(-260, 80, 520, 250);
      if (stage >= 3) {                                                  // yolk seeping out
        ctx.fillStyle = 'rgba(245,158,11,.88)';
        ell(38, 138, 96, 138, 0.18); ctx.fill();
        ctx.fillStyle = 'rgba(251,191,36,.92)';
        ell(-78, 74, 48, 86, -0.2); ctx.fill(); ell(96, 30, 34, 62, 0.3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ell(6, 84, 30, 52, 0.2); ctx.fill();
      }
      if (stage > 0) {
        ctx.lineCap = 'round';
        crackLines(stage).forEach(function (pts) {
          ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = (stage >= 3 ? 8 : 6) + 3;
          ctx.beginPath();
          pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0] + 3, p[1] + 3); else ctx.lineTo(p[0] + 3, p[1] + 3); });
          ctx.stroke();
          ctx.strokeStyle = 'rgba(69,26,3,.9)'; ctx.lineWidth = stage >= 3 ? 8 : 6;
          ctx.beginPath();
          pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
          ctx.stroke();
        });
      }
      ctx.restore();
      // gloss highlight
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ell(-102, -168, 46, 104, -0.34); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ell(-128, -238, 17, 30, -0.34); ctx.fill();
      drawEggFace(stage, t, hitP);
      // arms + boxing gloves over the shell edge (flail grows with damage)
      var flail = Math.sin(t / (stage >= 3 ? 110 : 340)) * (0.14 + stage * 0.09 + state.wobble * 0.5);
      [-1, 1].forEach(function (side) {
        var gx = side * 308, gy = 30 + side * flail * 130;
        ctx.strokeStyle = '#92400e'; ctx.lineWidth = 38; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(side * 205, 104);
        ctx.quadraticCurveTo(side * 288, 126, gx, gy + 36); ctx.stroke();
        ctx.strokeStyle = '#e8b06a'; ctx.lineWidth = 27;
        ctx.beginPath(); ctx.moveTo(side * 205, 104);
        ctx.quadraticCurveTo(side * 288, 126, gx, gy + 36); ctx.stroke();
        drawGlove(gx, gy, 1.06, side, side * flail);
      });
      ctx.restore();

      if (stage >= 3) {                                                  // drips to the tray
        ctx.fillStyle = '#f59e0b';
        for (var d = 0; d < 3; d++) {
          var dy = ((t / 6 + d * 110) % 170);
          var dxp = eggX - 76 + d * 76;
          ctx.beginPath();
          ctx.moveTo(dxp, eggY + 292 + dy * 0.32 - 18);
          ctx.quadraticCurveTo(dxp + 13, eggY + 292 + dy * 0.32 + 8, dxp, eggY + 292 + dy * 0.32 + 18);
          ctx.quadraticCurveTo(dxp - 13, eggY + 292 + dy * 0.32 + 8, dxp, eggY + 292 + dy * 0.32 - 18);
          ctx.fill();
        }
        if (Math.random() < 0.3) {
          spawnBurst(eggX + (Math.random() - 0.5) * 200, trayY - 16, 2,
            ['#fbbf24', '#f59e0b'], 1.7, 0.14, 11, 'dot');
        }
      }

      // impact fx: drawn spike lance, steel ball, or welcome glove
      if (state.fx && hitP > 0) {
        var jab = Math.sin(hitP * Math.PI);
        if (state.fx.kind === 'spike' || state.fx.kind === 'studio') {
          var tipX = eggX + 218 + (1 - jab) * 260, tipY = eggY - 96;
          ctx.save(); ctx.translate(tipX, tipY); ctx.rotate(0.32);
          ctx.fillStyle = '#78350f'; rr(120, -13, 300, 26, 12); ctx.fill();   // shaft
          ctx.fillStyle = '#92400e'; rr(150, -13, 26, 26, 6); ctx.fill();
          ctx.fillStyle = '#f59e0b'; rr(96, -34, 30, 68, 10); ctx.fill();     // guard
          var blade = ctx.createLinearGradient(0, -20, 0, 20);
          blade.addColorStop(0, '#f8fafc'); blade.addColorStop(0.5, '#94a3b8'); blade.addColorStop(1, '#475569');
          ctx.fillStyle = blade;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(104, -21); ctx.lineTo(104, 21);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(100, -8); ctx.stroke();
          ctx.restore();
          drawGlove(tipX + 330, tipY + 96, 1.15, 1, 0.5);
          ctx.fillStyle = '#fde047'; star(eggX + 222, eggY - 96, 62 * jab + 12, t / 130, 8); ctx.fill();
          ctx.fillStyle = '#fff7ed'; star(eggX + 222, eggY - 96, 34 * jab + 6, -t / 160, 8); ctx.fill();
        } else if (state.fx.kind === 'ball' || state.fx.kind === 'bigball' ||
                   state.fx.kind === 'shareball') {
          var big2 = state.fx.kind === 'bigball';
          var br = big2 ? 118 : 78;
          var by = 96 + (eggY - 272 - 96) * Math.min(1, hitP * 1.7);
          for (var tr = 1; tr <= 4; tr++) {                              // motion trail
            ctx.fillStyle = 'rgba(148,163,184,' + (0.3 - tr * 0.06) + ')';
            ell(eggX, by - tr * 46, br * (1 - tr * 0.13), br * (1 - tr * 0.13)); ctx.fill();
          }
          ctx.fillStyle = 'rgba(0,0,0,.28)'; ell(eggX, eggY - 238, br * 0.8, 20); ctx.fill();
          var grad = ctx.createRadialGradient(eggX - br * 0.38, by - br * 0.42, 8, eggX, by, br);
          grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.45, '#cbd5e1');
          grad.addColorStop(0.8, '#64748b'); grad.addColorStop(1, '#1e293b');
          ctx.fillStyle = grad; ell(eggX, by, br, br); ctx.fill();
          ctx.strokeStyle = 'rgba(15,23,42,.55)'; ctx.lineWidth = 5; ctx.stroke();
          ctx.strokeStyle = 'rgba(71,85,105,.8)'; ctx.lineWidth = 7;     // equator seam + rivets
          ctx.beginPath(); ctx.ellipse(eggX, by, br * 0.97, br * 0.34, 0, 0, Math.PI); ctx.stroke();
          ctx.fillStyle = '#334155';
          for (var rv = 0; rv < 7; rv++) {
            var ra = Math.PI * (0.12 + rv * 0.127);
            ell(eggX + Math.cos(ra) * br * 0.9, by + Math.sin(ra) * br * 0.31, 7, 7); ctx.fill();
          }
          ctx.fillStyle = 'rgba(255,255,255,.9)';
          ell(eggX - br * 0.42, by - br * 0.5, br * 0.17, br * 0.26, -0.5); ctx.fill();
          if (big2) {
            ctx.fillStyle = '#dc2626'; ctx.font = '900 44px system-ui'; ctx.textAlign = 'center';
            ctx.fillText('BIG', eggX, by + 16);
          }
          if (hitP > 0.5) {
            ctx.fillStyle = '#fde047'; star(eggX, eggY - 252, 86, t / 120, 9); ctx.fill();
            ctx.fillStyle = '#fff7ed'; star(eggX, eggY - 252, 48, -t / 150, 9); ctx.fill();
          }
        } else {
          var hx = eggX - 330 + jab * 104;
          drawGlove(hx, eggY - 52, 1.5, -1, -0.35 + jab * 0.3);
          ctx.fillStyle = '#f472b6';
          var heartS = 26 + jab * 16;
          ctx.save(); ctx.translate(eggX - 216, eggY - 168 - jab * 26); ctx.scale(heartS / 30, heartS / 30);
          ctx.beginPath();
          ctx.moveTo(0, 22);
          ctx.bezierCurveTo(-38, -6, -22, -34, 0, -16);
          ctx.bezierCurveTo(22, -34, 38, -6, 0, 22);
          ctx.fill(); ctx.restore();
          ctx.fillStyle = '#fde047'; star(eggX - 226, eggY - 84, 44 * jab + 8, t / 140, 7); ctx.fill();
        }
        // named damage pill
        ctx.font = '900 42px system-ui'; ctx.textAlign = 'center';
        var label = state.fx.name + '  −' + state.fx.dmg;
        var tw = ctx.measureText(label).width + 56;
        ctx.fillStyle = 'rgba(69,26,3,.9)'; rr(eggX - tw / 2, 196, tw, 62, 31); ctx.fill();
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.fillText(label, eggX, 240);
      }
    }
    stepSparks(dt);
    // soft vignette to seat the scene
    var vg2 = ctx.createRadialGradient(w / 2, h / 2, h * 0.42, w / 2, h / 2, h * 0.78);
    vg2.addColorStop(0, 'rgba(0,0,0,0)'); vg2.addColorStop(1, 'rgba(0,0,0,.3)');
    ctx.fillStyle = vg2; ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'left';
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 150 * age * age;
      var pop = age < 0.14 ? 0.5 + (age / 0.14) * 0.65 : 1.15 - Math.min(0.15, (age - 0.14) * 0.24);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy); ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(69,26,3,.92)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    if (hitCombo >= 5 && t < hitComboUntil) {
      ctx.fillStyle = 'rgba(69,26,3,.78)';
      rr(w / 2 - 150, 168, 300, 20, 10); ctx.fill();
      ctx.fillStyle = '#fb923c';
      rr(w / 2 - 150, 168, 300 * Math.max(0, (hitComboUntil - t) / 2600), 20, 10); ctx.fill();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ render / tick
  function render() {
    $('es-hp').textContent = state.hp + ' / ' + SETTINGS.eggHp;
    $('es-hits').textContent = state.hitsThisEgg;
    $('es-broken').textContent = state.eggsBroken;
    $('es-crown').textContent = state.breaker ? '👑 ' + state.breaker : '—';
    hpBar.set(state.hp, SETTINGS.eggHp);
    hpBar.setValueText(state.hp + ' HP · ' + (STAGE_NAMES[crackStage()] || 'broken') +
      ' · egg #' + state.eggNumber);
    likeBar.set(state.likeProgress, SETTINGS.likeTapEvery);
    likeBar.setValueText(state.likeProgress + ' / ' + SETTINGS.likeTapEvery +
      ' likes to a tap');
    hittersBoard.render(boardRows());
    var brows = boardRows();
    var bels = $('es-hitters').querySelectorAll('.tl-lb-row');
    brows.forEach(function (r, i) {
      var shown = shownBoardVals[r.name];
      if (shown == null) shown = r.value;
      shown += (r.value - shown) * 0.4;
      if (Math.abs(r.value - shown) < 1) shown = r.value;
      shownBoardVals[r.name] = shown;
      if (!bels[i]) return;
      var vEl = bels[i].querySelector('.tl-lb-value');
      if (vEl) vEl.textContent = TikLive.fmtNum(Math.round(shown));
      var prev = prevBoardOrder.indexOf(r.name);
      if (prev > i) {
        bels[i].style.background = 'rgba(253,224,71,.45)';
        var rk = bels[i].querySelector('.tl-lb-rank');
        if (rk) rk.textContent = (i + 1) + '▲';
      }
    });
    prevBoardOrder = brows.map(function (r) { return r.name; });
    updateTensionAttractPrompt();
    var fw = $('es-fame');
    fw.innerHTML = state.hallOfFame.length
      ? state.hallOfFame.map(function (f) {
          return '<div class="es-fame-row">👑 ' + TikLive.escapeHtml(f.name) +
            ' <span style="opacity:.75">egg #' + f.egg + '</span></div>';
        }).join('')
      : '<div class="tl-lb-empty">Break the egg to enter</div>';
  }
  function updateTensionAttractPrompt() {
    var msg = '';
    if (state.phase === 'hanging') {
      var bigQ = state.hitQueue.filter(function (q) { return q.dmg >= 7; })[0];
      if (state.hp <= 3 && state.hp > 0)
        msg = '👑 ' + state.hp + ' HP — THE NEXT HIT TAKES THE CROWN!';
      else if (state.hp <= 10)
        msg = '🥚 ' + state.hp + ' HP left — one BIG ball could end it!';
      else if (bigQ)
        msg = '🔴 BIG steel ball incoming from ' + bigQ.name + '!';
      else if (state.hitQueue.length >= 4)
        msg = '💥 ' + state.hitQueue.length + ' hits queued — keep them coming!';
    }
    var tEl = $('es-tension');
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    var cta = $('es-cta');
    if (state.phase === 'ceremony')
      cta.innerHTML = '👑 Next egg dropping — queued hits carry over. Comment <b>hit</b> to join!';
    else if (state.hp <= 10)
      cta.innerHTML = '👑 FINAL HITS — comment <b>hit</b> or send a 🎁 ball to take the crown!';
    else
      cta.innerHTML = '💬 “hit” / “smash” = spike · 🎁 steel ball (large = BIG) · ❤️ likes tap · 🔁 share ball';
    var attract = $('es-attract');
    if (state.phase === 'hanging' && state.hitsThisEgg === 0 && !state.strip.length) {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [['🗡️', 'Comment HIT', 'every spike chips the egg'],
          ['🎁', 'Gifts drop steel balls', 'large gift = BIG ball, 10 damage'],
          ['👑', 'Final hit wins', 'break the egg, take the golden crown']];
        $('es-attract-emoji').textContent = lines[attractStep][0];
        $('es-attract-big').textContent = lines[attractStep][1];
        $('es-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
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
      if (state.hitQueue.length && t >= state.nextHitAt && t >= hitStopUntil) {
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
