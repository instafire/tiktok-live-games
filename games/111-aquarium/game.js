/* Aquarium — every viewer gets their own fish. Gifts grow it from
   goldfish to shark; big fish hunt small ones; eaten fish respawn.
   Continuous ecosystem with periodic feeding frenzies and a biggest-
   fish crowning ceremony. Canvas stand-in for the 3D tank. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '111-aquarium',
    // Growth stages (suggested default — exact list/thresholds are not
    // stated on the source page). growth = points; stage = highest
    // threshold reached. size = emoji px on the canvas.
    stages: [
      { id: 'goldfish',  name: 'Goldfish',   emoji: '🐠', at: 0,  size: 52 },
      { id: 'tropical',  name: 'Tropical',   emoji: '🐟', at: 6,  size: 68 },
      { id: 'angelfish', name: 'Angelfish',  emoji: '🐡', at: 18, size: 88 },
      { id: 'turtle',    name: 'Turtle',     emoji: '🐢', at: 40, size: 118 },
      { id: 'shark',     name: 'SHARK',      emoji: '🦈', at: 75, size: 168 }
    ],
    // Gift growth (suggested default: small = +1 stage step, large =
    // jump a full stage). Plus a small coins bonus so bigger gifts of
    // the same tier still count. Frenzy doubles all of it.
    growthByTier: { small: 8, medium: 20, large: 55 },
    growthPerCoins: 50,           // +1 growth per 50 coins on top
    growthApplyPerSec: 110,       // spam cap: excess banks as credit
    giftGapMs: 450,               // FIFO gift queue, overflow carries
    // Hunting (stated: big fish hunt small ones).
    huntEnabled: true,
    huntStageGap: 2,              // prey must be 2+ stages smaller
    huntMinStage: 3,              // turtle and shark can hunt
    huntCooldownMs: 6000,         // TEST-SHORTENED (real: 20000)
    respawnMs: 3000,              // TEST-SHORTENED (real: 10000)
    eatGrowth: 6,                 // predator growth per meal
    sharkCap: 3,                  // max sharks; extra growth banks
    // Tank population.
    tankCap: 40,                  // viewer fish on screen; rest queue
    ambientFish: 5,               // AI fish so the tank is never empty
    // Food (suggested defaults: likes/share feed the tank).
    likesPerFoodDrop: 100,
    pelletsPerLikeDrop: 6,
    pelletsPerShare: 8,
    pelletsPerFrenzy: 14,
    foodGrowth: 2,                // nibble growth for the fastest fish
    // Periodic events — the unattended fallback. Streamer buttons /
    // keys pre-empt them; gifts never trigger them. autoEvents:false
    // = streamer-only.
    autoEvents: true,
    frenzyIntervalMs: 8000,       // TEST-SHORTENED (real: 900000 = 15 min)
    frenzyMs: 3500,               // TEST-SHORTENED (real: 60000)
    crownIntervalMs: 13500,       // TEST-SHORTENED (real: 3600000 = hourly)
    ceremonyMs: 4500,             // TEST-SHORTENED (real: 15000)
    trickCooldownMs: 30000,       // comment trick, once per 30 s
    leaderboardRows: 5,
    rngSeed: 111,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    var t = Date.now();
    return {
      phase: 'swim',              // swim -> crowning -> swim …
      cycle: 1,
      fish: [],                   // viewer + ambient fish
      byName: {},                 // viewer name -> fish
      waiting: [],                // {name, photoUrl, credit} over cap
      pellets: [],                // {x, y, vy}
      crownHolder: null,          // name of biggest-fish winner
      crownings: 0,
      frenzyEndsAt: 0,
      nextFrenzyAt: t + SETTINGS.frenzyIntervalMs,
      nextCrownAt: t + SETTINGS.crownIntervalMs,
      ceremonyEndsAt: 0,
      likeProgress: 0,
      giftQueue: [], nextGiftAt: 0,
      gifters: {}, viewers: {},
      hunts: 0, foodDrops: 0, tricks: 0,
      lastEvent: null,
      rngState: SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var gifterBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var likeBar = TikLive.progressBar('❤️ LIKES TO FOOD DROP');
  var frenzyBar = TikLive.progressBar('🍽️ FEEDING FRENZY');
  var $ = function (id) { return document.getElementById(id); };
  $('aq-feed').appendChild(feed.root);
  $('aq-board').appendChild(board.root);
  $('aq-gifters').appendChild(gifterBoard.root);
  $('aq-like-bar').appendChild(likeBar.root);
  $('aq-frenzy-bar').appendChild(frenzyBar.root);
  var canvas = $('aq-canvas');
  var ctx = canvas.getContext('2d');
  var photoCache = {};            // name -> Image (profile photo)
  // Pass-2 juice state (presentation only; never feeds scoring).
  var shakeUntil = 0, shakeAmp = 0, hitStopUntil = 0;
  var combo = 0, comboUntil = 0, lastGiftAt = 0;
  var canvasFloats = [];          // {x,y,vy,text,color,born,life,size}
  var prevBoardOrder = [];
  var shownBoardVals = {};        // name -> displayed (count-up) value
  var attractStep = 0, lastAttractAt = 0;
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(190, Math.min(842, x)), y: y, vy: -150, born: now(),
      life: 1700, color: color || '#fff', size: size || 40 });
    if (canvasFloats.length > 24) canvasFloats.shift();
  }

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function setStatus(t) { $('aq-status').textContent = t; }
  function setMoment(t) { $('aq-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('aq-banner');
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
  function stageOf(fish) {
    var s = 0;
    for (var i = 0; i < SETTINGS.stages.length; i++) {
      if (fish.growth >= SETTINGS.stages[i].at) s = i;
    }
    return s;
  }
  function viewerFish() {
    return state.fish.filter(function (f) { return !f.ambient; });
  }
  function sharkCount() {
    return state.fish.filter(function (f) {
      return stageOf(f) === SETTINGS.stages.length - 1;
    }).length;
  }
  function frenzyActive() { return now() < state.frenzyEndsAt; }
  function floatText(text, xPct, yPct) {
    var el = document.createElement('div');
    el.className = 'aq-float';
    el.textContent = text;
    el.style.left = (xPct != null ? xPct : 24 + rng() * 52) + '%';
    el.style.top = (yPct != null ? yPct : 36 + rng() * 28) + '%';
    $('aq-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 3300);
  }
  function bubbleBurst(n) {
    var fx = $('aq-fx');
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'aq-bubble';
      d.textContent = rng() < 0.7 ? '🫧' : '✨';
      d.style.left = (rng() * 94) + '%';
      d.style.bottom = '-30px';
      d.style.animationDelay = (rng() * 0.6) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 3400); })(d);
    }
  }

  // ------------------------------------------------------------ fish life
  function spawnFish(name, photoUrl, ambient, credit) {
    var fish = {
      name: name, photoUrl: photoUrl || '', ambient: !!ambient,
      x: 120 + rng() * 790, y: 220 + rng() * 520,
      vx: (rng() < 0.5 ? -1 : 1) * (30 + rng() * 40), vy: 0,
      dir: 1, growth: 0, credit: credit || 0,
      timesEaten: 0, eats: 0, stage: 0,
      respawnAt: 0, huntReadyAt: 0, trickUntil: 0, sparkleUntil: 0,
      squashAt: 0, idleAt: 0, nextIdleAt: 0, lookX: 1, lookY: 0,
      seed: rng() * 1000, target: null
    };
    fish.dir = fish.vx >= 0 ? 1 : -1;
    state.fish.push(fish);
    if (!ambient) state.byName[name] = fish;
    return fish;
  }
  function ensureFish(viewer, via) {
    rememberViewer(viewer);
    var existing = state.byName[viewer.name];
    if (existing) return existing;
    var queued = state.waiting.filter(function (w) {
      return w.name === viewer.name;
    })[0];
    if (queued) return null;
    if (viewerFish().length >= SETTINGS.tankCap) {
      state.waiting.push({ name: viewer.name,
        photoUrl: viewer.photoUrl || '', credit: 0 });
      setStatus('⏳ Tank full — ' + viewer.name +
        ' is waiting to swim in (' + state.waiting.length + ' waiting).');
      feed.push({ viewer: viewer, text: '⏳ waiting to swim in' });
      render();
      return null;
    }
    var fish = spawnFish(viewer.name, viewer.photoUrl, false, 0);
    fish.sparkleUntil = now() + 1800;
    state.lastEvent = 'spawn:' + viewer.name;
    setStatus('🐠 ' + viewer.name + '’s fish swims in! Gift to grow it toward 🦈.');
    feed.push({ viewer: viewer, text: '🐠 fish claimed' + (via ? ' (' + via + ')' : '') });
    TikLive.audio.pop();
    render();
    return fish;
  }
  function drainWaiting() {
    while (state.waiting.length &&
           viewerFish().length < SETTINGS.tankCap) {
      var w = state.waiting.shift();
      var fish = spawnFish(w.name, w.photoUrl, false, w.credit);
      fish.sparkleUntil = now() + 1800;
      feed.push({ text: '🐠 ' + w.name + ' swam in from the waiting list!' });
      setStatus('🐠 ' + w.name + ' finally swims in — banked growth applied!');
    }
  }
  function addCredit(fish, amount, why) {
    var total = amount * (frenzyActive() ? 2 : 1);
    fish.credit += total;
    if (why) fish.lastWhy = why;
    return total;
  }
  function onStageUp(fish, from, to) {
    var st = SETTINGS.stages[to];
    state.lastEvent = 'stage:' + fish.name + ':' + st.id;
    if (to === SETTINGS.stages.length - 1) {
      setBanner('🦈 ' + fish.name.toUpperCase() + ' IS A SHARK! 🦈', 'frenzy');
      setStatus('🦈 ' + fish.name + ' reached the top of the food chain — small fish, swim!');
      feed.push({ text: '🦈 ' + fish.name + ' became a SHARK!' });
      floatText('🦈 SHARK! ' + fish.name);
      bubbleBurst(18);
      TikLive.audio.fanfare();
      setTimeout(function () {
        if (state.phase === 'swim' && !frenzyActive()) {
          setBanner('🫧 THE TANK IS OPEN — comment “fish” to claim yours!');
        }
      }, 3200);
    } else {
      setStatus(st.emoji + ' ' + fish.name + ' grew into a ' + st.name + '!');
      feed.push({ text: st.emoji + ' ' + fish.name + ' → ' + st.name });
      floatText(st.emoji + ' ' + fish.name + ' grew!');
      TikLive.audio.beep(620 + to * 140, 200);
    }
    fish.sparkleUntil = now() + 1600;
    fish.squashAt = now();
    canvasFloat(st.emoji + ' ' + st.name.toUpperCase() + '!', fish.x, fish.y - 90,
      to === SETTINGS.stages.length - 1 ? '#fde047' : '#bae6fd', 46);
    if (to === SETTINGS.stages.length - 1) { addShake(14, 500); hitStopUntil = now() + 110; }
    render();
  }
  function applyCredit(fish, dt) {
    if (fish.credit <= 0 || fish.respawnAt > now()) return;
    var move = Math.min(fish.credit, SETTINGS.growthApplyPerSec * dt);
    var sharkAt = SETTINGS.stages[SETTINGS.stages.length - 1].at;
    var isShark = stageOf(fish) === SETTINGS.stages.length - 1;
    if (!isShark && fish.growth + move >= sharkAt &&
        sharkCount() >= SETTINGS.sharkCap) {
      // Shark cap full: hold just below shark, credit stays banked.
      move = Math.max(0, sharkAt - 1 - fish.growth);
      if (move <= 0) return;
    }
    var before = stageOf(fish);
    fish.growth += move;
    fish.credit -= move;
    var after = stageOf(fish);
    fish.stage = after;
    if (after > before) onStageUp(fish, before, after);
  }
  function dropFood(n, why) {
    for (var i = 0; i < n; i++) {
      state.pellets.push({ x: 90 + rng() * 850, y: 120 + rng() * 60,
        vy: 26 + rng() * 30 });
    }
    state.foodDrops++;
    state.lastEvent = 'food:' + why;
    setMoment('🍽️ Food drop (' + why + ') — fastest fish nibbles +' +
      SETTINGS.foodGrowth + ' growth!');
    TikLive.audio.beep(980, 140);
  }
  function startFrenzy(byStreamer) {
    state.frenzyEndsAt = now() + SETTINGS.frenzyMs;
    state.nextFrenzyAt = now() + SETTINGS.frenzyIntervalMs;
    dropFood(SETTINGS.pelletsPerFrenzy, 'feeding frenzy');
    setBanner('🍽️ FEEDING FRENZY — DOUBLE GROWTH! 🍽️', 'frenzy');
    setStatus('🍽️ Feeding frenzy! Every gift grows double until it ends.');
    feed.push({ text: '🍽️ feeding frenzy' + (byStreamer ? ' (streamer)' : '') });
    bubbleBurst(14);
    TikLive.audio.chaChing();
    render();
  }
  function endFrenzy() {
    state.frenzyEndsAt = 0;
    if (state.phase === 'swim') {
      setBanner('🫧 THE TANK IS OPEN — comment “fish” to claim yours!');
    }
    feed.push({ text: '🍽️ frenzy over — growth back to normal' });
    render();
  }
  function biggestFish() {
    var list = viewerFish().slice().sort(function (a, b) {
      return (b.growth - a.growth) || (b.eats - a.eats);
    });
    return list;
  }
  function startCrowning(byStreamer) {
    var list = biggestFish();
    state.nextCrownAt = now() + SETTINGS.crownIntervalMs;
    if (!list.length) {
      feed.push({ text: '👑 crowning skipped — no viewer fish yet' });
      return;
    }
    state.phase = 'crowning';
    state.crownings++;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    var winner = list[0];
    state.crownHolder = winner.name;
    var st = SETTINGS.stages[stageOf(winner)];
    $('aq-ceremony-emoji').textContent = '👑' + st.emoji + '🎉';
    $('aq-ceremony-sub').textContent = winner.name + ' the ' + st.name +
      ' — biggest fish in the tank!';
    $('aq-ceremony-stand').innerHTML = list.slice(0, 3).map(function (f, i) {
      return ['🥇', '🥈', '🥉'][i] + ' ' + TikLive.escapeHtml(f.name) +
        ' — ' + SETTINGS.stages[stageOf(f)].emoji + ' ' +
        Math.round(f.growth) + ' growth · ' + f.eats + ' meal' +
        (f.eats === 1 ? '' : 's') + ' · eaten ' +
        f.timesEaten + '×';
    }).join('<br>');
    $('aq-ceremony').classList.remove('hidden');
    setBanner('👑 BIGGEST FISH: ' + winner.name.toUpperCase() + ' 👑', 'crowning');
    setStatus('👑 ' + winner.name + ' wears the crown until the next crowning!');
    feed.push({ text: '👑 ' + winner.name + ' crowned biggest fish' +
      (byStreamer ? ' (streamer)' : '') });
    bubbleBurst(24);
    addShake(9, 450);
    var topGifter = gifterRows()[0];
    $('aq-ceremony-recap').textContent =
      '📊 Cycle ' + state.cycle + ' recap: ' + state.hunts + ' hunts · ' +
      state.totalGifts + ' gifts · ' + TikLive.fmtNum(state.totalLikes) +
      ' likes' + (topGifter ? ' · top gifter ' + topGifter.name +
      ' (' + TikLive.fmtNum(topGifter.value) + ' coins)' : '');
    TikLive.audio.fanfare();
    save();
    render();
  }
  function endCrowning() {
    state.phase = 'swim';
    state.cycle++;
    $('aq-ceremony').classList.add('hidden');
    setBanner('🫧 THE TANK IS OPEN — comment “fish” to claim yours!');
    setStatus('🐠 A new cycle — grow, hunt, and take ' +
      (state.crownHolder || 'the crown') + '’s crown!');
    feed.push({ text: '🫧 cycle ' + state.cycle + ' — tank open' });
    render();
  }
  function eatFish(predator, prey) {
    prey.timesEaten++;
    prey.growth = 0;
    prey.credit = 0;
    prey.stage = 0;
    prey.respawnAt = now() + SETTINGS.respawnMs;
    prey.x = 100 + rng() * 830;
    prey.y = 240 + rng() * 480;
    predator.eats++;
    predator.huntReadyAt = now() + SETTINGS.huntCooldownMs;
    predator.target = null;
    addCredit(predator, SETTINGS.eatGrowth, 'meal');
    state.hunts++;
    state.lastEvent = 'eat:' + predator.name + '>' + prey.name;
    setStatus('🦈 GULP! ' + predator.name + ' ate ' + prey.name +
      ' — respawning as a goldfish…');
    setMoment('🦈 ' + predator.name + ' is full — hunt cooldown, tank is safe (for now)');
    feed.push({ text: '🦈 ' + predator.name + ' ate ' + prey.name +
      ' (' + prey.timesEaten + '× eaten)' });
    floatText('🦈 GULP! ' + prey.name + ' eaten!', prey.x / 10.32, prey.y / 10.2);
    predator.squashAt = now();
    addShake(11, 380); hitStopUntil = now() + 90;
    canvasFloat('GULP! +' + SETTINGS.eatGrowth, predator.x, predator.y - 80, '#fda4af', 44);
    bubbleBurst(10);
    TikLive.audio.thud();
    TikLive.audio.beep(180, 320);
    render();
  }

  // ------------------------------------------------------------ gifts
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    state.gifters[viewer.name] = (state.gifters[viewer.name] || 0) + g.coins;
    var growth = SETTINGS.growthByTier[g.tier] +
      Math.floor(g.coins / SETTINGS.growthPerCoins);
    var fish = ensureFish(viewer, 'gift');
    state.lastEvent = 'gift:' + g.tier + ':' + viewer.name;
    if (!fish) {
      // Over tank cap: growth banks on the waiting entry, never drops.
      var w = state.waiting.filter(function (x) {
        return x.name === viewer.name;
      })[0];
      if (w) w.credit += growth * (frenzyActive() ? 2 : 1);
      setStatus('🎁 ' + viewer.name + '’s gift banked — growth applies ' +
        'the moment their fish swims in.');
      feed.push({ viewer: viewer, text: '🎁 ' + g.coins + ' coins (banked)' });
    } else {
      var total = addCredit(fish, growth, 'gift');
      setStatus('🎁 ' + viewer.name + ' gifted ' + g.coins + ' — +' +
        Math.round(total) + ' growth' + (frenzyActive() ? ' (frenzy ×2!)' : '') + '!');
      feed.push({ viewer: viewer, text: '🎁 ' + g.coins + ' coins → +' +
        Math.round(total) + ' growth' });
      floatText('🎁 +' + Math.round(total) + ' ' + viewer.name,
        fish.x / 10.32, Math.max(18, fish.y / 10.2 - 8));
      fish.squashAt = now();
      canvasFloat('+' + Math.round(total) + ' growth', fish.x, fish.y - 70,
        g.tier === 'large' ? '#fde047' : '#a7f3d0', g.tier === 'large' ? 48 : 38);
      combo = (now() - lastGiftAt < 4000) ? combo + 1 : 1;
      lastGiftAt = now(); comboUntil = now() + 4000;
      if (combo >= 3) canvasFloat('🔥 COMBO x' + combo, 516, 210, '#fdba74', 54);
      if (g.tier === 'large') {
        TikLive.audio.chaChing();
        TikLive.audio.beep(1047, 240); addShake(7, 300);
      } else if (g.tier === 'medium') TikLive.audio.chaChing();
      else TikLive.audio.beep(700 + Math.min(combo, 8) * 60, 150);
    }
    render();
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').trim().toLowerCase();
    var hadFish = !!state.byName[viewer.name];
    var fish = ensureFish(viewer, 'comment');
    if (text === 'fish' || text === 'me') {
      state.lastEvent = 'claim:' + viewer.name;
      if (hadFish) setStatus('🐠 ' + viewer.name + ' already has a fish — gift to grow it!');
      feed.push({ viewer: viewer, text: '💬 ' + text + ' — fish claimed' });
    } else if (fish && hadFish) {
      // Later comments: a trick, once per cooldown.
      if (state.cooldowns.check('trick:' + viewer.name, SETTINGS.trickCooldownMs)) {
        fish.trickUntil = now() + 1400;
        state.tricks++;
        state.lastEvent = 'trick:' + viewer.name;
        setStatus('🫧 ' + viewer.name + '’s fish does a bubble-ring flip!');
        feed.push({ viewer: viewer, text: '🫧 trick flip!' });
        floatText('🫧 ' + viewer.name + ' flip!', fish.x / 10.32, fish.y / 10.2 - 6);
        TikLive.audio.pop();
      } else {
        feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
      }
    } else {
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    state.likeProgress += batch;
    while (state.likeProgress >= SETTINGS.likesPerFoodDrop) {
      state.likeProgress -= SETTINGS.likesPerFoodDrop;
      dropFood(SETTINGS.pelletsPerLikeDrop, '100 likes');
      feed.push({ text: '❤️ likes fed the tank!' });
    }
    render();
  });
  TikLive.on('like', function (ev) {
    ensureFish(ev.viewer, 'like');
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    // Unjoined gifters auto-claim a fish in applyGift; FIFO, no drops.
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    var hadFish = !!state.byName[viewer.name];
    var fish = ensureFish(viewer, 'follow');
    state.lastEvent = 'follow:' + viewer.name;
    if (fish) {
      fish.sparkleUntil = now() + 2400;
      if (hadFish) addCredit(fish, 2, 'follow');
      floatText('✨ ' + viewer.name, fish.x / 10.32, fish.y / 10.2 - 6);
    }
    setMoment('✨ ' + viewer.name + ' followed — sparkle spawn!');
    feed.push({ viewer: viewer, text: '➕ followed — ✨ sparkle fish' });
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    ensureFish(viewer, 'share');
    state.lastEvent = 'share:' + viewer.name;
    dropFood(SETTINGS.pelletsPerShare, viewer.name + ' shared');
    setStatus('🔁 ' + viewer.name + ' shared — food burst for the whole tank!');
    feed.push({ viewer: viewer, text: '🔁 shared — 🍽️ food burst' });
    bubbleBurst(8);
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    var fish = ensureFish(viewer, 'join');
    state.lastEvent = 'join:' + viewer.name;
    if (fish) floatText('👋 ' + viewer.name, fish.x / 10.32, fish.y / 10.2 - 6);
    feed.push({ viewer: viewer, text: '👋 joined the tank' });
    render();
  });

  // ------------------------------------------------------------ streamer
  function streamerCrown() { if (state.phase === 'swim') startCrowning(true); }
  function streamerFrenzy() { if (!frenzyActive()) startFrenzy(true); }
  function toggleHunt() {
    SETTINGS.huntEnabled = !SETTINGS.huntEnabled;
    $('aq-btn-hunt').textContent = '🦈 Hunt: ' + (SETTINGS.huntEnabled ? 'ON' : 'OFF') + ' (H)';
    setMoment(SETTINGS.huntEnabled
      ? '🦈 Hunting is ON — big fish chase small ones'
      : '🕊️ Hunting is OFF — peaceful tank');
    render();
  }
  function resetTank() {
    state = freshState();
    store.clear();
    seedAmbient();
    $('aq-ceremony').classList.add('hidden');
    setBanner('🫧 THE TANK IS OPEN — comment “fish” to claim yours!');
    setStatus('🐠 Fresh tank. Your first comment, gift, like or join spawns your fish.');
    feed.push({ text: '↺ tank reset by streamer' });
    render();
  }
  $('aq-btn-crown').addEventListener('click', streamerCrown);
  $('aq-btn-frenzy').addEventListener('click', streamerFrenzy);
  $('aq-btn-hunt').addEventListener('click', toggleHunt);
  $('aq-btn-reset').addEventListener('click', resetTank);
  var muteBtn = $('aq-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
  window.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    var k = (e.key || '').toLowerCase();
    if (k === 'c') streamerCrown();
    else if (k === 'f') streamerFrenzy();
    else if (k === 'h') toggleHunt();
  });

  // ------------------------------------------------------------ simulation
  function nearestPellet(fish) {
    var best = null, bd = 1e9;
    state.pellets.forEach(function (p) {
      var d = (p.x - fish.x) * (p.x - fish.x) + (p.y - fish.y) * (p.y - fish.y);
      if (d < bd) { bd = d; best = p; }
    });
    return best;
  }
  function ediblePrey(predator) {
    var ps = stageOf(predator);
    var best = null, bd = 1e9;
    state.fish.forEach(function (f) {
      if (f === predator || f.respawnAt > now()) return;
      if (ps - stageOf(f) < SETTINGS.huntStageGap) return;
      var d = (f.x - predator.x) * (f.x - predator.x) +
              (f.y - predator.y) * (f.y - predator.y);
      if (d < bd) { bd = d; best = f; }
    });
    return best;
  }
  function threatTo(fish) {
    if (!SETTINGS.huntEnabled || state.phase !== 'swim') return null;
    var fs = stageOf(fish);
    var best = null, bd = 300 * 300;
    state.fish.forEach(function (f) {
      if (f === fish || f.respawnAt > now()) return;
      if (stageOf(f) < SETTINGS.huntMinStage) return;
      if (stageOf(f) - fs < SETTINGS.huntStageGap) return;
      if (f.huntReadyAt > now()) return;
      var d = (f.x - fish.x) * (f.x - fish.x) + (f.y - fish.y) * (f.y - fish.y);
      if (d < bd) { bd = d; best = f; }
    });
    return best;
  }
  function stepFish(fish, dt) {
    var t = now();
    if (fish.respawnAt > t) return;
    if (fish.respawnAt && fish.respawnAt <= t) {
      fish.respawnAt = 0;
      fish.sparkleUntil = t + 1800;
      if (!fish.ambient) {
        setStatus('🐠 ' + fish.name + ' respawns as a goldfish — grow again!');
        feed.push({ text: '🐠 ' + fish.name + ' respawned' });
      }
    }
    applyCredit(fish, dt);
    var stage = stageOf(fish);
    fish.stage = stage;
    var baseSpeed = 95 - stage * 9;         // bigger = statelier
    var ax = Math.sin(t / 1400 + fish.seed) * 26;
    var ay = Math.cos(t / 1700 + fish.seed * 1.7) * 18;
    var hunting = false;
    // Flee first, then hunt, then food, then wander.
    var threat = threatTo(fish);
    if (threat) {
      var dx = fish.x - threat.x, dy = fish.y - threat.y;
      var d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      ax += (dx / d) * 330; ay += (dy / d) * 330;
      baseSpeed = 215;
    } else if (SETTINGS.huntEnabled && state.phase === 'swim' &&
               stage >= SETTINGS.huntMinStage && fish.huntReadyAt <= t) {
      var prey = ediblePrey(fish);
      fish.target = prey ? prey.name : null;
      if (prey) {
        hunting = true;
        var hx = prey.x - fish.x, hy = prey.y - fish.y;
        var hd = Math.max(1, Math.sqrt(hx * hx + hy * hy));
        ax += (hx / hd) * 420; ay += (hy / hd) * 420;
        baseSpeed = 265;
        var bite = SETTINGS.stages[stage].size * 0.42;
        if (hd < bite) { eatFish(fish, prey); return; }
      }
    }
    if (!threat && !hunting && state.pellets.length) {
      var pellet = nearestPellet(fish);
      if (pellet) {
        var px = pellet.x - fish.x, py = pellet.y - fish.y;
        var pd = Math.max(1, Math.sqrt(px * px + py * py));
        ax += (px / pd) * 240; ay += (py / pd) * 240;
        baseSpeed = Math.max(baseSpeed, 165);
        if (pd < 46) {
          state.pellets.splice(state.pellets.indexOf(pellet), 1);
          addCredit(fish, SETTINGS.foodGrowth, 'food');
          if (!fish.ambient && rng() < 0.4) {
            floatText('💙 ' + fish.name + ' nibbled!',
              fish.x / 10.32, fish.y / 10.2 - 5);
          }
        }
      }
    }
    fish.vx += ax * dt;
    fish.vy += ay * dt;
    var sp = Math.sqrt(fish.vx * fish.vx + fish.vy * fish.vy);
    if (sp > baseSpeed) {
      fish.vx = fish.vx / sp * baseSpeed;
      fish.vy = fish.vy / sp * baseSpeed;
    }
    fish.x += fish.vx * dt;
    fish.y += fish.vy * dt;
    if (fish.x < 76) { fish.x = 76; fish.vx = Math.abs(fish.vx); }
    if (fish.x > 956) { fish.x = 956; fish.vx = -Math.abs(fish.vx); }
    if (fish.y < 168) { fish.y = 168; fish.vy = Math.abs(fish.vy); }
    if (fish.y > 812) { fish.y = 812; fish.vy = -Math.abs(fish.vy); }
    if (Math.abs(fish.vx) > 14) fish.dir = fish.vx > 0 ? 1 : -1;
    // Eyes track the interesting thing: prey, threat, food, else travel.
    var lookTarget = null;
    if (fish.target && state.byName[fish.target]) lookTarget = state.byName[fish.target];
    else if (threat) lookTarget = threat;
    else if (state.pellets.length) lookTarget = nearestPellet(fish);
    if (lookTarget) {
      var lx = (lookTarget.x - fish.x) * fish.dir, ly = lookTarget.y - fish.y;
      var ld = Math.max(1, Math.sqrt(lx * lx + ly * ly));
      fish.lookX = lx / ld; fish.lookY = ly / ld;
    } else { fish.lookX = 1; fish.lookY = Math.sin(t / 1100 + fish.seed) * 0.4; }
    // Idle variety: calm fish occasionally blow a bubble ring / mini-roll.
    if (!threat && !hunting && t > fish.nextIdleAt) {
      fish.nextIdleAt = t + 7000 + rng() * 9000;
      if (fish.idleAt < t - 1200 && rng() < 0.55) fish.idleAt = t;
    }
  }

  // ------------------------------------------------------------ drawing
  // Presentation only: detailed vector fish + layered tank. No state
  // is mutated here except the cosmetic particle list.
  var fxParts = [];
  var fxLastT = 0;
  var fxLastEvent = null;
  var FX_COLORS = ['#fde047', '#f9a8d4', '#7dd3fc', '#a7f3d0', '#fff'];
  function spawnFx(x, y, n, colors, power) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = (0.3 + Math.random() * 0.7) * (power || 160);
      fxParts.push({ x: x, y: y, vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 70, life: 0, max: 0.9 + Math.random() * 0.9,
        r: 3 + Math.random() * 6, rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 9,
        c: colors[Math.floor(Math.random() * colors.length)],
        rect: Math.random() < 0.45 });
    }
    if (fxParts.length > 420) fxParts.splice(0, fxParts.length - 420);
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }
  function ell(x, y, rx, ry, rot) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
  }
  function circ(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }

  var fishArt = [
    { top: '#ffe9a8', body: '#ff9d2e', belly: '#fff3d6', shade: '#e2543e',
      fin: 'rgba(255,183,77,.75)', height: 25 },
    { top: '#a5f3fc', body: '#14b8c9', belly: '#ecfeff', shade: '#0369a1',
      fin: 'rgba(103,232,249,.7)', height: 20 },
    { top: '#fff7d6', body: '#f7d774', belly: '#fffbeb', shade: '#b45309',
      fin: 'rgba(253,224,71,.65)', height: 36 },
    { top: '#d9f99d', body: '#84cc16', belly: '#fef9c3', shade: '#3f6212',
      fin: '#65a30d', height: 26 },
    { top: '#cbd5e1', body: '#7d99b4', belly: '#f8fafc', shade: '#33506b',
      fin: '#5b7d99', height: 17 }
  ];

  function drawEye(x, y, r, mood, t, seed, lookX, lookY) {
    var blink = (Math.sin(t / 2600 + seed * 7) > 0.985) || mood === 'happy';
    if (blink && mood !== 'flee') {
      ctx.strokeStyle = '#12303f';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.25, r * 0.85, 0.25, Math.PI - 0.25);
      ctx.stroke();
      return;
    }
    var wr = mood === 'flee' ? r * 1.35 : r;
    ctx.fillStyle = '#fff';
    circ(x, y, wr); ctx.fill();
    ctx.strokeStyle = 'rgba(18,48,63,.55)';
    ctx.lineWidth = 1.6; ctx.stroke();
    var pr = mood === 'flee' ? r * 0.34 : r * 0.52;
    var lx2 = (lookX == null ? 0.5 : lookX) * r * 0.42;
    var ly2 = (lookY == null ? 0 : lookY) * r * 0.42 +
      (mood === 'flee' ? -r * 0.18 : 0);
    ctx.fillStyle = mood === 'hunt' ? '#7f1d1d' : '#12303f';
    circ(x + lx2, y + ly2, pr); ctx.fill();
    ctx.fillStyle = '#fff';
    circ(x + lx2 + pr * 0.35, y + ly2 - pr * 0.4, pr * 0.38); ctx.fill();
    if (mood === 'hunt') {
      ctx.strokeStyle = '#12303f';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - r * 1.15, y - r * 1.5);
      ctx.lineTo(x + r * 0.9, y - r * 0.72);
      ctx.stroke();
    }
  }
  function drawCheek(x, y, r) {
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ell(x, y, r, r * 0.62, -0.2); ctx.fill();
  }

  // One swimmer in unit space (nose +x), scaled by size/100.
  function drawSwimmer(stage, size, t, seed, mood, lookX, lookY) {
    var art = fishArt[stage];
    var h = art.height;
    var wag = Math.sin(t / (stage === 4 ? 150 : stage === 3 ? 260 : 95) + seed);
    var tail = wag * (stage === 3 ? 3 : 10);
    ctx.scale(size / 100, size / 100);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    var outline = 'rgba(10,42,64,.5)';

    if (stage === 3) {
      // Turtle: paddling flippers, patterned shell, smiling head.
      var paddle = Math.sin(t / 300 + seed) * 0.55;
      [[-24, -20, -0.7], [22, -22, 0.7], [-26, 20, -2.4], [24, 22, 2.4]]
        .forEach(function (f, i) {
          ctx.save();
          ctx.translate(f[0], f[1]);
          ctx.rotate(f[2] + paddle * (i % 2 ? 1 : -1) * (i < 2 ? 1 : 0.7));
          var fg = ctx.createLinearGradient(0, 0, 30, 0);
          fg.addColorStop(0, '#a3d65c'); fg.addColorStop(1, '#4d7c0f');
          ctx.fillStyle = fg;
          ell(15, 0, 19, 8.5, 0); ctx.fill();
          ctx.strokeStyle = outline; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = 'rgba(63,98,18,.5)';
          circ(24, -2, 3); ctx.fill(); circ(15, 3, 2.4); ctx.fill();
          ctx.restore();
        });
      // tail nub
      ctx.fillStyle = '#65a30d';
      ctx.beginPath();
      ctx.moveTo(-40, -4); ctx.lineTo(-54, 2 + tail); ctx.lineTo(-40, 8);
      ctx.closePath(); ctx.fill();
      // head
      var hg = ctx.createRadialGradient(46, -14, 4, 44, -6, 24);
      hg.addColorStop(0, '#d9f99d'); hg.addColorStop(1, '#84cc16');
      ctx.fillStyle = hg;
      ell(44, -6, 19, 15, -0.15); ctx.fill();
      ctx.strokeStyle = outline; ctx.lineWidth = 2.2; ctx.stroke();
      // shell
      var sg = ctx.createRadialGradient(-8, -18, 8, -4, 0, 52);
      sg.addColorStop(0, '#a3c14a'); sg.addColorStop(0.6, '#5d8a2a');
      sg.addColorStop(1, '#365314');
      ctx.fillStyle = sg;
      ell(-4, 0, 44, 31, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(30,58,10,.65)'; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.save();
      ell(-4, 0, 44, 31, 0); ctx.clip();
      ctx.strokeStyle = 'rgba(254,249,195,.55)';
      ctx.lineWidth = 2.4;
      [-30, -12, 6, 24].forEach(function (x) {
        ctx.beginPath();
        ctx.moveTo(x, -31);
        ctx.quadraticCurveTo(x + 7, 0, x, 31);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(-48, -13); ctx.quadraticCurveTo(-4, -4, 40, -13); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-48, 14); ctx.quadraticCurveTo(-4, 5, 40, 14); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      ell(-18, -17, 20, 8, -0.35); ctx.fill();
      ctx.restore();
      // shell rim
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.ellipse(-4, 0, 40, 27.5, 0, 0.15, Math.PI - 0.15);
      ctx.stroke();
      drawEye(50, -11, 4.6, mood, t, seed, lookX, lookY);
      drawCheek(54, -1, 5.5);
      ctx.strokeStyle = '#365314'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (mood === 'hunt') ctx.arc(58, 1, 5, -0.4, 1.7);
      else ctx.arc(55, -2, 6, 0.15, 1.55);
      ctx.stroke();
      return;
    }

    // Tail fin (flowing for goldfish/angel, forked tropical, crescent shark)
    ctx.fillStyle = art.fin;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (stage === 4) {
      ctx.moveTo(-34, -2);
      ctx.quadraticCurveTo(-52, -8, -60 + tail, -34);
      ctx.quadraticCurveTo(-50 + tail * 0.6, -8, -52 + tail * 0.5, 4);
      ctx.quadraticCurveTo(-48 + tail * 0.4, 16, -42 + tail * 0.3, 24);
      ctx.quadraticCurveTo(-38, 10, -30, 6);
    } else if (stage === 2) {
      ctx.moveTo(-26, -6);
      ctx.quadraticCurveTo(-46, -26, -56 + tail, -40);
      ctx.quadraticCurveTo(-48 + tail, -6, -54 + tail * 0.8, 34);
      ctx.quadraticCurveTo(-40, 22, -26, 8);
    } else if (stage === 0) {
      ctx.moveTo(-28, -4);
      ctx.quadraticCurveTo(-52, -30, -62 + tail, -26);
      ctx.quadraticCurveTo(-50 + tail * 0.7, -4, -64 + tail * 0.9, 20);
      ctx.quadraticCurveTo(-48, 26, -28, 6);
    } else {
      ctx.moveTo(-30, 0);
      ctx.quadraticCurveTo(-48, -4, -58 + tail, -24);
      ctx.quadraticCurveTo(-50 + tail * 0.6, 0, -58 + tail * 0.7, 22);
      ctx.quadraticCurveTo(-44, 8, -30, 2);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // fin rays
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.lineWidth = 1.6;
    for (var ray = -1; ray <= 1; ray++) {
      ctx.beginPath();
      ctx.moveTo(-30, ray * 3);
      ctx.quadraticCurveTo(-44, ray * 9, -55 + tail * 0.8, ray * 17);
      ctx.stroke();
    }
    // Dorsal fin
    ctx.fillStyle = art.fin;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (stage === 4) {
      ctx.moveTo(-16, -h * 0.72);
      ctx.quadraticCurveTo(-4, -h - 22, 4, -h - 24);
      ctx.quadraticCurveTo(8, -h - 6, 16, -h * 0.66);
    } else if (stage === 2) {
      ctx.moveTo(-22, -h * 0.6);
      ctx.quadraticCurveTo(-14, -h - 26, 2, -h - 20);
      ctx.quadraticCurveTo(16, -h - 8, 20, -h * 0.55);
    } else {
      ctx.moveTo(-20, -h * 0.62);
      ctx.quadraticCurveTo(-8, -h - 15, 8, -h - 10);
      ctx.quadraticCurveTo(18, -h * 0.7, 20, -h * 0.5);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Angel trailing ventral fins
    if (stage === 2) {
      ctx.strokeStyle = 'rgba(217,119,6,.8)';
      ctx.lineWidth = 3.4;
      [-2, 8].forEach(function (x, i) {
        ctx.beginPath();
        ctx.moveTo(x, h * 0.75);
        ctx.quadraticCurveTo(x - 8 + tail * 0.5, h + 26 + i * 8,
          x - 20 + tail, h + 52 + i * 10);
        ctx.stroke();
      });
    }

    // Body
    var noseX = stage === 4 ? 58 : stage === 2 ? 34 : 42;
    var tailX = stage === 2 ? -30 : -36;
    var coat = ctx.createLinearGradient(0, -h, 0, h);
    coat.addColorStop(0, art.top);
    coat.addColorStop(0.38, art.body);
    coat.addColorStop(0.78, art.belly);
    coat.addColorStop(1, art.shade);
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(tailX, 0);
    ctx.bezierCurveTo(tailX + 4, -h * 1.18, noseX - 26, -h * 1.22, noseX, -h * 0.12);
    ctx.bezierCurveTo(noseX - 4, h * 0.72, tailX + 16, h * 1.12, tailX, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tailX, 0);
    ctx.bezierCurveTo(tailX + 4, -h * 1.18, noseX - 26, -h * 1.22, noseX, -h * 0.12);
    ctx.bezierCurveTo(noseX - 4, h * 0.72, tailX + 16, h * 1.12, tailX, 0);
    ctx.closePath();
    ctx.clip();
    if (stage === 1 || stage === 2) {
      // Bold stripes
      ctx.fillStyle = stage === 1 ? 'rgba(3,105,161,.75)' : 'rgba(69,26,3,.72)';
      var stripes = stage === 1 ? [-22, -4, 14] : [-18, 0, 17];
      stripes.forEach(function (x, i) {
        ctx.beginPath();
        ctx.moveTo(x, -h * 1.3);
        ctx.quadraticCurveTo(x + 9, 0, x - 3, h * 1.3);
        ctx.lineTo(x + (i === 1 ? 11 : 8), h * 1.3);
        ctx.quadraticCurveTo(x + 17, 0, x + 9, -h * 1.3);
        ctx.closePath(); ctx.fill();
      });
      if (stage === 1) {
        ctx.fillStyle = 'rgba(253,224,71,.9)';
        ell(-30, 0, 7, h * 0.8, 0); ctx.fill();
      }
    } else if (stage === 0) {
      // Scale arcs + golden saddle
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 2;
      for (var row = -1; row <= 1; row++) {
        for (var col = 0; col < 4; col++) {
          ctx.beginPath();
          ctx.arc(-20 + col * 15 + (row % 2) * 7, row * 13, 8.5, 0.3, 2.5);
          ctx.stroke();
        }
      }
      ctx.fillStyle = 'rgba(226,84,62,.55)';
      ell(-6, -h * 0.82, 26, 10, -0.1); ctx.fill();
    } else if (stage === 4) {
      // White belly + gill slits
      ctx.fillStyle = 'rgba(248,250,252,.95)';
      ctx.beginPath();
      ctx.moveTo(tailX, h * 0.25);
      ctx.bezierCurveTo(0, h * 1.05, noseX - 12, h * 0.55, noseX, -h * 0.05);
      ctx.bezierCurveTo(noseX - 16, h * 0.28, -6, h * 0.5, tailX, h * 0.25);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(51,80,107,.7)';
      ctx.lineWidth = 2.6;
      [16, 23, 30].forEach(function (x) {
        ctx.beginPath();
        ctx.moveTo(x, -h * 0.62);
        ctx.quadraticCurveTo(x - 5, 0, x, h * 0.55);
        ctx.stroke();
      });
    }
    // Glossy highlight
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ell(2, -h * 0.62, 24, 6.5, -0.12); ctx.fill();
    ctx.restore();

    // Pectoral fin, flapping
    ctx.save();
    ctx.translate(stage === 4 ? 8 : 4, h * 0.34);
    ctx.rotate(-0.5 + Math.sin(t / 170 + seed) * 0.42);
    ctx.fillStyle = art.fin;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-16, 4, -24, 18);
    ctx.quadraticCurveTo(-8, 18, 4, 8);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Face
    var eyeX = stage === 4 ? 40 : stage === 2 ? 20 : 27;
    var eyeY = stage === 2 ? -h * 0.42 : -h * 0.34;
    drawEye(eyeX, eyeY, stage === 4 ? 4.4 : 5.6, mood, t, seed, lookX, lookY);
    if (stage !== 4) drawCheek(eyeX - 3, eyeY + 11, 6);
    ctx.strokeStyle = stage === 4 ? '#33506b' : 'rgba(124,45,18,.85)';
    ctx.lineWidth = 2.8;
    if (stage === 4) {
      // Toothy grin; jaw drops open when hunting
      var open = mood === 'hunt' ? 11 : mood === 'happy' ? 5 : 2.5;
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.moveTo(30, h * 0.34);
      ctx.quadraticCurveTo(46, h * 0.34 + open, 57, -h * 0.08);
      ctx.quadraticCurveTo(44, h * 0.12, 30, h * 0.34);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff';
      for (var tooth = 0; tooth < 5; tooth++) {
        var tx = 36 + tooth * 4.6;
        var ty = h * 0.3 - tooth * 1.7 + open * 0.32;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + 2.2, ty + 5.2);
        ctx.lineTo(tx + 4.4, ty - 0.6);
        ctx.closePath(); ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(30, h * 0.34);
      ctx.quadraticCurveTo(46, h * 0.34 + open, 57, -h * 0.08);
      ctx.stroke();
    } else if (stage === 0) {
      // Puckered goldfish mouth, pulsing
      var pucker = 3.6 + Math.sin(t / 240 + seed) * 1.3 +
        (mood === 'flee' ? 2.4 : 0);
      ctx.fillStyle = '#c2410c';
      ell(noseX - 2, h * 0.12, pucker * 0.8, pucker, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(124,45,18,.7)';
      ctx.lineWidth = 1.8; ctx.stroke();
    } else {
      ctx.beginPath();
      if (mood === 'flee') ctx.arc(noseX - 5, h * 0.22, 4.6, 0, Math.PI * 2);
      else ctx.arc(noseX - 9, h * 0.02, 7, 0.25, 1.7);
      ctx.stroke();
    }
    // Nostril dot
    ctx.fillStyle = 'rgba(10,42,64,.5)';
    circ(noseX - 7, -h * 0.3, 1.7); ctx.fill();
  }

  function drawCrown(x, y, s, t) {
    ctx.save();
    ctx.translate(x, y + Math.sin(t / 420) * 4);
    ctx.rotate(Math.sin(t / 700) * 0.07);
    ctx.scale(s, s);
    var g = ctx.createLinearGradient(0, -26, 0, 14);
    g.addColorStop(0, '#fef08a'); g.addColorStop(0.55, '#facc15');
    g.addColorStop(1, '#d97706');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(120,53,15,.65)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-26, 12);
    ctx.lineTo(-30, -16); ctx.lineTo(-14, -2);
    ctx.lineTo(0, -26); ctx.lineTo(14, -2);
    ctx.lineTo(30, -16); ctx.lineTo(26, 12);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    rr(-27, 10, 54, 10, 4); ctx.fill(); ctx.stroke();
    [['#ef4444', -15], ['#22c55e', 0], ['#3b82f6', 15]].forEach(function (j) {
      ctx.fillStyle = j[0];
      circ(j[1], 15, 4.4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      circ(j[1] - 1.4, 13.6, 1.5); ctx.fill();
    });
    ctx.fillStyle = '#fef9c3';
    circ(-30, -18, 4); ctx.fill();
    circ(0, -28, 4.6); ctx.fill();
    circ(30, -18, 4); ctx.fill();
    ctx.restore();
  }

  function drawFish(fish, t) {
    var stage = stageOf(fish);
    var st = SETTINGS.stages[stage];
    var respawning = fish.respawnAt > t;
    var bob = Math.sin(t / 480 + fish.seed) * 6;
    var mood = fish.target ? 'hunt'
      : threatTo(fish) ? 'flee'
      : fish.sparkleUntil > t ? 'happy' : 'calm';
    // soft shadow on the sand
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#0c4a6e';
    ell(fish.x, 918, st.size * 0.52, 13, 0); ctx.fill();
    ctx.restore();
    // crowning spotlight behind the winner
    if (state.phase === 'crowning' && state.crownHolder === fish.name &&
        !fish.ambient) {
      var spot = ctx.createRadialGradient(fish.x, fish.y, 20,
        fish.x, fish.y, 260);
      spot.addColorStop(0, 'rgba(254,240,138,.75)');
      spot.addColorStop(1, 'rgba(254,240,138,0)');
      ctx.fillStyle = spot;
      circ(fish.x, fish.y, 260); ctx.fill();
      ctx.strokeStyle = 'rgba(253,224,71,.85)';
      ctx.lineWidth = 5;
      ctx.setLineDash([16, 14]);
      ctx.lineDashOffset = -t / 28;
      circ(fish.x, fish.y + bob, st.size * 0.86); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.save();
    ctx.translate(fish.x, fish.y + bob);
    if (fish.trickUntil > t) {
      var p = 1 - (fish.trickUntil - t) / 1400;
      ctx.rotate(p * Math.PI * 2 * fish.dir);
      // bubble ring around the flip
      ctx.strokeStyle = 'rgba(186,230,253,.9)';
      ctx.lineWidth = 4;
      circ(0, 0, st.size * 0.72); ctx.stroke();
      for (var bb = 0; bb < 8; bb++) {
        var ba = bb / 8 * Math.PI * 2 + t / 300;
        ctx.fillStyle = 'rgba(224,242,254,.85)';
        circ(Math.cos(ba) * st.size * 0.72,
          Math.sin(ba) * st.size * 0.72, 6); ctx.fill();
      }
    } else {
      var tilt = Math.max(-0.32, Math.min(0.32, fish.vy / 420)) * fish.dir;
      ctx.rotate(tilt + (fish.sparkleUntil > t ? Math.sin(t / 90) * 0.1 : 0));
    }
    if (fish.idleAt && t - fish.idleAt < 1100 && fish.trickUntil <= t) {
      var ip = (t - fish.idleAt) / 1100;
      ctx.rotate(Math.sin(ip * Math.PI) * 0.9 * fish.dir);
      ctx.translate(0, -Math.sin(ip * Math.PI) * 26);
    }
    ctx.globalAlpha = respawning ? 0.35 : (fish.ambient ? 0.88 : 1);
    ctx.scale(fish.dir, 1);
    // Squash & stretch: pop on gift/stage/eat, stretch on hunt lunge.
    var sq = 0;
    if (fish.squashAt && t - fish.squashAt < 520) {
      var sp2 = (t - fish.squashAt) / 520;
      sq = Math.sin(sp2 * Math.PI * 2.2) * (1 - sp2) * 0.22;
    }
    if (mood === 'hunt') sq += 0.10 + Math.sin(t / 130) * 0.03;
    if (mood === 'flee') sq += 0.14;
    ctx.scale(1 + sq, 1 - sq * 0.8);
    drawSwimmer(stage, st.size * 1.42, t, fish.seed, mood, fish.lookX, fish.lookY);
    ctx.restore();
    if (fish.sparkleUntil > t && !respawning) {
      for (var sp = 0; sp < 5; sp++) {
        var sa = t / 320 + sp * 1.256 + fish.seed;
        var sx = fish.x + Math.cos(sa) * st.size * 0.62;
        var sy = fish.y + bob + Math.sin(sa) * st.size * 0.42;
        ctx.fillStyle = 'rgba(254,240,138,.95)';
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(sa);
        ctx.beginPath();
        ctx.moveTo(0, -9); ctx.lineTo(2.6, -2.6); ctx.lineTo(9, 0);
        ctx.lineTo(2.6, 2.6); ctx.lineTo(0, 9); ctx.lineTo(-2.6, 2.6);
        ctx.lineTo(-9, 0); ctx.lineTo(-2.6, -2.6);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    ctx.save();
    ctx.globalAlpha = respawning ? 0.65 : 1;
    var labelY = fish.y + bob - st.size * 0.66 - 30;
    if (state.crownHolder === fish.name && !fish.ambient) {
      drawCrown(fish.x, labelY - 52, 1.05, t);
    }
    if (!fish.ambient) {
      ctx.font = '900 25px system-ui';
      var label = fish.name + (fish.credit > 1
        ? ' +' + Math.round(fish.credit) : '');
      var w = ctx.measureText(label).width + 62;
      ctx.shadowColor = 'rgba(8,47,73,.5)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = 'rgba(8,47,73,.84)';
      rr(fish.x - w / 2, labelY - 21, w, 42, 21); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = 'rgba(186,230,253,.75)';
      ctx.lineWidth = 2.4;
      rr(fish.x - w / 2, labelY - 21, w, 42, 21); ctx.stroke();
      var img = photoCache[fish.name];
      var ax = fish.x - w / 2 + 23;
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        circ(ax, labelY, 16); ctx.clip();
        ctx.drawImage(img, ax - 16, labelY - 16, 32, 32);
        ctx.restore();
      } else {
        ctx.fillStyle = TikLive.colorFor(fish.name);
        circ(ax, labelY, 16); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '900 20px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((fish.name.charAt(0) || '?').toUpperCase(), ax, labelY + 1);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 2.2;
      circ(ax, labelY, 16); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '900 25px system-ui';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ax + 23, labelY + 1);
      if (respawning) {
        ctx.textAlign = 'center';
        ctx.font = '900 27px system-ui';
        ctx.fillStyle = '#fef9c3';
        ctx.shadowColor = 'rgba(8,47,73,.8)';
        ctx.shadowBlur = 6;
        ctx.fillText('respawning ' +
          Math.ceil((fish.respawnAt - t) / 1000) + '…', fish.x, fish.y + 58);
        ctx.shadowBlur = 0;
      }
    }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // ---- scenery pieces (all original vector art) ----
  function drawCoral(x, y, s, color, t, seed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    function branch(bx, by, ang, len, wid, depth) {
      if (depth === 0 || len < 7) {
        ctx.fillStyle = color;
        circ(bx, by, wid * 0.75); ctx.fill();
        return;
      }
      var sway = Math.sin(t / 1400 + seed + depth) * 0.03;
      var ex = bx + Math.cos(ang + sway) * len;
      var ey = by + Math.sin(ang + sway) * len;
      ctx.lineWidth = wid;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + Math.cos(ang) * len * 0.5,
        by + Math.sin(ang) * len * 0.5, ex, ey);
      ctx.stroke();
      branch(ex, ey, ang - 0.42, len * 0.72, wid * 0.72, depth - 1);
      branch(ex, ey, ang + 0.38, len * 0.68, wid * 0.7, depth - 1);
    }
    branch(0, 0, -Math.PI / 2, 44, 13, 4);
    ctx.restore();
  }
  function drawAnemone(x, y, s, t, seed) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#7e22ce';
    ell(0, 0, 34, 15, 0); ctx.fill();
    for (var i = 0; i < 13; i++) {
      var a = -Math.PI * (0.08 + i * 0.07);
      var sway = Math.sin(t / 520 + seed + i * 0.8) * 9;
      ctx.strokeStyle = i % 2 ? '#e879f9' : '#c084fc';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 24, Math.sin(a) * 8);
      ctx.quadraticCurveTo(Math.cos(a) * 40 + sway * 0.4,
        Math.sin(a) * 40 - 14,
        Math.cos(a) * 46 + sway, Math.sin(a) * 52 - 26);
      ctx.stroke();
      ctx.fillStyle = '#fdf4ff';
      circ(Math.cos(a) * 46 + sway, Math.sin(a) * 52 - 26, 5); ctx.fill();
    }
    ctx.restore();
  }
  function drawKelp(x, baseY, height, t, seed, flip) {
    ctx.save();
    ctx.translate(x, baseY);
    ctx.scale(flip, 1);
    for (var strand = 0; strand < 3; strand++) {
      var off = strand * 26 - 26;
      var sway = Math.sin(t / 1500 + seed + strand * 1.4) * 34;
      var g = ctx.createLinearGradient(0, 0, 0, -height);
      g.addColorStop(0, 'rgba(20,83,45,.92)');
      g.addColorStop(1, 'rgba(74,222,128,.85)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 15 - strand * 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(off, 0);
      ctx.bezierCurveTo(off + sway * 0.3, -height * 0.36,
        off - sway * 0.5, -height * 0.68, off + sway, -height);
      ctx.stroke();
      ctx.fillStyle = 'rgba(134,239,172,.8)';
      for (var leaf = 1; leaf <= 4; leaf++) {
        var ly = -height * leaf / 4.6;
        var lx = off + Math.sin(t / 1500 + seed + strand + leaf) * 20 *
          (leaf / 4);
        ell(lx + 15, ly, 17, 6.5, -0.6); ctx.fill();
        ell(lx - 15, ly - 22, 15, 6, 0.6); ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawChest(x, y, s, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // gold glow
    var glow = ctx.createRadialGradient(0, -34, 6, 0, -34, 96);
    glow.addColorStop(0, 'rgba(253,224,71,.55)');
    glow.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = glow;
    circ(0, -34, 96); ctx.fill();
    // open lid
    ctx.save();
    ctx.translate(-52, -44);
    ctx.rotate(-0.62 + Math.sin(t / 1800) * 0.03);
    ctx.fillStyle = '#92400e';
    rr(0, -34, 104, 36, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(69,26,3,.7)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(44, -34, 16, 36);
    ctx.restore();
    // coin mound
    ctx.fillStyle = '#facc15';
    ell(0, -40, 50, 17, 0); ctx.fill();
    ctx.fillStyle = '#fde047';
    [[-30, -48], [-8, -54], [16, -50], [34, -44], [2, -44]].forEach(
      function (c) { circ(c[0], c[1], 9); ctx.fill(); });
    ctx.fillStyle = '#ef4444'; circ(-18, -50, 5.5); ctx.fill();
    ctx.fillStyle = '#22c55e'; circ(24, -52, 5.5); ctx.fill();
    ctx.fillStyle = '#3b82f6'; circ(6, -57, 5); ctx.fill();
    // body
    var bg = ctx.createLinearGradient(0, -42, 0, 26);
    bg.addColorStop(0, '#b45309'); bg.addColorStop(1, '#78350f');
    ctx.fillStyle = bg;
    rr(-56, -42, 112, 66, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(69,26,3,.75)'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.strokeStyle = 'rgba(69,26,3,.45)'; ctx.lineWidth = 2.4;
    [-20, 2].forEach(function (ly) {
      ctx.beginPath(); ctx.moveTo(-56, ly); ctx.lineTo(56, ly); ctx.stroke();
    });
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-8, -42, 16, 66);
    ctx.fillRect(-56, -42, 10, 66);
    ctx.fillRect(46, -42, 10, 66);
    // lock
    ctx.fillStyle = '#fde047';
    rr(-13, -26, 26, 30, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(120,53,15,.8)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.fillStyle = '#78350f';
    circ(0, -15, 5); ctx.fill();
    ctx.fillRect(-2.4, -15, 4.8, 9);
    ctx.restore();
  }
  function drawStarfish(x, y, s, color, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(s, s);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(124,45,18,.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = i / 10 * Math.PI * 2 - Math.PI / 2;
      var r = i % 2 ? 13 : 30;
      var px = Math.cos(a) * r, py = Math.sin(a) * r * 0.82;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    [[0, -12], [-13, 4], [13, 4], [-6, 13], [7, 13], [0, 0]].forEach(
      function (d) { circ(d[0], d[1], 2.8); ctx.fill(); });
    ctx.restore();
  }
  function drawCrab(x, y, t) {
    var scuttle = Math.sin(t / 900) * 46;
    var legWave = Math.sin(t / 160);
    ctx.save();
    ctx.translate(x + scuttle, y);
    ctx.scale(Math.cos(t / 900) >= 0 ? 1 : -1, 1);
    ctx.strokeStyle = '#c2410c';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (var i = 0; i < 3; i++) {
      [-1, 1].forEach(function (side) {
        ctx.beginPath();
        ctx.moveTo(side * 26, 4 + i * 4);
        ctx.quadraticCurveTo(side * 48, -4 + i * 7,
          side * (56 + legWave * 4 * (i % 2 ? 1 : -1)), 16 + i * 3);
        ctx.stroke();
      });
    }
    // claws
    [-1, 1].forEach(function (side) {
      ctx.save();
      ctx.translate(side * 38, -14);
      ctx.rotate(side * (0.5 + Math.sin(t / 420 + side) * 0.22));
      ctx.fillStyle = '#ea580c';
      ell(side * 12, 0, 17, 12, side * 0.5); ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(side * 24, -7);
      ctx.lineTo(side * 12, 0);
      ctx.lineTo(side * 24, 8);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    });
    var bg = ctx.createRadialGradient(-8, -14, 6, 0, 0, 42);
    bg.addColorStop(0, '#fdba74'); bg.addColorStop(1, '#ea580c');
    ctx.fillStyle = bg;
    ell(0, 0, 38, 24, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(124,45,18,.55)'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = 'rgba(124,45,18,.4)';
    ctx.beginPath(); ctx.arc(0, 2, 24, 0.3, Math.PI - 0.3); ctx.stroke();
    // eye stalks
    [-13, 13].forEach(function (ex) {
      ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(ex * 0.7, -18);
      ctx.lineTo(ex, -34);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      circ(ex, -38, 8.5); ctx.fill();
      ctx.fillStyle = '#431407';
      circ(ex + 2, -39, 4); ctx.fill();
      ctx.fillStyle = '#fff';
      circ(ex + 3.4, -40.6, 1.6); ctx.fill();
    });
    drawCheek(-20, 4, 6.5);
    drawCheek(20, 4, 6.5);
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, 2, 8, 0.25, Math.PI - 0.25); ctx.stroke();
    ctx.restore();
  }
  function drawShell(x, y, s, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(124,45,18,.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-26, 10);
    ctx.bezierCurveTo(-28, -20, 28, -20, 26, 10);
    ctx.quadraticCurveTo(0, 20, -26, 10);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(124,45,18,.35)';
    [-16, -6, 5, 16].forEach(function (lx) {
      ctx.beginPath();
      ctx.moveTo(lx * 0.4, 12);
      ctx.quadraticCurveTo(lx, -4, lx * 1.25, -13);
      ctx.stroke();
    });
    ctx.restore();
  }

  function draw() {
    var w = canvas.width, h = canvas.height, t = now();
    var dt = Math.min(0.1, (t - fxLastT) / 1000 || 0.016);
    fxLastT = t;
    // cosmetic bursts keyed off the existing event stream
    if (state.lastEvent !== fxLastEvent) {
      fxLastEvent = state.lastEvent;
      var ev = fxLastEvent || '';
      var who = ev.split(':')[1];
      var f0 = who ? state.byName[who] : null;
      if (ev.indexOf('eat:') === 0) {
        var pred = state.byName[ev.split(':')[1].split('>')[0]];
        if (pred) spawnFx(pred.x, pred.y, 26,
          ['#bae6fd', '#fff', '#fde047'], 220);
      } else if (ev.indexOf('stage:') === 0 && f0) {
        spawnFx(f0.x, f0.y, 34, FX_COLORS, 260);
      } else if (ev.indexOf('gift:') === 0) {
        var gf = state.byName[ev.split(':')[2]];
        if (gf) spawnFx(gf.x, gf.y - 40, 16, FX_COLORS, 170);
      } else if (ev.indexOf('trick:') === 0 && f0) {
        spawnFx(f0.x, f0.y, 18, ['#bae6fd', '#e0f2fe', '#fff'], 190);
      }
    }
    if (state.phase === 'crowning' && Math.random() < 0.55) {
      spawnFx(Math.random() * w, 90, 3, FX_COLORS, 60);
    }
    if (frenzyActive() && Math.random() < 0.4) {
      spawnFx(Math.random() * w, h - 130, 2,
        ['#fde047', '#fbbf24', '#fff7ed'], 90);
    }

    // Screen shake (decaying) + slow parallax camera drift.
    var camX = Math.sin(t / 9000) * 16;
    if (t < shakeUntil) {
      var shP = (shakeUntil - t) / 500;
      camX += (Math.random() - 0.5) * 2 * shakeAmp * Math.min(1, shP);
      ctx.save();
      ctx.translate(0, (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * Math.min(1, shP));
    } else { shakeAmp = 0; ctx.save(); }
    var water = ctx.createLinearGradient(0, 0, 0, h);
    if (frenzyActive()) {
      water.addColorStop(0, '#22c3ee');
      water.addColorStop(0.5, '#0284c7');
      water.addColorStop(1, '#0c4a6e');
    } else {
      water.addColorStop(0, '#4cc3f7');
      water.addColorStop(0.45, '#0e8fd6');
      water.addColorStop(1, '#075985');
    }
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, w, h);

    ctx.save(); ctx.translate(camX * 0.25, 0);
    // Distant rock arch + ruins silhouette (depth layer 1)
    ctx.fillStyle = 'rgba(8,74,110,.55)';
    ctx.beginPath();
    ctx.moveTo(-40, 920);
    ctx.bezierCurveTo(30, 560, 90, 420, 230, 400);
    ctx.bezierCurveTo(360, 382, 420, 500, 430, 700);
    ctx.lineTo(340, 700);
    ctx.bezierCurveTo(330, 560, 290, 490, 225, 492);
    ctx.bezierCurveTo(150, 494, 110, 640, 105, 920);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w + 40, 920);
    ctx.bezierCurveTo(w - 60, 620, w - 130, 500, w - 250, 520);
    ctx.bezierCurveTo(w - 340, 535, w - 360, 680, w - 350, 920);
    ctx.closePath(); ctx.fill();
    // broken columns
    [470, 560, 650].forEach(function (cx, i) {
      var ch = 150 + (i % 2) * 70;
      ctx.fillRect(cx, 920 - ch, 42, ch);
      ctx.fillRect(cx - 8, 920 - ch - 16, 58, 18);
    });
    // distant fish silhouettes drifting
    ctx.fillStyle = 'rgba(8,74,110,.5)';
    for (var df = 0; df < 7; df++) {
      var dx = ((df * 263 + t / (26 + df * 4)) % (w + 220)) - 110;
      var dy = 240 + (df * 97) % 380 + Math.sin(t / 900 + df * 2) * 14;
      var ds = 13 + (df % 3) * 6;
      ctx.save();
      ctx.translate(dx, dy);
      ell(0, 0, ds * 1.7, ds * 0.75, 0); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-ds * 1.5, 0);
      ctx.lineTo(-ds * 2.4, -ds * 0.8);
      ctx.lineTo(-ds * 2.4, ds * 0.8);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    ctx.save(); ctx.translate(camX * 0.55, 0);
    // Drifting jellyfish (mid-water life)
    [[0.24, '#f9a8d4'], [0.68, '#c4b5fd'], [0.47, '#7dd3fc']].forEach(
      function (jf, ji) {
        var jx = w * jf[0] + Math.sin(t / 3400 + ji * 2.6) * 66;
        var jy = 330 + ji * 128 + Math.sin(t / 1250 + ji * 1.9) * 30;
        var pulse = 1 + Math.sin(t / 620 + ji * 2) * 0.09;
        ctx.save();
        ctx.translate(jx, jy);
        ctx.scale(pulse, 2 - pulse);
        ctx.globalAlpha = 0.62;
        var jg = ctx.createRadialGradient(0, -16, 6, 0, 0, 54);
        jg.addColorStop(0, '#ffffff');
        jg.addColorStop(0.55, jf[1]);
        jg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = jg;
        ctx.beginPath();
        ctx.arc(0, 0, 48, Math.PI, 0);
        ctx.quadraticCurveTo(24, 15, 0, 9);
        ctx.quadraticCurveTo(-24, 15, -48, 0);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.65)';
        ell(-16, -26, 13, 7, -0.5); ctx.fill();
        ctx.strokeStyle = jf[1];
        ctx.lineCap = 'round';
        for (var tn = -3; tn <= 3; tn++) {
          ctx.lineWidth = tn === 0 ? 6 : 3.6;
          ctx.beginPath();
          ctx.moveTo(tn * 12, 8);
          ctx.bezierCurveTo(tn * 12 + Math.sin(t / 480 + tn) * 12, 42,
            tn * 12 - Math.sin(t / 540 + tn * 1.4) * 14, 76,
            tn * 13 + Math.sin(t / 700 + tn * 2) * 10, 112);
          ctx.stroke();
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      });
    ctx.restore();
    // God rays
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var r = 0; r < 5; r++) {
      var rx = 60 + r * 225 + Math.sin(t / 2800 + r * 1.7) * 42;
      var ray = ctx.createLinearGradient(0, 0, 0, h * 0.85);
      ray.addColorStop(0, 'rgba(254,249,195,.30)');
      ray.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx + 82, 0);
      ctx.lineTo(rx + 235, h * 0.85);
      ctx.lineTo(rx + 55, h * 0.85);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // Surface shimmer
    ctx.fillStyle = 'rgba(224,242,254,.5)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (var sx = 0; sx <= w; sx += 36) {
      ctx.lineTo(sx, 16 + Math.sin(t / 620 + sx / 90) * 7);
    }
    ctx.lineTo(w, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 2.4;
    for (var ca = 0; ca < 9; ca++) {
      var cxx = (ca * 149 + Math.sin(t / 900 + ca) * 26) % w;
      ctx.beginPath();
      ctx.ellipse(cxx, 44 + (ca % 3) * 22, 44, 7, 0, 0.15, Math.PI - 0.15);
      ctx.stroke();
    }

    ctx.save(); ctx.translate(camX * 0.8, 0);
    // Back sand dune
    ctx.fillStyle = '#e7c46a';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 884);
    ctx.quadraticCurveTo(w * 0.3, 828, w * 0.58, 876);
    ctx.quadraticCurveTo(w * 0.84, 916, w, 878);
    ctx.lineTo(w, h);
    ctx.closePath(); ctx.fill();
    // Mid-ground set dressing
    drawCoral(150, 896, 1.7, '#fb7185', t, 1.3);
    drawCoral(252, 904, 1.1, '#f59e0b', t, 4.1);
    drawAnemone(368, 904, 1.25, t, 2.2);
    drawAnemone(700, 910, 0.9, t, 5.6);
    // sea fans swaying behind the chest and arch
    [[560, 906, '#e879f9'], [88, 912, '#f472b6']].forEach(function (fan, fi) {
      ctx.save();
      ctx.translate(fan[0], fan[1]);
      ctx.rotate(Math.sin(t / 1600 + fi * 2.4) * 0.05);
      ctx.strokeStyle = fan[2];
      ctx.globalAlpha = 0.75;
      for (var rib = -6; rib <= 6; rib++) {
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(rib * 9, -62, rib * 14, -118 + Math.abs(rib) * 7);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.4;
      for (var arc2 = 1; arc2 <= 4; arc2++) {
        ctx.beginPath();
        ctx.ellipse(0, 0, arc2 * 21, arc2 * 29, 0, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    });
    drawChest(838, 894, 1.12, t);
    drawCoral(952, 898, 0.95, '#c084fc', t, 7.7);
    // tube sponges
    [[452, '#facc15'], [486, '#fb923c'], [612, '#f472b6']].forEach(
      function (sp, i) {
        var sh = 74 + i * 22;
        var sway = Math.sin(t / 1300 + i * 2) * 5;
        ctx.fillStyle = sp[1];
        ctx.beginPath();
        ctx.moveTo(sp[0] - 17, 912);
        ctx.quadraticCurveTo(sp[0] - 13 + sway, 912 - sh * 0.6,
          sp[0] - 15 + sway, 912 - sh);
        ctx.lineTo(sp[0] + 15 + sway, 912 - sh);
        ctx.quadraticCurveTo(sp[0] + 13 + sway, 912 - sh * 0.6,
          sp[0] + 17, 912);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(69,26,3,.55)';
        ell(sp[0] + sway, 912 - sh, 15, 6, 0); ctx.fill();
      });

    ctx.restore();
    // Front sand with ripples + caustic light
    var sand = ctx.createLinearGradient(0, 880, 0, h);
    sand.addColorStop(0, '#fde9b8');
    sand.addColorStop(1, '#eab308');
    ctx.fillStyle = sand;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 946);
    ctx.quadraticCurveTo(w / 2, 896, w, 946);
    ctx.lineTo(w, h);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(180,120,30,.4)';
    ctx.lineWidth = 3;
    for (var rip = 0; rip < 6; rip++) {
      ctx.beginPath();
      ctx.ellipse(120 + rip * 165, 962 + (rip % 2) * 26, 72, 11, 0,
        0.2, Math.PI - 0.2);
      ctx.stroke();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var cl = 0; cl < 7; cl++) {
      var clx = (cl * 173 + t / 34) % (w + 160) - 80;
      ctx.fillStyle = 'rgba(255,255,220,.20)';
      ell(clx, 940 + (cl % 3) * 24, 58, 10, -0.08); ctx.fill();
    }
    ctx.restore();
    // pebbles, shells, starfish, crab
    [[90, 972, '#94a3b8'], [300, 990, '#a8a29e'], [560, 976, '#94a3b8'],
     [720, 992, '#a8a29e'], [960, 974, '#94a3b8']].forEach(function (pb) {
      ctx.fillStyle = pb[2];
      ell(pb[0], pb[1], 26, 13, 0); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.4)';
      ell(pb[0] - 7, pb[1] - 5, 11, 4.5, -0.3); ctx.fill();
    });
    drawShell(196, 976, 0.95, '#fbcfe8');
    drawShell(656, 966, 0.8, '#fed7aa');
    drawStarfish(428, 972, 1, '#fb923c', 0.4);
    drawStarfish(768, 986, 0.72, '#f472b6', -0.5);
    drawCrab(520, 958, t);

    // Plankton motes + bubbles
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (var mote = 0; mote < 34; mote++) {
      var mx = (mote * 197 + Math.sin(t / 1600 + mote) * 30) % w;
      var my = (mote * 131 + t / (90 + mote % 5 * 22)) % h;
      ctx.globalAlpha = 0.14 + (mote % 4) * 0.09;
      circ(mx, my, 2.2 + (mote % 3)); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var b = 0; b < 26; b++) {
      var bx = (b * 173) % w + Math.sin(t / 700 + b) * 13;
      var by = h - ((t / (11 + b % 6) + b * 137) % (h + 90));
      var radius = 4.5 + b % 5 * 2.1;
      ctx.strokeStyle = 'rgba(224,242,254,.75)';
      ctx.lineWidth = 2;
      circ(bx, by, radius); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      circ(bx - radius * 0.35, by - radius * 0.38, radius * 0.26); ctx.fill();
    }

    // Food pellets: glowing orbs with a halo
    state.pellets.forEach(function (p) {
      var pulse = 1 + Math.sin(t / 200 + p.x) * 0.14;
      var halo = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 30);
      halo.addColorStop(0, 'rgba(251,191,36,.75)');
      halo.addColorStop(1, 'rgba(251,191,36,0)');
      ctx.fillStyle = halo;
      circ(p.x, p.y, 30); ctx.fill();
      var pg = ctx.createRadialGradient(p.x - 3, p.y - 4, 2, p.x, p.y, 12);
      pg.addColorStop(0, '#fef3c7');
      pg.addColorStop(0.55, '#f59e0b');
      pg.addColorStop(1, '#92400e');
      ctx.fillStyle = pg;
      circ(p.x, p.y, 11 * pulse); ctx.fill();
      ctx.strokeStyle = 'rgba(120,53,15,.6)';
      ctx.lineWidth = 1.8; ctx.stroke();
    });

    // Fish smallest-first so sharks draw on top.
    state.fish.slice().sort(function (a, b) {
      return stageOf(a) - stageOf(b);
    }).forEach(function (fish) { drawFish(fish, t); });

    // Foreground kelp framing (fastest parallax) + glass shine
    ctx.save(); ctx.translate(camX * 1.3, 0);
    drawKelp(38, h + 6, 430, t, 0.6, 1);
    drawKelp(w - 38, h + 6, 380, t, 3.9, -1);
    ctx.restore();
    var shine = ctx.createLinearGradient(0, 0, w, h);
    shine.addColorStop(0, 'rgba(255,255,255,.13)');
    shine.addColorStop(0.28, 'rgba(255,255,255,0)');
    shine.addColorStop(0.72, 'rgba(255,255,255,0)');
    shine.addColorStop(1, 'rgba(8,47,73,.16)');
    ctx.fillStyle = shine;
    ctx.fillRect(0, 0, w, h);
    if (frenzyActive()) {
      ctx.strokeStyle = 'rgba(253,224,71,' +
        (0.45 + Math.sin(t / 180) * 0.25) + ')';
      ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, w - 12, h - 12);
    }

    // Particles on top
    fxParts = fxParts.filter(function (p) { return p.life < p.max; });
    fxParts.forEach(function (p) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.rect ? 210 : -46) * dt;   // confetti falls, sparks rise
      p.vx *= 0.985;
      p.rot += p.vr * dt;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.c;
      if (p.rect) ctx.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
      else { circ(0, 0, p.r * 0.72); ctx.fill(); }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    // Floating score text with gravity + pop-in scale.
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 130 * age * age;
      var pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.2);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy);
      ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(8,47,73,.85)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    if (combo >= 3 && t < comboUntil) {
      var cw = 300 * Math.max(0, (comboUntil - t) / 4000);
      ctx.fillStyle = 'rgba(8,47,73,.75)';
      rr(w / 2 - 150, 238, 300, 20, 10); ctx.fill();
      ctx.fillStyle = '#fb923c';
      rr(w / 2 - 150, 238, cw, 20, 10); ctx.fill();
    }
    ctx.restore(); // shake layer
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ render/tick
  function boardRows() {
    return biggestFish().map(function (f) {
      return { name: f.name, photoUrl: f.photoUrl,
        value: Math.round(f.growth) };
    });
  }
  function gifterRows() {
    return Object.keys(state.gifters).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: state.gifters[name] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function render() {
    var vf = viewerFish();
    $('aq-count').textContent = vf.length + ' / ' + SETTINGS.tankCap;
    $('aq-crown').textContent = state.crownHolder
      ? '👑 ' + state.crownHolder : '—';
    $('aq-food').textContent = state.pellets.length + ' pellets';
    var remain = state.phase === 'crowning'
      ? Math.max(0, state.ceremonyEndsAt - now())
      : Math.max(0, state.nextCrownAt - now());
    $('aq-timer').textContent = state.phase === 'crowning'
      ? '👑 crowning!'
      : Math.ceil(remain / 1000) + 's';
    $('aq-waiting').textContent = state.waiting.length
      ? '⏳ waiting: ' + state.waiting.map(function (x) { return x.name; }).join(', ')
      : 'nobody waiting to swim in';
    likeBar.set(Math.round(state.likeProgress), SETTINGS.likesPerFoodDrop);
    likeBar.setValueText(Math.round(state.likeProgress) + ' / ' +
      SETTINGS.likesPerFoodDrop + ' likes');
    if (frenzyActive()) {
      var left = state.frenzyEndsAt - now();
      frenzyBar.set(Math.round(left / 100) / 10, SETTINGS.frenzyMs / 1000);
      frenzyBar.setValueText('🍽️ DOUBLE GROWTH ' +
        Math.ceil(left / 1000) + 's');
    } else {
      frenzyBar.set(0, SETTINGS.frenzyMs / 1000);
      frenzyBar.setValueText(!SETTINGS.autoEvents ? 'streamer-triggered'
        : state.phase === 'crowning' ? 'after the crowning'
        : 'next in ' + Math.max(0, Math.ceil((state.nextFrenzyAt - now()) / 1000)) + 's');
    }
    board.render(boardRows());
    gifterBoard.render(gifterRows());
    // Count-up counters + rank-change flash on the biggest-fish board.
    var rows = boardRows();
    var order = rows.map(function (r) { return r.name; });
    var rowEls = $('aq-board').querySelectorAll('.tl-lb-row');
    rows.forEach(function (r, i) {
      var shown = shownBoardVals[r.name];
      if (shown == null) shown = r.value;
      shown += (r.value - shown) * 0.35;
      if (Math.abs(r.value - shown) < 1) shown = r.value;
      shownBoardVals[r.name] = shown;
      var el = rowEls[i];
      if (!el) return;
      var valEl = el.querySelector('.tl-lb-value');
      if (valEl) valEl.textContent = TikLive.fmtNum(Math.round(shown));
      var prevIdx = prevBoardOrder.indexOf(r.name);
      if (prevIdx > i) {
        el.style.background = 'rgba(253,224,71,.45)';
        var rankEl = el.querySelector('.tl-lb-rank');
        if (rankEl) rankEl.textContent = (i + 1) + '▲';
      }
    });
    if (order.join('|') !== prevBoardOrder.join('|')) prevBoardOrder = order;
    updateTensionAndPrompt(rows);
  }
  function updateTensionAndPrompt(rows) {
    var tEl = $('aq-tension');
    var msg = '';
    var sharkAt = SETTINGS.stages[SETTINGS.stages.length - 1].at;
    var hunter = state.fish.filter(function (f) { return f.target; })[0];
    var nearShark = rows.filter(function (r) {
      return r.value >= sharkAt - 18 && r.value < sharkAt;
    })[0];
    if (state.phase === 'crowning') msg = '';
    else if (hunter) msg = '🦈 ' + hunter.name + ' is hunting ' + hunter.target + ' — gift to save them!';
    else if (rows.length >= 2 && rows[0].value - rows[1].value <= 8 && rows[0].value > 0)
      msg = '🔥 CROWN RACE: ' + rows[1].name + ' is ' +
        Math.max(1, rows[0].value - rows[1].value) + ' growth behind ' + rows[0].name + '!';
    else if (nearShark) msg = '🦈 ' + nearShark.name + ' is ' +
      (sharkAt - nearShark.value) + ' growth from SHARK!';
    else if (frenzyActive() && state.frenzyEndsAt - now() < 6000)
      msg = '⏰ Frenzy ending — gift NOW for double growth!';
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    // Persistent action prompt rotates with game state.
    var cta = $('aq-cta');
    if (frenzyActive()) cta.textContent = '🍽️ FRENZY: every gift grows your fish DOUBLE — gift now!';
    else if (state.phase === 'crowning') cta.textContent = '👑 Crown awarded! Gift to grow biggest before the next crowning!';
    else if (!viewerFish().length) cta.textContent = '💬 Comment “fish” to claim YOUR fish — then gifts grow it to a shark!';
    else cta.textContent = '💬 “fish” = claim · 🎁 gifts grow YOU · ❤️ 100 likes = food · 🔁 share = food burst · ➕ follow = sparkle';
    // Attract teaching card while nobody has claimed a fish.
    var attract = $('aq-attract');
    if (!viewerFish().length && state.phase === 'swim') {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [
          ['🐠', 'Comment “fish”', 'your own named fish swims in'],
          ['🎁', 'Send a gift', 'your fish grows: goldfish → SHARK'],
          ['👑', 'Be the biggest', 'win the crowning ceremony']];
        $('aq-attract-emoji').textContent = lines[attractStep][0];
        $('aq-attract-big').textContent = lines[attractStep][1];
        $('aq-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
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
    drainWaiting();
    // Unattended fallback timers; streamer input pre-empts by firing
    // the same events early and pushing the timer out.
    if (SETTINGS.autoEvents && state.phase === 'swim') {
      if (!frenzyActive() && t >= state.nextFrenzyAt) startFrenzy(false);
      if (t >= state.nextCrownAt) startCrowning(false);
    }
    if (frenzyActive() === false && state.frenzyEndsAt && t >= state.frenzyEndsAt) {
      endFrenzy();
    }
    if (state.phase === 'crowning' && t >= state.ceremonyEndsAt) {
      endCrowning();
    }
    state.pellets.forEach(function (p) {
      p.y += p.vy * dt;
      p.x += Math.sin(t / 600 + p.y / 40) * 12 * dt;
    });
    state.pellets = state.pellets.filter(function (p) { return p.y < 880; });
    if (t >= hitStopUntil) state.fish.forEach(function (fish) { stepFish(fish, dt); });
    draw();
    if (t - lastRender > 250) { lastRender = t; render(); }
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      crownHolder: state.crownHolder,
      crownings: state.crownings,
      cycle: state.cycle,
      hunts: state.hunts,
      gifters: state.gifters,
      fish: viewerFish().map(function (f) {
        return { name: f.name, photoUrl: f.photoUrl, growth: f.growth,
          credit: f.credit, timesEaten: f.timesEaten, eats: f.eats };
      })
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  function seedAmbient() {
    var names = ['Bubbles', 'Coral', 'Pebble', 'Waves', 'Sandy', 'Pearl'];
    for (var i = 0; i < SETTINGS.ambientFish; i++) {
      var f = spawnFish(names[i % names.length], '', true, 0);
      f.growth = [0, 8, 3, 12, 0, 20][i % 6];
      f.stage = stageOf(f);
    }
  }
  seedAmbient();
  var saved = store.load(30 * 60 * 1000);
  if (saved && saved.fish && saved.fish.length) {
    state.crownHolder = saved.crownHolder || null;
    state.crownings = saved.crownings || 0;
    state.cycle = saved.cycle || 1;
    state.hunts = saved.hunts || 0;
    state.gifters = saved.gifters || {};
    saved.fish.slice(0, SETTINGS.tankCap).forEach(function (sf) {
      var f = spawnFish(sf.name, sf.photoUrl, false, sf.credit || 0);
      f.growth = sf.growth || 0;
      f.timesEaten = sf.timesEaten || 0;
      f.eats = sf.eats || 0;
      f.stage = stageOf(f);
      rememberViewer({ name: sf.name, photoUrl: sf.photoUrl || '' });
    });
    setStatus('🐠 Welcome back — ' + viewerFish().length +
      ' fish restored, crown held by ' + (state.crownHolder || 'nobody') + '.');
  }
  render();
  draw();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: resetTank,
    getState: function () {
      var list = biggestFish();
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        cycle: state.cycle,
        fishCount: viewerFish().length,
        ambientCount: state.fish.length - viewerFish().length,
        waiting: state.waiting.length,
        sharks: sharkCount(),
        biggest: list.length ? list[0].name : null,
        biggestGrowth: list.length ? Math.round(list[0].growth) : 0,
        biggestStage: list.length
          ? SETTINGS.stages[stageOf(list[0])].id : null,
        crownHolder: state.crownHolder,
        crownings: state.crownings,
        hunts: state.hunts,
        pellets: state.pellets.length,
        foodDrops: state.foodDrops,
        frenzyActive: frenzyActive(),
        giftQueue: state.giftQueue.length,
        likeProgress: Math.round(state.likeProgress),
        fish: list.map(function (f) {
          return { name: f.name, stage: SETTINGS.stages[stageOf(f)].id,
            growth: Math.round(f.growth), credit: Math.round(f.credit),
            eats: f.eats, timesEaten: f.timesEaten,
            respawning: f.respawnAt > now() };
        }),
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
