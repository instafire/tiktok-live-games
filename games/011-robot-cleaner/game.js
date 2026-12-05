/* Robot Cleaner — a robot vacuum cleans a supermarket floor; chat sends
 * helpers (mini robots, mop crew, floor scrubber) or sabotage (mud, trash
 * rain, sock jam). Dirt reaching 0 wins the floor and spawns a dirtier one.
 * Gift mapping — one tier, two opposite jobs (batch-1 pattern, see 007):
 *   small  = mini robot OR mud        (alternates)
 *   medium = mop crew -> trash rain -> sock jam (cycles in order)
 *   large  = floor scrubber
 * The sock jam stops ONLY the main robot; mini robots, mop crew and the
 * scrubber keep working through it. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '011-robot-cleaner',
    startDirt: 1000,             // dirt units on floor 1; ?dirt=N overrides at boot
    roundScale: 1.25,            // each fresh floor is 25% dirtier
    baseCleanPerSec: 8,          // main robot cleaning rate while on a dirt spot
    robotSpeed: 150,             // main robot travel speed (px/s)
    likeCleanPerLike: 1,         // each like = +1 cleaning speed for 0.5s
    likePowerWindowMs: 500,
    miniRobotSeconds: 20,        // small gift (help): mini robot works this long
    miniRobotCleanPerSec: 6,
    miniRobotSpeed: 170,
    mopCrewSeconds: 15,          // medium gift (help): mop crew works this long
    mopCrewCleanPerSec: 30,
    scrubberSeconds: 30,         // large gift: floor scrubber works this long
    scrubberCleanPerSec: 60,
    scrubberRadius: 150,
    mudDirt: 40,                 // small gift (sabotage): mud splat adds this much dirt
    trashRainSeconds: 8,         // medium gift (sabotage): trash falls this long
    trashRainIntervalMs: 400,    // one trash piece lands every 400ms
    trashPieceDirt: 15,          // dirt added per landed trash piece
    sockJamSeconds: 8,           // medium gift (sabotage): main robot stopped this long
    crumbsDirt: 10,              // first-comment crumbs spot dirt
    crumbsCooldownMs: 60000,     // one crumbs spot per viewer per 60s
    followSparkleDirt: 15,       // follow = instant sparkle clean of this much dirt
    giftCooldownMs: 1000,        // 1s per-viewer cooldown on gifts
    winSeconds: 10,              // win screen length before the next floor
    initialSpots: 14,            // random dirt patches on a fresh floor
    persistMs: 5 * 60 * 1000     // persist dirt count 5 min across reloads
  };

  var params = new URLSearchParams(window.location.search);
  var dirtOverride = parseInt(params.get('dirt') || '', 10);
  if (dirtOverride > 0) SETTINGS.startDirt = dirtOverride;

  // ------------------------------------------------------------ state
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(SETTINGS.persistMs) || {};
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  document.getElementById('rc-feed').appendChild(feed.root);

  var FLOOR = { x: 60, y: 40, w: 960, h: 880 }; // dirt-playable area inside the canvas

  var state = {
    round: saved.round || 1,
    dirtTotal: saved.dirtTotal || SETTINGS.startDirt,
    phase: 'cleaning',           // cleaning | won
    wonAt: 0,
    roundStartedAt: Date.now(),
    jammedUntil: 0,
    likePower: 0,                // like-driven extra cleaning speed
    likePowerUntil: 0,
    smallGiftCount: 0,           // alternates mini robot / mud
    medGiftCount: 0,             // cycles mop crew -> trash rain -> sock jam
    largeGiftCount: 0,
    spots: [],                   // {x,y,r,amount,kind,name,viewer}
    minis: [],                   // {x,y,viewer,until}
    mopCrewUntil: 0,
    mopX: 0,
    mopDir: 1,
    scrubberUntil: 0,
    scrubber: { x: 540, y: 480, angle: 0 },
    trashRainUntil: 0,
    trashNextAt: 0,
    falling: [],                 // {x,y,vy}
    confetti: [],
    robot: { x: 540, y: 480, angle: 0, target: null },
    helpers: {},                 // name -> dirt cleaned
    saboteurs: {},               // name -> dirt added
    crumbsAt: {},                // name -> last crumbs timestamp
    viewers: {},                 // name -> viewer (joined via comment)
    totalGifts: 0,
    totalLikes: 0,
    cleanedTotal: 0,
    wins: saved.wins || 0
  };

  var canvas = document.getElementById('rc-scene');
  var ctx = canvas.getContext('2d');
  var dirtEl = document.getElementById('rc-dirt');
  var roundEl = document.getElementById('rc-round');
  var jamEl = document.getElementById('rc-jam');
  var barFill = document.getElementById('rc-bar-fill');
  var rateEl = document.getElementById('rc-rate');
  var statusEl = document.getElementById('rc-status');
  var overlayEl = document.getElementById('rc-overlay');
  var lastTick = Date.now();
  var lastSave = 0;
  var cleanMarks = [];
  var lastMarkAt = 0;
  var motion = matchMedia('(prefers-reduced-motion: reduce)');

  // ------------------------------------------------------------ helpers
  function totalDirt() {
    var t = 0;
    for (var i = 0; i < state.spots.length; i++) t += state.spots[i].amount;
    return t;
  }
  function isJammed() { return Date.now() < state.jammedUntil; }
  function isTrashRaining() { return Date.now() < state.trashRainUntil; }
  function likeBoost() {
    return Date.now() < state.likePowerUntil ? state.likePower : 0;
  }
  function cleanRate() {
    if (state.phase !== 'cleaning') return 0;
    return SETTINGS.baseCleanPerSec + likeBoost();
  }
  function randInFloor(margin) {
    return {
      x: FLOOR.x + margin + Math.random() * (FLOOR.w - margin * 2),
      y: FLOOR.y + margin + Math.random() * (FLOOR.h - margin * 2)
    };
  }
  function addSpot(kind, amount, name, viewer, pos) {
    var p = pos || randInFloor(50);
    var spot = { x: p.x, y: p.y, startingAmount: amount, r: 26 + Math.min(46, Math.sqrt(amount) * 3.2), amount: amount, kind: kind, name: name || null, viewer: viewer || null };
    state.spots.push(spot);
    return spot;
  }
  function spawnFloor(dirtTotal) {
    state.spots = [];
    cleanMarks = [];
    var weights = Array.from({ length: SETTINGS.initialSpots }, function () { return .7 + Math.random() * .6; });
    var sum = weights.reduce(function (total, weight) { return total + weight; }, 0);
    weights.forEach(function (weight) { addSpot('dirt', dirtTotal * weight / sum); });
  }
  function cleanSpotAt(x, y, radius, rate, dt, viewer) {
    // Clean the dirtiest spot within radius of (x, y); returns dirt cleaned.
    var best = null;
    for (var i = 0; i < state.spots.length; i++) {
      var s = state.spots[i];
      var d = Math.hypot(s.x - x, s.y - y);
      if (d < radius + s.r && (!best || s.amount > best.amount)) best = s;
    }
    if (!best) return 0;
    var cleaned = Math.min(best.amount, rate * dt);
    best.amount -= cleaned;
    var now = Date.now();
    if (cleaned > 0 && (cleaned >= 5 || now - lastMarkAt > 110)) {
      cleanMarks.push({ x: x, y: y, r: Math.min(radius, 119), at: now });
      if (cleanMarks.length > 44) cleanMarks.shift();
      lastMarkAt = now;
    }
    state.cleanedTotal += cleaned;
    if (viewer) state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + cleaned;
    if (best.amount <= 0) {
      if (best.kind === 'crumbs' && best.name) {
        feed.push({ viewer: best.viewer, text: '🍪 ' + best.name + '\'s crumbs collected!' });
        TikLive.audio.pop();
      }
      state.spots.splice(state.spots.indexOf(best), 1);
    }
    return cleaned;
  }
  function nearestSpot(x, y) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < state.spots.length; i++) {
      var s = state.spots[i];
      var d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }
  function moveToward(o, tx, ty, speed, dt) {
    var dx = tx - o.x, dy = ty - o.y;
    var d = Math.hypot(dx, dy);
    if (d < 4) return true;
    var step = Math.min(d, speed * dt);
    o.x += dx / d * step;
    o.y += dy / d * step;
    o.angle = Math.atan2(dy, dx);
    return d - step < 4;
  }
  function topList(map, n) {
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, n)
      .map(function (k) { return k + ' (' + TikLive.fmtNum(Math.round(map[k])) + ')'; }).join('  •  ') || '';
  }
  function save() {
    store.save({ dirtTotal: state.dirtTotal, round: state.round, wins: state.wins, spots: state.spots.map(function (s) { return { x: s.x, y: s.y, r: s.r, amount: s.amount, startingAmount: s.startingAmount, kind: s.kind, name: s.name }; }) });
  }

  // ------------------------------------------------------------ win flow
  function winFloor() {
    state.phase = 'won';
    state.wonAt = Date.now();
    state.wins++;
    var secs = Math.round((Date.now() - state.roundStartedAt) / 1000);
    document.getElementById('rc-overlay-sub').textContent =
      'Floor ' + state.round + ' spotless in ' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') +
      ' — ' + TikLive.fmtNum(Math.round(state.cleanedTotal)) + ' dirt cleaned!';
    document.getElementById('rc-overlay-top').innerHTML =
      '<div class="rc-ov-head">TOP HELPERS</div><div class="rc-ov-row">' + TikLive.escapeHtml(topList(state.helpers, 3) || '—') + '</div>' +
      '<div class="rc-ov-head">TOP SABOTEURS</div><div class="rc-ov-row">' + TikLive.escapeHtml(topList(state.saboteurs, 3) || '—') + '</div>';
    document.getElementById('rc-overlay-note').textContent = 'Next floor spawns in ' + SETTINGS.winSeconds + 's — 25% dirtier!';
    overlayEl.classList.remove('hidden');
    statusEl.textContent = '✨ Floor ' + state.round + ' spotless!';
    TikLive.audio.fanfare();
    save();
  }
  function nextFloor() {
    state.round++;
    state.dirtTotal = Math.round(state.dirtTotal * SETTINGS.roundScale);
    state.phase = 'cleaning';
    state.roundStartedAt = Date.now();
    state.cleanedTotal = 0;
    state.helpers = {};
    state.saboteurs = {};
    state.minis = [];
    state.mopCrewUntil = 0;
    state.scrubberUntil = 0;
    state.trashRainUntil = 0;
    state.falling = [];
    state.jammedUntil = 0;
    spawnFloor(state.dirtTotal);
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Floor ' + state.round + ' — ' + TikLive.fmtNum(state.dirtTotal) + ' dirt to clean!';
    save();
  }
  function checkWin() {
    if (state.phase !== 'cleaning') return;
    if (totalDirt() <= 0 && !isTrashRaining() && !state.falling.length) winFloor();
  }

  // ------------------------------------------------------------ gift effects
  function doMiniRobot(viewer) {
    var p = randInFloor(60);
    state.minis.push({ x: p.x, y: p.y, viewer: viewer, until: Date.now() + SETTINGS.miniRobotSeconds * 1000 });
    feed.push({ viewer: viewer, text: '🤖 mini robot on the job for ' + SETTINGS.miniRobotSeconds + 's!' });
    TikLive.audio.pop();
  }
  function doMud(viewer) {
    addSpot('mud', SETTINGS.mudDirt, null, viewer);
    state.saboteurs[viewer.name] = (state.saboteurs[viewer.name] || 0) + SETTINGS.mudDirt;
    feed.push({ viewer: viewer, text: '💩 MUD! +' + SETTINGS.mudDirt + ' dirt!' });
    TikLive.audio.thud();
  }
  function doMopCrew(viewer) {
    state.mopCrewUntil = Date.now() + SETTINGS.mopCrewSeconds * 1000;
    state.mopX = FLOOR.x + 80;
    state.mopDir = 1;
    feed.push({ viewer: viewer, text: '🧹 MOP CREW sweeping for ' + SETTINGS.mopCrewSeconds + 's!' });
    TikLive.audio.beep(900, 120);
  }
  function doTrashRain(viewer) {
    state.trashRainUntil = Date.now() + SETTINGS.trashRainSeconds * 1000;
    state.trashNextAt = Date.now();
    feed.push({ viewer: viewer, text: '🗑️ TRASH RAIN for ' + SETTINGS.trashRainSeconds + 's!' });
    TikLive.audio.thud();
  }
  function doSockJam(viewer) {
    state.jammedUntil = Date.now() + SETTINGS.sockJamSeconds * 1000;
    feed.push({ viewer: viewer, text: '🧦 SOCK JAM! Robot stuck for ' + SETTINGS.sockJamSeconds + 's!' });
    TikLive.audio.sad();
  }
  function doScrubber(viewer) {
    state.scrubberUntil = Date.now() + SETTINGS.scrubberSeconds * 1000;
    state.scrubber.x = FLOOR.x + 120;
    state.scrubber.y = FLOOR.y + FLOOR.h / 2;
    feed.push({ viewer: viewer, text: '🧽 FLOOR SCRUBBER! Huge clean for ' + SETTINGS.scrubberSeconds + 's!' });
    TikLive.audio.chaChing();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var now = Date.now();
    state.viewers[ev.viewer.name] = ev.viewer;
    var last = state.crumbsAt[ev.viewer.name] || 0;
    if (now - last < SETTINGS.crumbsCooldownMs) {
      feed.push({ viewer: ev.viewer, text: 'crumbs on cooldown — ' + Math.ceil((SETTINGS.crumbsCooldownMs - (now - last)) / 1000) + 's left 🍪' });
      return;
    }
    state.crumbsAt[ev.viewer.name] = now;
    addSpot('crumbs', SETTINGS.crumbsDirt, ev.viewer.name, ev.viewer);
    feed.push({ viewer: ev.viewer, text: 'dropped a crumbs spot! 🍪' });
    TikLive.audio.pop();
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (Date.now() >= state.likePowerUntil) state.likePower = 0;
    state.likePower += n * SETTINGS.likeCleanPerLike;
    state.likePowerUntil = Date.now() + SETTINGS.likePowerWindowMs;
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    if (!cooldowns.check('gift:' + ev.viewer.name, SETTINGS.giftCooldownMs)) return;
    var tier = ev.tier || TikLive.tier(ev.coins);
    queue.push({
      run: function () {
        if (tier === 'small') {
          // Alternate: mini robot (help) / mud (sabotage).
          if (state.smallGiftCount % 2 === 0) doMiniRobot(ev.viewer);
          else doMud(ev.viewer);
          state.smallGiftCount++;
        } else if (tier === 'medium') {
          // Cycle: mop crew -> trash rain -> sock jam.
          var step = state.medGiftCount % 3;
          if (step === 0) doMopCrew(ev.viewer);
          else if (step === 1) doTrashRain(ev.viewer);
          else doSockJam(ev.viewer);
          state.medGiftCount++;
        } else {
          doScrubber(ev.viewer);
          state.largeGiftCount++;
        }
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    // Sparkle clean burst: instantly clean dirt nearest the robot.
    var cleaned = cleanSpotAt(state.robot.x, state.robot.y, 400, SETTINGS.followSparkleDirt, 1, ev.viewer);
    feed.push({ viewer: ev.viewer, text: 'followed — ✨ sparkle clean' + (cleaned > 0 ? '!' : ' (floor already spotless here)') });
    TikLive.audio.beep(1200, 150);
    checkWin();
  });
  TikLive.on('share', function (ev) {
    for (var i = 0; i < 24; i++) {
      state.confetti.push({ x: 540 + (Math.random() - 0.5) * 500, y: 100 + Math.random() * 200, vx: (Math.random() - 0.5) * 120, vy: 60 + Math.random() * 140, color: ['#f59e0b', '#22d3ee', '#f472b6', '#34d399'][i % 4] });
    }
    feed.push({ viewer: ev.viewer, text: 'shared the stream! 🎊' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined! Comment to drop YOUR crumbs spot 🍪' });
  });

  // ------------------------------------------------------------ main loop
  function tick() {
    var now = Date.now();
    var dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    if (TikLive.isConnected()) {
      if (state.phase === 'won') {
        document.getElementById('rc-overlay-note').textContent =
          'Next floor spawns in ' + Math.max(0, Math.ceil((SETTINGS.winSeconds * 1000 - (now - state.wonAt)) / 1000)) + 's — 25% dirtier!';
        if (now - state.wonAt >= SETTINGS.winSeconds * 1000) nextFloor();
      } else {
        // --- main robot: seek nearest dirt, clean on contact (jammed = stopped)
        if (!isJammed()) {
          var target = nearestSpot(state.robot.x, state.robot.y);
          if (target) {
            moveToward(state.robot, target.x, target.y, SETTINGS.robotSpeed, dt);
            cleanSpotAt(state.robot.x, state.robot.y, 46, cleanRate(), dt, null);
          } else {
            // no dirt: slow wander so it still looks alive
            if (!state.robot.target || Math.hypot(state.robot.target.x - state.robot.x, state.robot.target.y - state.robot.y) < 10) {
              var p = randInFloor(80);
              state.robot.target = p;
            }
            moveToward(state.robot, state.robot.target.x, state.robot.target.y, SETTINGS.robotSpeed * 0.4, dt);
          }
        }
        // --- mini robots keep working even while the main robot is jammed
        state.minis = state.minis.filter(function (m) { return now < m.until; });
        state.minis.forEach(function (m) {
          var t = nearestSpot(m.x, m.y);
          if (t) {
            moveToward(m, t.x, t.y, SETTINGS.miniRobotSpeed, dt);
            cleanSpotAt(m.x, m.y, 34, SETTINGS.miniRobotCleanPerSec, dt, m.viewer);
          }
        });
        // --- mop crew: wide band sweeping back and forth
        if (now < state.mopCrewUntil) {
          state.mopX += state.mopDir * 260 * dt;
          if (state.mopX > FLOOR.x + FLOOR.w - 60) state.mopDir = -1;
          if (state.mopX < FLOOR.x + 60) state.mopDir = 1;
          var mopY = FLOOR.y + FLOOR.h / 2 + Math.sin(now / 700) * 180;
          for (var mi = -1; mi <= 1; mi++) cleanSpotAt(state.mopX, mopY + mi * 70, 60, SETTINGS.mopCrewCleanPerSec, dt, null);
        }
        // --- floor scrubber: big machine, huge radius
        if (now < state.scrubberUntil) {
          state.scrubber.x += 200 * dt;
          state.scrubber.y = FLOOR.y + FLOOR.h / 2 + Math.sin(state.scrubber.x / 160) * 260;
          state.scrubber.angle = Math.sin(now / 500) * 0.3;
          cleanSpotAt(state.scrubber.x, state.scrubber.y, SETTINGS.scrubberRadius, SETTINGS.scrubberCleanPerSec, dt, null);
          if (state.scrubber.x > FLOOR.x + FLOOR.w - 80) state.scrubber.x = FLOOR.x + 80;
        }
        // --- trash rain: pieces fall, each landing adds a dirt spot
        if (isTrashRaining()) {
          if (now >= state.trashNextAt) {
            state.trashNextAt = now + SETTINGS.trashRainIntervalMs;
            state.falling.push({ x: FLOOR.x + 40 + Math.random() * (FLOOR.w - 80), y: -20, vy: 420 + Math.random() * 200 });
          }
        }
        state.falling.forEach(function (f) { f.y += f.vy * dt; });
        var landed = state.falling.filter(function (f) { return f.y >= FLOOR.y + FLOOR.h - 30; });
        state.falling = state.falling.filter(function (f) { return f.y < FLOOR.y + FLOOR.h - 30; });
        landed.forEach(function (f) {
          addSpot('trash', SETTINGS.trashPieceDirt, null, null, { x: f.x, y: FLOOR.y + FLOOR.h - 60 - Math.random() * 120 });
        });
        checkWin();
      }
      // confetti always falls
      state.confetti.forEach(function (c) { c.x += c.vx * dt; c.y += c.vy * dt; });
      state.confetti = state.confetti.filter(function (c) { return c.y < 980; });
      if (now - lastSave > 15000) { lastSave = now; save(); }
    }
    updateHud();
    draw();
    requestAnimationFrame(tick);
  }

  function updateHud() {
    var dirt = totalDirt();
    dirtEl.textContent = TikLive.fmtNum(Math.ceil(dirt));
    roundEl.textContent = 'FLOOR ' + state.round;
    jamEl.textContent = isJammed() ? '🧦 JAMMED! ' + Math.ceil((state.jammedUntil - Date.now()) / 1000) + 's' : '';
    var done = state.dirtTotal > 0 ? Math.max(0, Math.min(100, (state.dirtTotal - dirt) / state.dirtTotal * 100)) : 100;
    barFill.style.width = done + '%';
    var now = Date.now();
    var rate = (isJammed() ? 0 : cleanRate()) + state.minis.length * SETTINGS.miniRobotCleanPerSec;
    if (now < state.mopCrewUntil) rate += SETTINGS.mopCrewCleanPerSec * 3;
    if (now < state.scrubberUntil) rate += SETTINGS.scrubberCleanPerSec;
    rateEl.textContent = 'Cleaning power: ' + (Math.round(rate * 10) / 10) + '/s' +
      (state.minis.length ? ' • 🤖x' + state.minis.length : '') +
      (Date.now() < state.mopCrewUntil ? ' • 🧹 mop crew' : '') +
      (Date.now() < state.scrubberUntil ? ' • 🧽 scrubber' : '') +
      (isTrashRaining() ? ' • 🗑️ trash rain!' : '');
  }

  // ------------------------------------------------------------ drawing
  function draw() {
    var W = 1080, H = 960;
    ctx.clearRect(0, 0, W, H);
    // supermarket floor tiles
    var tiles = ['#e8e1d5', '#e0e5d9', '#eae5db'];
    for (var row = 0; row < 11; row++) {
      for (var col = 0; col < 12; col++) {
        ctx.fillStyle = tiles[(col * 7 + row) % tiles.length];
        ctx.fillRect(col * 90, row * 90, 90, 90);
      }
    }
    ctx.strokeStyle = '#cfc4ae';
    ctx.lineWidth = 2;
    for (var tx = 0; tx <= W; tx += 90) { ctx.beginPath(); ctx.moveTo(tx, 0); ctx.lineTo(tx, H); ctx.stroke(); }
    for (var ty = 0; ty <= H; ty += 90) { ctx.beginPath(); ctx.moveTo(0, ty); ctx.lineTo(W, ty); ctx.stroke(); }
    // shelves along top and bottom edges
    ctx.fillStyle = '#8b5e3c';
    ctx.fillRect(0, 0, W, 34);
    ctx.fillRect(0, H - 34, W, 34);
    var shelfColors = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#a855f7'];
    for (var s = 0; s < 5; s++) {
      ctx.fillStyle = shelfColors[s];
      ctx.fillRect(40 + s * 210, 6, 150, 22);
      ctx.fillRect(40 + s * 210, H - 28, 150, 22);
    }
    // Wet tracks appear where dirt is actually lifted and evaporate as the floor dries.
    var clock = Date.now();
    cleanMarks = cleanMarks.filter(function (mark) { return clock - mark.at < 1800; });
    cleanMarks.forEach(function (mark) {
      var age = (clock - mark.at) / 1800;
      ctx.fillStyle = 'rgba(119,170,157,' + (1 - age) * .17 + ')';
      ctx.beginPath(); ctx.ellipse(mark.x, mark.y, mark.r, mark.r * .55, 0, 0, Math.PI * 2); ctx.fill();
      if (!motion.matches && age < .27) {
        ctx.strokeStyle = '#f5ffef'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(mark.x - 7, mark.y); ctx.lineTo(mark.x + 7, mark.y);
        ctx.moveTo(mark.x, mark.y - 7); ctx.lineTo(mark.x, mark.y + 7); ctx.stroke();
      }
    });
    // dirt spots
    state.spots.forEach(function (sp) {
      var radius = sp.r * (.32 + .68 * Math.sqrt(sp.amount / (sp.startingAmount || sp.amount || 1)));
      if (sp.kind === 'mud') {
        ctx.fillStyle = 'rgba(101, 67, 33, 0.85)';
      } else if (sp.kind === 'trash') {
        ctx.fillStyle = 'rgba(120, 113, 108, 0.9)';
      } else {
        ctx.fillStyle = 'rgba(139, 90, 43, 0.8)';
      }
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, radius, radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(sp.x - radius * .3, sp.y - radius * .2, radius * .45, radius * .3, 0, 0, Math.PI * 2);
      ctx.fill();
      if (sp.kind === 'crumbs') {
        ctx.fillStyle = '#78350f';
        for (var c = 0; c < 6; c++) {
          ctx.beginPath();
          ctx.arc(sp.x + Math.cos(c * 1.05) * sp.r * 0.5, sp.y + Math.sin(c * 1.05) * sp.r * 0.35, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#451a03';
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🍪 ' + (sp.name || '').slice(0, 12), sp.x, sp.y + sp.r + 26);
        ctx.textAlign = 'left';
      }
      if (sp.kind === 'trash') {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '26px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🗑️', sp.x, sp.y + 9);
        ctx.textAlign = 'left';
      }
    });
    // falling trash
    state.falling.forEach(function (f) {
      ctx.fillStyle = '#57534e';
      ctx.font = '34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🗑️', f.x, f.y);
      ctx.textAlign = 'left';
    });
    // mop crew (three mops in a band)
    if (Date.now() < state.mopCrewUntil) {
      var mopY = FLOOR.y + FLOOR.h / 2 + Math.sin(Date.now() / 700) * 180;
      for (var mi = -1; mi <= 1; mi++) {
        ctx.save();
        ctx.translate(state.mopX, mopY + mi * 70);
        ctx.rotate(Math.sin(Date.now() / 300 + mi) * 0.25);
        ctx.fillStyle = '#92400e';
        ctx.fillRect(-4, -46, 8, 60);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(-26, 10, 52, 16);
        ctx.fillStyle = '#7dd3fc';
        for (var br = -22; br <= 22; br += 8) ctx.fillRect(br, 24, 5, 16);
        ctx.restore();
      }
    }
    // floor scrubber (big machine)
    if (Date.now() < state.scrubberUntil) {
      ctx.save();
      ctx.translate(state.scrubber.x, state.scrubber.y);
      ctx.rotate(state.scrubber.angle);
      ctx.fillStyle = '#1e40af';
      ctx.beginPath(); ctx.arc(0, 0, 78, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath(); ctx.arc(0, 0, 58, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🧽', 0, 10);
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText('SCRUBBER', 0, -92);
      ctx.textAlign = 'left';
      ctx.restore();
    }
    // mini robots
    state.minis.forEach(function (m) {
      drawRobot(m.x, m.y, m.angle || 0, 30, '#0ea5e9');
      ctx.fillStyle = '#0c4a6e';
      ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText((m.viewer.name || '').slice(0, 12), m.x, m.y - 42);
      ctx.textAlign = 'left';
    });
    // main robot
    drawRobot(state.robot.x, state.robot.y, state.robot.angle, 46, '#dc2626', isJammed());
    if (isJammed()) {
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🧦 JAMMED!', state.robot.x, state.robot.y - 62);
      ctx.textAlign = 'left';
    }
    // confetti
    state.confetti.forEach(function (c) {
      ctx.fillStyle = c.color;
      ctx.fillRect(c.x, c.y, 10, 16);
    });
  }
  function drawRobot(x, y, angle, r, color, jammed) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = '#36464258';
    ctx.beginPath(); ctx.ellipse(0, r * .57, r * 1.08, r * .72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(angle);
    ctx.save();
    ctx.translate(r * .67, r * .43);
    if (!jammed && !motion.matches) ctx.rotate(Date.now() / 68);
    ctx.strokeStyle = jammed ? '#a65138' : '#3b6968';
    ctx.lineWidth = 3.5;
    for (var arm = 0; arm < 3; arm++) {
      ctx.rotate(Math.PI * 2 / 3);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * .5, r * .13); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#263844';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    var shell = ctx.createRadialGradient(-r * .24, -r * .39, 1, 0, 0, r);
    shell.addColorStop(0, '#fffafd'); shell.addColorStop(.47, color); shell.addColorStop(1, '#243949');
    ctx.fillStyle = shell;
    ctx.beginPath(); ctx.arc(0, 0, r * .91, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d3951';
    ctx.beginPath(); ctx.roundRect(-r * .54, -r * .52, r * .93, r * 1.04, 7); ctx.fill();
    ctx.fillStyle = jammed ? '#ffb260' : '#bafed3';
    ctx.fillRect(r * .17, -r * .29, r * .11, r * .58);
    ctx.strokeStyle = '#89aabf'; ctx.lineWidth = 2;
    for (var line = -1; line <= 1; line++) {
      ctx.beginPath(); ctx.moveTo(-r * .36, line * r * .2); ctx.lineTo(0, line * r * .2); ctx.stroke();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ boot
  if (saved.spots && saved.spots.length) {
    state.spots = saved.spots;
    state.dirtTotal = saved.dirtTotal || SETTINGS.startDirt;
  } else {
    spawnFloor(state.dirtTotal);
  }
  statusEl.textContent = 'Floor ' + state.round + ' — ' + TikLive.fmtNum(state.dirtTotal) + ' dirt to clean!';

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'hello!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 60 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'clean it!' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, round: state.round, phase: state.phase,
        dirt: Math.ceil(totalDirt()), dirtTotal: state.dirtTotal,
        jammed: isJammed(), trashRaining: isTrashRaining(),
        miniRobots: state.minis.length, mopCrew: Date.now() < state.mopCrewUntil,
        scrubber: Date.now() < state.scrubberUntil,
        spots: state.spots.length, crumbs: state.spots.filter(function (s) { return s.kind === 'crumbs'; }).length,
        smallGiftCount: state.smallGiftCount, medGiftCount: state.medGiftCount, largeGiftCount: state.largeGiftCount,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        cleanedTotal: Math.round(state.cleanedTotal), wins: state.wins,
        viewersJoined: Object.keys(state.viewers).length
      };
    },
    reset: function () {
      state.round = 1;
      state.dirtTotal = SETTINGS.startDirt;
      state.phase = 'cleaning';
      state.roundStartedAt = Date.now();
      state.cleanedTotal = 0;
      state.wins = 0;
      state.jammedUntil = 0;
      state.likePower = 0;
      state.smallGiftCount = 0;
      state.medGiftCount = 0;
      state.largeGiftCount = 0;
      state.minis = [];
      state.mopCrewUntil = 0;
      state.scrubberUntil = 0;
      state.trashRainUntil = 0;
      state.falling = [];
      state.confetti = [];
      state.helpers = {};
      state.saboteurs = {};
      state.crumbsAt = {};
      state.viewers = {};
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.robot = { x: 540, y: 480, angle: 0, target: null };
      overlayEl.classList.add('hidden');
      store.clear();
      spawnFloor(state.dirtTotal);
      statusEl.textContent = 'Floor ' + state.round + ' — ' + TikLive.fmtNum(state.dirtTotal) + ' dirt to clean!';
    }
  });

  requestAnimationFrame(tick);
})();
