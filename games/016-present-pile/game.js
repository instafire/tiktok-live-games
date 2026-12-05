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
      ppFloater(430, 560, '❤️ +' + TikLive.fmtNum(pulses * SETTINGS.likePulseCollect) + ' collected!', '#f9a8d4', 46);
      ppBurst(430, 610, 24, ['#f9a8d4', '#7dd3fc', '#ffffff'], 1);
      ppComboBump();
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
  // ---- pass-2 juice state (presentation only; mechanics untouched)
  var ppFloaters = [], ppParts = [], ppShakeUntil = 0, ppShakeMag = 0;
  var ppCombo = 0, ppBestCombo = 0, ppLastHelpAt = 0, ppLastEventAt = Date.now(), ppEventCount = 0;
  var ppCollectedShown = null, ppBankShown = null, ppTensionKey = '', ppCtaText = '';
  var ppAnticipateUntil = 0, ppMoodOverride = '', ppMoodUntil = 0, ppLookX = 548;
  var ppCraneAt = 0, ppPrevBlaster = 1;
  var ppCalloutEl = document.getElementById('pp-callout');
  var ppComboEl = document.getElementById('pp-combo');
  var ppCtaEl = document.getElementById('pp-cta');
  var ppCalloutTimer = null;
  function ppFloater(x, y, text, color, size) {
    ppFloaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 46, at: Date.now() });
    if (ppFloaters.length > 12) ppFloaters.shift();
  }
  function ppBurst(x, y, n, colors, power) {
    if (pausedMotion.matches) return;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.2832, sp = (80 + Math.random() * 280) * (power || 1);
      ppParts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 180, life: 0, ttl: .75 + Math.random() * .8,
        size: 5 + Math.random() * 9, color: colors[i % colors.length], rot: Math.random() * 6.28, vr: (Math.random() - .5) * 10 });
    }
    if (ppParts.length > 220) ppParts.splice(0, ppParts.length - 220);
  }
  function ppShake(mag, ms) { if (!pausedMotion.matches) { ppShakeMag = mag; ppShakeUntil = Date.now() + ms; } }
  function ppCallout(text, ms) {
    ppCalloutEl.textContent = text;
    ppCalloutEl.className = 'show';
    clearTimeout(ppCalloutTimer);
    ppCalloutTimer = setTimeout(function () { ppCalloutEl.className = 'hidden'; }, ms || 2400);
  }
  function ppComboBump() {
    var now = Date.now();
    if (now - ppLastHelpAt > 9000) ppCombo = 0;
    ppLastHelpAt = now; ppCombo++; ppBestCombo = Math.max(ppBestCombo, ppCombo);
    if (ppCombo >= 3) {
      ppComboEl.textContent = '🎁 PRESENT RUSH x' + ppCombo;
      ppComboEl.className = 'show';
      // combo badge carries the streak; no duplicate floater
      TikLive.audio.beep(600 + ppCombo * 65, 90);
    }
  }
  function ppNoteEvent() { ppLastEventAt = Date.now(); ppEventCount++; }
  var ppMuteBtn = document.getElementById('pp-mute');
  function ppSyncMute() { ppMuteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  ppMuteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); ppSyncMute(); });
  ppSyncMute();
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
        rot: (Math.random() - 0.5) * 0.3, bornAt: animationTime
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
      ppFloater(300, 500, '🔧 ' + up.name + '!', '#fde047', 48);
      ppBurst(300, 560, 40, ['#fde047', '#86efac', '#ffffff'], 1.3);
      ppShake(5, 360); ppCallout('🔧 WORKSHOP UPGRADE: ' + up.name.toUpperCase() + '!');
      workshopEl.classList.remove('pp-shop-pop'); void workshopEl.offsetWidth; workshopEl.classList.add('pp-shop-pop');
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
        ppFloater(516, 300, '🎄 ' + TikLive.fmtNum(m) + '!', '#fde047', 64);
        ppBurst(516, 430, 54, ['#fde047', '#86efac', '#f87171', '#ffffff'], 1.6);
        ppShake(7, 500); ppCallout('🎄 MILESTONE — ' + TikLive.fmtNum(m) + ' PRESENTS!', 3200);
        ppMoodOverride = 'proud'; ppMoodUntil = Date.now() + 2600;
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
    document.getElementById('pp-overlay-sub').textContent = 'Santa collected every present. The sleigh is loaded and ready to fly! Best present rush x' + ppBestCombo + ' • ' + TikLive.fmtNum(state.totalGifts) + ' gifts helped.';
    document.getElementById('pp-overlay-note').textContent = 'A fresh pile starts in ' + SETTINGS.finaleSeconds + 's…';
    overlayEl.classList.remove('hidden');
    santaEl.textContent = 'Ho ho ho — 100,000! Merry Christmas, chat!';
    ppBurst(516, 400, 90, ['#fde047', '#86efac', '#f87171', '#7dd3fc', '#ffffff'], 2);
    ppShake(10, 700); ppCallout('🎄 SLEIGH FULL — 100,000!', 3600);
    ppMoodOverride = 'proud'; ppMoodUntil = Date.now() + 5000;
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
    ppCombo = 0; ppBestCombo = 0; ppComboEl.className = 'hidden'; ppTensionKey = '';
    ppCollectedShown = 0; ppCallout('🎁 FRESH PILE — 100,000 TO GO!');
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
    if (ppCollectedShown === null) ppCollectedShown = state.collected;
    if (ppBankShown === null) ppBankShown = state.sleighBanked;
    var ppCollectedDiff = state.collected - ppCollectedShown;
    ppCollectedShown += ppCollectedDiff * 0.35;
    if (Math.abs(state.collected - ppCollectedShown) < 1) ppCollectedShown = state.collected;
    var ppBankDiff = state.sleighBanked - ppBankShown;
    ppBankShown += ppBankDiff * 0.35;
    if (Math.abs(state.sleighBanked - ppBankShown) < 1) ppBankShown = state.sleighBanked;
    collectedEl.textContent = TikLive.fmtNum(Math.round(ppCollectedShown));
    collectedEl.classList.toggle('pp-pop', Math.abs(ppCollectedDiff) > 120);
    bar.set(state.collected, SETTINGS.presentTarget);
    pileEl.textContent = 'Pile: ' + TikLive.fmtNum(state.pile);
    rateEl.textContent = 'Collecting: ' + TikLive.fmtNum(collectRate()) + '/s';
    blasterEl.textContent = '🔫 Blaster Lv ' + state.blasterLevel;
    if (state.blasterLevel !== ppPrevBlaster) {
      ppPrevBlaster = state.blasterLevel;
      blasterEl.classList.remove('pp-rankup'); void blasterEl.offsetWidth; blasterEl.classList.add('pp-rankup');
    }
    var up = SETTINGS.blasterUpgrades[state.nextUpgradeIdx];
    workshopEl.textContent = up
      ? 'Workshop: next — ' + up.name + ' (' + TikLive.fmtNum(up.cost) + ' banked, +' + up.rate + '/s)'
      : 'Workshop: all upgrades owned — max blaster!';
    sleighCountEl.textContent = TikLive.fmtNum(Math.round(ppBankShown)) + ' banked';
    sleighCountEl.classList.toggle('pp-pop', Math.abs(ppBankDiff) > 120);
    sleighBarEl.style.width = Math.min(100, (state.sleighBanked / SETTINGS.presentTarget) * 100) + '%';
    var now = Date.now();
    state.helpers = state.helpers.filter(function (h) { return h.until > now; });
    helpersEl.innerHTML = state.helpers.map(function (h) {
      return '<div class="pp-penguin">🐧<span class="pp-penguin-name">' + TikLive.escapeHtml(h.name) + '</span></div>';
    }).join('');
    // persistent prompt: next milestone, next upgrade, and what each gift does
    var ppNextMile = Math.min(SETTINGS.presentTarget, (Math.floor(state.collected / SETTINGS.milestoneInterval) + 1) * SETTINGS.milestoneInterval);
    var ppToMile = Math.max(0, ppNextMile - state.collected);
    var ppUp = SETTINGS.blasterUpgrades[state.nextUpgradeIdx];
    var ppToUp = ppUp ? Math.max(0, ppUp.cost - state.sleighBanked) : 0;
    workshopEl.classList.toggle('pp-near', !!ppUp && state.sleighBanked >= ppUp.cost * 0.8);
    var ppNextCta = state.finaleShown ? '🎄 Sleigh full! Fresh pile incoming…'
      : ppToMile <= 1000 ? '🔥 ' + TikLive.fmtNum(ppToMile) + ' to the ' + TikLive.fmtNum(ppNextMile) + ' milestone! ❤️ 10 likes = suction pulse'
      : ppUp && ppToUp <= ppUp.cost * 0.2 ? '🔧 ' + TikLive.fmtNum(ppToUp) + ' banked to ' + ppUp.name + '! 🎁 gifts = presents'
      : '🎁 Gift = presents (1 coin = 1) • 🐧 Small = penguin • 🪝 Medium = crane −200 • 🎆 Large = fireworks • ❤️ 10 likes = pulse';
    if (ppNextCta !== ppCtaText) { ppCtaText = ppNextCta; ppCtaEl.textContent = ppNextCta; }
    ppCtaEl.classList.toggle('pp-attract', Date.now() - ppLastEventAt > 18000 || ppEventCount === 0);
    var ppKey = state.finaleShown ? ''
      : SETTINGS.presentTarget - state.collected <= 5000 ? 'finale'
      : ppToMile <= 1000 ? 'mile:' + ppNextMile
      : ppUp && state.sleighBanked >= ppUp.cost * 0.8 ? 'upgrade:' + ppUp.name
      : state.pile >= 20000 ? 'buried' : '';
    if (ppKey && ppKey !== ppTensionKey) {
      if (ppKey === 'finale') ppCallout('🎄 ' + TikLive.fmtNum(SETTINGS.presentTarget - state.collected) + ' TO A FULL SLEIGH!', 3200);
      else if (ppKey.indexOf('mile:') === 0) ppCallout('🔥 ' + TikLive.fmtNum(ppToMile) + ' TO THE MILESTONE!');
      else if (ppKey.indexOf('upgrade:') === 0) ppCallout('🔧 ' + ppUp.name.toUpperCase() + ' ALMOST AFFORDABLE!');
      else ppCallout('🎁 PILE IS HUGE — SEND PENGUINS + CRANES!');
    }
    ppTensionKey = ppKey;
  }
  // ------------------------------------------------------------ drawing (presentation)
  function rnd(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function ellipse(x, y, rx, ry, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }
  function sparkle(x, y, r, alpha, color) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color || '#fffbe6';
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
    ctx.restore();
  }
  function drawParcel(parcel, x, y, rotation, size) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rotation); ctx.scale(size, size);
    var w = parcel.w, h = parcel.h;
    var seed = Math.abs(Math.round(parcel.x * 3 + parcel.y));
    ellipse(3, h / 2 + 4, w * 0.62, 6, 'rgba(70,90,140,.28)');
    // box body with side shading
    ctx.fillStyle = parcel.color; rr(-w / 2, -h / 2, w, h, 4); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.20)'; ctx.fillRect(w * 0.24, -h / 2, w * 0.26, h);
    ctx.fillStyle = 'rgba(255,255,255,.20)'; ctx.fillRect(-w / 2, -h / 2, w * 0.22, h);
    // wrapping pattern
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    if (seed % 3 === 0) {
      for (var d = 0; d < 5; d++) ellipse(-w / 2 + 7 + rnd(seed + d) * (w - 14), -h / 2 + 6 + rnd(seed + d * 7) * (h - 12), 2.6, 2.6, 'rgba(255,255,255,.4)');
    } else if (seed % 3 === 1) {
      ctx.save(); rr(-w / 2, -h / 2, w, h, 4); ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,.30)'; ctx.lineWidth = 3;
      for (var sIdx = -2; sIdx < 4; sIdx++) {
        ctx.beginPath(); ctx.moveTo(-w / 2 + sIdx * 14, h / 2); ctx.lineTo(-w / 2 + sIdx * 14 + h, -h / 2); ctx.stroke();
      }
      ctx.restore();
    }
    // lid
    ctx.fillStyle = parcel.color; rr(-w / 2 - 3, -h / 2 - 6, w + 6, 11, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-w / 2 - 3, -h / 2 - 6, w + 6, 4);
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 1.6; rr(-w / 2 - 3, -h / 2 - 6, w + 6, 11, 4); ctx.stroke();
    // ribbon cross
    ctx.fillStyle = parcel.ribbon;
    ctx.fillRect(-3.5, -h / 2 - 6, 7, h + 6);
    ctx.fillRect(-w / 2, -3.5, w, 7);
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-3.5, -h / 2 - 6, 2.4, h + 6);
    // bow loops
    ctx.strokeStyle = parcel.ribbon; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -h / 2 - 5);
    ctx.bezierCurveTo(-20, -h / 2 - 22, -26, -h / 2 + 2, 0, -h / 2 - 5);
    ctx.bezierCurveTo(26, -h / 2 + 2, 20, -h / 2 - 22, 0, -h / 2 - 5);
    ctx.stroke();
    ellipse(0, -h / 2 - 5, 5, 5, parcel.ribbon);
    // gift tag
    if (seed % 4 === 0) {
      ctx.fillStyle = '#fffbeb'; rr(w * 0.14, h * 0.08, 15, 10, 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1; rr(w * 0.14, h * 0.08, 15, 10, 2); ctx.stroke();
    }
    ctx.restore();
  }
  function pineTree(x, groundY, h, tone, decorated, t, seed) {
    ctx.fillStyle = '#4a2f1a'; ctx.fillRect(x - 6, groundY - 16, 12, 18);
    for (var level = 0; level < 4; level++) {
      var lw = h * 0.34 * (1 - level * 0.17);
      var ly = groundY - 10 - level * h * 0.21;
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.moveTo(x - lw, ly);
      ctx.quadraticCurveTo(x - lw * 0.4, ly - h * 0.10, x, ly - h * 0.30);
      ctx.quadraticCurveTo(x + lw * 0.4, ly - h * 0.10, x + lw, ly);
      ctx.quadraticCurveTo(x, ly + h * 0.055, x - lw, ly);
      ctx.fill();
      ctx.fillStyle = 'rgba(248,250,252,.85)';
      ctx.beginPath();
      ctx.moveTo(x - lw * 0.72, ly - h * 0.045);
      ctx.quadraticCurveTo(x, ly - h * 0.16, x + lw * 0.72, ly - h * 0.045);
      ctx.quadraticCurveTo(x, ly + h * 0.01, x - lw * 0.72, ly - h * 0.045);
      ctx.fill();
    }
    if (decorated) {
      var bulbColors = ['#f87171', '#fde047', '#4ade80', '#60a5fa', '#f0abfc'];
      for (var b = 0; b < 16; b++) {
        var by = groundY - 26 - rnd(seed + b) * h * 0.78;
        var spread = h * 0.30 * (1 - (groundY - by) / h * 0.75);
        var bx = x + (rnd(seed + b * 3) - 0.5) * 2 * spread;
        var on = Math.sin(t * 4 + b * 1.7 + seed) > -0.35;
        if (on) sparkle(bx, by, 9, 0.5, bulbColors[b % 5]);
        ellipse(bx, by, 4.6, 4.6, on ? bulbColors[b % 5] : '#475569');
      }
      sparkle(x, groundY - h - 4, 15, 0.9, '#fde047');
      ellipse(x, groundY - h - 4, 5, 5, '#fbbf24');
    }
  }
  function drawCabin(t) {
    var x = 58, y = 318, w = 308, h = 158;
    ellipse(x + w / 2, y + h + 8, w * 0.58, 16, 'rgba(70,90,140,.25)');
    // chimney + smoke
    ctx.fillStyle = '#7f4a3a'; ctx.fillRect(x + 232, y - 92, 38, 74);
    ctx.fillStyle = '#f8fafc'; rr(x + 226, y - 102, 50, 16, 7); ctx.fill();
    for (var sm = 0; sm < 4; sm++) {
      var sp = (t * 0.16 + sm * 0.25) % 1;
      ctx.globalAlpha = 0.5 * (1 - sp);
      ellipse(x + 252 + sp * 46 + Math.sin(t + sm) * 6, y - 112 - sp * 86, 13 + sp * 24, 10 + sp * 17, '#e2e8f0');
    }
    ctx.globalAlpha = 1;
    // log walls
    ctx.fillStyle = '#8a5a34'; rr(x, y, w, h, 8); ctx.fill();
    for (var log = 0; log < 7; log++) {
      ctx.fillStyle = log % 2 ? 'rgba(0,0,0,.14)' : 'rgba(255,230,190,.10)';
      ctx.fillRect(x + 4, y + 8 + log * 22, w - 8, 10);
      ellipse(x + 8, y + 18 + log * 22, 8, 8, '#c89b6a');
      ellipse(x + w - 8, y + 18 + log * 22, 8, 8, '#c89b6a');
    }
    // roof + snow
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath(); ctx.moveTo(x - 34, y + 8); ctx.lineTo(x + w / 2, y - 96); ctx.lineTo(x + w + 34, y + 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(x - 34, y + 8); ctx.lineTo(x + w / 2, y - 96); ctx.lineTo(x + w + 34, y + 8);
    ctx.lineTo(x + w + 10, y + 8); ctx.lineTo(x + w / 2, y - 70); ctx.lineTo(x - 10, y + 8);
    ctx.closePath(); ctx.fill();
    for (var ic = 0; ic < 7; ic++) {
      var ix = x + 16 + ic * 46;
      ctx.fillStyle = 'rgba(186,230,253,.9)';
      ctx.beginPath(); ctx.moveTo(ix, y + 8); ctx.lineTo(ix + 6, y + 30 + rnd(ic) * 16); ctx.lineTo(ix + 12, y + 8); ctx.closePath(); ctx.fill();
    }
    // warm windows with tree silhouettes + curtains
    [x + 30, x + w - 96].forEach(function (wx) {
      var wg = ctx.createRadialGradient(wx + 33, y + 62, 4, wx + 33, y + 62, 78);
      wg.addColorStop(0, 'rgba(253,224,71,.38)'); wg.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = wg; ctx.fillRect(wx - 44, y - 12, 154, 154);
      ctx.fillStyle = '#fde68a'; rr(wx, y + 30, 66, 66, 7); ctx.fill();
      ctx.fillStyle = '#166534';
      ctx.beginPath(); ctx.moveTo(wx + 33, y + 40); ctx.lineTo(wx + 52, y + 84); ctx.lineTo(wx + 14, y + 84); ctx.closePath(); ctx.fill();
      ellipse(wx + 33, y + 52, 4, 4, '#f87171'); ellipse(wx + 26, y + 68, 4, 4, '#fde047'); ellipse(wx + 41, y + 74, 4, 4, '#60a5fa');
      ctx.fillStyle = 'rgba(185,28,28,.85)';
      ctx.fillRect(wx, y + 30, 13, 66); ctx.fillRect(wx + 53, y + 30, 13, 66);
      ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 6; rr(wx, y + 30, 66, 66, 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wx + 33, y + 30); ctx.lineTo(wx + 33, y + 96); ctx.stroke();
      ctx.fillStyle = '#f8fafc'; rr(wx - 5, y + 94, 76, 10, 5); ctx.fill();
    });
    // door + wreath + lantern
    ctx.fillStyle = '#5b3a1e'; rr(x + 128, y + 44, 56, 114, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x + 146, y + 52); ctx.lineTo(x + 146, y + 150); ctx.moveTo(x + 166, y + 52); ctx.lineTo(x + 166, y + 150); ctx.stroke();
    ellipse(x + 174, y + 104, 5, 5, '#fbbf24');
    ctx.strokeStyle = '#15803d'; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.arc(x + 156, y + 76, 19, 0, Math.PI * 2); ctx.stroke();
    for (var wb = 0; wb < 7; wb++) {
      var wa = wb / 7 * Math.PI * 2;
      ellipse(x + 156 + Math.cos(wa) * 19, y + 76 + Math.sin(wa) * 19, 4, 4, wb % 2 ? '#ef4444' : '#fde047');
    }
    ellipse(x + 156, y + 97, 7, 6, '#dc2626');
    var lg = ctx.createRadialGradient(x + 204, y + 66, 3, x + 204, y + 66, 56);
    lg.addColorStop(0, 'rgba(253,224,71,.5)'); lg.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = lg; ctx.fillRect(x + 146, y + 8, 116, 116);
    ctx.fillStyle = '#292524'; rr(x + 192, y + 48, 24, 34, 6); ctx.fill();
    ellipse(x + 204, y + 65, 7, 10, '#fef9c3');
    // sign
    ctx.fillStyle = '#5b3a1e'; rr(x + 62, y - 34, 184, 34, 10); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; rr(x + 62, y - 34, 184, 34, 10); ctx.stroke();
    ctx.fillStyle = '#fef3c7'; ctx.font = '900 21px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText("SANTA'S WORKSHOP", x + 154, y - 11);
    ctx.textAlign = 'left';
    // string lights under the eaves
    var bulbColors = ['#f87171', '#fde047', '#4ade80', '#60a5fa', '#f0abfc'];
    ctx.strokeStyle = 'rgba(15,23,42,.7)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 8, y + 16);
    ctx.quadraticCurveTo(x + w / 2, y + 52, x + w + 8, y + 16); ctx.stroke();
    for (var b = 0; b < 11; b++) {
      var bp = b / 10;
      var bx = x - 8 + bp * (w + 16);
      var by = y + 16 + Math.sin(bp * Math.PI) * 27;
      var on = Math.sin(t * 5 + b * 1.4) > -0.3;
      if (on) sparkle(bx, by + 8, 10, 0.55, bulbColors[b % 5]);
      ellipse(bx, by + 8, 5.5, 7, on ? bulbColors[b % 5] : '#475569');
    }
  }
  function drawSanta(x, groundY, t, mood) {
    var excited = mood === true || mood === 'excited' || mood === 'proud';
    var bob = mood === 'proud' ? -Math.abs(Math.sin(t * 5)) * 16 : mood === 'sleepy' ? Math.sin(t * 1.1) * 2 : Math.sin(t * 2.2) * 4;
    var y = groundY + bob;
    ellipse(x, groundY + 10, 104, 17, 'rgba(70,90,140,.35)');
    ctx.save(); ctx.translate(x, y);
    // boots + legs
    ctx.fillStyle = '#991b1b';
    rr(-58, -104, 44, 88, 16); ctx.fill(); rr(16, -104, 44, 88, 16); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(-58, -34, 44, 13); ctx.fillRect(16, -34, 44, 13);
    ctx.fillStyle = '#292524';
    rr(-70, -24, 64, 25, 11); ctx.fill(); rr(8, -24, 64, 25, 11); ctx.fill();
    ctx.fillStyle = '#fbbf24'; rr(-70, -28, 64, 7, 3); ctx.fill(); rr(8, -28, 64, 7, 3); ctx.fill();
    // coat body (big belly)
    var coat = ctx.createLinearGradient(-86, -240, 86, -80);
    coat.addColorStop(0, '#ef4444'); coat.addColorStop(0.55, '#dc2626'); coat.addColorStop(1, '#991b1b');
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(-62, -238);
    ctx.quadraticCurveTo(-98, -160, -82, -92);
    ctx.quadraticCurveTo(0, -68, 82, -92);
    ctx.quadraticCurveTo(98, -160, 62, -238);
    ctx.quadraticCurveTo(0, -260, -62, -238);
    ctx.closePath(); ctx.fill();
    // white trim + hem
    ctx.fillStyle = '#f8fafc';
    rr(-13, -244, 26, 150, 12); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -88, 84, 20, 0, 0, Math.PI); ctx.fill();
    [-196, -158].forEach(function (by) { ellipse(0, by, 8, 8, '#fbbf24'); });
    // belt
    ctx.fillStyle = '#292524'; ctx.fillRect(-84, -132, 168, 26);
    ctx.fillStyle = '#fbbf24'; rr(-24, -130, 48, 22, 5); ctx.fill();
    ctx.fillStyle = '#292524'; rr(-14, -125, 28, 12, 3); ctx.fill();
    // left arm waving (both up when excited)
    var wave = excited ? Math.sin(t * 9) * 0.4 : mood === 'sleepy' ? Math.sin(t * 1.2) * 0.08 : Math.sin(t * 3.2) * 0.28;
    ctx.save(); ctx.translate(-66, -224); ctx.rotate(2.35 + wave);
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 38; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(6, 78); ctx.stroke();
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 40;
    ctx.beginPath(); ctx.moveTo(4, 62); ctx.lineTo(6, 78); ctx.stroke();
    ellipse(8, 94, 19, 21, '#f7c59a');
    ctx.strokeStyle = '#f7c59a'; ctx.lineWidth = 8;
    [-12, -4, 4, 12].forEach(function (fx) {
      ctx.beginPath(); ctx.moveTo(8 + fx, 104); ctx.lineTo(8 + fx * 1.25, 122); ctx.stroke();
    });
    ctx.restore();
    // right arm holding the toy blaster toward the pile
    var aim = excited ? -1.9 + Math.sin(t * 9) * 0.25 : mood === 'sleepy' ? -0.55 : mood === 'worried' ? -1.05 + Math.sin(t * 7) * 0.05 : -1.25 + Math.sin(t * 2.2) * 0.07;
    ctx.save(); ctx.translate(66, -224); ctx.rotate(aim);
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 38; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(6, 80); ctx.stroke();
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 40;
    ctx.beginPath(); ctx.moveTo(4, 64); ctx.lineTo(6, 80); ctx.stroke();
    ellipse(8, 94, 18, 18, '#f7c59a');
    ctx.restore();
    // blaster (drawn in world space at the hand)
    var handX = x + 66 + Math.sin(-aim) * 96, handY = y - 224 + Math.cos(aim) * 96;
    ctx.restore();
    drawBlaster(handX, handY, t, excited);
    ctx.save(); ctx.translate(x, y);
    // beard (layered scallops)
    var hy = -292;
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(-58, hy - 6);
    ctx.quadraticCurveTo(-72, hy + 66, -34, hy + 104);
    ctx.quadraticCurveTo(-16, hy + 78, 0, hy + 116);
    ctx.quadraticCurveTo(16, hy + 78, 34, hy + 104);
    ctx.quadraticCurveTo(72, hy + 66, 58, hy - 6);
    ctx.quadraticCurveTo(0, hy - 34, -58, hy - 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(148,163,184,.35)';
    [-38, -14, 12, 36].forEach(function (ox) {
      ctx.beginPath(); ctx.ellipse(ox, hy + 62, 9, 30, ox / 90, 0, Math.PI * 2); ctx.fill();
    });
    // face
    ellipse(-54, hy - 8, 12, 16, '#f7c59a'); ellipse(54, hy - 8, 12, 16, '#f7c59a');
    ellipse(0, hy - 16, 54, 50, '#f9cfa8');
    var blink = mood === 'sleepy' ? (t % 2.8) < 0.62 : mood === 'proud' ? (t % 1.7) < 0.16 : (t % 3.6) < 0.12;
    [-21, 21].forEach(function (ex) {
      if (blink) {
        ctx.strokeStyle = '#33241a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 9, hy - 18); ctx.lineTo(ex + 9, hy - 18); ctx.stroke();
      } else {
        ellipse(ex, hy - 20, 11, 12, '#ffffff');
        var ppLook = Math.max(-4, Math.min(4, (ppLookX - x) / 110)); ellipse(ex + ppLook, hy - 18, 6, mood === 'worried' ? 8 : 7, '#33241a');
        ellipse(ex + 4, hy - 21, 2.2, 2.2, '#ffffff');
      }
      // round gold glasses
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(ex, hy - 19, 17, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(-4, hy - 22); ctx.lineTo(4, hy - 22); ctx.stroke();
    // bushy white brows
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    if (mood === 'worried') {
      ctx.beginPath(); ctx.moveTo(-36, hy - 48); ctx.lineTo(-7, hy - 38); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(36, hy - 48); ctx.lineTo(7, hy - 38); ctx.stroke();
    } else if (mood === 'sleepy') {
      ctx.beginPath(); ctx.moveTo(-36, hy - 38); ctx.lineTo(-7, hy - 36); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(7, hy - 36); ctx.lineTo(36, hy - 38); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(-36, hy - 42); ctx.quadraticCurveTo(-21, hy - 52, -7, hy - 42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(7, hy - 42); ctx.quadraticCurveTo(21, hy - 52, 36, hy - 42); ctx.stroke();
    }
    // nose + cheeks
    ellipse(0, hy - 2, 11, 9, '#f0917a');
    ellipse(-3, hy - 5, 4, 3, 'rgba(255,255,255,.7)');
    ellipse(-37, hy + 2, 13, 8, 'rgba(244,114,182,.6)');
    ellipse(37, hy + 2, 13, 8, 'rgba(244,114,182,.6)');
    // mustache + mouth
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.ellipse(-17, hy + 14, 20, 10, 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(17, hy + 14, 20, 10, -0.35, 0, Math.PI * 2); ctx.fill();
    if (mood === 'sleepy') { ellipse(0, hy + 30, 10, 13, '#7c2d12'); ellipse(0, hy + 36, 6, 5, '#f472b6'); }
    else if (excited) { ellipse(0, hy + 28, 12, 14, '#7c2d12'); ellipse(0, hy + 34, 7, 6, '#f472b6'); }
    else {
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, hy + 16, 15, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    }
    // hat with floppy tip + pompom
    var flop = Math.sin(t * 2.2) * 7;
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(-58, hy - 52);
    ctx.quadraticCurveTo(-30, hy - 118, 26, hy - 112);
    ctx.quadraticCurveTo(76 + flop, hy - 104, 84 + flop, hy - 58);
    ctx.quadraticCurveTo(40, hy - 74, 20, hy - 56);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.15)';
    ctx.beginPath(); ctx.moveTo(20, hy - 56); ctx.quadraticCurveTo(40, hy - 74, 84 + flop, hy - 58); ctx.quadraticCurveTo(66 + flop, hy - 84, 30, hy - 88); ctx.closePath(); ctx.fill();
    ellipse(86 + flop, hy - 50, 19, 19, '#f8fafc');
    ellipse(80 + flop, hy - 56, 7, 7, '#ffffff');
    ctx.fillStyle = '#f8fafc'; rr(-62, hy - 66, 124, 27, 13); ctx.fill();
    ctx.fillStyle = 'rgba(148,163,184,.3)'; ctx.fillRect(-62, hy - 46, 124, 6);
    sparkle(-34, hy - 92, 10, 0.7 + Math.sin(t * 5) * 0.3);
    ctx.restore();
    if (mood === 'sleepy') {
      ctx.fillStyle = 'rgba(186,230,253,.95)'; ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Z', x + 92, y - 390 + Math.sin(t * 2) * 6);
      ctx.font = '900 46px system-ui, sans-serif';
      ctx.fillText('Z', x + 122, y - 436 + Math.sin(t * 2 + 1) * 7);
      ctx.textAlign = 'left';
    }
    if (mood === 'proud') { sparkle(x - 92, y - 360, 15, .9, '#fde047'); sparkle(x + 96, y - 318, 13, .8, '#86efac'); }
    return { handX: handX, handY: handY };
  }
  function drawBlaster(x, y, t, excited) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.06 + Math.sin(t * 2.2) * 0.03);
    // suction rings from the muzzle
    for (var ring = 0; ring < 3; ring++) {
      var rp = ((t * 1.5 + ring / 3) % 1);
      ctx.strokeStyle = 'rgba(125,211,252,' + (0.75 * (1 - rp)) + ')';
      ctx.lineWidth = 5 - rp * 2.5;
      ctx.beginPath(); ctx.ellipse(118 + rp * 86, 0, 12 + rp * 30, 20 + rp * 44, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // tank + body + barrel
    ellipse(-16, -30, 24, 24, 'rgba(186,230,253,.85)');
    ctx.strokeStyle = '#0369a1'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(-16, -30, 24, 0, Math.PI * 2); ctx.stroke();
    drawParcel({ x: 3, y: 7, w: 24, h: 20, color: '#e11d48', ribbon: '#fde047' }, -16, -30, 0.2, 0.8);
    var bodyG = ctx.createLinearGradient(0, -26, 0, 26);
    bodyG.addColorStop(0, '#2dd4bf'); bodyG.addColorStop(1, '#0f766e');
    ctx.fillStyle = bodyG; rr(-38, -24, 104, 48, 20); ctx.fill();
    ctx.strokeStyle = '#134e4a'; ctx.lineWidth = 4; rr(-38, -24, 104, 48, 20); ctx.stroke();
    ctx.fillStyle = '#f59e0b'; rr(-38, -24, 20, 48, 10); ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(66, -17); ctx.lineTo(116, -30); ctx.lineTo(116, 30); ctx.lineTo(66, 17); ctx.closePath(); ctx.fill();
    ellipse(116, 0, 11, 30, '#7f1d1d');
    ellipse(118, 0, 7, 22, '#fca5a5');
    // grip + trigger + star badge + level pips
    ctx.fillStyle = '#134e4a'; rr(-6, 20, 20, 36, 8); ctx.fill();
    sparkle(26, 0, 15, 0.95, '#fde047');
    for (var pip = 0; pip < Math.min(6, state.blasterLevel); pip++) {
      ellipse(-26 + pip * 15, 34, 5, 5, '#fde047');
    }
    ctx.fillStyle = '#ffffff'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Lv ' + state.blasterLevel, 28, -34);
    ctx.textAlign = 'left';
    ctx.restore();
  }
  function drawPenguin(x, groundY, t, idx, name, helper) {
    var scarves = ['#dc2626', '#2563eb', '#16a34a', '#9333ea', '#d97706'];
    var waddle = Math.sin(t * 6 + idx * 1.8) * 0.07;
    var hop = Math.abs(Math.sin(t * 6 + idx * 1.8)) * 7;
    ellipse(x, groundY + 6, 52, 11, 'rgba(70,90,140,.35)');
    var ppAge = helper && helper.bornAt ? (Date.now() - helper.bornAt) / 1000 : 1;
    var ppPop = ppAge < .45 ? .35 + (ppAge / .45) * .82 : 1 + Math.max(0, .17 - (ppAge - .45) * .35);
    var ppTired = helper && helper.until - Date.now() < 5000;
    ctx.save(); ctx.translate(x, groundY - hop); ctx.rotate(waddle); ctx.scale(ppPop, ppPop);
    // feet
    ellipse(-20, -4, 17, 8, '#f59e0b'); ellipse(20, -4, 17, 8, '#f59e0b');
    // body + belly
    var bodyG = ctx.createLinearGradient(-48, -140, 48, 0);
    bodyG.addColorStop(0, '#334155'); bodyG.addColorStop(1, '#0f172a');
    ctx.fillStyle = bodyG;
    ctx.beginPath(); ctx.ellipse(0, -72, 50, 72, 0, 0, Math.PI * 2); ctx.fill();
    ellipse(0, -58, 33, 52, '#f8fafc');
    ellipse(0, -40, 24, 34, '#ffffff');
    // flippers: one waving, one holding a present
    ctx.save(); ctx.translate(-44, -96); ctx.rotate(-2.2 + Math.sin(t * 7 + idx) * 0.4);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.ellipse(0, 26, 13, 34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save(); ctx.translate(44, -96); ctx.rotate(0.85);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.ellipse(0, 26, 13, 34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    drawParcel({ x: idx * 31 + 5, y: 9, w: 34, h: 28, color: COLORS[idx % COLORS.length], ribbon: '#fde047' }, 58, -58, 0.12, 1);
    // face
    ellipse(0, -122, 34, 30, '#f8fafc');
    var blink = ppTired ? ((t + idx * 0.6) % 2.6) < 0.5 : ((t + idx * 0.6) % 3.3) < 0.11;
    [-13, 13].forEach(function (ex) {
      if (blink) {
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 6, -128); ctx.lineTo(ex + 6, -128); ctx.stroke();
      } else {
        ellipse(ex + Math.max(-3, Math.min(3, (ppLookX - x) / 150)), -129, 6.5, 8, '#0f172a');
        ellipse(ex + 2, -132, 2.2, 2.2, '#ffffff');
      }
    });
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(-9, -116); ctx.lineTo(9, -116); ctx.lineTo(0, -104); ctx.closePath(); ctx.fill();
    ellipse(-24, -112, 8, 5, 'rgba(244,114,182,.65)'); ellipse(24, -112, 8, 5, 'rgba(244,114,182,.65)');
    // scarf + tail
    ctx.fillStyle = scarves[idx % scarves.length];
    rr(-34, -100, 68, 17, 8); ctx.fill();
    ctx.save(); ctx.translate(24, -86); ctx.rotate(Math.sin(t * 6 + idx) * 0.18);
    rr(-9, 0, 18, 42, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(-9, 30, 18, 5); ctx.fillRect(-9, 38, 18, 4);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(-34, -95, 68, 4);
    // earmuffs
    ctx.strokeStyle = scarves[idx % scarves.length]; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, -128, 36, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ellipse(-36, -124, 11, 13, scarves[idx % scarves.length]);
    ellipse(36, -124, 11, 13, scarves[idx % scarves.length]);
    ctx.restore();
    // name tag
    var label = (name || 'Penguin').slice(0, 10);
    ctx.font = '900 22px system-ui, sans-serif';
    var w = ctx.measureText(label).width + 30;
    var ty = groundY - 196 - hop;
    ctx.fillStyle = 'rgba(15,23,42,.88)'; rr(x - w / 2, ty, w, 36, 18); ctx.fill();
    ctx.strokeStyle = scarves[idx % scarves.length]; ctx.lineWidth = 3; rr(x - w / 2, ty, w, 36, 18); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText('🐧 ' + label, x, ty + 25);
    ctx.textAlign = 'left';
  }
  function drawReindeer(x, groundY, t) {
    var bob = Math.sin(t * 2.6) * 3;
    ellipse(x, groundY + 8, 78, 13, 'rgba(70,90,140,.35)');
    ctx.save(); ctx.translate(x, groundY + bob);
    // legs
    ctx.fillStyle = '#8a5a34';
    [[-44, 0], [-24, 6], [30, 6], [50, 0]].forEach(function (leg, li) {
      var lift = li % 2 ? Math.max(0, Math.sin(t * 3.4 + li)) * 7 : 0;
      rr(leg[0], -72 + leg[1] - lift, 15, 66, 7); ctx.fill();
      ctx.fillStyle = '#3b2314'; rr(leg[0] - 2, -14 + leg[1] - lift, 20, 13, 5); ctx.fill();
      ctx.fillStyle = '#8a5a34';
    });
    // body + belly + spots
    var bodyG = ctx.createLinearGradient(0, -170, 0, -60);
    bodyG.addColorStop(0, '#b07a45'); bodyG.addColorStop(1, '#8a5a34');
    ctx.fillStyle = bodyG;
    ctx.beginPath(); ctx.ellipse(0, -112, 76, 52, 0, 0, Math.PI * 2); ctx.fill();
    ellipse(6, -88, 52, 30, '#e8c39a');
    ctx.fillStyle = 'rgba(255,244,220,.75)';
    [[-42, -132], [-12, -146], [24, -138], [-28, -112], [44, -118]].forEach(function (s) { ellipse(s[0], s[1], 8, 6, 'rgba(255,244,220,.75)'); });
    // tail wag
    ctx.save(); ctx.translate(72, -132); ctx.rotate(0.7 + Math.sin(t * 7) * 0.35);
    ellipse(0, 16, 11, 22, '#e8c39a'); ctx.restore();
    // saddle blanket + harness
    ctx.fillStyle = '#dc2626'; rr(-30, -166, 68, 38, 12); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(-34, -132, 76, 8);
    sparkle(4, -146, 13, 0.9, '#fde047');
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(-58, -140); ctx.quadraticCurveTo(-30, -104, -58, -78); ctx.stroke();
    ellipse(-52, -112, 9, 9, '#fbbf24');
    // neck + head (facing left toward Santa)
    ctx.strokeStyle = '#a06a38'; ctx.lineWidth = 40; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-56, -132); ctx.lineTo(-92, -186); ctx.stroke();
    var hx = -104, hy = -202 + Math.sin(t * 2.6) * 4;
    // ears
    var twitch = Math.sin(t * 9) > 0.92 ? 0.3 : 0;
    ctx.save(); ctx.translate(hx + 30, hy - 22); ctx.rotate(0.7 + twitch);
    ellipse(0, -16, 11, 24, '#a06a38'); ellipse(0, -16, 6, 16, '#f2b8c6'); ctx.restore();
    ctx.save(); ctx.translate(hx + 52, hy - 14); ctx.rotate(1.15);
    ellipse(0, -14, 10, 21, '#8a5a34'); ellipse(0, -14, 5, 13, '#f2b8c6'); ctx.restore();
    // antlers
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    [[hx + 18, -0.5], [hx + 40, -0.15]].forEach(function (ant) {
      ctx.save(); ctx.translate(ant[0], hy - 30); ctx.rotate(ant[1]);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-8, -44, 4, -84); ctx.stroke();
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-4, -34); ctx.lineTo(-28, -52); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -58); ctx.lineTo(24, -78); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(2, -76); ctx.lineTo(-14, -98); ctx.stroke();
      ctx.restore();
    });
    // head + muzzle + glowing red nose
    ellipse(hx, hy, 40, 36, '#b07a45');
    ellipse(hx - 34, hy + 14, 27, 21, '#e8c39a');
    var noseGlow = ctx.createRadialGradient(hx - 56, hy + 8, 2, hx - 56, hy + 8, 42);
    noseGlow.addColorStop(0, 'rgba(239,68,68,.55)'); noseGlow.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = noseGlow; ctx.fillRect(hx - 100, hy - 36, 88, 88);
    ellipse(hx - 56, hy + 8, 13, 12, '#dc2626');
    ellipse(hx - 60, hy + 3, 4.5, 4, 'rgba(255,255,255,.9)');
    // breath puffs
    for (var bp = 0; bp < 2; bp++) {
      var pp = (t * 0.5 + bp * 0.5) % 1;
      ctx.globalAlpha = 0.4 * (1 - pp);
      ellipse(hx - 72 - pp * 34, hy + 16 - pp * 12, 7 + pp * 13, 5 + pp * 9, '#f1f5f9');
    }
    ctx.globalAlpha = 1;
    // eye + brow + cheek + smile
    var blink = (t % 3.9) < 0.12;
    if (blink) {
      ctx.strokeStyle = '#33241a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(hx - 22, hy - 12); ctx.lineTo(hx - 4, hy - 12); ctx.stroke();
    } else {
      ellipse(hx - 13, hy - 13, 10, 12, '#ffffff');
      ellipse(hx - 16, hy - 11, 5.5, 7, '#33241a');
      ellipse(hx - 14, hy - 15, 2.2, 2.2, '#ffffff');
      ctx.strokeStyle = '#33241a'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx - 24, hy - 22); ctx.lineTo(hx - 30, hy - 28); ctx.stroke();
    }
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(hx - 26, hy - 30); ctx.quadraticCurveTo(hx - 13, hy - 36, hx, hy - 30); ctx.stroke();
    ellipse(hx - 2, hy + 8, 10, 6, 'rgba(244,114,182,.55)');
    ctx.strokeStyle = '#7c4a21'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(hx - 36, hy + 20, 12, Math.PI * 0.1, Math.PI * 0.75); ctx.stroke();
    // scarf
    ctx.fillStyle = '#16a34a'; rr(hx + 2, hy + 30, 52, 17, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(hx + 2, hy + 36, 52, 4);
    ctx.restore();
  }
  function drawSleigh(x, groundY, t) {
    ellipse(x, groundY + 10, 150, 16, 'rgba(70,90,140,.35)');
    ctx.save(); ctx.translate(x, groundY);
    // runners
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-138, -6); ctx.lineTo(118, -6);
    ctx.quadraticCurveTo(152, -8, 150, -38); ctx.stroke();
    ctx.lineWidth = 7;
    [-96, -30, 44, 102].forEach(function (ox) {
      ctx.beginPath(); ctx.moveTo(ox, -8); ctx.lineTo(ox + 8, -44); ctx.stroke();
    });
    // body with curved prow
    var bodyG = ctx.createLinearGradient(0, -150, 0, -40);
    bodyG.addColorStop(0, '#ef4444'); bodyG.addColorStop(1, '#991b1b');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.moveTo(-128, -52);
    ctx.quadraticCurveTo(-140, -128, -96, -142);
    ctx.lineTo(74, -142);
    ctx.quadraticCurveTo(128, -140, 140, -92);
    ctx.quadraticCurveTo(146, -58, 116, -48);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-96, -142); ctx.lineTo(74, -142);
    ctx.quadraticCurveTo(128, -140, 140, -92); ctx.stroke();
    ctx.strokeStyle = 'rgba(251,191,36,.75)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-122, -84); ctx.quadraticCurveTo(0, -64, 128, -84); ctx.stroke();
    [-70, 0, 70].forEach(function (ox) { sparkle(ox, -104, 13, 0.9, '#fde047'); });
    // seat back + lantern
    ctx.fillStyle = '#7f1d1d'; rr(-132, -196, 34, 72, 14); ctx.fill();
    ctx.fillStyle = '#f8fafc'; rr(-132, -204, 34, 16, 8); ctx.fill();
    var lg = ctx.createRadialGradient(128, -128, 3, 128, -128, 62);
    lg.addColorStop(0, 'rgba(253,224,71,.55)'); lg.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = lg; ctx.fillRect(62, -194, 132, 132);
    ctx.fillStyle = '#292524'; rr(116, -148, 25, 36, 6); ctx.fill();
    ellipse(128, -130, 8, 11, '#fef9c3');
    // overflowing sack of presents
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.moveTo(-72, -138);
    ctx.quadraticCurveTo(-86, -216, -30, -238);
    ctx.quadraticCurveTo(38, -252, 66, -206);
    ctx.quadraticCurveTo(82, -168, 62, -138);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.beginPath(); ctx.ellipse(-34, -196, 20, 42, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#14532d'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-66, -152); ctx.quadraticCurveTo(0, -134, 60, -152); ctx.stroke();
    drawParcel({ x: 11, y: 3, w: 52, h: 42, color: '#2563eb', ribbon: '#fde047' }, -38, -238, -0.18, 1);
    drawParcel({ x: 23, y: 5, w: 46, h: 38, color: '#e11d48', ribbon: '#ffffff' }, 22, -246, 0.14, 1);
    drawParcel({ x: 37, y: 7, w: 38, h: 32, color: '#d97706', ribbon: '#16a34a' }, 58, -216, 0.4, 1);
    sparkle(-66, -262, 12, 0.7 + Math.sin(t * 5) * 0.3);
    sparkle(52, -272, 10, 0.7 + Math.cos(t * 4.4) * 0.3);
    ctx.restore();
  }
  function speechBubble(x, y, text) {
    ctx.save();
    ctx.font = '900 27px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 42;
    ctx.fillStyle = 'rgba(30,27,75,.35)'; rr(x - w / 2 + 4, y + 5, w, 54, 17); ctx.fill();
    ctx.fillStyle = '#fffbeb'; rr(x - w / 2, y, w, 54, 17); ctx.fill();
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 3; rr(x - w / 2, y, w, 54, 17); ctx.stroke();
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath(); ctx.moveTo(x - 34, y + 52); ctx.lineTo(x - 6, y + 52); ctx.lineTo(x - 28, y + 78); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7f1d1d'; ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 37);
    ctx.restore();
  }

  function drawScene() {
    var W = canvas.width, H = canvas.height;
    var t = pausedMotion.matches ? 0 : animationTime / 1000;
    var excited = particles.length > 14;
    var ppMood = Date.now() < ppMoodUntil ? ppMoodOverride
      : excited ? 'excited'
      : SETTINGS.presentTarget - state.collected <= 5000 ? 'proud'
      : state.pile >= 20000 ? 'worried'
      : Date.now() - ppLastEventAt > 18000 ? 'sleepy' : 'happy';
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (Date.now() < ppShakeUntil && !pausedMotion.matches) {
      var ppShK = Math.max(0, (ppShakeUntil - Date.now()) / 700);
      ctx.translate((Math.random() - .5) * ppShakeMag * 2 * ppShK, (Math.random() - .5) * ppShakeMag * 1.4 * ppShK);
    }
    // ---- night sky, aurora, stars, moon
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#141033'); sky.addColorStop(0.38, '#2b2568');
    sky.addColorStop(0.55, '#5b5aa8'); sky.addColorStop(0.62, '#c7d2fe'); sky.addColorStop(1, '#f8fafc');
    ctx.fillStyle = sky; ctx.fillRect(-40, -40, W + 80, H + 80);
    for (var aur = 0; aur < 3; aur++) {
      ctx.save(); ctx.globalAlpha = 0.16 - aur * 0.04;
      ctx.fillStyle = aur === 1 ? '#f0abfc' : '#4ade80';
      ctx.beginPath(); ctx.moveTo(0, 66 + aur * 34);
      for (var ax = 0; ax <= W; ax += 64) {
        ctx.lineTo(ax, 66 + aur * 34 + Math.sin(ax / 190 + t * 0.7 + aur * 1.6) * 34);
      }
      for (var ax2 = W; ax2 >= 0; ax2 -= 64) {
        ctx.lineTo(ax2, 128 + aur * 34 + Math.sin(ax2 / 190 + t * 0.7 + aur * 1.6) * 34);
      }
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    for (var star = 0; star < 110; star++) {
      var sx = rnd(star * 3) * W, sy = rnd(star * 7) * 400;
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.8 + star * 1.3));
      ctx.globalAlpha = tw;
      if (star % 9 === 0) sparkle(sx, sy, 8, tw, '#fef9c3');
      else ellipse(sx, sy, 1.6 + rnd(star) * 1.8, 1.6 + rnd(star) * 1.8, star % 4 ? '#e0e7ff' : '#fde68a');
    }
    ctx.globalAlpha = 1;
    var moonGlow = ctx.createRadialGradient(676, 104, 10, 676, 104, 130);
    moonGlow.addColorStop(0, 'rgba(254,249,195,.5)'); moonGlow.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = moonGlow; ctx.fillRect(530, -30, 300, 280);
    ellipse(676, 104, 52, 52, '#fef9c3');
    ellipse(656, 88, 11, 11, '#fde68a'); ellipse(692, 122, 8, 8, '#fde68a'); ellipse(668, 128, 6, 6, '#fde68a');
    ellipse(646, 112, 5, 5, '#fde68a');
    ctx.strokeStyle = 'rgba(217,119,6,.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(676, 104, 52, 0, Math.PI * 2); ctx.stroke();
    // ---- distant mountains + forest layers
    ctx.fillStyle = '#3d3a75';
    ctx.beginPath(); ctx.moveTo(0, 470);
    [[90, 348], [210, 430], [330, 322], [470, 438], [600, 338], [730, 436], [860, 330], [970, 424], [1032, 372]].forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); });
    ctx.lineTo(W, 470); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(248,250,252,.9)';
    [[330, 322], [600, 338], [860, 330]].forEach(function (pt) {
      ctx.beginPath(); ctx.moveTo(pt[0] - 34, pt[1] + 40); ctx.lineTo(pt[0], pt[1]); ctx.lineTo(pt[0] + 34, pt[1] + 40);
      ctx.lineTo(pt[0] + 12, pt[1] + 30); ctx.lineTo(pt[0], pt[1] + 42); ctx.lineTo(pt[0] - 14, pt[1] + 28);
      ctx.closePath(); ctx.fill();
    });
    var ppPar = pausedMotion.matches ? 0 : Math.sin(t * .45) * 9;
    for (var bt = 0; bt < 15; bt++) pineTree(24 + bt * 72 + ppPar, 486, 104 + rnd(bt * 5) * 56, '#2c3e63', false, t, bt * 13);
    drawCabin(t);
    pineTree(430 - ppPar * .6, 492, 196, '#14532d', true, t, 71);
    pineTree(958 - ppPar * .6, 498, 168, '#14532d', true, t, 97);
    pineTree(512 - ppPar * .6, 496, 128, '#166534', false, t, 41);
    // ---- snow field with drifts + sparkle + path
    var snow = ctx.createLinearGradient(0, 450, 0, H);
    snow.addColorStop(0, '#eef2ff'); snow.addColorStop(0.35, '#f8fafc'); snow.addColorStop(1, '#dbeafe');
    ctx.fillStyle = snow;
    ctx.beginPath();
    ctx.moveTo(0, 472);
    ctx.quadraticCurveTo(260, 436, 540, 466);
    ctx.quadraticCurveTo(820, 494, W, 458);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    [[180, 560, 230, 34], [760, 548, 280, 38], [470, 852, 360, 44], [90, 760, 190, 30]].forEach(function (drift) {
      ellipse(drift[0], drift[1], drift[2], drift[3], 'rgba(191,219,254,.45)');
      ellipse(drift[0] - 20, drift[1] - 9, drift[2] * 0.8, drift[3] * 0.7, 'rgba(255,255,255,.8)');
    });
    ctx.strokeStyle = 'rgba(147,197,253,.55)'; ctx.lineWidth = 26; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(230, 492); ctx.quadraticCurveTo(360, 640, 330, 880); ctx.stroke();
    for (var gs = 0; gs < 60; gs++) {
      var gx = rnd(gs * 11) * W, gy = 486 + rnd(gs * 17) * 380;
      if (Math.sin(t * 3 + gs * 2.1) > 0.72) sparkle(gx, gy, 7, 0.75, '#bae6fd');
    }
    // lamp posts
    [392, 640].forEach(function (lx, li) {
      ctx.strokeStyle = '#292524'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lx, 566); ctx.lineTo(lx, 452); ctx.stroke();
      var lampGlow = ctx.createRadialGradient(lx, 436, 3, lx, 436, 74);
      lampGlow.addColorStop(0, 'rgba(253,224,71,.5)'); lampGlow.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = lampGlow; ctx.fillRect(lx - 76, 360, 152, 152);
      ctx.fillStyle = '#292524'; rr(lx - 15, 416, 30, 40, 7); ctx.fill();
      ellipse(lx, 436, 9, 13, '#fef9c3');
      ctx.fillStyle = '#f8fafc'; rr(lx - 18, 408, 36, 11, 5); ctx.fill();
      ellipse(lx, 570, 30, 8, 'rgba(70,90,140,.3)');
    });
    // ---- present mound + pooled presents (depth-sorted)
    ellipse(548, 716, 448, 196, 'rgba(191,219,254,.5)');
    ellipse(548, 700, 420, 182, 'rgba(255,255,255,.75)');
    var sorted = pool.slice().sort(function (a, b) { return a.y - b.y; });
    sorted.forEach(function (p) {
      var ppParcelAge = p.bornAt ? (animationTime - p.bornAt) / 450 : 1;
      var ppParcelScale = ppParcelAge < 1 ? .45 + ppParcelAge * .72 : 1;
      var ppParcelBounce = ppParcelAge < 1 ? -Math.sin(ppParcelAge * Math.PI) * 18 : 0;
      drawParcel(p, p.x + p.w / 2, p.y + p.h / 2 + ppParcelBounce, p.rot, ppParcelScale);
    });
    // sleigh + reindeer (right), deliveries arc into the sack
    drawSleigh(872, 806, t);
    drawReindeer(672, 812, t);
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6; ctx.setLineDash([2, 0]);
    ctx.beginPath(); ctx.moveTo(620, 700); ctx.quadraticCurveTo(690, 726, 748, 716); ctx.stroke();
    deliveries = deliveries.filter(function (item) { return animationTime - item.at < 630; });
    deliveries.forEach(function (item) {
      var time = (animationTime - item.at) / 630;
      var box = item.box;
      var dx = box.x + (872 - box.x) * time;
      var dy = box.y + (556 - box.y) * time - Math.sin(time * Math.PI) * 130;
      ctx.strokeStyle = 'rgba(253,224,71,.55)'; ctx.lineWidth = 4; ctx.setLineDash([3, 12]);
      ctx.lineDashOffset = -animationTime / 14;
      ctx.beginPath(); ctx.moveTo(box.x, box.y); ctx.quadraticCurveTo((box.x + 872) / 2, Math.min(box.y, 556) - 150, dx, dy); ctx.stroke();
      ctx.setLineDash([]);
      drawParcel(box, dx, dy, box.rot + time * 1.4, 1 - time * 0.35);
      sparkle(dx + 18, dy - 16, 10, 0.8);
    });
    // Santa + suction stream to the pile
    ctx.save();
    if (Date.now() < ppAnticipateUntil && !pausedMotion.matches) {
      var ppAnt = Math.sin((ppAnticipateUntil - Date.now()) / 650 * 3.14);
      ctx.translate(172, 862); ctx.scale(1 + ppAnt * .09, 1 - ppAnt * .11); ctx.translate(-172, -862);
    } else if (!pausedMotion.matches) {
      var ppBreath = Math.sin(t * 2.2) * .011;
      ctx.translate(172, 862); ctx.scale(1 + ppBreath, 1 - ppBreath); ctx.translate(-172, -862);
    }
    var santa = drawSanta(172, 862, t, ppMood);
    ctx.restore();
    ctx.strokeStyle = 'rgba(56,189,248,.5)'; ctx.lineWidth = 4; ctx.setLineDash([4, 16]);
    ctx.lineDashOffset = animationTime / 12;
    [-46, 0, 46].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(santa.handX + 128, santa.handY + off * 0.4);
      ctx.quadraticCurveTo(470, 620 + off, 560, 668 + off * 1.4);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    var tips = ['Gifts = presents!', '10 likes = suction!', 'Small gift = penguin!', 'Ho ho ho!'];
    var bubble = ppMood === 'sleepy' ? 'Anyone there…?'
      : ppMood === 'proud' ? 'Almost a full sleigh!'
      : ppMood === 'worried' ? 'So many presents!'
      : excited ? 'Ho ho ho — fireworks!' : state.helpers.length ? 'Thanks, penguins!' : tips[Math.floor(t / 6) % tips.length];
    speechBubble(252, 396, bubble);
    // helper penguins along the front
    var now = Date.now();
    state.helpers.filter(function (h) { return h.until > now; }).slice(0, 5).forEach(function (h, hi) {
      drawPenguin(356 + hi * 122, 868, t, hi, h.name, h);
    });
    // crane claw (canvas version; DOM emoji stays hidden)
    if (!clawEl.classList.contains('hidden')) {
      var ppCraneP = Math.min(1, Math.max(0, (Date.now() - ppCraneAt) / 1200));
      var ppCraneEase = ppCraneP < .42 ? ppCraneP / .42 : ppCraneP < .62 ? 1 : 1 - (ppCraneP - .62) / .38;
      var clawY = 90 + ppCraneEase * 230 + Math.sin(t * 4.6) * 8;
      var clawX = 548 + Math.sin(t * 2.2) * 14;
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 8; ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.moveTo(clawX, 0); ctx.lineTo(clawX, clawY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#475569'; rr(clawX - 44, clawY, 88, 40, 12); ctx.fill();
      ctx.fillStyle = '#f59e0b'; ctx.fillRect(clawX - 44, clawY + 14, 88, 10);
      ellipse(clawX, clawY + 20, 11, 11, '#fde047');
      var open = ppCraneP < .42 ? .85 : ppCraneP < .62 ? .18 : .45;
      [-1, 1].forEach(function (side) {
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 15; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(clawX + side * 34, clawY + 36);
        ctx.quadraticCurveTo(clawX + side * (44 + open * 62), clawY + 96, clawX + side * 30, clawY + 142);
        ctx.stroke();
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(clawX + side * 34, clawY + 36);
        ctx.quadraticCurveTo(clawX + side * (44 + open * 62), clawY + 96, clawX + side * 30, clawY + 142);
        ctx.stroke();
      });
      drawParcel({ x: 17, y: 4, w: 56, h: 46, color: '#9333ea', ribbon: '#fde047' }, clawX - 26, clawY + 118, -0.15, 1);
      drawParcel({ x: 29, y: 6, w: 48, h: 40, color: '#16a34a', ribbon: '#ffffff' }, clawX + 30, clawY + 126, 0.2, 1);
      ctx.fillStyle = 'rgba(15,23,42,.9)'; rr(clawX - 92, clawY - 58, 184, 42, 21); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; rr(clawX - 92, clawY - 58, 184, 42, 21); ctx.stroke();
      ctx.fillStyle = '#fef3c7'; ctx.font = '900 26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('CRANE +200!', clawX, clawY - 29);
      ctx.textAlign = 'left';
    }
    // pile count badge
    if (state.pile > pool.length) {
      var badge = '+' + TikLive.fmtNum(state.pile - pool.length) + ' more presents';
      ctx.font = '900 30px system-ui, sans-serif';
      var bw = ctx.measureText(badge).width + 48;
      ctx.fillStyle = 'rgba(30,27,75,.88)'; rr(W / 2 - bw / 2, 492, bw, 52, 26); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; rr(W / 2 - bw / 2, 492, bw, 52, 26); ctx.stroke();
      ctx.fillStyle = '#fef9c3'; ctx.textAlign = 'center';
      ctx.fillText('🎁 ' + badge, W / 2, 528);
      ctx.textAlign = 'left';
    }
    // fireworks: starburst trails + glow
    particles.forEach(function (pt) {
      var a = Math.max(0, pt.life / 60);
      ctx.save(); ctx.globalAlpha = a;
      ctx.strokeStyle = pt.color; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(pt.x - pt.vx * 5, pt.y - pt.vy * 5); ctx.lineTo(pt.x, pt.y); ctx.stroke();
      ellipse(pt.x, pt.y, pt.size * 0.8, pt.size * 0.8, pt.color);
      ellipse(pt.x, pt.y, pt.size * 0.35, pt.size * 0.35, '#ffffff');
      ctx.restore();
    });
    // foreground pine silhouettes drift opposite the back forest = parallax
    ctx.save(); ctx.globalAlpha = .88;
    pineTree(-18 - ppPar * 2.4, 902, 250, '#0f2f22', false, t, 131);
    pineTree(W + 22 - ppPar * 2.4, 906, 230, '#0f2f22', false, t, 149);
    ctx.restore();
    // gravity bursts + floating score text
    ppParts.forEach(function (p) {
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      sparkle(0, 0, p.size, 1, p.color);
      ctx.restore();
    });
    ppFloaters = ppFloaters.filter(function (f) { return Date.now() - f.at < 1600; });
    ppFloaters.forEach(function (f) {
      var age = (Date.now() - f.at) / 1600;
      var pop = age < .16 ? .6 + age / .16 * .55 : 1.15 - Math.min(.15, (age - .16) * .4);
      ctx.save(); ctx.translate(f.x, f.y - age * 112); ctx.scale(pop, pop);
      ctx.globalAlpha = age > .72 ? 1 - (age - .72) / .28 : 1;
      ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(30,16,51,.92)'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0); ctx.restore();
    });
    // snowfall
    if (!pausedMotion.matches) {
      for (var fl = 0; fl < 95; fl++) {
        var fx = (rnd(fl * 13) * W + Math.sin(t * 0.9 + fl) * 26 + W) % W;
        var fy = (rnd(fl * 19) * H + t * (26 + rnd(fl) * 38)) % H;
        ctx.globalAlpha = 0.35 + rnd(fl * 3) * 0.6;
        ellipse(fx, fy, 2 + rnd(fl) * 3.4, 2 + rnd(fl) * 3.4, '#ffffff');
      }
      ctx.globalAlpha = 1;
    }
    // soft vignette
    var vig = ctx.createRadialGradient(W / 2, H / 2, 360, W / 2, H / 2, 780);
    vig.addColorStop(0, 'rgba(20,16,51,0)'); vig.addColorStop(1, 'rgba(20,16,51,.30)');
    ctx.fillStyle = vig; ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.restore();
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
    ppNoteEvent(); ppLookX = 300;
    ppFloater(300, 600, '👋 ' + ev.viewer.name, '#bae6fd', 40);
    feed.push({ viewer: ev.viewer, text: 'joined the pile! No sign-up needed — gifts, likes and comments all help 🎅' });
  });
  TikLive.on('comment', function (ev) {
    ppNoteEvent(); ppLookX = 548;
    state.totalComments++;
    ppBurst(548, 560, 16, ['#fde047', '#86efac', '#ffffff'], .85);
    floatPresent(ev.viewer.name); // commenter's name rides on a floating present
    feed.push({ viewer: ev.viewer, text: ev.text });
  });
  TikLive.on('like', function (ev) {
    ppNoteEvent(); ppLookX = 548;
    var n = ev.count || 1;
    state.totalLikes += n;
    if (n >= 20) ppFloater(430, 520, '❤️ ' + n + ' likes!', '#f9a8d4', 44);
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    ppNoteEvent(); ppLookX = 548;
    state.totalGifts++;
    var coins = ev.coins || 0;
    var n = Math.round(coins * SETTINGS.giftToPresentRate);
    var tier = ev.tier || TikLive.tier(coins);
    ppAnticipateUntil = Date.now() + 650;
    if (tier !== 'large') ppFloater(516, 250, (tier === 'small' ? '🐧 penguin' : '🪝 crane') + ' incoming…', '#fef3c7', 44);
    ppFloater(650, 520, '+' + TikLive.fmtNum(n) + ' presents!', '#fde047', 48);
    ppBurst(548, 560, tier === 'large' ? 44 : 24, ['#fde047', '#86efac', '#f87171', '#ffffff'], tier === 'large' ? 1.5 : 1);
    TikLive.audio.beep(tier === 'large' ? 880 : tier === 'medium' ? 660 : 520, 110);
    addPresents(n, ev.viewer);
    queue.push({
      run: function () {
        if (tier === 'small') {
          // helper penguin, auto-collects for 30s (cap on visible penguins)
          if (state.helpers.length < SETTINGS.maxPenguins) {
            state.helpers.push({ name: ev.viewer.name, bornAt: Date.now(), until: Date.now() + SETTINGS.penguinDurationSeconds * 1000 });
          } else {
            state.helpers[0].until = Date.now() + SETTINGS.penguinDurationSeconds * 1000; state.helpers[0].bornAt = Date.now();
          }
          feed.push({ viewer: ev.viewer, text: '🐧 sent a helper penguin! It collects for ' + SETTINGS.penguinDurationSeconds + 's' });
          ppFloater(430, 650, '🐧 ' + ev.viewer.name + ' penguin!', '#bae6fd', 44);
          ppBurst(430, 720, 26, ['#bae6fd', '#ffffff', '#fde047'], 1);
          ppComboBump(); ppCallout('🐧 HELPER PENGUIN DEPLOYED!');
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          // crane claw grabs a burst at once
          ppCraneAt = Date.now();
          clawEl.classList.remove('hidden');
          setTimeout(function () { clawEl.classList.add('hidden'); }, 1200);
          state.craneGrabs++;
          collectNow(SETTINGS.craneBurst);
          feed.push({ viewer: ev.viewer, text: '🪝 crane claw grabbed ' + TikLive.fmtNum(SETTINGS.craneBurst) + ' presents at once!' });
          ppFloater(548, 430, '🪝 −' + TikLive.fmtNum(SETTINGS.craneBurst) + ' grabbed!', '#fde047', 54);
          ppBurst(548, 620, 42, ['#ffffff', '#fde047', '#86efac'], 1.35);
          ppShake(7, 460); ppComboBump(); ppCallout('🪝 CRANE CLAW GRAB!');
          TikLive.audio.thud();
        } else {
          // large gift: fireworks celebration, visual + sound only
          burstFireworks(60);
          feed.push({ viewer: ev.viewer, text: '🎆 FIREWORKS! What a gift!' });
          // callout carries the fireworks banner
          ppBurst(516, 380, 56, ['#f0abfc', '#fde047', '#7dd3fc', '#ffffff'], 1.7);
          ppShake(8, 560); ppComboBump(); ppCallout('🎆 FIREWORKS FOR ' + ev.viewer.name.toUpperCase() + '!');
          ppMoodOverride = 'excited'; ppMoodUntil = Date.now() + 2400;
          TikLive.audio.fanfare();
        }
        renderHUD();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    ppNoteEvent(); ppLookX = 548;
    state.totalFollows++;
    ppFloater(548, 470, '🎁 +' + SETTINGS.followBurst + ' follow burst!', '#bbf7d0', 46);
    ppBurst(548, 560, 24, ['#86efac', '#fde047', '#ffffff'], 1);
    ppComboBump();
    addPresents(SETTINGS.followBurst, null);
    feed.push({ viewer: ev.viewer, text: 'followed — +' + SETTINGS.followBurst + ' presents burst! 🎁' });
    renderHUD();
  });
  TikLive.on('share', function (ev) {
    ppNoteEvent(); ppLookX = 548;
    state.totalShares++;
    ppFloater(548, 470, '📣 +' + SETTINGS.shareBurst + ' share burst!', '#bae6fd', 46);
    ppBurst(548, 560, 22, ['#7dd3fc', '#fde047', '#ffffff'], 1);
    ppComboBump();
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
    ppParts = ppParts.filter(function (p) {
      p.life += 0.1; p.x += p.vx * 0.1; p.y += p.vy * 0.1; p.vy += 760 * 0.1; p.rot += p.vr * 0.1;
      return p.life < p.ttl;
    });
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
      pool.length = 0; particles = []; ppFloaters = []; ppParts = [];
      ppCombo = 0; ppBestCombo = 0; ppComboEl.className = 'hidden'; ppTensionKey = '';
      ppCollectedShown = 0; ppBankShown = 0; ppPrevBlaster = 1;
      overlayEl.classList.add('hidden');
      store.clear();
      addPresents(350, null);
      renderHUD();
    }
  });
})();
