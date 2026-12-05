/* Blade Arena — every viewer enters as a spinning saw blade with
   their photo as the hub. Blades drift, clash and chip each other's
   durability; gifts grant spin-up / sharp edge / shield / golden
   blade. Last blade standing (or highest durability at the timer)
   is crowned champion, then the next round auto-starts. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '114-blade-arena',
    // Round structure (suggested defaults — not stated on the page).
    // TEST-SHORTENED so lobby + battle + crowning fits the harness;
    // real-stream values in the comments.
    lobbyMs: 4500,                // real: 30000
    lobbyMinMs: 2200,             // real: 10000 before early start
    minBladesEarlyStart: 4,       // 4+ blades can start early
    minBladesToBattle: 2,
    battleMs: 9500,               // real: 180000 (3-minute rounds)
    ceremonyMs: 6500,             // real: 10000 crown display
    // Unattended fallback: rounds auto-start, auto-crown at the
    // timer and auto-advance so OBS never stalls. Streamer Space/E
    // pre-empts at any moment. Set false and lobbies/ceremonies wait
    // for the streamer. Gifts never trigger the fallback.
    autoStartNextRound: true,
    // Arena + blades (suggested defaults).
    arenaCap: 24,                 // overflow queues for next round
    bladeRadius: 62,
    lateJoinRadius: 52,           // battle joiners enter smaller
    lateJoinDurabilityFactor: 0.75,
    durability: 70,               // TEST scale (real: 100)
    baseDamage: 5.5,              // per clash, scaled by spin/size
    clashCooldownMs: 450,         // per pair, so sparks stay readable
    bladeSpeedCap: 300,           // px/s in arena space
    steerAccel: 150,              // blades hunt the nearest rival
    baseSpin: 7,                  // rad/s visual spin
    spinBoostCap: 14,
    // Gift → power mapping (not stated on the page — suggested
    // default). Large gift default is a shield ring; flip
    // largeGiftPower to 'size' for a size boost instead.
    giftByTier: { small: 'spin', medium: 'sharp', large: 'shield' },
    largeGiftPower: 'shield',     // 'shield' | 'size'
    goldenCoinsThreshold: 2000,   // 2000+ = golden blade (all powers)
    powerCooldownMs: 2000,        // TEST-SHORTENED (real: 5000);
                                  // queued powers wait, never drop
    sharpMs: 6000,                // TEST-SHORTENED (real: 20000)
    sharpDamageMul: 1.6,
    spinGiftBoost: 6,
    sizeGiftRadius: 14,
    // Likes / share (suggested defaults).
    likeBoostPerLike: 0.04,       // own blade spins faster, capped
    likeBurstEvery: 20,           // every 20 likes: random blade burst
    likeBurstBoost: 4,
    shareShieldOncePerRound: true,
    commentCooldownMs: 1000,
    rngSeed: 114,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var POWER_LABEL = { spin: '🌀 SPIN-UP', sharp: '🔪 SHARP EDGE',
    shield: '🛡️ SHIELD RING', size: '📏 SIZE BOOST', golden: '👑 GOLDEN BLADE' };
  var ARENA = { cx: 516, cy: 500, r: 442 };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'lobby',             // lobby -> battle -> ceremony
      round: 1,
      blades: [],                 // alive + eliminated this round
      entrants: {},               // name -> true, one blade per round
      nextRoundQueue: [],         // viewers waiting (cap / ceremony)
      pendingPowers: [],          // {name, kind} FIFO, never drops
      sparks: [],
      phaseEndsAt: Date.now() + SETTINGS.lobbyMs,
      lobbyStartedAt: Date.now(),
      battleStartedWith: 0,
      eliminations: [],           // names in elimination order
      totalKos: 0,
      champion: null, champions: [], lastChampion: null,
      wins: {}, hall: [],         // persisted
      likesSinceBurst: 0,
      shareShieldUsed: {},
      pairCooldowns: {},
      lastClangAt: 0,
      viewers: {},
      lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var timerBar = TikLive.progressBar('⏱️ ROUND TIMER');
  var $ = function (id) { return document.getElementById(id); };
  $('ba-feed').appendChild(feed.root);
  $('ba-board').appendChild(board.root);
  $('ba-timer-bar').appendChild(timerBar.root);
  var canvas = $('ba-canvas');
  // Pass-2 juice (presentation only).
  var shakeUntil = 0, shakeAmp = 0, hitStopUntil = 0, lastShakeAt = 0;
  var canvasFloats = [], prevBoardOrder = [], shownBoardVals = {};
  var koStreak = {}, attractStep = 0, lastAttractAt = 0;
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(190, Math.min(842, x)), y: y, vy: -150, born: now(), life: 1600,
      color: color || '#fff', size: size || 40 });
    if (canvasFloats.length > 24) canvasFloats.shift();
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
  function setStatus(t) { $('ba-status').textContent = t; }
  function setMoment(t) { $('ba-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('ba-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer) {
    if (!state.viewers[viewer.name]) {
      state.viewers[viewer.name] = { name: viewer.name,
        photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    } else if (viewer.photoUrl) {
      state.viewers[viewer.name].photoUrl = viewer.photoUrl;
    }
    return state.viewers[viewer.name];
  }
  function aliveBlades() {
    return state.blades.filter(function (b) { return b.alive; });
  }
  function bladeOf(name) {
    for (var i = 0; i < state.blades.length; i++) {
      if (state.blades[i].name === name) return state.blades[i];
    }
    return null;
  }
  function confetti(n) {
    var fx = $('ba-fx');
    var glyphs = ['🎉', '👑', '✨', '⚔️', '🏆'];
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'ba-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%';
      d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2800); })(d);
    }
  }
  function floatingCheer(name, glyph) {
    var el = document.createElement('div');
    el.className = 'ba-cheer';
    el.textContent = glyph + ' ' + name;
    el.style.left = (20 + rng() * 60) + '%';
    el.style.top = (26 + rng() * 36) + '%';
    $('ba-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 3100);
  }
  function burstSparks(x, y, n, color) {
    for (var i = 0; i < n; i++) {
      var a = rng() * Math.PI * 2;
      var sp = 90 + rng() * 320;
      state.sparks.push({ x: x, y: y, vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp, life: 320 + rng() * 380,
        color: color || '#fde047' });
    }
    if (state.sparks.length > 420) {
      state.sparks.splice(0, state.sparks.length - 420);
    }
  }

  // ------------------------------------------------------------ spawning
  function spawnBlade(viewer, opts) {
    opts = opts || {};
    if (state.entrants[viewer.name]) return bladeOf(viewer.name);
    if (state.phase === 'ceremony' || aliveBlades().length >= SETTINGS.arenaCap) {
      if (!state.nextRoundQueue.some(function (v) { return v.name === viewer.name; })) {
        state.nextRoundQueue.push(viewer);
      }
      setStatus('🏟️ Arena full / round over — ' + viewer.name +
        ' is queued for the next round (#' + state.nextRoundQueue.length + ').');
      feed.push({ viewer: viewer, text: '🏟️ queued for next round' });
      render();
      return null;
    }
    var late = state.phase === 'battle';
    var r = late ? SETTINGS.lateJoinRadius : SETTINGS.bladeRadius;
    var ang = rng() * Math.PI * 2;
    var dist = ARENA.r - r - 14;
    var maxDur = Math.round(SETTINGS.durability *
      (late ? SETTINGS.lateJoinDurabilityFactor : 1));
    var blade = {
      name: viewer.name, viewer: viewer,
      x: ARENA.cx + Math.cos(ang) * dist,
      y: ARENA.cy + Math.sin(ang) * dist,
      vx: -Math.sin(ang) * 130, vy: Math.cos(ang) * 130,
      r: r, angle: rng() * Math.PI * 2,
      spinBoost: 0, durability: maxDur, maxDurability: maxDur,
      damageMul: 1, sharpUntil: 0, shieldCharges: 0, golden: false,
      kos: 0, lastHitBy: null, alive: true,
      hitFlashUntil: 0, cheerUntil: 0, powerReadyAt: 0,
      img: null, imgBroken: false
    };
    if (viewer.photoUrl) {
      try {
        blade.img = new Image();
        blade.img.onerror = function () { blade.imgBroken = true; };
        blade.img.src = viewer.photoUrl;
      } catch (e) { blade.imgBroken = true; }
    }
    state.blades.push(blade);
    state.entrants[viewer.name] = true;
    state.lastEvent = 'spawn:' + viewer.name;
    burstSparks(blade.x, blade.y, opts.sparkle ? 26 : 12,
      opts.sparkle ? '#f9a8d4' : '#93c5fd');
    setStatus('🪚 ' + viewer.name + '’s blade ' +
      (late ? 'drops in at the edge, smaller but hungry!' : 'spins into the arena!') +
      ' (' + aliveBlades().length + ' blades)');
    feed.push({ viewer: viewer, text: '🪚 blade spawned' + (late ? ' (late entry)' : '') });
    TikLive.audio.pop();
    render();
    return blade;
  }
  function ensureBlade(viewer, opts) {
    var b = bladeOf(viewer.name);
    if (b) return b;
    return spawnBlade(viewer, opts);
  }

  // ------------------------------------------------------------ powers
  function applyPower(blade, kind) {
    blade.powerReadyAt = now() + SETTINGS.powerCooldownMs;
    state.lastEvent = 'power:' + kind + ':' + blade.name;
    if (kind === 'spin') {
      blade.spinBoost = Math.min(SETTINGS.spinBoostCap,
        blade.spinBoost + SETTINGS.spinGiftBoost);
      var a = Math.atan2(ARENA.cy - blade.y, ARENA.cx - blade.x);
      blade.vx += Math.cos(a) * 170;
      blade.vy += Math.sin(a) * 170;
    } else if (kind === 'sharp') {
      blade.damageMul = SETTINGS.sharpDamageMul;
      blade.sharpUntil = now() + SETTINGS.sharpMs;
    } else if (kind === 'shield') {
      blade.shieldCharges = Math.min(2, blade.shieldCharges + 1);
    } else if (kind === 'size') {
      blade.r = Math.min(88, blade.r + SETTINGS.sizeGiftRadius);
      blade.durability += 15;
      blade.maxDurability += 15;
    } else if (kind === 'golden') {
      blade.golden = true;
      blade.r = Math.max(blade.r, 82);
      blade.shieldCharges = Math.min(2, blade.shieldCharges + 1);
      blade.damageMul = SETTINGS.sharpDamageMul;
      blade.sharpUntil = now() + SETTINGS.sharpMs;
      blade.spinBoost = Math.min(SETTINGS.spinBoostCap,
        blade.spinBoost + SETTINGS.spinGiftBoost);
      blade.durability += 20;
      blade.maxDurability += 20;
    }
    blade.powerPopAt = now();
    canvasFloat(POWER_LABEL[kind], blade.x, blade.y - blade.r - 34,
      kind === 'golden' ? '#fde047' : '#f9a8d4', kind === 'golden' ? 50 : 40);
    if (kind === 'golden') addShake(8, 380);
    burstSparks(blade.x, blade.y, kind === 'golden' ? 40 : 20,
      kind === 'golden' ? '#fde047' : '#f9a8d4');
    setMoment(POWER_LABEL[kind] + ' — ' + blade.name + ' powers up!');
    setStatus(POWER_LABEL[kind] + ' for ' + blade.name + '!');
    feed.push({ viewer: blade.viewer, text: POWER_LABEL[kind] });
    if (kind === 'golden') TikLive.audio.fanfare();
    else TikLive.audio.chaChing();
    render();
  }
  function queuePower(name, kind) {
    state.pendingPowers.push({ name: name, kind: kind });
    processPowers();
  }
  function processPowers() {
    // FIFO per blade with cooldowns; powers for eliminated / queued
    // blades carry over to their next spawn — paid gifts never drop.
    for (var i = state.pendingPowers.length - 1; i >= 0; i--) {
      var p = state.pendingPowers[i];
      var blade = bladeOf(p.name);
      if (blade && blade.alive && now() >= blade.powerReadyAt) {
        state.pendingPowers.splice(i, 1);
        applyPower(blade, p.kind);
      }
    }
  }
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var kind = g.coins >= SETTINGS.goldenCoinsThreshold ? 'golden'
      : SETTINGS.giftByTier[g.tier];
    if (kind === 'shield' && SETTINGS.largeGiftPower === 'size') kind = 'size';
    state.lastEvent = 'gift:' + kind + ':' + viewer.name;
    ensureBlade(viewer, { sparkle: true });   // unjoined gifters auto-join
    var blade = bladeOf(viewer.name);
    if (blade && blade.alive && now() >= blade.powerReadyAt &&
        !state.pendingPowers.some(function (p) { return p.name === viewer.name; })) {
      applyPower(blade, kind);
    } else {
      queuePower(viewer.name, kind);
      setStatus('🎁 ' + viewer.name + '’s ' + POWER_LABEL[kind] +
        ' is queued — it will land, gifts never drop.');
      feed.push({ viewer: viewer, text: '🎁 ' + POWER_LABEL[kind] + ' queued' });
    }
    render();
  }

  // ------------------------------------------------------------ round flow
  function startBattle() {
    if (state.phase !== 'lobby') return;
    if (aliveBlades().length < SETTINGS.minBladesToBattle) {
      setStatus('🪚 Waiting for blades — need at least ' +
        SETTINGS.minBladesToBattle + '. Tap or comment “join”!');
      state.phaseEndsAt = now() + 3000;
      render();
      return;
    }
    state.phase = 'battle';
    state.battleStartedWith = aliveBlades().length;
    state.phaseEndsAt = now() + SETTINGS.battleMs;
    state.lastEvent = 'battle:round' + state.round;
    setBanner('⚔️ ROUND ' + state.round + ' — FIGHT! ⚔️', 'battle');
    setStatus('⚔️ ' + state.battleStartedWith +
      ' blades clash! Last blade spinning takes the crown.');
    setMoment('🎁 small = spin-up · medium = sharp edge · large = shield ring · 2000+ = golden blade');
    feed.push({ text: '⚔️ Round ' + state.round + ' battle started' });
    TikLive.audio.fanfare();
    addShake(7, 360);
    canvasFloat('⚔️ FIGHT!', ARENA.cx, ARENA.cy - 60, '#fca5a5', 84);
    render();
  }
  function standings() {
    var alive = aliveBlades().slice().sort(function (a, b) {
      return b.durability - a.durability || b.kos - a.kos;
    });
    var dead = state.blades.filter(function (b) { return !b.alive; })
      .sort(function (a, b) {
        return state.eliminations.indexOf(b.name) -
          state.eliminations.indexOf(a.name);
      });
    return alive.concat(dead);
  }
  function crownChampion(reason) {
    if (state.phase !== 'battle') return;
    var alive = aliveBlades().slice().sort(function (a, b) {
      return b.durability - a.durability || b.kos - a.kos;
    });
    if (!alive.length) { nextRound(); return; }
    var top = alive[0];
    // Exact tie at the timer: shared champions.
    var champs = alive.filter(function (b) {
      return Math.round(b.durability) === Math.round(top.durability) &&
        b.kos === top.kos;
    });
    if (reason === 'last-standing') champs = [top];
    state.champions = champs.map(function (b) { return b.name; });
    state.champion = top.name;
    state.lastChampion = top.name;
    champs.forEach(function (b) {
      state.wins[b.name] = (state.wins[b.name] || 0) + 1;
      state.hall.unshift({ name: b.name, round: state.round, kos: b.kos });
    });
    state.hall = state.hall.slice(0, 8);
    state.phase = 'ceremony';
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    state.lastEvent = 'champion:' + state.champions.join('+');
    setBanner('👑 ' + state.champions.join(' & ').toUpperCase() +
      ' — CHAMPION OF ROUND ' + state.round + '! 👑', 'champion');
    $('ba-ceremony-title').textContent =
      champs.length > 1 ? 'SHARED CHAMPIONS!' : 'CHAMPION!';
    $('ba-ceremony-champ').innerHTML = champs.map(function (b) {
      return TikLive.avatarHTML(b.viewer, 110) + '<span>' +
        TikLive.escapeHtml(b.name) + '</span>';
    }).join('<span>&amp;</span>');
    var stand = standings().slice(0, 3);
    var mostKos = state.blades.slice().sort(function (a, b) {
      return b.kos - a.kos;
    })[0];
    $('ba-ceremony-stand').innerHTML =
      stand.map(function (b, i) {
        return ['🥇', '🥈', '🥉'][i] + ' <b>' + TikLive.escapeHtml(b.name) +
          '</b> · ' + Math.max(0, Math.round(b.durability)) + ' durability · ' +
          b.kos + ' KO' + (b.kos === 1 ? '' : 's');
      }).join('<br>') +
      '<br>💥 Most knockouts: <b>' +
      TikLive.escapeHtml(mostKos ? mostKos.name : '—') + '</b> (' +
      (mostKos ? mostKos.kos : 0) + ')' +
      '<br>' + (reason === 'timer'
        ? '⏱️ Timer expired — highest durability wins.'
        : reason === 'streamer' ? '👑 Crowned by the streamer.'
        : '🪚 Last blade standing!');
    $('ba-ceremony-recap').textContent = '📊 Round ' + state.round + ' recap: ' +
      state.battleStartedWith + ' blades entered · ' + state.eliminations.length +
      ' shattered · ' + state.totalKos + ' total KOs tonight';
    addShake(9, 460);
    $('ba-ceremony').classList.remove('hidden');
    $('ba-last').textContent = '👑 Round ' + state.round + ' champion: ' +
      state.champions.join(' & ') + ' · next round soon — tap or comment “join”!';
    setStatus('👑 ' + state.champions.join(' & ') + ' take' +
      (champs.length > 1 ? '' : 's') + ' the crown!');
    feed.push({ viewer: top.viewer, text: '👑 CHAMPION of round ' + state.round });
    TikLive.audio.fanfare();
    confetti(30);
    save();
    render();
  }
  function nextRound() {
    state.round++;
    state.blades = [];
    state.entrants = {};
    state.eliminations = [];
    state.shareShieldUsed = {};
    state.pairCooldowns = {};
    state.champion = null;
    state.champions = [];
    state.phase = 'lobby';
    state.lobbyStartedAt = now();
    state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    $('ba-ceremony').classList.add('hidden');
    setBanner('🪚 ROUND ' + state.round + ' LOBBY — TAP OR COMMENT “JOIN” 🪚');
    setStatus('⚔️ Round ' + state.round +
      ' lobby open. Spawn your blade before the timer ends!');
    feed.push({ text: '🏟️ Round ' + state.round + ' lobby open' });
    var queued = state.nextRoundQueue.splice(0, state.nextRoundQueue.length);
    queued.forEach(function (v) { spawnBlade(v, { sparkle: true }); });
    processPowers();   // carried-over gift powers land on new blades
    render();
  }
  function eliminate(blade, killerName) {
    blade.alive = false;
    blade.durability = 0;
    state.eliminations.push(blade.name);
    burstSparks(blade.x, blade.y, 46, '#f87171');
    var killer = killerName ? bladeOf(killerName) : null;
    if (killer && killer.alive && killer.name !== blade.name) {
      killer.kos++;
      state.totalKos++;
    }
    state.lastEvent = 'eliminated:' + blade.name;
    addShake(14, 480); hitStopUntil = now() + 110;
    canvasFloat('💥 KO! ' + blade.name, blade.x, Math.max(120, blade.y - 90), '#f87171', 56);
    if (killer) {
      koStreak[killer.name] = (koStreak[killer.name] || 0) + 1;
      if (koStreak[killer.name] >= 2)
        canvasFloat('🔥 ' + killer.name + ' KO STREAK x' + koStreak[killer.name],
          ARENA.cx, 210, '#fdba74', 52);
    }
    setStatus('💥 ' + blade.name + '’s blade shatters!' +
      (killer ? ' KO by ' + killer.name + '!' : '') +
      ' ' + aliveBlades().length + ' blades remain.');
    feed.push({ viewer: blade.viewer, text: '💥 eliminated' +
      (killer ? ' by ' + killer.name : '') });
    TikLive.audio.thud();
    setTimeout(function () { TikLive.audio.sad(); }, 180);
    render();
    if (state.phase === 'battle' && aliveBlades().length <= 1 &&
        state.battleStartedWith >= SETTINGS.minBladesToBattle) {
      crownChampion('last-standing');
    }
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').trim();
    if (/\b(join|blade)\b/i.test(text) || text.indexOf('⚔️') !== -1 ||
        text.indexOf('🪚') !== -1) {
      state.lastEvent = 'join-comment:' + viewer.name;
      if (state.entrants[viewer.name]) {
        var b = bladeOf(viewer.name);
        setStatus(b && b.alive
          ? '🪚 ' + viewer.name + ', your blade is already spinning!'
          : '💥 ' + viewer.name + ', your blade fell this round — cheer, and rejoin next round!');
        render();
      } else {
        ensureBlade(viewer, {});
      }
    } else {
      // Non-join comments cheer the commenter's own blade.
      var blade = bladeOf(viewer.name);
      if (blade && blade.alive) {
        blade.cheerUntil = now() + 1400;
        blade.spinBoost = Math.min(SETTINGS.spinBoostCap, blade.spinBoost + 1.5);
        burstSparks(blade.x, blade.y - blade.r, 8, '#fde047');
      }
      if (state.cooldowns.check('cheer:' + viewer.name, SETTINGS.commentCooldownMs)) {
        floatingCheer(viewer.name, '📣');
      }
      state.lastEvent = 'cheer:' + viewer.name;
      feed.push({ viewer: viewer, text: '💬 ' + text.slice(0, 42) });
      render();
    }
  });
  TikLive.on('like', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    var count = ev.count || 1;
    state.totalLikes += count;
    // Tap to join: a first like spawns the viewer's blade.
    var blade = ensureBlade(viewer, {});
    if (blade && blade.alive) {
      blade.spinBoost = Math.min(SETTINGS.spinBoostCap,
        blade.spinBoost + Math.min(count, 60) * SETTINGS.likeBoostPerLike);
    }
    state.likesSinceBurst += count;
    while (state.likesSinceBurst >= SETTINGS.likeBurstEvery) {
      state.likesSinceBurst -= SETTINGS.likeBurstEvery;
      var alive = aliveBlades();
      if (alive.length) {
        var lucky = alive[Math.floor(rng() * alive.length)];
        lucky.spinBoost = Math.min(SETTINGS.spinBoostCap,
          lucky.spinBoost + SETTINGS.likeBurstBoost);
        burstSparks(lucky.x, lucky.y, 14, '#fde047');
        setMoment('❤️ Like burst! ' + lucky.name + '’s blade spins up!');
        state.lastEvent = 'like-burst:' + lucky.name;
      }
    }
    render();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    applyGift({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    floatingCheer(viewer.name, '✨');
    feed.push({ viewer: viewer, text: '➕ followed — sparkle entrance!' });
    ensureBlade(viewer, { sparkle: true });
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    var blade = ensureBlade(viewer, { sparkle: true });
    if (blade && blade.alive &&
        !(SETTINGS.shareShieldOncePerRound && state.shareShieldUsed[viewer.name])) {
      state.shareShieldUsed[viewer.name] = true;
      blade.shieldCharges = Math.min(2, blade.shieldCharges + 1);
      burstSparks(blade.x, blade.y, 20, '#93c5fd');
      setMoment('🔁 ' + viewer.name + ' shared — shield ring up!');
      feed.push({ viewer: viewer, text: '🔁 shared — 🛡️ shield' });
    } else {
      floatingCheer(viewer.name, '🔁');
      feed.push({ viewer: viewer, text: '🔁 shared the arena' });
    }
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    floatingCheer(viewer.name, '👋');
    feed.push({ viewer: viewer, text: '👋 entered — tap or comment “join”!' });
    render();
  });

  // ------------------------------------------------------------ streamer input
  function streamerStart() {
    if (state.phase === 'lobby') startBattle();
    else if (state.phase === 'ceremony') nextRound();
  }
  function streamerCrown() {
    if (state.phase === 'battle') crownChampion('streamer');
  }
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { streamerStart(); e.preventDefault(); }
    else if (e.key === 'e' || e.key === 'E') streamerCrown();
  });
  $('ba-btn-start').addEventListener('click', streamerStart);
  $('ba-btn-end').addEventListener('click', streamerCrown);
  var muteBtn = $('ba-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
  $('ba-btn-auto').addEventListener('click', function () {
    SETTINGS.autoStartNextRound = !SETTINGS.autoStartNextRound;
    this.textContent = '🤖 Auto-rounds: ' + (SETTINGS.autoStartNextRound ? 'ON' : 'OFF');
    if (!SETTINGS.autoStartNextRound) {
      setStatus('⚔️ Auto-rounds off — streamer starts each battle with Space.');
    }
    render();
  });

  // ------------------------------------------------------------ physics
  function clash(a, b, nx, ny) {
    var key = a.name < b.name ? a.name + '|' + b.name : b.name + '|' + a.name;
    if (state.pairCooldowns[key] && now() - state.pairCooldowns[key] <
        SETTINGS.clashCooldownMs) return;
    state.pairCooldowns[key] = now();
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    burstSparks(mx, my, 16, '#fde047');
    if (now() - lastShakeAt > 420) { lastShakeAt = now(); addShake(3.5, 160); }
    if (now() - state.lastClangAt > 240) {
      state.lastClangAt = now();
      TikLive.audio.beep(1180 + rng() * 500, 70);
    }
    // Knockback apart; bigger blades shove harder.
    var pushA = 120 * (b.r / SETTINGS.bladeRadius);
    var pushB = 120 * (a.r / SETTINGS.bladeRadius);
    a.vx -= nx * pushA; a.vy -= ny * pushA;
    b.vx += nx * pushB; b.vy += ny * pushB;
    damage(a, b);
    damage(b, a);
    state.lastEvent = 'clash:' + a.name + 'vs' + b.name;
  }
  function damage(target, attacker) {
    if (!target.alive) return;
    var spinFactor = 0.7 + Math.min(1.1,
      (SETTINGS.baseSpin + attacker.spinBoost) / 16);
    // Big blades still take meaningful chip damage.
    var sizeFactor = target.r / SETTINGS.bladeRadius;
    var dmg = SETTINGS.baseDamage * spinFactor * attacker.damageMul *
      sizeFactor * (0.8 + rng() * 0.4);
    target.hitFlashUntil = now() + 220;
    target.lastHitBy = attacker.name;
    if (target.shieldCharges > 0) {
      target.shieldCharges--;
      burstSparks(target.x, target.y, 22, '#93c5fd');
      canvasFloat('🛡️ BLOCKED', target.x, target.y - target.r - 26, '#93c5fd', 38);
      setMoment('🛡️ ' + target.name + '’s shield ring blocks the hit!');
      feed.push({ viewer: target.viewer, text: '🛡️ shield blocked a clash' });
      TikLive.audio.chaChing();
      return;
    }
    target.durability -= dmg;
    if (dmg >= 4) canvasFloat('-' + Math.round(dmg), target.x, target.y - target.r - 24,
      dmg >= 9 ? '#f87171' : '#fde68a', dmg >= 9 ? 48 : 36);
    if (target.durability <= 0) eliminate(target, attacker.name);
  }
  function stepPhysics(dt) {
    var alive = aliveBlades();
    alive.forEach(function (b) {
      b.angle += (SETTINGS.baseSpin + b.spinBoost) * dt *
        (b.name.length % 2 ? 1 : -1);
      b.spinBoost = Math.max(0, b.spinBoost - dt * 1.1);
      if (b.sharpUntil && now() > b.sharpUntil) {
        b.sharpUntil = 0;
        b.damageMul = 1;
      }
      if (state.phase === 'battle') {
        // Hunt the nearest rival; drift to centre when alone.
        var target = null, best = Infinity;
        alive.forEach(function (o) {
          if (o === b) return;
          var d = (o.x - b.x) * (o.x - b.x) + (o.y - b.y) * (o.y - b.y);
          if (d < best) { best = d; target = o; }
        });
        var tx = target ? target.x : ARENA.cx;
        var ty = target ? target.y : ARENA.cy;
        var dx = tx - b.x, dy = ty - b.y;
        var len = Math.hypot(dx, dy) || 1;
        b.vx += (dx / len) * SETTINGS.steerAccel * dt;
        b.vy += (dy / len) * SETTINGS.steerAccel * dt;
      } else {
        // Lobby / ceremony: lazy orbit so the pit never looks frozen.
        var ox = ARENA.cx - b.x, oy = ARENA.cy - b.y;
        var olen = Math.hypot(ox, oy) || 1;
        b.vx += (-oy / olen) * 26 * dt + (ox / olen) * 8 * dt;
        b.vy += (ox / olen) * 26 * dt + (oy / olen) * 8 * dt;
      }
      var speed = Math.hypot(b.vx, b.vy);
      var cap = state.phase === 'battle' ? SETTINGS.bladeSpeedCap : 150;
      if (speed > cap) { b.vx *= cap / speed; b.vy *= cap / speed; }
      b.vx *= 0.995; b.vy *= 0.995;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      // Arena wall: bounce back in.
      var wx = b.x - ARENA.cx, wy = b.y - ARENA.cy;
      var wd = Math.hypot(wx, wy);
      var maxD = ARENA.r - b.r;
      if (wd > maxD && wd > 0) {
        var nx = wx / wd, ny = wy / wd;
        b.x = ARENA.cx + nx * maxD;
        b.y = ARENA.cy + ny * maxD;
        var dot = b.vx * nx + b.vy * ny;
        if (dot > 0) { b.vx -= 1.7 * dot * nx; b.vy -= 1.7 * dot * ny; }
        burstSparks(b.x + nx * b.r, b.y + ny * b.r, 5, '#cbd5e1');
      }
    });
    // Pairwise clashes (battle only; lobby blades just jostle apart).
    for (var i = 0; i < alive.length; i++) {
      for (var j = i + 1; j < alive.length; j++) {
        var a = alive[i], b = alive[j];
        if (!a.alive || !b.alive) continue;
        var dx = b.x - a.x, dy = b.y - a.y;
        var dist = Math.hypot(dx, dy);
        var minDist = a.r + b.r;
        if (dist > 0 && dist < minDist) {
          var nx = dx / dist, ny = dy / dist;
          var overlap = (minDist - dist) / 2;
          a.x -= nx * overlap; a.y -= ny * overlap;
          b.x += nx * overlap; b.y += ny * overlap;
          if (state.phase === 'battle') clash(a, b, nx, ny);
        }
      }
    }
    // Sparks.
    for (var s = state.sparks.length - 1; s >= 0; s--) {
      var p = state.sparks[s];
      p.life -= dt * 1000;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94; p.vy *= 0.94;
      if (p.life <= 0) state.sparks.splice(s, 1);
    }
  }

  // ------------------------------------------------------------ drawing
  // Detailed stadium pit (presentation only): crowd, floodlights,
  // torches, steel plates, faced saw blades with power states,
  // wreckage, embers and a champion spotlight. Deterministic hashes
  // and clocks only — never the game rng, so physics, damage and
  // test sequences are untouched.
  function bHash(i) { var v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
  function bCirc(x, y, r, fill) {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  }
  function bEll(x, y, rx, ry, fill, rot) {
    ctx.fillStyle = fill; ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); ctx.fill();
  }
  function bRR(x, y, w, h, r, fill) {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  }
  function bStar(x, y, s, fill, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
    ctx.fillStyle = fill; ctx.beginPath();
    ctx.moveTo(0, -s); ctx.quadraticCurveTo(s * 0.16, -s * 0.16, s, 0);
    ctx.quadraticCurveTo(s * 0.16, s * 0.16, 0, s);
    ctx.quadraticCurveTo(-s * 0.16, s * 0.16, -s, 0);
    ctx.quadraticCurveTo(-s * 0.16, -s * 0.16, 0, -s);
    ctx.fill(); ctx.restore();
  }
  function drawCrown(x, y, s, t) {
    var bob = Math.sin(t / 420) * 4 * s;
    ctx.save(); ctx.translate(x, y + bob); ctx.rotate(Math.sin(t / 700) * 0.06);
    ctx.scale(s, s);
    var gold = ctx.createLinearGradient(0, -44, 0, 26);
    gold.addColorStop(0, '#fef08a'); gold.addColorStop(0.55, '#f59e0b'); gold.addColorStop(1, '#b45309');
    ctx.fillStyle = gold; ctx.beginPath();
    ctx.moveTo(-52, 22); ctx.lineTo(-58, -30); ctx.lineTo(-26, -4);
    ctx.lineTo(0, -46); ctx.lineTo(26, -4); ctx.lineTo(58, -30); ctx.lineTo(52, 22);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.stroke();
    [[-58, -36], [0, -54], [58, -36]].forEach(function (p) {
      bCirc(p[0], p[1], 9, '#fde047');
      bCirc(p[0] - 3, p[1] - 3, 3, '#fff7ed');
    });
    bRR(-52, 14, 104, 16, 7, '#d97706');
    [[-32, '#ef4444'], [0, '#14b8a6'], [32, '#8b5cf6']].forEach(function (g) {
      bCirc(g[0], 2, 9, g[1]); bCirc(g[0] - 3, -1, 3, 'rgba(255,255,255,.9)');
    });
    bStar(0, -22, 10, 'rgba(255,247,237,.95)', t / 900);
    ctx.restore();
  }
  function drawTorch(x, y, t, seed) {
    var flick = Math.sin(t / 85 + seed) * 0.5 + Math.sin(t / 43 + seed * 2) * 0.5;
    var glow = ctx.createRadialGradient(x, y - 66, 6, x, y - 66, 150);
    glow.addColorStop(0, 'rgba(251,146,60,.5)'); glow.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y - 66, 150, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#451a03'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y + 74); ctx.lineTo(x, y - 6); ctx.stroke();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x - 4, y + 60); ctx.lineTo(x - 4, y); ctx.stroke();
    bRR(x - 24, y - 26, 48, 30, 9, '#374151');
    bRR(x - 24, y - 26, 48, 9, 4, '#6b7280');
    var fh = 62 + flick * 9, lean = flick * 8;
    ctx.fillStyle = '#ea580c'; ctx.beginPath();
    ctx.moveTo(x - 21, y - 22);
    ctx.quadraticCurveTo(x - 24, y - 22 - fh * 0.55, x + lean, y - 22 - fh);
    ctx.quadraticCurveTo(x + 24, y - 22 - fh * 0.55, x + 21, y - 22);
    ctx.quadraticCurveTo(x, y - 8, x - 21, y - 22); ctx.fill();
    ctx.fillStyle = '#fbbf24'; ctx.beginPath();
    ctx.moveTo(x - 12, y - 21);
    ctx.quadraticCurveTo(x - 13, y - 21 - fh * 0.4, x + lean * 0.7, y - 21 - fh * 0.72);
    ctx.quadraticCurveTo(x + 13, y - 21 - fh * 0.4, x + 12, y - 21);
    ctx.quadraticCurveTo(x, y - 12, x - 12, y - 21); ctx.fill();
    bEll(x + lean * 0.3, y - 30, 5, 10, '#fff7ed');
  }
  function drawCrowd(t) {
    var excited = state.phase === 'ceremony' ? 7 : state.phase === 'battle' ? 4.5 : 2.2;
    var skins = ['#f2c49b', '#d99a6c', '#b97a56', '#8a5a3b', '#f7d7b5'];
    var shirts = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#db2777', '#0d9488', '#e5e7eb'];
    // top stands: three bobbing rows behind the pit rim
    for (var row = 0; row < 3; row++) {
      var yBase = 108 + row * 44;
      ctx.fillStyle = row % 2 ? 'rgba(30,41,59,.92)' : 'rgba(51,65,85,.92)';
      ctx.fillRect(0, yBase + 16, 1032, 40);
      for (var i = 0; i < 26; i++) {
        var idx = row * 31 + i;
        var x = 22 + i * 40 + (row % 2) * 18;
        var bob = Math.abs(Math.sin(t / 340 + idx * 1.37)) * excited;
        var y = yBase - bob;
        bRR(x - 15, y + 10, 30, 30, 9, shirts[idx % shirts.length]);
        bCirc(x, y, 13.5, skins[idx % skins.length]);
        ctx.fillStyle = ['#1f2937', '#451a03', '#713f12', '#111827'][idx % 4];
        ctx.beginPath(); ctx.arc(x, y - 3, 13.5, Math.PI, 6.2832); ctx.fill();
        bCirc(x - 4.5, y + 1, 1.9, '#111827'); bCirc(x + 4.5, y + 1, 1.9, '#111827');
        ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(x, y + 4, 5.5, 0.25, Math.PI - 0.25); ctx.stroke();
        if (idx % 7 === 3) { // raised arms
          ctx.strokeStyle = skins[idx % skins.length]; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.moveTo(x - 13, y + 16); ctx.lineTo(x - 24, y - 8 - bob); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x + 13, y + 16); ctx.lineTo(x + 24, y - 8 - bob); ctx.stroke();
        }
        if (idx % 11 === 5) { // foam finger / sign
          bRR(x + 14, y - 40 - bob, 30, 24, 5, '#f8fafc');
          ctx.fillStyle = '#dc2626'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'center';
          ctx.fillText('#1', x + 29, y - 23 - bob);
        }
      }
    }
    ctx.textAlign = 'left';
    // side banners with crossed-sword emblems
    [-1, 1].forEach(function (sgn) {
      var bx = sgn < 0 ? 26 : 1032 - 26 - 104;
      var wave = Math.sin(t / 800 + sgn) * 4;
      ctx.fillStyle = sgn < 0 ? '#7f1d1d' : '#713f12';
      ctx.beginPath();
      ctx.moveTo(bx, 258); ctx.lineTo(bx + 104, 258);
      ctx.lineTo(bx + 104 + wave, 452); ctx.lineTo(bx + 52 + wave, 420);
      ctx.lineTo(bx + wave, 452); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 4; ctx.stroke();
      ctx.save(); ctx.translate(bx + 52 + wave * 0.5, 336);
      ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-26, 30); ctx.lineTo(26, -34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(26, 30); ctx.lineTo(-26, -34); ctx.stroke();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-34, 18); ctx.lineTo(-18, 34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(34, 18); ctx.lineTo(18, 34); ctx.stroke();
      bStar(0, -52, 13, '#fde68a', t / 1600);
      ctx.restore();
    });
    // floodlight towers + beams
    [-1, 1].forEach(function (sgn) {
      var fx = sgn < 0 ? 74 : 958;
      var beam = ctx.createLinearGradient(fx, 150, ARENA.cx, ARENA.cy);
      beam.addColorStop(0, 'rgba(254,249,195,.20)'); beam.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.fillStyle = beam; ctx.beginPath();
      ctx.moveTo(fx, 150); ctx.lineTo(ARENA.cx - sgn * 330, ARENA.cy + 260);
      ctx.lineTo(ARENA.cx + sgn * 60, ARENA.cy + 330); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(fx, 268); ctx.lineTo(fx, 168); ctx.stroke();
      bRR(fx - 44, 104, 88, 58, 10, '#111827');
      for (var r2 = 0; r2 < 2; r2++) for (var c2 = 0; c2 < 3; c2++) {
        var lx = fx - 26 + c2 * 26, ly = 120 + r2 * 26;
        var lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, 24);
        lg.addColorStop(0, 'rgba(254,249,195,.95)'); lg.addColorStop(1, 'rgba(254,249,195,0)');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lx, ly, 24, 0, 6.2832); ctx.fill();
        bCirc(lx, ly, 8.5, '#fef9c3');
      }
    });
  }
  function drawBlade(b, demo) {
    var t = now();
    var wobble = t < b.hitFlashUntil ? Math.sin(t / 24) * 5 : 0;
    var bx = b.x + wobble, by = b.y;
    var speed = Math.hypot(b.vx || 0, b.vy || 0);
    // ground shadow + speed ghosts
    bEll(bx + 10, by + b.r * 0.82, b.r * 0.92, b.r * 0.26, 'rgba(0,0,0,.42)');
    if (!demo && speed > 150) {
      for (var gi = 1; gi <= 3; gi++) {
        ctx.globalAlpha = 0.13 - gi * 0.032;
        ctx.strokeStyle = b.golden ? '#f59e0b' : '#cbd5e1'; ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(bx - (b.vx / speed) * gi * 26, by - (b.vy / speed) * gi * 26,
          b.r * (1 - gi * 0.05), 0, 6.2832);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.save();
    ctx.translate(bx, by);
    // Squash on impact, pop on power-up (follow-through).
    var sq = 0;
    if (!demo && t < b.hitFlashUntil) sq = Math.sin((b.hitFlashUntil - t) / 220 * Math.PI) * 0.16;
    if (!demo && b.powerPopAt && t - b.powerPopAt < 520) {
      var pp = (t - b.powerPopAt) / 520;
      sq -= Math.sin(pp * Math.PI * 2.2) * (1 - pp) * 0.2;
    }
    if (sq) ctx.scale(1 + sq, 1 - sq * 0.8);
    // shield rings (double, counter-rotating dashes + diamonds)
    if (b.shieldCharges > 0) {
      ctx.strokeStyle = 'rgba(147,197,253,.95)'; ctx.lineWidth = 6;
      ctx.setLineDash([18, 12]); ctx.lineDashOffset = -t / 22;
      ctx.beginPath(); ctx.arc(0, 0, b.r + 17, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = 'rgba(191,219,254,.65)'; ctx.lineWidth = 3.4;
      ctx.setLineDash([8, 16]); ctx.lineDashOffset = t / 30;
      ctx.beginPath(); ctx.arc(0, 0, b.r + 27, 0, 6.2832); ctx.stroke();
      ctx.setLineDash([]);
      for (var di = 0; di < 6; di++) {
        var da = t / 700 + di * Math.PI / 3;
        bStar(Math.cos(da) * (b.r + 22), Math.sin(da) * (b.r + 22), 8, '#bfdbfe', da);
      }
    }
    // sharp-edge flame tongues
    if (b.sharpUntil > t) {
      for (var fi = 0; fi < 14; fi++) {
        var fa = b.angle * 1.6 + fi * Math.PI / 7;
        var fl = 16 + Math.sin(t / 70 + fi * 2.2) * 7;
        ctx.fillStyle = fi % 2 ? 'rgba(249,115,22,.9)' : 'rgba(239,68,68,.9)';
        ctx.beginPath();
        ctx.moveTo(Math.cos(fa - 0.13) * b.r, Math.sin(fa - 0.13) * b.r);
        ctx.lineTo(Math.cos(fa) * (b.r + fl), Math.sin(fa) * (b.r + fl));
        ctx.lineTo(Math.cos(fa + 0.13) * b.r, Math.sin(fa + 0.13) * b.r);
        ctx.fill();
      }
      ctx.shadowColor = '#f87171'; ctx.shadowBlur = 34;
    }
    if (b.golden) { ctx.shadowColor = '#f59e0b'; ctx.shadowBlur = 40; }
    // toothed saw disc, alternating tooth shading
    ctx.save();
    ctx.rotate(b.angle);
    var teeth = 18;
    ctx.beginPath();
    for (var i = 0; i < teeth * 2; i++) {
      var a = (i / (teeth * 2)) * Math.PI * 2;
      var rr = i % 2 === 0 ? b.r : b.r * 0.855;
      var px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    var grad = ctx.createRadialGradient(-b.r * 0.3, -b.r * 0.3, b.r * 0.15, 0, 0, b.r);
    if (b.golden) {
      grad.addColorStop(0, '#fef9c3'); grad.addColorStop(0.45, '#fbbf24');
      grad.addColorStop(0.8, '#d97706'); grad.addColorStop(1, '#92400e');
    } else if (demo) {
      grad.addColorStop(0, '#f3f4f6'); grad.addColorStop(0.6, '#9ca3af'); grad.addColorStop(1, '#4b5563');
    } else {
      grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.45, '#dbe4ee');
      grad.addColorStop(0.8, '#94a3b8'); grad.addColorStop(1, '#52657c');
    }
    ctx.fillStyle = grad; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 4;
    ctx.strokeStyle = t < b.hitFlashUntil ? '#ef4444' : '#17202c';
    ctx.stroke();
    // tooth facet lines
    ctx.strokeStyle = 'rgba(23,32,44,.38)'; ctx.lineWidth = 3;
    for (var ti = 0; ti < teeth; ti++) {
      var ta = (ti / teeth) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ta) * b.r * 0.72, Math.sin(ta) * b.r * 0.72);
      ctx.lineTo(Math.cos(ta + 0.1) * b.r * 0.97, Math.sin(ta + 0.1) * b.r * 0.97);
      ctx.stroke();
    }
    // inner plate, accent ring in viewer colour, curved grooves, bolts
    ctx.beginPath(); ctx.arc(0, 0, b.r * 0.74, 0, 6.2832);
    ctx.fillStyle = b.golden ? 'rgba(146,64,14,.28)' : 'rgba(71,85,105,.30)'; ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = demo ? '#6b7280' : b.viewer.color;
    ctx.beginPath(); ctx.arc(0, 0, b.r * 0.74, 0, 6.2832); ctx.stroke();
    ctx.strokeStyle = 'rgba(23,32,44,.5)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    for (var g = 0; g < 5; g++) {
      var ga = g * Math.PI * 2 / 5;
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.6, ga, ga + 0.72);
      ctx.stroke();
    }
    for (var bo = 0; bo < 6; bo++) {
      var boa = bo * Math.PI / 3 + 0.3;
      var box = Math.cos(boa) * b.r * 0.6, boy = Math.sin(boa) * b.r * 0.6;
      bCirc(box, boy, 6.5, '#334155'); bCirc(box - 2, boy - 2, 2.4, '#e2e8f0');
    }
    // scratches + low-durability cracks
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2.4;
    for (var sci = 0; sci < 4; sci++) {
      var sca = bHash(sci * 7 + b.name.length) * 6.28;
      ctx.beginPath();
      ctx.moveTo(Math.cos(sca) * b.r * 0.5, Math.sin(sca) * b.r * 0.5);
      ctx.lineTo(Math.cos(sca + 0.24) * b.r * 0.82, Math.sin(sca + 0.24) * b.r * 0.82);
      ctx.stroke();
    }
    var pct0 = demo ? 1 : Math.max(0, b.durability / b.maxDurability);
    if (!demo && pct0 < 0.38) {
      ctx.strokeStyle = 'rgba(15,23,42,.85)'; ctx.lineWidth = 3.4;
      for (var cri = 0; cri < 3; cri++) {
        var cra = bHash(cri * 13 + b.name.charCodeAt(0)) * 6.28;
        ctx.beginPath();
        var cxp = Math.cos(cra) * b.r * 0.44, cyp = Math.sin(cra) * b.r * 0.44;
        ctx.moveTo(cxp, cyp);
        for (var seg = 1; seg <= 3; seg++) {
          cxp += Math.cos(cra + (seg % 2 ? 0.5 : -0.4)) * b.r * 0.16;
          cyp += Math.sin(cra + (seg % 2 ? 0.5 : -0.4)) * b.r * 0.16;
          ctx.lineTo(cxp, cyp);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
    // hit flash wash + impact star
    if (t < b.hitFlashUntil) {
      ctx.globalAlpha = Math.max(0, (b.hitFlashUntil - t) / 220) * 0.55;
      bCirc(0, 0, b.r * 0.92, '#fff');
      ctx.globalAlpha = 1;
      bStar(b.r * 0.72, -b.r * 0.55, 24, '#fde047', t / 60);
    }
    // hub: photo, or a determined face in the viewer's colour
    var hub = b.r * 0.46;
    var hubGrad = ctx.createRadialGradient(-hub * 0.35, -hub * 0.4, 4, 0, 0, hub);
    hubGrad.addColorStop(0, '#ffffff');
    hubGrad.addColorStop(0.25, demo ? '#9ca3af' : b.viewer.color);
    hubGrad.addColorStop(1, demo ? '#4b5563' : b.viewer.color);
    bCirc(0, 0, hub, hubGrad);
    if (b.img && !b.imgBroken && b.img.complete && b.img.naturalWidth > 0) {
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, hub, 0, 6.2832); ctx.clip();
      ctx.drawImage(b.img, -hub, -hub, hub * 2, hub * 2);
      ctx.restore();
      bEll(-hub * 0.34, -hub * 0.48, hub * 0.42, hub * 0.2, 'rgba(255,255,255,.4)', -0.6);
    } else {
      // Eyes lock onto the nearest rival (or travel direction).
      var lookX = speed > 20 ? (b.vx / speed) * hub * 0.13 : 0;
      var lookY = speed > 20 ? (b.vy / speed) * hub * 0.1 : 0;
      var rival = null, rd = 1e12;
      state.blades.forEach(function (o) {
        if (o === b || !o.alive) return;
        var dd = (o.x - b.x) * (o.x - b.x) + (o.y - b.y) * (o.y - b.y);
        if (dd < rd) { rd = dd; rival = o; }
      });
      if (rival && state.phase === 'battle') {
        var rl = Math.sqrt(rd) || 1;
        lookX = (rival.x - b.x) / rl * hub * 0.16;
        lookY = (rival.y - b.y) / rl * hub * 0.13;
      }
      var hurt = t < b.hitFlashUntil;
      var panic = !demo && pct0 < 0.25 && state.phase === 'battle';
      var sleepy = demo;
      [-0.36, 0.36].forEach(function (fx) {
        var ex = fx * hub, ey = -hub * 0.14;
        if (hurt) {
          ctx.strokeStyle = '#fff'; ctx.lineWidth = hub * 0.11; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(ex - hub * 0.15, ey - hub * 0.15);
          ctx.lineTo(ex + hub * 0.15, ey + hub * 0.15); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ex + hub * 0.15, ey - hub * 0.15);
          ctx.lineTo(ex - hub * 0.15, ey + hub * 0.15); ctx.stroke();
        } else if (sleepy) {
          ctx.strokeStyle = '#1f2937'; ctx.lineWidth = hub * 0.09; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(ex, ey - hub * 0.08, hub * 0.17, 0.3, Math.PI - 0.3); ctx.stroke();
        } else {
          bEll(ex, ey, hub * (panic ? 0.26 : 0.2), hub * (panic ? 0.32 : 0.24), '#fff');
          bCirc(ex + lookX, ey + lookY, hub * 0.115, '#17202c');
          bCirc(ex + lookX + hub * 0.04, ey + lookY - hub * 0.05, hub * 0.04, '#fff');
          ctx.strokeStyle = '#17202c'; ctx.lineWidth = hub * 0.1; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ex - hub * 0.2, ey - hub * 0.34);
          ctx.lineTo(ex + hub * 0.18, ey - hub * 0.2 - (fx < 0 ? 0 : hub * 0.02));
          ctx.stroke();
        }
      });
      bEll(-hub * 0.58, hub * 0.24, hub * 0.17, hub * 0.1, 'rgba(244,114,182,.65)');
      bEll(hub * 0.58, hub * 0.24, hub * 0.17, hub * 0.1, 'rgba(244,114,182,.65)');
      if (panic) {
        var sw = (t / 700 + b.name.length) % 1;
        ctx.globalAlpha = 1 - sw;
        bEll(hub * 0.72, -hub * 0.5 + sw * hub * 0.9, hub * 0.09, hub * 0.14, '#7dd3fc');
        ctx.globalAlpha = 1;
      }
      if (hurt) {
        bEll(0, hub * 0.42, hub * 0.17, hub * 0.21, '#7f1d1d');
      } else if (sleepy) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = hub * 0.08; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, hub * 0.3, hub * 0.16, 0.3, Math.PI - 0.3); ctx.stroke();
        ctx.fillStyle = 'rgba(191,219,254,.95)'; ctx.font = '900 ' + Math.round(hub * 0.55) + 'px system-ui';
        ctx.textAlign = 'center';
        var zz = (t / 1000) % 1;
        ctx.globalAlpha = 1 - zz;
        ctx.fillText('z', hub * 0.85 + zz * 12, -hub * 0.7 - zz * 26);
        ctx.globalAlpha = 1; ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = '#7f1d1d'; ctx.beginPath();
        ctx.arc(0, hub * 0.2, hub * 0.28, 0.1 * Math.PI, 0.9 * Math.PI);
        ctx.closePath(); ctx.fill();
        bRR(-hub * 0.22, hub * 0.2, hub * 0.44, hub * 0.12, hub * 0.05, '#fff');
        bEll(0, hub * 0.4, hub * 0.13, hub * 0.06, '#f472b6');
      }
      // initial badge so identity still reads at phone size
      if (!demo) {
        bCirc(0, hub * 1.0, hub * 0.29, '#17202c');
        ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, hub * 1.0, hub * 0.29, 0, 6.2832); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '900 ' + Math.round(hub * 0.44) + 'px system-ui';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((b.name.trim().charAt(0) || '?').toUpperCase(), 0, hub * 1.02);
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      }
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = b.golden ? '#d4af37' : '#111827';
    ctx.beginPath(); ctx.arc(0, 0, hub, 0, 6.2832); ctx.stroke();
    // centre bolt
    if (b.img && !b.imgBroken && b.img.complete && b.img.naturalWidth > 0) {
      bCirc(0, hub * 0.94, hub * 0.2, '#334155');
      bCirc(-2, hub * 0.94 - 2, 3, '#e2e8f0');
    }
    ctx.restore();
    // smoke when badly chipped
    if (!demo && pct0 < 0.3 && b.alive) {
      for (var smi = 0; smi < 3; smi++) {
        var smp = ((t / 900) + smi / 3 + bHash(b.name.length)) % 1;
        ctx.globalAlpha = (1 - smp) * 0.5;
        bCirc(bx + Math.sin(t / 500 + smi * 2.4) * 14, by - b.r - smp * 66,
          9 + smp * 17, '#9ca3af');
      }
      ctx.globalAlpha = 1;
    }
    // cheer notes
    if (!demo && t < b.cheerUntil) {
      ctx.font = '900 30px system-ui'; ctx.textAlign = 'center';
      ctx.fillStyle = '#fde68a';
      ctx.fillText('♪', bx - b.r * 0.7, by - b.r - 16 - Math.sin(t / 200) * 6);
      ctx.fillText('♫', bx + b.r * 0.7, by - b.r - 26 - Math.cos(t / 200) * 6);
      bStar(bx, by - b.r - 34, 13, '#f9a8d4', t / 300);
      ctx.textAlign = 'left';
    }
    if (b.golden && !demo) drawCrown(bx, by - b.r - 26, 0.62, t);
    if (demo) return;
    // name pill + durability bar
    ctx.font = '900 27px system-ui';
    ctx.textAlign = 'center';
    var label = (b.golden ? '👑 ' : '') + b.name +
      (b.sharpUntil > t ? ' ⚡' : '') + (b.shieldCharges > 0 ? ' 🛡️' : '') +
      (t < b.cheerUntil ? ' 📣' : '');
    var tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(8,12,20,.78)';
    ctx.beginPath();
    ctx.roundRect(bx - tw / 2 - 16, by + b.r + 8, tw + 32, 40, 13);
    ctx.fill();
    ctx.strokeStyle = b.viewer.color; ctx.lineWidth = 3; ctx.stroke();
    bCirc(bx - tw / 2 - 2, by + b.r + 28, 6, b.viewer.color);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, bx + 7, by + b.r + 38);
    var barW = Math.max(96, b.r * 1.75);
    var pct = pct0;
    bRR(bx - barW / 2, by + b.r + 54, barW, 16, 8, 'rgba(0,0,0,.72)');
    if (pct > 0) {
      var barGrad = ctx.createLinearGradient(bx - barW / 2, 0, bx + barW / 2, 0);
      if (pct > 0.5) { barGrad.addColorStop(0, '#16a34a'); barGrad.addColorStop(1, '#4ade80'); }
      else if (pct > 0.25) { barGrad.addColorStop(0, '#d97706'); barGrad.addColorStop(1, '#fbbf24'); }
      else { barGrad.addColorStop(0, '#b91c1c'); barGrad.addColorStop(1, '#f87171'); }
      bRR(bx - barW / 2 + 2, by + b.r + 56, Math.max(10, (barW - 4) * pct), 12, 6, barGrad);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
    for (var seg2 = 1; seg2 < 4; seg2++) {
      ctx.beginPath();
      ctx.moveTo(bx - barW / 2 + barW * seg2 / 4, by + b.r + 55);
      ctx.lineTo(bx - barW / 2 + barW * seg2 / 4, by + b.r + 69);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
  }
  function drawWreck(b) {
    var t = now();
    ctx.save(); ctx.translate(b.x, b.y);
    bEll(8, b.r * 0.7, b.r * 0.85, b.r * 0.22, 'rgba(0,0,0,.45)');
    ctx.rotate(b.angle);
    ctx.beginPath();
    for (var i = 0; i <= 18; i++) {
      var a = (i / 18) * Math.PI * 1.45 + 0.4;
      var rr = (i % 2 === 0 ? b.r : b.r * 0.85);
      var px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.lineTo(0, 0); ctx.closePath();
    var grad = ctx.createRadialGradient(0, 0, 8, 0, 0, b.r);
    grad.addColorStop(0, '#6b7280'); grad.addColorStop(1, '#1f2937');
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = '#0b1120'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3.4;
    for (var ci = 0; ci < 3; ci++) {
      var ca = 0.7 + ci * 0.8;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ca) * b.r * 0.55, Math.sin(ca) * b.r * 0.55);
      ctx.lineTo(Math.cos(ca + 0.4) * b.r * 0.9, Math.sin(ca + 0.4) * b.r * 0.9);
      ctx.stroke();
    }
    ctx.restore();
    // dazed hub face
    var hub = b.r * 0.42;
    bCirc(b.x, b.y, hub, '#4b5563');
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(b.x, b.y, hub, 0, 6.2832); ctx.stroke();
    ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    [-0.34, 0.34].forEach(function (fx) {
      var ex = b.x + fx * hub, ey = b.y - hub * 0.14;
      ctx.beginPath(); ctx.moveTo(ex - 8, ey - 8); ctx.lineTo(ex + 8, ey + 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex + 8, ey - 8); ctx.lineTo(ex - 8, ey + 8); ctx.stroke();
    });
    ctx.beginPath(); ctx.arc(b.x, b.y + hub * 0.62, hub * 0.24, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    for (var smi = 0; smi < 2; smi++) {
      var smp = ((t / 1300) + smi / 2) % 1;
      ctx.globalAlpha = (1 - smp) * 0.42;
      bCirc(b.x + Math.sin(t / 600 + smi * 3) * 12, b.y - b.r * 0.6 - smp * 52, 8 + smp * 14, '#9ca3af');
    }
    ctx.globalAlpha = 1;
    ctx.font = '900 23px system-ui'; ctx.textAlign = 'center';
    var tw = ctx.measureText(b.name).width;
    bRR(b.x - tw / 2 - 12, b.y + b.r * 0.72, tw + 24, 34, 11, 'rgba(8,12,20,.66)');
    ctx.fillStyle = 'rgba(229,231,235,.92)';
    ctx.fillText(b.name, b.x, b.y + b.r * 0.72 + 25);
    ctx.textAlign = 'left';
  }
  function draw() {
    var t = now();
    var w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 450);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    // stadium backdrop
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1e293b'); bg.addColorStop(0.42, '#111827'); bg.addColorStop(1, '#2a0a0a');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    // steel apron around the pit
    ctx.fillStyle = '#232d3d'; ctx.fillRect(0, 238, w, h - 238);
    ctx.strokeStyle = 'rgba(148,163,184,.16)'; ctx.lineWidth = 3;
    for (var gx = 0; gx <= 8; gx++) {
      ctx.beginPath(); ctx.moveTo(gx * 129, 238); ctx.lineTo(gx * 129 - 60, h); ctx.stroke();
    }
    for (var gy = 0; gy < 6; gy++) {
      ctx.beginPath(); ctx.moveTo(0, 300 + gy * 132); ctx.lineTo(w, 300 + gy * 132); ctx.stroke();
    }
    for (var rvi = 0; rvi < 40; rvi++) {
      bCirc(30 + bHash(rvi * 7) * 972, 262 + bHash(rvi * 11) * 740, 4.5, 'rgba(203,213,225,.4)');
    }
    drawCrowd(t);
    // pit wall shadow + outer rim
    bEll(ARENA.cx, ARENA.cy + 26, ARENA.r + 30, ARENA.r + 18, 'rgba(0,0,0,.55)');
    var rim = ctx.createRadialGradient(ARENA.cx - 140, ARENA.cy - 160, 120, ARENA.cx, ARENA.cy, ARENA.r + 26);
    rim.addColorStop(0, '#7f1d1d'); rim.addColorStop(0.75, '#450a0a'); rim.addColorStop(1, '#1c0505');
    bCirc(ARENA.cx, ARENA.cy, ARENA.r + 24, rim);
    // pit floor: plates, shading, scorch, scratches
    ctx.save();
    ctx.beginPath(); ctx.arc(ARENA.cx, ARENA.cy, ARENA.r, 0, 6.2832); ctx.clip();
    var floor = ctx.createRadialGradient(ARENA.cx - 120, ARENA.cy - 140, 60, ARENA.cx, ARENA.cy, ARENA.r);
    floor.addColorStop(0, '#5b6b82'); floor.addColorStop(0.45, '#334155');
    floor.addColorStop(0.8, '#1e293b'); floor.addColorStop(1, '#0b1120');
    ctx.fillStyle = floor; ctx.fillRect(ARENA.cx - ARENA.r, ARENA.cy - ARENA.r, ARENA.r * 2, ARENA.r * 2);
    ctx.strokeStyle = 'rgba(15,23,42,.55)'; ctx.lineWidth = 4;
    for (var pi = -3; pi <= 3; pi++) {
      ctx.beginPath(); ctx.moveTo(ARENA.cx + pi * 128, ARENA.cy - ARENA.r);
      ctx.lineTo(ARENA.cx + pi * 128, ARENA.cy + ARENA.r); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ARENA.cx - ARENA.r, ARENA.cy + pi * 128);
      ctx.lineTo(ARENA.cx + ARENA.r, ARENA.cy + pi * 128); ctx.stroke();
    }
    for (var sci = 0; sci < 26; sci++) {
      var sx = ARENA.cx + (bHash(sci * 13) - 0.5) * ARENA.r * 1.7;
      var sy = ARENA.cy + (bHash(sci * 17) - 0.5) * ARENA.r * 1.7;
      var sa = bHash(sci * 19) * 6.28, sl = 26 + bHash(sci) * 74;
      ctx.strokeStyle = sci % 3 ? 'rgba(226,232,240,.20)' : 'rgba(0,0,0,.4)';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(sa) * sl, sy + Math.sin(sa) * sl); ctx.stroke();
    }
    for (var sci2 = 0; sci2 < 7; sci2++) {
      bEll(ARENA.cx + (bHash(sci2 * 23) - 0.5) * 620,
        ARENA.cy + (bHash(sci2 * 29) - 0.5) * 620,
        42 + bHash(sci2) * 52, 20 + bHash(sci2 * 3) * 22, 'rgba(0,0,0,.30)', bHash(sci2) * 3);
    }
    // concentric rings + centre emblem (shield + crossed swords)
    [0.78, 0.55, 0.32].forEach(function (f, ri) {
      ctx.strokeStyle = ri === 1 ? 'rgba(248,113,113,.30)' : 'rgba(248,250,252,.15)';
      ctx.lineWidth = ri === 1 ? 6 : 4;
      ctx.setLineDash(ri === 1 ? [26, 18] : []);
      ctx.lineDashOffset = ri === 1 ? -t / 60 : 0;
      ctx.beginPath(); ctx.arc(ARENA.cx, ARENA.cy, ARENA.r * f, 0, 6.2832); ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.save(); ctx.translate(ARENA.cx, ARENA.cy); ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#f8fafc'; ctx.beginPath();
    ctx.moveTo(-58, -66); ctx.lineTo(58, -66); ctx.lineTo(58, 6);
    ctx.quadraticCurveTo(58, 58, 0, 84); ctx.quadraticCurveTo(-58, 58, -58, 6);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-40, 44); ctx.lineTo(40, -48); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, 44); ctx.lineTo(-40, -48); ctx.stroke();
    ctx.restore(); ctx.globalAlpha = 1;
    // battle glow ring / lobby calm ring
    var pulse = 0.5 + 0.5 * Math.sin(t / (state.phase === 'battle' ? 320 : 900));
    ctx.strokeStyle = state.phase === 'battle'
      ? 'rgba(248,113,113,' + (0.35 + pulse * 0.4) + ')'
      : 'rgba(147,197,253,' + (0.22 + pulse * 0.25) + ')';
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.arc(ARENA.cx, ARENA.cy, ARENA.r - 30, 0, 6.2832); ctx.stroke();
    ctx.restore();
    // hazard rim segments + rivets with highlights
    for (var hi = 0; hi < 36; hi++) {
      var ha = (hi / 36) * Math.PI * 2;
      ctx.strokeStyle = hi % 2 ? '#f59e0b' : '#991b1b';
      ctx.lineWidth = 25;
      ctx.beginPath();
      ctx.arc(ARENA.cx, ARENA.cy, ARENA.r + 8, ha, ha + Math.PI / 18.6);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(ARENA.cx, ARENA.cy, ARENA.r - 6, 0, 6.2832); ctx.stroke();
    ctx.beginPath(); ctx.arc(ARENA.cx, ARENA.cy, ARENA.r + 21, 0, 6.2832); ctx.stroke();
    for (var i = 0; i < 28; i++) {
      var a = (i / 28) * Math.PI * 2;
      var rx = ARENA.cx + Math.cos(a) * (ARENA.r - 38);
      var ry = ARENA.cy + Math.sin(a) * (ARENA.r - 38);
      bCirc(rx, ry, 7.5, '#94a3b8'); bCirc(rx - 2.4, ry - 2.4, 2.8, '#f1f5f9');
    }
    drawTorch(66, 906, t, 1.7);
    drawTorch(966, 906, t, 4.2);
    // wreckage first, then live blades
    state.blades.filter(function (b) { return !b.alive; })
      .forEach(function (b) { drawWreck(b); });
    var alive = aliveBlades();
    var champs = state.phase === 'ceremony' ? state.champions : [];
    if (alive.length < SETTINGS.minBladesToBattle && state.phase === 'lobby') {
      drawBlade({ x: ARENA.cx, y: ARENA.cy - 30, r: 104,
        angle: t / 900, shieldCharges: 0, sharpUntil: 0,
        hitFlashUntil: 0, golden: false, name: 'demo', vx: 0, vy: 0,
        durability: 1, maxDurability: 1, cheerUntil: 0,
        viewer: { color: '#64748b' }, img: null, imgBroken: true }, true);
      bRR(ARENA.cx - 252, ARENA.cy + 118, 504, 76, 18, 'rgba(8,12,20,.82)');
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(ARENA.cx - 252, ARENA.cy + 118, 504, 76, 18); ctx.stroke();
      ctx.font = '900 40px system-ui'; ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.fillText('waiting for blades…', ARENA.cx, ARENA.cy + 168);
      ctx.textAlign = 'left';
    }
    alive.forEach(function (b) {
      if (champs.indexOf(b.name) === -1) drawBlade(b, false);
    });
    // champion spotlight: enlarged at centre under beams + crown
    if (champs.length) {
      champs.forEach(function (name, ci) {
        var b = bladeOf(name);
        if (!b) return;
        var cxp = ARENA.cx + (champs.length > 1 ? (ci === 0 ? -168 : 168) : 0);
        var cyp = 348 + Math.sin(t / 520 + ci * 2) * 9;
        [-1, 1].forEach(function (sgn) {
          var beam = ctx.createLinearGradient(sgn < 0 ? 74 : 958, 150, cxp, cyp);
          beam.addColorStop(0, 'rgba(254,249,195,.34)'); beam.addColorStop(1, 'rgba(254,249,195,.05)');
          ctx.fillStyle = beam; ctx.beginPath();
          ctx.moveTo(sgn < 0 ? 74 : 958, 150);
          ctx.lineTo(cxp - 150, cyp + 150); ctx.lineTo(cxp + 150, cyp + 150);
          ctx.closePath(); ctx.fill();
        });
        ctx.save(); ctx.translate(cxp, cyp); ctx.rotate(t / 7000);
        for (var ri = 0; ri < 12; ri++) {
          ctx.rotate(Math.PI / 6);
          ctx.fillStyle = ri % 2 ? 'rgba(253,224,71,.16)' : 'rgba(248,113,113,.10)';
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(300, -30); ctx.lineTo(300, 30); ctx.fill();
        }
        ctx.restore();
        var copy = {};
        for (var k in b) copy[k] = b[k];
        copy.x = cxp; copy.y = cyp; copy.r = Math.max(104, b.r * 1.45);
        copy.vx = 0; copy.vy = 0; copy.golden = true;
        drawBlade(copy, false);
        drawCrown(cxp, cyp - copy.r - 44, 1.05, t);
      });
      // confetti rain
      var confCols = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#fde047'];
      for (var ci2 = 0; ci2 < 90; ci2++) {
        var fall = ((t / 2600) + bHash(ci2 * 7)) % 1;
        var cxx = bHash(ci2 * 11) * w + Math.sin(t / 500 + ci2) * 26;
        var cyy = 240 + fall * 720;
        ctx.save(); ctx.translate(cxx, cyy);
        ctx.rotate(t / 420 + ci2 * 1.7);
        ctx.globalAlpha = 0.95 - fall * 0.35;
        ctx.fillStyle = confCols[ci2 % confCols.length];
        if (ci2 % 4 === 0) { ctx.beginPath(); ctx.arc(0, 0, 7, 0, 6.2832); ctx.fill(); }
        else ctx.fillRect(-9, -5, 18, 10);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
    // sparks as glowing streaks
    state.sparks.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 500));
      ctx.strokeStyle = p.color; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
      ctx.stroke();
      bCirc(p.x, p.y, 3.6, '#fff7ed');
    });
    ctx.globalAlpha = 1;
    // ambient embers
    for (var ei = 0; ei < 42; ei++) {
      var ex = (bHash(ei * 19) * w + Math.sin(t / 2100 + ei * 2.1) * 30 + w) % w;
      var ey = h - ((bHash(ei * 23) * h + t * 0.035 * (0.5 + bHash(ei))) % h);
      ctx.globalAlpha = 0.2 + 0.45 * Math.abs(Math.sin(t / 760 + ei * 2.7));
      bCirc(ex, ey, 2.2 + bHash(ei * 3) * 2.8, ei % 3 ? '#fb923c' : '#fde047');
    }
    ctx.globalAlpha = 1;
    // vignette
    var vg = ctx.createRadialGradient(ARENA.cx, ARENA.cy, 400, ARENA.cx, ARENA.cy, 840);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.52)');
        ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 140 * age * age;
      var pop = age < 0.15 ? 0.55 + (age / 0.15) * 0.6 : 1.15 - Math.min(0.15, (age - 0.15) * 0.22);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy); ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(8,12,20,.9)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  // ------------------------------------------------------------ render / tick
  function phaseLabel() {
    if (state.phase === 'lobby') return '🏟️ LOBBY';
    if (state.phase === 'battle') return '⚔️ BATTLE';
    return '👑 CEREMONY';
  }
  function render() {
    $('ba-round').textContent = state.round;
    $('ba-alive').textContent = aliveBlades().length +
      (state.blades.length ? ' / ' + state.blades.length : '');
    $('ba-kos').textContent = state.totalKos;
    var leftMs = Math.max(0, state.phaseEndsAt - now());
    var totalMs = state.phase === 'lobby' ? SETTINGS.lobbyMs
      : state.phase === 'battle' ? SETTINGS.battleMs : SETTINGS.ceremonyMs;
    $('ba-timer').textContent = phaseLabel() + ' ' +
      Math.ceil(leftMs / 1000) + 's';
    timerBar.set(Math.round(leftMs / 1000), Math.round(totalMs / 1000));
    timerBar.setLabel('⏱️ ' + phaseLabel() + ' — ROUND ' + state.round);
    timerBar.setValueText(Math.ceil(leftMs / 1000) + 's left · ' +
      aliveBlades().length + ' blades alive' +
      (state.nextRoundQueue.length
        ? ' · ' + state.nextRoundQueue.length + ' queued' : ''));
    board.render(standings().filter(function (b) { return b.alive; })
      .map(function (b) {
        return { name: b.name, photoUrl: b.viewer.photoUrl,
          value: Math.max(0, Math.round(b.durability)) };
      }));
    var cw = $('ba-champs');
    var champNames = Object.keys(state.wins).sort(function (a, b) {
      return state.wins[b] - state.wins[a];
    });
    cw.innerHTML = champNames.length
      ? champNames.slice(0, 4).map(function (n) {
          return '<div class="ba-champ-row">👑 <span style="flex:1">' +
            TikLive.escapeHtml(n) + '</span><span>×' + state.wins[n] +
            '</span></div>';
        }).join('')
      : '<div class="tl-lb-empty">No champions yet</div>';
    // Count-up durability + rank-change flash.
    var rows = standings().filter(function (b) { return b.alive; });
    var els = $('ba-board').querySelectorAll('.tl-lb-row');
    rows.forEach(function (b, i) {
      var target = Math.max(0, Math.round(b.durability));
      var shown = shownBoardVals[b.name];
      if (shown == null) shown = target;
      shown += (target - shown) * 0.4;
      if (Math.abs(target - shown) < 1) shown = target;
      shownBoardVals[b.name] = shown;
      if (!els[i]) return;
      var vEl = els[i].querySelector('.tl-lb-value');
      if (vEl) vEl.textContent = Math.round(shown);
      var prev = prevBoardOrder.indexOf(b.name);
      if (prev > i) {
        els[i].style.background = 'rgba(253,224,71,.4)';
        var rk = els[i].querySelector('.tl-lb-rank');
        if (rk) rk.textContent = (i + 1) + '▲';
      }
    });
    prevBoardOrder = rows.map(function (b) { return b.name; });
    updateTensionAttractPrompt(rows);
  }
  function updateTensionAttractPrompt(rows) {
    var msg = '';
    var leftMs = state.phaseEndsAt - now();
    if (state.phase === 'battle') {
      var alive = aliveBlades();
      var fragile = alive.filter(function (b) {
        return b.durability / b.maxDurability < 0.15;
      })[0];
      if (alive.length === 2) msg = '⚔️ FINAL TWO: ' + alive[0].name + ' vs ' + alive[1].name + '!';
      else if (fragile) msg = '💥 ' + fragile.name + ' is one hit from shattering — gift a shield!';
      else if (rows.length >= 2 && rows[0].durability - rows[1].durability <= 5)
        msg = '🔥 ' + rows[1].name + ' is right on ' + rows[0].name + '’s teeth!';
      else if (leftMs < 6000) msg = '⏱️ ' + Math.ceil(leftMs / 1000) + 's left — highest durability takes the crown!';
    }
    var tEl = $('ba-tension');
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    var cta = $('ba-cta');
    if (state.phase === 'lobby') cta.innerHTML = '❤️ Tap or comment <b>“join”</b> — your blade spawns before the battle!';
    else if (state.phase === 'battle') cta.innerHTML = '🎁 Gift YOUR blade: spin-up / sharp edge / shield / golden · ❤️ likes spin you faster';
    else cta.innerHTML = '👑 Next round soon — tap or comment “join” to enter!';
    var attract = $('ba-attract');
    if (state.phase === 'lobby' && !state.blades.length) {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [['🪚', 'Tap or comment “join”', 'your photo becomes a spinning saw'],
          ['⚔️', 'Blades clash', 'chip rivals’ durability to zero'],
          ['👑', 'Last blade standing', 'takes the crown']];
        $('ba-attract-emoji').textContent = lines[attractStep][0];
        $('ba-attract-big').textContent = lines[attractStep][1];
        $('ba-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
  }
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(0.05, (t - lastTick) / 1000);
    lastTick = t;
    processPowers();
    if (t >= hitStopUntil) stepPhysics(dt);
    if (SETTINGS.autoStartNextRound) {
      if (state.phase === 'lobby') {
        var early = aliveBlades().length >= SETTINGS.minBladesEarlyStart &&
          t - state.lobbyStartedAt >= SETTINGS.lobbyMinMs;
        if (early || t >= state.phaseEndsAt) startBattle();
      } else if (state.phase === 'battle' && t >= state.phaseEndsAt) {
        crownChampion('timer');
      } else if (state.phase === 'ceremony' && t >= state.phaseEndsAt) {
        nextRound();
      }
    } else if (state.phase === 'battle' && t >= state.phaseEndsAt) {
      crownChampion('timer');   // round timer always crowns
    }
    draw();
    render();
  }, 33);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ wins: state.wins, hall: state.hall,
      lastChampion: state.lastChampion, round: state.round,
      totalKos: state.totalKos });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved) {
    state.wins = saved.wins || {};
    state.hall = saved.hall || [];
    state.lastChampion = saved.lastChampion || null;
    state.totalKos = saved.totalKos || 0;
    if (state.lastChampion) {
      $('ba-last').textContent = '👑 Last champion: ' + state.lastChampion +
        ' — tap or comment “join” to challenge them!';
    }
  }
  render();
  draw();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      state = freshState();
      store.clear();
      $('ba-ceremony').classList.add('hidden');
      $('ba-last').textContent =
        '👑 No champion yet tonight — be the first blade standing.';
      setBanner('🪚 WAITING FOR BLADES — TAP OR COMMENT “JOIN” 🪚');
      setStatus('⚔️ Blades spawn at the arena edge. Last blade spinning wins the crown!');
      render();
      draw();
    },
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        round: state.round,
        bladesAlive: aliveBlades().length,
        bladesTotal: state.blades.length,
        blades: state.blades.map(function (b) {
          return { name: b.name, alive: b.alive,
            durability: Math.max(0, Math.round(b.durability)),
            kos: b.kos, shield: b.shieldCharges, golden: b.golden };
        }),
        eliminations: state.eliminations.slice(),
        totalKos: state.totalKos,
        champion: state.champion,
        champions: state.champions.slice(),
        lastChampion: state.lastChampion,
        wins: state.wins,
        nextRoundQueue: state.nextRoundQueue.length,
        pendingPowers: state.pendingPowers.length,
        timerLeftSec: Math.max(0,
          Math.ceil((state.phaseEndsAt - now()) / 1000)),
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
