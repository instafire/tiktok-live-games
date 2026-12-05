/* Ocean Pump — pump a tropical cove dry (10,000,000 litres) with a hand
 * pump while the chat sends help or sabotage, and a giant red Kraken
 * shows up on a timer with a 60-second countdown.
 * Gift mapping — one tier, two opposite jobs (batch-1 pattern, see 007):
 *   small  = drain pump OR rain        (alternates)
 *   medium = pump boat -> storm -> jail cage (cycles in order)
 *   large  = while NO Kraken is active: whirlpool OR lucky wheel
 *            (alternates); while the Kraken countdown IS running: harpoon
 * A large gift in calm water also banks one harpoon (cap 3). A banked
 * harpoon is spent automatically the moment a SCHEDULED Kraken surfaces,
 * driving it off with no countdown. A Kraken the chat summons with a
 * "kraken" comment must be harpooned by hand — banked harpoons do not
 * cover a summoned Kraken. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '012-ocean-pump',
    startLitres: 10000000,       // litres in cove 1; ?litres=N overrides at boot
    basePumpPerSec: 1500,        // hand pump auto-rate (slow, so an empty room still progresses)
    likePumpLitresPerSec: 100,   // each like = +1 pumping power for 0.5s (x litres/s per power)
    likePowerWindowMs: 500,
    drainPumpSeconds: 20,        // small gift (help): extra pump works this long
    drainPumpPerSec: 8000,
    pumpBoatSeconds: 30,         // medium gift (help): pump boat works this long
    pumpBoatPerSec: 20000,
    whirlpoolLitres: 250000,     // large gift (help): whirlpool instant drain
    rainLitres: 50000,           // small gift (sabotage): rain adds this much water
    stormLitres: 200000,         // medium gift (sabotage): storm adds this much water
    stormSeconds: 6,             // storm visual duration
    jailSeconds: 10,             // medium gift (sabotage): hand pump caged this long
    krakenMinIntervalMs: 180000, // scheduled Kraken every 3-6 min at random
    krakenMaxIntervalMs: 360000,
    krakenCountdownSeconds: 60,  // Kraken countdown (stated on the source page)
    krakenPenaltyLitres: 500000, // countdown expires: this much water splashes back
    krakenSummonCooldownMs: 60000, // comment "kraken" can summon at most once a minute
    maxBankedHarpoons: 3,        // cap on banked harpoons
    followSplashLitres: 10000,   // follow = instant splash drain
    buoyCooldownMs: 60000,       // one buoy per viewer per 60s
    giftCooldownMs: 1000,        // 1s per-viewer cooldown on gifts
    winSeconds: 10,              // win screen length before the next cove
    wheelSpinMs: 2500,           // lucky wheel spin display length
    wheelPrizes: [               // lucky wheel prize table (weights are relative)
      { id: 'extra-pump', label: 'EXTRA PUMP!', kind: 'pump', seconds: 20, perSec: 8000, weight: 4 },
      { id: 'instant-drain', label: 'INSTANT DRAIN!', kind: 'drain', litres: 100000, weight: 3 },
      { id: 'golden-buoy', label: 'GOLDEN BUOY!', kind: 'cosmetic', seconds: 30, weight: 2 }
    ],
    persistMs: 5 * 60 * 1000     // persist litres 5 min across reloads
  };

  var params = new URLSearchParams(window.location.search);
  var litresOverride = parseInt(params.get('litres') || '', 10);
  if (litresOverride > 0) SETTINGS.startLitres = litresOverride;
  var krakenOverride = parseInt(params.get('kraken') || '', 10); // ?kraken=N: first Kraken after N seconds (testing)

  // ------------------------------------------------------------ state
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(SETTINGS.persistMs) || {};
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  document.getElementById('op-feed').appendChild(feed.root);

  function nextKrakenDelay() {
    if (krakenOverride > 0) { var n = krakenOverride * 1000; krakenOverride = 0; return n; }
    return SETTINGS.krakenMinIntervalMs + Math.random() * (SETTINGS.krakenMaxIntervalMs - SETTINGS.krakenMinIntervalMs);
  }

  var state = {
    cove: saved.cove || 1,
    litres: saved.litres != null ? saved.litres : SETTINGS.startLitres,
    phase: 'pumping',            // pumping | won
    wonAt: 0,
    coveStartedAt: Date.now(),
    likePower: 0,                // like-driven extra pumping power
    likePowerUntil: 0,
    jailedUntil: 0,
    stormUntil: 0,
    rainUntil: 0,
    waveUntil: 0,
    cosmeticUntil: 0,            // golden-hour cosmetic from the wheel
    smallGiftCount: 0,           // alternates drain pump / rain
    medGiftCount: 0,             // cycles pump boat -> storm -> jail cage
    largeGiftCount: 0,           // alternates whirlpool / lucky wheel (calm water)
    bankedHarpoons: saved.bankedHarpoons || 0,
    kraken: null,                // {until, summoned}
    nextKrakenAt: Date.now() + nextKrakenDelay(),
    lastSummonAt: 0,
    pumps: [],                   // {kind, label, rate, until}
    buoys: [],                   // {name, viewer, x, golden}
    helpers: {},                 // name -> litres pumped
    saboteurs: {},               // name -> litres added back
    buoyAt: {},                  // name -> last buoy timestamp
    viewers: {},
    totalGifts: 0,
    totalLikes: 0,
    pumpedTotal: 0,
    wins: saved.wins || 0
  };

  var canvas = document.getElementById('op-scene');
  var ctx = canvas.getContext('2d');
  var litresEl = document.getElementById('op-litres');
  var coveEl = document.getElementById('op-cove');
  var harpoonsEl = document.getElementById('op-harpoons');
  var barFill = document.getElementById('op-bar-fill');
  var rateEl = document.getElementById('op-rate');
  var statusEl = document.getElementById('op-status');
  var krakenEl = document.getElementById('op-kraken');
  var krakenSecsEl = document.getElementById('op-kraken-secs');
  var wheelEl = document.getElementById('op-wheel');
  var overlayEl = document.getElementById('op-overlay');
  var lastTick = Date.now();
  var lastSave = 0;

  // ------------------------------------------------------------ helpers
  function isJailed() { return Date.now() < state.jailedUntil; }
  function krakenActive() { return !!state.kraken; }
  function likeBoost() {
    return Date.now() < state.likePowerUntil ? state.likePower : 0;
  }
  function pumpRate() {
    if (state.phase !== 'pumping') return 0;
    var rate = 0;
    if (!isJailed()) rate += SETTINGS.basePumpPerSec + likeBoost() * SETTINGS.likePumpLitresPerSec;
    var now = Date.now();
    state.pumps.forEach(function (p) { if (now < p.until) rate += p.rate; });
    return rate;
  }
  function drainLitres(n, viewer) {
    if (state.phase !== 'pumping') return 0;
    var before = state.litres;
    state.litres = Math.max(0, state.litres - n);
    var drained = before - state.litres;
    state.pumpedTotal += drained;
    if (viewer) state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + drained;
    if (state.litres <= 0) winCove();
    return drained;
  }
  function addLitres(n, viewer) {
    state.litres += n;
    if (viewer) state.saboteurs[viewer.name] = (state.saboteurs[viewer.name] || 0) + n;
  }
  function topList(map, n) {
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, n)
      .map(function (k) { return k + ' (' + TikLive.fmtNum(Math.round(map[k])) + ' L)'; }).join('  •  ') || '';
  }
  function save() {
    store.save({ litres: Math.round(state.litres), cove: state.cove, wins: state.wins, bankedHarpoons: state.bankedHarpoons });
  }

  // ------------------------------------------------------------ win flow
  function winCove() {
    state.phase = 'won';
    state.wonAt = Date.now();
    state.wins++;
    var secs = Math.round((Date.now() - state.coveStartedAt) / 1000);
    document.getElementById('op-overlay-sub').textContent =
      'Cove ' + state.cove + ' pumped dry in ' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') +
      ' — ' + TikLive.fmtNum(Math.round(state.pumpedTotal)) + ' litres pumped!';
    document.getElementById('op-overlay-top').innerHTML =
      '<div class="op-ov-head">TOP HELPERS</div><div class="op-ov-row">' + TikLive.escapeHtml(topList(state.helpers, 3) || '—') + '</div>' +
      '<div class="op-ov-head">TOP SABOTEURS</div><div class="op-ov-row">' + TikLive.escapeHtml(topList(state.saboteurs, 3) || '—') + '</div>';
    document.getElementById('op-overlay-note').textContent = 'A fresh 10,000,000-litre cove fills in ' + SETTINGS.winSeconds + 's!';
    overlayEl.classList.remove('hidden');
    statusEl.textContent = '🏝️ Cove ' + state.cove + ' dry!';
    TikLive.audio.fanfare();
    save();
  }
  function nextCove() {
    state.cove++;
    state.litres = SETTINGS.startLitres;
    state.phase = 'pumping';
    state.coveStartedAt = Date.now();
    state.pumpedTotal = 0;
    state.helpers = {};
    state.saboteurs = {};
    state.pumps = [];
    state.buoys = [];
    state.kraken = null;
    state.jailedUntil = 0;
    state.nextKrakenAt = Date.now() + nextKrakenDelay();
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Cove ' + state.cove + ' — ' + TikLive.fmtNum(SETTINGS.startLitres) + ' litres to pump!';
    save();
  }

  // ------------------------------------------------------------ Kraken
  function spawnKraken(summoned, viewer) {
    var now = Date.now();
    state.kraken = { surfacedAt: now, until: now + SETTINGS.krakenCountdownSeconds * 1000, summoned: !!summoned };
    krakenEl.classList.remove('hidden');
    if (!summoned && state.bankedHarpoons > 0) {
      // A banked harpoon blocks a SCHEDULED Kraken the moment it surfaces.
      state.bankedHarpoons--;
      feed.push({ viewer: viewer || { name: 'Stream' }, text: '🛡️ Banked harpoon drives the Kraken off instantly!' });
      TikLive.audio.beep(1400, 200);
      dismissKraken('blocked');
      return;
    }
    feed.push({ viewer: viewer || { name: 'Stream' }, text: '🦑 THE KRAKEN IS HERE! ' + SETTINGS.krakenCountdownSeconds + 's — send a LARGE gift to harpoon it!' });
    TikLive.audio.thud();
    TikLive.audio.beep(180, 400);
  }
  function dismissKraken(how) {
    krakenWake = { at: Date.now(), how: how };
    state.kraken = null;
    krakenEl.classList.add('hidden');
    state.nextKrakenAt = Date.now() + nextKrakenDelay();
    if (how === 'harpoon') {
      feed.push({ viewer: { name: 'Stream' }, text: '🎯 HARPOONED! The Kraken screeches and swims off!' });
      TikLive.audio.beep(1600, 250);
    }
  }
  function krakenExpires() {
    addLitres(SETTINGS.krakenPenaltyLitres, null);
    feed.push({ viewer: { name: 'Stream' }, text: '💦 The Kraken splashes +' + TikLive.fmtNum(SETTINGS.krakenPenaltyLitres) + ' litres back in and leaves!' });
    TikLive.audio.sad();
    dismissKraken('expired');
  }

  // ------------------------------------------------------------ gift effects
  function doDrainPump(viewer) {
    state.pumps.push({ kind: 'drain', label: 'Drain pump', rate: SETTINGS.drainPumpPerSec, until: Date.now() + SETTINGS.drainPumpSeconds * 1000 });
    feed.push({ viewer: viewer, text: '🔧 DRAIN PUMP working for ' + SETTINGS.drainPumpSeconds + 's!' });
    TikLive.audio.pop();
  }
  function doRain(viewer) {
    state.rainUntil = Date.now() + 4000;
    addLitres(SETTINGS.rainLitres, viewer);
    feed.push({ viewer: viewer, text: '🌧️ RAIN! +' + TikLive.fmtNum(SETTINGS.rainLitres) + ' litres!' });
    TikLive.audio.thud();
  }
  function doPumpBoat(viewer) {
    state.pumps.push({ kind: 'boat', label: 'Pump boat', rate: SETTINGS.pumpBoatPerSec, until: Date.now() + SETTINGS.pumpBoatSeconds * 1000 });
    feed.push({ viewer: viewer, text: '⛵ PUMP BOAT pumping for ' + SETTINGS.pumpBoatSeconds + 's!' });
    TikLive.audio.chaChing();
  }
  function doStorm(viewer) {
    state.stormUntil = Date.now() + SETTINGS.stormSeconds * 1000;
    addLitres(SETTINGS.stormLitres, viewer);
    feed.push({ viewer: viewer, text: '⛈️ STORM! +' + TikLive.fmtNum(SETTINGS.stormLitres) + ' litres!' });
    TikLive.audio.sad();
  }
  function doJail(viewer) {
    state.jailedUntil = Date.now() + SETTINGS.jailSeconds * 1000;
    feed.push({ viewer: viewer, text: '🔒 JAIL CAGE! Hand pump locked for ' + SETTINGS.jailSeconds + 's — gift pumps still work!' });
    TikLive.audio.thud();
  }
  function doWhirlpool(viewer) {
    drainLitres(SETTINGS.whirlpoolLitres, viewer);
    state.waveUntil = Date.now() + 3000;
    feed.push({ viewer: viewer, text: '🌀 WHIRLPOOL! -' + TikLive.fmtNum(SETTINGS.whirlpoolLitres) + ' litres!' });
    TikLive.audio.chaChing();
  }
  function pickPrize() {
    var total = 0;
    SETTINGS.wheelPrizes.forEach(function (p) { total += p.weight || 1; });
    var roll = Math.random() * total;
    for (var i = 0; i < SETTINGS.wheelPrizes.length; i++) {
      roll -= SETTINGS.wheelPrizes[i].weight || 1;
      if (roll <= 0) return SETTINGS.wheelPrizes[i];
    }
    return SETTINGS.wheelPrizes[0];
  }
  function doWheel(viewer) {
    var prize = pickPrize();
    document.getElementById('op-wheel-prize').textContent = prize.label + ' — ' + viewer.name + '!';
    wheelEl.classList.remove('hidden');
    setTimeout(function () { wheelEl.classList.add('hidden'); }, SETTINGS.wheelSpinMs);
    if (prize.kind === 'pump') {
      state.pumps.push({ kind: 'wheel-pump', label: 'Wheel pump', rate: prize.perSec, until: Date.now() + prize.seconds * 1000 });
      feed.push({ viewer: viewer, text: '🎡 LUCKY WHEEL: ' + prize.label + ' Extra pump for ' + prize.seconds + 's!' });
    } else if (prize.kind === 'drain') {
      drainLitres(prize.litres, viewer);
      feed.push({ viewer: viewer, text: '🎡 LUCKY WHEEL: ' + prize.label + ' -' + TikLive.fmtNum(prize.litres) + ' litres!' });
    } else {
      state.cosmeticUntil = Date.now() + prize.seconds * 1000;
      state.buoys.push({ name: viewer.name, viewer: viewer, x: 140 + Math.random() * 800, golden: true });
      feed.push({ viewer: viewer, text: '🎡 LUCKY WHEEL: ' + prize.label + ' Golden buoy + golden hour for ' + prize.seconds + 's!' });
    }
    TikLive.audio.fanfare();
  }
  function doHarpoon(viewer) {
    feed.push({ viewer: viewer, text: '🎯 HARPOON! Straight at the Kraken!' });
    dismissKraken('harpoon');
  }
  function bankHarpoon(viewer) {
    if (state.bankedHarpoons < SETTINGS.maxBankedHarpoons) {
      state.bankedHarpoons++;
      feed.push({ viewer: viewer, text: '🛡️ Harpoon banked! (' + state.bankedHarpoons + '/' + SETTINGS.maxBankedHarpoons + ') The next scheduled Kraken is blocked.' });
    }
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var now = Date.now();
    state.viewers[ev.viewer.name] = ev.viewer;
    var t = (ev.text || '').toLowerCase();
    // Chat-summoned Kraken: comment "kraken" or 🦑 (banked harpoons do not cover it).
    if ((t.indexOf('kraken') !== -1 || t.indexOf('🦑') !== -1) && !krakenActive()) {
      if (now - state.lastSummonAt < SETTINGS.krakenSummonCooldownMs) {
        feed.push({ viewer: ev.viewer, text: 'the Kraken is still resting — try again soon 🦑' });
        return;
      }
      state.lastSummonAt = now;
      spawnKraken(true, ev.viewer);
      return;
    }
    var last = state.buoyAt[ev.viewer.name] || 0;
    if (now - last < SETTINGS.buoyCooldownMs) {
      feed.push({ viewer: ev.viewer, text: 'your buoy is already floating — ' + Math.ceil((SETTINGS.buoyCooldownMs - (now - last)) / 1000) + 's left 🛟' });
      return;
    }
    state.buoyAt[ev.viewer.name] = now;
    state.buoys.push({ name: ev.viewer.name, viewer: ev.viewer, x: 120 + Math.random() * 840, golden: false });
    if (state.buoys.length > 12) state.buoys.shift();
    feed.push({ viewer: ev.viewer, text: 'dropped a buoy! 🛟' });
    TikLive.audio.pop();
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (Date.now() >= state.likePowerUntil) state.likePower = 0;
    state.likePower += n; // +1 pumping power per like
    state.likePowerUntil = Date.now() + SETTINGS.likePowerWindowMs;
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    if (!cooldowns.check('gift:' + ev.viewer.name, SETTINGS.giftCooldownMs)) return;
    var tier = ev.tier || TikLive.tier(ev.coins);
    queue.push({
      run: function () {
        if (tier === 'small') {
          // Alternate: drain pump (help) / rain (sabotage).
          if (state.smallGiftCount % 2 === 0) doDrainPump(ev.viewer);
          else doRain(ev.viewer);
          state.smallGiftCount++;
        } else if (tier === 'medium') {
          // Cycle: pump boat -> storm -> jail cage.
          var step = state.medGiftCount % 3;
          if (step === 0) doPumpBoat(ev.viewer);
          else if (step === 1) doStorm(ev.viewer);
          else doJail(ev.viewer);
          state.medGiftCount++;
        } else {
          if (krakenActive()) {
            // Large gift while the Kraken countdown is running = harpoon.
            doHarpoon(ev.viewer);
          } else {
            // Calm water: alternate whirlpool / lucky wheel, and bank a harpoon.
            if (state.largeGiftCount % 2 === 0) doWhirlpool(ev.viewer);
            else doWheel(ev.viewer);
            state.largeGiftCount++;
            bankHarpoon(ev.viewer);
          }
        }
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    var drained = drainLitres(SETTINGS.followSplashLitres, ev.viewer);
    state.waveUntil = Date.now() + 2000;
    feed.push({ viewer: ev.viewer, text: 'followed — 💦 splash bonus' + (drained > 0 ? ' -' + TikLive.fmtNum(drained) + ' L!' : '!') });
    TikLive.audio.beep(1200, 150);
  });
  TikLive.on('share', function (ev) {
    state.waveUntil = Date.now() + 3000;
    feed.push({ viewer: ev.viewer, text: 'shared the stream! 🌊' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined! Comment to drop YOUR buoy 🛟' });
  });

  // ------------------------------------------------------------ main loop
  function tick() {
    var now = Date.now();
    var dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    if (TikLive.isConnected()) {
      if (state.phase === 'won') {
        document.getElementById('op-overlay-note').textContent =
          'A fresh ' + TikLive.fmtNum(SETTINGS.startLitres) + '-litre cove fills in ' +
          Math.max(0, Math.ceil((SETTINGS.winSeconds * 1000 - (now - state.wonAt)) / 1000)) + 's!';
        if (now - state.wonAt >= SETTINGS.winSeconds * 1000) nextCove();
      } else {
        // continuous pumping
        var rate = pumpRate();
        if (rate > 0) drainLitres(rate * dt, null);
        // scheduled Kraken
        if (state.phase === 'pumping' && !krakenActive() && now >= state.nextKrakenAt) spawnKraken(false, null);
        // Kraken countdown
        if (krakenActive()) {
          var secsLeft = Math.max(0, Math.ceil((state.kraken.until - now) / 1000));
          krakenSecsEl.textContent = secsLeft;
          if (now >= state.kraken.until) krakenExpires();
        }
        state.pumps = state.pumps.filter(function (p) { return now < p.until; });
      }
      if (now - lastSave > 15000) { lastSave = now; save(); }
    }
    updateHud();
    draw(TikLive.isConnected() ? dt : 0);
    requestAnimationFrame(tick);
  }

  function updateHud() {
    litresEl.textContent = TikLive.fmtNum(Math.ceil(state.litres));
    coveEl.textContent = 'COVE ' + state.cove;
    harpoonsEl.textContent = state.bankedHarpoons > 0 ? '🛡️ x' + state.bankedHarpoons + ' banked' : '';
    var done = SETTINGS.startLitres > 0 ? Math.max(0, Math.min(100, (SETTINGS.startLitres - state.litres) / SETTINGS.startLitres * 100)) : 100;
    barFill.style.width = done + '%';
    rateEl.textContent = 'Pumping: ' + TikLive.fmtNum(Math.round(pumpRate())) + ' L/s' +
      (state.pumps.length ? ' • ' + state.pumps.map(function (p) { return p.label; }).join(', ') : '') +
      (isJailed() ? ' • 🔒 JAIL ' + Math.ceil((state.jailedUntil - Date.now()) / 1000) + 's' : '') +
      (Date.now() < state.stormUntil ? ' • ⛈️ STORM' : '') +
      (krakenActive() ? ' • 🦑 KRAKEN' : '');
  }

  // ------------------------------------------------------------ drawing
  var visualWater = null;
  var krakenWake = null;
  var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function waterTopY() {
    var frac = SETTINGS.startLitres > 0 ? Math.max(0, Math.min(1, state.litres / SETTINGS.startLitres)) : 0;
    return 260 + (1 - frac) * 725;
  }
  function draw(dt) {
    var W = 1080, H = 960;
    var now = Date.now();
    ctx.clearRect(0, 0, W, H);
    // sky (golden hour when the wheel's cosmetic prize is active)
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    if (now < state.cosmeticUntil) {
      sky.addColorStop(0, '#f59e0b'); sky.addColorStop(0.5, '#fb923c'); sky.addColorStop(1, '#fde68a');
    } else {
      sky.addColorStop(0, '#7dd3fc'); sky.addColorStop(0.5, '#bae6fd'); sky.addColorStop(1, '#fef9c3');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // sun
    ctx.fillStyle = now < state.cosmeticUntil ? '#f97316' : '#fde047';
    ctx.beginPath(); ctx.arc(880, 130, 62, 0, Math.PI * 2); ctx.fill();
    // clouds (dark when storming)
    ctx.fillStyle = now < state.stormUntil ? '#475569' : 'rgba(255,255,255,0.9)';
    [[180, 110, 90], [420, 70, 70], [700, 150, 80]].forEach(function (c) {
      ctx.beginPath();
      ctx.ellipse(c[0], c[1], c[2], 30, 0, 0, Math.PI * 2);
      ctx.ellipse(c[0] + 50, c[1] + 8, c[2] * 0.7, 24, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // rain streaks
    if (now < state.rainUntil || now < state.stormUntil) {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.8)';
      ctx.lineWidth = 3;
      for (var ri = 0; ri < 40; ri++) {
        var rx = (ri * 97 + (now / 12) % 1080) % 1080;
        var ry = (ri * 53 + (now / 6) % 960) % 960;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 8, ry + 26); ctx.stroke();
      }
    }
    // The receding tide exposes the cove floor, including the seagrass beds.
    var sand = ctx.createLinearGradient(0, 300, 0, H);
    sand.addColorStop(0, '#f7dda0'); sand.addColorStop(.6, '#e4ba81'); sand.addColorStop(1, '#a57558');
    ctx.fillStyle = sand;
    ctx.beginPath(); ctx.moveTo(0, 317); ctx.quadraticCurveTo(540, 234, W, 320);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    for (var grain = 0; grain < 94; grain++) {
      var gx = grain * 157 % W, gy = 325 + grain * 117 % 625;
      ctx.fillStyle = grain % 3 ? '#9a6b4758' : '#fff4b78a';
      ctx.beginPath(); ctx.ellipse(gx, gy, 5 + grain % 11, 2 + grain % 4, -.2, 0, Math.PI * 2); ctx.fill();
    }
    // Waterline eases after a storm or drain so viewers can see the level change.
    var targetY = waterTopY();
    if (visualWater === null || reducedMotion.matches) visualWater = targetY;
    visualWater += (targetY - visualWater) * Math.min(1, dt * 6);
    var wy = visualWater;
    function crest(x) {
      var wave = reducedMotion.matches ? 0 : now;
      var swell = !reducedMotion.matches && now < state.waveUntil ? 12 : 0;
      return wy + Math.sin(x / 94 + wave / 560) * 6 + Math.sin(x / 56 + wave / 165) * swell;
    }
    if (wy < H) {
      var water = ctx.createLinearGradient(0, wy, 0, H);
      water.addColorStop(0, '#65ebd7b6'); water.addColorStop(.22, '#28b7b2e8'); water.addColorStop(1, '#0d5474');
      ctx.fillStyle = water;
      ctx.beginPath(); ctx.moveTo(0, crest(0));
      for (var x = 16; x <= W + 16; x += 16) ctx.lineTo(x, crest(x));
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

      for (var line = 0; line < 3; line++) {
        if (wy + line * 24 >= H) continue;
        ctx.strokeStyle = ['#e8fff4d9', '#ccfff79a', '#a5f2ea59'][line];
        ctx.lineWidth = [4, 2.5, 2][line];
        ctx.beginPath();
        for (var point = 0; point <= W + 16; point += 16) {
          var y = crest(point) + line * 24 + Math.sin(point / 150 + line) * line * 4;
          if (point === 0) ctx.moveTo(point, y); else ctx.lineTo(point, y);
        }
        ctx.stroke();
      }
      if (now < state.waveUntil && state.largeGiftCount % 2 === 1) {
        ctx.strokeStyle = '#e3fffbdc'; ctx.lineWidth = 5;
        var turn = reducedMotion.matches ? 0 : now / 300;
        for (var spiral = 0; spiral < 4; spiral++) {
          ctx.beginPath();
          ctx.ellipse(540, Math.min(H - 95, wy + 120), 36 + spiral * 49, 15 + spiral * 19, 0, turn + spiral, turn + spiral + 4.2);
          ctx.stroke();
        }
      }
    }
    drawPalm(90, 720);
    drawPalm(990, 730);
    if (krakenWake && now - krakenWake.at < 1150) {
      var wake = (now - krakenWake.at) / 1150;
      ctx.strokeStyle = 'rgba(239,255,251,' + (1 - wake) * .8 + ')';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(540, Math.min(820, wy + 160), 45 + wake * 310, 16 + wake * 78, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // buoys bobbing on the water
    state.buoys.forEach(function (b, i) {
      var by = Math.min(wy + 30 + Math.sin(now / 600 + i * 1.3) * 8, 940);
      ctx.fillStyle = b.golden ? '#fbbf24' : '#f97316';
      ctx.beginPath(); ctx.arc(b.x, by, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(b.x, by, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = b.golden ? '#92400e' : '#7c2d12';
      ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🛟', b.x, by + 8);
      ctx.fillStyle = '#0c4a6e';
      ctx.fillText((b.name || '').slice(0, 12), b.x, by - 42);
      ctx.textAlign = 'left';
    });
    // drain pumps (small, on the sand edge)
    state.pumps.forEach(function (p, i) {
      if (p.kind === 'boat') return;
      var px = 200 + i * 220, py = 760;
      ctx.fillStyle = '#334155';
      ctx.fillRect(px - 40, py - 30, 80, 60);
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(p.label.toUpperCase(), px, py - 42);
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2); ctx.fill();
      ctx.textAlign = 'left';
    });
    // pump boat floating on the water
    state.pumps.forEach(function (p) {
      if (p.kind !== 'boat') return;
      var bx = 540 + Math.sin(now / 900) * 120;
      var by = Math.min(wy + 60 + Math.sin(now / 500) * 6, 900);
      ctx.fillStyle = '#92400e';
      ctx.beginPath(); ctx.moveTo(bx - 110, by); ctx.lineTo(bx + 110, by); ctx.lineTo(bx + 80, by + 34); ctx.lineTo(bx - 80, by + 34); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(bx - 50, by - 44, 100, 44);
      ctx.fillStyle = '#0ea5e9';
      ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⛵ PUMP BOAT', bx, by - 56);
      ctx.textAlign = 'left';
    });
    // Kraken rising from the water
    if (krakenActive()) {
      var rise = reducedMotion.matches ? 1 : Math.min(1, (now - state.kraken.surfacedAt) / 740);
      var kx = 540, ky = Math.min(wy + 35, 626) + (1 - rise) * 128;
      var secsLeft = Math.max(0, Math.ceil((state.kraken.until - now) / 1000));
      var skin = ctx.createLinearGradient(0, ky - 50, 0, ky + 300);
      skin.addColorStop(0, '#ed976f'); skin.addColorStop(.32, '#b13e56'); skin.addColorStop(1, '#512747');
      for (var arm = -3; arm <= 3; arm++) {
        var sway = reducedMotion.matches ? 0 : Math.sin(now / 460 + arm) * 27;
        ctx.strokeStyle = skin; ctx.lineWidth = 42 - Math.abs(arm) * 3;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(kx + arm * 25, ky + 106);
        ctx.bezierCurveTo(kx + arm * 53, ky + 165, kx + arm * 100 + sway, ky + 244,
          kx + arm * 91 + sway, ky + 119 + Math.abs(arm) * 7);
        ctx.stroke();
      }
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.ellipse(kx, ky + 60, 111, 109, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(kx - 42, ky + 30, 22, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(kx + 42, ky + 30, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(kx - 42, ky + 30, 10, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(kx + 42, ky + 30, 10, 0, Math.PI * 2); ctx.fill();
      // countdown ring
      var frac = secsLeft / SETTINGS.krakenCountdownSeconds;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.arc(kx, ky + 60, 150, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = frac > 0.25 ? '#fbbf24' : '#ef4444';
      ctx.beginPath(); ctx.arc(kx, ky + 60, 150, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '900 64px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(secsLeft + 's', kx, ky + 84);
      ctx.textAlign = 'left';
    }
    // hand pump in the foreground (caged when jailed)
    drawHandPump(540, 850, isJailed());
    if (isJailed()) {
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 36px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🔒 ' + Math.ceil((state.jailedUntil - now) / 1000) + 's', 540, 700);
      ctx.textAlign = 'left';
    }
  }
  function drawPalm(x, y) {
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 16;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 20, y - 90, x + 50, y - 150); ctx.stroke();
    ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 10;
    for (var f = 0; f < 5; f++) {
      var a = -Math.PI * 0.15 - f * 0.45;
      ctx.beginPath();
      ctx.moveTo(x + 50, y - 150);
      ctx.quadraticCurveTo(x + 50 + Math.cos(a) * 60, y - 150 + Math.sin(a) * 40, x + 50 + Math.cos(a) * 110, y - 150 + Math.sin(a) * 70);
      ctx.stroke();
    }
  }
  function drawHandPump(x, y, jailed) {
    ctx.save();
    ctx.translate(x, y);
    // pump body
    ctx.fillStyle = '#b45309';
    ctx.fillRect(-34, -90, 68, 110);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(-44, 10, 88, 16);
    // handle (bobs with the pump rate)
    var rate = pumpRate();
    var bob = jailed || reducedMotion.matches || !TikLive.isConnected() ? 0
      : Math.sin(Date.now() / Math.max(145, 450 - rate / 90)) * 14;
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(0, -90); ctx.lineTo(0, -150 + bob); ctx.stroke();
    ctx.fillStyle = '#78350f';
    ctx.beginPath(); ctx.arc(0, -150 + bob, 16, 0, Math.PI * 2); ctx.fill();
    // spout + water jet when pumping
    ctx.strokeStyle = '#0ea5e9'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(34, -60); ctx.lineTo(80, -90); ctx.stroke();
    if (rate > 0 && !jailed) {
      ctx.fillStyle = '#38bdf8';
      for (var d = 0; d < 5; d++) {
        ctx.beginPath();
        ctx.arc(96 + d * 16, -96 - d * 6 + Math.sin(Date.now() / 200 + d) * 4, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // jail cage bars
    if (jailed) {
      ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 10;
      ctx.strokeRect(-90, -190, 180, 230);
      for (var b = -60; b <= 60; b += 30) {
        ctx.beginPath(); ctx.moveTo(b, -190); ctx.lineTo(b, 40); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ boot
  statusEl.textContent = 'Cove ' + state.cove + ' — ' + TikLive.fmtNum(SETTINGS.startLitres) + ' litres to pump!';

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
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'kraken!' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Omar', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, cove: state.cove, phase: state.phase,
        litres: Math.ceil(state.litres), startLitres: SETTINGS.startLitres,
        kraken: state.kraken ? { secondsLeft: Math.max(0, Math.ceil((state.kraken.until - Date.now()) / 1000)), summoned: state.kraken.summoned } : null,
        bankedHarpoons: state.bankedHarpoons,
        pumps: state.pumps.length, buoys: state.buoys.length,
        jailed: isJailed(), storm: Date.now() < state.stormUntil,
        smallGiftCount: state.smallGiftCount, medGiftCount: state.medGiftCount, largeGiftCount: state.largeGiftCount,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        pumpedTotal: Math.round(state.pumpedTotal), wins: state.wins,
        viewersJoined: Object.keys(state.viewers).length
      };
    },
    reset: function () {
      state.cove = 1;
      state.litres = SETTINGS.startLitres;
      state.phase = 'pumping';
      state.coveStartedAt = Date.now();
      state.pumpedTotal = 0;
      state.wins = 0;
      state.likePower = 0;
      state.jailedUntil = 0;
      state.smallGiftCount = 0;
      state.medGiftCount = 0;
      state.largeGiftCount = 0;
      state.bankedHarpoons = 0;
      state.kraken = null;
      state.nextKrakenAt = Date.now() + nextKrakenDelay();
      state.pumps = [];
      state.buoys = [];
      state.helpers = {};
      state.saboteurs = {};
      state.buoyAt = {};
      state.viewers = {};
      state.totalGifts = 0;
      state.totalLikes = 0;
      krakenEl.classList.add('hidden');
      overlayEl.classList.add('hidden');
      store.clear();
      statusEl.textContent = 'Cove ' + state.cove + ' — ' + TikLive.fmtNum(SETTINGS.startLitres) + ' litres to pump!';
    }
  });

  requestAnimationFrame(tick);
})();
