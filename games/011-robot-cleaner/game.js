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

  var FLOOR = { x: 110, y: 330, w: 860, h: 850 }; // dirt-playable area inside the canvas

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
    scrubber: { x: 540, y: 755, angle: 0 },
    trashRainUntil: 0,
    trashNextAt: 0,
    falling: [],                 // {x,y,vy}
    confetti: [],
    robot: { x: 540, y: 755, angle: 0, target: null },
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
  // ---- pass-2 juice: floaters, gravity particles, shake, combo, callouts
  var floaters = [], jparts = [], shakeUntil = 0, shakeMag = 0;
  var heroShown = null, lastEventAt = Date.now(), eventCount = 0;
  var streak = 0, streakUntil = 0, squashUntil = 0, moodUntil = 0, moodKind = '';
  var calloutEl = document.getElementById('rc-callout');
  var comboEl = document.getElementById('rc-combo');
  var ctaEl = document.getElementById('rc-cta');
  var calloutTimer = null, tensionKey = '';
  function floater(x, y, text, color, size) {
    floaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 40, at: Date.now() });
    if (floaters.length > 14) floaters.shift();
  }
  function burst(x, y, n, colors, power, grav, shape) {
    if (motion.matches) n = Math.min(n, 4);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random()) * (power || 260);
      jparts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 160,
        grav: grav == null ? 620 : grav, at: Date.now(), life: 650 + Math.random() * 650,
        size: 5 + Math.random() * 9, color: colors[i % colors.length], shape: shape || 'dot', rot: Math.random() * 6 });
    }
    if (jparts.length > 240) jparts.splice(0, jparts.length - 240);
  }
  function shake(mag, ms) { if (!motion.matches) { shakeMag = mag; shakeUntil = Date.now() + ms; } }
  function callout(text, good, ms) {
    calloutEl.textContent = text;
    calloutEl.className = 'show' + (good ? ' good' : '');
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(function () { calloutEl.className = 'hidden'; }, ms || 2400);
  }
  function bumpStreak(label) {
    var now = Date.now();
    streak = now < streakUntil ? streak + 1 : 1;
    streakUntil = now + 6000;
    if (streak >= 2) {
      comboEl.textContent = '🧹 CLEAN STREAK x' + streak;
      comboEl.className = 'show';
      floater(state.robot.x, state.robot.y - 210, 'STREAK x' + streak + '!', '#fde68a', 46);
      TikLive.audio.beep(620 + streak * 90, 110); // rising pitch per combo step
    }
  }
  function breakStreak() { streak = 0; comboEl.className = 'hidden'; }
  function noteEvent() { lastEventAt = Date.now(); eventCount++; }
  var muteBtn = document.getElementById('rc-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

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
      floater(best.x, best.y - 40, '✨ CLEAN!', '#a7f3d0', 36);
      burst(best.x, best.y, 10, ['#fef9c3', '#a7f3d0', '#7dd3fc'], 220, 420, 'spark');
      if (best.kind === 'crumbs' && best.name) {
        feed.push({ viewer: best.viewer, text: '🍪 ' + best.name + '\'s crumbs collected!' });
        floater(best.x, best.y - 92, best.name + ' collected!', '#fde68a', 38);
        TikLive.audio.pop(); bumpStreak();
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
    burst(540, 500, 90, ['#f59e0b', '#22d3ee', '#f472b6', '#34d399', '#fde68a'], 520, 700, 'rect');
    burst(state.robot.x, state.robot.y - 120, 40, ['#fef9c3', '#a7f3d0'], 380, 500, 'spark');
    shake(7, 420); callout('✨ FLOOR SPOTLESS! ✨', true, 3200);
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
    state.minis.push({ x: p.x, y: p.y, viewer: viewer, until: Date.now() + SETTINGS.miniRobotSeconds * 1000, bornAt: Date.now() });
    floater(p.x, p.y - 110, '🤖 +' + viewer.name, '#7dd3fc', 40);
    burst(p.x, p.y, 16, ['#7dd3fc', '#fef9c3'], 260, 500, 'spark'); bumpStreak();
    feed.push({ viewer: viewer, text: '🤖 mini robot on the job for ' + SETTINGS.miniRobotSeconds + 's!' });
    TikLive.audio.pop();
  }
  function doMud(viewer) {
    var mudSpot = addSpot('mud', SETTINGS.mudDirt, null, viewer);
    floater(mudSpot.x, mudSpot.y - 70, '+' + SETTINGS.mudDirt + ' MUD!', '#fca5a5', 48);
    burst(mudSpot.x, mudSpot.y, 26, ['#92400e', '#78350f', '#b45309'], 340, 780, 'dot');
    shake(10, 380); breakStreak(); moodKind = 'worried'; moodUntil = Date.now() + 2600;
    state.saboteurs[viewer.name] = (state.saboteurs[viewer.name] || 0) + SETTINGS.mudDirt;
    feed.push({ viewer: viewer, text: '💩 MUD! +' + SETTINGS.mudDirt + ' dirt!' });
    TikLive.audio.thud();
  }
  function doMopCrew(viewer) {
    state.mopCrewUntil = Date.now() + SETTINGS.mopCrewSeconds * 1000;
    state.mopX = FLOOR.x + 80;
    state.mopDir = 1;
    callout('🧹 MOP CREW INCOMING!', true); bumpStreak();
    feed.push({ viewer: viewer, text: '🧹 MOP CREW sweeping for ' + SETTINGS.mopCrewSeconds + 's!' });
    TikLive.audio.beep(900, 120);
  }
  function doTrashRain(viewer) {
    state.trashRainUntil = Date.now() + SETTINGS.trashRainSeconds * 1000;
    state.trashNextAt = Date.now();
    callout(totalDirt() < state.dirtTotal * 0.2 ? '⚠️ WIN AT RISK — TRASH RAIN!' : '🗑️ TRASH RAIN!');
    shake(6, 300); breakStreak(); moodKind = 'worried'; moodUntil = Date.now() + 3000;
    feed.push({ viewer: viewer, text: '🗑️ TRASH RAIN for ' + SETTINGS.trashRainSeconds + 's!' });
    TikLive.audio.thud();
  }
  function doSockJam(viewer) {
    state.jammedUntil = Date.now() + SETTINGS.sockJamSeconds * 1000;
    callout('🧦 SOCK JAM! ROBO IS STUCK!'); shake(12, 450); breakStreak();
    floater(state.robot.x, state.robot.y - 220, '🧦 JAMMED!', '#fca5a5', 54);
    feed.push({ viewer: viewer, text: '🧦 SOCK JAM! Robot stuck for ' + SETTINGS.sockJamSeconds + 's!' });
    TikLive.audio.sad();
  }
  function doScrubber(viewer) {
    state.scrubberUntil = Date.now() + SETTINGS.scrubberSeconds * 1000;
    state.scrubber.x = FLOOR.x + 120;
    state.scrubber.y = FLOOR.y + FLOOR.h / 2;
    callout('🧽 FLOOR SCRUBBER!!', true, 3000); shake(8, 400); bumpStreak();
    burst(state.scrubber.x, state.scrubber.y, 42, ['#a7f3d0', '#7dd3fc', '#fef9c3'], 430, 560, 'spark');
    feed.push({ viewer: viewer, text: '🧽 FLOOR SCRUBBER! Huge clean for ' + SETTINGS.scrubberSeconds + 's!' });
    TikLive.audio.chaChing();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    noteEvent();
    var now = Date.now();
    state.viewers[ev.viewer.name] = ev.viewer;
    var last = state.crumbsAt[ev.viewer.name] || 0;
    if (now - last < SETTINGS.crumbsCooldownMs) {
      feed.push({ viewer: ev.viewer, text: 'crumbs on cooldown — ' + Math.ceil((SETTINGS.crumbsCooldownMs - (now - last)) / 1000) + 's left 🍪' });
      return;
    }
    state.crumbsAt[ev.viewer.name] = now;
    var crumbSpot = addSpot('crumbs', SETTINGS.crumbsDirt, ev.viewer.name, ev.viewer);
    floater(crumbSpot.x, crumbSpot.y - 66, '🍪 ' + ev.viewer.name, '#fde68a', 38);
    burst(crumbSpot.x, crumbSpot.y, 12, ['#d97706', '#fbbf24', '#fff7ed'], 240, 700, 'dot');
    feed.push({ viewer: ev.viewer, text: 'dropped a crumbs spot! 🍪' });
    TikLive.audio.pop();
    save();
  });
  TikLive.on('like', function (ev) {
    noteEvent();
    var n = ev.count || 1;
    if (n >= 20) floater(state.robot.x, state.robot.y - 200, '❤️ TURBO x' + n, '#f9a8d4', 42);
    state.totalLikes += n;
    if (Date.now() >= state.likePowerUntil) state.likePower = 0;
    state.likePower += n * SETTINGS.likeCleanPerLike;
    state.likePowerUntil = Date.now() + SETTINGS.likePowerWindowMs;
  });
  TikLive.on('gift', function (ev) {
    noteEvent();
    state.totalGifts++;
    // anticipation: Robo crouches (squash) + rising tier pitch before the job lands
    squashUntil = Date.now() + 420;
    var anticipTier = ev.tier || TikLive.tier(ev.coins);
    TikLive.audio.beep(anticipTier === 'large' ? 980 : anticipTier === 'medium' ? 760 : 560, 130);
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
    noteEvent(); bumpStreak();
    burst(state.robot.x, state.robot.y - 60, 22, ['#fef9c3', '#f9a8d4', '#a7f3d0'], 330, 460, 'spark');
    floater(state.robot.x, state.robot.y - 210, '✨ SPARKLE CLEAN', '#fef9c3', 42);
    // Sparkle clean burst: instantly clean dirt nearest the robot.
    var cleaned = cleanSpotAt(state.robot.x, state.robot.y, 400, SETTINGS.followSparkleDirt, 1, ev.viewer);
    feed.push({ viewer: ev.viewer, text: 'followed — ✨ sparkle clean' + (cleaned > 0 ? '!' : ' (floor already spotless here)') });
    TikLive.audio.beep(1200, 150);
    checkWin();
  });
  TikLive.on('share', function (ev) {
    noteEvent(); bumpStreak(); TikLive.audio.chaChing();
    for (var i = 0; i < 24; i++) {
      state.confetti.push({ x: 540 + (Math.random() - 0.5) * 500, y: 100 + Math.random() * 200, vx: (Math.random() - 0.5) * 120, vy: 60 + Math.random() * 140, color: ['#f59e0b', '#22d3ee', '#f472b6', '#34d399'][i % 4] });
    }
    feed.push({ viewer: ev.viewer, text: 'shared the stream! 🎊' });
  });
  TikLive.on('join', function (ev) {
    noteEvent();
    floater(state.robot.x, state.robot.y - 210, '👋 ' + ev.viewer.name + '!', '#bae6fd', 40);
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
          var ly = FLOOR.y + FLOOR.h - 60 - Math.random() * 120;
          addSpot('trash', SETTINGS.trashPieceDirt, null, null, { x: f.x, y: ly });
          burst(f.x, ly, 8, ['#a8a29e', '#d6d3d1'], 190, 520, 'dot');
          floater(f.x, ly - 56, '+' + SETTINGS.trashPieceDirt, '#fca5a5', 34);
        });
        if (landed.length) shake(4, 180);
        checkWin();
      }
      // confetti always falls
      state.confetti.forEach(function (c) { c.x += c.vx * dt; c.y += c.vy * dt; });
      state.confetti = state.confetti.filter(function (c) { return c.y < 1340; });
      if (now - lastSave > 15000) { lastSave = now; save(); }
    }
    updateHud();
    draw();
    requestAnimationFrame(tick);
  }

  function updateHud() {
    var dirt = totalDirt();
    if (heroShown === null) heroShown = dirt;
    var prevShown = heroShown;
    heroShown += (dirt - heroShown) * 0.16; // count-up/down tween, never teleports
    if (Math.abs(dirt - heroShown) < 0.6) heroShown = dirt;
    dirtEl.textContent = TikLive.fmtNum(Math.ceil(heroShown));
    if (Math.abs(heroShown - prevShown) > 2.5) dirtEl.classList.add('rc-pop');
    else dirtEl.classList.remove('rc-pop');
    // persistent prompt teaches the NEXT gift job (alternation made visible)
    var nextSmall = state.smallGiftCount % 2 === 0 ? '🤖 mini robot' : '💩 MUD';
    var nextMed = ['🧹 mop crew', '🗑️ trash rain', '🧦 sock jam'][state.medGiftCount % 3];
    ctaEl.textContent = '💬 Comment = your crumbs 🍪  🎁 Next small = ' + nextSmall + '  🎁 Next medium = ' + nextMed + '  ❤️ Likes = turbo';
    var idle = Date.now() - lastEventAt > 18000;
    ctaEl.classList.toggle('rc-attract', idle || eventCount === 0);
    if (Date.now() > streakUntil && streak) breakStreak();
    // tension language, once per threshold crossing
    var frac = state.dirtTotal > 0 ? dirt / state.dirtTotal : 0;
    var helpTotal = Object.values(state.helpers).reduce(function (a, b) { return a + b; }, 0);
    var sabTotal = Object.values(state.saboteurs).reduce(function (a, b) { return a + b; }, 0);
    var tKey = state.phase !== 'cleaning' ? '' :
      frac <= 0.12 && frac > 0 ? 'finish' :
      helpTotal > 30 && sabTotal > 30 && Math.abs(helpTotal - sabTotal) < Math.max(helpTotal, sabTotal) * 0.12 ? 'race' : '';
    if (tKey && tKey !== tensionKey) {
      if (tKey === 'finish') callout('🔥 ALMOST SPOTLESS — FINISH IT!', true, 3000);
      else callout('⚔️ HELPERS vs SABOTEURS — TOO CLOSE!', false, 3000);
    }
    tensionKey = tKey;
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
  // Presentation only: a layered supermarket aisle. The hero vacuum and its
  // helpers are front-facing characters with faces, outfits and reactions;
  // dirt, mud, crumbs and trash are drawn props, never plain blobs.
  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  }
  function ell(x, y, rx, ry, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
  }
  function pill(text, x, y, bg, fg, size) {
    ctx.font = '900 ' + (size || 25) + 'px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 34;
    ctx.fillStyle = 'rgba(40,18,4,.28)'; rr(x - w / 2, y - (size || 25) * 0.78 + 4, w, (size || 25) * 1.55, 999); ctx.fill();
    ctx.fillStyle = bg; rr(x - w / 2, y - (size || 25) * 0.78, w, (size || 25) * 1.55, 999); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  }
  function sparkle(x, y, s, color, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha;
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(0, -s); ctx.quadraticCurveTo(s * .18, -s * .18, s, 0);
    ctx.quadraticCurveTo(s * .18, s * .18, 0, s);
    ctx.quadraticCurveTo(-s * .18, s * .18, -s, 0);
    ctx.quadraticCurveTo(-s * .18, -s * .18, 0, -s); ctx.fill(); ctx.restore();
  }
  function seeded(seed) { // deterministic 0..1 from a spot position
    var v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }
  var PRODUCT = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#eab308'];
  function drawProduct(x, y, w, h, i) {
    var c = PRODUCT[i % PRODUCT.length];
    ctx.fillStyle = 'rgba(0,0,0,.18)'; rr(x + 3, y + 4, w, h, 5); ctx.fill();
    if (i % 3 === 2) { // jar with lid
      ctx.fillStyle = c; rr(x + 3, y + 9, w - 6, h - 9, 7); ctx.fill();
      ctx.fillStyle = '#78350f'; rr(x + 1, y, w - 2, 11, 4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)'; rr(x + 7, y + h * .42, w - 14, h * .34, 3); ctx.fill();
      ctx.fillStyle = c; ell(x + w / 2, y + h * .59, w * .17, h * .1); ctx.fill();
    } else if (i % 3 === 1) { // can
      var g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, c); g.addColorStop(.35, '#ffffff'); g.addColorStop(.55, c); g.addColorStop(1, c);
      ctx.fillStyle = g; rr(x + 4, y + 4, w - 8, h - 4, 6); ctx.fill();
      ctx.fillStyle = '#d6d3d1'; ell(x + w / 2, y + 6, w / 2 - 4, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(x + 8, y + h * .4, w - 16, h * .26);
    } else { // cereal-style box
      ctx.fillStyle = c; rr(x, y, w, h, 4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.92)'; rr(x + 5, y + 7, w - 10, h * .3, 3); ctx.fill();
      ctx.fillStyle = c; ctx.font = '900 ' + Math.round(w * .34) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('★', x + w / 2, y + 7 + h * .27); ctx.textAlign = 'left';
      ctx.fillStyle = '#fff7ed'; ell(x + w / 2, y + h * .68, w * .3, h * .17); ctx.fill();
      ctx.fillStyle = '#d97706'; ell(x + w / 2, y + h * .66, w * .22, h * .11); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x + 3, y + 3, 4, h - 8);
  }
  function drawShelfUnit(x, y, w, h, seed, dark) {
    ctx.fillStyle = dark ? '#5b3a22' : '#7c4a2d'; rr(x, y, w, h, 10); ctx.fill();
    ctx.fillStyle = dark ? '#6d472b' : '#96603a'; rr(x + 6, y + 6, w - 12, h - 12, 8); ctx.fill();
    var rows = h > 400 ? 8 : 3;
    for (var r = 0; r < rows; r++) {
      var sy = y + 14 + r * (h - 24) / rows, sh = (h - 24) / rows;
      ctx.fillStyle = 'rgba(255,244,214,.16)'; ctx.fillRect(x + 10, sy, w - 20, sh - 14);
      var n = Math.max(3, Math.floor(w / 52));
      for (var i = 0; i < n; i++) {
        var pw = (w - 28) / n - 7;
        var ph = Math.min(sh - 26, 82); drawProduct(x + 14 + i * ((w - 28) / n), sy + sh - 16 - ph, pw, ph, seed + r * 7 + i * 3);
      }
      ctx.fillStyle = dark ? '#4a2e1a' : '#5f3a20'; ctx.fillRect(x + 4, sy + sh - 15, w - 8, 9);
      ctx.fillStyle = '#fde68a'; // price tags
      for (var t = 0; t < n; t++) ctx.fillRect(x + 20 + t * ((w - 28) / n), sy + sh - 14, 22, 7);
    }
  }
  function drawWall(now) {
    var g = ctx.createLinearGradient(0, 0, 0, 300);
    g.addColorStop(0, '#0f766e'); g.addColorStop(.7, '#14b8a6'); g.addColorStop(1, '#5eead4');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 300);
    ctx.fillStyle = 'rgba(255,255,255,.09)';
    for (var i = 0; i < 9; i++) ctx.fillRect(i * 130 + 30, 0, 44, 300);
    // hanging lamps + light cones
    [190, 540, 890].forEach(function (lx) {
      var cone = ctx.createLinearGradient(0, 60, 0, 430);
      cone.addColorStop(0, 'rgba(254,240,138,.34)'); cone.addColorStop(1, 'rgba(254,240,138,0)');
      ctx.fillStyle = cone; ctx.beginPath();
      ctx.moveTo(lx - 26, 62); ctx.lineTo(lx + 26, 62); ctx.lineTo(lx + 150, 430); ctx.lineTo(lx - 150, 430);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#134e4a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, 34); ctx.stroke();
      ctx.fillStyle = '#f59e0b'; ctx.beginPath();
      ctx.moveTo(lx - 42, 66); ctx.quadraticCurveTo(lx, 18, lx + 42, 66); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fef9c3'; ell(lx, 66, 30, 9); ctx.fill();
      sparkle(lx, 76, 13, '#fef08a', .8);
    });
    // back shelves + centre sign
    drawShelfUnit(26, 92, 330, 196, 3, false);
    drawShelfUnit(724, 92, 330, 196, 11, false);
    ctx.save(); ctx.translate(540, 128); ctx.rotate(Math.sin(now / 1400) * 0.012);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; rr(-168, -52 + 7, 336, 104, 22); ctx.fill();
    var sg = ctx.createLinearGradient(0, -52, 0, 52);
    sg.addColorStop(0, '#fffbeb'); sg.addColorStop(1, '#fde68a');
    ctx.fillStyle = sg; rr(-168, -52, 336, 104, 22); ctx.fill();
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = '#b91c1c'; ctx.font = '900 46px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('FRESH MART', 0, -2);
    ctx.fillStyle = '#92400e'; ctx.font = '900 27px system-ui, sans-serif';
    ctx.fillText('★ AISLE 3 • SPARKLE ★', 0, 36); ctx.textAlign = 'left'; ctx.restore();
    // bunting
    for (var b = 0; b < 14; b++) {
      var bx = 40 + b * 76, by = 22 + Math.sin(b / 13 * Math.PI) * 20;
      ctx.fillStyle = PRODUCT[b % PRODUCT.length];
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 40, by + 3); ctx.lineTo(bx + 20, by + 38);
      ctx.closePath(); ctx.fill();
    }
    // sale posters
    [[398, 248, '-50%', '#dc2626'], [656, 248, 'FRESH!', '#16a34a']].forEach(function (p) {
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(p[0] < 540 ? -0.06 : 0.06);
      ctx.fillStyle = '#fff'; rr(-64, -40, 128, 80, 8); ctx.fill();
      ctx.fillStyle = p[3]; ctx.font = '900 31px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(p[2], 0, 4);
      ctx.fillStyle = '#78716c'; ctx.font = '800 17px system-ui, sans-serif';
      ctx.fillText('TODAY ONLY', 0, 28); ctx.textAlign = 'left'; ctx.restore();
    });
  }
  function drawFloor(now) {
    var top = 288, H = 1320;
    var g = ctx.createLinearGradient(0, top, 0, H);
    g.addColorStop(0, '#e7dcc4'); g.addColorStop(.45, '#f3ead6'); g.addColorStop(1, '#e2d3b4');
    ctx.fillStyle = g; ctx.fillRect(0, top, 1080, H - top);
    // perspective tile rows
    var rows = [0, .06, .13, .21, .30, .40, .51, .63, .76, .90, 1];
    for (var r = 0; r < rows.length - 1; r++) {
      var y0 = top + rows[r] * (H - top), y1 = top + rows[r + 1] * (H - top);
      for (var c = 0; c < 8; c++) {
        if ((r + c) % 2) continue;
        var spread0 = 0.62 + rows[r] * 0.55, spread1 = 0.62 + rows[r + 1] * 0.55;
        var x00 = 540 + (c * 135 - 540) * spread0, x01 = 540 + ((c + 1) * 135 - 540) * spread0;
        var x10 = 540 + (c * 135 - 540) * spread1, x11 = 540 + ((c + 1) * 135 - 540) * spread1;
        ctx.fillStyle = 'rgba(180,150,105,.16)';
        ctx.beginPath(); ctx.moveTo(x00, y0); ctx.lineTo(x01, y0); ctx.lineTo(x11, y1); ctx.lineTo(x10, y1);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(160,130,90,.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, y1); ctx.lineTo(1080, y1); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(160,130,90,.35)';
    for (var v = 0; v <= 8; v++) {
      ctx.beginPath();
      ctx.moveTo(540 + (v * 135 - 540) * 0.62, top);
      ctx.lineTo(540 + (v * 135 - 540) * 1.17, H); ctx.stroke();
    }
    // glossy aisle shine + centre guide stripes
    var shine = ctx.createLinearGradient(300, 0, 780, 0);
    shine.addColorStop(0, 'rgba(255,255,255,0)'); shine.addColorStop(.5, 'rgba(255,255,255,.20)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine; ctx.fillRect(300, top, 480, H - top);
    ctx.fillStyle = 'rgba(245,158,11,.5)';
    for (var d = 0; d < 7; d++) {
      var dy = 360 + d * 135, dw = 10 + d * 3;
      rr(540 - dw / 2, dy, dw, 52 + d * 8, 8); ctx.fill();
    }
    // sparkle-zone floor decal
    ctx.save(); ctx.translate(540, 1032);
    ctx.strokeStyle = 'rgba(217,119,6,.4)'; ctx.lineWidth = 6;
    ell(0, 0, 252, 62); ctx.stroke();
    ctx.strokeStyle = 'rgba(20,184,166,.4)';
    ell(0, 0, 228, 50); ctx.stroke();
    ctx.fillStyle = 'rgba(146,64,14,.42)';
    ctx.font = '900 40px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('✦ SPARKLE ZONE ✦', 0, 14); ctx.textAlign = 'left';
    ctx.restore();
    // dust motes drifting in the light
    if (!motion.matches) {
      for (var m = 0; m < 26; m++) {
        var mx = (seeded(m * 3.1) * 1080 + now / 90 * (0.4 + seeded(m) )) % 1080;
        var my = 320 + ((seeded(m * 7.7) * 940 + now / 160) % 940);
        ctx.fillStyle = 'rgba(255,250,220,' + (0.16 + seeded(m * 2) * 0.25) + ')';
        ell(mx, my, 3.2, 3.2); ctx.fill();
      }
    }
  }
  function drawSideShelf(side) { // foreground framing shelves = depth
    var x = side < 0 ? -80 : 1014;
    ctx.save();
    ctx.fillStyle = 'rgba(60,32,12,.35)'; rr(x + (side < 0 ? 10 : -10), 300, 146, 1020, 14); ctx.fill();
    drawShelfUnit(x, 292, 146, 1028, side < 0 ? 23 : 41, true);
    ctx.restore();
  }
  function drawSpot(sp, now) {
    var frac = Math.max(0, Math.min(1, sp.amount / (sp.startingAmount || sp.amount || 1)));
    var radius = sp.r * (0.45 + 0.75 * Math.sqrt(frac)) * 1.12;
    var seed = sp.x * 0.37 + sp.y * 0.91;
    ctx.fillStyle = 'rgba(70,45,20,.20)';
    ell(sp.x, sp.y + radius * .34, radius * 1.05, radius * .34); ctx.fill();
    if (sp.kind === 'crumbs') {
      // a little pile of cookies with chips + crumbs scattered round
      for (var i = 0; i < 5; i++) {
        var a = seeded(seed + i) * Math.PI * 2, dd = radius * (0.15 + seeded(seed + i * 3) * 0.55);
        var cx = sp.x + Math.cos(a) * dd, cy = sp.y + Math.sin(a) * dd * .55;
        var cr = radius * (0.34 + seeded(seed + i * 5) * 0.2);
        ctx.fillStyle = '#b45309'; ell(cx, cy + 4, cr, cr * .72); ctx.fill();
        ctx.fillStyle = '#d97706'; ell(cx, cy, cr, cr * .72); ctx.fill();
        ctx.fillStyle = '#f59e0b'; ell(cx - cr * .25, cy - cr * .22, cr * .45, cr * .26); ctx.fill();
        ctx.fillStyle = '#451a03';
        for (var ch = 0; ch < 5; ch++) {
          ell(cx + (seeded(seed + i * 9 + ch) - .5) * cr * 1.2,
              cy + (seeded(seed + i * 13 + ch) - .5) * cr * .8, 4.4, 3.6); ctx.fill();
        }
      }
      ctx.fillStyle = '#92400e';
      for (var s2 = 0; s2 < 12; s2++) {
        var sa = seeded(seed + 40 + s2) * Math.PI * 2;
        ell(sp.x + Math.cos(sa) * radius * (0.8 + seeded(seed + s2) * .5),
            sp.y + Math.sin(sa) * radius * .55, 4, 3); ctx.fill();
      }
      pill('🍪 ' + (sp.name || '').slice(0, 12), sp.x, sp.y + radius + 30, '#fffbeb', '#92400e', 24);
      return;
    }
    if (sp.kind === 'trash') {
      // crumpled can, bottle and banana peel on a grey splat
      ctx.fillStyle = 'rgba(100,95,88,.55)';
      ell(sp.x, sp.y + 8, radius * 1.05, radius * .5); ctx.fill();
      ctx.save(); ctx.translate(sp.x - radius * .4, sp.y); ctx.rotate(-0.5);
      var cg = ctx.createLinearGradient(-16, 0, 16, 0);
      cg.addColorStop(0, '#94a3b8'); cg.addColorStop(.4, '#f1f5f9'); cg.addColorStop(1, '#64748b');
      ctx.fillStyle = cg; rr(-16, -30, 32, 58, 7); ctx.fill();
      ctx.fillStyle = '#dc2626'; ctx.fillRect(-16, -8, 32, 18);
      ctx.fillStyle = '#e2e8f0'; ell(0, -30, 16, 6); ctx.fill(); ctx.restore();
      ctx.save(); ctx.translate(sp.x + radius * .38, sp.y - 4); ctx.rotate(1.15);
      ctx.fillStyle = 'rgba(34,197,94,.85)'; rr(-13, -16, 26, 52, 10); ctx.fill();
      ctx.fillRect(-6, -32, 12, 18);
      ctx.fillStyle = '#f59e0b'; ctx.fillRect(-7, -40, 14, 10);
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(-9, -8, 6, 36); ctx.restore();
      ctx.save(); ctx.translate(sp.x + 2, sp.y + radius * .34);
      ctx.fillStyle = '#facc15';
      for (var p = -1; p <= 1; p++) {
        ctx.save(); ctx.rotate(p * 0.75); ctx.beginPath();
        ctx.moveTo(0, 0); ctx.quadraticCurveTo(14, -34, 30, -40);
        ctx.quadraticCurveTo(16, -16, 6, 4); ctx.closePath(); ctx.fill(); ctx.restore();
      }
      ctx.restore();
      ctx.fillStyle = '#f8fafc'; ell(sp.x - radius * .75, sp.y + radius * .3, 15, 12); ctx.fill();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(sp.x - radius * .75 - 9, sp.y + radius * .3 - 5);
      ctx.lineTo(sp.x - radius * .75 + 8, sp.y + radius * .3 + 4); ctx.stroke();
      return;
    }
    // dirt / mud: irregular splat with speckles, gloss and satellite droplets
    var mud = sp.kind === 'mud';
    ctx.beginPath();
    for (var k = 0; k <= 12; k++) {
      var ang = k / 12 * Math.PI * 2;
      var wob = 0.78 + seeded(seed + k * 1.7) * 0.42;
      var px = sp.x + Math.cos(ang) * radius * wob;
      var py = sp.y + Math.sin(ang) * radius * 0.66 * wob;
      if (k === 0) ctx.moveTo(px, py);
      else {
        var pa = (k - 0.5) / 12 * Math.PI * 2;
        ctx.quadraticCurveTo(sp.x + Math.cos(pa) * radius * 1.12, sp.y + Math.sin(pa) * radius * 0.74, px, py);
      }
    }
    ctx.closePath();
    var dg = ctx.createRadialGradient(sp.x - radius * .3, sp.y - radius * .3, 4, sp.x, sp.y, radius * 1.2);
    if (mud) { dg.addColorStop(0, '#8a5a33'); dg.addColorStop(.6, '#654321'); dg.addColorStop(1, '#40260f'); }
    else { dg.addColorStop(0, '#b07a45'); dg.addColorStop(.6, '#8b5a2b'); dg.addColorStop(1, '#5f3a17'); }
    ctx.fillStyle = dg; ctx.fill();
    ctx.fillStyle = mud ? 'rgba(255,255,255,.28)' : 'rgba(255,235,200,.20)';
    ell(sp.x - radius * .32, sp.y - radius * .26, radius * .42, radius * .18, -0.4); ctx.fill();
    for (var q = 0; q < 16; q++) {
      var qa = seeded(seed + 60 + q) * Math.PI * 2, qd = seeded(seed + 80 + q) * radius * .85;
      ctx.fillStyle = q % 3 ? 'rgba(40,22,8,.5)' : 'rgba(230,190,140,.65)';
      ell(sp.x + Math.cos(qa) * qd, sp.y + Math.sin(qa) * qd * .62, 3 + seeded(seed + q) * 5, 2.4 + seeded(seed + q * 2) * 3.4);
      ctx.fill();
    }
    if (mud) { // bubbles popping in the mud
      for (var bb = 0; bb < 4; bb++) {
        var bx = sp.x + (seeded(seed + 120 + bb) - .5) * radius * 1.1;
        var by = sp.y + (seeded(seed + 140 + bb) - .5) * radius * .7;
        var br = 5 + ((now / 700 + bb * .37) % 1) * 7;
        ctx.strokeStyle = 'rgba(255,240,210,.75)'; ctx.lineWidth = 2.5;
        ell(bx, by, br, br * .75); ctx.stroke();
      }
    }
    ctx.fillStyle = mud ? '#54350f' : '#7a4c20';
    for (var dr = 0; dr < 6; dr++) {
      var da = seeded(seed + 160 + dr) * Math.PI * 2;
      ell(sp.x + Math.cos(da) * radius * (1.05 + seeded(seed + dr) * .45),
          sp.y + Math.sin(da) * radius * .72, 5 + seeded(seed + dr * 3) * 6, 4); ctx.fill();
    }
  }
  function drawTrashItem(x, y, rot, kind) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    if (kind % 3 === 0) {
      var cg = ctx.createLinearGradient(-18, 0, 18, 0);
      cg.addColorStop(0, '#94a3b8'); cg.addColorStop(.4, '#f8fafc'); cg.addColorStop(1, '#64748b');
      ctx.fillStyle = cg; rr(-18, -32, 36, 64, 8); ctx.fill();
      ctx.fillStyle = '#2563eb'; ctx.fillRect(-18, -10, 36, 22);
      ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('POP', 0, 7); ctx.textAlign = 'left';
      ctx.fillStyle = '#e2e8f0'; ell(0, -32, 18, 6); ctx.fill();
    } else if (kind % 3 === 1) {
      ctx.fillStyle = 'rgba(20,184,166,.9)'; rr(-15, -14, 30, 58, 11); ctx.fill();
      ctx.fillRect(-7, -34, 14, 22);
      ctx.fillStyle = '#ef4444'; ctx.fillRect(-8, -44, 16, 12);
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(-10, -6, 7, 40);
      ctx.fillStyle = '#fff'; rr(-11, 8, 22, 20, 3); ctx.fill();
    } else {
      ctx.fillStyle = '#f8fafc'; ell(0, 0, 27, 23); ctx.fill();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-18, -10); ctx.lineTo(4, 2); ctx.lineTo(-8, 14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(16, -14); ctx.lineTo(2, 6); ctx.stroke();
      ctx.fillStyle = '#fde68a'; ell(14, 12, 9, 7); ctx.fill();
    }
    ctx.restore();
  }
  function drawRobotChar(x, y, s, body, dark, opts) {
    // s = half-width scale (main ~96, mini ~62). Front-facing character.
    var now = Date.now();
    var jammed = opts.jammed, flip = opts.flip || 1;
    var bob = jammed || motion.matches ? 0 : Math.sin(now / 260 + (opts.phase || 0)) * 4;
    if (opts.mood === 'sleepy') bob = Math.sin(now / 900) * 2;
    if (opts.mood === 'proud') bob = -Math.abs(Math.sin(now / 220)) * 9;
    var tilt = jammed ? Math.sin(now / 90) * 0.05 : (opts.lean || 0);
    ctx.save(); ctx.translate(x, y + bob); ctx.rotate(tilt);
    if (opts.squash) ctx.scale(1 + opts.squash * 0.16, 1 - opts.squash * 0.18); // anticipation crouch
    else if (!jammed && !motion.matches) { var br = Math.sin(now / 300 + (opts.phase || 0)) * 0.018; ctx.scale(1 + br, 1 - br); }
    // shadow + suction swirl
    ctx.fillStyle = 'rgba(70,45,20,.30)'; ell(0, s * .82 - bob, s * 1.02, s * .26); ctx.fill();
    if (!jammed && !motion.matches) {
      ctx.strokeStyle = 'rgba(45,212,191,.55)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var sw = 0; sw < 3; sw++) {
        var sa = now / 240 + sw * 2.1;
        ctx.beginPath();
        ctx.ellipse(0, s * .8 - bob, s * (0.55 + sw * 0.24), s * (0.15 + sw * 0.07), 0, sa, sa + 2.4);
        ctx.stroke();
      }
      // dust being sucked in
      for (var du = 0; du < 5; du++) {
        var dp = ((now / 620) + du * 0.2 + (opts.phase || 0)) % 1;
        var da2 = du * 1.7 + now / 500;
        ctx.fillStyle = 'rgba(180,140,90,' + (0.75 * (1 - dp)) + ')';
        ell(Math.cos(da2) * s * (1.5 - dp * 0.9), s * .55 + Math.sin(da2) * s * .3 - dp * s * .1, 4.5, 3.6);
        ctx.fill();
      }
    }
    // spinning side brushes
    [-1, 1].forEach(function (side) {
      ctx.save(); ctx.translate(side * s * .86, s * .62);
      if (!jammed && !motion.matches) ctx.rotate(now / 70 * side);
      ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var arm = 0; arm < 3; arm++) {
        ctx.rotate(Math.PI * 2 / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * .34, s * .1); ctx.stroke();
        ctx.fillStyle = '#2dd4bf'; ell(s * .36, s * .11, 5, 4); ctx.fill();
      }
      ctx.restore();
    });
    // wheels
    [-0.55, 0.55].forEach(function (wx) {
      ctx.fillStyle = '#1f2937'; ell(wx * s, s * .72, s * .2, s * .24); ctx.fill();
      ctx.fillStyle = '#9ca3af'; ell(wx * s, s * .72, s * .09, s * .11); ctx.fill();
    });
    // body dome
    var bg = ctx.createLinearGradient(0, -s, 0, s * .8);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(.28, body); bg.addColorStop(1, dark);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-s, s * .62);
    ctx.quadraticCurveTo(-s * 1.02, -s * .55, 0, -s * .82);
    ctx.quadraticCurveTo(s * 1.02, -s * .55, s, s * .62);
    ctx.quadraticCurveTo(0, s * .88, -s, s * .62); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(60,25,5,.35)'; ctx.lineWidth = 3; ctx.stroke();
    // bumper stripe + headlights
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    rr(-s * .92, s * .4, s * 1.84, s * .17, s * .08); ctx.fill();
    [-0.72, 0.72].forEach(function (hx) {
      ctx.fillStyle = jammed ? '#fca5a5' : '#fef08a';
      ell(hx * s, s * .48, s * .11, s * .085); ctx.fill();
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 2.5; ctx.stroke();
    });
    // apron outfit with pocket + heart
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath();
    ctx.moveTo(-s * .42, s * .08); ctx.lineTo(s * .42, s * .08);
    ctx.lineTo(s * .52, s * .58); ctx.quadraticCurveTo(0, s * .7, -s * .52, s * .58);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fdba74'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#ffedd5'; rr(-s * .2, s * .34, s * .4, s * .2, 6); ctx.fill();
    ctx.strokeStyle = '#fb923c'; ctx.stroke();
    ctx.fillStyle = '#f472b6';
    ctx.save(); ctx.translate(0, s * .2); ctx.scale(s / 96, s / 96);
    ctx.beginPath(); ctx.moveTo(0, 9);
    ctx.bezierCurveTo(-15, -4, -6, -15, 0, -6); ctx.bezierCurveTo(6, -15, 15, -4, 0, 9); ctx.fill();
    ctx.restore();
    // arms waving / steering
    [-1, 1].forEach(function (side) {
      var wave = jammed ? Math.sin(now / 110 + side) * 0.5
        : Math.sin(now / 340 + side * 2 + (opts.phase || 0)) * 0.28;
      ctx.save(); ctx.translate(side * s * .88, -s * .05); ctx.rotate(side * (0.55 + wave));
      ctx.strokeStyle = dark; ctx.lineWidth = s * .17; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(side * s * .3, s * .3); ctx.stroke();
      ctx.fillStyle = '#f8fafc'; ell(side * s * .34, s * .34, s * .15, s * .15); ctx.fill();
      ctx.strokeStyle = 'rgba(60,25,5,.3)'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
    });
    // face screen
    var lookX = Math.max(-1, Math.min(1, Math.cos(opts.angle || 0))) * s * .07;
    var lookY = Math.max(-1, Math.min(1, Math.sin(opts.angle || 0))) * s * .045;
    ctx.fillStyle = '#172554'; rr(-s * .58, -s * .68, s * 1.16, s * .78, s * .3); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 3; ctx.stroke();
    var blink = !motion.matches && (now / 3300 + (opts.phase || 0)) % 1 < 0.035;
    [-0.27, 0.27].forEach(function (ex) {
      var exx = ex * s + lookX, eyy = -s * .38 + lookY;
      if (jammed) { // dizzy X eyes
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(exx - s * .1, eyy - s * .1); ctx.lineTo(exx + s * .1, eyy + s * .1);
        ctx.moveTo(exx + s * .1, eyy - s * .1); ctx.lineTo(exx - s * .1, eyy + s * .1);
        ctx.stroke();
      } else if (blink) {
        ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(exx - s * .11, eyy); ctx.lineTo(exx + s * .11, eyy); ctx.stroke();
      } else {
        ctx.fillStyle = '#e0f2fe'; ell(exx, eyy, s * .155, s * .19); ctx.fill();
        ctx.fillStyle = '#0ea5e9'; ell(exx + lookX * .5, eyy + lookY * .5, s * .095, s * .12); ctx.fill();
        ctx.fillStyle = '#082f49'; ell(exx + lookX * .5, eyy + lookY * .5, s * .05, s * .065); ctx.fill();
        ctx.fillStyle = '#fff'; ell(exx - s * .035, eyy - s * .06, s * .032, s * .04); ctx.fill();
      }
    });
    // brows + mouth + cheeks
    ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    [-0.27, 0.27].forEach(function (ex) {
      ctx.beginPath();
      if (jammed) { ctx.moveTo((ex - .12) * s, -s * .6); ctx.lineTo((ex + .12) * s, -s * .52); }
      else { ctx.moveTo((ex - .12) * s, -s * .6); ctx.quadraticCurveTo(ex * s, -s * .67, (ex + .12) * s, -s * .6); }
      ctx.stroke();
    });
    ctx.strokeStyle = jammed ? '#fca5a5' : '#7dd3fc'; ctx.lineWidth = 6;
    ctx.beginPath();
    if (jammed) ctx.arc(lookX, -s * .02, s * .13, Math.PI * 1.15, Math.PI * 1.85);
    else if (opts.mood === 'worried') { // wavy worried mouth
      ctx.moveTo(lookX - s * .16, -s * .12);
      ctx.quadraticCurveTo(lookX - s * .08, -s * .2, lookX, -s * .12);
      ctx.quadraticCurveTo(lookX + s * .08, -s * .04, lookX + s * .16, -s * .12);
    }
    else if (opts.mood === 'sleepy') { ctx.fillStyle = '#7dd3fc'; ell(lookX, -s * .12, s * .07, s * .1 + Math.sin(now / 700) * s * .025); ctx.fill(); }
    else if (opts.excited || opts.mood === 'proud') { ctx.fillStyle = '#7dd3fc'; ell(lookX, -s * .13, s * .14, s * .12); ctx.fill(); }
    else ctx.arc(lookX, -s * .2, s * .17, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    if (opts.mood === 'sleepy') { // droopy lids + drifting Z
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 5;
      [-0.27, 0.27].forEach(function (ex) { ctx.beginPath(); ctx.moveTo((ex - .11) * s, -s * .46); ctx.lineTo((ex + .11) * s, -s * .42); ctx.stroke(); });
      ctx.fillStyle = 'rgba(186,230,253,.9)'; ctx.font = '900 34px system-ui, sans-serif';
      ctx.fillText('z', s * .62, -s * .95 - (now / 40 % 26));
    }
    if (opts.mood === 'proud') { sparkle(-s * .72, -s * .8, 15, '#fde68a', .95); sparkle(s * .72, -s * .62, 12, '#fde68a', .9); }
    ctx.fillStyle = 'rgba(244,114,182,.65)';
    ell(-s * .44, -s * .16, s * .11, s * .07); ctx.fill();
    ell(s * .44, -s * .16, s * .11, s * .07); ctx.fill();
    // cap + antenna light
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.ellipse(0, -s * .74, s * .52, s * .24, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = body; rr(-s * .62, -s * .8, s * 1.24, s * .13, s * .06); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 ' + Math.round(s * .2) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText(opts.main ? 'R' : '★', 0, -s * .8); ctx.textAlign = 'left';
    ctx.strokeStyle = dark; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s * .34 * flip, -s * .86);
    ctx.quadraticCurveTo(s * .5 * flip, -s * 1.12, s * .62 * flip, -s * 1.18); ctx.stroke();
    var glow = jammed ? '#ef4444' : (Math.sin(now / 300) > 0 ? '#4ade80' : '#bbf7d0');
    ctx.fillStyle = glow; ell(s * .64 * flip, -s * 1.2, s * .1, s * .1); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2.5; ctx.stroke();
    if (jammed) {
      // the offending sock draped over the cap + circling stars
      ctx.save(); ctx.translate(-s * .34, -s * .94); ctx.scale(1.3, 1.3); ctx.rotate(-0.5 + Math.sin(now / 200) * 0.08);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(-s * .16, -s * .42); ctx.lineTo(s * .16, -s * .42); ctx.lineTo(s * .16, s * .08);
      ctx.quadraticCurveTo(s * .16, s * .34, s * .42, s * .34);
      ctx.quadraticCurveTo(s * .58, s * .34, s * .56, s * .16);
      ctx.quadraticCurveTo(s * .54, 0, s * .3, -s * .02);
      ctx.lineTo(-s * .16, -s * .02); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#38bdf8'; ctx.fillRect(-s * .16, -s * .42, s * .32, s * .1);
      ctx.fillStyle = '#f472b6'; ctx.fillRect(-s * .16, -s * .28, s * .32, s * .08);
      ctx.restore();
      for (var st = 0; st < 3; st++) {
        var stA = now / 420 + st * 2.1;
        sparkle(Math.cos(stA) * s * .85, -s * 1.05 + Math.sin(stA) * s * .18, 15, '#facc15', .95);
      }
    }
    ctx.restore();
    if (opts.name) pill(opts.name, x, y - s * 1.52 + bob, opts.pillBg || '#0c4a6e', '#fff', opts.main ? 27 : 24);
  }
  function drawMopWorker(x, y, skin, hair, uniform, phase, now) {
    var bob = motion.matches ? 0 : Math.abs(Math.sin(now / 300 + phase)) * 7;
    var sway = motion.matches ? 0 : Math.sin(now / 380 + phase) * 0.14;
    ctx.fillStyle = 'rgba(70,45,20,.28)'; ell(x, y + 66, 52, 14); ctx.fill();
    // foam puddle being mopped
    ctx.fillStyle = 'rgba(186,230,253,.55)'; ell(x + 34, y + 58, 74, 20); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (var f = 0; f < 7; f++) {
      var fp = ((now / 900) + f * 0.17 + phase) % 1;
      ell(x - 18 + f * 17, y + 52 + Math.sin(f * 2.4) * 8 - fp * 6, 6 + fp * 7, 5 + fp * 5); ctx.fill();
    }
    ctx.save(); ctx.translate(x, y - bob); ctx.rotate(sway * 0.4);
    // legs + shoes
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-12, 22); ctx.lineTo(-18, 58); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, 22); ctx.lineTo(24, 58); ctx.stroke();
    ctx.fillStyle = '#111827';
    ell(-22, 62, 17, 8); ctx.fill(); ell(30, 62, 17, 8); ctx.fill();
    // overalls body + shirt
    ctx.fillStyle = uniform; rr(-34, -34, 68, 66, 18); ctx.fill();
    ctx.fillStyle = '#f8fafc'; rr(-34, -34, 68, 24, 12); ctx.fill();
    ctx.fillStyle = uniform; ctx.fillRect(-26, -36, 13, 30); ctx.fillRect(13, -36, 13, 30);
    ctx.fillStyle = '#facc15'; ell(-19, -8, 5, 5); ctx.fill(); ell(19, -8, 5, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; rr(-16, 8, 32, 18, 5); ctx.fill();
    // arms to mop handle
    ctx.strokeStyle = skin; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(28, -22); ctx.lineTo(58, 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-28, -20); ctx.lineTo(44, -26); ctx.stroke();
    // head, hair, cap, face
    ctx.fillStyle = skin; ell(0, -66, 31, 33); ctx.fill();
    ctx.fillStyle = hair;
    ctx.beginPath(); ctx.ellipse(0, -82, 32, 22, 0, Math.PI, Math.PI * 2); ctx.fill();
    ell(-30, -62, 8, 16); ctx.fill(); ell(30, -62, 8, 16); ctx.fill();
    ctx.fillStyle = uniform; rr(-34, -102, 68, 15, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('MOP', 0, -90); ctx.textAlign = 'left';
    var blink = !motion.matches && (now / 3600 + phase) % 1 < 0.035;
    [-11, 11].forEach(function (ex) {
      if (blink) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 6, -66); ctx.lineTo(ex + 6, -66); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ell(ex, -66, 7.5, 9); ctx.fill();
        ctx.fillStyle = '#1f2937'; ell(ex + 2, -65, 3.8, 4.6); ctx.fill();
        ctx.fillStyle = '#fff'; ell(ex + .5, -68, 1.6, 1.9); ctx.fill();
      }
    });
    ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(1, -54, 10, Math.PI * .15, Math.PI * .85); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(-20, -54, 7, 4.5); ctx.fill(); ell(22, -54, 7, 4.5); ctx.fill();
    ctx.restore();
    // mop: handle + strands sweeping the foam
    var sweep = motion.matches ? 0 : Math.sin(now / 380 + phase) * 26;
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 44, y - 58 - bob); ctx.lineTo(x + 66 + sweep, y + 44); ctx.stroke();
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 7;
    for (var m = -3; m <= 3; m++) {
      ctx.beginPath();
      ctx.moveTo(x + 66 + sweep, y + 40);
      ctx.quadraticCurveTo(x + 66 + sweep + m * 11, y + 62, x + 66 + sweep + m * 15, y + 74);
      ctx.stroke();
    }
    ctx.fillStyle = '#0284c7'; rr(x + 48 + sweep, y + 32, 36, 15, 6); ctx.fill();
    // bucket with foam
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(x - 78, y + 26); ctx.lineTo(x - 34, y + 26);
    ctx.lineTo(x - 40, y + 66); ctx.lineTo(x - 72, y + 66); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ell(x - 56, y + 26, 23, 8); ctx.fill();
    ell(x - 66, y + 20, 10, 8); ctx.fill(); ell(x - 46, y + 19, 12, 9); ctx.fill();
    ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x - 56, y + 26, 22, Math.PI, Math.PI * 2); ctx.stroke();
  }
  function drawScrubber(now) {
    var x = state.scrubber.x, y = state.scrubber.y;
    ctx.save(); ctx.translate(x, y); ctx.rotate(state.scrubber.angle * 0.55);
    ctx.fillStyle = 'rgba(70,45,20,.32)'; ell(0, 96, 150, 30); ctx.fill();
    // foam trail + bubbles
    ctx.fillStyle = 'rgba(224,242,254,.6)'; ell(-120, 84, 110, 24); ctx.fill();
    for (var f = 0; f < 9; f++) {
      var fp = ((now / 800) + f * 0.13) % 1;
      ctx.fillStyle = 'rgba(255,255,255,' + (0.9 - fp * 0.5) + ')';
      ell(-190 + fp * 150, 78 + Math.sin(f * 2.7) * 12 - fp * 16, 7 + fp * 9, 6 + fp * 7); ctx.fill();
    }
    // rotating brush disc
    ctx.save(); ctx.translate(58, 78);
    ctx.fillStyle = '#1e3a8a'; ell(0, 0, 86, 30); ctx.fill();
    ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    var spin = motion.matches ? 0 : now / 90;
    for (var b = 0; b < 10; b++) {
      var ba = spin + b * Math.PI / 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ba) * 22, Math.sin(ba) * 8);
      ctx.lineTo(Math.cos(ba) * 80, Math.sin(ba) * 27); ctx.stroke();
    }
    ctx.fillStyle = '#dbeafe'; ell(0, 0, 30, 12); ctx.fill();
    ctx.restore();
    // machine body + tank + details
    var mg = ctx.createLinearGradient(0, -70, 0, 84);
    mg.addColorStop(0, '#93c5fd'); mg.addColorStop(.45, '#2563eb'); mg.addColorStop(1, '#1e3a8a');
    ctx.fillStyle = mg; rr(-118, -34, 236, 108, 34); ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,.45)'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.88)'; rr(-102, -16, 128, 44, 14); ctx.fill();
    ctx.fillStyle = '#1d4ed8'; ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SCRUB', -38, 15); ctx.textAlign = 'left';
    ctx.fillStyle = '#facc15'; ell(78, 6, 17, 17); ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = '#713f12'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    var needle = -0.7 + Math.sin(now / 500) * 0.5;
    ctx.beginPath(); ctx.moveTo(78, 6); ctx.lineTo(78 + Math.cos(needle - 1.57) * 12, 6 + Math.sin(needle - 1.57) * 12); ctx.stroke();
    [-72, 72].forEach(function (wx) {
      ctx.fillStyle = '#111827'; ell(wx, 78, 30, 30); ctx.fill();
      ctx.fillStyle = '#9ca3af'; ell(wx, 78, 14, 14); ctx.fill();
      ctx.fillStyle = '#374151'; ell(wx, 78, 6, 6); ctx.fill();
    });
    ctx.fillStyle = '#fef08a'; ell(112, 34, 13, 17); ctx.fill();
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3; ctx.stroke();
    var beam = ctx.createLinearGradient(120, 0, 260, 0);
    beam.addColorStop(0, 'rgba(254,240,138,.4)'); beam.addColorStop(1, 'rgba(254,240,138,0)');
    ctx.fillStyle = beam; ctx.beginPath();
    ctx.moveTo(118, 18); ctx.lineTo(268, -16); ctx.lineTo(268, 92); ctx.lineTo(118, 52);
    ctx.closePath(); ctx.fill();
    // seat + steering
    ctx.fillStyle = '#172554'; rr(-104, -72, 76, 48, 14); ctx.fill();
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(6, -30); ctx.lineTo(30, -72); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(36, -78, 25, 25, 0.4, 0, Math.PI * 2); ctx.stroke();
    // cat driver with cap, uniform, paws on wheel
    var bob = motion.matches ? 0 : Math.sin(now / 280) * 3;
    ctx.save(); ctx.translate(-58, -58 + bob);
    ctx.fillStyle = '#0ea5e9'; rr(-36, -6, 72, 62, 20); ctx.fill(); // uniform
    ctx.fillStyle = '#f8fafc'; rr(-36, -6, 72, 18, 9); ctx.fill();
    ctx.fillStyle = '#f59e0b'; ell(0, 30, 9, 9); ctx.fill();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(28, 8); ctx.lineTo(78, -8); ctx.stroke(); // arm to wheel
    ctx.fillStyle = '#fff7ed'; ell(82, -9, 12, 11); ctx.fill();
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.moveTo(-34, 34); ctx.quadraticCurveTo(-72, 30, -66, -12); ctx.stroke(); // tail
    ctx.fillStyle = '#fff7ed'; ell(-66, -16, 9, 9); ctx.fill();
    // head + ears
    ctx.fillStyle = '#fb923c';
    ctx.beginPath(); ctx.moveTo(-34, -52); ctx.lineTo(-40, -92); ctx.lineTo(-8, -70); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(34, -52); ctx.lineTo(40, -92); ctx.lineTo(8, -70); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fbcfe8';
    ctx.beginPath(); ctx.moveTo(-31, -60); ctx.lineTo(-34, -82); ctx.lineTo(-15, -68); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(31, -60); ctx.lineTo(34, -82); ctx.lineTo(15, -68); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fdba74'; ell(0, -44, 40, 37); ctx.fill();
    ctx.fillStyle = '#fff7ed'; ell(0, -28, 24, 17); ctx.fill();
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    [-16, 0, 16].forEach(function (sx) {
      ctx.beginPath(); ctx.moveTo(sx, -78); ctx.lineTo(sx, -66); ctx.stroke();
    });
    var blink = !motion.matches && (now / 3800) % 1 < 0.035;
    [-15, 15].forEach(function (ex) {
      if (blink) {
        ctx.strokeStyle = '#431407'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(ex - 7, -48); ctx.lineTo(ex + 7, -48); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ell(ex, -48, 9, 11); ctx.fill();
        ctx.fillStyle = '#166534'; ell(ex + 2, -47, 5, 6.5); ctx.fill();
        ctx.fillStyle = '#052e16'; ell(ex + 2, -47, 2.4, 4); ctx.fill();
        ctx.fillStyle = '#fff'; ell(ex, -51, 2, 2.4); ctx.fill();
      }
    });
    ctx.fillStyle = '#f472b6';
    ctx.beginPath(); ctx.moveTo(-5, -34); ctx.lineTo(5, -34); ctx.lineTo(0, -28); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(-6, -28, 7, Math.PI * .1, Math.PI * .8); ctx.stroke();
    ctx.beginPath(); ctx.arc(6, -28, 7, Math.PI * .2, Math.PI * .9); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,53,15,.65)'; ctx.lineWidth = 2.5;
    [-1, 1].forEach(function (side) {
      for (var w = 0; w < 3; w++) {
        ctx.beginPath(); ctx.moveTo(side * 22, -34 + w * 6);
        ctx.lineTo(side * 46, -38 + w * 8); ctx.stroke();
      }
    });
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ell(-28, -32, 8, 5); ctx.fill(); ell(28, -32, 8, 5); ctx.fill();
    // driver cap
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath(); ctx.ellipse(0, -74, 38, 20, 0, Math.PI, Math.PI * 2); ctx.fill();
    rr(-44, -78, 88, 12, 6); ctx.fill();
    ctx.fillStyle = '#facc15'; ell(0, -84, 8, 8); ctx.fill();
    ctx.restore();
    ctx.restore();
    pill('🧽 SCRUBBER', x, y - 178, '#1e40af', '#fff', 26);
  }

  function drawAisleProps(now) {
    // potted plants flanking the aisle entrance
    [168, 912].forEach(function (px, pi) {
      ctx.fillStyle = 'rgba(70,45,20,.25)'; ell(px, 438, 52, 13); ctx.fill();
      ctx.fillStyle = '#c2410c';
      ctx.beginPath(); ctx.moveTo(px - 38, 386); ctx.lineTo(px + 38, 386);
      ctx.lineTo(px + 28, 438); ctx.lineTo(px - 28, 438); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ea580c'; rr(px - 42, 374, 84, 18, 7); ctx.fill();
      for (var lf = 0; lf < 7; lf++) {
        var la = -Math.PI / 2 + (lf - 3) * 0.42 + Math.sin(now / 900 + lf + pi) * 0.04;
        ctx.strokeStyle = lf % 2 ? '#16a34a' : '#22c55e'; ctx.lineWidth = 11; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(px, 378);
        ctx.quadraticCurveTo(px + Math.cos(la) * 46, 378 + Math.sin(la) * 52,
                             px + Math.cos(la) * 78, 378 + Math.sin(la) * 86); ctx.stroke();
      }
      ctx.fillStyle = '#f472b6'; ell(px - 26, 322, 9, 9); ctx.fill(); ell(px + 30, 306, 8, 8); ctx.fill();
      ctx.fillStyle = '#fde68a'; ell(px - 26, 322, 3.5, 3.5); ctx.fill(); ell(px + 30, 306, 3, 3); ctx.fill();
    });
    // shopping cart parked bottom-left
    ctx.save(); ctx.translate(196, 1108);
    ctx.fillStyle = 'rgba(70,45,20,.25)'; ell(0, 66, 92, 16); ctx.fill();
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-86, -52); ctx.lineTo(-58, -52); ctx.stroke();
    ctx.fillStyle = 'rgba(203,213,225,.5)';
    ctx.beginPath(); ctx.moveTo(-58, -52); ctx.lineTo(82, -52); ctx.lineTo(62, 34); ctx.lineTo(-40, 34);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 4;
    for (var gx = 0; gx <= 6; gx++) {
      ctx.beginPath(); ctx.moveTo(-58 + gx * 23, -52); ctx.lineTo(-40 + gx * 17, 34); ctx.stroke();
    }
    for (var gy = 0; gy <= 3; gy++) {
      ctx.beginPath(); ctx.moveTo(-58 + gy * 6, -52 + gy * 29); ctx.lineTo(82 - gy * 7, -52 + gy * 29); ctx.stroke();
    }
    drawProduct(-38, -104, 52, 58, 4); drawProduct(22, -96, 46, 50, 9);
    ctx.fillStyle = '#facc15'; ell(58, -66, 22, 17); ctx.fill(); // melon
    ctx.strokeStyle = '#65a30d'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(44, -78); ctx.quadraticCurveTo(58, -66, 44, -54); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(72, -78); ctx.quadraticCurveTo(58, -66, 72, -54); ctx.stroke();
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-34, 34); ctx.lineTo(-44, 58); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(52, 34); ctx.lineTo(58, 58); ctx.stroke();
    ctx.fillStyle = '#1f2937'; ell(-46, 62, 13, 13); ctx.fill(); ell(60, 62, 13, 13); ctx.fill();
    ctx.fillStyle = '#9ca3af'; ell(-46, 62, 5, 5); ctx.fill(); ell(60, 62, 5, 5); ctx.fill();
    ctx.restore();
    // wet-floor A-sign bottom-right
    ctx.save(); ctx.translate(902, 1116); ctx.rotate(0.03);
    ctx.fillStyle = 'rgba(70,45,20,.25)'; ell(0, 74, 76, 15); ctx.fill();
    ctx.fillStyle = '#d97706';
    ctx.beginPath(); ctx.moveTo(0, -84); ctx.lineTo(58, 72); ctx.lineTo(30, 72); ctx.lineTo(0, -40);
    ctx.lineTo(-30, 72); ctx.lineTo(-58, 72); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.moveTo(0, -84); ctx.lineTo(46, 72); ctx.lineTo(-46, 72); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#713f12'; ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚠', 0, -6);
    ctx.font = '900 21px system-ui, sans-serif';
    ctx.fillText('WET', 0, 26); ctx.fillText('FLOOR', 0, 52); ctx.textAlign = 'left';
    ctx.restore();
  }
  function draw() {
    var W = 1080, H = 1320, now = Date.now();
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (now < shakeUntil && !motion.matches) {
      var shK = (shakeUntil - now) / 450;
      ctx.translate((Math.random() - .5) * shakeMag * 2 * shK, (Math.random() - .5) * shakeMag * 1.4 * shK);
    }
    drawWall(now);
    drawFloor(now);
    // wet clean tracks where dirt is lifted
    cleanMarks = cleanMarks.filter(function (mark) { return now - mark.at < 1800; });
    cleanMarks.forEach(function (mark) {
      var age = (now - mark.at) / 1800;
      ctx.fillStyle = 'rgba(94,200,180,' + (1 - age) * .22 + ')';
      ell(mark.x, mark.y + 18, mark.r, mark.r * .42); ctx.fill();
      if (!motion.matches && age < .4) {
        sparkle(mark.x - 14, mark.y - 6, 13, '#fef9c3', 1 - age * 2);
        sparkle(mark.x + 18, mark.y + 8, 9, '#a7f3d0', 1 - age * 2);
      }
    });
    // dirt props, far to near
    state.spots.slice().sort(function (a, b) { return a.y - b.y; })
      .forEach(function (sp) { drawSpot(sp, now); });
    drawAisleProps(now);
    // falling trash with ground shadows
    state.falling.forEach(function (f, i) {
      var groundY = FLOOR.y + FLOOR.h - 40;
      var prox = Math.max(0, Math.min(1, f.y / groundY));
      ctx.fillStyle = 'rgba(70,45,20,' + (0.1 + prox * 0.25) + ')';
      ell(f.x, groundY + 30, 16 + prox * 26, 6 + prox * 8); ctx.fill();
      drawTrashItem(f.x, f.y, (f.y / 90 + i) % (Math.PI * 2), i + Math.floor(f.x) % 3);
    });
    // actors in depth order
    var actors = [];
    if (now < state.mopCrewUntil) {
      var mopY = FLOOR.y + FLOOR.h / 2 + Math.sin(now / 700) * 180;
      actors.push({ y: mopY, fn: function () {
        ctx.fillStyle = 'rgba(186,230,253,.28)';
        ell(Math.max(270, Math.min(810, state.mopX)), mopY + 44, 300, 62); ctx.fill();
        var crewX = Math.max(270, Math.min(810, state.mopX));
        drawMopWorker(crewX - 150, mopY - 70, '#8d5524', '#1f2937', '#0ea5e9', 0.4, now);
        drawMopWorker(crewX, mopY + 6, '#f1c27d', '#7c2d12', '#22c55e', 2.2, now);
        drawMopWorker(crewX + 150, mopY - 70, '#ffdbac', '#111827', '#a855f7', 4.1, now);
        pill('🧹 MOP CREW', crewX, mopY - 218, '#0369a1', '#fff', 26);
      } });
    }
    if (now < state.scrubberUntil) {
      actors.push({ y: state.scrubber.y + 40, fn: function () { drawScrubber(now); } });
    }
    var miniColors = [['#38bdf8', '#0369a1'], ['#4ade80', '#15803d'], ['#c084fc', '#7e22ce'], ['#fbbf24', '#b45309']];
    state.minis.forEach(function (m, i) {
      actors.push({ y: m.y, fn: function () {
        var c = miniColors[i % miniColors.length];
        var popAge = Math.min(1, (now - (m.bornAt || now)) / 380);
        var popScale = 0.3 + 0.7 * (1 - Math.pow(1 - popAge, 3)) + (popAge < 1 ? Math.sin(popAge * Math.PI) * 0.14 : 0);
        drawRobotChar(m.x, m.y, 62 * popScale, c[0], c[1], {
          angle: m.angle || 0, phase: i * 1.7, name: (m.viewer.name || '').slice(0, 12),
          flip: Math.cos(m.angle || 0) < 0 ? -1 : 1
        });
      } });
    });
    actors.push({ y: state.robot.y, fn: function () {
      var idleSleepy = Date.now() - lastEventAt > 25000 && !isJammed();
      drawRobotChar(state.robot.x, state.robot.y, 98, '#f87171', '#b91c1c', {
        angle: state.robot.angle, jammed: isJammed(), main: true, excited: likeBoost() > 0,
        mood: isJammed() ? 'dizzy' : Date.now() < moodUntil ? moodKind :
          totalDirt() < state.dirtTotal * 0.12 && state.phase === 'cleaning' ? 'proud' :
          idleSleepy ? 'sleepy' : likeBoost() > 0 ? 'excited' : 'happy',
        squash: Date.now() < squashUntil ? Math.sin((squashUntil - Date.now()) / 420 * Math.PI) : 0,
        lean: Math.max(-0.09, Math.min(0.09, Math.cos(state.robot.angle) * 0.07)),
        flip: Math.cos(state.robot.angle) < 0 ? -1 : 1,
        name: isJammed() ? '🧦 JAMMED!' : 'ROBO',
        pillBg: isJammed() ? '#b91c1c' : '#7c2d12'
      });
      // cleaning sparkles + like hearts around the hero
      if (!isJammed() && !motion.matches) {
        for (var sp2 = 0; sp2 < 4; sp2++) {
          var pp = ((now / 1100) + sp2 * 0.27) % 1;
          sparkle(state.robot.x + Math.cos(sp2 * 1.9 + now / 700) * 105,
                  state.robot.y - 30 - pp * 90, 10 + pp * 8, '#fde68a', 1 - pp);
        }
      }
      if (likeBoost() > 0 && !motion.matches) {
        for (var hh = 0; hh < 3; hh++) {
          var hp = ((now / 900) + hh * 0.34) % 1;
          ctx.save();
          ctx.translate(state.robot.x - 70 + hh * 70, state.robot.y - 150 - hp * 80);
          ctx.globalAlpha = 1 - hp; ctx.fillStyle = '#f472b6';
          ctx.beginPath(); ctx.moveTo(0, 13);
          ctx.bezierCurveTo(-22, -6, -9, -22, 0, -9);
          ctx.bezierCurveTo(9, -22, 22, -6, 0, 13); ctx.fill(); ctx.restore();
        }
      }
    } });
    actors.sort(function (a, b) { return a.y - b.y; }).forEach(function (a) { a.fn(); });
    // ambient dust motes drifting in the aisle light (parallax mid-layer)
    if (!motion.matches) for (var mote = 0; mote < 26; mote++) {
      var mx2 = (seeded(mote * 3.1) * W + now / 90 * (0.4 + seeded(mote) )) % W;
      var my2 = 360 + seeded(mote * 7.7) * 760 + Math.sin(now / 1400 + mote) * 22;
      ctx.fillStyle = 'rgba(255,240,200,' + (0.16 + seeded(mote * 1.3) * 0.3) + ')';
      ell(mx2, my2, 3.5, 3.5); ctx.fill();
    }
    // foreground side shelves shift against Robo = parallax depth frame
    ctx.save(); ctx.translate((540 - state.robot.x) * 0.045, 0);
    drawSideShelf(-1); drawSideShelf(1);
    ctx.restore();
    var fg = ctx.createLinearGradient(0, 1216, 0, H);
    fg.addColorStop(0, '#8a5a33'); fg.addColorStop(1, '#54350f');
    ctx.fillStyle = fg; ctx.fillRect(0, 1216, W, H - 1216);
    ctx.fillStyle = '#fde68a'; ctx.fillRect(0, 1216, W, 8);
    for (var i = 0; i < 9; i++) drawProduct(56 + i * 112, 1246, 62, 62, i * 2 + 5);
    // confetti shapes
    state.confetti.forEach(function (c, i) {
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(now / 300 + i);
      ctx.fillStyle = c.color;
      if (i % 3 === 0) { ell(0, 0, 8, 8); ctx.fill(); }
      else if (i % 3 === 1) ctx.fillRect(-6, -10, 12, 20);
      else sparkle(0, 0, 13, c.color, 1);
      ctx.restore();
    });
    // gravity particles + floating score text (top juice layer)
    jparts = jparts.filter(function (p) { return now - p.at < p.life; });
    jparts.forEach(function (p) {
      var age = (now - p.at) / 1000, k = 1 - (now - p.at) / p.life;
      var px = p.x + p.vx * age, py = p.y + p.vy * age + 0.5 * p.grav * age * age;
      ctx.save(); ctx.translate(px, py); ctx.rotate(p.rot + age * 5); ctx.globalAlpha = Math.max(0, k);
      if (p.shape === 'spark') sparkle(0, 0, p.size * 1.5, p.color, Math.max(0, k));
      else if (p.shape === 'rect') { ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size, p.size, p.size * 1.7); }
      else { ctx.fillStyle = p.color; ell(0, 0, p.size * .62, p.size * .5); ctx.fill(); }
      ctx.restore();
    });
    floaters = floaters.filter(function (f) { return now - f.at < 1500; });
    floaters.forEach(function (f) {
      var age = (now - f.at) / 1500;
      var pop = age < 0.16 ? 0.6 + age / 0.16 * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      ctx.save(); ctx.translate(f.x, f.y - age * 118); ctx.scale(pop, pop);
      ctx.globalAlpha = age > 0.72 ? 1 - (age - 0.72) / 0.28 : 1;
      ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(40,16,2,.85)'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0); ctx.restore();
    });
    ctx.restore();
    // soft vignette
    var vg = ctx.createRadialGradient(540, 640, 420, 540, 640, 980);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(60,30,5,.20)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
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
