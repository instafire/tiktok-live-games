/* Midnight Delivery — 2 AM horror chase. Chat picks HAUNT (send the
   ghosts) or PROTECT (keep the rider alive). Rider delivers = PROTECT
   wins the round; ghosts catch him = HAUNT wins. First side to 3
   round wins takes the night. Canvas stand-in for the 3D chase. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '112-midnight-delivery',
    // Round structure (suggested defaults — distance/catch rules are
    // not stated on the source page).
    deliveryDistance: 400,        // metres to the delivery point
    baseSpeed: 38,                // TEST SCALE m/s (real: ~2.4, so a
                                  // 400 m run fills the 3 min timer)
    roundTimerMs: 25000,          // TEST-SHORTENED (real: 180000)
    sidePickMs: 2500,             // TEST-SHORTENED (real: 30000)
    resultsMs: 5000,              // TEST-SHORTENED (real: 12000)
    seriesWins: 3,                // first to 3 round wins takes the night
    autoStart: true,              // unattended fallback: chase starts
                                  // itself; streamer S/button pre-empts
    // Rider / ghosts.
    riderHealth: 100,             // "scare" points; 0 = caught
    scareDamage: 16,              // per unshielded ghost contact
    ghostCap: 15,                 // concurrent ghosts; excess queues
    ghostBaseSpeed: 150,          // px/s closing before rider speed
    bigGhostSpeedBonus: 34,
    ambientGhostFloor: 2,         // baseline ghosts so one-sided rooms
    ambientGhostIntervalMs: 4000, // TEST-SHORTENED (real: 9000) still chase
    horrorIntensity: 1,           // 0..2 fog / flicker / vignette scale
    // Side rules.
    sideSwitchAllowed: true,      // comment the other word to switch
    commentCooldownMs: 1200,      // per-viewer keyword effect cooldown
    // GIFT SIDE MAPPING (judgment call — the source page does not say
    // which side a gift helps). Default: a gift helps the gifter's
    // own side. Flip giftSideMode to 'protect' or 'haunt' to make
    // every gift help that side instead. A gifter with no side is
    // auto-backed (paid gifts never drop, nobody is prompted away):
    // unjoinedGiftSide 'protect' | 'haunt' | 'balance' (smaller side).
    giftSideMode: 'gifter',
    unjoinedGiftSide: 'protect',
    followJoinSide: 'balance',    // sideless follower joins smaller side
    giftGapMs: 450,               // FIFO gift queue, overflow carries
    // Effects (suggested defaults).
    protectCommentSpeedPct: 2,    // +2% speed per PROTECT comment…
    protectCommentMs: 5000,       // …for 5 s, stacking to the cap
    protectCommentRepair: 2,      // …and repairs 2 scare points
    protectSpeedCapPct: 20,
    likesPerStreetlight: 100,     // every 100 likes: +5% speed…
    likeSpeedPct: 5,
    likeSpeedMs: 5000,            // TEST-SHORTENED (real: 10000)
    likeSpeedCapPct: 20,
    shieldMs: 8000,               // light-barrier lifetime
    fogMs: 5000,                  // haunt large-gift fog slow
    fogSpeedFactor: 0.75,
    // Streamer steering: autopilot dodges unattended; arrow/W/S keys
    // pre-empt it. Gifts never trigger the fallback.
    autopilot: true,
    hornCooldownMs: 6000,
    leaderboardRows: 5,
    rngSeed: 112,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'sidepick',          // sidepick -> chase -> results -> …
      round: 1,
      series: { haunt: 0, protect: 0 },
      nightWinner: null,
      outcome: null,              // delivered | caught | survived
      roundWinner: null,
      distance: 0,
      health: SETTINGS.riderHealth,
      speed: 0,
      shieldCharges: 0, shieldUntil: 0, shieldBy: null,
      boosts: [],                 // {pct, until, kind}
      fogUntil: 0, lightUntil: 0,
      ghosts: [], ghostQueue: [], // queue carries across rounds
      pendingEffects: [],         // protect effects banked off-chase
      sides: {},                  // name -> 'haunt' | 'protect'
      roundPoints: { haunt: 0, protect: 0 },
      contrib: {},                // name -> {haunt, protect} session
      viewers: {},
      rider: { x: 640, y: 560, manualUntil: 0 },
      keys: {},
      scroll: 0,
      sidePickEndsAt: Date.now() + SETTINGS.sidePickMs,
      chaseEndsAt: 0, resultsEndsAt: 0,
      nextAmbientAt: 0,
      lastHitAt: 0, lastBeatAt: 0, hornReadyAt: 0,
      giftQueue: [], nextGiftAt: 0,
      likeProgress: 0,
      ghostsSpawned: 0, ghostsRepelled: 0, scares: 0,
      lastEvent: null,
      rngState: SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var hauntBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var protectBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var distBar = TikLive.progressBar('📦 DELIVERY');
  var healthBar = TikLive.progressBar('❤️ RIDER NERVE');
  var $ = function (id) { return document.getElementById(id); };
  $('md-feed').appendChild(feed.root);
  $('md-haunters').appendChild(hauntBoard.root);
  $('md-protectors').appendChild(protectBoard.root);
  $('md-dist-bar').appendChild(distBar.root);
  $('md-health-bar').appendChild(healthBar.root);
  var canvas = $('md-canvas');
  var ctx = canvas.getContext('2d');
  var photoCache = {};

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function setStatus(t) { $('md-status').textContent = t; }
  function setMoment(t) { $('md-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('md-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    if (viewer.photoUrl && !photoCache[viewer.name]) {
      var img = new Image();
      img.src = viewer.photoUrl;
      photoCache[viewer.name] = img;
    }
    return state.viewers[viewer.name];
  }
  function sideCount(side) {
    return Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === side;
    }).length;
  }
  function smallerSide() {
    return sideCount('haunt') <= sideCount('protect') ? 'haunt' : 'protect';
  }
  function score(name, side, pts) {
    if (!state.contrib[name]) state.contrib[name] = { haunt: 0, protect: 0 };
    state.contrib[name][side] += pts;
    state.roundPoints[side] += pts;
  }
  function joinSide(viewer, side, via) {
    var prev = state.sides[viewer.name];
    if (prev === side) return false;
    if (prev && !SETTINGS.sideSwitchAllowed) {
      feed.push({ viewer: viewer, text: '🚫 side-switching is off tonight' });
      return false;
    }
    state.sides[viewer.name] = side;
    state.lastEvent = 'side:' + side + ':' + viewer.name;
    feed.push({ viewer: viewer, text: (side === 'haunt' ? '👻 HAUNT' : '🛡️ PROTECT') +
      (prev ? ' (switched sides!)' : ' joined') + (via ? ' · ' + via : '') });
    floatText((side === 'haunt' ? '👻 ' : '🛡️ ') + viewer.name);
    return true;
  }
  function autoSide(viewer, rule, via) {
    var side = rule === 'balance' ? smallerSide() : rule;
    joinSide(viewer, side, via);
    return side;
  }
  function floatText(text, xPct, yPct) {
    var el = document.createElement('div');
    el.className = 'md-float';
    el.textContent = text;
    el.style.left = (xPct != null ? xPct : 26 + rng() * 48) + '%';
    el.style.top = (yPct != null ? yPct : 34 + rng() * 30) + '%';
    $('md-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 3300);
  }
  function burst(n, glyphs) {
    var fx = $('md-fx');
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'md-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%';
      d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2900); })(d);
    }
  }
  function boostPct(kind) {
    var t = now();
    var sum = 0;
    state.boosts.forEach(function (b) {
      if (b.until > t && (!kind || b.kind === kind)) sum += b.pct;
    });
    return sum;
  }
  function addBoost(pct, ms, kind) {
    state.boosts.push({ pct: pct, until: now() + ms, kind: kind || 'protect' });
  }
  function repair(n) {
    state.health = Math.min(SETTINGS.riderHealth, state.health + n);
  }
  function addShield(charges, by) {
    state.shieldCharges += charges;
    state.shieldUntil = Math.max(state.shieldUntil, now() + SETTINGS.shieldMs);
    state.shieldBy = by;
  }

  // ------------------------------------------------------------ ghosts
  function spawnGhost(by, big) {
    var ghost = {
      by: by, big: !!big,
      x: 40 + rng() * 200,
      y: Math.max(300, Math.min(800,
        state.rider.y + (rng() - 0.5) * 520)),
      vx: 0, seed: rng() * 1000, repelled: false
    };
    state.ghosts.push(ghost);
    state.ghostsSpawned++;
    return ghost;
  }
  function queueGhost(by, big) {
    // Cap + spawn queue: overflow (incl. paid wave ghosts) carries
    // over into the chase / next round — never dropped.
    if (state.phase === 'chase' && state.ghosts.length < SETTINGS.ghostCap) {
      spawnGhost(by, big);
    } else {
      state.ghostQueue.push({ by: by, big: !!big });
    }
  }
  function drainGhostQueue() {
    while (state.phase === 'chase' && state.ghostQueue.length &&
           state.ghosts.length < SETTINGS.ghostCap) {
      var q = state.ghostQueue.shift();
      spawnGhost(q.by, q.big);
    }
  }
  function repelGhost(ghost) {
    ghost.repelled = true;
    ghost.vx = -300;
    state.ghostsRepelled++;
  }

  // ------------------------------------------------------------ round flow
  function startChase(byStreamer) {
    if (state.phase !== 'sidepick') return;
    state.phase = 'chase';
    state.distance = 0;
    state.health = SETTINGS.riderHealth;
    state.outcome = null;
    state.roundWinner = null;
    state.chaseEndsAt = now() + SETTINGS.roundTimerMs;
    state.nextAmbientAt = now() + SETTINGS.ambientGhostIntervalMs;
    setBanner('👻 THE CHASE IS ON — ' + SETTINGS.deliveryDistance +
      ' m to delivery! 🛵', 'chase');
    setStatus('🛵 2 AM. The rider floors it — HAUNT sends ghosts, PROTECT keeps him alive!');
    setMoment('👻 HAUNT = ghost · 🛡️ PROTECT = shield/speed · 🎁 gifts help YOUR side');
    feed.push({ text: '🛵 round ' + state.round + ' chase started' +
      (byStreamer ? ' (streamer)' : '') });
    // Banked protect effects land now; queued ghosts pour in.
    var pending = state.pendingEffects.splice(0, state.pendingEffects.length);
    pending.forEach(function (fn) { fn(); });
    drainGhostQueue();
    TikLive.audio.beep(392, 300);
    TikLive.audio.beep(392, 300);
    render();
  }
  function endRound(outcome) {
    // Delivery is checked before a catch in the tick, so reaching the
    // door on the same tick a ghost touches him counts as delivered.
    state.phase = 'results';
    state.outcome = outcome;
    var winner = outcome === 'caught' ? 'haunt' : 'protect';
    state.roundWinner = winner;
    state.series[winner]++;
    state.resultsEndsAt = now() + SETTINGS.resultsMs;
    state.ghosts = [];
    var night = state.series[winner] >= SETTINGS.seriesWins;
    if (night) state.nightWinner = winner;
    var topH = boardRows('haunt')[0];
    var topP = boardRows('protect')[0];
    if (outcome === 'caught') {
      $('md-ceremony-emoji').textContent = '👻🌙😱';
      $('md-ceremony-title').textContent = 'CAUGHT!';
      $('md-ceremony-sub').textContent = 'The ghosts got him ' +
        Math.max(0, Math.round(SETTINGS.deliveryDistance - state.distance)) +
        ' m from the door — HAUNT wins round ' + state.round + '!';
      setBanner('👻 CAUGHT — HAUNT WINS THE ROUND 👻', 'danger');
      burst(18, ['👻', '🌙', '🦇']);
      TikLive.audio.sad();
      TikLive.audio.thud();
    } else {
      $('md-ceremony-emoji').textContent = outcome === 'survived' ? '🌅🛵🎉' : '📦🛵🎉';
      $('md-ceremony-title').textContent =
        outcome === 'survived' ? 'HE SURVIVED THE NIGHT!' : 'DELIVERED!';
      $('md-ceremony-sub').textContent = outcome === 'survived'
        ? 'Timer out, rider still rolling — PROTECT wins round ' + state.round + '!'
        : 'Package delivered at 2 AM — PROTECT wins round ' + state.round + '!';
      setBanner('📦 DELIVERED — PROTECT WINS THE ROUND 🛡️', 'delivered');
      burst(22, ['🎉', '✨', '📦', '💡']);
      TikLive.audio.fanfare();
    }
    $('md-ceremony-stand').innerHTML =
      (night ? '🏆 <b>' + winner.toUpperCase() +
        ' TAKES THE NIGHT ' + state.series.haunt + '–' +
        state.series.protect + '!</b><br>' : '') +
      'Series: 👻 ' + state.series.haunt + ' — ' + state.series.protect +
      ' 🛡️ (first to ' + SETTINGS.seriesWins + ')<br>' +
      '👻 Top haunter: <b>' + TikLive.escapeHtml(topH ? topH.name : '—') +
      '</b> (' + (topH ? topH.value : 0) + ')<br>' +
      '🛡️ Top protector: <b>' + TikLive.escapeHtml(topP ? topP.name : '—') +
      '</b> (' + (topP ? topP.value : 0) + ')';
    $('md-ceremony').classList.remove('hidden');
    setStatus(outcome === 'caught'
      ? '👻 The delivery box goes dark… next rider, next round.'
      : '📦 Doorbell rung. Somewhere, a ghost is furious.');
    feed.push({ text: (winner === 'haunt' ? '👻 HAUNT' : '🛡️ PROTECT') +
      ' wins round ' + state.round + ' (' + outcome + ')' });
    state.lastEvent = 'round:' + outcome + ':' + winner;
    save();
    render();
  }
  function nextRound() {
    if (state.nightWinner) {
      state.series = { haunt: 0, protect: 0 };
      state.nightWinner = null;
      state.round = 1;
      feed.push({ text: '🌙 a new night begins — series reset' });
    } else {
      state.round++;
    }
    state.phase = 'sidepick';
    state.distance = 0;
    state.health = SETTINGS.riderHealth;
    state.shieldCharges = 0;
    state.boosts = [];
    state.fogUntil = 0;
    state.roundPoints = { haunt: 0, protect: 0 };
    state.sidePickEndsAt = now() + SETTINGS.sidePickMs;
    $('md-ceremony').classList.add('hidden');
    setBanner('🌙 ROUND ' + state.round +
      ' — comment HAUNT or PROTECT!');
    setStatus('🛵 A new delivery, a new street. Sides carry over — switch by commenting the other word.');
    feed.push({ text: '🌙 round ' + state.round + ' — pick a side' });
    render();
  }
  function boardRows(side) {
    return Object.keys(state.contrib).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl,
        value: Math.round(state.contrib[name][side]) };
    }).filter(function (r) { return r.value > 0; })
      .sort(function (a, b) { return b.value - a.value; });
  }

  // ------------------------------------------------------------ effects
  function protectEffect(fn) {
    // Off-chase protect effects bank and land at chase start.
    if (state.phase === 'chase') fn();
    else state.pendingEffects.push(fn);
  }
  function hauntGift(viewer, tier, coins) {
    if (tier === 'small') {
      queueGhost(viewer.name, true);
      setStatus('👻 ' + viewer.name + ' sent a BIG ghost!');
      feed.push({ viewer: viewer, text: '🎁 big ghost!' });
      TikLive.audio.beep(220, 320);
    } else if (tier === 'medium') {
      for (var i = 0; i < 3; i++) queueGhost(viewer.name, false);
      setStatus('👻👻👻 ' + viewer.name + ' sent a ghost wave!');
      feed.push({ viewer: viewer, text: '🎁 ghost wave ×3' });
      TikLive.audio.beep(196, 380);
    } else {
      for (var j = 0; j < 6; j++) queueGhost(viewer.name, j === 0);
      state.fogUntil = now() + SETTINGS.fogMs;
      setStatus('🌫️ ' + viewer.name + ' unleashed the HORDE + fog — rider slowed!');
      setBanner('🌫️ HORDE + FOG — RIDER SLOWED 🌫️', 'danger');
      feed.push({ viewer: viewer, text: '🎁 HORDE ×6 + fog!' });
      burst(12, ['👻', '🦇', '🌫️']);
      TikLive.audio.sad();
    }
    score(viewer.name, 'haunt', Math.max(5, Math.round(coins / 10)));
  }
  function protectGift(viewer, tier, coins) {
    if (tier === 'small') {
      protectEffect(function () { addBoost(20, 4000, 'gift'); repair(6); });
      setStatus('💨 ' + viewer.name + ' boosted the rider — speed + nerve!');
      feed.push({ viewer: viewer, text: '🎁 speed boost' });
      TikLive.audio.beep(880, 180);
    } else if (tier === 'medium') {
      protectEffect(function () { addShield(2, viewer.name); repair(10); });
      setStatus('🛡️ ' + viewer.name + ' raised a light barrier around the rider!');
      feed.push({ viewer: viewer, text: '🎁 light barrier ×2' });
      TikLive.audio.chaChing();
    } else {
      protectEffect(function () {
        var blasted = 0;
        state.ghosts.forEach(function (g) {
          if (!g.repelled) { repelGhost(g); blasted++; }
        });
        addBoost(30, 4000, 'gift');
        repair(18);
        if (!blasted) addShield(2, viewer.name); // never wasted
        setMoment('✨ HOLY LIGHT! ' + blasted + ' ghosts repelled!');
      });
      setStatus('✨ ' + viewer.name + ' called down HOLY LIGHT!');
      setBanner('✨ HOLY LIGHT BLAST ✨', 'delivered');
      feed.push({ viewer: viewer, text: '🎁 HOLY LIGHT blast!' });
      burst(16, ['✨', '💡', '⭐']);
      TikLive.audio.fanfare();
    }
    score(viewer.name, 'protect', Math.max(5, Math.round(coins / 10)));
  }
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var side;
    if (SETTINGS.giftSideMode === 'protect' || SETTINGS.giftSideMode === 'haunt') {
      side = SETTINGS.giftSideMode;
      if (!state.sides[viewer.name]) joinSide(viewer, side, 'gift');
    } else {
      side = state.sides[viewer.name] ||
        autoSide(viewer, SETTINGS.unjoinedGiftSide, 'gift auto-back');
    }
    state.lastEvent = 'gift:' + side + ':' + g.tier + ':' + viewer.name;
    if (side === 'haunt') hauntGift(viewer, g.tier, g.coins);
    else protectGift(viewer, g.tier, g.coins);
    render();
    save();
  }
  function sideBurst(viewer, side, why) {
    if (side === 'haunt') {
      queueGhost(viewer.name, false);
      queueGhost(viewer.name, false);
      setStatus('👻 ' + viewer.name + ' ' + why + ' — two ghosts join the hunt!');
    } else {
      protectEffect(function () { addShield(1, viewer.name); addBoost(10, 3000, 'burst'); });
      setStatus('🛡️ ' + viewer.name + ' ' + why + ' — barrier + speed for the rider!');
    }
    score(viewer.name, side, 15);
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').toUpperCase();
    var wantsHaunt = /\bHAUNT\b/.test(text);
    var wantsProtect = /\bPROTECT\b/.test(text);
    var side = wantsHaunt ? 'haunt' : (wantsProtect ? 'protect' : null);
    if (side) {
      joinSide(viewer, side, 'comment');
      if (state.sides[viewer.name] === side &&
          state.cooldowns.check('kw:' + viewer.name, SETTINGS.commentCooldownMs)) {
        score(viewer.name, side, 10);
        state.lastEvent = 'keyword:' + side + ':' + viewer.name;
        if (side === 'haunt') {
          queueGhost(viewer.name, false);
          setStatus('👻 ' + viewer.name + ' haunts the rider — a ghost drifts in!');
          feed.push({ viewer: viewer, text: '👻 sent a ghost' });
          TikLive.audio.beep(262, 240);
        } else {
          protectEffect(function () {
            if (boostPct('protect') < SETTINGS.protectSpeedCapPct) {
              addBoost(SETTINGS.protectCommentSpeedPct,
                SETTINGS.protectCommentMs, 'protect');
            }
            repair(SETTINGS.protectCommentRepair);
          });
          setStatus('🛡️ ' + viewer.name + ' protects the rider — speed + nerve!');
          feed.push({ viewer: viewer, text: '🛡️ shielded the rider' });
          TikLive.audio.beep(740, 160);
        }
      }
    } else if (state.sides[viewer.name]) {
      score(viewer.name, state.sides[viewer.name], 2);
      floatText((state.sides[viewer.name] === 'haunt' ? '👻 ' : '💡 ') + viewer.name);
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    } else {
      setMoment('🌙 ' + viewer.name + ' — comment HAUNT or PROTECT to pick a side!');
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    state.likeProgress += batch;
    while (state.likeProgress >= SETTINGS.likesPerStreetlight) {
      state.likeProgress -= SETTINGS.likesPerStreetlight;
      protectEffect(function () {
        if (boostPct('likes') < SETTINGS.likeSpeedCapPct) {
          addBoost(SETTINGS.likeSpeedPct, SETTINGS.likeSpeedMs, 'likes');
        }
        state.lightUntil = now() + SETTINGS.likeSpeedMs;
      });
      setMoment('💡 Streetlights flare — rider speed up!');
      feed.push({ text: '❤️ likes lit the street!' });
      TikLive.audio.beep(1047, 150);
    }
    render();
  });
  TikLive.on('like', function (ev) {
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    var side = state.sides[viewer.name] ||
      autoSide(viewer, SETTINGS.followJoinSide, 'follow');
    score(viewer.name, side, 5);
    state.lastEvent = 'follow:' + side + ':' + viewer.name;
    floatText((side === 'haunt' ? '👻 ' : '💡 ') + viewer.name + ' followed');
    setMoment('➕ ' + viewer.name + ' followed — riding with ' +
      side.toUpperCase() + '!');
    feed.push({ viewer: viewer, text: '➕ followed → ' + side.toUpperCase() });
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    var side = state.sides[viewer.name] ||
      autoSide(viewer, SETTINGS.unjoinedGiftSide, 'share auto-back');
    state.lastEvent = 'share:' + side + ':' + viewer.name;
    sideBurst(viewer, side, 'shared');
    feed.push({ viewer: viewer, text: '🔁 shared — ' + side + ' burst' });
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    floatText('👋 ' + viewer.name);
    setMoment('👋 ' + viewer.name + ' — HAUNT or PROTECT? Comment to pick!');
    feed.push({ viewer: viewer, text: '👋 joined the night' });
    render();
  });

  // ------------------------------------------------------------ streamer
  function horn() {
    if (state.phase !== 'chase' || now() < state.hornReadyAt) return;
    state.hornReadyAt = now() + SETTINGS.hornCooldownMs;
    var scared = 0;
    state.ghosts.forEach(function (g) {
      var d = Math.sqrt((g.x - state.rider.x) * (g.x - state.rider.x) +
        (g.y - state.rider.y) * (g.y - state.rider.y));
      if (!g.repelled && d < 300) { repelGhost(g); scared++; }
    });
    setStatus('📯 HORN! ' + scared + ' ghosts scatter!');
    feed.push({ text: '📯 streamer horn scattered ' + scared + ' ghosts' });
    TikLive.audio.beep(440, 260);
    render();
  }
  function resetNight() {
    state = freshState();
    store.clear();
    $('md-ceremony').classList.add('hidden');
    setBanner('🌙 PICK A SIDE — comment HAUNT or PROTECT!');
    setStatus('🛵 The rider waits under a flickering streetlight. Whose side are you on?');
    feed.push({ text: '↺ night reset by streamer' });
    render();
  }
  $('md-btn-start').addEventListener('click', function () { startChase(true); });
  $('md-btn-horn').addEventListener('click', horn);
  $('md-btn-reset').addEventListener('click', resetNight);
  $('md-btn-auto').addEventListener('click', function () {
    SETTINGS.autopilot = !SETTINGS.autopilot;
    this.textContent = '🤖 Autopilot: ' + (SETTINGS.autopilot ? 'ON' : 'OFF');
    setMoment(SETTINGS.autopilot
      ? '🤖 Autopilot dodging for the rider'
      : '🛵 Manual steering — ↑/↓ or W/S');
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    state.keys[e.code] = true;
    if (e.code === 'Space') { horn(); e.preventDefault(); }
    else if (e.key === 's' || e.key === 'S') startChase(true);
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
        e.code === 'KeyW' || e.code === 'KeyS') {
      state.rider.manualUntil = now() + 2500; // streamer pre-empts
      if (e.code.indexOf('Arrow') === 0) e.preventDefault();
    }
  });
  window.addEventListener('keyup', function (e) { state.keys[e.code] = false; });

  // ------------------------------------------------------------ simulation
  function currentSpeed() {
    var pct = boostPct();
    var speed = SETTINGS.baseSpeed * (1 + pct / 100);
    if (now() < state.fogUntil) speed *= SETTINGS.fogSpeedFactor;
    return speed;
  }
  function stepChase(dt) {
    var t = now();
    state.speed = currentSpeed();
    state.distance += state.speed * dt;
    state.scroll += state.speed * dt * 9;
    // Delivery wins a same-tick tie with a catch.
    if (state.distance >= SETTINGS.deliveryDistance) {
      state.distance = SETTINGS.deliveryDistance;
      endRound('delivered');
      return;
    }
    if (state.health <= 0) { endRound('caught'); return; }
    if (t >= state.chaseEndsAt) { endRound('survived'); return; }
    // Ambient baseline ghosts (one-sided rooms still chase).
    if (t >= state.nextAmbientAt) {
      state.nextAmbientAt = t + SETTINGS.ambientGhostIntervalMs;
      if (state.ghosts.length + state.ghostQueue.length <
          SETTINGS.ambientGhostFloor) {
        queueGhost('the night', false);
        feed.push({ text: '👻 something drifts out of the fog…' });
      }
    }
    drainGhostQueue();
    if (state.shieldCharges > 0 && t > state.shieldUntil) {
      state.shieldCharges = 0;
      feed.push({ text: '🛡️ light barrier faded' });
    }
    // Steering: streamer keys pre-empt the autopilot fallback.
    var manual = t < state.rider.manualUntil;
    if (manual) {
      if (state.keys.ArrowUp || state.keys.KeyW) state.rider.y -= 340 * dt;
      if (state.keys.ArrowDown || state.keys.KeyS) state.rider.y += 340 * dt;
    } else if (SETTINGS.autopilot) {
      var nearest = null, nd = 1e9;
      state.ghosts.forEach(function (g) {
        if (g.repelled) return;
        var d = Math.abs(g.x - state.rider.x) + Math.abs(g.y - state.rider.y);
        if (d < nd) { nd = d; nearest = g; }
      });
      var targetY = 560;
      if (nearest && nd < 620) {
        targetY = nearest.y < 560 ? 740 : 380;
      }
      var dy = targetY - state.rider.y;
      state.rider.y += Math.max(-260 * dt, Math.min(260 * dt, dy));
    }
    state.rider.y = Math.max(360, Math.min(770, state.rider.y));
    // Ghosts close in; rider speed pushes them back.
    var nearestDist = 1e9;
    state.ghosts.forEach(function (g) {
      if (g.repelled) {
        g.x += g.vx * dt;
        g.y += Math.sin(t / 300 + g.seed) * 40 * dt;
        return;
      }
      var closing = SETTINGS.ghostBaseSpeed +
        (g.big ? SETTINGS.bigGhostSpeedBonus : 0) - state.speed * 1.3;
      g.vx = Math.max(26, closing);
      g.x += g.vx * dt;
      var gy = state.rider.y - g.y;
      var track = g.big ? 78 : 56;
      g.y += Math.max(-track * dt, Math.min(track * dt, gy)) +
        Math.sin(t / 420 + g.seed) * 26 * dt;
      var d = Math.sqrt((g.x - state.rider.x) * (g.x - state.rider.x) +
        (g.y - state.rider.y) * (g.y - state.rider.y));
      nearestDist = Math.min(nearestDist, d);
      var bite = g.big ? 108 : 86;
      if (d < bite) {
        if (state.shieldCharges > 0) {
          state.shieldCharges--;
          repelGhost(g);
          setStatus('🛡️ Barrier flash! ' + (state.shieldBy || 'A protector') +
            '’s light repelled ' + g.by + '’s ghost!');
          feed.push({ text: '🛡️ barrier repelled a ghost (' +
            state.shieldCharges + ' charges left)' });
          TikLive.audio.chaChing();
        } else {
          state.health -= SETTINGS.scareDamage;
          state.scares++;
          state.lastHitAt = t;
          g.repelled = true;
          g.vx = -190;
          addBoost(15, 2000, 'panic');
          setBanner('😱 SCARED! Nerve ' + Math.max(0, Math.round(state.health)) +
            ' — PROTECT him!', 'danger');
          setStatus('👻 ' + g.by + '’s ghost grabbed the rider — nerve ' +
            Math.max(0, Math.round(state.health)) + '/' + SETTINGS.riderHealth + '!');
          feed.push({ text: '😱 ghost contact — nerve ' +
            Math.max(0, Math.round(state.health)) });
          floatText('😱 SCARED!', 62, 44);
          TikLive.audio.thud();
          TikLive.audio.sad();
          setTimeout(function () {
            if (state.phase === 'chase' && now() >= state.fogUntil) {
              setBanner('👻 THE CHASE IS ON — ' +
                Math.max(0, Math.round(SETTINGS.deliveryDistance - state.distance)) +
                ' m to go! 🛵', 'chase');
            }
          }, 2200);
          if (state.health <= 0 && state.distance < SETTINGS.deliveryDistance) {
            endRound('caught');
          }
        }
      }
    });
    state.ghosts = state.ghosts.filter(function (g) { return g.x > -120; });
    // Heartbeat quickens as ghosts close in.
    if (nearestDist < 340 && t - state.lastBeatAt >
        320 + nearestDist * 1.6) {
      state.lastBeatAt = t;
      TikLive.audio.thud();
    }
  }

  // ------------------------------------------------------------ drawing
  function drawNamePill(x, y, name, big) {
    ctx.font = '900 24px system-ui';
    var w = ctx.measureText(name).width + 56;
    ctx.fillStyle = 'rgba(30,27,75,.82)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x - w / 2, y - 19, w, 38, 19);
    else ctx.rect(x - w / 2, y - 19, w, 38);
    ctx.fill();
    var img = photoCache[name];
    var ax = x - w / 2 + 21;
    if (big && img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, y, 15, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, ax - 15, y - 15, 30, 30);
      ctx.restore();
    } else {
      ctx.fillStyle = TikLive.colorFor(name);
      ctx.beginPath();
      ctx.arc(ax, y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '900 19px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((name.charAt(0) || '?').toUpperCase(), ax, y + 1);
    }
    ctx.fillStyle = '#fff';
    ctx.font = '900 24px system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, ax + 21, y + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  function draw() {
    var w = canvas.width, h = canvas.height, t = now();
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#020617');
    sky.addColorStop(0.55, '#1e1b4b');
    sky.addColorStop(1, '#111827');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.font = '92px system-ui';
    ctx.fillText('🌙', 880, 150);
    ctx.font = '34px system-ui';
    for (var s = 0; s < 22; s++) {
      ctx.globalAlpha = 0.35 + ((s * 37) % 10) / 16;
      ctx.fillText('⭐', (s * 211) % w, 70 + (s * 83) % 260);
    }
    ctx.globalAlpha = 1;
    // Building silhouettes with lit windows, scrolling past.
    for (var b = 0; b < 7; b++) {
      var bw = 190;
      var bx = ((b * 230 - state.scroll * 0.35) % (w + 460) + w + 460) %
        (w + 460) - 230;
      var bh = 300 + (b % 3) * 90;
      ctx.fillStyle = '#0b1120';
      ctx.fillRect(bx, 560 - bh, bw, bh + 120);
      ctx.fillStyle = 'rgba(253,224,71,.85)';
      for (var wy = 0; wy < 5; wy++) {
        for (var wx = 0; wx < 3; wx++) {
          if ((b * 7 + wy * 3 + wx) % 3 !== 0) {
            ctx.fillRect(bx + 26 + wx * 56, 590 - bh + wy * 62, 30, 38);
          }
        }
      }
    }
    // Wet asphalt road.
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 600, w, h - 600);
    ctx.fillStyle = 'rgba(148,163,184,.25)';
    ctx.fillRect(0, 600, w, 10);
    ctx.strokeStyle = 'rgba(253,224,71,.8)';
    ctx.lineWidth = 8;
    ctx.setLineDash([54, 44]);
    ctx.lineDashOffset = -state.scroll * 2.4;
    [690, 820].forEach(function (ly) {
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(w, ly);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    // Flickering streetlights (brighter while likes boost runs).
    var lit = t < state.lightUntil;
    for (var l = 0; l < 4; l++) {
      var lx = ((l * 360 - state.scroll * 1.5) % (w + 420) + w + 420) %
        (w + 420) - 210;
      var flicker = lit ? 1
        : 0.55 + (Math.sin(t / 90 + l * 7) > 0.72 ? -0.34 : 0.3);
      var glow = ctx.createRadialGradient(lx, 330, 8, lx, 330, 230);
      glow.addColorStop(0, 'rgba(253,224,71,' + (0.5 * flicker) + ')');
      glow.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, 330, 230, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(lx, 640);
      ctx.lineTo(lx, 340);
      ctx.stroke();
      ctx.font = '54px system-ui';
      ctx.globalAlpha = Math.max(0.25, flicker);
      ctx.fillText('💡', lx, 336);
      ctx.globalAlpha = 1;
    }
    // Delivery house grows as he nears the door.
    var prog = state.distance / SETTINGS.deliveryDistance;
    if (prog > 0.55) {
      var hs = 90 + (prog - 0.55) * 320;
      ctx.font = Math.round(hs) + 'px system-ui';
      ctx.fillText('🏠', 905, 600);
      ctx.font = '46px system-ui';
      ctx.fillText('📦', 905, 600 - hs * 0.72);
    }
    // Protector light orbs orbiting the rider.
    var protectors = Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === 'protect';
    }).slice(0, 6);
    protectors.forEach(function (name, i) {
      var ang = t / 900 + i * (Math.PI * 2 / Math.max(1, protectors.length));
      var ox = state.rider.x + Math.cos(ang) * 168;
      var oy = state.rider.y - 70 + Math.sin(ang) * 92;
      ctx.font = '44px system-ui';
      ctx.fillText('💡', ox, oy);
      ctx.font = '900 21px system-ui';
      ctx.fillStyle = '#fef9c3';
      ctx.fillText(name, ox, oy + 40);
      ctx.fillStyle = '#fff';
    });
    // Rider on the scooter with the glowing delivery box.
    var bob = Math.sin(t / 150) * (state.phase === 'chase' ? 5 : 2);
    if (state.phase === 'chase' && boostPct() > 8) {
      ctx.font = '64px system-ui';
      ctx.fillText('💨', state.rider.x - 190, state.rider.y - 30 + bob);
      ctx.fillText('💨', state.rider.x - 270, state.rider.y + 24 + bob);
    }
    ctx.font = '74px system-ui';
    ctx.fillText('📦', state.rider.x - 66, state.rider.y - 118 + bob);
    ctx.font = '196px system-ui';
    ctx.fillText('🛵', state.rider.x, state.rider.y + bob);
    ctx.font = '92px system-ui';
    ctx.fillText(state.health <= 34 && state.phase === 'chase' ? '😱' : '🧑',
      state.rider.x + 18, state.rider.y - 128 + bob);
    if (state.shieldCharges > 0) {
      ctx.strokeStyle = 'rgba(103,232,249,.92)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(state.rider.x, state.rider.y - 64, 152, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '54px system-ui';
      ctx.fillText('🛡️', state.rider.x + 140, state.rider.y - 186);
      ctx.font = '900 30px system-ui';
      ctx.fillStyle = '#a5f3fc';
      ctx.fillText('×' + state.shieldCharges, state.rider.x + 188,
        state.rider.y - 186);
      ctx.fillStyle = '#fff';
    }
    // Ghosts (biggest on top), sender name pills.
    state.ghosts.slice().sort(function (a, b) {
      return (a.big ? 1 : 0) - (b.big ? 1 : 0);
    }).forEach(function (g) {
      var size = g.big ? 168 : 112;
      var wob = Math.sin(t / 380 + g.seed) * 12;
      ctx.save();
      ctx.globalAlpha = g.repelled ? 0.45 : 0.96;
      ctx.font = size + 'px system-ui';
      ctx.fillText('👻', g.x, g.y + wob);
      ctx.restore();
      if (g.by !== 'the night') {
        drawNamePill(g.x, g.y + wob - size * 0.62 - 22, g.by, g.big);
      }
    });
    // Fog banks.
    var fogAlpha = (t < state.fogUntil ? 0.34 : 0.15) *
      SETTINGS.horrorIntensity;
    ctx.fillStyle = 'rgba(203,213,225,' + fogAlpha + ')';
    for (var f = 0; f < 6; f++) {
      var fx = ((f * 320 - state.scroll * 0.7 + t / 26) % (w + 520) +
        w + 520) % (w + 520) - 260;
      ctx.beginPath();
      ctx.ellipse(fx, 740 + (f % 3) * 62, 250, 46, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Scare vignette flash.
    if (t - state.lastHitAt < 650) {
      var vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.28,
        w / 2, h / 2, h * 0.72);
      vg.addColorStop(0, 'rgba(185,28,28,0)');
      vg.addColorStop(1, 'rgba(185,28,28,.55)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ render/tick
  function render() {
    $('md-haunt-score').textContent = Math.round(state.roundPoints.haunt);
    $('md-protect-score').textContent = Math.round(state.roundPoints.protect);
    $('md-haunt-count').textContent = sideCount('haunt') + ' haunters';
    $('md-protect-count').textContent = sideCount('protect') + ' protectors';
    $('md-round').textContent = 'ROUND ' + state.round;
    $('md-series').textContent = '👻 ' + state.series.haunt + ' — ' +
      state.series.protect + ' 🛡️ · first to ' + SETTINGS.seriesWins +
      ' takes the night';
    var remain = Math.max(0, SETTINGS.deliveryDistance - state.distance);
    $('md-dist').textContent = Math.round(remain) + ' m';
    $('md-ghosts').textContent = state.ghosts.length +
      (state.ghostQueue.length ? ' (+' + state.ghostQueue.length + ' queued)' : '');
    $('md-speed').textContent = state.phase === 'chase'
      ? Math.round(state.speed) + ' m/s' : '—';
    if (state.phase === 'sidepick') {
      $('md-timer').textContent = 'side-pick ' +
        Math.max(0, Math.ceil((state.sidePickEndsAt - now()) / 1000)) + 's';
    } else if (state.phase === 'chase') {
      $('md-timer').textContent =
        Math.max(0, Math.ceil((state.chaseEndsAt - now()) / 1000)) + 's';
    } else {
      $('md-timer').textContent = state.roundWinner
        ? state.roundWinner.toUpperCase() + ' wins' : '—';
    }
    distBar.set(Math.round(state.distance), SETTINGS.deliveryDistance);
    distBar.setValueText(Math.round(state.distance) + ' / ' +
      SETTINGS.deliveryDistance + ' m');
    healthBar.set(Math.max(0, Math.round(state.health)), SETTINGS.riderHealth);
    healthBar.setValueText(Math.max(0, Math.round(state.health)) + ' / ' +
      SETTINGS.riderHealth + ' nerve' +
      (state.shieldCharges ? ' · 🛡️×' + state.shieldCharges : ''));
    var haunters = Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === 'haunt';
    });
    var protectors = Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === 'protect';
    });
    $('md-roster').textContent =
      '👻 ' + (haunters.join(', ') || '—') +
      '   ·   🛡️ ' + (protectors.join(', ') || '—');
    hauntBoard.render(boardRows('haunt'));
    protectBoard.render(boardRows('protect'));
  }
  var lastTick = now();
  var lastRender = 0;
  setInterval(function () {
    var t = now();
    var dtMs = Math.min(250, t - lastTick);
    var dt = dtMs / 1000;
    lastTick = t;
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.giftGapMs;
      applyGift(state.giftQueue.shift());
    }
    if (state.phase === 'sidepick') {
      state.speed = 0;
      state.scroll += dt * 14; // idle street drift
      if (SETTINGS.autoStart && t >= state.sidePickEndsAt) startChase(false);
    } else if (state.phase === 'chase') {
      stepChase(dt);
    } else if (state.phase === 'results') {
      state.speed = 0;
      if (t >= state.resultsEndsAt) nextRound();
    }
    state.boosts = state.boosts.filter(function (b) { return b.until > t; });
    draw();
    if (t - lastRender > 250) { lastRender = t; render(); }
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      round: state.round, series: state.series,
      sides: state.sides, contrib: state.contrib
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved && saved.series) {
    state.round = saved.round || 1;
    state.series = saved.series;
    state.sides = saved.sides || {};
    state.contrib = saved.contrib || {};
    Object.keys(state.sides).forEach(function (name) {
      rememberViewer({ name: name, photoUrl: '' });
    });
    setStatus('🌙 Welcome back — series 👻 ' + state.series.haunt +
      ' — ' + state.series.protect + ' 🛡️, round ' + state.round + '.');
  }
  render();
  draw();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: resetNight,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        round: state.round,
        series: { haunt: state.series.haunt, protect: state.series.protect },
        nightWinner: state.nightWinner,
        outcome: state.outcome,
        roundWinner: state.roundWinner,
        distance: Math.round(state.distance),
        distanceLeft: Math.max(0,
          Math.round(SETTINGS.deliveryDistance - state.distance)),
        health: Math.max(0, Math.round(state.health)),
        speed: Math.round(state.speed),
        shieldCharges: state.shieldCharges,
        ghosts: state.ghosts.length,
        ghostQueue: state.ghostQueue.length,
        pendingEffects: state.pendingEffects.length,
        giftQueue: state.giftQueue.length,
        haunters: sideCount('haunt'),
        protectors: sideCount('protect'),
        roundPoints: { haunt: Math.round(state.roundPoints.haunt),
          protect: Math.round(state.roundPoints.protect) },
        ghostsSpawned: state.ghostsSpawned,
        ghostsRepelled: state.ghostsRepelled,
        scares: state.scares,
        fogActive: now() < state.fogUntil,
        likeProgress: Math.round(state.likeProgress),
        sides: state.sides,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
