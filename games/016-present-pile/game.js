/* Present Pile — Santa collects a mountain of presents the chat keeps adding. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '016-present-pile',
    presentTarget: 100000,       // presents to collect for the finale
    giftToPresentRate: 1,        // 1 coin of gift value = 1 present (stated on source page)
    milestoneInterval: 10000,    // milestone celebration every N collected
    penguinDurationSeconds: 30,  // small gift: helper penguin auto-collects for 30s
    penguinCollectRate: 3,       // presents/sec each penguin collects
    craneBurst: 200,             // medium gift: crane claw grabs this many presents at once
    followBurst: 25,             // follow: one-off present burst added to the pile
    shareBurst: 10,              // share: small present burst added to the pile
    likePulseEvery: 10,          // one suction pulse per 10 likes
    likePulseCollect: 15,        // presents collected by one suction pulse
    baseCollectRate: 5,          // Santa's hands: presents/sec collected with no upgrades
    autoTrickleRate: 2,          // empty room: presents/sec trickle-added so the pile grows
    maxVisiblePresents: 300,     // hard cap on rendered presents (pool); rest counted numerically
    spawnBatchPerSecond: 120,    // max new rendered presents per second (rest queued numerically)
    maxPenguins: 5,              // cap on visible helper penguins
    finaleSeconds: 8,            // finale overlay length before a fresh pile starts
    blasterUpgrades: [ // workshop upgrades, bought with presents banked on the sleigh
      { name: 'Toy Blaster Mk II', cost: 500, rate: 4 },
      { name: 'Toy Blaster Mk III', cost: 2000, rate: 8 },
      { name: 'Turbo Vacuum 3000', cost: 8000, rate: 16 },
      { name: 'Mega Sleigh Scoop', cost: 25000, rate: 32 },
      { name: 'North Pole Hurricane', cost: 60000, rate: 64 }
    ]
  };

  // ------------------------------------------------------------ state
  var state = {
    added: 0,            // presents added by gifts/bursts (all time, this pile)
    collected: 0,        // presents collected (this pile)
    pile: 0,             // uncollected presents in the pile (added - collected)
    sleighBanked: 0,     // collected presents banked on the sleigh, minus upgrade spend
    spent: 0,            // presents spent on workshop upgrades
    blasterLevel: 1,
    blasterRate: 0,      // extra presents/sec from blaster upgrades
    nextUpgradeIdx: 0,
    helpers: [],         // {name, until}
    milestonesHit: [],   // milestone values already celebrated
    finaleCount: 0,
    finaleShown: false,
    totalGifts: 0,
    totalLikes: 0,
    totalComments: 0,
    totalFollows: 0,
    totalShares: 0,
    likePulseCount: 0,
    craneGrabs: 0,
    fireworks: 0,
    pendingPresents: 0,  // presents added but not yet rendered (numerical queue)
    collectFrac: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    var pulses = Math.floor(batch / SETTINGS.likePulseEvery);
    if (pulses > 0) {
      state.likePulseCount += pulses;
      collectNow(pulses * SETTINGS.likePulseCollect);
      feed.push({ viewer: null, text: '❤️ ' + TikLive.fmtNum(batch) + ' likes — suction pulse! (' + pulses + 'x)' });
      TikLive.audio.pop();
    }
  });

  var canvas = document.getElementById('pp-canvas');
  var ctx = canvas.getContext('2d');
  var collectedEl = document.getElementById('pp-collected');
  var targetEl = document.getElementById('pp-target');
  var santaEl = document.getElementById('pp-santa-line');
  var pileEl = document.getElementById('pp-pile');
  var rateEl = document.getElementById('pp-rate');
  var blasterEl = document.getElementById('pp-blaster');
  var workshopEl = document.getElementById('pp-workshop');
  var sleighCountEl = document.getElementById('pp-sleigh-count');
  var sleighBarEl = document.getElementById('pp-sleigh-fill-bar');
  var helpersEl = document.getElementById('pp-helpers');
  var floatersEl = document.getElementById('pp-floaters');
  var clawEl = document.getElementById('pp-claw');
  var overlayEl = document.getElementById('pp-overlay');
  document.getElementById('pp-feed').appendChild(feed.root);
  var bar = TikLive.progressBar('Presents collected');
  document.getElementById('pp-bar').appendChild(bar.root);
  targetEl.textContent = TikLive.fmtNum(SETTINGS.presentTarget);

  // Pooled rendered presents (max SETTINGS.maxVisiblePresents). Each is a
  // cheap canvas rect; the rest of the pile exists only as a number.
  var deliveries = [];
  var pausedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  var animationTime = 0;
  var pool = []; // {x, y, w, h, color, ribbon, rot}
  var particles = []; // fireworks / pops: {x, y, vx, vy, life, color, size}
  var COLORS = ['#e11d48', '#16a34a', '#d97706', '#2563eb', '#9333ea', '#db2777', '#0891b2'];
  function spawnVisible(n) {
    var room = SETTINGS.maxVisiblePresents - pool.length;
    var add = Math.min(n, room);
    for (var i = 0; i < add; i++) {
      var w = 26 + Math.random() * 34;
      var h = 22 + Math.random() * 26;
      pool.push({
        x: 40 + Math.random() * (canvas.width - 80 - w),
        y: 480 + Math.random() * (canvas.height - 60 - h),
        w: w, h: h,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        ribbon: COLORS[Math.floor(Math.random() * COLORS.length)],
        rot: (Math.random() - 0.5) * 0.3
      });
    }
    return add;
  }
  function removeVisible(n) {
    var take = Math.min(n, pool.length);
    for (var i = 0; i < take; i++) {
      var box = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      if (!pausedMotion.matches && i < 5 && deliveries.length < 30) deliveries.push({box: box, at: animationTime});
    }
    return take;
  }

  function addPresents(n, who) {
    if (n <= 0) return;
    state.added += n;
    state.pile += n;
    state.pendingPresents += n;
    if (who) feed.push({ viewer: who, text: '🎁 added ' + TikLive.fmtNum(n) + ' presents to the pile!' });
  }
  function collectNow(n) {
    n = Math.min(n, state.pile);
    if (n <= 0) return;
    state.collected += n;
    state.pile -= n;
    state.sleighBanked += n;
    removeVisible(n);
    checkMilestones();
    checkFinale();
    maybeBuyUpgrade();
    save();
  }
  function collectRate() {
    var now = Date.now();
    var penguins = state.helpers.filter(function (h) { return h.until > now; }).length;
    return SETTINGS.baseCollectRate + state.blasterRate + penguins * SETTINGS.penguinCollectRate;
  }
  function maybeBuyUpgrade() {
    var up = SETTINGS.blasterUpgrades[state.nextUpgradeIdx];
    if (!up) return;
    if (state.sleighBanked >= up.cost) {
      state.sleighBanked -= up.cost;
      state.spent += up.cost;
      state.blasterRate += up.rate;
      state.blasterLevel++;
      state.nextUpgradeIdx++;
      feed.push({ viewer: null, text: '🔧 Workshop: bought ' + up.name + '! Blaster Lv ' + state.blasterLevel + ' (+' + up.rate + '/s)' });
      santaEl.textContent = 'Ho ho ho — new blaster! ' + up.name + ' online!';
      TikLive.audio.chaChing();
      renderHUD();
    }
  }
  function checkMilestones() {
    for (var m = SETTINGS.milestoneInterval; m < SETTINGS.presentTarget; m += SETTINGS.milestoneInterval) {
      if (state.collected >= m && state.milestonesHit.indexOf(m) === -1) {
        state.milestonesHit.push(m);
        santaEl.textContent = 'Ho ho ho — ' + TikLive.fmtNum(m) + '!';
        feed.push({ viewer: null, text: '🎄 Milestone! ' + TikLive.fmtNum(m) + ' presents collected!' });
        TikLive.audio.fanfare();
        burstFireworks(24);
      }
    }
  }
  function checkFinale() {
    if (state.finaleShown || state.collected < SETTINGS.presentTarget) return;
    state.finaleShown = true;
    state.finaleCount++;
    document.getElementById('pp-overlay-emoji').textContent = '🎄';
    document.getElementById('pp-overlay-title').textContent = 'SLEIGH FULL — 100,000 PRESENTS!';
    document.getElementById('pp-overlay-sub').textContent = 'Santa collected every present. The sleigh is loaded and ready to fly!';
    document.getElementById('pp-overlay-note').textContent = 'A fresh pile starts in ' + SETTINGS.finaleSeconds + 's…';
    overlayEl.classList.remove('hidden');
    santaEl.textContent = 'Ho ho ho — 100,000! Merry Christmas, chat!';
    TikLive.audio.fanfare();
    burstFireworks(80);
    save();
    setTimeout(function () { startFreshPile(); }, SETTINGS.finaleSeconds * 1000);
  }
  function startFreshPile() {
    state.added = 0;
    state.collected = 0;
    state.pile = 0;
    state.pendingPresents = 0;
    state.milestonesHit = [];
    state.finaleShown = false;
    state.collectFrac = 0;
    pool.length = 0;
    overlayEl.classList.add('hidden');
    santaEl.textContent = 'Ho ho ho — a fresh pile! Keep the gifts coming!';
    feed.push({ viewer: null, text: '🎁 A fresh pile has arrived — 100,000 more to go!' });
    renderHUD();
    save();
  }
  function burstFireworks(n) {
    state.fireworks++;
    for (var i = 0; i < n; i++) {
      particles.push({
        x: 100 + Math.random() * (canvas.width - 200),
        y: 80 + Math.random() * 300,
        vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6,
        life: 40 + Math.random() * 30,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        size: 3 + Math.random() * 5
      });
    }
    if (particles.length > 400) particles.splice(0, particles.length - 400);
  }
  function save() {
    store.save({
      added: state.added, collected: state.collected, pile: state.pile,
      sleighBanked: state.sleighBanked, blasterLevel: state.blasterLevel,
      finaleCount: state.finaleCount, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHUD() {
    collectedEl.textContent = TikLive.fmtNum(state.collected);
    bar.set(state.collected, SETTINGS.presentTarget);
    pileEl.textContent = 'Pile: ' + TikLive.fmtNum(state.pile);
    rateEl.textContent = 'Collecting: ' + TikLive.fmtNum(collectRate()) + '/s';
    blasterEl.textContent = '🔫 Blaster Lv ' + state.blasterLevel;
    var up = SETTINGS.blasterUpgrades[state.nextUpgradeIdx];
    workshopEl.textContent = up
      ? 'Workshop: next — ' + up.name + ' (' + TikLive.fmtNum(up.cost) + ' banked, +' + up.rate + '/s)'
      : 'Workshop: all upgrades owned — max blaster!';
    sleighCountEl.textContent = TikLive.fmtNum(state.sleighBanked) + ' banked';
    sleighBarEl.style.width = Math.min(100, (state.sleighBanked / SETTINGS.presentTarget) * 100) + '%';
    var now = Date.now();
    state.helpers = state.helpers.filter(function (h) { return h.until > now; });
    helpersEl.innerHTML = state.helpers.map(function (h) {
      return '<div class="pp-penguin">🐧<span class="pp-penguin-name">' + TikLive.escapeHtml(h.name) + '</span></div>';
    }).join('');
  }
  function drawParcel(parcel, x, y, rotation, size) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rotation); ctx.scale(size, size);
    var w = parcel.w, h = parcel.h;
    ctx.fillStyle = '#536b9640';
    ctx.beginPath(); ctx.ellipse(4, h / 2 + 3, w * .62, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = parcel.color;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#0f1d414e';
    ctx.fillRect(w * .29, -h / 2, w * .21, h);
    ctx.fillStyle = '#fff2d44a'; ctx.fillRect(-w / 2, -h / 2, w, h * .25);
    ctx.fillStyle = parcel.ribbon;
    ctx.fillRect(-3, -h / 2, 6, h);
    ctx.fillRect(-w / 2, -3, w, 6);
    ctx.strokeStyle = parcel.ribbon; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -h / 2 + 3);
    ctx.bezierCurveTo(-18, -h / 2 - 1, -12, -h / 2 - 15, 0, -h / 2 + 3);
    ctx.bezierCurveTo(12, -h / 2 - 15, 18, -h / 2 - 1, 0, -h / 2 + 3);
    ctx.stroke();
    ctx.restore();
  }

  function drawScene() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // dusk sky + snow field
    var sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0, '#1e1b4b');
    sky.addColorStop(0.45, '#312e81');
    sky.addColorStop(0.6, '#e0e7ff');
    sky.addColorStop(1, '#f8fafc');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Pines frame the workshop and light the path to the sleigh.
    ctx.fillStyle = '#faf4c8';
    ctx.beginPath(); ctx.arc(880, 110, 46, 0, Math.PI * 2); ctx.fill();
    for (var star = 0; star < 56; star++) {
      ctx.fillStyle = star % 3 ? '#dce8f3a2' : '#fff5ba';
      ctx.fillRect(star * 197 % canvas.width, 23 + star * 113 % 298, 2 + star % 3, 2 + star % 3);
    }
    for (var tree = 0; tree < 13; tree++) {
      var left = tree * 91 - 24;
      var tall = 108 + tree * 27 % 100;
      var ground = 458 + tree % 3 * 9;
      ctx.fillStyle = tree % 2 ? '#263d58' : '#324a61';
      for (var level = 0; level < 3; level++) {
        var y = ground - tall + level * tall * .22;
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + 35 + level * 11, y + tall * .54);
        ctx.lineTo(left - 35 - level * 11, y + tall * .54); ctx.fill();
      }
    }
    ctx.fillStyle = '#9f5557'; ctx.fillRect(115, 315, 228, 151);
    ctx.fillStyle = '#f2edee';
    ctx.beginPath(); ctx.moveTo(88, 322); ctx.lineTo(229, 230); ctx.lineTo(372, 322); ctx.fill();
    ctx.fillStyle = '#ffd791'; ctx.fillRect(139, 353, 53, 51); ctx.fillRect(266, 353, 53, 51);
    ctx.fillStyle = '#40334d'; ctx.fillRect(212, 364, 34, 103);
    // snow ground
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(0, 470);
    ctx.quadraticCurveTo(300, 430, 540, 465);
    ctx.quadraticCurveTo(800, 495, canvas.width, 460);
    ctx.lineTo(canvas.width, canvas.height);
    ctx.lineTo(0, canvas.height);
    ctx.closePath(); ctx.fill();
    // pooled presents (cap enforced — the rest is a number, not nodes)
    pool.forEach(function (p) { drawParcel(p, p.x + p.w / 2, p.y + p.h / 2, p.rot, 1); });
    // Collected parcels arc out of the field into the cargo rail.
    ctx.strokeStyle = '#a65c52'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(713, 737); ctx.quadraticCurveTo(839, 775, 995, 735); ctx.stroke();
    ctx.fillStyle = '#78445d';
    ctx.beginPath(); ctx.moveTo(724, 654); ctx.lineTo(989, 654); ctx.lineTo(961, 732); ctx.lineTo(750, 732); ctx.fill();
    ctx.fillStyle = '#ffcb77'; ctx.fillRect(749, 711, 214, 7);
    deliveries = deliveries.filter(function (item) { return animationTime - item.at < 630; });
    deliveries.forEach(function (item) {
      var time = (animationTime - item.at) / 630;
      var box = item.box;
      drawParcel(box, box.x + (865 - box.x) * time,
        box.y + (684 - box.y) * time - Math.sin(time * Math.PI) * 104,
        box.rot + time * .5, 1 - time * .46);
    });
    // pile count label when the numeric pile exceeds the visible pool
    if (state.pile > pool.length) {
      ctx.fillStyle = 'rgba(15,23,42,0.75)';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('+' + TikLive.fmtNum(state.pile - pool.length) + ' more presents', canvas.width / 2, 520);
    }
    // Santa's gloved hands + blaster in the foreground
    ctx.font = '120px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🧤', 30, canvas.height - 20);
    ctx.font = 'bold 34px sans-serif';
    ctx.fillStyle = '#7f1d1d';
    ctx.fillText('🔫 Lv ' + state.blasterLevel, 180, canvas.height - 55);
    // fireworks / pop particles
    particles.forEach(function (pt) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life / 60);
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  function floatPresent(name) {
    if (floatersEl.children.length >= 8) floatersEl.removeChild(floatersEl.firstChild);
    var d = document.createElement('div');
    d.className = 'pp-floater';
    d.innerHTML = '🎁 ' + TikLive.escapeHtml(name);
    floatersEl.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 4000);
  }

  // ------------------------------------------------------------ events
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the pile! No sign-up needed — gifts, likes and comments all help 🎅' });
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    floatPresent(ev.viewer.name); // commenter's name rides on a floating present
    feed.push({ viewer: ev.viewer, text: ev.text });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var coins = ev.coins || 0;
    var n = Math.round(coins * SETTINGS.giftToPresentRate);
    var tier = ev.tier || TikLive.tier(coins);
    addPresents(n, ev.viewer);
    queue.push({
      run: function () {
        if (tier === 'small') {
          // helper penguin, auto-collects for 30s (cap on visible penguins)
          if (state.helpers.length < SETTINGS.maxPenguins) {
            state.helpers.push({ name: ev.viewer.name, until: Date.now() + SETTINGS.penguinDurationSeconds * 1000 });
          } else {
            state.helpers[0].until = Date.now() + SETTINGS.penguinDurationSeconds * 1000;
          }
          feed.push({ viewer: ev.viewer, text: '🐧 sent a helper penguin! It collects for ' + SETTINGS.penguinDurationSeconds + 's' });
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          // crane claw grabs a burst at once
          clawEl.classList.remove('hidden');
          setTimeout(function () { clawEl.classList.add('hidden'); }, 1200);
          state.craneGrabs++;
          collectNow(SETTINGS.craneBurst);
          feed.push({ viewer: ev.viewer, text: '🪝 crane claw grabbed ' + TikLive.fmtNum(SETTINGS.craneBurst) + ' presents at once!' });
          TikLive.audio.thud();
        } else {
          // large gift: fireworks celebration, visual + sound only
          burstFireworks(60);
          feed.push({ viewer: ev.viewer, text: '🎆 FIREWORKS! What a gift!' });
          TikLive.audio.fanfare();
        }
        renderHUD();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    addPresents(SETTINGS.followBurst, null);
    feed.push({ viewer: ev.viewer, text: 'followed — +' + SETTINGS.followBurst + ' presents burst! 🎁' });
    renderHUD();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addPresents(SETTINGS.shareBurst, null);
    feed.push({ viewer: ev.viewer, text: 'shared — +' + SETTINGS.shareBurst + ' presents burst! 🎁' });
    renderHUD();
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the pile
    // batch-render spawns: at most spawnBatchPerSecond per second, rest stays numeric
    var visibleTarget = Math.min(state.pile, SETTINGS.maxVisiblePresents);
    var batch = Math.min(visibleTarget - pool.length, Math.ceil(SETTINGS.spawnBatchPerSecond / 10));
    if (batch > 0) spawnVisible(batch);
    state.pendingPresents = Math.max(0, visibleTarget - pool.length);
    // Santa + helpers collect continuously (empty-room trickle: the pile still moves)
    state.collectFrac += collectRate() / 10;
    var whole = Math.floor(state.collectFrac);
    if (whole > 0) {
      state.collectFrac -= whole;
      collectNow(whole);
    }
    // empty room: a slow trickle of new presents keeps the pile growing
    if (state.pile < 50) addPresents(Math.ceil(SETTINGS.autoTrickleRate / 10), null);
    // particles
    particles.forEach(function (pt) { pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.08; pt.life--; });
    particles = particles.filter(function (pt) { return pt.life > 0; });
    renderHUD();
  }, 100);
  var lastFrame = performance.now();
  (function raf(now) {
    if (Number.isFinite(now)) {
      if (TikLive.isConnected()) animationTime += Math.min(50, now - lastFrame);
      lastFrame = now;
    }
    drawScene();
    requestAnimationFrame(raf);
  })();

  // ------------------------------------------------------------ boot
  // seed a starting pile so the scene is alive before the first gift
  addPresents(350, null);
  renderHUD();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Merry Christmas!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 25 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'Ho ho ho!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 40 }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        added: state.added, collected: state.collected, pile: state.pile,
        visiblePresents: pool.length, pendingPresents: state.pendingPresents,
        sleighBanked: state.sleighBanked, blasterLevel: state.blasterLevel,
        helpers: state.helpers.length, milestonesHit: state.milestonesHit.slice(),
        finaleCount: state.finaleCount,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        totalComments: state.totalComments, totalFollows: state.totalFollows,
        totalShares: state.totalShares, likePulseCount: state.likePulseCount,
        craneGrabs: state.craneGrabs, fireworks: state.fireworks
      };
    },
    reset: function () {
      state.added = 0; state.collected = 0; state.pile = 0;
      state.sleighBanked = 0; state.spent = 0; state.blasterLevel = 1;
      state.blasterRate = 0; state.nextUpgradeIdx = 0; state.helpers = [];
      state.milestonesHit = []; state.finaleCount = 0; state.finaleShown = false;
      state.totalGifts = 0; state.totalLikes = 0; state.totalComments = 0;
      state.totalFollows = 0; state.totalShares = 0; state.likePulseCount = 0;
      state.craneGrabs = 0; state.fireworks = 0; state.pendingPresents = 0;
      state.collectFrac = 0;
      pool.length = 0; particles = [];
      overlayEl.classList.add('hidden');
      store.clear();
      addPresents(350, null);
      renderHUD();
    }
  });
})();
