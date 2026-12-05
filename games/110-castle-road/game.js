/* Castle Road — painted 3D storybook ride as a canvas stand-in. A calm
   bike ride through four lands to the giant castle before sunset.
   Gifts send tailwind, shield, balloon and sky dragon; commenters
   float as petals on the road and sit at the campfire when the rider
   rests. No win/lose: arrival is celebrated, then a new run begins. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '110-castle-road',
    // Run structure. Four lands in the prompt's stated order; durations
    // are suggested defaults (prompt: ~3–5 min of riding per land).
    lands: [
      { id: 'meadows', name: 'Green Meadows', emoji: '🌿', sky: ['#7dd3fc', '#fde68a'],
        far: '#86efac', near: '#22c55e', path: '#d6a860', deco: ['🌳', '🌻', '🦋', '🌼'] },
      { id: 'peaks', name: 'Snowy Peaks', emoji: '🏔️', sky: ['#a5b4fc', '#fbcfe8'],
        far: '#e0e7ff', near: '#f8fafc', path: '#cbd5e1', deco: ['🌲', '⛄', '❄️', '🦌'] },
      { id: 'cliffs', name: 'Sea Cliffs', emoji: '🌊', sky: ['#38bdf8', '#fed7aa'],
        far: '#0ea5e9', near: '#a16207', path: '#e7c98a', deco: ['🕊️', '⚓', '🐚', '🦀'] },
      { id: 'islands', name: 'Sky Islands', emoji: '☁️', sky: ['#c084fc', '#fda4af'],
        far: '#ddd6fe', near: '#a78bfa', path: '#fde68a', deco: ['⭐', '🪁', '🌈', '🦄'] }
    ],
    rotateLandOrder: false,       // true = each new run starts one land later
    landDistance: 60,             // TEST-SHORTENED (real: 60 units at
                                  // baseSpeed 0.3/s ≈ 3–5 min per land;
                                  // raise landDistance, not the timers)
    baseSpeed: 20,                // units/sec (test scale, see above)
    speedCap: 48,                 // tailwind never stacks past this
    restMs: 2400,                 // TEST-SHORTENED (real: 60000 campfire)
    ceremonyMs: 4500,             // TEST-SHORTENED (real: 15000 arrival)
    // Autopilot is the unattended fallback (prompt: streamer or
    // autopilot can ride). Streamer pedal pre-empts/adds; gifts never
    // trigger the fallback. autopilot false = rider waits for pedal.
    autopilot: true,
    pedalBoost: 10,               // extra speed while streamer pedals
    calmMode: true,               // prompt: calm ride, no traps. Gusts
                                  // are visual only; flip false and gusts
                                  // slow the rider unless shielded.
    gustIntervalMs: 9000,         // TEST-SHORTENED (real: 45000)
    gustSlowFactor: 0.45, gustMs: 3000,
    // Gift mapping (suggested defaults — not stated on the page).
    // Engine tiers small/medium/large; the dragon sits above a coin
    // threshold, as the prompt suggests a configurable value.
    giftByTier: { small: 'tailwind', medium: 'shield', large: 'balloon' },
    dragonCoinsThreshold: 2000,   // gift >= 2000 coins = sky dragon
    tailwindBoost: 14, tailwindMs: 2500,   // TEST-SHORTENED (real: 10000)
    tailwindMaxMs: 8000,          // stacked tailwind duration cap
    shieldMs: 20000,              // ride-time; blocks one gust slowdown
    balloonMs: 2200,              // TEST-SHORTENED (real: 8000)
    balloonSpeedFactor: 1.8,
    dragonMs: 3000,               // TEST-SHORTENED (real: 10000)
    dragonSpeedFactor: 2.2,
    giftGapMs: 500,               // FIFO gift queue; balloon/dragon
                                  // queue instead of overlapping, and
                                  // overflow carries over — never drops
    // Comments / likes / follow / share (suggested defaults).
    seatCap: 12,                  // campfire seats shown; extras counted
    commentCooldownMs: 1200,
    sceneryPerLike: 1,            // likes fill the scenery meter…
    sceneryGoal: 100,             // …at 100 a petal bloom bursts
    lanternCap: 10,
    rngSeed: 110,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var EFFECT_LABEL = { tailwind: '💨 TAILWIND', shield: '🛡️ SHIELD',
    balloon: '🎈 HOT-AIR BALLOON', dragon: '🐉 SKY DRAGON' };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'ride',              // ride -> rest -> ride … -> arrival
      runNumber: 1,
      landOffset: 0,
      landIndex: 0,               // 0..3 within the run
      distanceInLand: 0,
      totalDistance: 0,           // session metres (persisted)
      castlesReached: 0,          // persisted
      speed: 0,
      tailwindLeftMs: 0,
      shieldLeftMs: 0, shieldBy: null,
      activeEffect: null,         // {kind:'balloon'|'dragon', leftMs, by}
      effectQueue: [],            // balloon/dragon FIFO, never dropped
      giftQueue: [], nextGiftAt: 0,
      seats: [],                  // {name} this rest
      seatOverflow: 0,
      lanterns: [],               // names, newest last
      scenery: 0, sceneryBlooms: 0,
      helpers: {}, viewers: {},
      gustLeftMs: 0, nextGustAt: Date.now() + SETTINGS.gustIntervalMs,
      pedalHeld: false,
      restEndsAt: 0, ceremonyEndsAt: 0, outcome: null,
      scroll: 0,                  // world scroll for parallax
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
  var helpersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progressBar = TikLive.progressBar('🏰 TO THE CASTLE');
  var sceneryBar = TikLive.progressBar('🌸 SCENERY');
  var $ = function (id) { return document.getElementById(id); };
  $('cr-feed').appendChild(feed.root);
  $('cr-helpers').appendChild(helpersBoard.root);
  $('cr-progress-bar').appendChild(progressBar.root);
  $('cr-scenery-bar').appendChild(sceneryBar.root);
  var canvas = $('cr-canvas');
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
  function setStatus(t) { $('cr-status').textContent = t; }
  function setMoment(t) { $('cr-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('cr-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function land() {
    return SETTINGS.lands[(state.landIndex + state.landOffset) % SETTINGS.lands.length];
  }
  function runProgress() {
    var total = SETTINGS.landDistance * SETTINGS.lands.length;
    var done = state.landIndex * SETTINGS.landDistance + state.distanceInLand;
    return Math.max(0, Math.min(1, done / total));
  }
  function score(name, pts) { state.helpers[name] = (state.helpers[name] || 0) + pts; }
  function boardRows() {
    return Object.keys(state.helpers).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: Math.round(state.helpers[name]) };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function petalBurst(n, label) {
    var fx = $('cr-fx');
    var glyphs = ['🌸', '🌼', '✨', '🍃'];
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'cr-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%';
      d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2900); })(d);
    }
    if (label) setMoment(label);
  }
  function floatingName(name, glyph) {
    var el = document.createElement('div');
    el.className = 'cr-petal';
    el.textContent = glyph + ' ' + name;
    el.style.left = (22 + rng() * 56) + '%';
    el.style.top = (34 + rng() * 30) + '%';
    $('cr-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 3500);
  }

  // ------------------------------------------------------------ run lifecycle
  function enterLand() {
    var l = land();
    state.phase = 'ride';
    state.distanceInLand = 0;
    setBanner(l.emoji + ' ' + l.name.toUpperCase() + ' ' + l.emoji);
    setStatus('🚴 ' + l.name + ' — ' +
      Math.round((1 - runProgress()) * SETTINGS.landDistance * SETTINGS.lands.length) +
      ' m to the castle. The light is turning gold.');
    setMoment('💨 small = tailwind · 🛡️ medium = shield · 🎈 large = balloon · 🐉 ' +
      SETTINGS.dragonCoinsThreshold + '+ = sky dragon');
    feed.push({ text: l.emoji + ' Entered ' + l.name });
    TikLive.audio.beep(659, 200);
    render();
  }
  function startRest() {
    state.phase = 'rest';
    state.seats = [];
    state.seatOverflow = 0;
    state.restEndsAt = now() + SETTINGS.restMs;
    setBanner('🏕️ CAMPFIRE REST — comment to sit by the fire!', 'rest');
    setStatus('🔥 Tent up, fire lit. Comment to take a seat — waiting for friends…');
    setMoment('💬 Comment now = your seat at the fire, name and all');
    feed.push({ text: '🏕️ Campfire rest — seats open!' });
    TikLive.audio.pop();
    renderSeats();
    render();
  }
  function endRest() {
    $('cr-seats').classList.add('hidden');
    $('cr-seats').innerHTML = '';
    state.landIndex++;
    if (state.landIndex >= SETTINGS.lands.length) { arrive(); return; }
    enterLand();
  }
  function arrive() {
    state.phase = 'arrival';
    state.outcome = 'arrived';
    state.castlesReached++;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    TikLive.audio.fanfare();
    petalBurst(30);
    setBanner('🏰🌅 THE CASTLE — BEFORE SUNSET! 🌅🏰', 'arrival');
    var top = boardRows()[0];
    $('cr-ceremony-sub').textContent = 'Run #' + state.runNumber +
      ' complete — ' + state.castlesReached + ' castle' +
      (state.castlesReached === 1 ? '' : 's') + ' reached, ' +
      TikLive.fmtNum(Math.round(state.totalDistance)) + ' m travelled.';
    $('cr-ceremony-stand').innerHTML =
      '✨ Top helper: <b>' + TikLive.escapeHtml(top ? top.name : '—') + '</b> (' +
      (top ? top.value : 0) + ' magic)<br>' +
      '🏮 Lanterns lit: <b>' + state.lanterns.length + '</b> · 🌸 Scenery blooms: <b>' +
      state.sceneryBlooms + '</b>';
    $('cr-ceremony').classList.remove('hidden');
    feed.push({ text: '🏰 Castle reached! Run #' + state.runNumber + ' complete.' });
    save();
    render();
  }
  function newRun() {
    state.runNumber++;
    state.landIndex = 0;
    state.outcome = null;
    if (SETTINGS.rotateLandOrder) {
      state.landOffset = (state.landOffset + 1) % SETTINGS.lands.length;
    }
    $('cr-ceremony').classList.add('hidden');
    enterLand(); // queued balloon/dragon carry into the new run
  }
  function renderSeats() {
    var wrap = $('cr-seats');
    wrap.innerHTML = '';
    if (state.phase !== 'rest') { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    var cx = 50, cy = 56, rx = 36, ry = 21;
    state.seats.forEach(function (seat, i) {
      var ang = (i / Math.max(1, state.seats.length)) * Math.PI * 2 - Math.PI / 2;
      var el = document.createElement('div');
      el.className = 'cr-seat';
      el.style.left = (cx + Math.cos(ang) * rx) + '%';
      el.style.top = (cy + Math.sin(ang) * ry) + '%';
      var v = state.viewers[seat.name] || { name: seat.name, photoUrl: '' };
      el.innerHTML = TikLive.avatarHTML(v, 64) +
        '<span class="cr-seat-name">' + TikLive.escapeHtml(seat.name) + '</span>';
      wrap.appendChild(el);
    });
    if (state.seatOverflow > 0) {
      var more = document.createElement('div');
      more.className = 'cr-seat';
      more.style.left = '50%'; more.style.top = '88%';
      more.innerHTML = '<span class="cr-seat-name">+' + state.seatOverflow +
        ' more friends around the fire</span>';
      wrap.appendChild(more);
    }
  }

  // ------------------------------------------------------------ gift effects
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var kind = g.coins >= SETTINGS.dragonCoinsThreshold
      ? 'dragon' : SETTINGS.giftByTier[g.tier];
    state.lastEvent = 'gift:' + kind + ':' + viewer.name;
    score(viewer.name, Math.max(1, Math.round(g.coins / 10)));
    if (kind === 'tailwind') {
      state.tailwindLeftMs = Math.min(SETTINGS.tailwindMaxMs,
        state.tailwindLeftMs + SETTINGS.tailwindMs);
      setStatus('💨 ' + viewer.name + ' sent a tailwind — the rider surges forward!');
      feed.push({ viewer: viewer, text: '💨 tailwind!' });
      TikLive.audio.beep(880, 180);
    } else if (kind === 'shield') {
      state.shieldLeftMs = SETTINGS.shieldMs;
      state.shieldBy = viewer.name;
      setStatus('🛡️ ' + viewer.name + ' raised a shield around the rider.');
      feed.push({ viewer: viewer, text: '🛡️ shield up' });
      TikLive.audio.chaChing();
    } else {
      // Balloon / dragon: one scenic flight at a time, rest queue FIFO.
      state.effectQueue.push({ kind: kind, by: viewer.name });
      if (state.activeEffect || state.phase !== 'ride') {
        setStatus(EFFECT_LABEL[kind] + ' from ' + viewer.name + ' queued — flying next!');
        feed.push({ viewer: viewer, text: EFFECT_LABEL[kind] + ' queued' });
      }
    }
    render();
    save();
  }
  function startNextEffect() {
    if (state.activeEffect || !state.effectQueue.length || state.phase !== 'ride') return;
    var next = state.effectQueue.shift();
    state.activeEffect = {
      kind: next.kind, by: next.by,
      leftMs: next.kind === 'dragon' ? SETTINGS.dragonMs : SETTINGS.balloonMs
    };
    if (next.kind === 'dragon') {
      setStatus('🐉 ' + next.by + ' summoned the SKY DRAGON — hold on!');
      feed.push({ viewer: state.viewers[next.by], text: '🐉 SKY DRAGON flight!' });
      TikLive.audio.fanfare();
      petalBurst(16);
    } else {
      setStatus('🎈 ' + next.by + ' lifted the rider into a balloon — what a view!');
      feed.push({ viewer: state.viewers[next.by], text: '🎈 balloon ride!' });
      TikLive.audio.chaChing();
    }
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    if (state.phase === 'rest') {
      var seated = state.seats.some(function (s) { return s.name === viewer.name; });
      if (!seated && state.cooldowns.check('seat:' + viewer.name, SETTINGS.commentCooldownMs)) {
        if (state.seats.length < SETTINGS.seatCap) {
          state.seats.push({ name: viewer.name });
          state.lastEvent = 'seat:' + viewer.name;
          setStatus('🔥 ' + viewer.name + ' sits at the campfire. ' +
            state.seats.length + ' friend' + (state.seats.length === 1 ? '' : 's') + ' gathered.');
          feed.push({ viewer: viewer, text: '🏕️ took a campfire seat' });
          TikLive.audio.pop();
          renderSeats();
        } else {
          state.seatOverflow++;
          feed.push({ viewer: viewer, text: '🏕️ joined the fire circle' });
        }
      } else {
        feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
      }
    } else if (state.phase === 'ride') {
      floatingName(viewer.name, rng() < 0.5 ? '🌸' : '✨');
      state.lastEvent = 'petal:' + viewer.name;
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    } else {
      feed.push({ viewer: viewer, text: '💬 ' + (ev.text || '').slice(0, 42) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    state.scenery += batch * SETTINGS.sceneryPerLike;
    while (state.scenery >= SETTINGS.sceneryGoal) {
      state.scenery -= SETTINGS.sceneryGoal;
      state.sceneryBlooms++;
      petalBurst(18, '🌸 Scenery bloom! The road bursts into petals.');
      feed.push({ text: '🌸 scenery bloom #' + state.sceneryBlooms });
      TikLive.audio.chaChing();
    }
    if (batch >= 20) petalBurst(6);
    render();
  });
  TikLive.on('like', function (ev) {
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    // No join step to miss: every gift lands, overflow queues FIFO.
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    if (state.lanterns.indexOf(viewer.name) === -1) {
      state.lanterns.push(viewer.name);
      if (state.lanterns.length > SETTINGS.lanternCap) state.lanterns.shift();
    }
    floatingName(viewer.name, '🏮');
    setMoment('🏮 ' + viewer.name + ' followed — a lantern lights on the path!');
    feed.push({ viewer: viewer, text: '➕ followed — 🏮 lantern lit' });
    TikLive.audio.chaChing();
    render();
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    petalBurst(20, '🔁 ' + viewer.name + ' shared — a burst of petals!');
    feed.push({ viewer: viewer, text: '🔁 shared — 🌸 petal burst' });
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    floatingName(viewer.name, '✨');
    feed.push({ viewer: viewer, text: '👋 joined the ride' });
    render();
  });

  // ------------------------------------------------------------ streamer input
  function setPedal(on) {
    state.pedalHeld = on;
    $('cr-btn-pedal').textContent = on ? '🚴 Pedalling…' : '🚴 Pedal (hold Space)';
  }
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { setPedal(true); e.preventDefault(); }
    else if (e.key === 'c' || e.key === 'C') streamerRest();
  });
  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space') setPedal(false);
  });
  var pedalBtn = $('cr-btn-pedal');
  pedalBtn.addEventListener('pointerdown', function () { setPedal(true); });
  pedalBtn.addEventListener('pointerup', function () { setPedal(false); });
  pedalBtn.addEventListener('pointerleave', function () { setPedal(false); });
  function streamerRest() {
    if (state.phase === 'ride') {
      feed.push({ text: '🏕️ Streamer called a campfire rest' });
      startRest();
    }
  }
  $('cr-btn-rest').addEventListener('click', streamerRest);
  $('cr-btn-auto').addEventListener('click', function () {
    SETTINGS.autopilot = !SETTINGS.autopilot;
    this.textContent = '🤖 Autopilot: ' + (SETTINGS.autopilot ? 'ON' : 'OFF');
    if (!SETTINGS.autopilot) setStatus('🚴 Autopilot off — hold Space to pedal!');
    render();
  });

  // ------------------------------------------------------------ drawing
  function lerpColor(a, b, t) {
    function rgb(h) {
      return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    }
    var ca = rgb(a), cb = rgb(b);
    return 'rgb(' + ca.map(function (v, i) {
      return Math.round(v + (cb[i] - v) * t);
    }).join(',') + ')';
  }
  function paintCastle(x, y, scale, sunset, clock) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    var stone = lerpColor('#9ebac4', '#b27275', sunset);
    var shade = lerpColor('#658291', '#61516f', sunset);
    var roof = lerpColor('#426c80', '#563451', sunset);
    ctx.fillStyle = shade;
    ctx.fillRect(-119, -104, 238, 109);
    ctx.fillStyle = stone;
    ctx.fillRect(-92, -136, 172, 135);

    [-108, -53, 25, 101].forEach(function (tx, i) {
      var top = i === 1 ? -186 : i === 2 ? -168 : -131;
      ctx.fillStyle = stone;
      ctx.fillRect(tx - 22, top, 44, -top);
      ctx.fillStyle = shade;
      ctx.fillRect(tx + 10, top, 12, -top);
      ctx.fillStyle = roof;
      ctx.beginPath();
      ctx.moveTo(tx - 30, top);
      ctx.lineTo(tx + 4, top - 48);
      ctx.lineTo(tx + 29, top);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe9ab';
      for (var wy = top + 28; wy < -19; wy += 34) {
        ctx.beginPath();
        ctx.roundRect(tx - 7, wy, 9, 17, [6, 6, 1, 1]); ctx.fill();
      }
    });
    ctx.fillStyle = '#2d3b50';
    ctx.beginPath();
    ctx.roundRect(-19, -38, 32, 40, [16, 16, 0, 0]); ctx.fill();
    ctx.fillStyle = '#ffd584';
    ctx.fillRect(-50, -264, 3, 34);
    ctx.beginPath();
    ctx.moveTo(-47, -263);
    ctx.quadraticCurveTo(-31, -269 + Math.sin(clock / 230) * 4, -11, -266);
    ctx.lineTo(-47, -248);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    var w = canvas.width, h = canvas.height;
    var l = land();
    var prog = runProgress();
    // Sunset progresses across the run, pauses at golden hour (0.85)
    // until arrival — never fully dark mid-run.
    var sunset = state.phase === 'arrival' ? 1 : Math.min(0.85, prog);
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, lerpColor(l.sky[0], '#312e81', sunset * 0.75));
    sky.addColorStop(0.62, lerpColor(l.sky[1], '#f97316', sunset * 0.8));
    sky.addColorStop(1, lerpColor('#fef3c7', '#7c2d12', sunset * 0.55));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // Light warms as the bicycle nears the castle.
    var clock = now();
    var sunX = w * .78, sunY = 147 + sunset * 430;
    var glow = ctx.createRadialGradient(sunX, sunY, 22, sunX, sunY, 208);
    glow.addColorStop(0, '#fff4ca'); glow.addColorStop(.22, '#ffdb9460'); glow.addColorStop(1, '#ffdb9400');
    ctx.fillStyle = glow; ctx.fillRect(sunX - 208, sunY - 208, 416, 416);
    ctx.fillStyle = lerpColor('#fffbd5', '#ffd58c', sunset);
    ctx.beginPath(); ctx.arc(sunX, sunY, 43, 0, Math.PI * 2); ctx.fill();

    for (var cloud = 0; cloud < 4; cloud++) {
      var cloudX = ((cloud * 305 - state.scroll * .07 + 200) % (w + 220) + w + 220) % (w + 220) - 110;
      var cloudY = 112 + (cloud * 53) % 117;
      ctx.fillStyle = sunset > .5 ? '#ffe3b866' : '#ffffff81';
      ctx.beginPath();
      ctx.ellipse(cloudX, cloudY, 91, 13, 0, 0, Math.PI * 2);
      ctx.ellipse(cloudX - 5, cloudY - 11, 53, 18, .14, 0, Math.PI * 2);
      ctx.fill();
    }
    for (var bird = 0; bird < 5; bird++) {
      var birdX = ((clock / 39 + bird * 27) % (w + 140)) - 65;
      var birdY = 254 + bird * 6;
      var wing = Math.sin(clock / 135 + bird * .7) * 9;
      ctx.strokeStyle = '#3f527488';
      ctx.lineWidth = 2.7;
      ctx.beginPath();
      ctx.moveTo(birdX - 10, birdY + wing);
      ctx.quadraticCurveTo(birdX - 5, birdY - 4, birdX, birdY + 2);
      ctx.quadraticCurveTo(birdX + 5, birdY - 4, birdX + 10, birdY + wing);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    // far + near land layers (parallax scroll)
    function hills(baseY, amp, color, speed, seedOff) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (var x = 0; x <= w; x += 24) {
        var y = baseY + Math.sin((x + state.scroll * speed + seedOff) / 190) * amp +
          Math.sin((x + state.scroll * speed) / 71) * amp * 0.35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
    hills(598, 89, lerpColor(l.far, l.sky[1], .47), .13, 180);
    hills(694, 45, l.far, .35, 400);
    paintCastle(w * .73, 705, .48 + prog * 1.16, sunset, clock);
    if (l.id === 'cliffs') { // sea band
      ctx.fillStyle = 'rgba(14,165,233,.75)';
      ctx.fillRect(0, 690, w, 130);
      ctx.font = '52px system-ui';
      ctx.fillText('⛵', 180 + (state.scroll / 9) % 640, 770);
      ctx.fillText('🌊', 700, 800);
    }
    if (l.id === 'islands') { // floating isles
      ctx.font = '84px system-ui';
      for (var ii = 0; ii < 3; ii++) {
        var ix = ((ii * 380 - state.scroll * 0.5) % (w + 240) + w + 240) % (w + 240) - 120;
        ctx.fillText('🏝️', ix, 430 + ii * 90 + Math.sin(now() / 900 + ii) * 12);
      }
    }
    hills(800, 44, l.near, 0.8, 0);
    // path
    ctx.fillStyle = l.path;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 918);
    ctx.quadraticCurveTo(w / 2, 862, w, 918);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,72,20,.5)';
    ctx.lineWidth = 6;
    ctx.setLineDash([36, 30]);
    ctx.lineDashOffset = -state.scroll * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 968);
    ctx.quadraticCurveTo(w / 2, 912, w, 968);
    ctx.stroke();
    ctx.setLineDash([]);
    // land decorations drifting past
    ctx.font = '66px system-ui';
    for (var di = 0; di < 5; di++) {
      var dx = ((di * 270 - state.scroll * 1.6) % (w + 220) + w + 220) % (w + 220) - 110;
      ctx.fillText(l.deco[di % l.deco.length], dx, 880 + (di % 2) * 60);
    }
    // follower lanterns along the path
    ctx.font = '46px system-ui';
    state.lanterns.slice(-8).forEach(function (name, i) {
      var lx = 70 + i * 122;
      ctx.fillText('🏮', lx, 1018 + Math.sin(now() / 600 + i) * 5);
    });
    if (state.phase === 'rest') {
      // campfire scene
      ctx.font = '210px system-ui';
      ctx.fillText('⛺', w / 2 - 250, 700);
      ctx.font = '170px system-ui';
      ctx.fillText('🔥', w / 2 + 90, 720 + Math.sin(now() / 180) * 6);
      ctx.font = '120px system-ui';
      ctx.fillText('🚴', w / 2 + 300, 740);
      ctx.font = '64px system-ui';
      ctx.fillText('🌙', 150, 190);
      ctx.fillText('⭐', 330, 150); ctx.fillText('⭐', 760, 170); ctx.fillText('⭐', 900, 260);
      if (!state.seats.length) {
        ctx.font = '900 40px system-ui';
        ctx.fillStyle = '#fff';
        ctx.fillText('waiting for friends…', w / 2, 880);
      }
    } else {
      // rider (+ balloon / dragon / shield / tailwind streaks)
      var flying = state.activeEffect && state.phase === 'ride';
      var riderX = w / 2 - 40;
      var riderY = flying ? 470 + Math.sin(now() / 500) * 22
        : 905 + Math.sin(now() / 160) * (state.speed > 1 ? 5 : 1.5);
      if (state.tailwindLeftMs > 0 && state.phase === 'ride') {
        ctx.font = '72px system-ui';
        ctx.fillText('💨', riderX - 210, riderY - 30);
        ctx.fillText('💨', riderX - 300, riderY + 26);
      }
      if (flying && state.activeEffect.kind === 'balloon') {
        ctx.font = '230px system-ui';
        ctx.fillText('🎈', riderX, riderY - 190);
        ctx.strokeStyle = 'rgba(120,72,20,.8)'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(riderX - 34, riderY - 96); ctx.lineTo(riderX - 16, riderY - 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(riderX + 34, riderY - 96); ctx.lineTo(riderX + 16, riderY - 8); ctx.stroke();
      }
      if (flying && state.activeEffect.kind === 'dragon') {
        ctx.font = '250px system-ui';
        ctx.fillText('🐉', riderX + 60, riderY - 130 + Math.sin(now() / 340) * 16);
      }
      ctx.font = '185px system-ui';
      ctx.fillText('🚴', riderX, riderY);
      if (state.shieldLeftMs > 0) {
        ctx.strokeStyle = 'rgba(125,211,252,.9)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(riderX, riderY - 70, 138, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = '58px system-ui';
        ctx.fillText('🛡️', riderX + 128, riderY - 168);
      }
      if (state.gustLeftMs > 0) {
        ctx.font = '80px system-ui';
        ctx.fillText('🌬️', riderX + 270, riderY - 120);
      }
    }
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ render / tick
  function render() {
    var l = land();
    $('cr-land').textContent = l.emoji + ' ' + l.name;
    $('cr-castles').textContent = state.castlesReached;
    $('cr-distance').textContent = TikLive.fmtNum(Math.round(state.totalDistance)) + ' m';
    $('cr-speed').textContent = state.phase === 'ride'
      ? Math.round(state.speed) + ' m/s'
      : (state.phase === 'arrival' ? '🏰 arrived' : '🏕️ rest');
    var total = SETTINGS.landDistance * SETTINGS.lands.length;
    var done = state.landIndex * SETTINGS.landDistance + state.distanceInLand;
    progressBar.set(Math.round(done), total);
    progressBar.setValueText(Math.round(runProgress() * 100) + '% · land ' +
      (state.landIndex + 1) + ' of ' + SETTINGS.lands.length);
    sceneryBar.set(Math.round(state.scenery), SETTINGS.sceneryGoal);
    sceneryBar.setValueText(Math.round(state.scenery) + ' / ' + SETTINGS.sceneryGoal +
      ' · ' + state.sceneryBlooms + ' blooms');
    helpersBoard.render(boardRows());
    var lw = $('cr-lanterns');
    lw.innerHTML = state.lanterns.length
      ? state.lanterns.slice(-5).map(function (n) {
          return '<div class="cr-lantern-row">🏮 ' + TikLive.escapeHtml(n) + '</div>';
        }).join('')
      : '<div class="tl-lb-empty">Follow to light one</div>';
  }
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dtMs = Math.min(250, t - lastTick);
    var dt = dtMs / 1000;
    lastTick = t;
    // gift queue pacing (any phase; effects themselves ride-gated)
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.giftGapMs;
      applyGift(state.giftQueue.shift());
    }
    if (state.phase === 'arrival') {
      state.speed = 0;
      if (t >= state.ceremonyEndsAt) newRun();
    } else if (state.phase === 'rest') {
      state.speed = 0;
      if (t >= state.restEndsAt) endRest();
    } else { // ride
      startNextEffect();
      // effect timers tick only while riding (pause at the campfire)
      if (state.tailwindLeftMs > 0) state.tailwindLeftMs -= dtMs;
      if (state.shieldLeftMs > 0) state.shieldLeftMs -= dtMs;
      if (state.activeEffect) {
        state.activeEffect.leftMs -= dtMs;
        if (state.activeEffect.leftMs <= 0) {
          feed.push({ text: (state.activeEffect.kind === 'dragon' ? '🐉' : '🎈') +
            ' flight over — back to the road' });
          state.activeEffect = null;
          startNextEffect();
        }
      }
      // gusts: visual in calm mode; slowdown (shield-blockable) otherwise
      if (t >= state.nextGustAt) {
        state.nextGustAt = t + SETTINGS.gustIntervalMs;
        state.gustLeftMs = SETTINGS.gustMs;
        if (!SETTINGS.calmMode) {
          if (state.shieldLeftMs > 0) {
            state.shieldLeftMs = 0;
            setStatus('🌬️ A gust! ' + (state.shieldBy || 'The') +
              ' shield blocked the slowdown.');
            feed.push({ text: '🛡️ shield blocked a gust' });
            TikLive.audio.chaChing();
          } else {
            setStatus('🌬️ A headwind gust slows the rider…');
            feed.push({ text: '🌬️ gust slowdown' });
          }
        } else {
          feed.push({ text: '🌬️ a soft breeze rolls by' });
        }
      }
      if (state.gustLeftMs > 0) state.gustLeftMs -= dtMs;
      var speed = 0;
      if (SETTINGS.autopilot || state.pedalHeld) speed = SETTINGS.baseSpeed;
      if (state.pedalHeld) speed += SETTINGS.pedalBoost;
      if (state.tailwindLeftMs > 0 && speed > 0) speed += SETTINGS.tailwindBoost;
      if (state.activeEffect && speed > 0) {
        speed *= state.activeEffect.kind === 'dragon'
          ? SETTINGS.dragonSpeedFactor : SETTINGS.balloonSpeedFactor;
      }
      if (!SETTINGS.calmMode && state.gustLeftMs > 0 && state.shieldLeftMs <= 0) {
        speed *= SETTINGS.gustSlowFactor;
      }
      state.speed = Math.min(SETTINGS.speedCap, speed);
      var moved = state.speed * dt;
      state.distanceInLand += moved;
      state.totalDistance += moved;
      state.scroll += moved * 9;
      if (state.distanceInLand >= SETTINGS.landDistance) {
        if (state.landIndex >= SETTINGS.lands.length - 1) {
          state.distanceInLand = SETTINGS.landDistance;
          arrive();
        } else {
          startRest();
        }
      }
    }
    draw();
    render();
  }, 66);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      castlesReached: state.castlesReached,
      totalDistance: Math.round(state.totalDistance),
      runNumber: state.runNumber,
      landIndex: state.landIndex,
      distanceInLand: Math.round(state.distanceInLand),
      lanterns: state.lanterns,
      helpers: state.helpers,
      sceneryBlooms: state.sceneryBlooms
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved) {
    state.castlesReached = saved.castlesReached || 0;
    state.totalDistance = saved.totalDistance || 0;
    state.runNumber = saved.runNumber || 1;
    state.lanterns = saved.lanterns || [];
    state.helpers = saved.helpers || {};
    state.sceneryBlooms = saved.sceneryBlooms || 0;
    state.landIndex = Math.min(SETTINGS.lands.length - 1, saved.landIndex || 0);
    enterLand();
    state.distanceInLand = Math.min(SETTINGS.landDistance - 1, saved.distanceInLand || 0);
    setStatus('🚴 Welcome back — resuming in ' + land().name + ', castle ahead.');
  } else {
    enterLand();
  }
  render();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      state = freshState();
      store.clear();
      $('cr-seats').innerHTML = '';
      $('cr-ceremony').classList.add('hidden');
      enterLand();
      render();
    },
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        runNumber: state.runNumber,
        land: land().id,
        landIndex: state.landIndex,
        distanceInLand: Math.round(state.distanceInLand * 10) / 10,
        runProgressPct: Math.round(runProgress() * 100),
        speed: Math.round(state.speed),
        activeEffect: state.activeEffect ? state.activeEffect.kind : null,
        effectQueue: state.effectQueue.length,
        giftQueue: state.giftQueue.length,
        shieldActive: state.shieldLeftMs > 0,
        seats: state.seats.length,
        lanterns: state.lanterns.length,
        scenery: Math.round(state.scenery),
        sceneryBlooms: state.sceneryBlooms,
        castlesReached: state.castlesReached,
        totalDistance: Math.round(state.totalDistance),
        outcome: state.outcome,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
