/* Wild Grass Trimmer — first-person meadow clearing, 1,000,000 blades to zero. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '009-wild-grass-trimmer',
    startGrass: 1000000,          // starting blades; ?grass=N overrides at boot
    baseCutRate: 250,             // blades/sec cut by the trimmer on its own
    likeCutValue: 40,             // blades/sec added per like-power unit (each like = +1 power for 0.5s)
    likePowerMs: 500,             // how long one like's cutting power lasts
    mowerCutRate: 4000,           // medium gift: ride-on mower blades/sec
    mowerDurationMs: 20000,       // mower runs 20s
    tractorCutRate: 15000,        // large gift: tractor blades/sec
    tractorDurationMs: 30000,     // tractor runs 30s
    regrowSmall: 1000,            // small gift = regrow +1,000 grass in a patch
    regrowMedium: 5000,           // medium gift with "regrow" in the text = +5,000
    regrowLarge: 10000,           // large gift with "regrow" in the text = +10,000
    regrowCooldownMs: 20000,      // 20s cooldown on regrow gifts
    meadowGrowth: 250000,         // each new meadow adds 250,000 grass
    winScreenSeconds: 15,         // win screen length before a fresh meadow
    flagLimit: 40,                // max named flags planted in the meadow
    maxMachines: 3,               // up to 3 mowers/tractors at once, rest queue
    followCutBurst: 2000,         // follow = instant burst of cutting around your flag
    chimeEvery: 100000            // gentle chime every 100,000 blades cut
  };

  // ?grass=N overrides the starting count at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var grassOverride = parseInt(params.get('grass') || '', 10);
  if (grassOverride > 0) SETTINGS.startGrass = grassOverride;

  // ------------------------------------------------------------ state
  var state = {
    meadow: 1,
    startTotal: SETTINGS.startGrass,
    grassLeft: SETTINGS.startGrass,
    phase: 'cutting', // cutting | won
    winLeft: 0,
    totalCut: 0,
    totalRegrown: 0,
    totalGifts: 0,
    totalLikes: 0,
    meadowStartedAt: Date.now(),
    meadowTimeMs: 0,
    flags: {},        // viewer name -> {viewer, x, y}
    flagOrder: [],
    machines: [],     // {type, until, x, dir, speed}
    machineQueue: [], // queued machine types waiting for a slot
    contributions: {},// name -> {viewer, points}
    lastChimeAt: 0,
    flowers: []       // {x, y, color, until} wildflower bursts
  };

  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var bar = TikLive.progressBar('MEADOW');
  var likeBoost = 0; // current like cutting-power units

  var canvas = document.getElementById('gt-canvas');
  var ctx = canvas.getContext('2d');
  var counterEl = document.getElementById('gt-counter');
  var rateEl = document.getElementById('gt-rate');
  var machinesEl = document.getElementById('gt-machines');
  var overlayEl = document.getElementById('gt-overlay');
  document.getElementById('gt-bar').appendChild(bar.root);
  document.getElementById('gt-feed').appendChild(feed.root);

  // ------------------------------------------------------------ meadow art
  var BLADES = 520;
  var blades = [];
  var clippings = [];
  var regrowthAt = 0;
  var reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  var trimmerAngle = 0;
  var trimmerX = 540;
  var trimmerDir = 1;
  var clouds = [];
  var seed = 42;
  function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  for (var i = 0; i < BLADES; i++) {
    blades.push({
      x: 20 + rand() * 1040, y: 620 + rand() * 1180,
      h: 50 + rand() * 110, lean: (rand() - 0.5) * 30,
      sway: rand() * Math.PI * 2, shade: 0.75 + rand() * 0.45,
      order: i
    });
  }
  // Mow continuous passes. Alternating directions produce a readable cut front.
  function bladePass(blade) {
    var pass = Math.floor((1800 - blade.y) / 132);
    return pass * 1080 + (pass % 2 ? 1080 - blade.x : blade.x);
  }
  var cutOrder = blades.map(function (_, index) { return index; })
    .sort(function (a, b) { return bladePass(blades[a]) - bladePass(blades[b]); });
  var cutRank = new Array(BLADES);
  cutOrder.forEach(function (bladeIdx, rank) { cutRank[bladeIdx] = rank; });

  function draw(now) {
    var t = now / 1000;
    // sky
    var sky = ctx.createLinearGradient(0, 0, 0, 900);
    sky.addColorStop(0, '#7ec8f7'); sky.addColorStop(0.55, '#aee3ff'); sky.addColorStop(1, '#e8f7d9');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 1080, 1920);
    // sun
    ctx.fillStyle = '#fff7ae';
    ctx.beginPath(); ctx.arc(880, 170, 72, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,247,174,0.35)';
    ctx.beginPath(); ctx.arc(880, 170, 110, 0, Math.PI * 2); ctx.fill();
    // clouds
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    clouds.forEach(function (cl) {
      cl.x += cl.v * 0.016; if (cl.x > 1200) cl.x = -220;
      ctx.beginPath();
      ctx.ellipse(cl.x, cl.y, 90 * cl.s, 26 * cl.s, 0, 0, Math.PI * 2);
      ctx.ellipse(cl.x + 60 * cl.s, cl.y + 8, 60 * cl.s, 20 * cl.s, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // distant hills + horizon
    ctx.fillStyle = '#8fce6e';
    ctx.beginPath(); ctx.moveTo(0, 640);
    ctx.quadraticCurveTo(280, 540, 540, 620);
    ctx.quadraticCurveTo(820, 700, 1080, 590);
    ctx.lineTo(1080, 700); ctx.lineTo(0, 700); ctx.closePath(); ctx.fill();
    // field
    var field = ctx.createLinearGradient(0, 640, 0, 1920);
    field.addColorStop(0, '#7cc24f'); field.addColorStop(1, '#3f8f2a');
    ctx.fillStyle = field; ctx.fillRect(0, 640, 1080, 1280);

    // The cut follows repeatable swaths instead of isolated random blades.
    var cutFrac = 1 - (state.grassLeft / state.startTotal);
    var cutCount = Math.floor(cutFrac * BLADES);
    var speed = currentRate();
    var age = Math.max(0, Date.now() - regrowthAt);
    for (var stripe = 0; stripe < 9; stripe++) {
      var cutWidth = Math.max(0, Math.min(1, cutFrac * 9 - stripe)) * 1080;
      var stripeY = 1800 - (stripe + 1) * 132;
      ctx.fillStyle = stripe % 2 ? '#d6f2a441' : '#233e182c';
      ctx.fillRect(stripe % 2 ? 1080 - cutWidth : 0, stripeY, cutWidth, 132);
    }
    for (var i = 0; i < BLADES; i++) {
      var b = blades[i];
      var cut = cutRank[i] < cutCount;
      var deep = Math.max(.2, (b.y - 470) / 1360);
      var sway = reducedMotion.matches ? 0 : Math.sin(t * (1.2 + Math.min(3, speed / 4000)) + b.sway) * (cut ? 1 : 9) * deep;
      var h = (cut ? 11 : b.h) * deep;
      var g = Math.round((cut ? 143 : 131) * b.shade), r = Math.round((cut ? 73 : 44) * b.shade);
      ctx.fillStyle = 'rgb(' + r + ',' + g + ',38)';
      var tip = b.x + b.lean * deep + sway;
      var halfWidth = (3 + b.shade * 3.7) * deep;
      ctx.beginPath();
      ctx.moveTo(b.x - halfWidth, b.y);
      ctx.quadraticCurveTo(b.x + sway, b.y - h * .54, tip, b.y - h);
      ctx.quadraticCurveTo(b.x + sway + halfWidth, b.y - h * .48, b.x + halfWidth, b.y);
      ctx.fill();
    }
    if (!reducedMotion.matches && age < 1050) {
      var wave = age / 1050;
      ctx.strokeStyle = 'rgba(220,255,130,' + (1 - wave) * .65 + ')';
      ctx.lineWidth = 12 * (1 - wave) + 2;
      ctx.beginPath(); ctx.ellipse(540, 1370, 60 + wave * 620, 20 + wave * 230, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // wildflowers
    state.flowers.forEach(function (f) {
      ctx.fillStyle = f.color;
      ctx.beginPath(); ctx.arc(f.x, f.y, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(f.x, f.y, 4, 0, Math.PI * 2); ctx.fill();
    });
    // viewer flags
    Object.keys(state.flags).forEach(function (name) {
      var f = state.flags[name];
      ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x, f.y - 64); ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath(); ctx.moveTo(f.x, f.y - 64); ctx.lineTo(f.x + 44, f.y - 52); ctx.lineTo(f.x, f.y - 40); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(name.slice(0, 12), f.x + 50, f.y - 42);
      ctx.beginPath(); ctx.arc(f.x + 50, f.y - 52, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#2563eb'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText((name.trim().charAt(0) || '?').toUpperCase(), f.x + 50, f.y - 45);
    });
    // machines
    state.machines.forEach(function (m) {
      var large = m.type === 'tractor';
      var y = m.lane;
      ctx.save();
      ctx.translate(m.x, y);
      ctx.scale(m.dir, 1);
      ctx.fillStyle = '#233d265e';
      ctx.beginPath(); ctx.ellipse(0, 43, large ? 130 : 94, 21, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = large ? '#f8b75a' : '#bde571';
      ctx.beginPath(); ctx.roundRect(-93, -32, large ? 194 : 171, 58, 9); ctx.fill();
      ctx.fillStyle = '#355964';
      ctx.beginPath(); ctx.roundRect(-59, -91, large ? 87 : 62, 63, 10); ctx.fill();
      ctx.fillStyle = '#ade4d8';
      ctx.fillRect(-48, -80, large ? 63 : 41, 32);
      ctx.fillStyle = '#effdc8';
      ctx.fillRect(large ? 89 : 68, -22, 10, 13);
      [[-59, large ? 37 : 28], [63, 24]].forEach(function (wheel) {
        ctx.save(); ctx.translate(wheel[0], 22);
        ctx.rotate(m.x / wheel[1]);
        ctx.fillStyle = '#222d35';
        ctx.beginPath(); ctx.arc(0, 0, wheel[1], 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#778b73';
        ctx.beginPath(); ctx.arc(0, 0, wheel[1] * .48, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(-3, -wheel[1] * .73, 6, wheel[1] * 1.46);
        ctx.restore();
      });
      ctx.restore();
      ctx.fillStyle = '#18392b'; ctx.font = '800 24px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(m.viewer.name.slice(0, 18), m.x, y - 109);
    });
    // clippings
    clippings = clippings.filter(function (p) { return p.life > 0; });
    clippings.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.life -= 0.02;
      ctx.fillStyle = 'rgba(190,242,100,' + Math.max(0, p.life) + ')';
      ctx.fillRect(p.x, p.y, 8, 4);
    });
    // trimmer head at the bottom, sweeping side to side
    if (!reducedMotion.matches && TikLive.isConnected()) trimmerX += trimmerDir * (2 + Math.min(18, speed / 600));
    if (trimmerX > 900) trimmerDir = -1;
    if (trimmerX < 180) trimmerDir = 1;
    if (!reducedMotion.matches && TikLive.isConnected()) trimmerAngle += .06 + Math.min(.63, speed / 9000);
    var hx = trimmerX, hy = 1780;
    ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.moveTo(hx, 1920); ctx.lineTo(hx, hy + 40); ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.arc(hx, hy, 62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(hx, hy, 86, trimmerAngle, trimmerAngle + Math.PI * 1.4); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('✂️', hx, hy + 9);
    // cut strip glow under the trimmer
    ctx.fillStyle = 'rgba(190,242,100,0.18)';
    ctx.fillRect(hx - 160, hy - 30, 320, 60);
  }

  // ------------------------------------------------------------ cutting math
  function currentRate() {
    if (state.phase !== 'cutting') return 0;
    var r = SETTINGS.baseCutRate + likeBoost * SETTINGS.likeCutValue;
    state.machines.forEach(function (m) {
      r += m.type === 'tractor' ? SETTINGS.tractorCutRate : SETTINGS.mowerCutRate;
    });
    return r;
  }
  function cutGrass(amount, byViewer, points) {
    if (state.phase !== 'cutting') return;
    var before = state.grassLeft;
    state.grassLeft = Math.max(0, state.grassLeft - amount);
    state.totalCut += before - state.grassLeft;
    if (byViewer && points) {
      var c = state.contributions[byViewer.name] || { viewer: byViewer, points: 0 };
      c.points += points;
      state.contributions[byViewer.name] = c;
    }
    // chime every 100,000 cut
    var crossed = Math.floor(state.totalCut / SETTINGS.chimeEvery) - Math.floor((state.totalCut - (before - state.grassLeft)) / SETTINGS.chimeEvery);
    if (crossed > 0 && Date.now() - state.lastChimeAt > 2000) {
      state.lastChimeAt = Date.now();
      TikLive.audio.beep(1320, 200);
    }
    if (state.grassLeft <= 0) winMeadow();
  }
  function regrow(amount, viewer) {
    if (state.phase !== 'cutting') return false;
    if (!cooldowns.check('regrow', SETTINGS.regrowCooldownMs)) {
      feed.push({ viewer: viewer, text: 'regrow is on cooldown — try again in a bit! 🌱' });
      return false;
    }
    var before = state.grassLeft;
    state.grassLeft = Math.min(state.startTotal, state.grassLeft + amount); // never above the meadow total
    state.totalRegrown += state.grassLeft - before;
    if (state.grassLeft > before) regrowthAt = Date.now();
    feed.push({ viewer: viewer, text: '🌱 REGROWTH WAVE! +' + TikLive.fmtNum(state.grassLeft - before) + ' grass!' });
    for (var i = 0; i < 24; i++) {
      clippings.push({ x: 100 + Math.random() * 880, y: 700 + Math.random() * 600, vx: (Math.random() - 0.5) * 2, vy: -1 - Math.random() * 2, life: 1 });
    }
    TikLive.audio.sad();
    save();
    return true;
  }
  function spawnMachine(type, viewer) {
    if (state.machines.length >= SETTINGS.maxMachines) {
      state.machineQueue.push({ type: type, viewer: viewer });
      feed.push({ viewer: viewer, text: '3 machines already out — your ' + type + ' is queued! 🚜' });
      return;
    }
    var lane = [1100, 1300, 1510].find(function (y) {
      return !state.machines.some(function (machine) { return machine.lane === y; });
    }) || 1650;
    state.machines.push({ type: type, viewer: viewer, lane: lane, until: Date.now() + (type === 'tractor' ? SETTINGS.tractorDurationMs : SETTINGS.mowerDurationMs), x: 100, dir: 1, speed: type === 'tractor' ? 3.2 : 2.2 });
    feed.push({ viewer: viewer, text: (type === 'tractor' ? '🚜 TRACTOR' : '🚜 MOWER') + ' rolling in — wide strip cutting!' });
    TikLive.audio.thud();
  }
  function winMeadow() {
    state.phase = 'won';
    state.winLeft = SETTINGS.winScreenSeconds;
    state.meadowTimeMs = Date.now() - state.meadowStartedAt;
    var top = Object.keys(state.contributions).map(function (k) { return state.contributions[k]; })
      .sort(function (a, b) { return b.points - a.points; }).slice(0, 3);
    var mins = Math.floor(state.meadowTimeMs / 60000);
    var secs = Math.floor((state.meadowTimeMs % 60000) / 1000);
    document.getElementById('gt-overlay-sub').textContent =
      'Meadow #' + state.meadow + ' cleared in ' + mins + ':' + String(secs).padStart(2, '0') +
      ' • ' + TikLive.fmtNum(state.totalCut) + ' blades cut';
    document.getElementById('gt-overlay-top').innerHTML = '<div class="gt-ov-head">TOP HELPERS</div>' +
      (top.length ? top.map(function (c, i) {
        return '<div class="gt-ov-row">' + (i + 1) + '. ' + TikLive.avatarHTML(c.viewer, 40) + ' ' +
          TikLive.escapeHtml(c.viewer.name) + ' — ' + TikLive.fmtNum(c.points) + ' pts</div>';
      }).join('') : '<div class="gt-ov-row">The trimmer did it solo this time</div>');
    document.getElementById('gt-overlay-note').textContent = 'Fresh meadow in ' + state.winLeft + 's — next one is bigger!';
    overlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    save();
  }
  function newMeadow() {
    state.meadow++;
    state.startTotal = SETTINGS.startGrass + (state.meadow - 1) * SETTINGS.meadowGrowth;
    state.grassLeft = state.startTotal;
    state.phase = 'cutting';
    state.totalCut = 0;
    state.totalRegrown = 0;
    state.contributions = {};
    state.machines = [];
    state.machineQueue = [];
    state.flags = {};
    state.flagOrder = [];
    state.flowers = [];
    state.meadowStartedAt = Date.now();
    overlayEl.classList.add('hidden');
    feed.push({ viewer: null, text: '🌿 Fresh meadow #' + state.meadow + ' — ' + TikLive.fmtNum(state.startTotal) + ' blades!' });
    save();
  }
  function save() {
    store.save({
      meadow: state.meadow, grassLeft: state.grassLeft, startTotal: state.startTotal,
      phase: state.phase, totalCut: state.totalCut, totalGifts: state.totalGifts,
      totalLikes: state.totalLikes, flags: Object.keys(state.flags).length
    });
  }

  // ------------------------------------------------------------ HUD
  function renderHud() {
    counterEl.textContent = TikLive.fmtNum(Math.ceil(state.grassLeft)) + ' left';
    bar.set(state.startTotal - state.grassLeft, state.startTotal);
    bar.setLabel('MEADOW #' + state.meadow + ' — ' + TikLive.fmtNum(state.startTotal) + ' blades');
    rateEl.textContent = state.phase === 'won'
      ? '🏆 MEADOW CLEARED!'
      : '✂️ cutting ' + TikLive.fmtNum(Math.round(currentRate())) + ' / sec' +
        (likeBoost > 0 ? '  •  ❤️ boost x' + likeBoost : '') +
        (state.machines.length ? '  •  🚜 ' + state.machines.length + ' machine' + (state.machines.length > 1 ? 's' : '') : '');
    machinesEl.innerHTML = state.machines.map(function (m) {
      var left = Math.max(0, Math.ceil((m.until - Date.now()) / 1000));
      return '<span class="gt-machine-chip">' + (m.type === 'tractor' ? '🚜 Tractor' : '🚜 Mower') + ' ' + left + 's</span>';
    }).join('') + (state.machineQueue.length ? '<span class="gt-machine-chip">⏳ ' + state.machineQueue.length + ' queued</span>' : '');
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    // first comment plants a named flag; commenting again repositions it
    if (Object.keys(state.flags).length >= SETTINGS.flagLimit && !state.flags[ev.viewer.name]) {
      var oldest = state.flagOrder.shift();
      delete state.flags[oldest];
    }
    state.flags[ev.viewer.name] = {
      viewer: ev.viewer,
      x: 60 + Math.random() * 900,
      y: 700 + Math.random() * 950
    };
    if (state.flagOrder.indexOf(ev.viewer.name) === -1) state.flagOrder.push(ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: 'planted their flag in the meadow! 🚩' });
    TikLive.audio.pop();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeBoost += n;
    setTimeout(function () { likeBoost = Math.max(0, likeBoost - n); }, SETTINGS.likePowerMs);
    // trimmer visibly sweeps faster while boosted (handled in draw via rate)
    for (var i = 0; i < Math.min(n, 6); i++) {
      clippings.push({ x: trimmerX + (Math.random() - 0.5) * 200, y: 1700, vx: (Math.random() - 0.5) * 4, vy: -3 - Math.random() * 3, life: 1 });
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var wantsRegrow = /regrow|grow|weed|🌱|🌿/i.test(ev.text || '');
    queue.push({
      run: function () {
        if (wantsRegrow) {
          var amt = tier === 'small' ? SETTINGS.regrowSmall : tier === 'medium' ? SETTINGS.regrowMedium : SETTINGS.regrowLarge;
          regrow(amt, ev.viewer);
        } else if (tier === 'small') {
          regrow(SETTINGS.regrowSmall, ev.viewer);
        } else if (tier === 'medium') {
          spawnMachine('mower', ev.viewer);
          var c = state.contributions[ev.viewer.name] || { viewer: ev.viewer, points: 0 };
          c.points += 20; state.contributions[ev.viewer.name] = c;
        } else {
          spawnMachine('tractor', ev.viewer);
          var c2 = state.contributions[ev.viewer.name] || { viewer: ev.viewer, points: 0 };
          c2.points += 40; state.contributions[ev.viewer.name] = c2;
        }
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    // burst of cutting around your flag
    cutGrass(SETTINGS.followCutBurst, ev.viewer, 5);
    feed.push({ viewer: ev.viewer, text: 'followed — cutting burst around their flag! ✂️' });
    var flag = state.flags[ev.viewer.name] || { x: trimmerX, y: 1750 };
    for (var i = 0; i < 12; i++) {
      clippings.push({ x: flag.x + (Math.random() - .5) * 110, y: flag.y - Math.random() * 60, vx: (Math.random() - 0.5) * 5, vy: -2 - Math.random() * 3, life: 1 });
    }
  });
  TikLive.on('share', function (ev) {
    // wildflower burst (cosmetic)
    var colors = ['#f472b6', '#facc15', '#c084fc', '#fb923c', '#fff'];
    for (var i = 0; i < 8; i++) {
      state.flowers.push({ x: 80 + Math.random() * 920, y: 700 + Math.random() * 900, color: colors[i % colors.length], until: Date.now() + 30000 });
    }
    feed.push({ viewer: ev.viewer, text: 'shared — wildflower burst! 🌸' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the meadow! Comment to plant YOUR flag 🚩' });
  });

  // ------------------------------------------------------------ main loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = (now - lastTick) / 1000;
    lastTick = now;
    if (!TikLive.isConnected()) { renderHud(); return; } // disconnect freezes the counter
    if (state.phase === 'won') {
      state.winLeft -= dt;
      document.getElementById('gt-overlay-note').textContent = 'Fresh meadow in ' + Math.max(0, Math.ceil(state.winLeft)) + 's — next one is bigger!';
      if (state.winLeft <= 0) newMeadow();
      renderHud();
      return;
    }
    // base cut rate always moves the counter, even in an empty room
    var cut = currentRate() * dt;
    if (cut > 0) cutGrass(cut, null, 0);
    // machine movement + expiry
    state.machines.forEach(function (m) {
      m.x += m.dir * m.speed;
      if (m.x > 1000) m.dir = -1;
      if (m.x < 80) m.dir = 1;
    });
    state.machines = state.machines.filter(function (m) { return m.until > now; });
    while (state.machines.length < SETTINGS.maxMachines && state.machineQueue.length) {
      var next = state.machineQueue.shift();
      spawnMachine(next.type, next.viewer);
    }
    // flowers fade
    state.flowers = state.flowers.filter(function (f) { return f.until > now; });
    renderHud();
    if (Math.floor(now / 15000) !== Math.floor((now - dt * 1000) / 15000)) save();
  }, 100);
  (function loop(now) {
    draw(now || 0);
    requestAnimationFrame(loop);
  })(0);

  // ------------------------------------------------------------ boot
  renderHud();
  var saved = store.load(5 * 60 * 1000); // disconnect persists the counter 5 min
  if (saved && saved.grassLeft > 0 && saved.phase === 'cutting') {
    state.grassLeft = saved.grassLeft;
    state.startTotal = saved.startTotal || state.startTotal;
    state.meadow = saved.meadow || 1;
    state.totalCut = saved.totalCut || 0;
  }

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'planting my flag!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'my patch here' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 100 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10, text: '🌱 regrow!' }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199, text: 'mower!' }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999, text: 'tractor!' }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'flag in the corner please' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, meadow: state.meadow, phase: state.phase,
        grassLeft: Math.ceil(state.grassLeft), startTotal: state.startTotal,
        totalCut: Math.floor(state.totalCut), totalRegrown: state.totalRegrown,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        flags: Object.keys(state.flags).length,
        machines: state.machines.map(function (m) { return m.type; }),
        machinesQueued: state.machineQueue.length,
        likeBoost: likeBoost, cutRate: Math.round(currentRate())
      };
    },
    reset: function () {
      state.meadow = 1;
      state.startTotal = SETTINGS.startGrass;
      state.grassLeft = SETTINGS.startGrass;
      state.phase = 'cutting';
      state.totalCut = 0;
      state.totalRegrown = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.contributions = {};
      state.machines = [];
      state.machineQueue = [];
      state.flags = {};
      state.flagOrder = [];
      state.flowers = [];
      state.meadowStartedAt = Date.now();
      overlayEl.classList.add('hidden');
      store.clear();
      renderHud();
    }
  });
})();
