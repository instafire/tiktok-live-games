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
      setMoment('🛡️ ' + target.name + '’s shield ring blocks the hit!');
      feed.push({ viewer: target.viewer, text: '🛡️ shield blocked a clash' });
      TikLive.audio.chaChing();
      return;
    }
    target.durability -= dmg;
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
  function drawBlade(b, demo) {
    var wobble = now() < b.hitFlashUntil
      ? Math.sin(now() / 24) * 5 : 0;
    ctx.save();
    ctx.translate(b.x + wobble, b.y);
    if (b.shieldCharges > 0) {
      ctx.strokeStyle = 'rgba(147,197,253,.95)';
      ctx.lineWidth = 6;
      ctx.setLineDash([18, 12]);
      ctx.lineDashOffset = -now() / 22;
      ctx.beginPath();
      ctx.arc(0, 0, b.r + 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (b.sharpUntil > now()) {
      ctx.shadowColor = '#f87171';
      ctx.shadowBlur = 34;
    }
    // Saw disc with teeth.
    ctx.save();
    ctx.rotate(b.angle);
    var teeth = 18;
    ctx.beginPath();
    for (var i = 0; i < teeth * 2; i++) {
      var a = (i / (teeth * 2)) * Math.PI * 2;
      var rr = i % 2 === 0 ? b.r : b.r * 0.86;
      var px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    var grad = ctx.createRadialGradient(0, 0, b.r * 0.2, 0, 0, b.r);
    if (b.golden) {
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.65, '#f59e0b');
      grad.addColorStop(1, '#b45309');
    } else if (demo) {
      grad.addColorStop(0, '#e5e7eb');
      grad.addColorStop(1, '#6b7280');
    } else {
      grad.addColorStop(0, '#f8fafc');
      grad.addColorStop(0.6, '#cbd5e1');
      grad.addColorStop(1, '#64748b');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = now() < b.hitFlashUntil ? '#ef4444' : '#1f2937';
    ctx.stroke();
    // Grooves so the spin reads on camera.
    ctx.strokeStyle = 'rgba(31,41,55,.45)';
    ctx.lineWidth = 5;
    for (var g = 0; g < 4; g++) {
      var ga = g * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ga) * b.r * 0.42, Math.sin(ga) * b.r * 0.42);
      ctx.lineTo(Math.cos(ga) * b.r * 0.8, Math.sin(ga) * b.r * 0.8);
      ctx.stroke();
    }
    ctx.restore();
    ctx.shadowBlur = 0;
    // Hub: owner's photo, or initial in their colour.
    var hub = b.r * 0.44;
    ctx.beginPath();
    ctx.arc(0, 0, hub, 0, Math.PI * 2);
    ctx.closePath();
    if (b.img && !b.imgBroken && b.img.complete && b.img.naturalWidth > 0) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(b.img, -hub, -hub, hub * 2, hub * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = demo ? '#4b5563' : b.viewer.color;
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '900 ' + Math.round(hub * 1.05) + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(demo ? '🪚' :
        (b.name.trim().charAt(0) || '?').toUpperCase(), 0, 2);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = b.golden ? '#d4af37' : '#111827';
    ctx.beginPath();
    ctx.arc(0, 0, hub, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    if (demo) return;
    // Name + durability under the blade.
    ctx.font = '900 27px system-ui';
    ctx.textAlign = 'center';
    var label = (b.golden ? '👑 ' : '') + b.name +
      (now() < b.cheerUntil ? ' 📣' : '');
    var tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(0,0,0,.62)';
    ctx.beginPath();
    ctx.roundRect(b.x - tw / 2 - 12, b.y + b.r + 8, tw + 24, 38, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(label, b.x, b.y + b.r + 37);
    var barW = Math.max(90, b.r * 1.7);
    var pct = Math.max(0, b.durability / b.maxDurability);
    ctx.fillStyle = 'rgba(0,0,0,.65)';
    ctx.fillRect(b.x - barW / 2, b.y + b.r + 52, barW, 14);
    ctx.fillStyle = pct > 0.5 ? '#22c55e' : pct > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(b.x - barW / 2, b.y + b.r + 52, barW * pct, 14);
    ctx.textAlign = 'left';
  }
  function draw() {
    var w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    // Pit floor.
    var floor = ctx.createRadialGradient(ARENA.cx, ARENA.cy, 60,
      ARENA.cx, ARENA.cy, ARENA.r);
    floor.addColorStop(0, '#4b5563');
    floor.addColorStop(0.7, '#1f2937');
    floor.addColorStop(1, '#0b1120');
    ctx.fillStyle = floor;
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r, 0, Math.PI * 2);
    ctx.fill();
    // Concentric rings + centre emblem.
    [0.78, 0.55, 0.32].forEach(function (f) {
      ctx.strokeStyle = 'rgba(248,250,252,.14)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ARENA.cx, ARENA.cy, ARENA.r * f, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.font = '150px system-ui';
    ctx.textAlign = 'center';
    ctx.globalAlpha = 0.16;
    ctx.fillText('⚔️', ARENA.cx, ARENA.cy + 54);
    ctx.globalAlpha = 1;
    // Hazard rim + rivets.
    ctx.lineWidth = 26;
    ctx.strokeStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r - 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([34, 26]);
    ctx.strokeStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(ARENA.cx, ARENA.cy, ARENA.r - 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#d1d5db';
    for (var i = 0; i < 28; i++) {
      var a = (i / 28) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(ARENA.cx + Math.cos(a) * (ARENA.r - 40),
        ARENA.cy + Math.sin(a) * (ARENA.r - 40), 7, 0, Math.PI * 2);
      ctx.fill();
    }
    // Demo blade keeps an empty pit alive.
    var alive = aliveBlades();
    if (alive.length < SETTINGS.minBladesToBattle && state.phase === 'lobby') {
      drawBlade({ x: ARENA.cx, y: ARENA.cy, r: 96,
        angle: now() / 160, shieldCharges: 0, sharpUntil: 0,
        hitFlashUntil: 0, golden: false, name: 'demo',
        viewer: { color: '#4b5563' }, img: null, imgBroken: true }, true);
      ctx.font = '900 40px system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.fillText('waiting for blades…', ARENA.cx, ARENA.cy + 190);
      ctx.textAlign = 'left';
    }
    alive.forEach(function (b) { drawBlade(b, false); });
    // Sparks on top.
    state.sparks.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 500));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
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
  }
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(0.05, (t - lastTick) / 1000);
    lastTick = t;
    processPowers();
    stepPhysics(dt);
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
