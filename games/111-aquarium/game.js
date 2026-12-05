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
      if (g.tier === 'large') TikLive.audio.chaChing();
      else TikLive.audio.beep(760, 160);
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
  }

  // ------------------------------------------------------------ drawing
  var fishArt = [
    { top: '#fff2a2', body: '#ffa535', shade: '#d64a3b', height: 24 },
    { top: '#b8ffef', body: '#25c9b7', shade: '#166ba6', height: 19 },
    { top: '#fff4bb', body: '#f6cc84', shade: '#c48563', height: 33 },
    { top: '#dcf5a0', body: '#94bb64', shade: '#38664b', height: 25 },
    { top: '#d7f0f8', body: '#759ab0', shade: '#385d7a', height: 16 }
  ];

  function drawSwimmer(stage, size, t, seed) {
    var art = fishArt[stage];
    var tail = Math.sin(t / (stage === 4 ? 135 : 82) + seed) * 9;
    var h = art.height;
    ctx.scale(size / 100, size / 100);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#123a527d';
    ctx.lineWidth = 2.5;

    if (stage === 3) {
      // Flippers alternate around the turtle's shell.
      for (var i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(i < 2 ? -17 : 20, i % 2 ? 16 : -15);
        ctx.rotate((i % 2 ? .5 : -.5) + tail * (i % 2 ? .040 : -.040));
        ctx.fillStyle = art.shade;
        ctx.beginPath(); ctx.ellipse(0, 0, 8, 27, .65, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = art.body;
      ctx.beginPath(); ctx.ellipse(32, -3, 18, 12, -.22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = art.shade;
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.quadraticCurveTo(-38, -2, -50 + tail, stage === 4 ? -26 : -16);
      ctx.quadraticCurveTo(-46 + tail, 0, -50 + tail * .7, 15);
      ctx.quadraticCurveTo(-34, 9, -22, 0);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-18, -h * .65);
      ctx.quadraticCurveTo(-6, -h * .98, stage === 4 ? -1 : -15, -h - 18);
      ctx.quadraticCurveTo(14, -h - 14, 22, -h * .62);
      ctx.fill(); ctx.stroke();
    }

    var coat = ctx.createLinearGradient(0, -h, 0, h);
    coat.addColorStop(0, art.top); coat.addColorStop(.36, art.body); coat.addColorStop(1, art.shade);
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(-32, 0);
    ctx.bezierCurveTo(-29, -h * 1.2, 18, -h * 1.25, stage === 4 ? 50 : 36, -2);
    ctx.bezierCurveTo(24, h * 1.17, -23, h * 1.03, -32, 0);
    ctx.fill(); ctx.stroke();

    if (stage === 2) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = '#5f5469bb';
      ctx.lineWidth = 7;
      for (var band = -19; band < 27; band += 19) {
        ctx.beginPath(); ctx.moveTo(band, -h); ctx.quadraticCurveTo(band + 12, -4, band - 5, h); ctx.stroke();
      }
      ctx.restore();
    } else if (stage === 3) {
      ctx.strokeStyle = '#466b40';
      ctx.beginPath(); ctx.ellipse(-5, 0, 23, 15, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-28, 0); ctx.lineTo(16, 0); ctx.moveTo(-5, -15); ctx.lineTo(-5, 15); ctx.stroke();
    } else {
      ctx.fillStyle = stage === 4 ? '#cce3e9' : art.top;
      ctx.beginPath(); ctx.ellipse(0, 6, 18, 5, -.24 + tail * .022, 0, Math.PI * 2); ctx.fill();
    }

    var eyeX = stage >= 3 ? 36 : 22;
    ctx.fillStyle = '#143349';
    ctx.beginPath(); ctx.arc(eyeX, -6, stage === 4 ? 3.1 : 4.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(eyeX + 1, -7, 1.3, 0, Math.PI * 2); ctx.fill();
  }

  function drawFish(fish, t) {
    var stage = stageOf(fish);
    var st = SETTINGS.stages[stage];
    var respawning = fish.respawnAt > t;
    var bob = Math.sin(t / 480 + fish.seed) * 6;
    var wiggle = fish.sparkleUntil > t ? Math.sin(t / 90) * 0.16 : 0;
    ctx.save();
    ctx.translate(fish.x, fish.y + bob);
    if (fish.trickUntil > t) {
      var p = 1 - (fish.trickUntil - t) / 1400;
      ctx.rotate(p * Math.PI * 2);
    } else {
      ctx.rotate(wiggle);
    }
    ctx.globalAlpha = respawning ? 0.35 : (fish.ambient ? 0.82 : 1);
    ctx.scale(fish.dir, 1);
    drawSwimmer(stage, st.size * 1.33, t, fish.seed);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = respawning ? 0.6 : 1;
    var labelY = fish.y + bob - st.size * 0.62 - 26;
    if (state.crownHolder === fish.name && !fish.ambient) {
      ctx.font = '44px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('👑', fish.x, labelY - 34);
    }
    if (!fish.ambient) {
      // Name pill + avatar (photo when loaded, initial otherwise).
      ctx.font = '900 25px system-ui';
      var label = fish.name + (fish.credit > 1
        ? ' +' + Math.round(fish.credit) : '');
      var w = ctx.measureText(label).width + 58;
      ctx.fillStyle = 'rgba(8,47,73,.78)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(fish.x - w / 2, labelY - 20, w, 40, 20);
      else ctx.rect(fish.x - w / 2, labelY - 20, w, 40);
      ctx.fill();
      var img = photoCache[fish.name];
      var ax = fish.x - w / 2 + 22;
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(ax, labelY, 16, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, ax - 16, labelY - 16, 32, 32);
        ctx.restore();
      } else {
        ctx.fillStyle = TikLive.colorFor(fish.name);
        ctx.beginPath();
        ctx.arc(ax, labelY, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '900 20px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((fish.name.charAt(0) || '?').toUpperCase(), ax, labelY + 1);
      }
      ctx.fillStyle = '#fff';
      ctx.font = '900 25px system-ui';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ax + 22, labelY + 1);
      if (respawning) {
        ctx.textAlign = 'center';
        ctx.font = '900 27px system-ui';
        ctx.fillStyle = '#fef9c3';
        ctx.fillText('respawning ' +
          Math.ceil((fish.respawnAt - t) / 1000) + '…', fish.x, fish.y + 54);
      }
    }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  function draw() {
    var w = canvas.width, h = canvas.height, t = now();
    var water = ctx.createLinearGradient(0, 0, 0, h);
    water.addColorStop(0, frenzyActive() ? '#0ea5e9' : '#38bdf8');
    water.addColorStop(0.55, '#0284c7');
    water.addColorStop(1, '#075985');
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, w, h);
    // Light rays drifting from the surface.
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#fef9c3';
    for (var r = 0; r < 5; r++) {
      var rx = 90 + r * 215 + Math.sin(t / 2600 + r) * 36;
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx + 74, 0);
      ctx.lineTo(rx + 190, h * 0.78);
      ctx.lineTo(rx + 40, h * 0.78);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Ripple highlights and drifting air, drawn in the tank's own coordinates.
    ctx.strokeStyle = '#c6feff';
    ctx.lineWidth = 2;
    for (var b = 0; b < 26; b++) {
      var bx = (b * 173) % w + Math.sin(t / 700 + b) * 12;
      var by = h - ((t / (12 + b % 6) + b * 137) % (h + 80));
      var radius = 5 + b % 5 * 2;
      ctx.globalAlpha = 0.25 + (b % 4) * 0.12;
      ctx.beginPath(); ctx.arc(bx, by, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx, by, radius * .7, 3.6, 4.7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    // Sandy floor, rocks, plants, treasure.
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 918);
    ctx.quadraticCurveTo(w / 2, 866, w, 918);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.font = '76px system-ui';
    var deco = ['🌿', '🪨', '🌱', '🐚', '🌿', '🏺', '🪸', '🌱'];
    deco.forEach(function (g, i) {
      ctx.fillText(g, 74 + i * 128, 952 + (i % 2) * 26 +
        Math.sin(t / 900 + i) * 3);
    });
    ctx.font = '58px system-ui';
    ctx.fillText('⭐', 210, 900);
    ctx.fillText('🦀', 812 + Math.sin(t / 1100) * 26, 928);
    // Food pellets.
    state.pellets.forEach(function (p) {
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(p.x - 3, p.y - 3, 4, 0, Math.PI * 2);
      ctx.fill();
    });
    // Fish smallest-first so sharks draw on top.
    state.fish.slice().sort(function (a, b) {
      return stageOf(a) - stageOf(b);
    }).forEach(function (fish) { drawFish(fish, t); });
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
    state.fish.forEach(function (fish) { stepFish(fish, dt); });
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
