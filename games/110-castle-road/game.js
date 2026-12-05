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
  // Detailed canvas art (presentation only): a pedalling rider with
  // face/helmet/scarf, four painted lands with layered depth, a drawn
  // castle, balloon, sky dragon, campfire and ambient particles.
  function hash2(x, y) {
    var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ell(x, y, rx, ry, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); ctx.fill();
  }
  function circ(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function limb(x1, y1, x2, y2, w, color) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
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
    var stone = lerpColor('#b8cdd6', '#c98a8a', sunset);
    var shade = lerpColor('#7d99a8', '#7a5f78', sunset);
    var roof = lerpColor('#31597a', '#5b2a4a', sunset);
    var roofHi = lerpColor('#4a7ca5', '#8a3b5e', sunset);
    // moat + bridge + steps
    ctx.fillStyle = lerpColor('#38bdf8', '#7c3aed', sunset * 0.6);
    ell(0, 14, 168, 24);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ell(-60 + Math.sin(clock / 700) * 8, 10, 34, 5); ell(66, 18, 26, 4);
    ctx.fillStyle = '#8a5a33'; rr(-26, -6, 52, 26, 4); ctx.fill();
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 3;
    for (var pl = 0; pl < 4; pl++) { ctx.beginPath(); ctx.moveTo(-26, 1 + pl * 6); ctx.lineTo(26, 1 + pl * 6); ctx.stroke(); }
    // curtain wall with battlements + stone courses
    ctx.fillStyle = shade; rr(-128, -108, 256, 112, 6); ctx.fill();
    ctx.fillStyle = stone; rr(-128, -108, 256, 20, 6); ctx.fill();
    for (var bt = 0; bt < 9; bt++) { ctx.fillStyle = stone; ctx.fillRect(-124 + bt * 29, -126, 17, 20); }
    ctx.strokeStyle = 'rgba(51,65,85,.28)'; ctx.lineWidth = 2;
    for (var course = 0; course < 4; course++) {
      ctx.beginPath(); ctx.moveTo(-124, -78 + course * 24); ctx.lineTo(124, -78 + course * 24); ctx.stroke();
      for (var joint = 0; joint < 6; joint++) {
        var jx = -104 + joint * 42 + (course % 2) * 20;
        ctx.beginPath(); ctx.moveTo(jx, -78 + course * 24); ctx.lineTo(jx, -56 + course * 24); ctx.stroke();
      }
    }
    // keep
    ctx.fillStyle = stone; rr(-84, -168, 168, 168, 8); ctx.fill();
    ctx.fillStyle = shade; rr(48, -168, 36, 168, 8); ctx.fill();
    for (var kb = 0; kb < 6; kb++) { ctx.fillStyle = stone; ctx.fillRect(-80 + kb * 28, -186, 16, 20); }
    ctx.strokeStyle = 'rgba(51,65,85,.25)';
    for (var kc = 0; kc < 5; kc++) { ctx.beginPath(); ctx.moveTo(-80, -132 + kc * 30); ctx.lineTo(80, -132 + kc * 30); ctx.stroke(); }
    // towers with conical roofs, finials, glowing windows
    [-108, -53, 25, 101].forEach(function (tx, i) {
      var top = i === 1 ? -216 : i === 2 ? -198 : -158;
      ctx.fillStyle = stone; rr(tx - 24, top, 48, -top + 4, 5); ctx.fill();
      ctx.fillStyle = shade; rr(tx + 10, top, 14, -top + 4, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(51,65,85,.25)'; ctx.lineWidth = 2;
      for (var tc = 1; tc < 5; tc++) {
        if (top + tc * 36 < -8) { ctx.beginPath(); ctx.moveTo(tx - 22, top + tc * 36); ctx.lineTo(tx + 22, top + tc * 36); ctx.stroke(); }
      }
      var rg = ctx.createLinearGradient(tx - 32, top, tx + 32, top);
      rg.addColorStop(0, roofHi); rg.addColorStop(0.55, roof); rg.addColorStop(1, roof);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(tx - 34, top + 4);
      ctx.quadraticCurveTo(tx - 6, top - 34, tx + 3, top - 58);
      ctx.quadraticCurveTo(tx + 12, top - 32, tx + 33, top + 4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fde047'; circ(tx + 3, top - 60, 5);
      for (var wy = top + 30; wy < -24; wy += 40) {
        var glowW = 0.65 + sunset * 0.35 + Math.sin(clock / 900 + tx + wy) * 0.08;
        ctx.fillStyle = 'rgba(253,224,71,' + glowW.toFixed(2) + ')';
        ctx.beginPath(); ctx.roundRect(tx - 8, wy, 13, 22, [7, 7, 2, 2]); ctx.fill();
        ctx.strokeStyle = 'rgba(51,65,85,.7)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.roundRect(tx - 8, wy, 13, 22, [7, 7, 2, 2]); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(tx - 1.5, wy); ctx.lineTo(tx - 1.5, wy + 22); ctx.stroke();
      }
    });
    // banners flanking the gate
    [-62, 62].forEach(function (bx3, bi) {
      var sway = Math.sin(clock / 520 + bi * 2) * 4;
      ctx.fillStyle = bi ? '#7c3aed' : '#db2777';
      ctx.beginPath();
      ctx.moveTo(bx3 - 13, -118); ctx.lineTo(bx3 + 13, -118);
      ctx.lineTo(bx3 + 13 + sway, -58); ctx.lineTo(bx3 + sway, -70); ctx.lineTo(bx3 - 13 + sway, -58);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fde047'; circ(bx3 + sway * 0.5, -94, 8);
      ctx.fillStyle = bi ? '#7c3aed' : '#db2777'; circ(bx3 + sway * 0.5, -94, 4);
    });
    // gate: arch, doors, lanterns, vines
    ctx.fillStyle = '#334155';
    ctx.beginPath(); ctx.roundRect(-27, -62, 54, 66, [27, 27, 0, 0]); ctx.fill();
    ctx.fillStyle = '#6b4423';
    ctx.beginPath(); ctx.roundRect(-22, -56, 20, 60, [18, 4, 0, 0]); ctx.fill();
    ctx.beginPath(); ctx.roundRect(2, -56, 20, 60, [4, 18, 0, 0]); ctx.fill();
    ctx.strokeStyle = '#4a2f18'; ctx.lineWidth = 2.4;
    [-14, -6, 8, 16].forEach(function (dx) { ctx.beginPath(); ctx.moveTo(dx, -50); ctx.lineTo(dx, 2); ctx.stroke(); });
    ctx.fillStyle = '#facc15'; circ(-5, -26, 3.6); circ(5, -26, 3.6);
    [-40, 40].forEach(function (lx2) {
      var flick = 0.75 + Math.sin(clock / 160 + lx2) * 0.2;
      var lg = ctx.createRadialGradient(lx2, -52, 2, lx2, -52, 30);
      lg.addColorStop(0, 'rgba(253,224,71,' + flick.toFixed(2) + ')'); lg.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = lg; circ(lx2, -52, 30);
      ctx.fillStyle = '#1e293b'; rr(lx2 - 7, -62, 14, 20, 3); ctx.fill();
      ctx.fillStyle = '#fde68a'; rr(lx2 - 4, -58, 8, 12, 2); ctx.fill();
    });
    ctx.strokeStyle = '#15803d'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-122, 0); ctx.quadraticCurveTo(-112, -52, -96, -84); ctx.stroke();
    ctx.fillStyle = '#22c55e';
    [[-118, -26], [-108, -52], [-98, -78], [118, -34], [110, -62]].forEach(function (lf) {
      ell(lf[0], lf[1], 10, 6, 0.6);
    });
    ctx.strokeStyle = '#15803d';
    ctx.beginPath(); ctx.moveTo(122, 0); ctx.quadraticCurveTo(114, -40, 104, -70); ctx.stroke();
    // royal flag on the tallest tower
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-50, -274); ctx.lineTo(-50, -318); ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(-50, -318);
    ctx.quadraticCurveTo(-28, -326 + Math.sin(clock / 230) * 5, -6, -316);
    ctx.quadraticCurveTo(-28, -308 + Math.sin(clock / 230 + 1) * 5, -50, -300);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7cc'; circ(-34, -309, 5);
    ctx.restore();
  }

  // Rider + bicycle. (x, groundY) = midpoint between the wheels.
  function drawRiderBike(x, groundY, s, t, opts) {
    opts = opts || {};
    var phase = opts.phase || 0;
    var bob = opts.flying ? Math.sin(t / 480) * 5 : Math.abs(Math.sin(phase)) * 4;
    ctx.save();
    ctx.translate(x, groundY - bob * s);
    ctx.scale(s, s);
    if (!opts.flying) {
      ctx.fillStyle = 'rgba(60,40,20,.28)'; ell(0, 8, 128, 15);
    }
    var rearX = -82, frontX = 84, wheelY = -54, wheelR = 54;
    var crankX = -2, crankY = -62;
    var seatX = -30, seatY = -148, barX = 58, barY = -156;
    // wheels: tyre, rim, spinning spokes, hub, mudguard
    [rearX, frontX].forEach(function (wx) {
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 11;
      ctx.beginPath(); ctx.arc(wx, wheelY, wheelR, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(wx, wheelY, wheelR - 8, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(148,163,184,.9)'; ctx.lineWidth = 2.6;
      for (var sp = 0; sp < 6; sp++) {
        var a = phase * 1.6 + sp * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(a) * (wheelR - 10), wheelY - Math.sin(a) * (wheelR - 10));
        ctx.lineTo(wx + Math.cos(a) * (wheelR - 10), wheelY + Math.sin(a) * (wheelR - 10));
        ctx.stroke();
      }
      ctx.fillStyle = '#f59e0b'; circ(wx, wheelY, 8);
      ctx.fillStyle = '#fff7cc'; circ(wx - 2, wheelY - 2, 3);
    });
    ctx.strokeStyle = '#0e7490'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(rearX, wheelY, wheelR + 7, Math.PI * 1.05, Math.PI * 1.72); ctx.stroke();
    ctx.beginPath(); ctx.arc(frontX, wheelY, wheelR + 7, Math.PI * 1.18, Math.PI * 1.95); ctx.stroke();
    // frame (teal, highlighted)
    ctx.strokeStyle = '#0891b2'; ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(rearX, wheelY); ctx.lineTo(seatX, seatY);
    ctx.lineTo(barX - 8, barY + 8); ctx.lineTo(crankX, crankY);
    ctx.lineTo(seatX, seatY);
    ctx.moveTo(crankX, crankY); ctx.lineTo(rearX, wheelY);
    ctx.moveTo(barX - 8, barY + 8); ctx.lineTo(frontX, wheelY);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(165,243,252,.85)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(seatX + 4, seatY - 4); ctx.lineTo(barX - 14, barY + 4); ctx.stroke();
    // saddle, seat post, handlebar, bell, basket with flowers
    limb(seatX, seatY, seatX - 2, seatY - 14, 7, '#475569');
    ctx.fillStyle = '#6b4423'; ell(seatX - 4, seatY - 17, 27, 9, -0.08);
    limb(barX - 8, barY + 8, barX, barY - 12, 7, '#475569');
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(barX - 16, barY - 14);
    ctx.quadraticCurveTo(barX + 6, barY - 24, barX + 20, barY - 10); ctx.stroke();
    ctx.fillStyle = '#facc15'; circ(barX + 2, barY - 22, 7);
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.moveTo(barX + 16, barY - 4); ctx.lineTo(barX + 62, barY - 4);
    ctx.lineTo(barX + 55, barY + 34); ctx.lineTo(barX + 23, barY + 34); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
    for (var weave = 0; weave < 3; weave++) {
      ctx.beginPath(); ctx.moveTo(barX + 19 + weave * 3, barY + 6 + weave * 10);
      ctx.lineTo(barX + 59 - weave * 3, barY + 6 + weave * 10); ctx.stroke();
    }
    var flowerCols = ['#ec4899', '#f59e0b', '#a855f7', '#ef4444', '#facc15'];
    for (var fl = 0; fl < 5; fl++) {
      var fx3 = barX + 24 + fl * 9, fy3 = barY - 12 - (fl % 2) * 8 + Math.sin(t / 300 + fl) * 2;
      ctx.fillStyle = flowerCols[fl];
      for (var pet = 0; pet < 5; pet++) {
        var pa = pet / 5 * Math.PI * 2;
        circ(fx3 + Math.cos(pa) * 6, fy3 + Math.sin(pa) * 6, 5);
      }
      ctx.fillStyle = '#fff7cc'; circ(fx3, fy3, 4);
    }
    // pedals + chainring
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(crankX, crankY, 17, 0, Math.PI * 2); ctx.stroke();
    var p1x = crankX + Math.cos(phase) * 27, p1y = crankY + Math.sin(phase) * 27;
    var p2x = crankX - Math.cos(phase) * 27, p2y = crankY - Math.sin(phase) * 27;
    limb(crankX, crankY, p1x, p1y, 6, '#334155');
    limb(crankX, crankY, p2x, p2y, 6, '#334155');
    if (opts.bikeOnly) { ctx.restore(); return; }
    // ---- rider ----
    var hipX = seatX + 2, hipY = seatY - 34;
    var shoX = 26, shoY = -232 + Math.sin(phase * 2) * 2;
    var headX = 48, headY = -278 + Math.sin(phase * 2) * 2;
    // scarf streaming behind (longer with tailwind)
    var scarfLen = opts.scarf ? 118 : 74;
    ctx.fillStyle = '#db2777';
    ctx.beginPath();
    ctx.moveTo(headX - 16, headY + 26);
    for (var sc = 1; sc <= 4; sc++) {
      ctx.lineTo(headX - 16 - scarfLen * sc / 4,
        headY + 26 + Math.sin(t / 190 - sc * 1.15) * (7 + sc * 3) + sc * 5);
    }
    for (var sc2 = 4; sc2 >= 0; sc2--) {
      ctx.lineTo(headX - 16 - scarfLen * sc2 / 4,
        headY + 44 + Math.sin(t / 190 - sc2 * 1.15) * (7 + sc2 * 3) + sc2 * 5);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f9a8d4';
    for (var fr = 0; fr < 4; fr++) ctx.fillRect(headX - 20 - scarfLen, headY + 30 + fr * 6 + Math.sin(t / 190 - 4.6) * 15, 12, 3.4);
    // far leg (darker) then near leg, pedalling
    function leg(pedalX, pedalY, trouser, shoe) {
      var kneeX = (hipX + pedalX) / 2 + 26, kneeY = (hipY + pedalY) / 2 - 8;
      limb(hipX, hipY, kneeX, kneeY, 21, trouser);
      limb(kneeX, kneeY, pedalX, pedalY - 4, 16, trouser);
      ctx.fillStyle = shoe; ell(pedalX + 7, pedalY - 3, 17, 8, 0.06);
      ctx.fillStyle = '#fff'; ell(pedalX + 7, pedalY + 3, 17, 4, 0.06);
    }
    leg(p2x, p2y, '#3730a3', '#7c2d12');
    // backpack
    ctx.fillStyle = '#f59e0b'; rr(shoX - 52, shoY - 6, 40, 62, 14); ctx.fill();
    ctx.fillStyle = '#d97706'; rr(shoX - 52, shoY - 6, 40, 20, 10); ctx.fill();
    ctx.fillStyle = '#fef3c7'; rr(shoX - 44, shoY + 26, 24, 20, 6); ctx.fill();
    ctx.fillStyle = '#db2777'; circ(shoX - 32, shoY + 36, 6);
    // torso jacket leaning to the bars
    ctx.fillStyle = '#0d9488';
    ctx.beginPath();
    ctx.moveTo(hipX - 24, hipY + 16);
    ctx.quadraticCurveTo(shoX - 34, shoY + 16, shoX - 14, shoY - 8);
    ctx.lineTo(shoX + 24, shoY - 4);
    ctx.quadraticCurveTo(shoX + 30, shoY + 42, hipX + 26, hipY + 18);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fde047'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(shoX + 8, shoY - 4); ctx.quadraticCurveTo(shoX + 16, shoY + 40, hipX + 12, hipY + 16); ctx.stroke();
    ctx.fillStyle = '#115e59'; rr(hipX - 26, hipY + 8, 56, 15, 7); ctx.fill(); // jacket hem
    leg(p1x, p1y, '#4f46e5', '#b45309');
    // arms: to bars, or raised in celebration
    if (opts.armsUp) {
      var wob = Math.sin(t / 150) * 12;
      limb(shoX + 12, shoY + 8, shoX + 58, shoY - 58 + wob, 17, '#0d9488');
      limb(shoX - 8, shoY + 10, shoX - 44, shoY - 62 - wob, 17, '#0f766e');
      ctx.fillStyle = '#f2c79b';
      circ(shoX + 62, shoY - 64 + wob, 11); circ(shoX - 48, shoY - 68 - wob, 11);
    } else {
      limb(shoX + 14, shoY + 10, barX + 14, barY - 12, 17, '#0d9488');
      limb(shoX + 2, shoY + 18, barX - 8, barY - 14, 15, '#0f766e');
      ctx.fillStyle = '#f2c79b';
      circ(barX + 16, barY - 12, 10); circ(barX - 10, barY - 14, 9);
    }
    // neck, head, hair, face
    ctx.fillStyle = '#f2c79b'; ctx.fillRect(headX - 9, headY + 24, 18, 20);
    circ(headX - 31, headY + 3, 8); circ(headX + 31, headY + 3, 8);
    circ(headX, headY, 32);
    ctx.fillStyle = '#5b3a1e'; // hair flowing under helmet
    ctx.beginPath(); ctx.arc(headX - 8, headY + 6, 30, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
    ell(headX - 34, headY + 34 + Math.sin(t / 260) * 3, 11, 24, 0.35);
    // helmet with vents + strap
    var helmG = ctx.createLinearGradient(headX - 36, headY - 36, headX + 36, headY);
    helmG.addColorStop(0, '#fda4af'); helmG.addColorStop(0.5, '#e11d48'); helmG.addColorStop(1, '#9f1239');
    ctx.fillStyle = helmG;
    ctx.beginPath(); ctx.arc(headX, headY - 7, 35, Math.PI * 0.98, Math.PI * 2.02); ctx.fill();
    rr(headX - 40, headY - 15, 82, 11, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ell(headX - 14, headY - 30, 15, 6, -0.35);
    ctx.fillStyle = '#881337';
    [-20, -4, 12].forEach(function (vx) { ell(headX + vx, headY - 24, 5, 10, 0.25); });
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(headX - 26, headY - 6); ctx.lineTo(headX - 4, headY + 30); ctx.stroke();
    // face: blink, brows, nose, cheeks, smile (open when celebrating)
    var blink = (t % 3300) < 125;
    ctx.fillStyle = '#26221f';
    if (blink) { ctx.fillRect(headX - 4, headY + 2, 11, 3.4); ctx.fillRect(headX + 15, headY + 2, 11, 3.4); }
    else {
      circ(headX + 2, headY + 3, 4); circ(headX + 21, headY + 3, 4);
      ctx.fillStyle = '#fff'; circ(headX + 1, headY + 1.6, 1.5); circ(headX + 20, headY + 1.6, 1.5);
    }
    ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 3.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(headX - 5, headY - 7); ctx.lineTo(headX + 8, headY - 9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(headX + 14, headY - 9); ctx.lineTo(headX + 27, headY - 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(160,100,60,.7)'; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(headX + 13, headY + 6); ctx.lineTo(headX + 10, headY + 13); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(headX - 8, headY + 14, 7, 4.6); ell(headX + 27, headY + 14, 6, 4.2);
    if (opts.armsUp) {
      ctx.fillStyle = '#7c2d12'; ell(headX + 12, headY + 21, 9, 11);
      ctx.fillStyle = '#fff'; rr(headX + 4, headY + 12, 16, 6, 3); ctx.fill();
      ctx.fillStyle = '#f472b6'; ell(headX + 12, headY + 27, 6, 4);
    } else {
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3.8;
      ctx.beginPath(); ctx.arc(headX + 11, headY + 14, 10, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    }
    ctx.restore();
  }

  function drawBalloon(x, y, t) {
    var sway = Math.sin(t / 900) * 8;
    ctx.save(); ctx.translate(x + sway, y);
    // envelope: striped panels
    var cols = ['#e11d48', '#f59e0b', '#fde047', '#22c55e', '#0ea5e9', '#8b5cf6', '#ec4899'];
    for (var p = 0; p < 7; p++) {
      var a0 = Math.PI * (0.5 + p / 7), a1 = Math.PI * (0.5 + (p + 1) / 7);
      ctx.fillStyle = cols[p];
      ctx.beginPath();
      ctx.moveTo(0, -238);
      ctx.quadraticCurveTo(Math.cos(a0) * 168, -238 + (Math.sin(a0) + 1) * 118, Math.cos(a0) * 62, -18);
      ctx.lineTo(Math.cos(a1) * 62, -18);
      ctx.quadraticCurveTo(Math.cos(a1) * 168, -238 + (Math.sin(a1) + 1) * 118, 0, -238);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ell(-58, -178, 34, 62, 0.4);
    ctx.fillStyle = '#7c2d12'; rr(-64, -26, 128, 18, 7); ctx.fill();
    // burner flame
    var flame = 16 + Math.sin(t / 90) * 6;
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.moveTo(-13, 34); ctx.quadraticCurveTo(0, 34 - flame * 2, 13, 34); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.moveTo(-7, 34); ctx.quadraticCurveTo(0, 34 - flame * 1.25, 7, 34); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#334155'; rr(-16, 30, 32, 18, 4); ctx.fill();
    // ropes + woven basket + sandbags
    ctx.strokeStyle = 'rgba(90,60,30,.9)'; ctx.lineWidth = 4.4;
    [[-58, -44], [-20, -50], [20, -50], [58, -44]].forEach(function (rp) {
      ctx.beginPath(); ctx.moveTo(rp[0], -12); ctx.lineTo(rp[1], 96); ctx.stroke();
    });
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.moveTo(-56, 92); ctx.lineTo(56, 92); ctx.lineTo(46, 168); ctx.lineTo(-46, 168); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3.4;
    for (var wv = 0; wv < 4; wv++) {
      ctx.beginPath(); ctx.moveTo(-54 + wv * 3, 108 + wv * 17); ctx.lineTo(54 - wv * 3, 108 + wv * 17); ctx.stroke();
    }
    for (var wv2 = -2; wv2 <= 2; wv2++) {
      ctx.beginPath(); ctx.moveTo(wv2 * 22, 94); ctx.lineTo(wv2 * 18, 166); ctx.stroke();
    }
    ctx.fillStyle = '#78350f'; rr(-60, 84, 120, 15, 6); ctx.fill();
    ctx.fillStyle = '#a16207';
    ell(-66, 128, 15, 21, 0.2); ell(66, 128, 15, 21, -0.2);
    ctx.restore();
    return sway;
  }

  function drawDragon(x, y, t) {
    var flap = Math.sin(t / 210) * 0.55;
    var bob = Math.sin(t / 620) * 12;
    ctx.save(); ctx.translate(x, y + bob);
    // tail with spade tip, curling behind
    ctx.strokeStyle = '#059669'; ctx.lineWidth = 34; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-120, 26);
    ctx.quadraticCurveTo(-240, 66 + Math.sin(t / 500) * 16, -322, 6 + Math.sin(t / 430) * 22);
    ctx.stroke();
    ctx.fillStyle = '#047857';
    ctx.beginPath();
    var tipY = 6 + Math.sin(t / 430) * 22;
    ctx.moveTo(-322, tipY); ctx.lineTo(-366, tipY - 30); ctx.lineTo(-352, tipY + 4); ctx.lineTo(-366, tipY + 36);
    ctx.closePath(); ctx.fill();
    // far wing
    ctx.fillStyle = 'rgba(13,148,136,.75)';
    ctx.save(); ctx.translate(-6, -44); ctx.rotate(-0.5 - flap * 0.7);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.quadraticCurveTo(-96, -118, -196, -128);
    ctx.quadraticCurveTo(-140, -62, -150, -18);
    ctx.quadraticCurveTo(-92, -44, -70, 4);
    ctx.quadraticCurveTo(-34, -20, 0, 0);
    ctx.closePath(); ctx.fill(); ctx.restore();
    // body: arched back, cream belly with scale arcs
    var bodyG = ctx.createLinearGradient(0, -90, 0, 80);
    bodyG.addColorStop(0, '#34d399'); bodyG.addColorStop(0.6, '#059669'); bodyG.addColorStop(1, '#047857');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.moveTo(-150, 30);
    ctx.quadraticCurveTo(-130, -72, -10, -84);
    ctx.quadraticCurveTo(110, -92, 168, -34);
    ctx.quadraticCurveTo(196, 6, 150, 44);
    ctx.quadraticCurveTo(20, 84, -96, 66);
    ctx.quadraticCurveTo(-146, 58, -150, 30);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(-108, 52);
    ctx.quadraticCurveTo(10, 84, 132, 40);
    ctx.quadraticCurveTo(96, 8, 0, 12);
    ctx.quadraticCurveTo(-84, 14, -108, 52);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(180,130,60,.55)'; ctx.lineWidth = 3;
    for (var sc3 = 0; sc3 < 6; sc3++) {
      ctx.beginPath(); ctx.arc(-78 + sc3 * 38, 44 - Math.abs(sc3 - 2.5) * 5, 17, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    }
    // back spikes
    ctx.fillStyle = '#f59e0b';
    for (var spk = 0; spk < 6; spk++) {
      var sx3 = -118 + spk * 46, sy3 = -58 - Math.sin(spk / 5 * Math.PI) * 26;
      ctx.beginPath(); ctx.moveTo(sx3 - 13, sy3 + 12); ctx.lineTo(sx3 + 2, sy3 - 24); ctx.lineTo(sx3 + 15, sy3 + 12); ctx.closePath(); ctx.fill();
    }
    // legs with claws, paddling the air
    [[-88, 52], [96, 48]].forEach(function (lg, li) {
      var kick = Math.sin(t / 300 + li * 2.4) * 13;
      limb(lg[0], lg[1], lg[0] + 8 + kick, lg[1] + 52, 27, '#059669');
      ctx.fillStyle = '#047857'; ell(lg[0] + 16 + kick, lg[1] + 60, 24, 14, 0.2);
      ctx.fillStyle = '#fff7cc';
      for (var cl2 = 0; cl2 < 3; cl2++) {
        ctx.beginPath();
        ctx.moveTo(lg[0] + 30 + kick, lg[1] + 50 + cl2 * 10);
        ctx.lineTo(lg[0] + 48 + kick, lg[1] + 55 + cl2 * 10);
        ctx.lineTo(lg[0] + 30 + kick, lg[1] + 60 + cl2 * 10);
        ctx.closePath(); ctx.fill();
      }
    });
    // near wing, big and flapping
    ctx.save(); ctx.translate(16, -58); ctx.rotate(-0.28 - flap);
    var wingG = ctx.createLinearGradient(0, 0, -220, -150);
    wingG.addColorStop(0, '#2dd4bf'); wingG.addColorStop(1, '#0d9488');
    ctx.fillStyle = wingG;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-110, -148, -238, -164);
    ctx.quadraticCurveTo(-176, -84, -188, -26);
    ctx.quadraticCurveTo(-118, -58, -92, 6);
    ctx.quadraticCurveTo(-44, -26, 0, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(4,80,70,.55)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-110, -148, -238, -164); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-6, -4); ctx.quadraticCurveTo(-100, -70, -188, -26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4, -2); ctx.quadraticCurveTo(-52, -34, -92, 6); ctx.stroke();
    ctx.fillStyle = '#f59e0b'; circ(0, 0, 11);
    ctx.restore();
    // neck + head: horns, ears, eye, snout, teeth, smoke puffs
    ctx.strokeStyle = '#059669'; ctx.lineWidth = 62; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(138, -30); ctx.quadraticCurveTo(196, -78, 226, -118); ctx.stroke();
    ctx.save(); ctx.translate(238, -128); ctx.rotate(Math.sin(t / 700) * 0.06);
    ctx.fillStyle = '#10b981'; ell(0, 0, 56, 44, -0.1);
    ctx.fillStyle = '#34d399'; ell(38, 12, 38, 26, 0.08); // snout
    ctx.fillStyle = '#047857'; circ(62, 4, 5); circ(50, 16, 4); // nostrils
    ctx.fillStyle = '#fff';
    for (var th = 0; th < 3; th++) {
      ctx.beginPath(); ctx.moveTo(30 + th * 17, 30); ctx.lineTo(37 + th * 17, 46); ctx.lineTo(44 + th * 17, 30); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#065f46'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(34, 16, 30, 0.1 * Math.PI, 0.62 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#f472b6'; ell(56, 34, 15, 7, 0.3); // tongue tip
    // horns + ear fins
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath(); ctx.moveTo(-26, -34); ctx.quadraticCurveTo(-58, -72, -84, -76); ctx.quadraticCurveTo(-52, -44, -38, -22); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(2, -40); ctx.quadraticCurveTo(-14, -82, -38, -94); ctx.quadraticCurveTo(-16, -56, -12, -30); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2dd4bf';
    ctx.beginPath(); ctx.moveTo(-44, -6); ctx.lineTo(-86, -26); ctx.lineTo(-70, 8); ctx.lineTo(-88, 22); ctx.lineTo(-42, 24); ctx.closePath(); ctx.fill();
    // big friendly eye
    ctx.fillStyle = '#fff'; circ(8, -14, 17);
    ctx.fillStyle = '#1f2937'; circ(13, -14, 8.5);
    ctx.fillStyle = '#fff'; circ(10, -18, 3.4);
    ctx.strokeStyle = '#065f46'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -32); ctx.quadraticCurveTo(8, -40, 24, -31); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.6)'; ell(-16, 12, 11, 7);
    ctx.restore();
    // smoke rings from the nostrils
    for (var sm = 0; sm < 3; sm++) {
      var smAge = ((t / 1400) + sm / 3) % 1;
      ctx.strokeStyle = 'rgba(226,232,240,' + (0.75 * (1 - smAge)).toFixed(2) + ')';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(318 + smAge * 66, -116 - smAge * 44, 7 + smAge * 17, 0, Math.PI * 2);
      ctx.stroke();
    }
    // saddle blanket where the rider sits
    ctx.fillStyle = '#db2777'; rr(-58, -96, 108, 40, 12); ctx.fill();
    ctx.fillStyle = '#fde047';
    for (var dot = 0; dot < 4; dot++) circ(-36 + dot * 27, -76, 6);
    ctx.restore();
    return bob;
  }

  function drawTree(x, y, s, kind, t) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    if (kind === 'pine') {
      ctx.fillStyle = '#6b4423'; ctx.fillRect(-7, -34, 14, 36);
      var tiers = [[-64, -30, 128, 62], [-50, -84, 100, 58], [-36, -132, 72, 54]];
      tiers.forEach(function (tr, i) {
        ctx.fillStyle = ['#166534', '#15803d', '#16a34a'][i];
        ctx.beginPath();
        ctx.moveTo(tr[0], tr[1]); ctx.lineTo(0, tr[1] - tr[3]); ctx.lineTo(tr[0] + tr[2], tr[1]);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath();
        ctx.moveTo(-tr[2] * 0.22, tr[1] - tr[3] * 0.62); ctx.lineTo(0, tr[1] - tr[3]);
        ctx.lineTo(tr[2] * 0.22, tr[1] - tr[3] * 0.62);
        ctx.quadraticCurveTo(0, tr[1] - tr[3] * 0.44, -tr[2] * 0.22, tr[1] - tr[3] * 0.62);
        ctx.fill();
      });
      ctx.fillStyle = '#facc15'; circ(0, -192, 6);
    } else if (kind === 'palm') {
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(14, -70, 34, -128); ctx.stroke();
      for (var fr = 0; fr < 6; fr++) {
        var fa = -Math.PI * 0.95 + fr * 0.42 + Math.sin(t / 800 + fr) * 0.05;
        ctx.strokeStyle = fr % 2 ? '#16a34a' : '#22c55e'; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.moveTo(34, -128);
        ctx.quadraticCurveTo(34 + Math.cos(fa) * 62, -128 + Math.sin(fa) * 62 - 18,
          34 + Math.cos(fa) * 104, -128 + Math.sin(fa) * 104 + 26);
        ctx.stroke();
      }
      ctx.fillStyle = '#a16207'; circ(26, -118, 10); circ(44, -114, 9);
    } else { // round leafy tree with fruit
      ctx.fillStyle = '#6b4423';
      ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-5, -74); ctx.lineTo(7, -74); ctx.lineTo(12, 0); ctx.closePath(); ctx.fill();
      limb(-4, -58, -38, -96, 10, '#6b4423');
      limb(4, -62, 40, -100, 10, '#6b4423');
      var sway = Math.sin(t / 900 + x) * 3;
      ctx.fillStyle = '#15803d';
      circ(sway, -128, 56); circ(-46 + sway, -98, 40); circ(48 + sway, -100, 42);
      ctx.fillStyle = '#22c55e';
      circ(-18 + sway, -146, 38); circ(30 + sway, -138, 34);
      ctx.fillStyle = 'rgba(255,255,255,.28)'; circ(-26 + sway, -156, 18);
      ctx.fillStyle = '#ef4444';
      [[-34, -116], [12, -158], [44, -108], [-6, -96], [58, -132]].forEach(function (ap) {
        circ(ap[0] + sway, ap[1], 7);
        ctx.fillStyle = '#fca5a5'; circ(ap[0] - 2 + sway, ap[1] - 2, 2.4);
        ctx.fillStyle = '#ef4444';
      });
    }
    ctx.restore();
  }

  function drawCampfire(w, h, t) {
    var dusk = ctx.createLinearGradient(0, 0, 0, h);
    dusk.addColorStop(0, 'rgba(49,24,101,.42)'); dusk.addColorStop(0.7, 'rgba(124,45,18,.20)'); dusk.addColorStop(1, 'rgba(49,24,101,.30)');
    ctx.fillStyle = dusk; ctx.fillRect(0, 0, w, h);
    // stars + moon
    for (var st = 0; st < 42; st++) {
      var stx = hash2(st, 7) * w, sty = 70 + hash2(3, st) * 330;
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(t / 700 + st * 1.7));
      ctx.fillStyle = 'rgba(255,255,220,' + tw.toFixed(2) + ')';
      circ(stx, sty, 2 + hash2(st, 1) * 2.6);
    }
    var moonG = ctx.createRadialGradient(148, 176, 10, 148, 176, 92);
    moonG.addColorStop(0, 'rgba(254,249,195,.8)'); moonG.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = moonG; circ(148, 176, 92);
    ctx.fillStyle = '#fef9c3'; circ(148, 176, 40);
    ctx.fillStyle = 'rgba(217,199,140,.7)';
    circ(134, 164, 8); circ(160, 190, 6); circ(146, 196, 5);
    // string lights between two poles
    [[120, 470], [912, 470]].forEach(function (pole) {
      limb(pole[0], pole[1] + 330, pole[0], pole[1], 9, '#6b4423');
    });
    ctx.strokeStyle = 'rgba(60,40,20,.8)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(120, 474);
    ctx.quadraticCurveTo(w / 2, 586, 912, 474); ctx.stroke();
    var bulbCols = ['#f87171', '#fbbf24', '#4ade80', '#38bdf8', '#e879f9'];
    for (var blb = 0; blb < 13; blb++) {
      var bt2 = blb / 12;
      var bx4 = 120 + bt2 * 792;
      var by4 = 474 + Math.sin(bt2 * Math.PI) * 56 + 12;
      var bg2 = ctx.createRadialGradient(bx4, by4, 2, bx4, by4, 26);
      bg2.addColorStop(0, bulbCols[blb % 5]); bg2.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = bg2; circ(bx4, by4, 26);
      ctx.fillStyle = bulbCols[blb % 5]; circ(bx4, by4, 8);
      ctx.fillStyle = 'rgba(255,255,255,.85)'; circ(bx4 - 2, by4 - 3, 2.6);
    }
    // tent with glowing door + flag
    var tx = 268, ty = 806;
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ell(tx, ty + 12, 168, 20);
    ctx.fillStyle = '#0f766e';
    ctx.beginPath(); ctx.moveTo(tx - 158, ty); ctx.lineTo(tx, ty - 218); ctx.lineTo(tx + 158, ty); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#115e59';
    ctx.beginPath(); ctx.moveTo(tx, ty - 218); ctx.lineTo(tx + 158, ty); ctx.lineTo(tx + 40, ty); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(tx - 158, ty); ctx.lineTo(tx, ty - 218); ctx.lineTo(tx - 128, ty); ctx.closePath(); ctx.fill();
    var doorGlow = ctx.createRadialGradient(tx, ty - 60, 6, tx, ty - 60, 96);
    doorGlow.addColorStop(0, 'rgba(253,224,71,.75)'); doorGlow.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = doorGlow; circ(tx, ty - 60, 96);
    ctx.fillStyle = '#451a03';
    ctx.beginPath(); ctx.moveTo(tx - 52, ty); ctx.lineTo(tx, ty - 138); ctx.lineTo(tx + 52, ty); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.moveTo(tx - 34, ty); ctx.lineTo(tx, ty - 104); ctx.lineTo(tx + 34, ty); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.beginPath(); ctx.moveTo(tx, ty - 104); ctx.lineTo(tx + 34, ty); ctx.lineTo(tx + 8, ty); ctx.closePath(); ctx.fill();
    limb(tx, ty - 218, tx, ty - 258, 5, '#475569');
    ctx.fillStyle = '#ec4899';
    ctx.beginPath(); ctx.moveTo(tx, ty - 258);
    ctx.quadraticCurveTo(tx + 30, ty - 264 + Math.sin(t / 260) * 4, tx + 54, ty - 252);
    ctx.lineTo(tx, ty - 238); ctx.closePath(); ctx.fill();
    // campfire: stone ring, logs, layered flames, sparks, smoke
    var fx4 = 566, fy4 = 800;
    var fireGlow = ctx.createRadialGradient(fx4, fy4 - 60, 10, fx4, fy4 - 60, 270);
    fireGlow.addColorStop(0, 'rgba(251,146,60,.55)'); fireGlow.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = fireGlow; circ(fx4, fy4 - 60, 270);
    for (var stone = 0; stone < 9; stone++) {
      var sa = stone / 9 * Math.PI * 2;
      ctx.fillStyle = stone % 2 ? '#78716c' : '#57534e';
      ell(fx4 + Math.cos(sa) * 104, fy4 + 16 + Math.sin(sa) * 22, 24, 15, sa * 0.3);
    }
    ctx.fillStyle = '#292524'; ell(fx4, fy4 + 14, 88, 22);
    [[-64, 8, -0.5], [64, 8, 0.5], [-30, 16, -0.16], [34, 16, 0.2]].forEach(function (log) {
      ctx.save(); ctx.translate(fx4 + log[0] * 0.6, fy4 + log[1]); ctx.rotate(log[2]);
      ctx.fillStyle = '#6b4423'; rr(-58, -11, 116, 22, 10); ctx.fill();
      ctx.fillStyle = '#d6a860'; circ(56, 0, 11);
      ctx.strokeStyle = '#a16207'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(56, 0, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    });
    var flick = Math.sin(t / 130) * 8 + Math.sin(t / 71) * 5;
    [['#ea580c', 62, 158], ['#f97316', 46, 124], ['#fbbf24', 31, 92], ['#fef08a', 17, 58]].forEach(function (fl2, fi) {
      var fh = fl2[2] + flick * (1 - fi * 0.16);
      var leanF = Math.sin(t / 340 + fi) * 12;
      ctx.fillStyle = fl2[0];
      ctx.beginPath();
      ctx.moveTo(fx4 - fl2[1], fy4 + 6);
      ctx.quadraticCurveTo(fx4 - fl2[1] * 0.7, fy4 - fh * 0.55, fx4 + leanF, fy4 - fh);
      ctx.quadraticCurveTo(fx4 + fl2[1] * 0.7, fy4 - fh * 0.55, fx4 + fl2[1], fy4 + 6);
      ctx.quadraticCurveTo(fx4, fy4 + 22, fx4 - fl2[1], fy4 + 6);
      ctx.closePath(); ctx.fill();
    });
    for (var spark = 0; spark < 16; spark++) {
      var age = ((t / 1500) + hash2(spark, 4)) % 1;
      ctx.fillStyle = 'rgba(253,224,71,' + (0.95 * (1 - age)).toFixed(2) + ')';
      circ(fx4 + Math.sin(age * 9 + spark * 2.2) * (14 + age * 44),
        fy4 - 30 - age * 210, 3.6 - age * 1.8);
    }
    for (var smoke = 0; smoke < 4; smoke++) {
      var sAge = ((t / 3400) + smoke / 4) % 1;
      ctx.fillStyle = 'rgba(226,232,240,' + (0.3 * (1 - sAge)).toFixed(2) + ')';
      circ(fx4 + 26 + sAge * 88, fy4 - 168 - sAge * 150, 17 + sAge * 30);
    }
    // kettle on a tripod over the fire
    ctx.strokeStyle = '#44403c'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx4 - 76, fy4 + 8); ctx.lineTo(fx4 - 8, fy4 - 168); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx4 + 80, fy4 + 8); ctx.lineTo(fx4 + 12, fy4 - 168); ctx.stroke();
    limb(fx4 + 2, fy4 - 166, fx4 + 2, fy4 - 128, 4, '#292524');
    ctx.fillStyle = '#334155'; ell(fx4 + 2, fy4 - 104, 34, 27);
    ctx.fillStyle = '#475569'; ell(fx4 - 8, fy4 - 114, 15, 9, -0.4);
    ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(fx4 + 2, fy4 - 118, 26, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx4 + 32, fy4 - 108); ctx.lineTo(fx4 + 54, fy4 - 126); ctx.stroke();
    // log seats + rider resting with a mug, fox companion, bike leaning
    [[fx4 - 196, fy4 + 58], [fx4 + 196, fy4 + 58]].forEach(function (seat) {
      ctx.fillStyle = '#6b4423'; rr(seat[0] - 74, seat[1] - 20, 148, 34, 15); ctx.fill();
      ctx.fillStyle = '#d6a860'; circ(seat[0] - 70, seat[1] - 3, 16); circ(seat[0] + 70, seat[1] - 3, 16);
      ctx.strokeStyle = '#a16207'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(seat[0] - 70, seat[1] - 3, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(seat[0] + 70, seat[1] - 3, 9, 0, Math.PI * 2); ctx.stroke();
    });
    var rx = fx4 + 196, ry = fy4 + 40;
    limb(rx - 12, ry - 52, rx + 26, ry - 16, 20, '#4f46e5');
    limb(rx + 26, ry - 16, rx + 22, ry + 22, 16, '#4f46e5');
    limb(rx - 24, ry - 50, rx - 2, ry - 12, 19, '#3730a3');
    limb(rx - 2, ry - 12, rx - 8, ry + 22, 15, '#3730a3');
    ctx.fillStyle = '#b45309'; ell(rx + 30, ry + 26, 17, 8); ell(rx - 4, ry + 26, 16, 8);
    ctx.fillStyle = '#0d9488'; rr(rx - 36, ry - 128, 64, 84, 20); ctx.fill();
    ctx.strokeStyle = '#fde047'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(rx - 4, ry - 126); ctx.lineTo(rx - 2, ry - 48); ctx.stroke();
    limb(rx - 26, ry - 108, rx - 58, ry - 66, 16, '#0f766e'); // arm to marshmallow stick
    limb(rx - 58, ry - 66, fx4 + 74, fy4 - 66, 4, '#92400e');
    ctx.fillStyle = '#fff'; rr(fx4 + 60, fy4 - 80, 24, 20, 7); ctx.fill();
    ctx.fillStyle = '#fbbf24'; ell(fx4 + 72, fy4 - 62, 11, 6);
    limb(rx + 20, ry - 106, rx + 44, ry - 70, 16, '#0d9488'); // mug arm
    ctx.fillStyle = '#f2c79b'; circ(rx - 58, ry - 66, 10); circ(rx + 46, ry - 68, 10);
    ctx.fillStyle = '#db2777'; rr(rx + 36, ry - 88, 24, 24, 5); ctx.fill();
    ctx.strokeStyle = '#db2777'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(rx + 63, ry - 76, 8, -1.2, 1.2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(rx + 44, ry - 96);
    ctx.quadraticCurveTo(rx + 38, ry - 112, rx + 46, ry - 124 + Math.sin(t / 300) * 3); ctx.stroke();
    // head (helmet off, hair bun), cosy smile, eyes on the fire
    var hx2 = rx - 4, hy2 = ry - 162;
    ctx.fillStyle = '#f2c79b'; ctx.fillRect(hx2 - 8, hy2 + 24, 17, 18);
    circ(hx2 - 29, hy2 + 3, 8); circ(hx2, hy2, 31);
    ctx.fillStyle = '#5b3a1e';
    ctx.beginPath(); ctx.arc(hx2 - 3, hy2 - 6, 31, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    circ(hx2 - 24, hy2 - 30, 13);
    ell(hx2 - 30, hy2 + 30, 11, 26, 0.3);
    var blink2 = (t % 3600) < 130;
    ctx.fillStyle = '#26221f';
    if (blink2) { ctx.fillRect(hx2 - 20, hy2 + 3, 11, 3.4); ctx.fillRect(hx2 + 3, hy2 + 3, 11, 3.4); }
    else { circ(hx2 - 15, hy2 + 4, 4); circ(hx2 + 8, hy2 + 4, 4); }
    ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 3.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx2 - 21, hy2 - 6); ctx.lineTo(hx2 - 9, hy2 - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx2 + 2, hy2 - 8); ctx.lineTo(hx2 + 14, hy2 - 6); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.6)'; ell(hx2 - 21, hy2 + 14, 7, 4.6); ell(hx2 + 17, hy2 + 14, 6, 4.2);
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.arc(hx2 - 3, hy2 + 13, 10, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    // fox curled by the fire
    var foxX = fx4 - 196, foxY = fy4 + 26;
    ctx.fillStyle = '#ea580c'; ell(foxX, foxY, 52, 27, -0.06);
    ctx.fillStyle = '#f97316'; circ(foxX + 46, foxY - 16, 24);
    ctx.beginPath(); ctx.moveTo(foxX + 28, foxY - 34); ctx.lineTo(foxX + 34, foxY - 58); ctx.lineTo(foxX + 48, foxY - 38); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(foxX + 52, foxY - 36); ctx.lineTo(foxX + 66, foxY - 56); ctx.lineTo(foxX + 70, foxY - 30); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7ed'; ell(foxX + 58, foxY - 4, 17, 12, 0.3);
    ctx.fillStyle = '#1f2937'; circ(foxX + 72, foxY - 8, 4.4);
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(foxX + 44, foxY - 18, 7, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#ea580c';
    ctx.beginPath(); ctx.moveTo(foxX - 46, foxY + 8);
    ctx.quadraticCurveTo(foxX - 96, foxY + 26 + Math.sin(t / 620) * 5, foxX - 108, foxY - 8);
    ctx.quadraticCurveTo(foxX - 70, foxY - 16, foxX - 40, foxY - 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7ed'; ell(foxX - 102, foxY - 2, 15, 10, 0.5);
    if (!state.seats.length) {
      ctx.font = '900 40px system-ui'; ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(60,30,10,.85)';
      ctx.strokeText('waiting for friends…', w / 2, 916);
      ctx.fillStyle = '#fff7ed'; ctx.fillText('waiting for friends…', w / 2, 916);
      ctx.textAlign = 'left';
    }
  }

  function draw() {
    var w = canvas.width, h = canvas.height;
    var l = land();
    var prog = runProgress();
    var t = now();
    // Sunset progresses across the run, pauses at golden hour (0.85)
    // until arrival — never fully dark mid-run.
    var sunset = state.phase === 'arrival' ? 1 : Math.min(0.85, prog);
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, lerpColor(l.sky[0], '#312e81', sunset * 0.75));
    sky.addColorStop(0.62, lerpColor(l.sky[1], '#f97316', sunset * 0.8));
    sky.addColorStop(1, lerpColor('#fef3c7', '#7c2d12', sunset * 0.55));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // sun with glow + rays, sinking as the castle nears
    var sunX = w * .78, sunY = 147 + sunset * 430;
    var glow = ctx.createRadialGradient(sunX, sunY, 22, sunX, sunY, 230);
    glow.addColorStop(0, '#fff4ca'); glow.addColorStop(.22, 'rgba(255,219,148,.55)'); glow.addColorStop(1, 'rgba(255,219,148,0)');
    ctx.fillStyle = glow; ctx.fillRect(sunX - 230, sunY - 230, 460, 460);
    ctx.save(); ctx.translate(sunX, sunY); ctx.rotate(t / 9000);
    ctx.fillStyle = 'rgba(253,224,71,.35)';
    for (var ray = 0; ray < 8; ray++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath(); ctx.moveTo(52, -9); ctx.lineTo(86, 0); ctx.lineTo(52, 9); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = lerpColor('#fffbd5', '#ffd58c', sunset);
    circ(sunX, sunY, 44);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; circ(sunX - 13, sunY - 14, 15);
    // early stars at golden hour
    if (sunset > 0.45) {
      for (var st2 = 0; st2 < 26; st2++) {
        ctx.fillStyle = 'rgba(255,255,230,' + ((sunset - 0.45) * 1.5 * (0.4 + 0.6 * Math.abs(Math.sin(t / 800 + st2)))).toFixed(2) + ')';
        circ(hash2(st2, 11) * w, 60 + hash2(5, st2) * 260, 2.4);
      }
    }
    // clouds: layered puffs drifting
    for (var cloud = 0; cloud < 4; cloud++) {
      var cloudX = ((cloud * 305 - state.scroll * .07 - t / 90 + 200) % (w + 300) + w + 300) % (w + 300) - 150;
      var cloudY = 108 + (cloud * 53) % 130;
      ctx.fillStyle = sunset > .5 ? 'rgba(255,214,190,.78)' : 'rgba(255,255,255,.92)';
      ell(cloudX, cloudY, 88, 25); ell(cloudX - 52, cloudY + 9, 56, 19);
      ell(cloudX + 54, cloudY + 8, 60, 20); ell(cloudX + 2, cloudY - 20, 54, 24);
      ctx.fillStyle = sunset > .5 ? 'rgba(190,120,160,.4)' : 'rgba(186,230,253,.75)';
      ell(cloudX + 8, cloudY + 16, 76, 14);
    }
    // birds
    for (var bird = 0; bird < 5; bird++) {
      var birdX = ((t / 39 + bird * 27) % (w + 140)) - 65;
      var birdY = 254 + bird * 7 + Math.sin(t / 500 + bird) * 6;
      var wing = Math.sin(t / 135 + bird * .7) * 9;
      ctx.strokeStyle = 'rgba(63,82,116,.85)';
      ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(birdX - 12, birdY + wing);
      ctx.quadraticCurveTo(birdX - 6, birdY - 5, birdX, birdY + 2);
      ctx.quadraticCurveTo(birdX + 6, birdY - 5, birdX + 12, birdY + wing);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    // ---- far layer per land ----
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
    if (l.id === 'peaks') {
      // jagged snow mountains
      for (var mtn = 0; mtn < 4; mtn++) {
        var mx2 = ((mtn * 360 - state.scroll * 0.16) % (w + 460) + w + 460) % (w + 460) - 230;
        var mh = 300 + (mtn % 3) * 74, mw = 330;
        var mg = ctx.createLinearGradient(mx2, 700 - mh, mx2, 720);
        mg.addColorStop(0, '#c7d2fe'); mg.addColorStop(1, '#818cf8');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.moveTo(mx2 - mw / 2, 720); ctx.lineTo(mx2 - 40, 700 - mh * 0.55);
        ctx.lineTo(mx2, 700 - mh); ctx.lineTo(mx2 + 66, 700 - mh * 0.48);
        ctx.lineTo(mx2 + mw / 2, 720); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(99,102,241,.45)';
        ctx.beginPath();
        ctx.moveTo(mx2, 700 - mh); ctx.lineTo(mx2 + 66, 700 - mh * 0.48);
        ctx.lineTo(mx2 + mw / 2, 720); ctx.lineTo(mx2 + 30, 720); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(mx2 - 52, 700 - mh * 0.8); ctx.lineTo(mx2, 700 - mh); ctx.lineTo(mx2 + 54, 700 - mh * 0.79);
        ctx.quadraticCurveTo(mx2 + 26, 700 - mh * 0.68, mx2, 700 - mh * 0.76);
        ctx.quadraticCurveTo(mx2 - 28, 700 - mh * 0.67, mx2 - 52, 700 - mh * 0.8);
        ctx.closePath(); ctx.fill();
      }
    } else if (l.id === 'cliffs') {
      hills(598, 80, lerpColor(l.far, l.sky[1], .35), .13, 180);
      // sea with wave sparkles + sailboat + lighthouse
      var seaG = ctx.createLinearGradient(0, 640, 0, 840);
      seaG.addColorStop(0, '#38bdf8'); seaG.addColorStop(1, '#0369a1');
      ctx.fillStyle = seaG; ctx.fillRect(0, 648, w, 196);
      ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      for (var wv3 = 0; wv3 < 22; wv3++) {
        var wx3 = ((wv3 * 127 - state.scroll * 0.7 - t / 22) % (w + 90) + w + 90) % (w + 90) - 45;
        var wy3 = 676 + (wv3 % 5) * 34;
        ctx.beginPath(); ctx.arc(wx3, wy3, 17, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      }
      var boatX = 190 + ((state.scroll / 9 + t / 130) % 560), boatY = 742 + Math.sin(t / 640) * 6;
      ctx.fillStyle = '#92400e';
      ctx.beginPath(); ctx.moveTo(boatX - 52, boatY); ctx.lineTo(boatX + 52, boatY);
      ctx.lineTo(boatX + 34, boatY + 26); ctx.lineTo(boatX - 34, boatY + 26); ctx.closePath(); ctx.fill();
      limb(boatX, boatY, boatX, boatY - 96, 6, '#6b4423');
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(boatX + 5, boatY - 94); ctx.lineTo(boatX + 5, boatY - 8); ctx.lineTo(boatX + 52, boatY - 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fda4af';
      ctx.beginPath(); ctx.moveTo(boatX - 5, boatY - 82); ctx.lineTo(boatX - 5, boatY - 8); ctx.lineTo(boatX - 42, boatY - 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e11d48';
      ctx.beginPath(); ctx.moveTo(boatX, boatY - 96); ctx.lineTo(boatX + 30, boatY - 88); ctx.lineTo(boatX, boatY - 79); ctx.closePath(); ctx.fill();
      // lighthouse on the headland
      var lhX = ((880 - state.scroll * 0.22) % (w + 260) + w + 260) % (w + 260) - 130;
      ctx.fillStyle = '#78716c';
      ctx.beginPath(); ctx.moveTo(lhX - 86, 700); ctx.lineTo(lhX + 86, 700); ctx.lineTo(lhX + 44, 636); ctx.lineTo(lhX - 44, 636); ctx.closePath(); ctx.fill();
      for (var stripe = 0; stripe < 4; stripe++) {
        ctx.fillStyle = stripe % 2 ? '#fff' : '#dc2626';
        var sw2 = 30 - stripe * 3.4;
        ctx.fillRect(lhX - sw2, 636 - (stripe + 1) * 44, sw2 * 2, 44);
      }
      ctx.fillStyle = '#334155'; rr(lhX - 24, 442, 48, 22, 5); ctx.fill();
      ctx.fillStyle = '#fde047'; rr(lhX - 15, 418, 30, 26, 4); ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.moveTo(lhX - 26, 420); ctx.lineTo(lhX, 392); ctx.lineTo(lhX + 26, 420); ctx.closePath(); ctx.fill();
      var beamA = Math.sin(t / 1500) * 0.5;
      ctx.fillStyle = 'rgba(253,224,71,.28)';
      ctx.beginPath(); ctx.moveTo(lhX, 430);
      ctx.lineTo(lhX + Math.cos(beamA) * 300, 430 + Math.sin(beamA) * 300 - 42);
      ctx.lineTo(lhX + Math.cos(beamA) * 300, 430 + Math.sin(beamA) * 300 + 42);
      ctx.closePath(); ctx.fill();
    } else if (l.id === 'islands') {
      // rainbow + floating isles with waterfalls
      var rainbowCols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#8b5cf6'];
      rainbowCols.forEach(function (rc, ri) {
        ctx.strokeStyle = rc; ctx.lineWidth = 17;
        ctx.globalAlpha = 0.55;
        ctx.beginPath(); ctx.arc(w * 0.3, 720, 380 - ri * 18, Math.PI, Math.PI * 1.92); ctx.stroke();
        ctx.globalAlpha = 1;
      });
      hills(640, 64, 'rgba(221,214,254,.75)', .12, 180);
      for (var ii = 0; ii < 3; ii++) {
        var ix = ((ii * 400 - state.scroll * 0.42) % (w + 320) + w + 320) % (w + 320) - 160;
        var iy = 408 + ii * 104 + Math.sin(t / 900 + ii * 2) * 13;
        var is2 = 1 - ii * 0.16;
        ctx.fillStyle = '#7c5c3e';
        ctx.beginPath();
        ctx.moveTo(ix - 104 * is2, iy); ctx.lineTo(ix + 104 * is2, iy);
        ctx.lineTo(ix + 26 * is2, iy + 104 * is2); ctx.lineTo(ix - 8 * is2, iy + 128 * is2);
        ctx.lineTo(ix - 44 * is2, iy + 82 * is2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#5b4230';
        ctx.beginPath(); ctx.moveTo(ix + 20 * is2, iy); ctx.lineTo(ix + 104 * is2, iy);
        ctx.lineTo(ix + 26 * is2, iy + 104 * is2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#4ade80'; ell(ix, iy - 4, 108 * is2, 24 * is2);
        ctx.fillStyle = '#22c55e'; ell(ix - 30 * is2, iy - 12 * is2, 56 * is2, 17 * is2);
        drawTree(ix + 44 * is2, iy - 12 * is2, 0.62 * is2, 'round', t);
        ctx.fillStyle = '#ec4899';
        for (var fl2 = 0; fl2 < 5; fl2++) circ(ix - 76 * is2 + fl2 * 26 * is2, iy - 14 * is2, 5.4);
        // waterfall
        var wfG = ctx.createLinearGradient(0, iy, 0, iy + 190 * is2);
        wfG.addColorStop(0, 'rgba(186,230,253,.9)'); wfG.addColorStop(1, 'rgba(186,230,253,0)');
        ctx.fillStyle = wfG;
        ctx.fillRect(ix - 58 * is2, iy + 6, 17 * is2, 186 * is2);
        ctx.fillStyle = 'rgba(255,255,255,.75)';
        for (var wd = 0; wd < 4; wd++) {
          circ(ix - 50 * is2 + Math.sin(t / 300 + wd) * 5, iy + 40 + ((t / 7 + wd * 52) % 150) * is2, 4);
        }
      }
      // kite dancing
      var kiteX = 210 + Math.sin(t / 1100) * 60, kiteY = 300 + Math.cos(t / 900) * 34;
      ctx.save(); ctx.translate(kiteX, kiteY); ctx.rotate(Math.sin(t / 800) * 0.3);
      ctx.fillStyle = '#e11d48';
      ctx.beginPath(); ctx.moveTo(0, -44); ctx.lineTo(32, 0); ctx.lineTo(0, 52); ctx.lineTo(-32, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(0, -44); ctx.lineTo(32, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath(); ctx.moveTo(0, 52); ctx.lineTo(-32, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(kiteX, kiteY + 52);
      ctx.quadraticCurveTo(kiteX + 30, kiteY + 130, kiteX - 16 + Math.sin(t / 500) * 14, kiteY + 210);
      ctx.stroke();
    } else { // meadows: windmill + far tree line
      hills(598, 89, lerpColor(l.far, l.sky[1], .47), .13, 180);
      var wmX = ((150 - state.scroll * 0.18) % (w + 300) + w + 300) % (w + 300) - 150;
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath(); ctx.moveTo(wmX - 40, 668); ctx.lineTo(wmX - 22, 500); ctx.lineTo(wmX + 22, 500); ctx.lineTo(wmX + 40, 668); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.beginPath(); ctx.moveTo(wmX - 30, 502); ctx.lineTo(wmX, 458); ctx.lineTo(wmX + 30, 502); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6b4423'; rr(wmX - 13, 606, 26, 62, 11); ctx.fill();
      ctx.fillStyle = '#38bdf8'; rr(wmX - 11, 532, 22, 26, 4); ctx.fill();
      ctx.save(); ctx.translate(wmX, 486); ctx.rotate(t / 1600);
      for (var blade = 0; blade < 4; blade++) {
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(15, -104); ctx.lineTo(38, -96); ctx.lineTo(12, 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(15, -104); ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = '#92400e'; circ(wmX, 486, 11);
    }
    if (l.id !== 'cliffs') hills(694, 45, l.far, .35, 400);
    // the castle, growing as the run progresses
    paintCastle(w * .73, 712, .48 + prog * 1.16, sunset, t);
    // near ground layer
    hills(800, 44, l.near, 0.8, 0);
    if (l.id === 'peaks') { // snow sparkle + drifts
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var sn = 0; sn < 26; sn++) {
        var snx = ((sn * 149 - state.scroll * 1.4) % (w + 60) + w + 60) % (w + 60) - 30;
        circ(snx, 812 + (sn % 4) * 30, 2.6 + Math.abs(Math.sin(t / 500 + sn)) * 2.4);
      }
    }
    // path: warm dirt with cobbles + edge stones
    var pathG = ctx.createLinearGradient(0, 850, 0, h);
    pathG.addColorStop(0, l.path); pathG.addColorStop(1, lerpColor(l.path, '#7c4a21', 0.45));
    ctx.fillStyle = pathG;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 918);
    ctx.quadraticCurveTo(w / 2, 862, w, 918);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,72,20,.55)';
    ctx.lineWidth = 6;
    ctx.setLineDash([36, 30]);
    ctx.lineDashOffset = -state.scroll * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 968);
    ctx.quadraticCurveTo(w / 2, 912, w, 968);
    ctx.stroke();
    ctx.setLineDash([]);
    for (var cob = 0; cob < 16; cob++) {
      var cobX = ((cob * 137 - state.scroll * 2.3) % (w + 120) + w + 120) % (w + 120) - 60;
      var cobY = 952 + (cob % 3) * 36 + Math.sin(cobX / 300) * 12;
      ctx.fillStyle = 'rgba(120,90,60,.4)';
      ell(cobX, cobY, 25, 9);
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      ell(cobX - 6, cobY - 3, 13, 4);
    }
    // scrolling land props (drawn, per land)
    for (var di = 0; di < 5; di++) {
      var dx = ((di * 290 - state.scroll * 1.55) % (w + 340) + w + 340) % (w + 340) - 170;
      var dy = 884 + (di % 2) * 44;
      var kind = (di + state.landIndex) % 4;
      if (l.id === 'meadows') {
        if (kind === 0) drawTree(dx, dy, 1.05, 'round', t);
        else if (kind === 1) { // sunflower patch
          for (var sf = 0; sf < 3; sf++) {
            var sfx = dx - 36 + sf * 36, sfy = dy - 66 - (sf % 2) * 22 + Math.sin(t / 700 + sf) * 4;
            limb(sfx, dy, sfx, sfy + 16, 6, '#15803d');
            ctx.fillStyle = '#16a34a'; ell(sfx - 13, dy - 30, 15, 7, -0.6);
            ctx.fillStyle = '#facc15';
            for (var sp2 = 0; sp2 < 8; sp2++) {
              var spa = sp2 / 8 * Math.PI * 2;
              ell(sfx + Math.cos(spa) * 19, sfy + Math.sin(spa) * 19, 10, 6, spa);
            }
            ctx.fillStyle = '#92400e'; circ(sfx, sfy, 15);
            ctx.fillStyle = '#6b4423';
            circ(sfx - 5, sfy - 4, 2.4); circ(sfx + 5, sfy + 3, 2.4); circ(sfx, sfy + 7, 2.4);
          }
        } else if (kind === 2) { // fence + butterfly
          ctx.fillStyle = '#a16207';
          for (var fp = 0; fp < 4; fp++) rr(dx - 66 + fp * 44, dy - 62, 11, 64, 4), ctx.fill();
          ctx.fillRect(dx - 78, dy - 52, 168, 9); ctx.fillRect(dx - 78, dy - 26, 168, 9);
          var bfX = dx + Math.sin(t / 620 + di) * 52, bfY = dy - 118 + Math.cos(t / 480 + di) * 20;
          var flapB = Math.abs(Math.sin(t / 90)) * 0.9 + 0.15;
          ctx.fillStyle = '#a855f7';
          ell(bfX - 13 * flapB, bfY - 6, 15, 10, -0.6); ell(bfX + 13 * flapB, bfY - 6, 15, 10, 0.6);
          ell(bfX - 10 * flapB, bfY + 8, 11, 8, 0.5); ell(bfX + 10 * flapB, bfY + 8, 11, 8, -0.5);
          ctx.fillStyle = '#4c1d95'; ell(bfX, bfY, 5, 15);
        } else { // hay bale + flowers
          ctx.fillStyle = '#eab308'; circ(dx, dy - 34, 38);
          ctx.strokeStyle = '#ca8a04'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(dx, dy - 34, 27, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.arc(dx, dy - 34, 16, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#ec4899';
          circ(dx - 62, dy - 12, 7); circ(dx + 58, dy - 8, 7); circ(dx + 74, dy - 20, 6);
        }
      } else if (l.id === 'peaks') {
        if (kind === 0 || kind === 2) drawTree(dx, dy, 1.0, 'pine', t);
        else if (kind === 1) { // snowman with scarf + carrot
          ctx.fillStyle = 'rgba(148,163,184,.4)'; ell(dx, dy + 4, 52, 11);
          ctx.fillStyle = '#fff'; circ(dx, dy - 30, 38); circ(dx, dy - 84, 27); circ(dx, dy - 126, 20);
          ctx.fillStyle = 'rgba(186,230,253,.7)'; ell(dx + 14, dy - 44, 20, 26, 0.4);
          ctx.fillStyle = '#1f2937'; circ(dx - 7, dy - 130, 3); circ(dx + 7, dy - 130, 3);
          circ(dx, dy - 88, 3.6); circ(dx, dy - 72, 3.6);
          ctx.fillStyle = '#f97316';
          ctx.beginPath(); ctx.moveTo(dx + 4, dy - 122); ctx.lineTo(dx + 34, dy - 116); ctx.lineTo(dx + 4, dy - 112); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#e11d48'; rr(dx - 22, dy - 108, 44, 13, 6); ctx.fill();
          rr(dx + 8, dy - 96, 13, 34, 6); ctx.fill();
          limb(dx - 24, dy - 88, dx - 58, dy - 118 + Math.sin(t / 700) * 5, 6, '#6b4423');
          limb(dx + 24, dy - 88, dx + 56, dy - 106, 6, '#6b4423');
          ctx.fillStyle = '#1e293b'; rr(dx - 24, dy - 152, 48, 9, 4); ctx.fill(); rr(dx - 16, dy - 180, 32, 30, 4); ctx.fill();
          ctx.fillStyle = '#e11d48'; ctx.fillRect(dx - 16, dy - 158, 32, 7);
        } else { // deer watching
          ctx.fillStyle = '#b45309'; ell(dx, dy - 62, 46, 30, -0.05);
          ctx.fillStyle = '#fef3c7'; ell(dx + 6, dy - 50, 30, 17);
          limb(dx - 30, dy - 42, dx - 34, dy, 11, '#92400e');
          limb(dx + 30, dy - 42, dx + 34, dy, 11, '#92400e');
          limb(dx + 38, dy - 78, dx + 58, dy - 118, 19, '#b45309');
          ctx.fillStyle = '#d97706'; ell(dx + 66, dy - 126, 24, 16, 0.35);
          ctx.fillStyle = '#fff7ed'; ell(dx + 82, dy - 116, 13, 9, 0.35);
          ctx.fillStyle = '#1f2937'; circ(dx + 92, dy - 120, 4.6); circ(dx + 62, dy - 132, 4);
          ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(dx + 52, dy - 140); ctx.quadraticCurveTo(dx + 40, dy - 172, dx + 24, dy - 182); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(dx + 44, dy - 158); ctx.lineTo(dx + 26, dy - 160); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(dx + 66, dy - 142); ctx.quadraticCurveTo(dx + 66, dy - 174, dx + 80, dy - 188); ctx.stroke();
          ctx.fillStyle = '#fff';
          circ(dx - 16, dy - 76, 5); circ(dx + 8, dy - 84, 4.4); circ(dx - 32, dy - 60, 4);
        }
      } else if (l.id === 'cliffs') {
        if (kind === 0) drawTree(dx, dy, 0.95, 'palm', t);
        else if (kind === 1) { // crab sidling
          var crabX = dx + Math.sin(t / 900 + di * 2) * 22;
          ctx.fillStyle = '#dc2626'; ell(crabX, dy - 26, 36, 24);
          ctx.fillStyle = '#ef4444'; ell(crabX - 8, dy - 36, 22, 13, -0.3);
          [[-44, -52], [44, -52]].forEach(function (claw) {
            limb(crabX + claw[0] * 0.6, dy - 34, crabX + claw[0], dy + claw[1] + 26, 11, '#dc2626');
            ctx.fillStyle = '#ef4444'; circ(crabX + claw[0], dy - 54, 17);
            ctx.fillStyle = '#fee2e2';
            ctx.beginPath(); ctx.moveTo(crabX + claw[0], dy - 54);
            ctx.lineTo(crabX + claw[0] + (claw[0] < 0 ? -20 : 20), dy - 66);
            ctx.lineTo(crabX + claw[0] + (claw[0] < 0 ? -4 : 4), dy - 44);
            ctx.closePath(); ctx.fill();
          });
          ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 6; ctx.lineCap = 'round';
          for (var cleg = 0; cleg < 3; cleg++) {
            ctx.beginPath(); ctx.moveTo(crabX - 30, dy - 16 + cleg * 7);
            ctx.lineTo(crabX - 56, dy - 2 + cleg * 6 + Math.sin(t / 200 + cleg) * 4); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(crabX + 30, dy - 16 + cleg * 7);
            ctx.lineTo(crabX + 56, dy - 2 + cleg * 6 - Math.sin(t / 200 + cleg) * 4); ctx.stroke();
          }
          limb(crabX - 11, dy - 46, crabX - 13, dy - 66, 5, '#b91c1c');
          limb(crabX + 11, dy - 46, crabX + 13, dy - 66, 5, '#b91c1c');
          ctx.fillStyle = '#fff'; circ(crabX - 13, dy - 70, 9); circ(crabX + 13, dy - 70, 9);
          ctx.fillStyle = '#1f2937'; circ(crabX - 13, dy - 70, 4.4); circ(crabX + 13, dy - 70, 4.4);
          ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 3.4;
          ctx.beginPath(); ctx.arc(crabX, dy - 30, 10, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
        } else if (kind === 2) { // anchor + rope + shells
          ctx.strokeStyle = '#475569'; ctx.lineWidth = 11; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(dx, dy - 104); ctx.lineTo(dx, dy - 16); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(dx - 36, dy - 82); ctx.lineTo(dx + 36, dy - 82); ctx.stroke();
          ctx.beginPath(); ctx.arc(dx, dy - 44, 46, Math.PI * 0.08, Math.PI * 0.92); ctx.stroke();
          ctx.fillStyle = '#475569';
          ctx.beginPath(); ctx.moveTo(dx - 58, dy - 52); ctx.lineTo(dx - 34, dy - 66); ctx.lineTo(dx - 38, dy - 34); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(dx + 58, dy - 52); ctx.lineTo(dx + 34, dy - 66); ctx.lineTo(dx + 38, dy - 34); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#64748b'; ctx.lineWidth = 7;
          ctx.beginPath(); ctx.arc(dx, dy - 118, 15, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#fda4af'; ell(dx - 70, dy - 10, 17, 12, 0.4);
          ctx.fillStyle = '#fef3c7'; ell(dx + 72, dy - 8, 15, 11, -0.4);
          ctx.strokeStyle = 'rgba(190,100,120,.7)'; ctx.lineWidth = 2.6;
          for (var shl = -1; shl <= 1; shl++) {
            ctx.beginPath(); ctx.moveTo(dx - 70, dy - 2); ctx.lineTo(dx - 70 + shl * 11, dy - 20); ctx.stroke();
          }
        } else { // seagull on a post
          ctx.fillStyle = '#6b4423'; rr(dx - 8, dy - 92, 16, 94, 5); ctx.fill();
          var gullBob = Math.sin(t / 560 + di) * 3;
          ctx.fillStyle = '#fff'; ell(dx + 4, dy - 112 + gullBob, 34, 20, -0.12);
          ctx.fillStyle = '#e2e8f0'; ell(dx - 8, dy - 116 + gullBob, 24, 12, -0.35);
          ctx.fillStyle = '#fff'; circ(dx + 34, dy - 130 + gullBob, 15);
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath(); ctx.moveTo(dx + 47, dy - 132 + gullBob); ctx.lineTo(dx + 70, dy - 126 + gullBob); ctx.lineTo(dx + 47, dy - 122 + gullBob); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#1f2937'; circ(dx + 38, dy - 134 + gullBob, 3.2);
          limb(dx, dy - 94 + gullBob, dx, dy - 92, 4.4, '#f59e0b');
          limb(dx + 12, dy - 94 + gullBob, dx + 12, dy - 92, 4.4, '#f59e0b');
        }
      } else { // sky islands props
        if (kind === 0) { // crystal cluster
          [['#a855f7', 0, 96], ['#38bdf8', -38, 66], ['#ec4899', 38, 74]].forEach(function (cry) {
            ctx.fillStyle = cry[0];
            ctx.beginPath();
            ctx.moveTo(dx + cry[1] - 19, dy); ctx.lineTo(dx + cry[1] - 8, dy - cry[2] * 0.72);
            ctx.lineTo(dx + cry[1], dy - cry[2]); ctx.lineTo(dx + cry[1] + 10, dy - cry[2] * 0.66);
            ctx.lineTo(dx + cry[1] + 19, dy); ctx.closePath(); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,.5)';
            ctx.beginPath(); ctx.moveTo(dx + cry[1], dy - cry[2]); ctx.lineTo(dx + cry[1] + 10, dy - cry[2] * 0.66);
            ctx.lineTo(dx + cry[1] + 4, dy); ctx.lineTo(dx + cry[1] - 4, dy); ctx.closePath(); ctx.fill();
          });
        } else if (kind === 1) { // unicorn grazing
          ctx.fillStyle = '#fff'; ell(dx, dy - 62, 48, 31, -0.04);
          ctx.fillStyle = '#fce7f3'; ell(dx + 8, dy - 48, 30, 17);
          limb(dx - 32, dy - 42, dx - 36, dy, 12, '#f1f5f9');
          limb(dx + 30, dy - 42, dx + 36, dy, 12, '#f1f5f9');
          ctx.fillStyle = '#f9a8d4'; ell(dx - 36, dy + 2, 11, 6); ell(dx + 36, dy + 2, 11, 6);
          limb(dx + 40, dy - 80, dx + 62, dy - 120, 21, '#fff');
          ctx.fillStyle = '#fff'; ell(dx + 72, dy - 128, 25, 16, 0.4);
          ctx.fillStyle = '#fce7f3'; ell(dx + 88, dy - 118, 13, 9, 0.4);
          ctx.fillStyle = '#1f2937'; circ(dx + 68, dy - 134, 4); circ(dx + 96, dy - 122, 3.4);
          ctx.fillStyle = '#fde047';
          ctx.beginPath(); ctx.moveTo(dx + 58, dy - 142); ctx.lineTo(dx + 74, dy - 186); ctx.lineTo(dx + 76, dy - 140); ctx.closePath(); ctx.fill();
          var maneCols = ['#ec4899', '#a855f7', '#38bdf8', '#4ade80'];
          maneCols.forEach(function (mc, mi) {
            ctx.fillStyle = mc;
            ell(dx + 44 - mi * 7, dy - 122 + mi * 17 + Math.sin(t / 600 + mi) * 3, 12, 21, 0.35);
          });
          ctx.fillStyle = '#a855f7';
          ctx.beginPath(); ctx.moveTo(dx - 46, dy - 76);
          ctx.quadraticCurveTo(dx - 82, dy - 44 + Math.sin(t / 700) * 7, dx - 70, dy - 4);
          ctx.quadraticCurveTo(dx - 48, dy - 28, dx - 38, dy - 58);
          ctx.closePath(); ctx.fill();
        } else if (kind === 2) { // mushroom house
          ctx.fillStyle = '#fef3c7'; rr(dx - 34, dy - 72, 68, 74, 16); ctx.fill();
          ctx.fillStyle = '#e11d48';
          ctx.beginPath(); ctx.arc(dx, dy - 66, 66, Math.PI, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff';
          circ(dx - 34, dy - 96, 11); circ(dx + 8, dy - 118, 13); circ(dx + 42, dy - 90, 9);
          ctx.fillStyle = '#92400e'; rr(dx - 15, dy - 48, 30, 50, 13); ctx.fill();
          ctx.fillStyle = '#facc15'; circ(dx + 8, dy - 24, 4);
          ctx.fillStyle = '#fde68a'; circ(dx - 42, dy - 44, 11); circ(dx + 42, dy - 44, 11);
          ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3.4;
          ctx.beginPath(); ctx.arc(dx - 42, dy - 44, 11, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.arc(dx + 42, dy - 44, 11, 0, Math.PI * 2); ctx.stroke();
        } else { // star lantern tree
          drawTree(dx, dy, 0.92, 'round', t);
          for (var star = 0; star < 5; star++) {
            var stx2 = dx - 52 + star * 27, sty2 = dy - 96 - (star % 2) * 34 + Math.sin(t / 500 + star) * 4;
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            for (var pt = 0; pt < 10; pt++) {
              var pa2 = pt / 10 * Math.PI * 2 - Math.PI / 2;
              var prad = pt % 2 ? 6 : 14;
              var ptx = stx2 + Math.cos(pa2) * prad, pty = sty2 + Math.sin(pa2) * prad;
              if (pt === 0) ctx.moveTo(ptx, pty); else ctx.lineTo(ptx, pty);
            }
            ctx.closePath(); ctx.fill();
          }
        }
      }
    }
    // follower lanterns: glowing posts along the path
    state.lanterns.slice(-8).forEach(function (name, i) {
      var lx3 = 74 + i * 126;
      var ly3 = 1006 + Math.sin(t / 600 + i) * 3;
      limb(lx3, ly3 + 34, lx3, ly3 - 34, 7, '#6b4423');
      limb(lx3, ly3 - 34, lx3 + 26, ly3 - 34, 6, '#6b4423');
      var lg3 = ctx.createRadialGradient(lx3 + 26, ly3 - 8, 3, lx3 + 26, ly3 - 8, 46);
      lg3.addColorStop(0, 'rgba(253,224,71,.85)'); lg3.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = lg3; circ(lx3 + 26, ly3 - 8, 46);
      ctx.fillStyle = '#dc2626'; ell(lx3 + 26, ly3 - 8, 17, 21);
      ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 2.6;
      [-9, 0, 9].forEach(function (rib) {
        ctx.beginPath(); ctx.ellipse(lx3 + 26, ly3 - 8, Math.abs(rib) + 4, 21, 0, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.fillStyle = '#facc15';
      ctx.fillRect(lx3 + 16, ly3 - 32, 20, 6); ctx.fillRect(lx3 + 16, ly3 + 11, 20, 6);
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(lx3 + 26, ly3 + 17); ctx.lineTo(lx3 + 26, ly3 + 32); ctx.stroke();
      ctx.fillStyle = '#fff7cc'; ctx.font = '900 17px system-ui';
      ctx.fillText((name || '?').charAt(0).toUpperCase(), lx3 + 26, ly3 - 1);
    });
    // foreground tufts / flowers / snow / shells rushing past
    for (var fg2 = 0; fg2 < 18; fg2++) {
      var fgx = ((fg2 * 173 - state.scroll * 2.6) % (w + 90) + w + 90) % (w + 90) - 45;
      var fgy = 1006 + (fg2 % 3) * 22;
      if (l.id === 'peaks') {
        ctx.fillStyle = 'rgba(255,255,255,.9)'; ell(fgx, fgy, 30, 10);
      } else if (l.id === 'cliffs') {
        ctx.fillStyle = fg2 % 2 ? '#fda4af' : '#fef3c7'; ell(fgx, fgy, 13, 9, 0.4);
      } else {
        ctx.strokeStyle = l.id === 'islands' ? '#a78bfa' : '#15803d';
        ctx.lineWidth = 4.4; ctx.lineCap = 'round';
        for (var blade2 = -1; blade2 <= 1; blade2++) {
          ctx.beginPath(); ctx.moveTo(fgx + blade2 * 8, fgy);
          ctx.quadraticCurveTo(fgx + blade2 * 12, fgy - 20, fgx + blade2 * 17 + Math.sin(t / 500 + fg2) * 4, fgy - 32);
          ctx.stroke();
        }
        if (fg2 % 3 === 0) {
          ctx.fillStyle = ['#ec4899', '#facc15', '#fff'][fg2 % 3];
          circ(fgx, fgy - 34, 6.4);
          ctx.fillStyle = '#f59e0b'; circ(fgx, fgy - 34, 2.8);
        }
      }
    }
    // ambient petals / fireflies
    for (var amb = 0; amb < 24; amb++) {
      var ambX = ((hash2(amb, 2) * w - t / (34 + amb % 5 * 9) - state.scroll * 0.5) % (w + 60) + w + 60) % (w + 60) - 30;
      var ambY = 330 + hash2(2, amb) * 520 + Math.sin(t / 640 + amb * 1.9) * 26;
      if (sunset > 0.4 || l.id === 'islands') {
        var ffGlow = ctx.createRadialGradient(ambX, ambY, 1, ambX, ambY, 17);
        ffGlow.addColorStop(0, 'rgba(253,224,71,.9)'); ffGlow.addColorStop(1, 'rgba(253,224,71,0)');
        ctx.fillStyle = ffGlow; circ(ambX, ambY, 17);
        ctx.fillStyle = '#fef08a'; circ(ambX, ambY, 3.4);
      } else {
        ctx.save(); ctx.translate(ambX, ambY); ctx.rotate(t / 700 + amb);
        ctx.fillStyle = amb % 2 ? 'rgba(249,168,212,.9)' : 'rgba(255,255,255,.9)';
        ell(0, 0, 10, 5.6, 0.4);
        ctx.restore();
      }
    }

    if (state.phase === 'rest') {
      drawCampfire(w, h, t);
      // bike leaning by the tent
      ctx.save(); ctx.translate(872, 842); ctx.rotate(0.1); ctx.translate(-872, -842);
      drawRiderBike(872, 842, 0.52, t, { phase: 0.6, bikeOnly: true });
      ctx.restore();
    } else {
      var flying = state.activeEffect && state.phase === 'ride';
      var riderX = w / 2 - 30;
      var groundY = 962;
      var phase = state.scroll / 26;
      if (state.tailwindLeftMs > 0 && state.phase === 'ride') {
        // wind streaks + leaves streaming past
        ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineCap = 'round';
        for (var ws = 0; ws < 9; ws++) {
          var wsY = 620 + ws * 44 + Math.sin(t / 300 + ws) * 8;
          var wsX = ((ws * 211 - t / 3.2) % (w + 320) + w + 320) % (w + 320) - 160;
          ctx.lineWidth = 4 + (ws % 3) * 2;
          ctx.beginPath(); ctx.moveTo(wsX, wsY);
          ctx.quadraticCurveTo(wsX + 74, wsY - 13, wsX + 148, wsY);
          ctx.stroke();
          ctx.fillStyle = ws % 2 ? '#4ade80' : '#f9a8d4';
          ell(wsX + 166, wsY + 4, 11, 6, t / 240 + ws);
        }
      }
      if (flying && state.activeEffect.kind === 'balloon') {
        var swayB = drawBalloon(riderX, 512 + Math.sin(t / 520) * 16, t);
        // rider + bike riding in the basket, waving
        drawRiderBike(riderX + swayB, 512 + Math.sin(t / 520) * 16 + 196, 0.62, t,
          { phase: phase, flying: true, armsUp: true, scarf: state.tailwindLeftMs > 0 });
      } else if (flying && state.activeEffect.kind === 'dragon') {
        var bobD = drawDragon(riderX - 16, 566, t);
        drawRiderBike(riderX - 30, 566 + bobD - 58, 0.66, t,
          { phase: phase, flying: true, armsUp: true, scarf: true });
      } else {
        drawRiderBike(riderX, groundY, 1, t, {
          phase: phase,
          armsUp: state.phase === 'arrival',
          scarf: state.tailwindLeftMs > 0
        });
        // dust puffs at the wheels when moving
        if (state.speed > 1 && state.phase === 'ride') {
          for (var dust = 0; dust < 6; dust++) {
            var dAge = ((t / 620) + dust / 6) % 1;
            ctx.fillStyle = 'rgba(214,180,130,' + (0.5 * (1 - dAge)).toFixed(2) + ')';
            circ(riderX - 96 - dAge * 92, groundY - 8 - dAge * 30, 8 + dAge * 17);
          }
        }
      }
      if (state.shieldLeftMs > 0) {
        var shX = riderX + 6, shY = flying ? 560 : 742;
        var shR = flying ? 252 : 238;
        var shG = ctx.createRadialGradient(shX - 70, shY - 90, 30, shX, shY, shR);
        shG.addColorStop(0, 'rgba(224,242,254,.42)');
        shG.addColorStop(0.75, 'rgba(125,211,252,.14)');
        shG.addColorStop(1, 'rgba(56,189,248,.34)');
        ctx.fillStyle = shG; circ(shX, shY, shR);
        ctx.strokeStyle = 'rgba(186,230,253,.95)'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(shX, shY, shR, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(shX, shY, shR - 22, Math.PI * 1.12, Math.PI * 1.48); ctx.stroke();
        for (var shS = 0; shS < 7; shS++) {
          var shA = t / 900 + shS / 7 * Math.PI * 2;
          var shPx = shX + Math.cos(shA) * shR, shPy = shY + Math.sin(shA) * shR;
          ctx.strokeStyle = 'rgba(255,255,220,.95)'; ctx.lineWidth = 3.4;
          ctx.beginPath();
          ctx.moveTo(shPx - 10, shPy); ctx.lineTo(shPx + 10, shPy);
          ctx.moveTo(shPx, shPy - 10); ctx.lineTo(shPx, shPy + 10);
          ctx.stroke();
        }
      }
      if (state.gustLeftMs > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineCap = 'round';
        for (var gust = 0; gust < 5; gust++) {
          var gY = 560 + gust * 74;
          var gX = ((gust * 260 - t / 2.6) % (w + 420) + w + 420) % (w + 420) - 210;
          ctx.lineWidth = 6;
          ctx.beginPath(); ctx.moveTo(gX, gY);
          ctx.bezierCurveTo(gX + 90, gY - 42, gX + 170, gY + 42, gX + 268, gY - 8);
          ctx.stroke();
          ctx.beginPath(); ctx.arc(gX + 292, gY - 14, 21, Math.PI * 0.4, Math.PI * 1.9); ctx.stroke();
        }
      }
      if (state.phase === 'arrival') {
        // confetti rain over the castle gate
        var confCols = ['#ef4444', '#f59e0b', '#fde047', '#22c55e', '#38bdf8', '#e879f9'];
        for (var conf = 0; conf < 70; conf++) {
          var confX = hash2(conf, 6) * w + Math.sin(t / 480 + conf) * 26;
          var confY = ((hash2(6, conf) * h + t / 4.4) % (h + 40)) - 20;
          ctx.save(); ctx.translate(confX, confY); ctx.rotate(t / 300 + conf * 1.7);
          ctx.fillStyle = confCols[conf % 6];
          ctx.fillRect(-8, -4, 16, 8);
          ctx.restore();
        }
      }
    }
    // soft vignette
    var vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.42, w / 2, h / 2, h * 0.8);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(49,24,80,.24)');
    ctx.fillStyle = vig; ctx.fillRect(0, 0, w, h);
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


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_110_castle_road) return; window.__p2_110_castle_road = true;
  var CFG = {"p": "cr", "react": "#cr-canvas", "a": "#c084fc", "a2": "#fbbf24", "side": "left", "promptStyle": "bar", "glyphs": ["🌸", "✨", "🍃"], "particle": "circle", "pg": "🌸", "wave": "sine", "scale": [262, 330, 392, 523, 784], "prompt": "🎁 tailwind / shield / balloon / dragon · ❤️ fill scenery", "nextPrompt": "🚴 New ride — gift to send magic down the road!", "teach": ["🚴 A calm ride to the castle before sunset — no losing", "🎁 Gifts = tailwind, shield, balloon, even a dragon", "🏮 Follow lights a lantern · likes bloom the scenery"], "gifts": ["💨 TAILWIND!", "🛡️ SHIELD BUBBLE!", "🎈 BALLOON FLIGHT!"], "like": "🌸 scenery blooms", "comment": "🌸 petal on the road", "mood": {"idle": "😌", "small": "😊", "medium": "🤩", "large": "🐉", "end": "🏰"}, "moodPos": "top:356px;right:22px", "end": ["arrival"], "combo": "MAGIC COMBO",hero:function(s){return{k:'🏰 TO CASTLE',v:s.runProgressPct||0,suf:'%',sub:'land '+((s.landIndex||0)+1)+'/4 · 🏰 '+(s.castlesReached||0)+' · '+(s.totalDistance||0)+'m',key:''};},tension:function(s){if(s.phase==='rest')return'🏕️ Campfire rest — comment to take a seat by the fire';
 if((s.runProgressPct||0)>=85)return'🏰 CASTLE IN SIGHT — golden hour, nearly there!';
 if((s.effectQueue||0)>=2)return'✨ Magic queued — '+(s.effectQueue)+' effects waiting their turn';
 if(s.activeEffect)return'✨ '+String(s.activeEffect).toUpperCase()+' active — enjoy the ride';
 return'';},recap:function(s){return '🏰 Castle reached! '+(s.castlesReached||0)+' total · '+(s.totalDistance||0)+'m travelled · 🏮 '+(s.lanterns||0)+' lanterns';}};
  var scene = document.getElementById(CFG.p + '-scene');
  if (!scene || !window.TikLive) return;
  var reactEl = document.querySelector(CFG.react) || scene;
  function mk(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var root = mk('p2-root p2-' + CFG.side + ' p2-prompt-' + CFG.promptStyle);
  root.style.setProperty('--p2a', CFG.a); root.style.setProperty('--p2a2', CFG.a2);
  // parallax ambient: 3 depth layers, far = small/blurred/slow, near = big/fast
  for (var L = 0; L < 3; L++) {
    var layer = mk('p2-ambient p2-amb-' + L);
    for (var i = 0; i < 7; i++) {
      var sp = document.createElement('span');
      sp.textContent = CFG.glyphs[(i + L) % CFG.glyphs.length];
      sp.style.left = ((i * 149 + L * 67) % 96) + '%';
      sp.style.top = ((i * 211 + L * 113) % 88) + '%';
      sp.style.animationDuration = (9 + L * -2.2 + (i % 4) * 1.7) + 's';
      sp.style.animationDelay = (-(i * 1.9 + L)) + 's';
      layer.appendChild(sp);
    }
    root.appendChild(layer);
  }
  var pcanvas = document.createElement('canvas'); pcanvas.className = 'p2-particles'; root.appendChild(pcanvas);
  var hero = mk('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v"><span class="p2-hero-num">0</span><span class="p2-hero-suf"></span></div><div class="p2-hero-sub"></div>');
  var prompt = mk('p2-prompt', CFG.prompt);
  var tension = mk('p2-tension'); tension.style.display = 'none';
  var combo = mk('p2-combo'); combo.style.display = 'none';
  var mood = mk('p2-mood', CFG.mood.idle); mood.style.cssText = CFG.moodPos;
  var teach = mk('p2-teach', '<div class="p2-teach-t">HOW TO PLAY</div><div class="p2-teach-line"></div><div class="p2-teach-dots"></div>');
  var recap = mk('p2-recap'); recap.style.display = 'none';
  var callout = mk('p2-callout'); callout.style.display = 'none';
  var mute = document.createElement('button'); mute.type = 'button'; mute.className = 'p2-mute';
  function muteLabel() { mute.textContent = (window.TikLive.audio.isMuted() ? '🔇 SFX off' : '🔊 SFX on'); }
  muteLabel();
  mute.addEventListener('click', function (e) { e.stopPropagation(); window.TikLive.audio.setMuted(!window.TikLive.audio.isMuted()); muteLabel(); });
  [hero, prompt, tension, combo, mood, teach, recap, callout, mute].forEach(function (el) { root.appendChild(el); });
  scene.appendChild(root);
  var heroK = hero.querySelector('.p2-hero-k'), heroNum = hero.querySelector('.p2-hero-num'),
      heroSuf = hero.querySelector('.p2-hero-suf'), heroSub = hero.querySelector('.p2-hero-sub');

  // ---- synth SFX tiers (own voice per game; respects engine mute) ----
  var actx = null, lastTick = 0;
  function note(freq, dur, delay, slide) {
    if (window.TikLive.audio.isMuted()) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = CFG.wave; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.055, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio never breaks the game */ }
  }
  function sfx(kind, tier, comboN) {
    var s = CFG.scale, lift = 1 + Math.min(comboN || 0, 10) * 0.03;
    if (kind === 'like') { var now = Date.now(); if (now - lastTick < 350) return; lastTick = now; note(s[2] * lift, 0.09, 0, s[3] * lift); }
    else if (kind === 'comment') note(s[1] * lift, 0.12, 0, s[2] * lift);
    else if (kind === 'gift' && tier === 'small') { note(s[2] * lift, 0.16, 0); note(s[3] * lift, 0.2, 0.09); }
    else if (kind === 'gift' && tier === 'medium') { [0, 2, 3].forEach(function (ix, i) { note(s[ix] * lift, 0.22, i * 0.09); }); }
    else if (kind === 'gift') { note(s[0], 0.5, 0, s[4] * lift); [2, 3, 4].forEach(function (ix, i) { note(s[ix] * lift, 0.4, 0.16 + i * 0.1); }); }
    else if (kind === 'end') { [0, 1, 2, 3, 4].forEach(function (ix, i) { note(s[ix], 0.42, i * 0.13); }); }
    else note(s[1], 0.14, 0, s[2]);
  }

  // ---- particles with gravity ----
  var parts = [], raf = null;
  function burst(xPct, yPct, n, power) {
    var w = scene.clientWidth || 1032, h = scene.clientHeight || 900;
    if (pcanvas.width !== w) { pcanvas.width = w; pcanvas.height = h; }
    var cols = [CFG.a, CFG.a2, '#ffffff', '#facc15'];
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 5) * (power || 1);
      parts.push({ x: w * xPct / 100, y: h * yPct / 100, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4.2 * (power || 1),
        r: 5 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        life: 1, decay: 0.008 + Math.random() * 0.012, c: cols[i % cols.length] });
    }
    if (!raf) raf = requestAnimationFrame(tickParts);
  }
  function tickParts() {
    var ctx = pcanvas.getContext('2d'); if (!ctx) { raf = null; return; }
    ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < pcanvas.height + 40; });
    parts.forEach(function (p) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      if (CFG.particle === 'rect') ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else if (CFG.particle === 'glyph') { ctx.font = (p.r * 2.4) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(CFG.pg, 0, 0); }
      else if (CFG.particle === 'star') { ctx.beginPath(); for (var k = 0; k < 5; k++) { var a1 = k * 1.2566 - 1.57, a2 = a1 + 0.628; ctx.lineTo(Math.cos(a1) * p.r, Math.sin(a1) * p.r); ctx.lineTo(Math.cos(a2) * p.r * 0.45, Math.sin(a2) * p.r * 0.45); } ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.62, 0, 6.29); ctx.fill(); ctx.globalAlpha *= 0.5; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.25, p.r * 0.22, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tickParts) : null;
    if (!raf) ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
  }

  // ---- floating score text / callouts / mood / shake ----
  function floater(text, tier) {
    var f = mk('p2-float p2-float-' + (tier || 'small'), text);
    var x = 20 + Math.random() * 60;
    f.style.left = x + '%'; f.style.top = (52 + Math.random() * 16) + '%';
    root.appendChild(f); setTimeout(function () { f.remove(); }, 1750);
    return x;
  }
  var callTimer = null;
  function showCallout(text) {
    callout.textContent = text; callout.style.display = 'block';
    callout.classList.remove('p2-pop'); void callout.offsetWidth; callout.classList.add('p2-pop');
    clearTimeout(callTimer); callTimer = setTimeout(function () { callout.style.display = 'none'; }, 2600);
  }
  var moodTimer = null;
  function setMood(face, holdMs) {
    mood.textContent = face; mood.classList.remove('p2-mood-pop'); void mood.offsetWidth; mood.classList.add('p2-mood-pop');
    clearTimeout(moodTimer);
    moodTimer = setTimeout(function () { mood.textContent = CFG.mood.idle; }, holdMs || 2400);
  }
  function shake(level) {
    scene.classList.remove('p2-shake-med', 'p2-shake-large'); void scene.offsetWidth;
    scene.classList.add('p2-shake-' + level);
    setTimeout(function () { scene.classList.remove('p2-shake-' + level); }, level === 'large' ? 620 : 420);
  }
  function react(tier, xPct) {
    // anticipation squash -> stretch overshoot -> settle; look-at tilts toward the event
    reactEl.style.setProperty('--p2tilt', ((xPct - 50) / 50 * 4).toFixed(1) + 'deg');
    reactEl.classList.remove('p2-react-small', 'p2-react-medium', 'p2-react-large');
    void reactEl.offsetWidth;
    reactEl.classList.add('p2-react-' + tier);
    setTimeout(function () { reactEl.classList.remove('p2-react-' + tier); }, tier === 'large' ? 950 : 700);
  }

  // ---- attract teaching: rotates until the first real event, then yields to the prompt ----
  var teachIx = 0, taught = false;
  var teachLine = teach.querySelector('.p2-teach-line'), teachDots = teach.querySelector('.p2-teach-dots');
  function renderTeach() {
    teachLine.textContent = CFG.teach[teachIx % CFG.teach.length];
    teachDots.textContent = CFG.teach.map(function (_, i) { return i === teachIx % CFG.teach.length ? '●' : '○'; }).join(' ');
  }
  renderTeach();
  var teachTimer = setInterval(function () { teachIx++; renderTeach(); }, 3400);
  function endTeach() { if (taught) return; taught = true; clearInterval(teachTimer); teach.classList.add('p2-teach-done'); setTimeout(function () { teach.remove(); }, 700); }
  setTimeout(endTeach, 45000);

  // ---- idle variety ----
  setInterval(function () {
    if (document.hidden) return;
    var cls = ['p2-idle-a', 'p2-idle-b', 'p2-idle-c'][Math.floor(Math.random() * 3)];
    reactEl.classList.add(cls); setTimeout(function () { reactEl.classList.remove(cls); }, 1400);
    if (Math.random() < 0.4) setMood([CFG.mood.idle, '👀', '✨'][Math.floor(Math.random() * 3)], 1600);
  }, 5200);

  // ---- combo chain ----
  var comboN = 0, lastEventAt = 0, comboTimer = null;
  function bumpCombo() {
    var now = Date.now();
    comboN = (now - lastEventAt < 3500) ? comboN + 1 : 1;
    lastEventAt = now;
    if (comboN >= 2) {
      combo.textContent = '🔥 ' + CFG.combo + ' ×' + comboN;
      combo.style.display = 'block';
      combo.classList.remove('p2-pop'); void combo.offsetWidth; combo.classList.add('p2-pop');
      if (comboN === 5 || comboN === 10 || comboN === 20) { showCallout('🔥 ×' + comboN + ' ' + CFG.combo + '!'); burst(50, 38, 34, 1.15); }
    }
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { comboN = 0; combo.style.display = 'none'; }, 3600);
    return comboN;
  }

  // ---- event juice (observe only) ----
  window.TikLive.on('*', function (ev) {
    try {
      endTeach();
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var n = bumpCombo();
      if (ev.type === 'gift') {
        var tier = ev.tier || window.TikLive.tier(ev.coins);
        var label = tier === 'large' ? CFG.gifts[2] : tier === 'medium' ? CFG.gifts[1] : CFG.gifts[0];
        var x = floater(label + ' ' + name + ' +' + (ev.coins || 0), tier);
        burst(x, 58, tier === 'large' ? 46 : tier === 'medium' ? 28 : 14, tier === 'large' ? 1.5 : tier === 'medium' ? 1.15 : 0.85);
        react(tier, x); setMood(CFG.mood[tier], tier === 'large' ? 3600 : 2400);
        if (tier === 'large') { shake('large'); showCallout(label + ' — ' + name + '!'); }
        else if (tier === 'medium') shake('med');
        sfx('gift', tier, n);
      } else if (ev.type === 'like') {
        var x2 = floater(CFG.like + ' +' + (ev.count || 1), 'small');
        burst(x2, 62, 12, 0.7); react('small', x2); sfx('like', null, n);
      } else if (ev.type === 'comment') {
        var x3 = floater(name + ' ' + CFG.comment, 'small');
        burst(x3, 60, 10, 0.65); react('small', x3); setMood(CFG.mood.small, 1600); sfx('comment', null, n);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        var x4 = floater((ev.type === 'follow' ? '➕ ' : ev.type === 'share' ? '🔁 ' : '👋 ') + name, 'medium');
        burst(x4, 58, 26, 1); react('medium', x4); setMood(CFG.mood.medium, 2000); sfx('other', null, n);
      }
    } catch (e) { /* juice must never break the game */ }
  });

  // ---- hero / tension / rank / end-state polling (read-only) ----
  var shownVal = 0, targetVal = 0, lastKey = null, lastPhase = null, lastTension = '';
  function tweenNum() {
    shownVal += (targetVal - shownVal) * 0.5;
    if (Math.abs(targetVal - shownVal) < 1.5) shownVal = targetVal;
    heroNum.textContent = Math.round(shownVal).toLocaleString('en-US');
    if (shownVal !== targetVal) requestAnimationFrame(tweenNum);
  }
  setInterval(function () {
    try {
      var s = window.__tiklive && window.__tiklive.state();
      if (!s) return;
      var h = CFG.hero(s);
      heroK.textContent = h.k; heroSuf.textContent = h.suf || ''; heroSub.textContent = h.sub || '';
      if (h.v !== targetVal) { targetVal = h.v; requestAnimationFrame(tweenNum); }
      if (CFG.rank && h.key && lastKey !== null && h.key !== lastKey && CFG.end.indexOf(s.phase) < 0) {
        showCallout('👑 NEW LEADER — ' + h.key + '!');
        hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
        burst(CFG.side === 'right' ? 78 : 22, 24, 36, 1.1); sfx('other', null, comboN);
      }
      if (h.key) lastKey = h.key;
      var t = CFG.tension(s) || '';
      if (t !== lastTension) {
        lastTension = t;
        tension.textContent = t; tension.style.display = t ? 'block' : 'none';
        if (t) { tension.classList.remove('p2-pop'); void tension.offsetWidth; tension.classList.add('p2-pop'); }
      }
      var ended = CFG.end.indexOf(s.phase) >= 0;
      root.classList.toggle('p2-ended', ended);
      prompt.textContent = ended ? CFG.nextPrompt : CFG.prompt;
      if (lastPhase !== null && ended && CFG.end.indexOf(lastPhase) < 0) {
        recap.textContent = CFG.recap(s); recap.style.display = 'block';
        recap.classList.remove('p2-pop'); void recap.offsetWidth; recap.classList.add('p2-pop');
        burst(28, 42, 36, 1.4); burst(72, 42, 36, 1.4); burst(50, 30, 30, 1.2);
        setMood(CFG.mood.end, 5000); shake('med'); sfx('end', null, 0);
        setTimeout(function () { recap.style.display = 'none'; }, 7000);
      }
      lastPhase = s.phase;
    } catch (e) { /* read-only poll */ }
  }, 380);
})();

