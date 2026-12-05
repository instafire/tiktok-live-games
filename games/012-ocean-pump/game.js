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
  // ---- pass-2 juice: splash droplets, floaters, shake, pump-crew combo
  var floaters = [], jparts = [], shakeUntil = 0, shakeMag = 0;
  var heroShown = null, lastEventAt = Date.now(), eventCount = 0;
  var streak = 0, streakUntil = 0, cageSlamAt = 0, lastKrakenSec = -1;
  var calloutEl = document.getElementById('op-callout');
  var comboEl = document.getElementById('op-combo');
  var ctaEl = document.getElementById('op-cta');
  var calloutTimer = null, tensionKey = '';
  var reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function floater(x, y, text, color, size) {
    floaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 42, at: Date.now() });
    if (floaters.length > 14) floaters.shift();
  }
  function splash(x, y, n, colors, power) {
    if (reduced.matches) n = Math.min(n, 4);
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (Math.random() - .5) * 2.1, sp = (0.35 + Math.random()) * (power || 380);
      jparts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        at: Date.now(), life: 700 + Math.random() * 600, size: 5 + Math.random() * 9,
        color: colors[i % colors.length], rot: Math.random() * 6 });
    }
    if (jparts.length > 240) jparts.splice(0, jparts.length - 240);
  }
  function shake(mag, ms) { if (!reduced.matches) { shakeMag = mag; shakeUntil = Date.now() + ms; } }
  function callout(text, good, ms) {
    calloutEl.textContent = text;
    calloutEl.className = 'show' + (good ? ' good' : '');
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(function () { calloutEl.className = 'hidden'; }, ms || 2400);
  }
  function bumpStreak() {
    var now = Date.now();
    streak = now < streakUntil ? streak + 1 : 1;
    streakUntil = now + 7000;
    if (streak >= 2) {
      comboEl.textContent = '🌊 PUMP CREW x' + streak;
      comboEl.className = 'show';
      floater(540, 980, 'CREW x' + streak + '!', '#a5f3fc', 48);
      TikLive.audio.beep(540 + streak * 85, 110);
    }
  }
  function breakStreak() { streak = 0; comboEl.className = 'hidden'; }
  function noteEvent() { lastEventAt = Date.now(); eventCount++; }
  var muteBtn = document.getElementById('op-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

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
    splash(540, 760, 90, ['#38bdf8', '#2dd4bf', '#fde68a', '#f9a8d4'], 620);
    shake(7, 420); callout('🏝️ COVE DRY!!', true, 3200);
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
    callout('🦑 KRAKEN! LARGE GIFT = HARPOON!', false, 3400);
    splash(540, 700, 70, ['#bae6fd', '#fda4af', '#fff'], 560); shake(14, 600); breakStreak();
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
      callout('🎯 HARPOONED! KRAKEN GONE!', true, 3000);
      splash(540, 700, 60, ['#bae6fd', '#fda4af'], 540); shake(10, 450); bumpStreak();
      floater(540, 520, '🎯 DIRECT HIT!', '#fde68a', 56);
      feed.push({ viewer: { name: 'Stream' }, text: '🎯 HARPOONED! The Kraken screeches and swims off!' });
      TikLive.audio.beep(1600, 250);
    }
  }
  function krakenExpires() {
    addLitres(SETTINGS.krakenPenaltyLitres, null);
    callout('💦 KRAKEN SPLASHED +' + TikLive.fmtNum(SETTINGS.krakenPenaltyLitres) + ' L!');
    splash(540, 720, 80, ['#38bdf8', '#bae6fd', '#fff'], 640); shake(16, 650); breakStreak();
    floater(540, 540, '+' + TikLive.fmtNum(SETTINGS.krakenPenaltyLitres) + ' L', '#fca5a5', 58);
    feed.push({ viewer: { name: 'Stream' }, text: '💦 The Kraken splashes +' + TikLive.fmtNum(SETTINGS.krakenPenaltyLitres) + ' litres back in and leaves!' });
    TikLive.audio.sad();
    dismissKraken('expired');
  }

  // ------------------------------------------------------------ gift effects
  function doDrainPump(viewer) {
    state.pumps.push({ kind: 'drain', label: 'Drain pump', rate: SETTINGS.drainPumpPerSec, until: Date.now() + SETTINGS.drainPumpSeconds * 1000, bornAt: Date.now() });
    floater(300, 760, '🔧 ' + viewer.name + '\'s pump!', '#a5f3fc', 40); splash(300, 820, 22, ['#bae6fd', '#fff'], 360); bumpStreak();
    feed.push({ viewer: viewer, text: '🔧 DRAIN PUMP working for ' + SETTINGS.drainPumpSeconds + 's!' });
    TikLive.audio.pop();
  }
  function doRain(viewer) {
    state.rainUntil = Date.now() + 4000;
    addLitres(SETTINGS.rainLitres, viewer);
    floater(540, 430, '+' + TikLive.fmtNum(SETTINGS.rainLitres) + ' L 🌧️', '#fca5a5', 50);
    callout('🌧️ RAIN REFILLS THE COVE!'); breakStreak();
    feed.push({ viewer: viewer, text: '🌧️ RAIN! +' + TikLive.fmtNum(SETTINGS.rainLitres) + ' litres!' });
    TikLive.audio.thud();
  }
  function doPumpBoat(viewer) {
    state.pumps.push({ kind: 'boat', label: 'Pump boat', rate: SETTINGS.pumpBoatPerSec, until: Date.now() + SETTINGS.pumpBoatSeconds * 1000, bornAt: Date.now() });
    callout('⛵ PUMP BOAT ARRIVES!', true); splash(760, 640, 34, ['#bae6fd', '#fff'], 420); bumpStreak();
    feed.push({ viewer: viewer, text: '⛵ PUMP BOAT pumping for ' + SETTINGS.pumpBoatSeconds + 's!' });
    TikLive.audio.chaChing();
  }
  function doStorm(viewer) {
    state.stormUntil = Date.now() + SETTINGS.stormSeconds * 1000;
    addLitres(SETTINGS.stormLitres, viewer);
    callout('⛈️ STORM! +' + TikLive.fmtNum(SETTINGS.stormLitres) + ' L'); shake(11, 550); breakStreak();
    floater(540, 420, '+' + TikLive.fmtNum(SETTINGS.stormLitres) + ' L', '#fca5a5', 56);
    feed.push({ viewer: viewer, text: '⛈️ STORM! +' + TikLive.fmtNum(SETTINGS.stormLitres) + ' litres!' });
    TikLive.audio.sad();
  }
  function doJail(viewer) {
    state.jailedUntil = Date.now() + SETTINGS.jailSeconds * 1000;
    cageSlamAt = Date.now(); // cage drops + slams (see drawHandPump offset)
    callout('🔒 JAIL! GIFT PUMPS STILL WORK!'); breakStreak();
    feed.push({ viewer: viewer, text: '🔒 JAIL CAGE! Hand pump locked for ' + SETTINGS.jailSeconds + 's — gift pumps still work!' });
    TikLive.audio.thud();
  }
  function doWhirlpool(viewer) {
    drainLitres(SETTINGS.whirlpoolLitres, viewer);
    whirlpoolUntil = Date.now() + 3000;
    floater(540, 620, '-' + TikLive.fmtNum(SETTINGS.whirlpoolLitres) + ' L 🌀', '#a5f3fc', 56);
    splash(540, 760, 44, ['#a5f3fc', '#fff', '#2dd4bf'], 500); shake(6, 350); bumpStreak();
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
    splash(540, 700, 50, ['#fde68a', '#f9a8d4', '#a5f3fc'], 520); bumpStreak();
    TikLive.audio.fanfare();
  }
  function doHarpoon(viewer) {
    feed.push({ viewer: viewer, text: '🎯 HARPOON! Straight at the Kraken!' });
    dismissKraken('harpoon');
  }
  function bankHarpoon(viewer) {
    if (state.bankedHarpoons < SETTINGS.maxBankedHarpoons) {
      state.bankedHarpoons++;
      floater(862, 980, '🛡️ HARPOON BANKED', '#fde68a', 38);
      feed.push({ viewer: viewer, text: '🛡️ Harpoon banked! (' + state.bankedHarpoons + '/' + SETTINGS.maxBankedHarpoons + ') The next scheduled Kraken is blocked.' });
    }
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    noteEvent();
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
    var buoyX = 120 + Math.random() * 840;
    state.buoys.push({ name: ev.viewer.name, viewer: ev.viewer, x: buoyX, golden: false, bornAt: Date.now() });
    splash(buoyX, 700, 18, ['#bae6fd', '#fff'], 330);
    floater(buoyX, 610, '🛟 ' + ev.viewer.name, '#fef9c3', 38);
    if (state.buoys.length > 12) state.buoys.shift();
    feed.push({ viewer: ev.viewer, text: 'dropped a buoy! 🛟' });
    TikLive.audio.pop();
    save();
  });
  TikLive.on('like', function (ev) {
    noteEvent();
    var n = ev.count || 1;
    if (n >= 20) { floater(362, 900, '❤️ PUMP FASTER x' + n, '#f9a8d4', 42); splash(540, 1010, 14, ['#bae6fd'], 300); }
    state.totalLikes += n;
    if (Date.now() >= state.likePowerUntil) state.likePower = 0;
    state.likePower += n; // +1 pumping power per like
    state.likePowerUntil = Date.now() + SETTINGS.likePowerWindowMs;
  });
  TikLive.on('gift', function (ev) {
    noteEvent();
    state.totalGifts++;
    var anticipTier = ev.tier || TikLive.tier(ev.coins);
    TikLive.audio.beep(anticipTier === 'large' ? 1040 : anticipTier === 'medium' ? 800 : 580, 130);
    floater(540, 300, anticipTier === 'large' ? '🎁 BIG GIFT…' : '🎁 gift incoming…', '#fef9c3', 40);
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
    noteEvent(); bumpStreak();
    var drained = drainLitres(SETTINGS.followSplashLitres, ev.viewer);
    splash(540, 760, 30, ['#bae6fd', '#f9a8d4', '#fff'], 440);
    floater(540, 640, '💦 -' + TikLive.fmtNum(drained) + ' L', '#a5f3fc', 48);
    state.waveUntil = Date.now() + 2000;
    feed.push({ viewer: ev.viewer, text: 'followed — 💦 splash bonus' + (drained > 0 ? ' -' + TikLive.fmtNum(drained) + ' L!' : '!') });
    TikLive.audio.beep(1200, 150);
  });
  TikLive.on('share', function (ev) {
    noteEvent(); bumpStreak(); TikLive.audio.chaChing();
    state.waveUntil = Date.now() + 3000;
    splash(200, 700, 20, ['#bae6fd', '#fff'], 380); splash(880, 700, 20, ['#bae6fd', '#fff'], 380);
    feed.push({ viewer: ev.viewer, text: 'shared the stream! 🌊' });
  });
  TikLive.on('join', function (ev) {
    noteEvent(); floater(362, 900, '👋 ' + ev.viewer.name + '!', '#bae6fd', 40);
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
          if (secsLeft <= 10 && secsLeft !== lastKrakenSec) {
            lastKrakenSec = secsLeft;
            TikLive.audio.beep(secsLeft <= 5 ? 1180 : 880, 120); shake(secsLeft <= 5 ? 7 : 4, 220);
            if (secsLeft === 10) callout('⏰ 10s — HARPOON NOW!!');
          }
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
    if (heroShown === null) heroShown = state.litres;
    var prevShown = heroShown;
    heroShown += (state.litres - heroShown) * 0.2;
    if (Math.abs(state.litres - heroShown) < 1) heroShown = state.litres;
    litresEl.textContent = TikLive.fmtNum(Math.ceil(heroShown));
    litresEl.classList.toggle('op-pop', Math.abs(heroShown - prevShown) > 4000);
    var nextSmall = state.smallGiftCount % 2 === 0 ? '🔧 drain pump' : '🌧️ RAIN';
    var nextMed = ['⛵ pump boat', '⛈️ STORM', '🔒 jail'][state.medGiftCount % 3];
    ctaEl.textContent = krakenActive() ? '🦑 LARGE gift = HARPOON IT!  💬 Comment = buoy  ❤️ Likes = pump faster'
      : '💬 Comment = buoy 🛟  🎁 Next small = ' + nextSmall + '  🎁 Next medium = ' + nextMed + '  ❤️ Likes = faster';
    ctaEl.classList.toggle('op-attract', Date.now() - lastEventAt > 18000 || eventCount === 0);
    if (Date.now() > streakUntil && streak) breakStreak();
    var fracLeft = SETTINGS.startLitres > 0 ? state.litres / SETTINGS.startLitres : 0;
    var helpTotal = Object.values(state.helpers).reduce(function (a, b) { return a + b; }, 0);
    var sabTotal = Object.values(state.saboteurs).reduce(function (a, b) { return a + b; }, 0);
    var tKey = state.phase !== 'pumping' || krakenActive() ? '' :
      fracLeft <= 0.1 && fracLeft > 0 ? 'dry' :
      helpTotal > 50000 && sabTotal > 50000 && Math.abs(helpTotal - sabTotal) < Math.max(helpTotal, sabTotal) * 0.12 ? 'race' : '';
    if (tKey && tKey !== tensionKey) {
      if (tKey === 'dry') callout('🏝️ COVE ALMOST DRY — PUSH!', true, 3000);
      else callout('⚔️ PUMPERS vs SABOTEURS — TOO CLOSE!', false, 3000);
    }
    tensionKey = tKey;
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
  // Presentation only: a layered tropical cove. The pump operator, boat
  // captain, drain-pump crab and the Kraken are detailed characters with
  // faces, outfits and reactions; buoys, pumps and the boat are drawn props.
  var visualWater = null;
  var krakenWake = null;
  var whirlpoolUntil = 0; // presentation only: whirlpool visual window
  var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function waterTopY() {
    var frac = SETTINGS.startLitres > 0 ? Math.max(0, Math.min(1, state.litres / SETTINGS.startLitres)) : 0;
    return 400 + (1 - frac) * 740;
  }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function ell(x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); }
  function pill(text, x, y, bg, fg, size) {
    size = size || 25;
    ctx.font = '900 ' + size + 'px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 34;
    ctx.fillStyle = 'rgba(4,32,52,.30)'; rr(x - w / 2, y - size * 0.78 + 4, w, size * 1.55, 999); ctx.fill();
    ctx.fillStyle = bg; rr(x - w / 2, y - size * 0.78, w, size * 1.55, 999); ctx.fill();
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
  function seeded(seed) {
    var v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }
  function drawCloud(x, y, s, dark, now, phase) {
    var drift = reducedMotion.matches ? 0 : Math.sin(now / 2600 + phase) * 14;
    ctx.save(); ctx.translate(x + drift, y); ctx.scale(s, s);
    ctx.fillStyle = dark ? 'rgba(71,85,105,.92)' : 'rgba(255,255,255,.95)';
    ell(0, 0, 92, 36); ctx.fill();
    ell(-58, 12, 58, 27); ctx.fill();
    ell(58, 12, 62, 29); ctx.fill();
    ell(-18, -24, 56, 32); ctx.fill();
    ell(34, -18, 46, 27); ctx.fill();
    ctx.fillStyle = dark ? 'rgba(51,65,85,.35)' : 'rgba(186,230,253,.5)';
    ell(0, 24, 76, 15); ctx.fill();
    ctx.fillStyle = dark ? 'rgba(148,163,184,.5)' : 'rgba(255,255,255,.9)';
    ell(-24, -34, 40, 17); ctx.fill();
    ctx.restore();
  }
  function drawPalm(x, y, s, flip, now, phase) {
    ctx.save(); ctx.translate(x, y); ctx.scale(flip * s, s);
    ctx.fillStyle = 'rgba(90,55,20,.28)'; ell(10, 6, 86, 16); ctx.fill();
    // curved trunk with rings
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 30; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(26, -190, 92, -330); ctx.stroke();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 19;
    ctx.beginPath(); ctx.moveTo(-4, -6); ctx.quadraticCurveTo(20, -190, 86, -326); ctx.stroke();
    ctx.strokeStyle = 'rgba(69,26,3,.5)'; ctx.lineWidth = 4;
    for (var r = 0; r < 7; r++) {
      var t = r / 7, rx = 4 + t * t * 82, ry = -30 - t * 292;
      ctx.beginPath(); ctx.moveTo(rx - 13, ry); ctx.quadraticCurveTo(rx, ry + 8, rx + 13, ry); ctx.stroke();
    }
    // coconuts
    ctx.fillStyle = '#65a30d';
    ell(78, -322, 17, 17); ctx.fill(); ell(108, -318, 15, 15); ctx.fill(); ell(93, -302, 14, 14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ell(72, -328, 5, 5); ctx.fill();
    // fronds
    var sway = reducedMotion.matches ? 0 : Math.sin(now / 1100 + phase) * 0.045;
    for (var f = 0; f < 8; f++) {
      var a = -Math.PI * 0.92 + f * 0.34 + sway;
      var len = 175 - Math.abs(f - 3.5) * 13;
      var ex = 92 + Math.cos(a) * len, ey = -336 + Math.sin(a) * len * 0.72 + 58;
      ctx.strokeStyle = f % 2 ? '#15803d' : '#22c55e'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(92, -336);
      ctx.quadraticCurveTo(92 + Math.cos(a) * len * .55, -336 + Math.sin(a) * len * .62 - 34, ex, ey);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(134,239,172,.55)'; ctx.lineWidth = 3.5;
      for (var lf = 1; lf <= 4; lf++) {
        var lt = lf / 5;
        var lx = 92 + (ex - 92) * lt, ly = -336 + (ey + 336) * lt - Math.sin(lt * Math.PI) * 26;
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 12, ly + 14); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx - 11, ly + 13); ctx.stroke();
      }
    }
    ctx.restore();
  }
  function drawFish(x, y, s, color, flip, now, phase) {
    var swim = reducedMotion.matches ? 0 : Math.sin(now / 700 + phase) * 26;
    ctx.save(); ctx.translate(x + swim * flip, y + Math.sin(now / 500 + phase) * 7);
    ctx.scale(flip * s, s);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(-58, -20); ctx.lineTo(-58, 20); ctx.closePath(); ctx.fill();
    ell(0, 0, 40, 23); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ell(6, 8, 27, 12); ctx.fill();
    ctx.fillStyle = color; ell(-2, -20, 17, 10, -0.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.fillRect(-16, -19, 8, 38); ctx.fillRect(2, -21, 8, 42);
    ctx.fillStyle = '#fff'; ell(24, -6, 8, 8); ctx.fill();
    ctx.fillStyle = '#082f49'; ell(26, -6, 4.2, 4.2); ctx.fill();
    ctx.fillStyle = '#fff'; ell(24.5, -8, 1.7, 1.7); ctx.fill();
    ctx.strokeStyle = 'rgba(8,47,73,.7)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(31, 4, 6, Math.PI * .1, Math.PI * .8); ctx.stroke();
    ctx.restore();
  }
  function drawTurtle(x, y, now) {
    var swim = reducedMotion.matches ? 0 : Math.sin(now / 1600) * 40;
    ctx.save(); ctx.translate(x + swim, y + Math.sin(now / 800) * 8);
    ctx.fillStyle = '#4ade80';
    ell(-58, 22, 26, 12, 0.6); ctx.fill(); ell(58, 22, 26, 12, -0.6); ctx.fill();
    ell(-52, -24, 22, 10, -0.7); ctx.fill(); ell(52, -24, 22, 10, 0.7); ctx.fill();
    ell(0, 0, 66, 46); ctx.fill();
    var sg = ctx.createRadialGradient(-18, -18, 6, 0, 0, 68);
    sg.addColorStop(0, '#86efac'); sg.addColorStop(.6, '#22c55e'); sg.addColorStop(1, '#15803d');
    ctx.fillStyle = sg; ell(0, -4, 58, 40); ctx.fill();
    ctx.strokeStyle = 'rgba(20,83,45,.65)'; ctx.lineWidth = 3.5;
    ell(0, -4, 34, 24); ctx.stroke(); ell(0, -4, 56, 38); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-34, -4); ctx.lineTo(-56, -4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, -4); ctx.lineTo(56, -4); ctx.stroke();
    ctx.fillStyle = '#bbf7d0'; ell(0, -4, 15, 11); ctx.fill();
    // head
    ctx.fillStyle = '#4ade80'; ell(76, -14, 23, 20); ctx.fill();
    ctx.fillStyle = '#fff'; ell(84, -20, 8, 9); ctx.fill();
    ctx.fillStyle = '#052e16'; ell(86, -19, 4.2, 5); ctx.fill();
    ctx.fillStyle = '#fff'; ell(84.5, -22, 1.8, 2); ctx.fill();
    ctx.strokeStyle = '#166534'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(86, -8, 8, Math.PI * .1, Math.PI * .8); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.55)'; ell(70, -6, 7, 4.5); ctx.fill();
    ctx.restore();
  }
  function drawCoral(x, y, s, color, seed) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.strokeStyle = color; ctx.lineCap = 'round';
    for (var b = 0; b < 6; b++) {
      var bx = (seeded(seed + b) - .5) * 70, bh = 44 + seeded(seed + b * 3) * 58;
      ctx.lineWidth = 13 - b;
      ctx.beginPath(); ctx.moveTo(bx, 0);
      ctx.quadraticCurveTo(bx + (seeded(seed + b * 5) - .5) * 36, -bh * .6, bx + (seeded(seed + b * 7) - .5) * 52, -bh);
      ctx.stroke();
      ctx.fillStyle = color;
      ell(bx + (seeded(seed + b * 7) - .5) * 52, -bh, 8, 8); ctx.fill();
    }
    ctx.restore();
  }
  function drawCrab(x, y, s, hat, now, phase) {
    var bob = reducedMotion.matches ? 0 : Math.abs(Math.sin(now / 340 + phase)) * 6;
    ctx.save(); ctx.translate(x, y - bob); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(90,55,20,.28)'; ell(0, 40 + bob / s, 62, 13); ctx.fill();
    ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    [-1, 1].forEach(function (side) {
      for (var l = 0; l < 3; l++) {
        ctx.beginPath(); ctx.moveTo(side * 38, 12 + l * 7);
        ctx.quadraticCurveTo(side * 66, 16 + l * 9, side * 78, 36 + l * 4); ctx.stroke();
      }
      // claw arms, one waving
      var wave = side > 0 && !reducedMotion.matches ? Math.sin(now / 300 + phase) * 0.35 : 0;
      ctx.save(); ctx.translate(side * 42, -8); ctx.rotate(side * (-0.5 + wave));
      ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 11;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(side * 30, -26); ctx.stroke();
      ctx.fillStyle = '#f97316'; ell(side * 42, -38, 21, 17, side * 0.5); ctx.fill();
      ctx.fillStyle = '#ffedd5';
      ctx.beginPath(); ctx.moveTo(side * 42, -38);
      ctx.lineTo(side * 66, -52); ctx.lineTo(side * 60, -30); ctx.closePath(); ctx.fill();
      ctx.restore();
    });
    var bg = ctx.createLinearGradient(0, -42, 0, 38);
    bg.addColorStop(0, '#fdba74'); bg.addColorStop(.5, '#f97316'); bg.addColorStop(1, '#c2410c');
    ctx.fillStyle = bg; ell(0, 0, 56, 40); ctx.fill();
    ctx.fillStyle = '#ffedd5'; ell(0, 17, 36, 19); ctx.fill();
    ctx.strokeStyle = 'rgba(154,52,18,.5)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, -2, 42, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
    // eye stalks + face
    [-17, 17].forEach(function (ex) {
      ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(ex, -32); ctx.lineTo(ex, -54); ctx.stroke();
      ctx.fillStyle = '#fff'; ell(ex, -60, 12, 13); ctx.fill();
      ctx.fillStyle = '#431407'; ell(ex + 2, -58, 6, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ell(ex, -62, 2.4, 2.8); ctx.fill();
    });
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, -6, 15, Math.PI * .15, Math.PI * .85); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.6)';
    ell(-32, -4, 10, 6); ctx.fill(); ell(32, -4, 10, 6); ctx.fill();
    if (hat === 'hard') {
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.ellipse(0, -42, 40, 24, 0, Math.PI, Math.PI * 2); ctx.fill();
      rr(-48, -46, 96, 12, 6); ctx.fill();
      ctx.fillStyle = '#eab308'; rr(-9, -70, 18, 26, 6); ctx.fill();
    } else if (hat === 'sailor') {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.ellipse(0, -40, 42, 20, 0, Math.PI, Math.PI * 2); ctx.fill();
      rr(-46, -44, 92, 11, 5); ctx.fill();
      ctx.fillStyle = '#2563eb'; ctx.fillRect(-46, -36, 92, 6);
    }
    ctx.restore();
  }
  function drawBuoy(b, i, wy, now) {
    var by = Math.min(wy + 38 + (reducedMotion.matches ? 0 : Math.sin(now / 600 + i * 1.3) * 9), 1246);
    var tilt = reducedMotion.matches ? 0 : Math.sin(now / 700 + i * 1.7) * 0.09;
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3.5;
    ell(b.x, by + 34, 52 + Math.sin(now / 600 + i) * 7, 13); ctx.stroke();
    ctx.save(); ctx.translate(b.x, by); ctx.rotate(tilt);
    ctx.fillStyle = 'rgba(8,60,90,.3)'; ell(0, 30, 46, 12); ctx.fill();
    // flag pole + pennant
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(0, -86); ctx.stroke();
    ctx.fillStyle = b.golden ? '#f59e0b' : '#ef4444';
    var flap = reducedMotion.matches ? 0 : Math.sin(now / 240 + i) * 6;
    ctx.beginPath(); ctx.moveTo(0, -86);
    ctx.quadraticCurveTo(28, -80 + flap, 52, -70 + flap);
    ctx.quadraticCurveTo(26, -64, 0, -58); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('★', 17, -66 + flap * .5); ctx.textAlign = 'left';
    // life ring
    var ring = b.golden ? '#fbbf24' : '#f97316';
    ctx.fillStyle = ring; ell(0, 0, 44, 40); ctx.fill();
    ctx.strokeStyle = b.golden ? '#b45309' : '#c2410c'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    [0.4, 1.85, 3.3, 4.75].forEach(function (a) {
      ctx.save(); ctx.rotate(a); rr(24, -13, 22, 26, 6); ctx.fill(); ctx.restore();
    });
    ctx.fillStyle = '#0e7490'; ell(0, 0, 21, 18); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(-6, -6, 12, 7, -0.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ell(-24, -24, 15, 8, -0.6); ctx.fill();
    if (b.golden && !reducedMotion.matches) {
      sparkle(-38, -44, 13, '#fde68a', .9); sparkle(40, -30, 10, '#fef3c7', .8);
    }
    ctx.restore();
    pill((b.golden ? '★ ' : '') + (b.name || '').slice(0, 12), b.x, by - 118,
      b.golden ? '#92400e' : '#9a3412', '#fff', 24);
  }
  function drawDrainPump(p, i, wy, now) {
    var px = 212 + i * 34, py = 806 - i * 16;
    ctx.save(); ctx.translate(px, py);
    // raft
    ctx.fillStyle = 'rgba(8,60,90,.3)'; ell(0, 74, 128, 20); ctx.fill();
    for (var pl = -2; pl <= 2; pl++) {
      ctx.fillStyle = pl % 2 ? '#b45309' : '#92400e';
      rr(-118, 38 + pl * 4, 236, 17, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(-110, 41 + pl * 4, 220, 4);
    }
    ctx.fillStyle = '#78350f'; rr(-118, 52, 236, 14, 7); ctx.fill();
    // hose into the water with suction swirl
    ctx.strokeStyle = '#155e75'; ctx.lineWidth = 19; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-58, 6);
    ctx.quadraticCurveTo(-132, 26, -142, 92); ctx.stroke();
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-58, 2);
    ctx.quadraticCurveTo(-126, 22, -136, 88); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,242,254,.8)'; ctx.lineWidth = 4;
    for (var sw = 0; sw < 3; sw++) {
      var sa = reducedMotion.matches ? sw : now / 260 + sw * 2.1;
      ctx.beginPath(); ctx.ellipse(-142, 104, 26 + sw * 17, 8 + sw * 5, 0, sa, sa + 2.6); ctx.stroke();
    }
    // machine body, motor, fan, gauge, chimney puffs
    var mg = ctx.createLinearGradient(0, -96, 0, 44);
    mg.addColorStop(0, '#5eead4'); mg.addColorStop(.5, '#0d9488'); mg.addColorStop(1, '#115e59');
    ctx.fillStyle = mg; rr(-82, -78, 164, 122, 24); ctx.fill();
    ctx.strokeStyle = 'rgba(4,47,46,.5)'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = '#f0fdfa'; rr(-66, -62, 88, 36, 10); ctx.fill();
    ctx.fillStyle = '#0f766e'; ctx.font = '900 23px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('DRAIN', -22, -37); ctx.textAlign = 'left';
    ctx.fillStyle = '#134e4a'; ell(48, -42, 27, 27); ctx.fill();
    ctx.save(); ctx.translate(48, -42);
    if (!reducedMotion.matches) ctx.rotate(now / 80);
    ctx.fillStyle = '#99f6e4';
    for (var bl = 0; bl < 4; bl++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.ellipse(13, 0, 14, 7, 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#facc15'; ell(48, -42, 7, 7); ctx.fill();
    // gauge + lights + vents
    ctx.fillStyle = '#fef9c3'; ell(-44, 8, 19, 19); ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = '#713f12'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    var nd = -0.8 + Math.sin(now / 420) * 0.55;
    ctx.beginPath(); ctx.moveTo(-44, 8);
    ctx.lineTo(-44 + Math.cos(nd - 1.57) * 13, 8 + Math.sin(nd - 1.57) * 13); ctx.stroke();
    ctx.fillStyle = Math.sin(now / 300) > 0 ? '#4ade80' : '#bbf7d0';
    ell(6, 8, 9, 9); ctx.fill();
    ctx.fillStyle = '#f87171'; ell(34, 8, 9, 9); ctx.fill();
    ctx.fillStyle = 'rgba(4,47,46,.55)';
    for (var v = 0; v < 3; v++) rr(52, -4 + v * 13, 24, 6, 3), ctx.fill();
    // exhaust pipe + steam puffs
    ctx.fillStyle = '#475569'; rr(58, -118, 22, 44, 6); ctx.fill();
    ctx.fillStyle = '#64748b'; rr(52, -126, 34, 13, 6); ctx.fill();
    if (!reducedMotion.matches) {
      for (var pf = 0; pf < 3; pf++) {
        var pp = ((now / 1300) + pf * 0.34) % 1;
        ctx.fillStyle = 'rgba(255,255,255,' + (0.75 * (1 - pp)) + ')';
        ell(69 + pp * 26, -136 - pp * 62, 10 + pp * 17, 8 + pp * 13); ctx.fill();
      }
    }
    // spray arc out the side
    if (!reducedMotion.matches) {
      for (var d = 0; d < 7; d++) {
        var dp = ((now / 760) + d * 0.15) % 1;
        ctx.fillStyle = 'rgba(125,211,252,' + (0.95 - dp * 0.6) + ')';
        ell(88 + dp * 118, -30 - Math.sin(dp * Math.PI) * 74 + dp * 66, 6.5 - dp * 2.5, 6.5 - dp * 2.5);
        ctx.fill();
      }
    }
    ctx.restore();
    drawCrab(px - 4, py - 122, 0.82, 'hard', now, i * 2.1);
    pill('🔧 ' + p.label.toUpperCase(), px, py - 208, '#115e59', '#fff', 25);
  }
  function drawPumpBoat(wy, now) {
    var bx = 540 + (reducedMotion.matches ? 0 : Math.sin(now / 1100) * 105);
    var by = Math.min(wy + 76 + (reducedMotion.matches ? 0 : Math.sin(now / 560) * 8), 1050);
    var tilt = reducedMotion.matches ? 0 : Math.sin(now / 700) * 0.035;
    // wake foam
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 4;
    for (var w = 0; w < 3; w++) {
      ell(bx - 60 - w * 52, by + 52 + w * 9, 66 + w * 30, 13 + w * 4); ctx.stroke();
    }
    ctx.save(); ctx.translate(bx, by); ctx.rotate(tilt);
    ctx.fillStyle = 'rgba(8,60,90,.3)'; ell(0, 62, 176, 22); ctx.fill();
    // hull with stripe, portholes, name
    var hg = ctx.createLinearGradient(0, -16, 0, 62);
    hg.addColorStop(0, '#f87171'); hg.addColorStop(.45, '#dc2626'); hg.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(-178, -18); ctx.lineTo(178, -18); ctx.lineTo(132, 54);
    ctx.quadraticCurveTo(0, 74, -132, 54); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(69,10,10,.5)'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(-178, -18, 356, 15);
    ctx.fillStyle = '#facc15'; ctx.fillRect(-168, 24, 336, 9);
    [-104, -52, 52, 104].forEach(function (px) {
      ctx.fillStyle = '#fef9c3'; ell(px, 8, 13, 13); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ell(px - 4, 4, 4.5, 4.5); ctx.fill();
    });
    ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('S.S. PUMPER', 0, 50); ctx.textAlign = 'left';
    // cabin, windows, roof, chimney
    ctx.fillStyle = '#f8fafc'; rr(-118, -108, 150, 92, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(8,47,73,.35)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#0369a1'; rr(-130, -124, 174, 24, 11); ctx.fill();
    [-92, -42].forEach(function (wx) {
      ctx.fillStyle = '#bae6fd'; rr(wx, -88, 38, 38, 9); ctx.fill();
      ctx.strokeStyle = '#0369a1'; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(wx + 7, -56); ctx.lineTo(wx + 24, -82); ctx.stroke();
    });
    ctx.fillStyle = '#475569'; rr(8, -158, 30, 52, 7); ctx.fill();
    ctx.fillStyle = '#dc2626'; rr(2, -166, 42, 15, 6); ctx.fill();
    if (!reducedMotion.matches) {
      for (var pf = 0; pf < 3; pf++) {
        var pp = ((now / 1400) + pf * 0.34) % 1;
        ctx.fillStyle = 'rgba(255,255,255,' + (0.7 * (1 - pp)) + ')';
        ell(23 - pp * 34, -178 - pp * 56, 11 + pp * 16, 9 + pp * 12); ctx.fill();
      }
    }
    // mast + flag + bunting to bow
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(96, -18); ctx.lineTo(96, -196); ctx.stroke();
    var flap = reducedMotion.matches ? 0 : Math.sin(now / 230) * 7;
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath(); ctx.moveTo(96, -196);
    ctx.quadraticCurveTo(132, -188 + flap, 164, -176 + flap);
    ctx.quadraticCurveTo(130, -168, 96, -160); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 20px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('💧', 122, -172 + flap * .5); ctx.textAlign = 'left';
    var bunt = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'];
    for (var bn = 0; bn < 6; bn++) {
      var bt = bn / 5, bxx = 96 + (168 - 96) * bt, byy = -188 + ( -30 + 188) * bt + Math.sin(bt * Math.PI) * 20;
      ctx.fillStyle = bunt[bn % bunt.length];
      ctx.beginPath(); ctx.moveTo(bxx - 11, byy); ctx.lineTo(bxx + 11, byy + 4); ctx.lineTo(bxx, byy + 24);
      ctx.closePath(); ctx.fill();
    }
    // big pump hose over the stern spraying out
    ctx.strokeStyle = '#155e75'; ctx.lineWidth = 20;
    ctx.beginPath(); ctx.moveTo(-104, -30);
    ctx.quadraticCurveTo(-178, -66, -206, -6); ctx.stroke();
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-104, -36);
    ctx.quadraticCurveTo(-172, -70, -200, -12); ctx.stroke();
    ctx.fillStyle = '#f59e0b'; ell(-206, -4, 15, 15); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3.5; ctx.stroke();
    if (!reducedMotion.matches) {
      for (var d = 0; d < 8; d++) {
        var dp = ((now / 820) + d * 0.13) % 1;
        ctx.fillStyle = 'rgba(125,211,252,' + (0.95 - dp * 0.55) + ')';
        ell(-214 - dp * 130, -8 - Math.sin(dp * Math.PI) * 88 + dp * 92, 7 - dp * 3, 7 - dp * 3);
        ctx.fill();
      }
    }
    // cat captain at the wheel on deck
    var bob = reducedMotion.matches ? 0 : Math.sin(now / 300) * 3;
    ctx.save(); ctx.translate(58, -64 + bob);
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-24, 34); ctx.quadraticCurveTo(-58, 26, -52, -14); ctx.stroke();
    ctx.fillStyle = '#fff7ed'; ell(-52, -18, 9, 9); ctx.fill();
    ctx.fillStyle = '#1d4ed8'; rr(-32, -4, 64, 56, 18); ctx.fill(); // uniform
    ctx.fillStyle = '#f8fafc'; rr(-32, -4, 64, 17, 8); ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(-9, 8); ctx.lineTo(9, 8); ctx.lineTo(0, 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15'; ell(-17, 30, 5, 5); ctx.fill(); ell(17, 30, 5, 5); ctx.fill();
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(26, 8); ctx.lineTo(52, -12); ctx.stroke();
    ctx.fillStyle = '#fff7ed'; ell(55, -14, 11, 10); ctx.fill();
    ctx.fillStyle = '#fb923c';
    ctx.beginPath(); ctx.moveTo(-30, -46); ctx.lineTo(-36, -82); ctx.lineTo(-7, -62); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(30, -46); ctx.lineTo(36, -82); ctx.lineTo(7, -62); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fbcfe8';
    ctx.beginPath(); ctx.moveTo(-27, -53); ctx.lineTo(-30, -72); ctx.lineTo(-13, -60); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(27, -53); ctx.lineTo(30, -72); ctx.lineTo(13, -60); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fdba74'; ell(0, -38, 36, 33); ctx.fill();
    ctx.fillStyle = '#fff7ed'; ell(0, -24, 21, 15); ctx.fill();
    var blink = !reducedMotion.matches && (now / 3900) % 1 < 0.035;
    [-13, 13].forEach(function (ex) {
      if (blink) {
        ctx.strokeStyle = '#431407'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(ex - 6, -42); ctx.lineTo(ex + 6, -42); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ell(ex, -42, 8, 9.5); ctx.fill();
        ctx.fillStyle = '#166534'; ell(ex + 2, -41, 4.4, 5.6); ctx.fill();
        ctx.fillStyle = '#052e16'; ell(ex + 2, -41, 2.1, 3.4); ctx.fill();
        ctx.fillStyle = '#fff'; ell(ex, -44.5, 1.8, 2.1); ctx.fill();
      }
    });
    ctx.fillStyle = '#f472b6';
    ctx.beginPath(); ctx.moveTo(-4.5, -30); ctx.lineTo(4.5, -30); ctx.lineTo(0, -24.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(-5.5, -24, 6, Math.PI * .1, Math.PI * .8); ctx.stroke();
    ctx.beginPath(); ctx.arc(5.5, -24, 6, Math.PI * .2, Math.PI * .9); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,53,15,.65)'; ctx.lineWidth = 2.3;
    [-1, 1].forEach(function (side) {
      for (var w2 = 0; w2 < 3; w2++) {
        ctx.beginPath(); ctx.moveTo(side * 19, -30 + w2 * 5.5);
        ctx.lineTo(side * 41, -34 + w2 * 7.5); ctx.stroke();
      }
    });
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ell(-25, -28, 7, 4.5); ctx.fill(); ell(25, -28, 7, 4.5); ctx.fill();
    // captain hat
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.ellipse(0, -66, 35, 18, 0, Math.PI, Math.PI * 2); ctx.fill();
    rr(-38, -70, 76, 12, 6); ctx.fill();
    ctx.fillStyle = '#1e3a8a'; ctx.fillRect(-38, -62, 76, 7);
    ctx.fillStyle = '#facc15'; ell(0, -66, 6.5, 6.5); ctx.fill();
    ctx.restore();
    // ship wheel
    ctx.save(); ctx.translate(122, -66);
    if (!reducedMotion.matches) ctx.rotate(Math.sin(now / 900) * 0.3);
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 7;
    ell(0, 0, 27, 27); ctx.stroke();
    for (var sp = 0; sp < 6; sp++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -36); ctx.stroke();
      ctx.fillStyle = '#b45309'; ell(0, -38, 5.5, 5.5); ctx.fill();
    }
    ctx.fillStyle = '#facc15'; ell(0, 0, 8, 8); ctx.fill();
    ctx.restore();
    ctx.restore();
    pill('⛵ PUMP BOAT', bx, by - 238, '#0369a1', '#fff', 26);
  }
  function drawKraken(wy, now) {
    var rise = reducedMotion.matches ? 1 : Math.min(1, (now - state.kraken.surfacedAt) / 740);
    var kx = 540, ky = Math.min(wy + 26, 692) + (1 - rise) * 150;
    var secsLeft = Math.max(0, Math.ceil((state.kraken.until - now) / 1000));
    // splash foam at the base
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 5;
    for (var w = 0; w < 3; w++) {
      var wp = reducedMotion.matches ? 0.5 : ((now / 1100) + w * 0.33) % 1;
      ctx.globalAlpha = 1 - wp;
      ell(kx, ky + 238, 150 + wp * 190, 30 + wp * 34); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    var skin = ctx.createLinearGradient(0, ky - 90, 0, ky + 300);
    skin.addColorStop(0, '#fda4af'); skin.addColorStop(.3, '#e11d48'); skin.addColorStop(.75, '#9f1239'); skin.addColorStop(1, '#4c0519');
    // tentacles with suckers, curling out of the water
    for (var arm = -3; arm <= 3; arm++) {
      if (arm === 0) continue;
      var sway = reducedMotion.matches ? 0 : Math.sin(now / 460 + arm * 1.3) * 30;
      var dir = arm < 0 ? -1 : 1, reach = 120 + Math.abs(arm) * 74;
      ctx.strokeStyle = skin; ctx.lineWidth = 52 - Math.abs(arm) * 5; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(kx + arm * 34, ky + 150);
      ctx.bezierCurveTo(kx + dir * reach * .55, ky + 238, kx + dir * reach + sway, ky + 252,
        kx + dir * (reach + 26) + sway, ky + 118 + Math.abs(arm) * 16);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,205,215,.85)'; ctx.lineWidth = 5;
      for (var su = 0; su < 5; su++) {
        var st = su / 5;
        var sx2 = kx + dir * (reach * (0.35 + st * 0.72)) + sway * st;
        var sy2 = ky + 226 - st * st * 96 + Math.abs(arm) * 8;
        ell(sx2, sy2, 9 - st * 3, 7 - st * 2.4); ctx.stroke();
      }
      // curled tip
      ctx.strokeStyle = skin; ctx.lineWidth = 26 - Math.abs(arm) * 3;
      ctx.beginPath();
      ctx.arc(kx + dir * (reach + 40) + sway, ky + 104 + Math.abs(arm) * 16, 24, dir > 0 ? 2.6 : 0.5, dir > 0 ? 6.4 : 4.3, dir < 0);
      ctx.stroke();
    }
    // head dome with spots and brow ridge
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.moveTo(kx - 138, ky + 210);
    ctx.quadraticCurveTo(kx - 150, ky - 60, kx, ky - 108);
    ctx.quadraticCurveTo(kx + 150, ky - 60, kx + 138, ky + 210);
    ctx.quadraticCurveTo(kx, ky + 252, kx - 138, ky + 210); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,228,.35)';
    ell(kx - 52, ky - 58, 56, 30, -0.5); ctx.fill();
    ctx.fillStyle = 'rgba(76,5,25,.35)';
    [[-88, -18, 17], [72, -44, 13], [98, 34, 19], [-104, 62, 14], [30, -82, 11], [-36, -70, 9]].forEach(function (sp2) {
      ell(kx + sp2[0], ky + sp2[1], sp2[2], sp2[2] * .78); ctx.fill();
    });
    // fins / ear flaps
    [-1, 1].forEach(function (side) {
      ctx.fillStyle = '#be123c';
      ctx.beginPath();
      ctx.moveTo(kx + side * 126, ky + 6);
      ctx.quadraticCurveTo(kx + side * 196, ky - 34, kx + side * 188, ky + 44);
      ctx.quadraticCurveTo(kx + side * 156, ky + 66, kx + side * 128, ky + 62);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(253,164,175,.7)';
      ctx.beginPath();
      ctx.moveTo(kx + side * 134, ky + 14);
      ctx.quadraticCurveTo(kx + side * 176, ky - 12, kx + side * 172, ky + 36);
      ctx.quadraticCurveTo(kx + side * 150, ky + 50, kx + side * 134, ky + 48);
      ctx.closePath(); ctx.fill();
    });
    // angry eyes tracking down at the pump, heavy brows
    var glare = Math.sin(now / 900) * 7;
    [-56, 56].forEach(function (ex) {
      ctx.fillStyle = '#fff7ed'; ell(kx + ex, ky + 26, 34, 38); ctx.fill();
      ctx.strokeStyle = 'rgba(76,5,25,.55)'; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = '#f59e0b'; ell(kx + ex + glare, ky + 34, 19, 22); ctx.fill();
      ctx.fillStyle = '#1c0a00'; ell(kx + ex + glare, ky + 36, 9, 15); ctx.fill();
      ctx.fillStyle = '#fff'; ell(kx + ex + glare - 5, ky + 26, 4.5, 5.5); ctx.fill();
      ctx.strokeStyle = '#4c0519'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(kx + ex - Math.sign(ex) * 38, ky - 26);
      ctx.lineTo(kx + ex + Math.sign(ex) * 34, ky - 2); ctx.stroke();
    });
    // beak mouth, open and shouting, with teeth + tongue
    var shout = reducedMotion.matches ? 0.6 : 0.55 + Math.abs(Math.sin(now / 380)) * 0.45;
    ctx.fillStyle = '#450a0a';
    ell(kx, ky + 118, 62, 30 + shout * 30); ctx.fill();
    ctx.fillStyle = '#f43f5e'; ell(kx, ky + 132 + shout * 16, 36, 15 + shout * 8); ctx.fill();
    ctx.fillStyle = '#fff7ed';
    for (var th = -2; th <= 2; th++) {
      ctx.beginPath();
      ctx.moveTo(kx + th * 24 - 10, ky + 94);
      ctx.lineTo(kx + th * 24 + 10, ky + 94);
      ctx.lineTo(kx + th * 24, ky + 94 + 20 + (2 - Math.abs(th)) * 5);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#881337'; ctx.lineWidth = 7;
    ell(kx, ky + 118, 62, 30 + shout * 30); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(kx - 104, ky + 84, 22, 13); ctx.fill(); ell(kx + 104, ky + 84, 22, 13); ctx.fill();
    // water dripping off the head
    if (!reducedMotion.matches) {
      ctx.fillStyle = 'rgba(186,230,253,.9)';
      for (var dr = 0; dr < 8; dr++) {
        var dp = ((now / 900) + dr * 0.14) % 1;
        var dx = kx - 120 + dr * 34 + seeded(dr * 3) * 16;
        ell(dx, ky + 60 + dp * 190, 5.5, 8.5); ctx.fill();
      }
    }
    // countdown ring + seconds pill
    var frac = secsLeft / SETTINGS.krakenCountdownSeconds;
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 17;
    ctx.beginPath(); ctx.arc(kx, ky + 62, 196, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = frac > 0.25 ? '#fbbf24' : '#ef4444';
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(kx, ky + 62, 196, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
    pill('🦑 KRAKEN ' + secsLeft + 's', kx, ky - 168, '#991b1b', '#fff', 32);
  }
  function drawOperator(x, y, mood, pumpPhase, now) {
    // sailor kid working the hand pump; mood: happy | jailed | scared | excited
    var bob = reducedMotion.matches ? 0 : Math.sin(pumpPhase) * 5;
    if (mood === 'sleepy') bob = Math.sin(now / 900) * 2;
    if (mood === 'scared' && !reducedMotion.matches) bob += Math.sin(now / 55) * 2.4; // tremble
    ctx.save(); ctx.translate(x, y + bob);
    if (!reducedMotion.matches) { var sq = Math.sin(pumpPhase) * 0.03; ctx.scale(1 + sq, 1 - sq); } // pump squash/stretch
    ctx.fillStyle = 'rgba(90,55,20,.3)'; ell(0, 118 - bob, 74, 16); ctx.fill();
    // legs + boots
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 24; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-16, 52); ctx.lineTo(-26, 104); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(20, 52); ctx.lineTo(34, 104); ctx.stroke();
    ctx.fillStyle = '#111827';
    ell(-32, 112, 24, 11); ctx.fill(); ell(42, 112, 24, 11); ctx.fill();
    ctx.fillStyle = '#facc15'; ctx.fillRect(-50, 102, 36, 7); ctx.fillRect(24, 102, 36, 7);
    // striped shirt + overalls
    ctx.fillStyle = '#f8fafc'; rr(-48, -38, 96, 96, 24); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    for (var st = 0; st < 3; st++) ctx.fillRect(-48, -22 + st * 24, 96, 11);
    ctx.fillStyle = '#2563eb';
    ctx.beginPath();
    ctx.moveTo(-48, 16); ctx.lineTo(48, 16); ctx.lineTo(48, 58);
    ctx.quadraticCurveTo(0, 72, -48, 58); ctx.closePath(); ctx.fill();
    ctx.fillRect(-40, -38, 17, 56); ctx.fillRect(23, -38, 17, 56);
    ctx.fillStyle = '#facc15'; ell(-31, 12, 6.5, 6.5); ctx.fill(); ell(31, 12, 6.5, 6.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; rr(-19, 30, 38, 24, 6); ctx.fill();
    // neckerchief
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(-24, -38); ctx.lineTo(24, -38); ctx.lineTo(0, -6); ctx.closePath(); ctx.fill();
    ell(0, -34, 9, 8); ctx.fill();
    // arms reaching to the pump handle (right side)
    var reach = reducedMotion.matches ? 0 : Math.sin(pumpPhase) * 13;
    ctx.strokeStyle = '#f1c27d'; ctx.lineWidth = 19;
    ctx.beginPath(); ctx.moveTo(40, -24); ctx.quadraticCurveTo(88, -34 + reach, 122, -58 + reach); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(38, 2); ctx.quadraticCurveTo(84, 2 + reach, 116, -34 + reach); ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ell(44, -25, 15, 14); ctx.fill(); ell(42, 2, 15, 14); ctx.fill();
    ctx.fillStyle = '#f1c27d';
    ell(126, -60 + reach, 14, 13); ctx.fill(); ell(120, -36 + reach, 13, 12); ctx.fill();
    // head, hair, ears
    ctx.fillStyle = '#f1c27d';
    ell(-47, -82, 11, 14); ctx.fill(); ell(47, -82, 11, 14); ctx.fill();
    ell(0, -84, 48, 50); ctx.fill();
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath(); ctx.ellipse(0, -116, 48, 28, 0, Math.PI, Math.PI * 2); ctx.fill();
    ell(-44, -92, 11, 22); ctx.fill(); ell(44, -92, 11, 22); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, -126, 26, 15, 0.35, 0, Math.PI * 2); ctx.fill();
    // sailor hat
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.ellipse(0, -128, 50, 24, 0, Math.PI, Math.PI * 2); ctx.fill();
    rr(-55, -134, 110, 15, 7); ctx.fill();
    ctx.fillStyle = '#2563eb'; ctx.fillRect(-55, -124, 110, 8);
    ctx.fillStyle = '#facc15'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚓', 0, -128); ctx.textAlign = 'left';
    // face by mood
    var blink = !reducedMotion.matches && (now / 3400) % 1 < 0.035 && mood !== 'scared';
    [-18, 18].forEach(function (ex) {
      if (mood === 'jailed') {
        ctx.strokeStyle = '#431407'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 8, -88); ctx.quadraticCurveTo(ex, -81, ex + 8, -88); ctx.stroke();
      } else if (blink) {
        ctx.strokeStyle = '#431407'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 8, -86); ctx.lineTo(ex + 8, -86); ctx.stroke();
      } else {
        var er = mood === 'scared' ? 12.5 : 10.5;
        ctx.fillStyle = '#fff'; ell(ex, -86, er, er * 1.15); ctx.fill();
        ctx.fillStyle = '#0ea5e9'; ell(ex + (mood === 'scared' ? 0 : 3), -84, er * .55, er * .66); ctx.fill();
        ctx.fillStyle = '#082f49'; ell(ex + (mood === 'scared' ? 0 : 3), -84, er * .3, er * .38); ctx.fill();
        ctx.fillStyle = '#fff'; ell(ex + 1, -89, 2.6, 3.2); ctx.fill();
      }
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath();
      if (mood === 'scared') { ctx.moveTo(ex - 11, -106); ctx.lineTo(ex + 11, -112); }
      else if (mood === 'jailed') { ctx.moveTo(ex - 11, -104); ctx.lineTo(ex + 11, -98); }
      else { ctx.moveTo(ex - 11, -103); ctx.quadraticCurveTo(ex, -110, ex + 11, -103); }
      ctx.stroke();
    });
    ctx.strokeStyle = '#c2703d'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(1, -78); ctx.quadraticCurveTo(6, -70, 0, -66); ctx.stroke();
    if (mood === 'scared') {
      ctx.fillStyle = '#7f1d1d'; ell(0, -50, 13, 16); ctx.fill();
      ctx.fillStyle = '#f43f5e'; ell(0, -42, 8, 6); ctx.fill();
      ctx.fillStyle = 'rgba(125,211,252,.95)';
      ell(-56, -104, 6, 9); ctx.fill(); ell(58, -96, 5.5, 8.5); ctx.fill();
    } else if (mood === 'jailed') {
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, -38, 15, Math.PI * 1.18, Math.PI * 1.82); ctx.stroke();
    } else if (mood === 'sleepy') {
      ctx.fillStyle = '#7f1d1d'; ell(0, -52, 8, 11 + Math.sin(now / 700) * 3); ctx.fill(); // yawn
      ctx.fillStyle = 'rgba(186,230,253,.95)'; ctx.font = '900 32px system-ui, sans-serif';
      ctx.fillText('z', 58, -118 - (now / 40 % 24));
    } else if (mood === 'excited') {
      ctx.fillStyle = '#7f1d1d'; ell(0, -52, 17, 13); ctx.fill();
      ctx.fillStyle = '#fff'; rr(-15, -64, 30, 9, 4); ctx.fill();
      ctx.fillStyle = '#f43f5e'; ell(0, -45, 10, 6); ctx.fill();
    } else {
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.arc(0, -62, 19, Math.PI * .14, Math.PI * .86); ctx.stroke();
      ctx.fillStyle = '#fff'; rr(-13, -57, 26, 8, 4); ctx.fill();
    }
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(-33, -62, 11, 7); ctx.fill(); ell(33, -62, 11, 7); ctx.fill();
    ctx.restore();
  }
  function drawHandPump(x, y, jailed, now) {
    var rate = pumpRate();
    var phase = reducedMotion.matches || !TikLive.isConnected() || jailed ? 0.6
      : now / Math.max(150, 470 - rate / 95);
    var bob = jailed || reducedMotion.matches ? 0 : Math.sin(phase) * 17;
    // pier planks + posts
    ctx.fillStyle = 'rgba(90,55,20,.3)'; ell(x - 40, y + 128, 330, 30); ctx.fill();
    for (var pl = 0; pl < 6; pl++) {
      ctx.fillStyle = pl % 2 ? '#b45309' : '#92400e';
      rr(x - 330 + pl * 6, y + 88 + pl * 13, 660 - pl * 12, 15, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(x - 322 + pl * 6, y + 91 + pl * 13, 644 - pl * 12, 4);
    }
    ctx.fillStyle = '#78350f';
    [-300, -110, 110, 300].forEach(function (px) { rr(x + px - 13, y + 96, 26, 86, 8); ctx.fill(); });
    // intake hose trailing into the cove, behind the operator
    ctx.save(); ctx.translate(x, y);
    ctx.strokeStyle = '#155e75'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-40, 52);
    ctx.quadraticCurveTo(-220, 96, -348, 44); ctx.stroke();
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 6.5;
    ctx.beginPath(); ctx.moveTo(-42, 46);
    ctx.quadraticCurveTo(-216, 88, -342, 38); ctx.stroke();
    ctx.restore();
    // operator left of the pump
    var mood = jailed ? 'jailed' : krakenActive() ? 'scared' : likeBoost() > 0 ? 'excited' :
      Date.now() - lastEventAt > 25000 ? 'sleepy' :
      state.litres < SETTINGS.startLitres * 0.1 ? 'excited' : 'happy';
    drawOperator(x - 178, y - 6, mood, phase, now);
    ctx.save(); ctx.translate(x, y);
    // base + barrel tank labelled OUT
    ctx.fillStyle = '#57534e'; rr(-72, 62, 144, 30, 10); ctx.fill();
    ctx.fillStyle = '#78716c'; rr(-72, 62, 144, 11, 6); ctx.fill();
    var pg = ctx.createLinearGradient(-46, 0, 46, 0);
    pg.addColorStop(0, '#991b1b'); pg.addColorStop(.35, '#ef4444'); pg.addColorStop(.6, '#f87171'); pg.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = pg; rr(-46, -118, 92, 186, 26); ctx.fill();
    ctx.strokeStyle = 'rgba(69,10,10,.55)'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.4)'; rr(-34, -104, 15, 150, 7); ctx.fill();
    ctx.fillStyle = '#7f1d1d'; rr(-52, -140, 104, 30, 13); ctx.fill();
    ctx.fillStyle = '#facc15'; ell(0, -152, 17, 17); ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 3.5; ctx.stroke();
    // gauge + badge
    ctx.fillStyle = '#fef9c3'; ell(0, -66, 27, 27); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    var nd = jailed ? -0.95 : -0.25 + Math.sin(phase) * 0.55;
    ctx.beginPath(); ctx.moveTo(0, -66);
    ctx.lineTo(Math.cos(nd - 1.57) * 19, -66 + Math.sin(nd - 1.57) * 19); ctx.stroke();
    ctx.fillStyle = '#431407'; ell(0, -66, 4.5, 4.5); ctx.fill();
    ctx.fillStyle = '#fff7ed'; rr(-36, -22, 72, 38, 10); ctx.fill();
    ctx.fillStyle = '#b91c1c'; ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('PUMP', 0, 4); ctx.textAlign = 'left';
    // handle lever to the operator's hands
    ctx.strokeStyle = '#44403c'; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -128); ctx.lineTo(-58, -96 + bob); ctx.stroke();
    ctx.strokeStyle = '#78716c'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-52, -100 + bob); ctx.lineTo(-64, -88 + bob); ctx.stroke();
    ctx.fillStyle = '#292524'; ell(-58, -96 + bob, 17, 17); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(-64, -102 + bob, 5.5, 5.5); ctx.fill();
    // spout + arcing water into the OUT barrel
    ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 21;
    ctx.beginPath(); ctx.moveTo(40, -84); ctx.quadraticCurveTo(96, -104, 118, -58); ctx.stroke();
    ctx.strokeStyle = '#f87171'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(42, -90); ctx.quadraticCurveTo(92, -108, 112, -66); ctx.stroke();
    ctx.fillStyle = '#7f1d1d'; ell(119, -54, 15, 11, 0.5); ctx.fill();
    if (rate > 0 && !jailed && !reducedMotion.matches) {
      for (var d = 0; d < 8; d++) {
        var dp = ((now / 640) + d * 0.13) % 1;
        ctx.fillStyle = 'rgba(56,189,248,' + (0.95 - dp * 0.45) + ')';
        ell(124 + dp * 58, -48 + dp * dp * 128, 7 - dp * 2, 8.5 - dp * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(224,242,254,.85)'; ctx.lineWidth = 3.5;
      ell(184, 88, 30 + Math.sin(now / 300) * 6, 9); ctx.stroke();
    }
    // OUT barrel
    var bg2 = ctx.createLinearGradient(128, 0, 240, 0);
    bg2.addColorStop(0, '#0369a1'); bg2.addColorStop(.4, '#38bdf8'); bg2.addColorStop(1, '#075985');
    ctx.fillStyle = bg2; rr(128, -6, 112, 100, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(8,47,73,.5)'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = '#e0f2fe'; ell(184, -6, 56, 15); ctx.fill();
    ctx.fillStyle = '#7dd3fc'; ell(184, -6, 44, 10); ctx.fill();
    ctx.strokeStyle = '#075985'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(128, 26); ctx.lineTo(240, 26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(128, 62); ctx.lineTo(240, 62); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('OUT →', 184, 52); ctx.textAlign = 'left';
    ctx.restore();
    // banked harpoon rack on the pier
    if (state.bankedHarpoons > 0) {
      ctx.save(); ctx.translate(x + 322, y + 66);
      ctx.fillStyle = '#78350f'; rr(-52, -6, 104, 16, 7); ctx.fill();
      rr(-46, -74, 13, 72, 6); ctx.fill(); rr(33, -74, 13, 72, 6); ctx.fill();
      for (var hp = 0; hp < state.bankedHarpoons; hp++) {
        ctx.save(); ctx.translate(-28 + hp * 28, 0); ctx.rotate(-0.1 + hp * 0.1);
        ctx.strokeStyle = '#92400e'; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -104); ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath(); ctx.moveTo(-11, -100); ctx.lineTo(11, -100); ctx.lineTo(0, -134);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath(); ctx.moveTo(0, -84); ctx.lineTo(20, -72); ctx.lineTo(0, -62); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      pill('🛡️ x' + state.bankedHarpoons, x + 322, y - 92, '#92400e', '#fff', 24);
    }
    // jail cage over operator + pump
    if (jailed) {
      var slamAge = Math.min(1, (now - cageSlamAt) / 420);
      var slamY = reducedMotion.matches ? 0 : -(1 - slamAge) * (1 - slamAge) * 340; // cage falls in
      if (slamAge >= 1 && now - cageSlamAt < 520 && !reducedMotion.matches) slamY = Math.sin((now - cageSlamAt - 420) / 100 * Math.PI) * 7;
      ctx.save(); ctx.translate(x - 62, y - 44 + slamY);
      ctx.fillStyle = 'rgba(15,23,42,.16)'; rr(-268, -238, 536, 372, 26); ctx.fill();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 15;
      rr(-268, -238, 536, 372, 26); ctx.stroke();
      ctx.lineWidth = 11;
      for (var b = -210; b <= 210; b += 52) {
        ctx.beginPath(); ctx.moveTo(b, -238); ctx.lineTo(b, 134); ctx.stroke();
        ctx.strokeStyle = 'rgba(226,232,240,.65)'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(b - 3, -232); ctx.lineTo(b - 3, 128); ctx.stroke();
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 11;
      }
      ctx.beginPath(); ctx.moveTo(-268, -60); ctx.lineTo(268, -60); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-268, 62); ctx.lineTo(268, 62); ctx.stroke();
      // padlock
      ctx.save(); ctx.translate(0, -152); ctx.scale(0.85, 0.85);
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 13;
      ctx.beginPath(); ctx.arc(0, -34, 30, Math.PI, Math.PI * 2); ctx.stroke();
      var lg = ctx.createLinearGradient(0, -36, 0, 44);
      lg.addColorStop(0, '#fde68a'); lg.addColorStop(1, '#d97706');
      ctx.fillStyle = lg; rr(-42, -36, 84, 80, 16); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = '#451a03'; ell(0, -2, 11, 13); ctx.fill();
      ctx.fillRect(-5, 4, 10, 20);
      ctx.restore();
      ctx.restore();
      pill('🔒 JAIL ' + Math.ceil((state.jailedUntil - now) / 1000) + 's', x - 62, y - 322, '#991b1b', '#fff', 30);
    }
  }
  function draw(dt) {
    var W = 1080, H = 1320;
    var now = Date.now();
    var golden = now < state.cosmeticUntil;
    var storming = now < state.stormUntil;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (now < shakeUntil && !reducedMotion.matches) {
      var shK = (shakeUntil - now) / 600;
      ctx.translate((Math.random() - .5) * shakeMag * 2 * shK, (Math.random() - .5) * shakeMag * 1.3 * shK);
    }
    // sky
    var sky = ctx.createLinearGradient(0, 0, 0, 560);
    if (golden) { sky.addColorStop(0, '#f59e0b'); sky.addColorStop(.55, '#fb923c'); sky.addColorStop(1, '#fde68a'); }
    else if (storming) { sky.addColorStop(0, '#475569'); sky.addColorStop(.6, '#7d93a8'); sky.addColorStop(1, '#b6c9d6'); }
    else { sky.addColorStop(0, '#38bdf8'); sky.addColorStop(.55, '#7dd3fc'); sky.addColorStop(1, '#e0f2fe'); }
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // sun with rays + face (hidden behind storm)
    if (!storming) {
      ctx.save(); ctx.translate(884, 138);
      ctx.strokeStyle = golden ? 'rgba(249,115,22,.75)' : 'rgba(253,224,71,.85)';
      ctx.lineWidth = 9; ctx.lineCap = 'round';
      var raySpin = reducedMotion.matches ? 0 : now / 9000;
      for (var ray = 0; ray < 12; ray++) {
        var ra = raySpin + ray * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ra) * 76, Math.sin(ra) * 76);
        ctx.lineTo(Math.cos(ra) * (98 + (ray % 2) * 16), Math.sin(ra) * (98 + (ray % 2) * 16));
        ctx.stroke();
      }
      var sung = ctx.createRadialGradient(-18, -18, 8, 0, 0, 68);
      sung.addColorStop(0, '#fef9c3'); sung.addColorStop(.7, golden ? '#fb923c' : '#fde047');
      sung.addColorStop(1, golden ? '#ea580c' : '#f59e0b');
      ctx.fillStyle = sung; ell(0, 0, 66, 66); ctx.fill();
      ctx.strokeStyle = 'rgba(217,119,6,.6)'; ctx.lineWidth = 3.5; ctx.stroke();
      var sblink = !reducedMotion.matches && (now / 4200) % 1 < 0.03;
      [-22, 22].forEach(function (ex) {
        if (sblink) {
          ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(ex - 9, -8); ctx.lineTo(ex + 9, -8); ctx.stroke();
        } else {
          ctx.fillStyle = '#fff'; ell(ex, -8, 11, 13); ctx.fill();
          ctx.fillStyle = '#431407'; ell(ex, -6, 5.5, 7); ctx.fill();
          ctx.fillStyle = '#fff'; ell(ex - 2, -10, 2.2, 2.8); ctx.fill();
        }
      });
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 8, 24, Math.PI * .15, Math.PI * .85); ctx.stroke();
      ctx.fillStyle = 'rgba(244,114,182,.6)';
      ell(-38, 12, 11, 7); ctx.fill(); ell(38, 12, 11, 7); ctx.fill();
      ctx.restore();
    }
    drawCloud(196, 112, 1.05, storming, now, 0.4);
    drawCloud(520, 66, 0.8, storming, now, 2.2);
    drawCloud(742, 196, 0.92, storming, now, 4.1);
    if (storming) drawCloud(392, 168, 1.15, true, now, 1.3);
    // birds
    if (!storming) {
      ctx.strokeStyle = 'rgba(8,47,73,.75)'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      for (var bd = 0; bd < 5; bd++) {
        var bxp = 130 + bd * 92 + (reducedMotion.matches ? 0 : Math.sin(now / 1500 + bd) * 22);
        var byp = 236 + (bd % 3) * 34 + (reducedMotion.matches ? 0 : Math.sin(now / 420 + bd * 2) * 7);
        var flap2 = reducedMotion.matches ? 0.3 : Math.sin(now / 210 + bd * 1.7) * 0.55;
        ctx.beginPath();
        ctx.moveTo(bxp - 21, byp + flap2 * 13);
        ctx.quadraticCurveTo(bxp - 7, byp - 11, bxp, byp);
        ctx.quadraticCurveTo(bxp + 7, byp - 11, bxp + 21, byp + flap2 * 13);
        ctx.stroke();
      }
    }
    // distant islands + lighthouse (left) + volcano isle (right)
    ctx.fillStyle = golden ? '#b45309' : '#0e7490';
    ctx.beginPath(); ctx.moveTo(0, 448);
    ctx.quadraticCurveTo(150, 372, 330, 448); ctx.closePath(); ctx.fill();
    ctx.fillStyle = golden ? '#92400e' : '#155e75';
    ctx.beginPath(); ctx.moveTo(742, 448);
    ctx.quadraticCurveTo(902, 348, 1080, 448); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ell(150, 402, 92, 17); ctx.fill(); ell(902, 396, 96, 18); ctx.fill();
    // lighthouse
    ctx.save(); ctx.translate(158, 398);
    ctx.fillStyle = '#78716c';
    ctx.beginPath(); ctx.moveTo(-58, 52); ctx.lineTo(-30, 6); ctx.lineTo(38, 6); ctx.lineTo(62, 52);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.moveTo(-27, 8); ctx.lineTo(-19, -112); ctx.lineTo(19, -112); ctx.lineTo(27, 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(-24, -34); ctx.lineTo(24, -34); ctx.lineTo(22, -66); ctx.lineTo(-22, -66);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-20, -96); ctx.lineTo(20, -96); ctx.lineTo(19, -112); ctx.lineTo(-19, -112);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#334155'; rr(-9, -18, 18, 27, 8); ctx.fill();
    ctx.fillStyle = '#1e293b'; rr(-25, -140, 50, 30, 7); ctx.fill();
    ctx.fillStyle = '#fef08a'; rr(-16, -134, 32, 18, 5); ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(-31, -140); ctx.lineTo(0, -172); ctx.lineTo(31, -140); ctx.closePath(); ctx.fill();
    if (!reducedMotion.matches && !storming) {
      var beamA = Math.sin(now / 2400) * 0.5;
      ctx.save(); ctx.translate(0, -125); ctx.rotate(beamA);
      var beam = ctx.createLinearGradient(0, 0, 300, 0);
      beam.addColorStop(0, 'rgba(254,240,138,.5)'); beam.addColorStop(1, 'rgba(254,240,138,0)');
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(14, -8); ctx.lineTo(300, -44); ctx.lineTo(300, 30); ctx.lineTo(14, 8);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    drawPalm(902, 446, 0.52, -1, now, 2.6);
    drawPalm(986, 452, 0.4, 1, now, 4.4);
    // little sailboat on the horizon + gulls on posts
    ctx.save(); ctx.translate(338 + (reducedMotion.matches ? 0 : Math.sin(now / 1800) * 16), 442);
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath(); ctx.moveTo(-42, 0); ctx.lineTo(42, 0); ctx.lineTo(28, 16); ctx.lineTo(-28, 16);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -62); ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.moveTo(3, -60); ctx.lineTo(3, -6); ctx.lineTo(34, -6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fda4af';
    ctx.beginPath(); ctx.moveTo(-3, -52); ctx.lineTo(-3, -6); ctx.lineTo(-28, -6); ctx.closePath(); ctx.fill();
    ctx.restore();
    [246, 848].forEach(function (gx2, gi) {
      ctx.fillStyle = '#78350f'; rr(gx2 - 7, 452, 14, 58, 6); ctx.fill();
      ctx.save(); ctx.translate(gx2, 438);
      ctx.fillStyle = '#f8fafc'; ell(0, 0, 24, 16, -0.25); ctx.fill();
      ctx.fillStyle = '#e2e8f0'; ell(-4, -3, 16, 9, -0.4); ctx.fill();
      ell(19, -14, 11, 10); ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.moveTo(28, -15); ctx.lineTo(44, -11); ctx.lineTo(28, -7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111827'; ell(21, -16, 2.8, 2.8); ctx.fill();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-3, 14); ctx.lineTo(-3, 24); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6, 14); ctx.lineTo(6, 24); ctx.stroke();
      ctx.restore();
    });
    // cove cliffs framing the sides
    [-1, 1].forEach(function (side) {
      var cx0 = side < 0 ? 0 : W;
      var cg2 = ctx.createLinearGradient(cx0, 0, cx0 + side * -150, 0);
      cg2.addColorStop(0, '#57534e'); cg2.addColorStop(1, '#a8a29e');
      ctx.fillStyle = cg2;
      ctx.beginPath();
      ctx.moveTo(cx0, 420);
      ctx.quadraticCurveTo(cx0 - side * 118, 520, cx0 - side * 92, 760);
      ctx.quadraticCurveTo(cx0 - side * 118, 1020, cx0 - side * 70, H);
      ctx.lineTo(cx0, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.beginPath();
      ctx.moveTo(cx0, 420);
      ctx.quadraticCurveTo(cx0 - side * 118, 520, cx0 - side * 92, 760);
      ctx.quadraticCurveTo(cx0 - side * 70, 700, cx0 - side * 44, 500);
      ctx.quadraticCurveTo(cx0 - side * 24, 442, cx0, 420); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#22c55e';
      ell(cx0 - side * 52, 442, 62, 24); ctx.fill();
      ell(cx0 - side * 26, 424, 44, 19); ctx.fill();
      ctx.fillStyle = '#16a34a';
      for (var gr = 0; gr < 7; gr++) {
        var gx = cx0 - side * (14 + gr * 15);
        ctx.beginPath(); ctx.moveTo(gx, 438);
        ctx.lineTo(gx - side * 6, 404 - seeded(gr + side) * 22); ctx.lineTo(gx - side * 13, 438);
        ctx.closePath(); ctx.fill();
      }
    });
    // sand cove floor (exposed as the water drops)
    var sand = ctx.createLinearGradient(0, 430, 0, H);
    sand.addColorStop(0, '#f7dda0'); sand.addColorStop(.55, '#eec98c'); sand.addColorStop(1, '#d9a45f');
    ctx.fillStyle = sand;
    ctx.beginPath(); ctx.moveTo(0, 462);
    ctx.quadraticCurveTo(540, 398, W, 462);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    for (var grain = 0; grain < 110; grain++) {
      var gxx = seeded(grain * 1.31) * W, gyy = 470 + seeded(grain * 2.17) * 830;
      ctx.fillStyle = grain % 3 ? 'rgba(154,107,71,.35)' : 'rgba(255,244,183,.55)';
      ell(gxx, gyy, 4 + seeded(grain) * 9, 2 + seeded(grain * 3) * 3.5, -0.2); ctx.fill();
    }
    // shells, starfish, coral and seaweed on the cove floor
    drawCoral(196, 1096, 1.15, '#fb7185', 7);
    drawCoral(892, 1128, 0.95, '#f59e0b', 19);
    drawCoral(756, 1036, 0.7, '#c084fc', 31);
    ctx.strokeStyle = '#16a34a'; ctx.lineCap = 'round';
    [150, 934, 664].forEach(function (sx3, si) {
      for (var wd = 0; wd < 4; wd++) {
        ctx.lineWidth = 9 - wd;
        var wob = reducedMotion.matches ? 0 : Math.sin(now / 800 + wd + si) * 13;
        ctx.beginPath(); ctx.moveTo(sx3 + wd * 17 - 24, 1168);
        ctx.quadraticCurveTo(sx3 + wd * 17 - 24 + wob, 1096, sx3 + wd * 17 - 24 - wob, 1026 - wd * 12);
        ctx.stroke();
      }
    });
    [[300, 1218, '#fb923c'], [806, 1262, '#f472b6'], [472, 1286, '#facc15']].forEach(function (sf) {
      ctx.save(); ctx.translate(sf[0], sf[1]); ctx.rotate(seeded(sf[0]) * 1.2);
      ctx.fillStyle = sf[2];
      ctx.beginPath();
      for (var pt = 0; pt < 10; pt++) {
        var pa = pt * Math.PI / 5 - Math.PI / 2, pr = pt % 2 ? 15 : 36;
        if (pt === 0) ctx.moveTo(Math.cos(pa) * pr, Math.sin(pa) * pr);
        else ctx.lineTo(Math.cos(pa) * pr, Math.sin(pa) * pr);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ell(0, 0, 5, 5); ctx.fill();
      for (var dt2 = 0; dt2 < 5; dt2++) {
        var da3 = dt2 * Math.PI * 2 / 5 - Math.PI / 2;
        ell(Math.cos(da3) * 20, Math.sin(da3) * 20, 3.4, 3.4); ctx.fill();
      }
      ctx.restore();
    });
    [[238, 1276], [884, 1206], [596, 1244]].forEach(function (sh) {
      ctx.save(); ctx.translate(sh[0], sh[1]);
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath(); ctx.moveTo(0, 16);
      ctx.quadraticCurveTo(-30, 8, -26, -16); ctx.quadraticCurveTo(0, -30, 26, -16);
      ctx.quadraticCurveTo(30, 8, 0, 16); ctx.fill();
      ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 3;
      for (var rib = -2; rib <= 2; rib++) {
        ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(rib * 11, -18 + Math.abs(rib) * 4); ctx.stroke();
      }
      ctx.restore();
    });
    // water level (eases after storms / drains)
    var targetY = waterTopY();
    if (visualWater === null || reducedMotion.matches) visualWater = targetY;
    visualWater += (targetY - visualWater) * Math.min(1, dt * 6);
    var wy = visualWater;
    function crest(x) {
      var wave = reducedMotion.matches ? 0 : now;
      var swell = !reducedMotion.matches && now < state.waveUntil ? 13 : 0;
      var rough = storming && !reducedMotion.matches ? 7 : 0;
      return wy + Math.sin(x / 96 + wave / 560) * (6 + rough) + Math.sin(x / 54 + wave / 170) * swell;
    }
    // sea life under the surface (only where there is water)
    if (wy < H - 30) {
      var water = ctx.createLinearGradient(0, wy, 0, H);
      if (golden) {
        water.addColorStop(0, 'rgba(253,186,116,.62)'); water.addColorStop(.3, 'rgba(45,212,191,.78)');
        water.addColorStop(1, 'rgba(13,84,116,.94)');
      } else if (storming) {
        water.addColorStop(0, 'rgba(130,190,205,.55)'); water.addColorStop(.3, 'rgba(45,140,165,.72)');
        water.addColorStop(1, 'rgba(13,84,116,.90)');
      } else {
        water.addColorStop(0, 'rgba(110,240,220,.60)'); water.addColorStop(.24, 'rgba(40,190,190,.80)');
        water.addColorStop(1, 'rgba(13,84,116,.95)');
      }
      ctx.fillStyle = water;
      ctx.beginPath(); ctx.moveTo(0, crest(0));
      for (var x = 16; x <= W + 16; x += 16) ctx.lineTo(x, crest(x));
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      // light rays + sparkles in the water
      ctx.fillStyle = 'rgba(255,255,255,.10)';
      for (var lr = 0; lr < 4; lr++) {
        var lx2 = 170 + lr * 250 + (reducedMotion.matches ? 0 : Math.sin(now / 2000 + lr) * 26);
        ctx.beginPath();
        ctx.moveTo(lx2, wy + 8); ctx.lineTo(lx2 + 56, wy + 8);
        ctx.lineTo(lx2 + 150, Math.min(H, wy + 560)); ctx.lineTo(lx2 + 30, Math.min(H, wy + 560));
        ctx.closePath(); ctx.fill();
      }
      if (!reducedMotion.matches) {
        for (var spk = 0; spk < 16; spk++) {
          var sxp = seeded(spk * 3.7) * W;
          var syp = wy + 40 + ((seeded(spk * 5.1) * 700 + now / 90) % Math.max(60, H - wy - 60));
          sparkle(sxp, syp, 7 + seeded(spk) * 7, '#e0ffff', 0.35 + seeded(spk * 2) * 0.4);
        }
        // rising bubbles
        ctx.strokeStyle = 'rgba(224,255,255,.75)'; ctx.lineWidth = 2.6;
        for (var bb = 0; bb < 18; bb++) {
          var bxp2 = seeded(bb * 4.3) * W;
          var byp2 = H - ((seeded(bb * 6.1) * 800 + now / 14) % Math.max(80, H - wy));
          if (byp2 < wy + 24) continue;
          ell(bxp2 + Math.sin(now / 400 + bb) * 7, byp2, 4 + seeded(bb) * 7, 4 + seeded(bb) * 7);
          ctx.stroke();
        }
      }
      ctx.save(); ctx.globalAlpha = 0.88;
      if (wy < 760) drawFish(268, Math.max(wy + 200, 648), 1.1, '#fb923c', 1, now, 0.6);
      if (wy < 860) drawFish(812, Math.max(wy + 310, 768), 0.9, '#f472b6', -1, now, 2.4);
      if (wy < 700) drawFish(618, Math.max(wy + 158, 596), 0.75, '#facc15', 1, now, 4.2);
      if (wy < 820) drawTurtle(664, Math.max(wy + 440, 900), now);
      ctx.restore();
      // foam crest lines
      for (var line = 0; line < 3; line++) {
        if (wy + line * 26 >= H) continue;
        ctx.strokeStyle = ['rgba(240,255,250,.95)', 'rgba(204,255,247,.6)', 'rgba(165,242,234,.38)'][line];
        ctx.lineWidth = [5, 3, 2.4][line]; ctx.lineCap = 'round';
        ctx.beginPath();
        for (var point = 0; point <= W + 16; point += 16) {
          var yy = crest(point) + line * 26 + Math.sin(point / 150 + line) * line * 4;
          if (point === 0) ctx.moveTo(point, yy); else ctx.lineTo(point, yy);
        }
        ctx.stroke();
      }
      // foam blobs riding the crest
      ctx.fillStyle = 'rgba(255,255,255,.65)';
      for (var fb = 0; fb < 12; fb++) {
        var fxp = (fb * 97 + (reducedMotion.matches ? 0 : now / 26)) % (W + 80) - 40;
        ell(fxp, crest(fxp) - 2, 12 + seeded(fb) * 11, 5.5 + seeded(fb * 2) * 4); ctx.fill();
      }
      // whirlpool spiral
      if (now < whirlpoolUntil) {
        ctx.strokeStyle = 'rgba(227,255,251,.55)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        var turn = reducedMotion.matches ? 0 : now / 280;
        for (var spiral = 0; spiral < 4; spiral++) {
          ctx.beginPath();
          ctx.ellipse(540, Math.min(H - 260, wy + 300), 34 + spiral * 44, 13 + spiral * 17, 0,
            turn + spiral, turn + spiral + 4.2);
          ctx.stroke();
        }
        pill('🌀 WHIRLPOOL!', 540, Math.min(H - 410, wy + 176), '#0e7490', '#fff', 28);
      }
    }
    // harpoon wake after the Kraken leaves
    if (krakenWake && now - krakenWake.at < 1300) {
      var wake = (now - krakenWake.at) / 1300;
      ctx.strokeStyle = 'rgba(239,255,251,' + (1 - wake) * .85 + ')';
      ctx.lineWidth = 6;
      ell(540, Math.min(900, wy + 210), 55 + wake * 340, 18 + wake * 84); ctx.stroke();
      if (!reducedMotion.matches) {
        for (var spl = 0; spl < 10; spl++) {
          var spp = wake;
          ctx.fillStyle = 'rgba(186,230,253,' + (1 - spp) + ')';
          ell(540 + Math.cos(spl * 2.4) * (70 + spp * 260),
              Math.min(900, wy + 210) - Math.abs(Math.sin(spl * 2.4)) * (30 + spp * 90),
              7, 9);
          ctx.fill();
        }
      }
    }
    // buoys, pumps, boat, Kraken
    var drainIdx = 0;
    state.pumps.forEach(function (p) {
      if (p.kind === 'boat') return;
      drawDrainPump(p, drainIdx++, wy, now);
    });
    state.pumps.forEach(function (p) { if (p.kind === 'boat') drawPumpBoat(wy, now); });
    state.buoys.forEach(function (b, i) { drawBuoy(b, i, wy, now); });
    if (krakenActive()) drawKraken(wy, now);
    // foreground beach corners: palms, crab mascot, bucket + spade
    var palmPar = reducedMotion.matches ? 0 : Math.sin(now / 2600) * 14; // foreground parallax sway
    drawPalm(38 + palmPar, 1336, 1.18, 1, now, 0.8);
    drawPalm(1046 - palmPar, 1336, 1.18, -1, now, 3.1);
    ctx.save(); ctx.translate(922, 1288); ctx.scale(0.85, 0.85);
    ctx.fillStyle = 'rgba(90,55,20,.28)'; ell(0, 44, 62, 13); ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.moveTo(-42, -34); ctx.lineTo(42, -34); ctx.lineTo(32, 42); ctx.lineTo(-32, 42);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fca5a5'; rr(-46, -44, 92, 15, 7); ctx.fill();
    ctx.fillStyle = '#f7dda0'; ell(0, -42, 38, 11); ctx.fill();
    ell(-14, -52, 17, 12); ctx.fill(); ell(16, -50, 14, 10); ctx.fill();
    ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, -38, 40, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(38, -30); ctx.lineTo(72, -78); ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ell(78, -88, 17, 22, 0.6); ctx.fill();
    ctx.restore();
    // hand pump on its pier (caged when jailed)
    drawHandPump(540, 1136, isJailed(), now);
    drawCrab(188, 1254, 0.95, 'sailor', now, 1.2);
    // rain / storm streaks + lightning
    if (now < state.rainUntil || storming) {
      ctx.strokeStyle = 'rgba(191,230,253,.75)'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      for (var ri = 0; ri < 64; ri++) {
        var rx = (seeded(ri * 1.7) * (W + 200) + (reducedMotion.matches ? 0 : now / 9)) % (W + 200) - 100;
        var ry = (seeded(ri * 2.9) * H + (reducedMotion.matches ? 0 : now / 4.6)) % H;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 11, ry + 34); ctx.stroke();
      }
      if (storming && !reducedMotion.matches && (now / 1700) % 1 < 0.055) {
        ctx.fillStyle = 'rgba(254,249,195,.28)'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(742, 120); ctx.lineTo(668, 300); ctx.lineTo(724, 300); ctx.lineTo(646, 492);
        ctx.lineTo(792, 268); ctx.lineTo(730, 268); ctx.lineTo(800, 120);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3.5; ctx.stroke();
      }
    }
    // splash droplets (gravity) + floating litre text
    jparts = jparts.filter(function (p) { return now - p.at < p.life; });
    jparts.forEach(function (p) {
      var age = (now - p.at) / 1000, k = 1 - (now - p.at) / p.life;
      ctx.save(); ctx.globalAlpha = Math.max(0, k); ctx.fillStyle = p.color;
      ell(p.x + p.vx * age, p.y + p.vy * age + 430 * age * age, p.size * .55, p.size * .8); ctx.fill();
      ctx.restore();
    });
    floaters = floaters.filter(function (f) { return now - f.at < 1550; });
    floaters.forEach(function (f) {
      var age = (now - f.at) / 1550;
      var pop = age < 0.16 ? 0.6 + age / 0.16 * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      ctx.save(); ctx.translate(f.x, f.y - age * 112); ctx.scale(pop, pop);
      ctx.globalAlpha = age > 0.72 ? 1 - (age - 0.72) / 0.28 : 1;
      ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(8,47,73,.88)'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0); ctx.restore();
    });
    ctx.restore();
    // soft vignette
    var vg = ctx.createRadialGradient(540, 640, 430, 540, 640, 990);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, golden ? 'rgba(120,53,15,.24)' : 'rgba(4,40,66,.22)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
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
