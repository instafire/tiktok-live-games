/* Mya's Ice Cream Cart — original interactive-tycoon LIVE game.
   Mya the cat + a talking ice-cream cart in a plaza. Free actions are
   the currency: every share sells a scoop toward the next stage goal
   (Cart Corner -> Plaza Stall -> Ice Cream Shop -> Ice Cream Empire).
   A rose puts the sender's avatar in the queue; bigger gifts sell
   scoop bundles. Progress persists across sessions. No host needed:
   announcements + catchphrase run the loop unattended. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '119-myas-ice-cream-cart',
    // Stages: goal = cumulative scoops sold to advance to the next stage.
    stages: [
      { name: 'Cart Corner', goal: 250, next: 'Plaza Stall',
        sky: ['#bae6fd', '#fef3c7'], accent: '#ec4899', awning: '#f472b6' },
      { name: 'Plaza Stall', goal: 1000, next: 'Ice Cream Shop',
        sky: ['#a5f3fc', '#fef9c3'], accent: '#f59e0b', awning: '#fbbf24' },
      { name: 'Ice Cream Shop', goal: 3000, next: 'Ice Cream Empire',
        sky: ['#c4b5fd', '#fbcfe8'], accent: '#8b5cf6', awning: '#a78bfa' },
      { name: 'Ice Cream Empire', goal: 10000, next: null,
        sky: ['#7c3aed', '#f59e0b'], accent: '#facc15', awning: '#fde047' }
    ],
    flavours: ['strawberry', 'mango', 'chocolate', 'vanilla', 'mint',
      'pistachio', 'blueberry', 'lemon', 'coconut', 'caramel'],
    flavourEmoji: { strawberry: '🍓', mango: '🥭', chocolate: '🍫',
      vanilla: '🍦', mint: '🌿', pistachio: '💚', blueberry: '🫐',
      lemon: '🍋', coconut: '🥥', caramel: '🍮' },
    catchphrase: 'Shares cost nothing. The cart confirmed it.',
    // Event economy (scoops per action).
    scoopsPerShare: 1,
    scoopsPerFlavourComment: 1,
    scoopsSmallGift: 1,        // rose tier: avatar in queue + 1 scoop
    scoopsMediumGift: 10,
    scoopsLargeGift: 50,
    roseQueueMs: 60000,        // rose sender stays prominent this long
    queueCap: 7,               // customer avatars shown in the scene
    likeMilestone: 1000,       // party banner every N likes
    freezePerLike: 1,          // likes refill the freeze meter…
    freezeGoal: 200,           // …which melts 1/s; purely cosmetic pressure
    freezeMeltPerSec: 1,
    bannerRotateMs: 4000,
    partyMs: 4500,             // TEST-SHORTENED (real: 8000 celebration)
    alertMs: 2600,
    bubbleMs: 3200,
    commentCooldownMs: 1500,   // per viewer, flavour sales only
    rngSeed: 119,
    randomizeSeedOnLoad: false,
    saveIntervalMs: 10000,
    // Deep-upgrade systems (all editable).
    comboWindowMs: 10000,      // shares chain the Share Train inside this window
    comboBonuses: { 5: 5, 10: 15 }, // combo length -> bonus scoops
    goldenEvery: 100,          // every N scoops arms a Golden Scoop
    goldenBonus: 10,
    featuredRotateMs: 3600000, // Flavour of the Day rotates hourly + on level-up
    featuredMultiplier: 2,     // featured-flavour share/comment sales pay double
    followGoalStep: 50,        // follow-goal bar advances in steps of 50
    likeGoals: [1000, 5000, 10000, 25000, 50000, 100000],
    superGiftCoins: 5000,      // >= this = mega storm (large x2 scoops)
    scoopsSuperGift: 100,
    attractMs: 60000,          // idle attract mode after this long with no events
    commandCooldownMs: 10000,  // per viewer, per !command
    commandGlobalMs: 3000,     // global, per !command (spam guard)
    weatherEveryMs: 55000,     // ambient weather event cadence…
    weatherMs: 30000           // …lasting this long (cosmetic)
  };
  var FREE_LINES = [
    'or share the live — every share sells a scoop!',
    'or tap the screen to keep the ice cream frozen ❄️',
    'or follow Mya to join the Scoop Family!',
    'or comment your favourite flavour 🍓🥭🍫',
    'or comment !menu, !top or !goal 📋'
  ];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      scoops: 0, stageIndex: 0, levelUps: 0,
      likes: 0, likeMilestones: 0, freeze: SETTINGS.freezeGoal,
      queue: [],               // {name, photoUrl, roseUntil}
      roses: [],               // names, newest last
      board: {},               // name -> scoops credited
      viewers: {},
      bannerIdx: 0,
      partyUntil: 0, partyKind: null,
      lastEvent: null, lastFlavour: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalShares: 0, totalFollows: 0, totalGifts: 0,
      totalComments: 0, totalJoins: 0,
      combo: 0, comboBest: 0, comboExpiresAt: 0, lastShareAt: 0,
      goldenArmed: false, goldenNextAt: SETTINGS.goldenEvery,
      goldenWinner: null, goldenWins: 0, goldenCrownUntil: 0,
      featuredFlavour: SETTINGS.flavours[new Date().getHours() % SETTINGS.flavours.length],
      milestone100: 0, milestone500: 0, likeGoalIdx: 0, followGoal: SETTINGS.followGoalStep,
      prevRanks: {}, raceCalloutAt: 0,
      lastEventAt: Date.now(), attract: false, attractIdx: 0,
      sessionStartedAt: Date.now(), sessionScoops: 0,
      sharesBy: {}, biggestGift: null,
      weather: null, weatherUntil: 0, nextWeatherAt: Date.now() + SETTINGS.weatherEveryMs,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var top3 = TikLive.leaderboard(3);
  var progressBar = TikLive.progressBar('');
  var freezeBar = TikLive.progressBar('❄️ FREEZE METER — tap to keep it frozen!');
  var $ = function (id) { return document.getElementById(id); };
  $('ic-feed').appendChild(feed.root);
  $('ic-top3-board').appendChild(top3.root);
  // Pass-2 polish (presentation only).
  var shakeUntil = 0, shakeAmp = 0, canvasFloats = [];
  var shownHud = { scoops: null, likes: null, shares: null };
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(200, Math.min(832, x)), y: y,
      vy: -140, born: now(), life: 1600, color: color || '#fff', size: size || 48 });
    if (canvasFloats.length > 18) canvasFloats.shift();
  }
  function countUp(el, key, target) {
    if (shownHud[key] == null) shownHud[key] = target;
    var before = shownHud[key];
    shownHud[key] += (target - shownHud[key]) * 0.45;
    if (Math.abs(target - shownHud[key]) < 1) shownHud[key] = target;
    el.textContent = TikLive.fmtNum(Math.round(shownHud[key]));
    if (target > before) {
      el.style.transform = 'scale(1.18)';
      setTimeout(function () { el.style.transform = ''; }, 160);
    }
  }
  $('ic-progress').appendChild(progressBar.root);
  $('ic-freeze').appendChild(freezeBar.root);
  var canvas = $('ic-canvas');
  var ctx = canvas.getContext('2d');
  var PARAMS = new URLSearchParams(window.location.search);
  if (PARAMS.get('clean') === '1') document.body.classList.add('ic-clean');
  var attractMsOverride = parseInt(PARAMS.get('attract') || '', 10);
  var weatherOverride = PARAMS.get('weather'); // rain|petals|bubbles (testing/OBS)
  var ttsEnabled = false;

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function stage() { return SETTINGS.stages[state.stageIndex]; }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function randomFlavour() {
    return SETTINGS.flavours[Math.floor(rng() * SETTINGS.flavours.length)];
  }
  function announce(text) {
    $('ic-announce').textContent = text;
    if (ttsEnabled) speak(text);
  }
  function speak(text) {
    try {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(
        text.replace(/[🍦🌹🎉💗❄️⭐✨🚂🎁🏆👑📋🔁❤️]/g, ''));
      u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch (e) { /* TTS must never break the game */ }
  }
  var alertTimer = null;
  function alertPill(text) {
    var a = $('ic-alert');
    a.textContent = text;
    a.classList.remove('hidden');
    if (alertTimer) clearTimeout(alertTimer);
    alertTimer = setTimeout(function () { a.classList.add('hidden'); }, SETTINGS.alertMs);
  }
  var bubbleTimer = null;
  function bubble(text) {
    var b = $('ic-bubble');
    b.textContent = text;
    b.classList.remove('hidden');
    if (bubbleTimer) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(function () { b.classList.add('hidden'); }, SETTINGS.bubbleMs);
  }
  function fxBurst(emoji, n) {
    var fx = $('ic-fx');
    for (var i = 0; i < n; i++) {
      var s = TikLive.el('span', 'ic-fall', emoji);
      s.style.left = (4 + rng() * 90) + '%';
      s.style.animationDelay = (rng() * 0.7) + 's';
      fx.appendChild(s);
      (function (node) { setTimeout(function () { node.remove(); }, 3400); })(s);
    }
  }
  function hearts(n) {
    var fx = $('ic-fx');
    for (var i = 0; i < n; i++) {
      var s = TikLive.el('span', 'ic-heart', '💗');
      s.style.left = (10 + rng() * 80) + '%';
      s.style.bottom = (18 + rng() * 10) + '%';
      s.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(s);
      (function (node) { setTimeout(function () { node.remove(); }, 3400); })(s);
    }
  }
  function joinQueue(viewer, roseMs) {
    var existing = null;
    state.queue.forEach(function (q) { if (q.name === viewer.name) existing = q; });
    if (existing) {
      if (roseMs) existing.roseUntil = now() + roseMs;
      return existing;
    }
    var entry = { name: viewer.name, photoUrl: viewer.photoUrl || '',
      roseUntil: roseMs ? now() + roseMs : 0, bornAt: now(), hopUntil: 0 };
    state.queue.push(entry);
    // Rose senders are never bumped out; oldest non-rose leaves first.
    while (state.queue.length > SETTINGS.queueCap) {
      var idx = -1;
      for (var i = 0; i < state.queue.length; i++) {
        if (state.queue[i].roseUntil <= now()) { idx = i; break; }
      }
      state.queue.splice(idx === -1 ? 0 : idx, 1);
    }
    return entry;
  }
  function credit(name, scoops) {
    state.board[name] = (state.board[name] || 0) + scoops;
  }


  // ------------------------------------------------------------ deep systems
  // Share Train combo, Golden Scoop, Flavour of the Day, !commands,
  // milestones/goals, leaderboard race, attract mode, weather, particles,
  // session stats. All driven by engine events; ?sim=1 injects the same way.
  var particles = [];
  var PARTICLE_COLS = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80', '#c084fc', '#fb923c'];
  function spawnParticles(kind, x, y, n, col) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 260;
      particles.push({ kind: kind, x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'balloon' ? 130 : 190),
        t0: now(), life: kind === 'balloon' ? 4200 : 1900 + Math.random() * 900,
        col: col || PARTICLE_COLS[i % PARTICLE_COLS.length],
        size: 5 + Math.random() * 8, rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 9 });
    }
    if (particles.length > 420) particles.splice(0, particles.length - 420);
  }
  function confettiBurst(n) { spawnParticles('confetti', 516, 430, n || 46); }
  function petalBurst(x, y) { spawnParticles('petal', x || 516, y || 640, 30, '#f472b6'); }
  function heartBurst(x, y) { spawnParticles('heart', x || 400, y || 600, 16, '#f43f5e'); }
  function balloonDrop() {
    for (var i = 0; i < 9; i++) {
      particles.push({ kind: 'balloon', x: 90 + i * 108 + Math.random() * 40,
        y: -60 - Math.random() * 160, vx: (Math.random() - 0.5) * 36,
        vy: 95 + Math.random() * 60, t0: now(), life: 5200,
        col: PARTICLE_COLS[i % PARTICLE_COLS.length], size: 30, rot: 0, vr: 0 });
    }
  }
  function fireworks(n) {
    for (var b = 0; b < (n || 3); b++) {
      spawnParticles('spark', 180 + b * 330 + Math.random() * 120,
        190 + Math.random() * 170, 42, PARTICLE_COLS[b % PARTICLE_COLS.length]);
    }
  }
  function drawParticles(t) {
    particles = particles.filter(function (pt) { return t - pt.t0 < pt.life; });
    particles.forEach(function (pt) {
      var age = (t - pt.t0) / 1000, f = (t - pt.t0) / pt.life;
      var x = pt.x + pt.vx * age, y, grav = pt.kind === 'balloon' ? -14 : 330;
      y = pt.y + pt.vy * age + 0.5 * grav * age * age;
      if (pt.kind === 'balloon') y = pt.y + pt.vy * age + Math.sin(age * 2.2 + pt.x) * 14;
      ctx.globalAlpha = Math.max(0, 1 - f * f);
      ctx.fillStyle = pt.col;
      if (pt.kind === 'confetti' || pt.kind === 'petal') {
        ctx.save(); ctx.translate(x, y); ctx.rotate(pt.rot + pt.vr * age);
        if (pt.kind === 'petal') ell(0, 0, pt.size, pt.size * 0.55);
        else ctx.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
        ctx.restore();
      } else if (pt.kind === 'heart') {
        ctx.font = (pt.size * 2.4) + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('💗', x, y);
      } else if (pt.kind === 'balloon') {
        ell(x, y, 27, 34);
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ell(x - 9, y - 12, 8, 12);
        ctx.strokeStyle = 'rgba(71,85,105,.8)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(x, y + 34);
        ctx.quadraticCurveTo(x + Math.sin(age * 3) * 12, y + 66, x, y + 96); ctx.stroke();
      } else { // spark
        ell(x, y, 4.2, 4.2);
        ctx.globalAlpha *= 0.45; ell(x, y, 9, 9);
      }
    });
    ctx.globalAlpha = 1;
  }
  function drawWeather(t) {
    var kind = weatherOverride || (t < state.weatherUntil ? state.weather : null);
    if (!kind) return;
    if (kind === 'rain') {
      ctx.strokeStyle = 'rgba(125,211,252,.75)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      for (var i = 0; i < 90; i++) {
        var rx = (i * 137 + t * 0.55) % 1080 - 24;
        var ry = (i * 211 + t * 0.95) % 1010 - 20;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 9, ry + 34); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(56,189,248,.14)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    } else if (kind === 'petals' || kind === 'bubbles') {
      for (var j = 0; j < 42; j++) {
        var px = (j * 173 + Math.sin(t / 900 + j * 2.1) * 46 + t / 46) % 1080 - 24;
        var py = ((j * 149 + t / 34) % 1020) - 20;
        if (kind === 'petals') {
          ctx.save(); ctx.translate(px, py); ctx.rotate(t / 700 + j);
          ctx.fillStyle = j % 2 ? 'rgba(244,114,182,.85)' : 'rgba(251,207,232,.9)';
          ell(0, 0, 11, 6); ctx.restore();
        } else {
          ctx.strokeStyle = 'rgba(186,230,253,.9)'; ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.arc(px, canvas.height - py, 9 + (j % 4) * 4, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,.75)';
          ell(px - 4, canvas.height - py - 5, 3, 3);
        }
      }
    }
  }
  function isRaining() {
    return (weatherOverride || (now() < state.weatherUntil ? state.weather : null)) === 'rain';
  }

  // ---- Share Train combo
  function onShareCombo(viewer) {
    var t = now();
    if (state.combo > 0 && t - state.lastShareAt <= SETTINGS.comboWindowMs) state.combo++;
    else state.combo = 1;
    state.lastShareAt = t;
    state.comboExpiresAt = t + SETTINGS.comboWindowMs;
    state.comboBest = Math.max(state.comboBest, state.combo);
    TikLive.audio.beep(560 + state.combo * 70, 130); // rising arpeggio
    var bonus = SETTINGS.comboBonuses[state.combo];
    if (bonus) {
      state.scoops += bonus; state.sessionScoops += bonus;
      credit(viewer.name, bonus);
      confettiBurst(60);
      bubble('🚂 SHARE TRAIN x' + state.combo + '! +' + bonus + ' bonus scoops!');
      feed.push({ viewer: rememberViewer(viewer),
        text: '🚂 Share Train x' + state.combo + ' — @' + viewer.name + ' +' + bonus + ' bonus' });
      TikLive.audio.fanfare();
      afterSaleSystems(viewer, bonus, state.lastFlavour);
      checkLevelUp();
    }
    renderCombo();
  }
  function renderCombo() {
    var el = $('ic-combo');
    if (state.combo >= 2 && now() < state.comboExpiresAt) {
      el.classList.remove('hidden', 'breaking');
      $('ic-combo-title').textContent = '🚂 SHARE TRAIN x' + state.combo;
      var next = state.combo < 5 ? 'x5 = +5 bonus scoops!'
        : state.combo < 10 ? 'x10 = +15 bonus scoops!' : 'maximum train energy!';
      $('ic-combo-sub').textContent = next + ' Keep sharing!';
      $('ic-combo-fill').style.width =
        Math.max(0, (state.comboExpiresAt - now()) / SETTINGS.comboWindowMs * 100) + '%';
    } else if (state.combo < 2) {
      el.classList.add('hidden');
    }
  }
  function breakCombo() {
    var el = $('ic-combo');
    el.classList.add('breaking');
    $('ic-combo-title').textContent = '🚂 Train stopped at x' + state.combo;
    $('ic-combo-sub').textContent = 'Share to start a new train!';
    $('ic-combo-fill').style.width = '0%';
    announce('🚂 The Share Train stopped at x' + state.combo + ' — share the live to restart it!');
    state.combo = 0;
    setTimeout(function () { el.classList.add('hidden'); el.classList.remove('breaking'); }, 2600);
  }

  // ---- Golden Scoop + milestones (called after every sale/bonus)
  function afterSaleSystems(viewer, count, flavour) {
    var m100 = Math.floor(state.scoops / 100);
    if (m100 > state.milestone100) {
      state.milestone100 = m100;
      confettiBurst(38);
      bubble('🎉 ' + TikLive.fmtNum(m100 * 100) + ' scoops sold!');
      feed.push({ viewer: rememberViewer(viewer),
        text: '🎉 ' + TikLive.fmtNum(m100 * 100) + ' scoops milestone!' });
    }
    var m500 = Math.floor(state.scoops / 500);
    if (m500 > state.milestone500) {
      state.milestone500 = m500;
      showParty('🎉 ' + TikLive.fmtNum(m500 * 500) + ' SCOOPS!',
        'Half a thousand scoops — the plaza is buzzing! 🍦');
      fireworks(3);
      feed.push({ viewer: rememberViewer(viewer),
        text: '🎉🎉 ' + TikLive.fmtNum(m500 * 500) + ' scoops milestone!' });
    }
    if (!state.goldenArmed && state.scoops >= state.goldenNextAt) {
      state.goldenArmed = true;
      state.goldenNextAt += SETTINGS.goldenEvery;
      announce('✨ GOLDEN SCOOP is live! Next share or flavour comment wins +' +
        SETTINGS.goldenBonus + ' bonus scoops! ✨');
      bubble('✨ Golden Scoop! Who grabs it?');
      TikLive.audio.fanfare();
    }
    renderGolden();
  }
  function renderGolden() {
    var el = $('ic-golden');
    if (state.goldenArmed) {
      el.textContent = '✨ GOLDEN SCOOP is live — next share or flavour comment wins +' +
        SETTINGS.goldenBonus + '! ✨';
      el.classList.remove('hidden');
    } else if (state.goldenWinner && now() < state.goldenCrownUntil) {
      el.textContent = '👑 @' + state.goldenWinner + ' won the Golden Scoop! +' +
        SETTINGS.goldenBonus + ' scoops ✨';
      el.classList.remove('hidden');
    } else el.classList.add('hidden');
  }
  function tryGoldenWin(viewer) {
    if (!state.goldenArmed) return false;
    state.goldenArmed = false;
    state.goldenWinner = viewer.name;
    state.goldenWins++;
    state.goldenCrownUntil = now() + 30000;
    state.scoops += SETTINGS.goldenBonus;
    state.sessionScoops += SETTINGS.goldenBonus;
    credit(viewer.name, SETTINGS.goldenBonus);
    joinQueue(viewer, SETTINGS.roseQueueMs); // crowned + prominent
    confettiBurst(70); fireworks(2);
    bubble('👑 @' + viewer.name + ' grabbed the Golden Scoop!');
    feed.push({ viewer: rememberViewer(viewer),
      text: '👑 @' + viewer.name + ' won the Golden Scoop +' + SETTINGS.goldenBonus });
    TikLive.audio.fanfare();
    afterSaleSystems(viewer, SETTINGS.goldenBonus, 'caramel');
    checkLevelUp();
    renderGolden();
    return true;
  }

  // ---- Flavour of the Day
  function rotateFeatured(reason) {
    var idx = SETTINGS.flavours.indexOf(state.featuredFlavour);
    state.featuredFlavour = SETTINGS.flavours[(idx + 1) % SETTINGS.flavours.length];
    announce('⭐ New Flavour of the Day: ' + state.featuredFlavour + ' ' +
      (SETTINGS.flavourEmoji[state.featuredFlavour] || '') +
      ' — featured sales pay ' + SETTINGS.featuredMultiplier + ' scoops!');
    render();
  }
  function featuredCount(flavour, base) {
    return flavour === state.featuredFlavour ? base * SETTINGS.featuredMultiplier : base;
  }

  // ---- !commands
  var commandTimer = null;
  function showCommand(text) {
    var el = $('ic-command');
    el.textContent = text;
    el.classList.remove('hidden');
    if (commandTimer) clearTimeout(commandTimer);
    commandTimer = setTimeout(function () { el.classList.add('hidden'); }, 3800);
  }
  function handleCommand(viewer, cmd) {
    if (!state.cooldowns.check('cmd:' + cmd + ':' + viewer.name, SETTINGS.commandCooldownMs)) return true;
    if (!state.cooldowns.check('cmd-global:' + cmd, SETTINGS.commandGlobalMs)) return true;
    var s = stage();
    if (cmd === '!menu') {
      showCommand('🍦 MENU 🍦\n' + SETTINGS.flavours.map(function (f) {
        return (SETTINGS.flavourEmoji[f] || '') + ' ' + f +
          (f === state.featuredFlavour ? ' ⭐x' + SETTINGS.featuredMultiplier : '');
      }).join('  ·  ') + '\nComment a flavour to buy a scoop!');
    } else if (cmd === '!top') {
      var rows = boardRows().slice(0, 3);
      $('ic-top3').classList.remove('flash'); void $('ic-top3').offsetWidth;
      $('ic-top3').classList.add('flash');
      showCommand('🏆 TOP SCOOPERS 🏆\n' + (rows.length
        ? rows.map(function (r, i) { return (i + 1) + '. @' + r.name + ' — ' + TikLive.fmtNum(r.value); }).join('\n')
        : 'No scoops yet — share to get on the board!'));
    } else if (cmd === '!goal') {
      showCommand('🎯 LEVEL ' + (state.stageIndex + 1) + ': ' + s.name + '\n' +
        TikLive.fmtNum(state.scoops) + ' / ' + TikLive.fmtNum(s.goal) + ' scoops' +
        (s.next ? '\n' + TikLive.fmtNum(Math.max(0, s.goal - state.scoops)) +
          ' to go until ' + s.next + '!' : '\nEmpire reached — keep scooping! 👑'));
    } else return false;
    bubble('📋 @' + viewer.name + ' asked ' + cmd);
    TikLive.audio.pop();
    return true;
  }
  function boardRows() {
    return Object.keys(state.board).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl, value: state.board[name] };
    }).sort(function (a, b) { return b.value - a.value; });
  }

  // ---- attract mode + session stats
  var ATTRACT_LINES = [
    '🔁 SHARE the live — every share sells a scoop!',
    '💗 FOLLOW Mya to join the Scoop Family!',
    '❄️ TAP the screen to keep the ice cream frozen!',
    '🍓 COMMENT your favourite flavour!',
    '🌹 Send a ROSE to appear in the live!',
    '📋 Comment !menu, !top or !goal!'
  ];
  function attractThreshold() {
    return attractMsOverride > 0 ? attractMsOverride : SETTINGS.attractMs;
  }
  function exitAttract() {
    if (!state.attract) return;
    state.attract = false;
    $('ic-attract').classList.add('hidden');
  }
  function sessionText() {
    var secs = Math.max(0, Math.floor((now() - state.sessionStartedAt) / 1000));
    var mm = Math.floor(secs / 60), ss = ('0' + (secs % 60)).slice(-2);
    var perMin = secs > 4 ? (state.sessionScoops / (secs / 60)) : 0;
    var topSharer = Object.keys(state.sharesBy).sort(function (a, b) {
      return state.sharesBy[b] - state.sharesBy[a];
    })[0];
    return '⏱ ' + mm + ':' + ss + ' · 🍦 ' + perMin.toFixed(1) + '/min' +
      ' · 🔁 ' + (topSharer ? '@' + topSharer + ' (' + state.sharesBy[topSharer] + ')' : '—') +
      ' · 🎁 ' + (state.biggestGift
        ? '@' + state.biggestGift.name + ' ' + TikLive.fmtNum(state.biggestGift.coins) : '—') +
      ' · 🚂 best x' + Math.max(1, state.comboBest);
  }
  // Any engine event wakes the game out of attract mode.
  TikLive.on('*', function () {
    state.lastEventAt = now();
    exitAttract();
  });

  // ------------------------------------------------------------ core sale
  function sellScoops(viewer, count, flavour, sourceLabel) {
    state.scoops += count;
    state.sessionScoops += count;
    state.lastFlavour = flavour;
    credit(viewer.name, count);
    joinQueue(viewer, 0);
    var emoji = SETTINGS.flavourEmoji[flavour] || '🍦';
    alertPill('@' + viewer.name + ' bought ' + count + ' scoop' +
      (count > 1 ? 's' : '') + ' — ' + sourceLabel + ' · ' + flavour + ' ' + emoji);
    bubble(emoji + ' One ' + flavour + ' for @' + viewer.name + '!');
    feed.push({ viewer: rememberViewer(viewer),
      text: '@' + viewer.name + ' +' + count + ' ' + flavour + ' ' + emoji });
    TikLive.audio.chaChing();
    canvasFloat('+' + count + ' 🍦', 516 + (Math.random() - 0.5) * 300, 560,
      count >= 10 ? '#fde047' : '#fff', count >= 10 ? 68 : 48);
    if (count >= 10) addShake(7, 400);
    onSaleFx(viewer, count, flavour);
    var ap=$('ic-alert'); ap.style.borderColor=FLAVOUR_COL[flavour]||'#fff'; ap.style.boxShadow='0 8px 24px '+(FLAVOUR_COL[flavour]||'#dc2626');
    state.queue.forEach(function (q) { if (q.name === viewer.name) q.hopUntil = now() + 1400; });
    afterSaleSystems(viewer, count, flavour);
    checkLevelUp();
    render();
    save();
  }
  function checkLevelUp() {
    while (state.stageIndex < SETTINGS.stages.length - 1 &&
           state.scoops >= stage().goal) {
      state.stageIndex++;
      state.levelUps++;
      var s = stage();
      showParty('🎉 LEVEL ' + (state.stageIndex + 1) + ': ' +
        s.name.toUpperCase() + '!',
        'Mya grew! Welcome to the ' + s.name + ' 🍦' +
        (s.next ? ' Next goal: ' + TikLive.fmtNum(s.goal) + ' scoops.' : ''));
      announce('🎉 LEVEL UP! Mya reached the ' + s.name + '!');
      TikLive.audio.fanfare();
      var fi = SETTINGS.flavours.indexOf(state.featuredFlavour);
      state.featuredFlavour = SETTINGS.flavours[(fi + 1) % SETTINGS.flavours.length];
      fxBurst('🍦', 16);
      fxBurst('🎉', 10);
    }
  }
  function showParty(title, sub) {
    setMood('excited', SETTINGS.partyMs); cartTalkUntil=now()+SETTINGS.partyMs; waveUntil=now()+SETTINGS.partyMs;
    $('ic-party-title').textContent = title;
    $('ic-party-sub').textContent = sub;
    $('ic-party').classList.remove('hidden');
    addShake(9, 500);
    canvasFloat('🎉', 516, 300, '#fde047', 90);
    state.partyUntil = now() + SETTINGS.partyMs;
  }

  // ------------------------------------------------------------ events
  TikLive.on('share', function (ev) {
    state.totalShares++;
    state.sharesBy[ev.viewer.name] = (state.sharesBy[ev.viewer.name] || 0) + 1;
    state.lastEvent = 'share:' + ev.viewer.name;
    var flavour = randomFlavour();
    var count = featuredCount(flavour, SETTINGS.scoopsPerShare);
    sellScoops(ev.viewer, count, flavour, 'shared the live');
    onShareCombo(ev.viewer);
    var wonGolden = tryGoldenWin(ev.viewer);
    announce('@' + ev.viewer.name + ' shared the live and got ' +
      (count > 1 ? count + ' ' + flavour + ' scoops (⭐ featured x' +
        SETTINGS.featuredMultiplier + ')!' : 'a ' + flavour + ' scoop!') +
      (state.combo >= 2 ? ' 🚂 Train x' + state.combo + '!' : '') +
      (wonGolden ? ' 👑 GOLDEN SCOOP WINNER!' : '') +
      ' Thanks! ' + SETTINGS.catchphrase);
    render();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    state.lastEvent = 'follow:' + ev.viewer.name;
    joinQueue(ev.viewer, 0);
    bubble('💗 Welcome, @' + ev.viewer.name + '!');
    announce('@' + ev.viewer.name + ' followed Mya! Welcome to the Scoop Family! ' +
      SETTINGS.catchphrase);
    feed.push({ viewer: rememberViewer(ev.viewer),
      text: '@' + ev.viewer.name + ' joined the Scoop Family 💗' });
    TikLive.audio.pop();
    hearts(4);
    heartBurst(300, 620);
    if (state.totalFollows >= state.followGoal) {
      var reached = state.followGoal;
      state.followGoal += SETTINGS.followGoalStep;
      showParty('💗 ' + TikLive.fmtNum(reached) + ' FOLLOWERS!',
        'The Scoop Family keeps growing! Next goal: ' +
        TikLive.fmtNum(state.followGoal) + ' followers.');
      confettiBurst(56);
      TikLive.audio.fanfare();
    }
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    state.lastEvent = 'join:' + ev.viewer.name;
    joinQueue(ev.viewer, 0);
    render();
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likes += batch;
    state.freeze = Math.min(SETTINGS.freezeGoal,
      state.freeze + batch * SETTINGS.freezePerLike);
    state.likeMilestones = Math.floor(state.likes / SETTINGS.likeMilestone);
    while (state.likeGoalIdx < SETTINGS.likeGoals.length &&
           state.likes >= SETTINGS.likeGoals[state.likeGoalIdx]) {
      var goal = SETTINGS.likeGoals[state.likeGoalIdx];
      state.likeGoalIdx++;
      showParty('🎉 ' + TikLive.fmtNum(goal) + ' LIKES: PARTY IN THE PLAZA!',
        'The cart is dancing. Keep tapping to keep it frozen! ❄️');
      announce('🎉 ' + TikLive.fmtNum(state.likes) + ' likes — party in the plaza!');
      TikLive.audio.fanfare();
      fxBurst('💗', 14);
      heartBurst(516, 560);
    }
    render();
  });
  TikLive.on('like', function (ev) {
    state.lastEvent = 'like:' + ev.viewer.name;
    likeMeter.add(ev.count);
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    state.lastEvent = 'comment:' + ev.viewer.name;
    var text = (ev.text || '').toLowerCase().trim();
    if (text.charAt(0) === '!' && handleCommand(ev.viewer, text.split(' ')[0])) {
      joinQueue(ev.viewer, 0);
      render();
      return;
    }
    var flavour = null;
    SETTINGS.flavours.forEach(function (f) {
      if (!flavour && text.indexOf(f) !== -1) flavour = f;
    });
    if (flavour && state.cooldowns.check('flavour:' + ev.viewer.name,
        SETTINGS.commentCooldownMs)) {
      var count = featuredCount(flavour, SETTINGS.scoopsPerFlavourComment);
      sellScoops(ev.viewer, count, flavour, 'commented the flavour');
      var wonGolden = tryGoldenWin(ev.viewer);
      announce('@' + ev.viewer.name + ' called ' + flavour + ' — ' +
        (count > 1 ? count + ' scoops served (⭐ featured x' +
          SETTINGS.featuredMultiplier + ')!' : 'scoop served!') +
        (wonGolden ? ' 👑 GOLDEN SCOOP WINNER!' : '') +
        ' ' + SETTINGS.catchphrase);
      render();
    } else {
      joinQueue(ev.viewer, 0);
      render();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.lastEvent = 'gift:' + ev.tier + ':' + ev.viewer.name;
    if (!state.biggestGift || ev.coins > state.biggestGift.coins) {
      state.biggestGift = { name: ev.viewer.name, coins: ev.coins };
    }
    var flavour = randomFlavour();
    var isSuper = ev.coins >= SETTINGS.superGiftCoins;
    if (ev.tier === 'small') {
      // Rose tier: sender appears in the live, prominent in the queue.
      joinQueue(ev.viewer, SETTINGS.roseQueueMs);
      state.roses.push(ev.viewer.name);
      if (state.roses.length > 8) state.roses.shift();
      sellScoops(ev.viewer, SETTINGS.scoopsSmallGift, flavour, 'sent a Rose 🌹');
      announce('🌹 @' + ev.viewer.name + ' sent a Rose and is IN the live with Mya!');
      bubble('🌹 @' + ev.viewer.name + ', you made it into the plaza!');
      hearts(6);
      var spot = queueSpot(ev.viewer.name);
      petalBurst(spot.x, 680);
    } else if (ev.tier === 'medium') {
      sellScoops(ev.viewer, SETTINGS.scoopsMediumGift, flavour, 'sent a gift 🎁');
      announce('🎁 @' + ev.viewer.name + ' bought ' + SETTINGS.scoopsMediumGift +
        ' scoops for the plaza! ' + SETTINGS.catchphrase);
      fxBurst('🍦', 8);
      balloonDrop();
      TikLive.audio.fanfare();
    } else {
      var giftScoops = isSuper ? SETTINGS.scoopsSuperGift : SETTINGS.scoopsLargeGift;
      sellScoops(ev.viewer, giftScoops, flavour,
        isSuper ? 'sent a MEGA gift 🎁🎁' : 'sent a BIG gift 🎁');
      announce('🎁🎁 @' + ev.viewer.name + ' bought ' + giftScoops +
        ' scoops! The cart is spinning!');
      showParty(isSuper ? '🎁🎁 MEGA SCOOP STORM!' : '🎁 SCOOP STORM!',
        '@' + ev.viewer.name + ' bought ' + giftScoops +
        ' scoops for everyone! 🍦');
      setMood('hearts', 3200);
      sparkleUntil = now() + 4200;
      TikLive.audio.fanfare();
      fxBurst('🍦', isSuper ? 26 : 18);
      fireworks(isSuper ? 5 : 3);
      confettiBurst(isSuper ? 80 : 50);
    }
    render();
  });

  // ------------------------------------------------------------ render
  function render() {
    var s = stage();
    document.getElementById('stage').className = 'stage-' + (state.stageIndex + 1);
    $('ic-level').textContent = 'LEVEL ' + (state.stageIndex + 1) + ': ' +
      s.name.toUpperCase();
    var prevGoal = state.stageIndex > 0
      ? SETTINGS.stages[state.stageIndex - 1].goal : 0;
    progressBar.set(state.scoops - prevGoal, s.goal - prevGoal);
    progressBar.setValueText(TikLive.fmtNum(state.scoops) + ' / ' +
      TikLive.fmtNum(s.goal) + ' scoops');
    $('ic-goal-line').textContent = s.next
      ? TikLive.fmtNum(Math.max(0, s.goal - state.scoops)) +
        ' scoops to go until: ' + s.next
      : '👑 Ice Cream Empire reached — keep scooping, the plaza is yours!';
    countUp($('ic-scoops'), 'scoops', state.scoops);
    countUp($('ic-likes'), 'likes', state.likes);
    countUp($('ic-shares'), 'shares', state.totalShares);
    var toGo = s.goal - state.scoops;
    $('ic-goal-line').classList.toggle('ic-near-level',
      !!s.next && toGo > 0 && toGo <= 50);
    if (s.next && toGo > 0 && toGo <= 50)
      $('ic-goal-line').textContent = '🔥 ONLY ' + TikLive.fmtNum(toGo) +
        ' scoops until: ' + s.next + '!';
    freezeBar.set(state.freeze, SETTINGS.freezeGoal);
    $('ic-featured').textContent = '⭐ ' + state.featuredFlavour +
      ' ' + (SETTINGS.flavourEmoji[state.featuredFlavour] || '') +
      ' = ' + SETTINGS.featuredMultiplier + ' scoops!';
    var followPrev = state.followGoal - SETTINGS.followGoalStep;
    $('ic-follow-fill').style.width = Math.min(100,
      (state.totalFollows - followPrev) / SETTINGS.followGoalStep * 100) + '%';
    $('ic-follow-num').textContent = TikLive.fmtNum(state.totalFollows) + '/' +
      TikLive.fmtNum(state.followGoal);
    var likeGoal = SETTINGS.likeGoals[Math.min(state.likeGoalIdx, SETTINGS.likeGoals.length - 1)];
    var likePrev = state.likeGoalIdx > 0 ? SETTINGS.likeGoals[state.likeGoalIdx - 1] : 0;
    $('ic-like-fill').style.width = Math.min(100,
      (state.likes - likePrev) / Math.max(1, likeGoal - likePrev) * 100) + '%';
    $('ic-like-num').textContent = TikLive.fmtNum(state.likes) + '/' + TikLive.fmtNum(likeGoal);
    var rows = boardRows();
    top3.render(rows);
    // leaderboard race: rank-change arrows + flash, close-race callout
    var rowEls = $('ic-top3-board').querySelectorAll('.tl-lb-row');
    rows.slice(0, 3).forEach(function (r, i) {
      var prev = state.prevRanks[r.name];
      if (prev !== undefined && prev > i && rowEls[i]) {
        rowEls[i].classList.add('rankup');
        var arrow = TikLive.el('span', 'ic-arrow', '▲' + (prev - i));
        rowEls[i].appendChild(arrow);
      }
    });
    state.prevRanks = {};
    rows.forEach(function (r, i) { state.prevRanks[r.name] = i; });
    var race = $('ic-race');
    if (rows.length >= 2 && rows[1].value > 0 && rows[0].value - rows[1].value <= 5) {
      var gap = rows[0].value - rows[1].value;
      race.textContent = gap === 0
        ? '🔥 Tied at the top! @' + rows[1].name + ' = @' + rows[0].name + '!'
        : '🔥 Close race! @' + rows[1].name + ' is ' + gap + ' behind @' + rows[0].name + '!';
      race.classList.remove('hidden');
      if (now() - state.raceCalloutAt > 30000) {
        state.raceCalloutAt = now();
        bubble('🔥 @' + rows[1].name + ' is closing on @' + rows[0].name + '!');
      }
    } else race.classList.add('hidden');
    $('ic-session-text').textContent = sessionText();
    renderCombo();
    renderGolden();
    var q = $('ic-queue');
    q.innerHTML = '';
    state.queue.forEach(function (entry) {
      var isRose = entry.roseUntil > now();
      var c = TikLive.el('div', 'ic-customer' + (isRose ? ' rose' : ''));
      c.innerHTML = TikLive.avatarHTML(entry, isRose ? 92 : 72) +
        '<span class="ic-customer-name">' + (isRose ? '🌹 ' : '') +
        TikLive.escapeHtml(entry.name) + '</span>';
      q.appendChild(c);
    });
    var roses = $('ic-roses');
    roses.innerHTML = state.roses.length
      ? state.roses.slice().reverse().map(function (n) {
          return '<div class="ic-rose-row">🌹 @' + TikLive.escapeHtml(n) + '</div>';
        }).join('')
      : '<div class="ic-rose-row">Send a Rose to appear here!</div>';
  }

  // ------------------------------------------------------------ canvas art
  // Presentation only. Visual randomness uses name hashes / time, never
  // state.rngState, so flavour sequences and mechanics are untouched.
  var FLAVOUR_COL = { strawberry: '#f472b6', mango: '#fbbf24',
    chocolate: '#92400e', vanilla: '#fef3c7', mint: '#6ee7b7',
    pistachio: '#a3e635', blueberry: '#818cf8', lemon: '#fde047',
    coconut: '#f8fafc', caramel: '#d97706' };
  var mood = { kind: 'idle', until: 0 };       // idle | happy | excited
  var cartTalkUntil = 0, waveUntil = 0, lastSaleAt = 0, sparkleUntil = 0;
  var arcs = [];                                // serving scoop flights
  var sparkles = [];
  for (var sp = 0; sp < 26; sp++) sparkles.push({
    x: (sp * 173) % 1032, y: (sp * 97) % 700, r: 2 + (sp % 3),
    ph: sp * 1.7, heart: sp % 5 === 0 });
  function setMood(kind, ms) { mood.kind = kind; mood.until = now() + ms; }
  function hashName(n) {
    var h = 2166136261;
    for (var i = 0; i < n.length; i++) { h ^= n.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967296;
  }
  function shade(hex, f) { // f<1 darker, >1 lighter
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
    var b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function ell(x, y, rx, ry) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }
  function shadow(x, y, rx) {
    ctx.fillStyle = 'rgba(120,53,15,.28)'; ell(x, y, rx, rx * 0.22);
  }
  function blink(t, off) { return ((t + off) % 3400) < 130; }

  function draw() {
    var s = stage(), t = now();
    var W = canvas.width, H = canvas.height;
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 480);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    var night = state.stageIndex >= 3;
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, s.sky[0]); grad.addColorStop(0.62, s.sky[1]);
    grad.addColorStop(1, shade(s.sky[1].length === 7 ? s.sky[1] : '#fef3c7', 0.92));
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    drawSky(t, night);
    drawParallaxBack(t, night);
    ctx.save(); // mid layer drifts against the back layer
    ctx.translate(Math.sin(t / 9000) * 7, 0);
    drawHouses(s, night);
    ctx.restore();
    drawGround(s);
    drawStageDressing(s, t);
    drawSparkles(t);
    drawCart(s, t);
    drawMya(t);
    drawCustomers(t);
    drawArcs(t);
    drawWeather(t);
    drawParticles(t);
    drawForeground(t);
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 130 * age * age;
      var pop = age < 0.14 ? 0.5 + (age / 0.14) * 0.65 : 1.15 - Math.min(0.15, (age - 0.14) * 0.24);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy); ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(131,24,67,.92)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  function drawParallaxBack(t, night) {
    // far hills + distant rooftops, slowest layer
    var off = Math.sin(t / 14000) * 16;
    ctx.fillStyle = night ? 'rgba(76,29,149,.55)' : 'rgba(125,211,252,.5)';
    ctx.beginPath();
    ctx.moveTo(-40, 578);
    for (var i = 0; i <= 6; i++) {
      ctx.quadraticCurveTo(off + i * 190 - 60, 400 + (i % 2) * 70, off + i * 190 + 40, 578);
    }
    ctx.lineTo(1080, 578); ctx.closePath(); ctx.fill();
    ctx.fillStyle = night ? 'rgba(49,46,129,.6)' : 'rgba(165,243,252,.65)';
    for (var h = 0; h < 7; h++) {
      var hx = ((h * 167 + off * 1.6) % 1180) - 70, hh = 90 + (h % 3) * 34;
      ctx.fillRect(hx, 578 - hh, 86, hh);
      ctx.beginPath();
      ctx.moveTo(hx - 8, 578 - hh); ctx.lineTo(hx + 43, 578 - hh - 42);
      ctx.lineTo(hx + 94, 578 - hh); ctx.closePath(); ctx.fill();
      if (night) { ctx.fillStyle = 'rgba(253,230,138,.9)'; ctx.fillRect(hx + 30, 578 - hh + 26, 14, 18);
        ctx.fillStyle = 'rgba(49,46,129,.6)'; }
    }
  }
  function drawForeground(t) {
    // bunting swags + flower clusters framing the scene corners
    var cols = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80', '#c084fc'];
    [[0, 1], [1032, -1]].forEach(function (corner, ci) {
      var x0 = corner[0], dir = corner[1];
      ctx.strokeStyle = 'rgba(120,53,15,.65)'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(x0, 6);
      ctx.quadraticCurveTo(x0 + dir * 190, 96, x0 + dir * 360, 26); ctx.stroke();
      for (var i = 0; i < 6; i++) {
        var f = (i + 0.5) / 6;
        var fx = x0 + dir * 360 * f;
        var fy = 6 + Math.sin(f * Math.PI) * 58 + Math.sin(t / 650 + i + ci * 3) * 3;
        ctx.fillStyle = cols[(i + ci * 2) % 5];
        ctx.beginPath();
        ctx.moveTo(fx - 17, fy); ctx.lineTo(fx + 17, fy); ctx.lineTo(fx, fy + 36);
        ctx.closePath(); ctx.fill();
      }
      // flower cluster bottom corner
      var bx = ci === 0 ? 34 : 998;
      ctx.fillStyle = '#15803d'; ell(bx, 962, 86, 40); ell(bx + (ci ? -52 : 52), 972, 60, 30);
      for (var fl = 0; fl < 9; fl++) {
        var fxp = bx + (ci ? -1 : 1) * (fl * 17 % 120) + Math.sin(t / 800 + fl) * 2;
        var fyp = 940 + (fl * 23 % 34);
        ctx.fillStyle = cols[fl % 5]; ell(fxp, fyp, 9, 9);
        ctx.fillStyle = '#fef08a'; ell(fxp, fyp, 3.4, 3.4);
      }
    });
  }
  function drawSky(t, night) {
    // sun / moon with glow
    var sunByStage = [[150, 128], [430, 86], [848, 300], [856, 128]];
    var drift = Math.min(110, (now() - state.sessionStartedAt) / 60000 * 3);
    var sx = sunByStage[state.stageIndex][0] + (night ? 0 : drift);
    var sy = sunByStage[state.stageIndex][1] + (state.stageIndex === 2 ? drift * 0.35 : 0);
    var glow = ctx.createRadialGradient(sx, sy, 10, sx, sy, 150);
    glow.addColorStop(0, night ? 'rgba(253,224,71,.55)' : 'rgba(253,224,71,.8)');
    glow.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = glow; ell(sx, sy, 150, 150);
    ctx.fillStyle = night ? '#fef9c3' : (state.stageIndex === 2 ? '#fb923c' : '#fde047');
    ell(sx, sy, state.stageIndex === 2 ? 66 : 54, state.stageIndex === 2 ? 66 : 54);
    if (state.stageIndex === 2) { // sunset wash
      ctx.fillStyle = 'rgba(251,146,60,.16)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.fillStyle = night ? 'rgba(217,180,60,.5)' : 'rgba(245,158,11,.45)';
    ell(sx - 16, sy - 8, 10, 10); ell(sx + 18, sy + 16, 8, 8); ell(sx + 8, sy - 24, 6, 6);
    if (night) { // stars
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      for (var i = 0; i < 46; i++) {
        var x = (i * 227) % 1032, y = (i * 89) % 330;
        var tw = 0.4 + 0.6 * Math.abs(Math.sin(t / 700 + i));
        ctx.globalAlpha = tw; ell(x, y, 2.4, 2.4);
      }
      ctx.globalAlpha = 1;
    }
    // drifting clouds (layered puffs, shaded underside)
    var clouds = [[300, 96, 1], [640, 66, 0.8], [880, 150, 1.15], [470, 178, 0.65]];
    clouds.forEach(function (c, i) {
      var x = ((c[0] + t / (90 + i * 35)) % 1250) - 110, y = c[1], k = c[2];
      ctx.fillStyle = night ? 'rgba(203,213,225,.75)' : 'rgba(255,255,255,.95)';
      ell(x, y, 62 * k, 30 * k); ell(x - 44 * k, y + 8 * k, 42 * k, 22 * k);
      ell(x + 46 * k, y + 8 * k, 46 * k, 24 * k); ell(x + 4 * k, y - 18 * k, 40 * k, 26 * k);
      ctx.fillStyle = night ? 'rgba(148,163,184,.5)' : 'rgba(191,219,254,.65)';
      ell(x, y + 20 * k, 58 * k, 14 * k);
    });
    // birds
    ctx.strokeStyle = 'rgba(30,41,59,.55)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (var b = 0; b < 3; b++) {
      var bx = ((t / 55 + b * 340) % 1200) - 80, by = 120 + b * 44 + Math.sin(t / 300 + b) * 6;
      var flap = Math.sin(t / 130 + b * 2) * 7;
      ctx.beginPath();
      ctx.moveTo(bx - 15, by + flap); ctx.quadraticCurveTo(bx - 5, by - 6, bx, by);
      ctx.quadraticCurveTo(bx + 5, by - 6, bx + 15, by + flap); ctx.stroke();
    }
  }

  function drawHouses(s, night) {
    var cols = ['#fda4af', '#fcd34d', '#93c5fd', '#86efac', '#f9a8d4'];
    var roofs = ['#be123c', '#b45309', '#1d4ed8', '#15803d', '#a21caf'];
    for (var i = 0; i < 5; i++) {
      var hx = 18 + i * 204, hh = 225 + (i % 3) * 52, hy = 575 - hh;
      ctx.fillStyle = shade(cols[i], 0.82); ctx.fillRect(hx + 158, hy + 14, 20, hh - 14); // side shade
      ctx.fillStyle = cols[i]; ctx.fillRect(hx, hy, 168, hh);
      // roof with tiles
      ctx.fillStyle = roofs[i];
      ctx.beginPath();
      ctx.moveTo(hx - 14, hy + 4); ctx.lineTo(hx + 84, hy - 78); ctx.lineTo(hx + 182, hy + 4);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 3;
      for (var r = 1; r < 4; r++) {
        ctx.beginPath();
        ctx.moveTo(hx - 14 + r * 24, hy + 4 - r * 19);
        ctx.lineTo(hx + 182 - r * 24, hy + 4 - r * 19); ctx.stroke();
      }
      ctx.fillStyle = shade(roofs[i], 1.25); ell(hx + 84, hy - 78, 12, 8);
      // chimney
      ctx.fillStyle = '#9a3412'; ctx.fillRect(hx + 126, hy - 62, 22, 44);
      ctx.fillStyle = '#7c2d12'; ctx.fillRect(hx + 122, hy - 68, 30, 10);
      // windows: frames, cross bars, curtains, warm light at night
      [[26, 46], [104, 46]].forEach(function (wpos) {
        var wx = hx + wpos[0], wy = hy + wpos[1];
        ctx.fillStyle = '#fff7ed'; roundRect(wx - 4, wy - 4, 48, 60, 6); ctx.fill();
        ctx.fillStyle = night ? '#fde68a' : '#bae6fd';
        roundRect(wx, wy, 40, 52, 4); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        ctx.beginPath(); ctx.moveTo(wx + 4, wy + 48); ctx.lineTo(wx + 22, wy + 4);
        ctx.lineTo(wx + 32, wy + 4); ctx.lineTo(wx + 14, wy + 48); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#fff7ed'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(wx + 20, wy); ctx.lineTo(wx + 20, wy + 52);
        ctx.moveTo(wx, wy + 26); ctx.lineTo(wx + 40, wy + 26); ctx.stroke();
        ctx.fillStyle = shade(cols[i], 0.75); // shutters
        ctx.fillRect(wx - 14, wy, 9, 52); ctx.fillRect(wx + 45, wy, 9, 52);
        // flower box
        ctx.fillStyle = '#92400e'; ctx.fillRect(wx - 3, wy + 54, 46, 10);
        ['#f43f5e', '#facc15', '#ec4899'].forEach(function (fc, fi) {
          ctx.fillStyle = fc; ell(wx + 8 + fi * 14, wy + 52, 5, 5);
        });
      });
      // door with arch, knob, step, awning
      ctx.fillStyle = shade(roofs[i], 0.8);
      ctx.beginPath();
      ctx.moveTo(hx + 58, 575); ctx.lineTo(hx + 58, 575 - 78);
      ctx.arc(hx + 84, 575 - 78, 26, Math.PI, 0); ctx.lineTo(hx + 110, 575);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fde047'; ell(hx + 100, 575 - 42, 4.5, 4.5);
      ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(hx + 50, 568, 68, 7);
      ctx.fillStyle = s.awning;
      ctx.beginPath();
      ctx.moveTo(hx + 44, 575 - 104); ctx.lineTo(hx + 124, 575 - 104);
      ctx.lineTo(hx + 114, 575 - 84); ctx.lineTo(hx + 54, 575 - 84);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      for (var st = 0; st < 3; st++) ctx.fillRect(hx + 58 + st * 26, 575 - 103, 12, 18);
    }
    // trees between houses
    [196, 604, 1006].forEach(function (tx, i) {
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.moveTo(tx - 11, 578); ctx.quadraticCurveTo(tx - 5, 500, tx - 14, 452);
      ctx.lineTo(tx + 14, 452); ctx.quadraticCurveTo(tx + 5, 500, tx + 11, 578);
      ctx.closePath(); ctx.fill();
      var sway = Math.sin(performance.now() / 1600 + i * 2) * 4;
      ctx.fillStyle = '#16a34a';
      ell(tx + sway, 408, 58, 52); ell(tx - 42 + sway, 440, 42, 38); ell(tx + 42 + sway, 440, 42, 38);
      ctx.fillStyle = '#22c55e';
      ell(tx - 16 + sway, 388, 38, 32); ell(tx + 26 + sway, 420, 34, 28);
      ctx.fillStyle = '#f43f5e';
      [[-30, 420], [18, 396], [36, 448], [-8, 452]].forEach(function (a) {
        ell(tx + a[0] + sway, a[1], 6, 6);
      });
    });
  }

  function drawGround(s) {
    var W = canvas.width, H = canvas.height;
    var g = ctx.createLinearGradient(0, 560, 0, H);
    g.addColorStop(0, '#fde68a'); g.addColorStop(1, '#f59e0b');
    if (state.stageIndex >= 3) { g = ctx.createLinearGradient(0, 560, 0, H);
      g.addColorStop(0, '#fbbf24'); g.addColorStop(1, '#b45309'); }
    ctx.fillStyle = g; ctx.fillRect(0, 560, W, H - 560);
    // cobblestones with perspective rows
    for (var row = 0; row < 8; row++) {
      var y = 578 + row * row * 6.4 + row * 22;
      var rh = 13 + row * 3.4, cw = 74 + row * 13;
      var off = (row % 2) * cw * 0.5;
      for (var x = -cw + off; x < W + cw; x += cw) {
        ctx.fillStyle = (row + Math.round(x / cw)) % 2
          ? 'rgba(255,251,235,.5)' : 'rgba(217,119,6,.28)';
        roundRect(x + 3, y, cw - 6, rh, rh / 2); ctx.fill();
      }
    }
    // plaza medallion under the cart
    ctx.strokeStyle = 'rgba(190,24,93,.35)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(516, 862, 330, 62, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(516, 862, 292, 50, 0, 0, Math.PI * 2); ctx.stroke();
    // flower planters
    [70, 930].forEach(function (px) {
      ctx.fillStyle = '#b45309'; roundRect(px, 700, 92, 44, 10); ctx.fill();
      ctx.fillStyle = '#92400e'; roundRect(px, 700, 92, 14, 7); ctx.fill();
      ctx.fillStyle = '#16a34a'; ell(px + 46, 694, 48, 20);
      ['#f43f5e', '#facc15', '#ec4899', '#fff'].forEach(function (fc, i) {
        ctx.fillStyle = fc; ell(px + 16 + i * 21, 686 - (i % 2) * 9, 7, 7);
        ctx.fillStyle = '#fef08a'; ell(px + 16 + i * 21, 686 - (i % 2) * 9, 2.6, 2.6);
      });
    });
  }

  function drawStageDressing(s, t) {
    if (state.stageIndex >= 1) {
      // stall posts + bunting + string lights
      [168, 842].forEach(function (px) {
        ctx.fillStyle = '#92400e'; roundRect(px, 408, 24, 330, 8); ctx.fill();
        ctx.fillStyle = '#b45309'; roundRect(px, 408, 9, 330, 4); ctx.fill();
        ctx.fillStyle = '#facc15'; ell(px + 12, 402, 13, 13);
      });
      var cols = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80', '#c084fc'];
      for (var i = 0; i < 13; i++) {
        var fx = 192 + i * 54;
        var fy = 428 + Math.sin(i / 12 * Math.PI) * 44 + Math.sin(t / 600 + i) * 3;
        ctx.fillStyle = cols[i % 5];
        ctx.beginPath();
        ctx.moveTo(fx, fy); ctx.lineTo(fx + 40, fy + 4); ctx.lineTo(fx + 20, fy + 42);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(120,53,15,.6)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(192, 426);
      ctx.quadraticCurveTo(516, 492, 842, 426); ctx.stroke();
      for (var li = 0; li <= 12; li++) {
        var lx = 192 + li * 54;
        var ly = 428 + Math.sin(li / 12 * Math.PI) * 40;
        var on = Math.sin(t / 380 + li * 1.4) > -0.2;
        ctx.fillStyle = on ? '#fef08a' : '#d6a419';
        ell(lx + 20, ly + 8, 6, 8);
        if (on) { ctx.fillStyle = 'rgba(254,240,138,.35)'; ell(lx + 20, ly + 8, 15, 15); }
      }
    }
    if (state.stageIndex >= 2) {
      // shop front backdrop + sign
      ctx.fillStyle = 'rgba(255,255,255,.42)';
      roundRect(118, 356, 796, 392, 26); ctx.fill();
      ctx.strokeStyle = s.accent; ctx.lineWidth = 7;
      roundRect(118, 356, 796, 392, 26); ctx.stroke();
      ctx.fillStyle = s.accent;
      roundRect(256, 376, 520, 76, 38); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillText("MYA'S ICE CREAM", 516, 428);
      ctx.font = '34px system-ui, sans-serif';
      ctx.fillText('🍦', 300, 426); ctx.fillText('🍦', 732, 426);
    }
    if (state.stageIndex >= 3) {
      // empire crown + gold trim + rays
      ctx.save();
      ctx.translate(516, 300);
      ctx.rotate(Math.sin(t / 900) * 0.05);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-72, 34); ctx.lineTo(-84, -34); ctx.lineTo(-38, 2);
      ctx.lineTo(0, -56); ctx.lineTo(38, 2); ctx.lineTo(84, -34); ctx.lineTo(72, 34);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#eab308'; roundRect(-72, 26, 144, 20, 8); ctx.fill();
      ['#f43f5e', '#38bdf8', '#4ade80'].forEach(function (jc, i) {
        ctx.fillStyle = jc; ell(-40 + i * 40, 12, 9, 12);
      });
      ctx.restore();
      ctx.strokeStyle = 'rgba(250,204,21,.85)'; ctx.lineWidth = 8;
      roundRect(14, 540, 1004, 420, 30); ctx.stroke();
    }
  }

  function drawSparkles(t) {
    sparkles.forEach(function (p) {
      var y = ((p.y - t / 60) % 760 + 760) % 760 + 60;
      var a = 0.25 + 0.55 * Math.abs(Math.sin(t / 900 + p.ph));
      ctx.globalAlpha = a;
      if (p.heart) {
        ctx.fillStyle = '#f472b6';
        ctx.font = '22px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('💗', p.x + Math.sin(t / 800 + p.ph) * 16, y);
      } else {
        ctx.fillStyle = '#fff7ed'; ell(p.x, y, p.r, p.r);
      }
    });
    ctx.globalAlpha = 1;
  }

  function drawCone(x, y, k, flavourCol, sprinkles) {
    // waffle cone with cross-hatch + scoops + cherry
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(x - 30 * k, y); ctx.lineTo(x + 30 * k, y); ctx.lineTo(x, y + 82 * k);
    ctx.closePath(); ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - 30 * k, y); ctx.lineTo(x + 30 * k, y); ctx.lineTo(x, y + 82 * k);
    ctx.closePath(); ctx.clip();
    ctx.strokeStyle = 'rgba(146,64,14,.65)'; ctx.lineWidth = 3.4 * k;
    for (var i = -3; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(x + i * 16 * k - 22 * k, y); ctx.lineTo(x + i * 16 * k + 14 * k, y + 82 * k); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + i * 16 * k + 22 * k, y); ctx.lineTo(x + i * 16 * k - 14 * k, y + 82 * k); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(x - 30 * k, y, 16 * k, 82 * k);
    ctx.restore();
    ctx.fillStyle = '#b45309'; roundRect(x - 33 * k, y - 8 * k, 66 * k, 13 * k, 6 * k); ctx.fill();
    // scoops with drips
    ctx.fillStyle = flavourCol; ell(x, y - 26 * k, 37 * k, 33 * k);
    ctx.fillStyle = shade(flavourCol, 0.88);
    [-24, -6, 14, 27].forEach(function (dx, i) {
      ell(x + dx * k, y - 2 * k + (i % 2) * 7 * k, 8 * k, 12 * k);
    });
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(x - 14 * k, y - 42 * k, 13 * k, 9 * k);
    if (sprinkles) {
      var sc = ['#f43f5e', '#38bdf8', '#facc15', '#4ade80', '#c084fc'];
      for (var j = 0; j < 14; j++) {
        var a = j * 2.4, rr = (8 + (j % 4) * 7) * k;
        ctx.save();
        ctx.translate(x + Math.cos(a) * rr, y - 28 * k + Math.sin(a) * rr * 0.72);
        ctx.rotate(a);
        ctx.fillStyle = sc[j % 5];
        roundRect(-6 * k, -2 * k, 12 * k, 4 * k, 2 * k); ctx.fill();
        ctx.restore();
      }
    }
    ctx.strokeStyle = '#15803d'; ctx.lineWidth = 3.4 * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 4 * k, y - 62 * k);
    ctx.quadraticCurveTo(x + 16 * k, y - 78 * k, x + 24 * k, y - 80 * k); ctx.stroke();
    ctx.fillStyle = '#dc2626'; ell(x, y - 58 * k, 12 * k, 12 * k);
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ell(x - 4 * k, y - 62 * k, 4 * k, 4 * k);
  }

  function drawCart(s, t) {
    var cx = 656, cy = 644;
    var talking = t < cartTalkUntil;
    var bounce = talking ? Math.abs(Math.sin(t / 90)) * 5 : Math.sin(t / 700) * 2;
    cy -= bounce;
    shadow(cx, 824, 215);
    // menu board on a stand
    ctx.fillStyle = '#92400e'; roundRect(cx + 252, cy - 60, 12, 240, 5); ctx.fill();
    ctx.fillStyle = '#78350f'; roundRect(cx + 198, cy - 196, 118, 134, 12); ctx.fill();
    ctx.fillStyle = '#fff7ed'; roundRect(cx + 206, cy - 188, 102, 118, 8); ctx.fill();
    ctx.fillStyle = '#9d174d'; ctx.textAlign = 'center';
    ctx.font = '900 21px system-ui, sans-serif';
    ctx.fillText('MENU', cx + 257, cy - 160);
    SETTINGS.flavours.slice(0, 5).forEach(function (f, i) {
      ctx.fillStyle = FLAVOUR_COL[f]; ell(cx + 222, cy - 136 + i * 19, 6, 6);
      ctx.fillStyle = '#44403c'; ctx.textAlign = 'left';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.fillText(f, cx + 234, cy - 131 + i * 19);
      ctx.textAlign = 'center';
    });
    // awning: striped, scalloped, shaded
    ctx.fillStyle = '#92400e'; roundRect(cx - 7, cy - 250, 14, 128, 6); ctx.fill();
    var aw = [238, 262, 262, 276][state.stageIndex]; // awning grows per stage
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - aw, cy - 228);
    ctx.quadraticCurveTo(cx, cy - 338, cx + aw, cy - 228);
    for (var sc = 0; sc < 7; sc++) {
      ctx.arc(cx + aw - 34 - sc * 68, cy - 228, 34, 0, Math.PI, false);
    }
    ctx.closePath(); ctx.clip();
    for (var stripe = 0; stripe < 8; stripe++) {
      ctx.fillStyle = stripe % 2 ? '#ffffff' : s.awning;
      ctx.fillRect(cx - aw + stripe * (aw * 2 / 8), cy - 345, aw * 2 / 8, 125);
    }
    var ash = ctx.createLinearGradient(0, cy - 345, 0, cy - 215);
    ash.addColorStop(0, 'rgba(255,255,255,.35)');
    ash.addColorStop(1, 'rgba(0,0,0,.18)');
    ctx.fillStyle = ash; ctx.fillRect(cx - aw, cy - 345, aw * 2, 130);
    ctx.restore();
    ctx.strokeStyle = shade(s.awning, 0.8); ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - aw, cy - 228);
    ctx.quadraticCurveTo(cx, cy - 338, cx + aw, cy - 228); ctx.stroke();
    // string lights under awning
    for (var li = 0; li <= 8; li++) {
      var lx = cx - 204 + li * 51;
      var ly = cy - 208 + Math.sin(li / 8 * Math.PI) * 16;
      var on = Math.sin(t / 340 + li * 1.7) > -0.3;
      ctx.strokeStyle = 'rgba(120,53,15,.7)'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(lx, ly - 12); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.fillStyle = on ? '#fef08a' : '#ca8a04'; ell(lx, ly + 6, 6, 8);
      if (on) { ctx.fillStyle = 'rgba(254,240,138,.4)'; ell(lx, ly + 6, 14, 14); }
    }
    // body with panel shading
    var bg = ctx.createLinearGradient(cx - 196, 0, cx + 196, 0);
    bg.addColorStop(0, '#f1f5f9'); bg.addColorStop(0.5, '#ffffff'); bg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = bg; roundRect(cx - 196, cy - 128, 392, 252, 38); ctx.fill();
    ctx.strokeStyle = s.accent; ctx.lineWidth = 9;
    roundRect(cx - 196, cy - 128, 392, 252, 38); ctx.stroke();
    ctx.strokeStyle = 'rgba(100,116,139,.35)'; ctx.lineWidth = 3;
    roundRect(cx - 172, cy - 104, 344, 204, 28); ctx.stroke();
    // display case with flavour tubs
    ctx.fillStyle = 'rgba(186,230,253,.5)';
    roundRect(cx - 168, cy - 196, 336, 76, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(2,132,199,.55)'; ctx.lineWidth = 4;
    roundRect(cx - 168, cy - 196, 336, 76, 16); ctx.stroke();
    SETTINGS.flavours.slice(0, 6).forEach(function (f, i) {
      var tx = cx - 140 + i * 56;
      ctx.fillStyle = '#e2e8f0'; roundRect(tx - 24, cy - 148, 48, 26, 5); ctx.fill();
      ctx.fillStyle = FLAVOUR_COL[f];
      ctx.beginPath(); ctx.arc(tx, cy - 148, 24, Math.PI, 0); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ell(tx - 8, cy - 162, 8, 5);
      ctx.fillStyle = '#475569'; ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.slice(0, 4), tx, cy - 130);
    });
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.beginPath();
    ctx.moveTo(cx - 150, cy - 122); ctx.lineTo(cx - 84, cy - 194);
    ctx.lineTo(cx - 52, cy - 194); ctx.lineTo(cx - 118, cy - 122);
    ctx.closePath(); ctx.fill();
    // face: eyes blink, brows, cheeks, animated mouth
    var bl = blink(t, 700);
    [-64, 64].forEach(function (dx) {
      if (bl) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(cx + dx - 17, cy - 30);
        ctx.quadraticCurveTo(cx + dx, cy - 20, cx + dx + 17, cy - 30); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ell(cx + dx, cy - 34, 24, 27);
        ctx.fillStyle = '#0ea5e9'; ell(cx + dx, cy - 32, 15, 18);
        ctx.fillStyle = '#1f2937'; ell(cx + dx, cy - 32, 8.5, 11);
        ctx.fillStyle = '#fff'; ell(cx + dx - 5, cy - 40, 4.6, 4.6);
        ell(cx + dx + 5, cy - 25, 2.6, 2.6);
      }
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + dx - 19, cy - 72 - (talking ? 5 : 0));
      ctx.quadraticCurveTo(cx + dx, cy - 82 - (talking ? 5 : 0), cx + dx + 19, cy - 72);
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(244,114,182,.6)';
    ell(cx - 126, cy + 26, 27, 17); ell(cx + 126, cy + 26, 27, 17);
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ell(cx - 134, cy + 20, 8, 5); ell(cx + 118, cy + 20, 8, 5);
    // mouth: open/close while talking, smile otherwise
    if (talking) {
      var open = 12 + Math.abs(Math.sin(t / 85)) * 20;
      ctx.fillStyle = '#7f1d1d'; ell(cx, cy + 26, 30, open);
      ctx.fillStyle = '#f87171'; ell(cx, cy + 26 + open * 0.45, 18, open * 0.42);
      ctx.fillStyle = '#fff'; roundRect(cx - 24, cy + 26 - open, 48, 10, 4); ctx.fill();
    } else {
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy + 2, 48, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
    }
    // little arms: one waves when talking
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx - 192, cy + 30);
    ctx.quadraticCurveTo(cx - 240, cy + 66, cx - 228, cy + 112); ctx.stroke();
    var waveA = talking ? Math.sin(t / 110) * 26 : 0;
    ctx.beginPath(); ctx.moveTo(cx + 192, cy + 30);
    ctx.quadraticCurveTo(cx + 244, cy - 6, cx + 238 + waveA, cy - 58); ctx.stroke();
    ctx.fillStyle = '#cbd5e1'; ell(cx - 228, cy + 116, 15, 15);
    ell(cx + 238 + waveA, cy - 62, 15, 15);
    // serving hatch stripe + wheels with spokes
    ctx.fillStyle = s.accent; roundRect(cx - 196, cy + 92, 392, 16, 8); ctx.fill();
    [-122, 122].forEach(function (dx) {
      var wx = cx + dx, wy = cy + 148;
      ctx.fillStyle = '#1f2937'; ell(wx, wy, 44, 44);
      ctx.fillStyle = '#374151'; ell(wx, wy, 34, 34);
      ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      for (var spk = 0; spk < 6; spk++) {
        var a = spk * Math.PI / 3 + t / 4000;
        ctx.beginPath(); ctx.moveTo(wx, wy);
        ctx.lineTo(wx + Math.cos(a) * 30, wy + Math.sin(a) * 30); ctx.stroke();
      }
      ctx.fillStyle = s.accent; ell(wx, wy, 13, 13);
      ctx.fillStyle = '#fff'; ell(wx - 4, wy - 4, 4, 4);
    });
    ctx.fillStyle = '#64748b'; roundRect(cx - 30, cy + 126, 60, 34, 8); ctx.fill();
    if (state.stageIndex >= 2) { // neon OPEN sign
      var flick = Math.sin(t / 90) > -0.92 ? 1 : 0.35;
      ctx.save(); ctx.globalAlpha = flick;
      ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 26;
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 4;
      roundRect(cx + 96, cy - 104, 116, 46, 14); ctx.stroke();
      ctx.fillStyle = '#a5f3fc'; ctx.font = '900 30px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('OPEN', cx + 154, cy - 71);
      ctx.restore();
    }
    if (state.stageIndex >= 3) { // gold trim + crown on the awning
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 6;
      roundRect(cx - 204, cy - 136, 408, 268, 42); ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(cx - 44, cy - 318); ctx.lineTo(cx - 52, cy - 362);
      ctx.lineTo(cx - 22, cy - 338); ctx.lineTo(cx, cy - 374);
      ctx.lineTo(cx + 22, cy - 338); ctx.lineTo(cx + 52, cy - 362);
      ctx.lineTo(cx + 44, cy - 318); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f43f5e'; ell(cx, cy - 332, 7, 9);
    }
    // featured flavour star on its tub
    var featIdx = SETTINGS.flavours.indexOf(state.featuredFlavour);
    if (featIdx >= 0 && featIdx < 6) {
      var ftx = cx - 140 + featIdx * 56;
      ctx.font = '26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⭐', ftx, cy - 176 + Math.sin(t / 320) * 3);
    }
  }

  function drawMya(t) {
    var x = 268;
    var excited = mood.kind === 'excited' && t < mood.until;
    var heartsEyes = mood.kind === 'hearts' && t < mood.until;
    var happy = (mood.kind === 'happy' && t < mood.until) || excited || heartsEyes;
    var sleepy = state.attract && !happy;
    var bobAmp = excited ? 15 : 6;
    var bob = Math.abs(Math.sin(t / (excited ? 150 : 460))) * -bobAmp;
    var breathe = Math.sin(t / 900) * 2.4;
    var y = 606 + bob;
    shadow(x, 850, 128);
    // tail: thick, striped, swaying behind body
    var sway = Math.sin(t / 520) * 22;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.moveTo(x - 66, y + 188);
    ctx.bezierCurveTo(x - 168, y + 196, x - 196 + sway, y + 96, x - 168 + sway, y + 8);
    ctx.stroke();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(x - 66, y + 188);
    ctx.bezierCurveTo(x - 168, y + 196, x - 196 + sway, y + 96, x - 168 + sway, y + 8);
    ctx.stroke();
    ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 10;
    [0.35, 0.6, 0.85].forEach(function (f) {
      var tx = x - 66 - 118 * f + sway * f, ty = y + 188 - 180 * f * f;
      ctx.beginPath(); ctx.moveTo(tx - 13, ty + 8); ctx.lineTo(tx + 13, ty - 8); ctx.stroke();
    });
    ctx.fillStyle = '#fff7ed'; ell(x - 168 + sway, y + 2, 17, 17);
    // legs + feet with toe beans
    [-46, 46].forEach(function (dx) {
      ctx.fillStyle = '#ea580c'; roundRect(x + dx - 27, y + 168, 54, 52, 20); ctx.fill();
      ctx.fillStyle = '#f59e0b'; roundRect(x + dx - 36, y + 208, 76, 32, 16); ctx.fill();
      ctx.fillStyle = '#f9a8d4';
      ell(x + dx - 16, y + 228, 7, 5); ell(x + dx + 2, y + 231, 7, 5); ell(x + dx + 20, y + 228, 7, 5);
    });
    if (state.stageIndex >= 3) { // empire cape behind the body
      var capeWave = Math.sin(t / 480) * 10;
      ctx.fillStyle = '#7c2d12';
      ctx.beginPath();
      ctx.moveTo(x - 58, y + 44);
      ctx.quadraticCurveTo(x - 138 - capeWave, y + 150, x - 112 - capeWave, y + 238);
      ctx.quadraticCurveTo(x, y + 268, x + 112 + capeWave, y + 238);
      ctx.quadraticCurveTo(x + 138 + capeWave, y + 150, x + 58, y + 44);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9a3412';
      ctx.beginPath();
      ctx.moveTo(x - 58, y + 44);
      ctx.quadraticCurveTo(x - 112 - capeWave, y + 150, x - 92 - capeWave, y + 232);
      ctx.quadraticCurveTo(x, y + 256, x + 92 + capeWave, y + 232);
      ctx.quadraticCurveTo(x + 112 + capeWave, y + 150, x + 58, y + 44);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 92 - capeWave, y + 232);
      ctx.quadraticCurveTo(x, y + 256, x + 92 + capeWave, y + 232); ctx.stroke();
    }
    // body: fur gradient, belly, side stripes
    var bg = ctx.createLinearGradient(x - 86, y, x + 86, y);
    bg.addColorStop(0, '#ea580c'); bg.addColorStop(0.45, '#f59e0b'); bg.addColorStop(1, '#d97706');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(x, y + 128 + breathe * 0.4, 88, 102, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    [-1, 1].forEach(function (side) {
      [92, 128, 164].forEach(function (dy) {
        ctx.beginPath();
        ctx.moveTo(x + side * 84, y + dy);
        ctx.quadraticCurveTo(x + side * 62, y + dy + 8, x + side * 46, y + dy + 2);
        ctx.stroke();
      });
    });
    ctx.fillStyle = '#fff7ed'; ell(x, y + 152, 50, 66);
    // apron: straps, bib, pocket, heart, hem stitching
    ctx.fillStyle = '#db2777';
    ctx.beginPath();
    ctx.moveTo(x - 62, y + 66); ctx.lineTo(x + 62, y + 66);
    ctx.lineTo(x + 76, y + 216); ctx.quadraticCurveTo(x, y + 234, x - 76, y + 216);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ec4899';
    ctx.beginPath();
    ctx.moveTo(x - 62, y + 66); ctx.lineTo(x + 20, y + 66);
    ctx.lineTo(x + 30, y + 222); ctx.quadraticCurveTo(x - 30, y + 228, x - 76, y + 216);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#be185d'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 52, y + 68); ctx.lineTo(x - 66, y + 18); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 52, y + 68); ctx.lineTo(x + 66, y + 18); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3.4;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.moveTo(x - 66, y + 206); ctx.quadraticCurveTo(x, y + 222, x + 66, y + 206);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#be185d'; roundRect(x - 36, y + 158, 72, 52, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3;
    roundRect(x - 36, y + 158, 72, 52, 12); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🍦', x, y + 196);
    ctx.fillStyle = '#f43f5e';
    ctx.font = '30px system-ui, sans-serif';
    ctx.fillText('💗', x, y + 108);
    // outfit evolution: stall vest -> shop uniform + bow -> empire gold trim
    if (state.stageIndex >= 1) {
      ctx.fillStyle = state.stageIndex >= 2 ? '#6d28d9' : '#0f766e';
      [-1, 1].forEach(function (side) {
        ctx.beginPath();
        ctx.moveTo(x + side * 62, y + 66); ctx.lineTo(x + side * 16, y + 66);
        ctx.lineTo(x + side * 26, y + 216);
        ctx.quadraticCurveTo(x + side * 58, y + 226, x + side * 76, y + 216);
        ctx.closePath(); ctx.fill();
      });
      ctx.fillStyle = '#fde047'; ell(x - 44, y + 104, 11, 11); // badge
      ctx.fillStyle = '#92400e'; ctx.font = '900 13px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('M', x - 44, y + 109);
    }
    if (state.stageIndex >= 2) { // white collar + bow
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(x - 34, y + 58); ctx.lineTo(x + 34, y + 58); ctx.lineTo(x, y + 92);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ec4899';
      ell(x - 20, y + 70, 19, 12); ell(x + 20, y + 70, 19, 12);
      ctx.fillStyle = '#be185d'; ell(x, y + 70, 9, 9);
    }
    if (state.stageIndex >= 3) { // gold apron trim + gem
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x - 66, y + 206); ctx.quadraticCurveTo(x, y + 222, x + 66, y + 206);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8'; ell(x, y + 128, 10, 13);
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ell(x - 3, y + 123, 3.4, 4);
    }
    if (t < sparkleUntil) { // outfit sparkle after big gifts
      for (var sk = 0; sk < 14; sk++) {
        var sa = t / 260 + sk * 2.4, sr = 96 + Math.sin(t / 300 + sk) * 26;
        ctx.fillStyle = sk % 2 ? '#fde047' : '#fff7ed';
        ell(x + Math.cos(sa) * sr, y + 110 + Math.sin(sa) * sr * 0.95, 4.6, 4.6);
      }
    }
    // left arm waving (excited / after sale) else resting
    var waving = t < waveUntil || excited || state.attract;
    var wa = waving ? Math.sin(t / 95) * 0.55 : 0.12;
    ctx.save();
    ctx.translate(x - 78, y + 92); ctx.rotate(0.85 + wa);
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 36; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -104); ctx.stroke();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 28;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -104); ctx.stroke();
    ctx.fillStyle = '#fff7ed'; ell(0, -112, 24, 24);
    ctx.fillStyle = '#f9a8d4'; ell(0, -112, 10, 9);
    [-15, 0, 15].forEach(function (dx) { ell(dx, -130, 5.4, 6.4); });
    ctx.restore();
    // right arm serving: holds detailed cone toward viewers, thrusts on sale
    var thrust = Math.max(0, 1 - (t - lastSaleAt) / 520);
    var hx = x + 168 + thrust * 30, hy = y + 6 - thrust * 26;
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 38; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 74, y + 100);
    ctx.quadraticCurveTo(x + 150, y + 88, hx - 8, hy + 52); ctx.stroke();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 30;
    ctx.beginPath(); ctx.moveTo(x + 74, y + 100);
    ctx.quadraticCurveTo(x + 150, y + 88, hx - 8, hy + 52); ctx.stroke();
    var heldCol = FLAVOUR_COL[state.lastFlavour] || '#f472b6';
    drawCone(hx, hy, 1.12, heldCol, true);
    ctx.fillStyle = '#fff7ed'; ell(hx - 14, hy + 46, 21, 19);
    ctx.fillStyle = '#f9a8d4'; ell(hx - 14, hy + 46, 8, 7);
    // ears with tufts + inner ear
    [-1, 1].forEach(function (side) {
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.moveTo(x + side * 88, y - 46);
      ctx.quadraticCurveTo(x + side * 112, y - 138, x + side * 104, y - 152);
      ctx.quadraticCurveTo(x + side * 58, y - 118, x + side * 24, y - 92);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(x + side * 82, y - 52);
      ctx.quadraticCurveTo(x + side * 100, y - 128, x + side * 96, y - 140);
      ctx.quadraticCurveTo(x + side * 56, y - 110, x + side * 28, y - 88);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f9a8d4';
      ctx.beginPath();
      ctx.moveTo(x + side * 76, y - 66);
      ctx.quadraticCurveTo(x + side * 88, y - 118, x + side * 86, y - 124);
      ctx.quadraticCurveTo(x + side * 56, y - 102, x + side * 40, y - 84);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff7ed'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var tu = 0; tu < 3; tu++) {
        ctx.beginPath();
        ctx.moveTo(x + side * (96 + tu * 4), y - 146 + tu * 5);
        ctx.lineTo(x + side * (112 + tu * 7), y - 166 + tu * 3); ctx.stroke();
      }
    });
    // head: fur gradient, cheek fluff, muzzle
    var hg = ctx.createRadialGradient(x - 30, y - 44, 20, x, y, 118);
    hg.addColorStop(0, '#fcd34d'); hg.addColorStop(0.55, '#fbbf24'); hg.addColorStop(1, '#f59e0b');
    ctx.fillStyle = hg; ell(x, y, 104, 98);
    ctx.fillStyle = '#f59e0b';
    [-1, 1].forEach(function (side) {
      for (var cf = 0; cf < 3; cf++) {
        ctx.beginPath();
        ctx.moveTo(x + side * 92, y + 6 + cf * 26);
        ctx.lineTo(x + side * 124, y + 22 + cf * 26);
        ctx.lineTo(x + side * 88, y + 36 + cf * 24);
        ctx.closePath(); ctx.fill();
      }
    });
    ctx.fillStyle = '#fff7ed'; ell(x, y + 48, 56, 40);
    // forehead + cheek stripes
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    [-38, 0, 38].forEach(function (dx) {
      ctx.beginPath(); ctx.moveTo(x + dx, y - 94);
      ctx.quadraticCurveTo(x + dx * 1.1, y - 74, x + dx, y - 58); ctx.stroke();
    });
    [-1, 1].forEach(function (side) {
      [0, 1].forEach(function (i) {
        ctx.beginPath();
        ctx.moveTo(x + side * 96, y + 18 + i * 24);
        ctx.quadraticCurveTo(x + side * 74, y + 26 + i * 24, x + side * 58, y + 22 + i * 24);
        ctx.stroke();
      });
    });
    // eyes: big, iris, highlights, lashes; happy arcs when pleased
    var bl = blink(t, 0);
    [-42, 42].forEach(function (dx) {
      if (heartsEyes) {
        ctx.font = '44px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('💗', x + dx, y + 4);
      } else if (sleepy) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 8; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x + dx, y - 16, 17, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke();
      } else if (happy || bl) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x + dx, y + 2, 19, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ell(x + dx, y - 12, 21, 26);
        ctx.fillStyle = '#16a34a'; ell(x + dx, y - 10, 13.5, 18);
        ctx.fillStyle = '#14532d'; ell(x + dx, y - 10, 6.4, 12);
        ctx.fillStyle = '#fff';
        ell(x + dx - 5, y - 19, 5, 5); ell(x + dx + 5, y - 4, 2.8, 2.8);
      }
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var la = 0; la < 3; la++) {
        var sx2 = x + dx + (dx < 0 ? -1 : 1) * (14 + la * 5);
        ctx.beginPath(); ctx.moveTo(sx2, y - 30 + la * 6);
        ctx.lineTo(sx2 + (dx < 0 ? -9 : 9), y - 40 + la * 6); ctx.stroke();
      }
      // brows raise when excited
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x + dx - 18, y - 48 - (excited ? 8 : 0));
      ctx.quadraticCurveTo(x + dx, y - 57 - (excited ? 8 : 0), x + dx + 18, y - 48);
      ctx.stroke();
    });
    // blush, nose, mouth by mood
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(x - 72, y + 34, 20, 12); ell(x + 72, y + 34, 20, 12);
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.moveTo(x - 13, y + 30); ctx.lineTo(x + 13, y + 30);
    ctx.quadraticCurveTo(x, y + 48, x - 13, y + 30); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ell(x - 4, y + 34, 4, 3);
    if (excited) {
      ctx.fillStyle = '#7f1d1d'; ell(x, y + 62, 22, 17);
      ctx.fillStyle = '#f87171'; ell(x, y + 69, 13, 8);
      ctx.fillStyle = '#fff'; roundRect(x - 16, y + 47, 32, 8, 3); ctx.fill();
    } else {
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x - 15, y + 44, 15, 0.08 * Math.PI, 0.92 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + 15, y + 44, 15, 0.08 * Math.PI, 0.92 * Math.PI); ctx.stroke();
      if (happy) { // tiny fang
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(x + 20, y + 56); ctx.lineTo(x + 30, y + 56);
        ctx.lineTo(x + 25, y + 68); ctx.closePath(); ctx.fill();
      }
    }
    // whiskers
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
    [-1, 1].forEach(function (side) {
      for (var w = 0; w < 3; w++) {
        ctx.beginPath();
        ctx.moveTo(x + side * 40, y + 34 + w * 12);
        ctx.quadraticCurveTo(x + side * 92, y + 26 + w * 15, x + side * 132, y + 16 + w * 19);
        ctx.stroke();
      }
    });
    if (sleepy) {
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.textAlign = 'center';
      for (var z = 0; z < 3; z++) {
        var zf = ((t / 1400) + z / 3) % 1;
        ctx.globalAlpha = 1 - zf;
        ctx.font = '900 ' + (26 + zf * 30) + 'px system-ui, sans-serif';
        ctx.fillText('Z', x + 118 + zf * 44, y - 92 - zf * 74);
      }
      ctx.globalAlpha = 1;
    }
    if (state.stageIndex >= 3) { // empire crown replaces the cap
      ctx.save(); ctx.translate(x, y - 96); ctx.rotate(Math.sin(t / 900) * 0.04);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-62, 30); ctx.lineTo(-72, -36); ctx.lineTo(-32, -2);
      ctx.lineTo(0, -56); ctx.lineTo(32, -2); ctx.lineTo(72, -36); ctx.lineTo(62, 30);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#eab308'; roundRect(-62, 20, 124, 18, 8); ctx.fill();
      ['#f43f5e', '#38bdf8', '#4ade80'].forEach(function (jc, i) {
        ctx.fillStyle = jc; ell(-34 + i * 34, 8, 8, 11);
      });
      ctx.restore();
    } else {
    // red cap: dome shading, panels, button, brim with underside, logo cone
    var cg = ctx.createLinearGradient(x - 80, y - 150, x + 80, y - 60);
    cg.addColorStop(0, '#f43f5e'); cg.addColorStop(0.55, '#e11d48'); cg.addColorStop(1, '#9f1239');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(x, y - 58, 82, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(159,18,57,.8)'; ctx.lineWidth = 4;
    [-46, 0, 46].forEach(function (dx) {
      ctx.beginPath(); ctx.moveTo(x + dx * 0.35, y - 138);
      ctx.quadraticCurveTo(x + dx, y - 104, x + dx * 1.55, y - 60); ctx.stroke();
    });
    ctx.fillStyle = '#fff'; ell(x, y - 140, 11, 8);
    ctx.fillStyle = '#be123c'; ell(x, y - 52, 104, 17);
    ctx.fillStyle = '#e11d48'; ell(x, y - 58, 104, 17);
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ell(x - 44, y - 63, 38, 6);
    ctx.font = '30px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🍦', x, y - 92);
    }
  }

  var SKIN = ['#ffe0bd', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  var HAIR = ['#1f2937', '#78350f', '#b45309', '#facc15', '#dc2626', '#7c3aed', '#0ea5e9', '#ec4899'];
  var OUTFIT = ['#38bdf8', '#f472b6', '#4ade80', '#facc15', '#c084fc', '#fb923c', '#2dd4bf', '#f87171'];
  function drawCustomers(t) {
    var q = state.queue;
    if (!q.length) return;
    var n = q.length;
    var spacing = Math.min(138, 940 / n);
    var startX = 516 - spacing * (n - 1) / 2;
    q.forEach(function (entry, i) {
      var isRose = entry.roseUntil > t;
      var h1 = hashName(entry.name), h2 = hashName(entry.name + 'x');
      var h3 = hashName(entry.name + 'y');
      var cx = startX + i * spacing;
      var walkF = Math.min(1, (t - (entry.bornAt || 0)) / 950);
      var walkE = 1 - Math.pow(1 - walkF, 3);
      cx += (1 - walkE) * 300; // walk in from the right
      var scale = isRose ? 1.14 : 0.94;
      var hopping = t < (entry.hopUntil || 0);
      var bounce = Math.abs(Math.sin(t / (hopping ? 150 : 380) + i * 1.3)) *
        (hopping ? -26 : -7);
      var feet = 820 + bounce * 0.3;
      shadow(cx, 828, 46 * scale);
      if (isRose) { // spotlight ring + glow
        var pulse = 1 + Math.sin(t / 300) * 0.06;
        ctx.fillStyle = 'rgba(244,63,94,.22)';
        ell(cx, feet - 74 * scale, 66 * scale * pulse, 88 * scale * pulse);
        ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(cx, 826, 56 * scale * pulse, 15 * scale, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.25 + 0.75 * walkE;
      drawCustomer(cx, feet + bounce, scale, h1, h2, h3, t, i, isRose);
      ctx.globalAlpha = 1;
      if (hopping) {
        ctx.font = '36px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('💗', cx - 44 * scale, feet - 196 * scale + bounce);
      }
      if (isRaining()) { // umbrella
        ctx.fillStyle = ['#38bdf8', '#f472b6', '#facc15', '#4ade80'][i % 4];
        ctx.beginPath(); ctx.arc(cx, feet - 176 * scale + bounce, 62 * scale, Math.PI, 0);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#475569'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(cx, feet - 238 * scale + bounce);
        ctx.lineTo(cx, feet - 128 * scale + bounce); ctx.stroke();
      }
      // username label (canvas, clamped inside stage)
      ctx.font = '900 21px system-ui, sans-serif';
      var label = (isRose ? '🌹 ' : '') + entry.name;
      var tw = ctx.measureText(label).width + 26;
      var lx = Math.max(8 + tw / 2, Math.min(1024 - tw / 2, cx));
      ctx.fillStyle = isRose ? '#e11d48' : 'rgba(131,24,67,.82)';
      roundRect(lx - tw / 2, feet + 8, tw, 32, 16); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 2.4;
      roundRect(lx - tw / 2, feet + 8, tw, 32, 16); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.fillText(label, lx, feet + 31);
    });
  }
  function drawCustomer(cx, feet, k, h1, h2, h3, t, i, isRose) {
    var species = Math.floor(h1 * 4); // 0 human 1 cat 2 bunny 3 bear
    var skin = SKIN[Math.floor(h2 * SKIN.length)];
    var hair = HAIR[Math.floor(h3 * HAIR.length)];
    var outfit = OUTFIT[Math.floor(h2 * 131 % OUTFIT.length)];
    var fur = ['#f59e0b', '#9ca3af', '#f8fafc', '#92400e'][Math.floor(h2 * 4)];
    var headY = feet - 128 * k;
    // legs + shoes
    ctx.fillStyle = shade(outfit, 0.62);
    roundRect(cx - 24 * k, feet - 52 * k, 19 * k, 46 * k, 8 * k); ctx.fill();
    roundRect(cx + 5 * k, feet - 52 * k, 19 * k, 46 * k, 8 * k); ctx.fill();
    ctx.fillStyle = '#fff';
    roundRect(cx - 29 * k, feet - 13 * k, 30 * k, 13 * k, 6 * k); ctx.fill();
    roundRect(cx + 1 * k, feet - 13 * k, 30 * k, 13 * k, 6 * k); ctx.fill();
    ctx.fillStyle = outfit;
    roundRect(cx - 29 * k, feet - 13 * k, 30 * k, 5 * k, 2 * k); ctx.fill();
    roundRect(cx + 1 * k, feet - 13 * k, 30 * k, 5 * k, 2 * k); ctx.fill();
    // body outfit with shading, collar, pocket stripe
    var bg = ctx.createLinearGradient(cx - 38 * k, 0, cx + 38 * k, 0);
    bg.addColorStop(0, shade(outfit, 1.12)); bg.addColorStop(1, shade(outfit, 0.78));
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(cx, feet - 82 * k, 39 * k, 44 * k, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.beginPath();
    ctx.moveTo(cx - 15 * k, feet - 120 * k); ctx.lineTo(cx + 15 * k, feet - 120 * k);
    ctx.lineTo(cx, feet - 100 * k); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    roundRect(cx - 30 * k, feet - 66 * k, 60 * k, 7 * k, 3 * k); ctx.fill();
    // arms: one holding cone up, other waving/bouncing
    var armCol = species === 0 ? skin : fur;
    ctx.strokeStyle = armCol; ctx.lineWidth = 15 * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx + 34 * k, feet - 104 * k);
    ctx.quadraticCurveTo(cx + 58 * k, feet - 96 * k, cx + 56 * k, feet - 122 * k); ctx.stroke();
    var wob = Math.sin(t / 300 + i * 2) * 8 * k;
    ctx.beginPath(); ctx.moveTo(cx - 34 * k, feet - 104 * k);
    ctx.quadraticCurveTo(cx - 56 * k, feet - 92 * k, cx - 52 * k + wob, feet - 70 * k); ctx.stroke();
    var flavours = SETTINGS.flavours;
    drawCone(cx + 56 * k, feet - 152 * k, 0.52 * k,
      FLAVOUR_COL[flavours[Math.floor(h3 * flavours.length)]], false);
    ctx.fillStyle = armCol; ell(cx + 52 * k, feet - 124 * k, 9 * k, 9 * k);
    ell(cx - 52 * k + wob, feet - 68 * k, 9 * k, 9 * k);
    // head by species
    var headCol = species === 0 ? skin : fur;
    if (species === 2) { // bunny ears
      [-1, 1].forEach(function (side) {
        ctx.save();
        ctx.translate(cx + side * 16 * k, headY - 30 * k);
        ctx.rotate(side * (0.16 + Math.sin(t / 500 + i) * 0.05));
        ctx.fillStyle = fur; ell(0, -34 * k, 12 * k, 40 * k);
        ctx.fillStyle = '#f9a8d4'; ell(0, -32 * k, 6 * k, 30 * k);
        ctx.restore();
      });
    }
    if (species === 1) { // cat ears
      [-1, 1].forEach(function (side) {
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.moveTo(cx + side * 30 * k, headY - 18 * k);
        ctx.lineTo(cx + side * 38 * k, headY - 58 * k);
        ctx.lineTo(cx + side * 8 * k, headY - 40 * k);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#f9a8d4';
        ctx.beginPath();
        ctx.moveTo(cx + side * 27 * k, headY - 26 * k);
        ctx.lineTo(cx + side * 32 * k, headY - 48 * k);
        ctx.lineTo(cx + side * 14 * k, headY - 38 * k);
        ctx.closePath(); ctx.fill();
      });
    }
    if (species === 3) { // bear ears
      [-1, 1].forEach(function (side) {
        ctx.fillStyle = fur; ell(cx + side * 30 * k, headY - 34 * k, 15 * k, 15 * k);
        ctx.fillStyle = '#fde68a'; ell(cx + side * 30 * k, headY - 34 * k, 7.5 * k, 7.5 * k);
      });
    }
    var hg = ctx.createRadialGradient(cx - 12 * k, headY - 16 * k, 6, cx, headY, 52 * k);
    hg.addColorStop(0, shade(headCol, 1.14)); hg.addColorStop(1, shade(headCol, 0.9));
    ctx.fillStyle = hg; ell(cx, headY, 40 * k, 38 * k);
    if (species !== 0) { // muzzle
      ctx.fillStyle = '#fff7ed'; ell(cx, headY + 16 * k, 20 * k, 14 * k);
    }
    if (species === 0) { // hairstyles
      var style = Math.floor(h3 * 89 % 4);
      ctx.fillStyle = hair;
      if (style === 0) { // cap of hair
        ctx.beginPath(); ctx.arc(cx, headY - 6 * k, 41 * k, Math.PI * 1.02, Math.PI * 1.98);
        ctx.quadraticCurveTo(cx, headY - 34 * k, cx - 41 * k, headY - 6 * k); ctx.fill();
      } else if (style === 1) { // bun + fringe
        ell(cx, headY - 46 * k, 15 * k, 14 * k);
        ctx.beginPath(); ctx.arc(cx, headY - 8 * k, 41 * k, Math.PI, 0);
        ctx.quadraticCurveTo(cx, headY - 30 * k, cx - 41 * k, headY - 8 * k); ctx.fill();
      } else if (style === 2) { // long sides
        roundRect(cx - 46 * k, headY - 38 * k, 17 * k, 76 * k, 8 * k); ctx.fill();
        roundRect(cx + 29 * k, headY - 38 * k, 17 * k, 76 * k, 8 * k); ctx.fill();
        ctx.beginPath(); ctx.arc(cx, headY - 8 * k, 41 * k, Math.PI, 0);
        ctx.quadraticCurveTo(cx, headY - 32 * k, cx - 41 * k, headY - 8 * k); ctx.fill();
      } else { // spikes
        for (var s2 = 0; s2 < 5; s2++) {
          ctx.beginPath();
          ctx.moveTo(cx + (-34 + s2 * 17) * k, headY - 28 * k);
          ctx.lineTo(cx + (-26 + s2 * 17) * k, headY - 58 * k);
          ctx.lineTo(cx + (-16 + s2 * 17) * k, headY - 28 * k);
          ctx.closePath(); ctx.fill();
        }
      }
    }
    // face
    var bl = blink(t, i * 613);
    [-15, 15].forEach(function (dx) {
      if (bl) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3.6 * k; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(cx + (dx - 7) * k, headY - 2 * k);
        ctx.quadraticCurveTo(cx + dx * k, headY + 3 * k, cx + (dx + 7) * k, headY - 2 * k);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ell(cx + dx * k, headY - 4 * k, 8.6 * k, 10.4 * k);
        ctx.fillStyle = '#1f2937'; ell(cx + dx * k, headY - 3 * k, 4.6 * k, 6.4 * k);
        ctx.fillStyle = '#fff'; ell(cx + (dx - 2) * k, headY - 7 * k, 2 * k, 2 * k);
      }
    });
    ctx.fillStyle = 'rgba(244,114,182,.55)';
    ell(cx - 26 * k, headY + 12 * k, 8 * k, 5.4 * k);
    ell(cx + 26 * k, headY + 12 * k, 8 * k, 5.4 * k);
    if (species === 0) {
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 3.4 * k; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, headY + 8 * k, 11 * k, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#f43f5e'; ell(cx, headY + 11 * k, 5.4 * k, 4.2 * k);
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3 * k; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx - 6 * k, headY + 15 * k, 6 * k, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + 6 * k, headY + 15 * k, 6 * k, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    }
    var accessory = Math.floor(h3 * 997 % 4); // 0 none 1 hat 2 glasses 3 bow
    if (accessory === 1 && species !== 2) {
      ctx.fillStyle = hair;
      ctx.beginPath(); ctx.arc(cx, headY - 22 * k, 38 * k, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(hair, 0.8); ell(cx, headY - 22 * k, 48 * k, 9 * k);
    } else if (accessory === 2) {
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3.6 * k;
      [-15, 15].forEach(function (dx) {
        ctx.beginPath(); ctx.arc(cx + dx * k, headY - 4 * k, 12 * k, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.beginPath(); ctx.moveTo(cx - 3 * k, headY - 6 * k);
      ctx.lineTo(cx + 3 * k, headY - 6 * k); ctx.stroke();
    } else if (accessory === 3) {
      ctx.fillStyle = '#ec4899';
      ell(cx + 24 * k, headY - 40 * k, 13 * k, 8 * k);
      ell(cx + 46 * k, headY - 40 * k, 13 * k, 8 * k);
      ctx.fillStyle = '#be185d'; ell(cx + 35 * k, headY - 40 * k, 6 * k, 6 * k);
    }
    if (isRose) { // crown
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(cx - 24 * k, headY - 52 * k); ctx.lineTo(cx - 28 * k, headY - 78 * k);
      ctx.lineTo(cx - 10 * k, headY - 62 * k); ctx.lineTo(cx, headY - 84 * k);
      ctx.lineTo(cx + 10 * k, headY - 62 * k); ctx.lineTo(cx + 28 * k, headY - 78 * k);
      ctx.lineTo(cx + 24 * k, headY - 52 * k); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f43f5e'; ell(cx, headY - 60 * k, 4.6 * k, 4.6 * k);
    }
  }

  function drawArcs(t) {
    arcs = arcs.filter(function (a) { return t - a.t0 < 780; });
    arcs.forEach(function (a) {
      var f = Math.min(1, (t - a.t0) / 700);
      var e = 1 - Math.pow(1 - f, 2);
      var x = a.x0 + (a.x1 - a.x0) * e;
      var y = a.y0 + (a.y1 - a.y0) * e - Math.sin(f * Math.PI) * 190;
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 4;
      ctx.setLineDash([3, 11]); ctx.lineCap = 'round';
      ctx.beginPath();
      for (var i = 0; i <= 12; i++) {
        var ff = i / 12 * f;
        var px = a.x0 + (a.x1 - a.x0) * (1 - Math.pow(1 - ff, 2));
        var py = a.y0 + (a.y1 - a.y0) * ff - Math.sin(ff * Math.PI) * 190;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.save();
      ctx.translate(x, y); ctx.rotate(Math.sin(f * Math.PI) * 0.5);
      drawCone(0, -16, 0.62, a.col, true);
      ctx.restore();
      if (f > 0.92) { // landing sparkle
        ctx.fillStyle = '#fef08a';
        for (var j = 0; j < 6; j++) {
          var ang = j * Math.PI / 3 + t / 200;
          ell(a.x1 + Math.cos(ang) * 30, a.y1 + Math.sin(ang) * 22, 4.4, 4.4);
        }
      }
    });
  }
  function queueSpot(name) {
    var q = state.queue, idx = -1;
    q.forEach(function (e, i) { if (e.name === name) idx = i; });
    if (idx === -1 || !q.length) return { x: 516, y: 656 };
    var spacing = Math.min(138, 940 / q.length);
    return { x: 516 - spacing * (q.length - 1) / 2 + idx * spacing, y: 652 };
  }
  function onSaleFx(viewer, count, flavour) {
    lastSaleAt = now();
    cartTalkUntil = now() + 2400;
    waveUntil = now() + 1600;
    setMood(count >= 10 ? 'excited' : 'happy', count >= 10 ? 2600 : 1800);
    var spot = queueSpot(viewer.name);
    arcs.push({ t0: now(), x0: 446, y0: 578, x1: spot.x + 40, y1: spot.y,
      col: FLAVOUR_COL[flavour] || '#f472b6' });
    spawnParticles('spark', spot.x + 40, spot.y, count >= 10 ? 26 : 10,
      FLAVOUR_COL[flavour] || '#f472b6');
    if (arcs.length > 6) arcs.shift();
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // Smooth animation loop (presentation only).
  (function raf() { draw(); requestAnimationFrame(raf); })();


  // ------------------------------------------------------------ loops
  setInterval(function () {
    state.bannerIdx = (state.bannerIdx + 1) % FREE_LINES.length;
    $('ic-banner-free').textContent = FREE_LINES[state.bannerIdx];
  }, SETTINGS.bannerRotateMs);
  setInterval(function () { rotateFeatured('hourly'); }, SETTINGS.featuredRotateMs);
  setInterval(function () { // smooth combo meter drain
    if (state.combo >= 2 && now() >= state.comboExpiresAt) breakCombo();
    else renderCombo();
  }, 200);
  setInterval(function () {
    // combo expiry / meter drain
    if (state.combo >= 2 && now() >= state.comboExpiresAt) breakCombo();
    else renderCombo();
    renderGolden();
    $('ic-session-text').textContent = sessionText();
    // idle attract mode
    if (!state.attract && now() - state.lastEventAt > attractThreshold()) {
      state.attract = true;
      state.attractIdx = 0;
      var at = $('ic-attract');
      at.textContent = ATTRACT_LINES[0];
      at.classList.remove('hidden');
    } else if (state.attract) {
      var slot = Math.floor(now() / 4000);
      if (slot !== state.attractSlot) {
        state.attractSlot = slot;
        state.attractIdx = (state.attractIdx + 1) % ATTRACT_LINES.length;
        $('ic-attract').textContent = ATTRACT_LINES[state.attractIdx];
      }
      waveUntil = now() + 2400;
    }
    // ambient weather cycle (cosmetic)
    if (!weatherOverride && now() >= state.nextWeatherAt) {
      var kinds = ['petals', 'bubbles', 'rain'];
      state.weather = kinds[Math.floor(Math.random() * kinds.length)];
      state.weatherUntil = now() + SETTINGS.weatherMs;
      state.nextWeatherAt = now() + SETTINGS.weatherMs + SETTINGS.weatherEveryMs;
    }
  }, 1000);
  setInterval(function () {
    state.freeze = Math.max(0, state.freeze - SETTINGS.freezeMeltPerSec);
    if (state.partyUntil && now() > state.partyUntil) {
      state.partyUntil = 0;
      $('ic-party').classList.add('hidden');
    }
    // expire rose prominence
    var changed = false;
    state.queue.forEach(function (q) {
      if (q.roseUntil && q.roseUntil <= now()) { q.roseUntil = 0; changed = true; }
    });
    freezeBar.set(state.freeze, SETTINGS.freezeGoal);
    if (changed) render();
  }, 500);
  $('ic-btn-reset').addEventListener('click', function () {
    if (window.__tiklive) window.__tiklive.reset();
  });
  $('ic-btn-party').addEventListener('click', function () {
    showParty('🎉 PARTY IN THE PLAZA!', 'Test party — the cart approves. 🍦');
    fxBurst('🍦', 12);
    confettiBurst(50);
    TikLive.audio.fanfare();
  });
  function syncSoundBtn() {
    $('ic-btn-sound').textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on';
  }
  $('ic-btn-sound').addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    syncSoundBtn();
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  syncSoundBtn();
  $('ic-btn-voice').addEventListener('click', function () {
    ttsEnabled = !ttsEnabled;
    $('ic-btn-voice').textContent = ttsEnabled ? '🗣 Voice on' : '🗣 Voice off';
    if (ttsEnabled) speak('Voice announcements on. ' + SETTINGS.catchphrase);
    else { try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {} }
  });
  $('ic-btn-session').addEventListener('click', function () {
    $('ic-session').classList.add('hidden');
  });

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      scoops: state.scoops, stageIndex: state.stageIndex,
      levelUps: state.levelUps, likes: state.likes,
      likeMilestones: state.likeMilestones, board: state.board,
      roses: state.roses, totalShares: state.totalShares,
      totalFollows: state.totalFollows, totalGifts: state.totalGifts,
      featuredFlavour: state.featuredFlavour,
      goldenNextAt: state.goldenNextAt, goldenWinner: state.goldenWinner,
      goldenWins: state.goldenWins, comboBest: state.comboBest,
      milestone100: state.milestone100, milestone500: state.milestone500,
      likeGoalIdx: state.likeGoalIdx, followGoal: state.followGoal
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(); // no expiry: progress survives across sessions
  if (saved) {
    state.scoops = saved.scoops || 0;
    state.stageIndex = Math.min(SETTINGS.stages.length - 1, saved.stageIndex || 0);
    state.levelUps = saved.levelUps || 0;
    state.likes = saved.likes || 0;
    state.likeMilestones = saved.likeMilestones || 0;
    state.board = saved.board || {};
    state.roses = saved.roses || [];
    state.totalShares = saved.totalShares || 0;
    state.totalFollows = saved.totalFollows || 0;
    state.totalGifts = saved.totalGifts || 0;
    if (SETTINGS.flavours.indexOf(saved.featuredFlavour) !== -1) {
      state.featuredFlavour = saved.featuredFlavour;
    }
    state.goldenNextAt = saved.goldenNextAt || SETTINGS.goldenEvery;
    state.goldenWinner = saved.goldenWinner || null;
    state.goldenWins = saved.goldenWins || 0;
    state.comboBest = saved.comboBest || 0;
    state.milestone100 = saved.milestone100 || 0;
    state.milestone500 = saved.milestone500 || 0;
    state.likeGoalIdx = saved.likeGoalIdx || 0;
    state.followGoal = saved.followGoal || SETTINGS.followGoalStep;
    if (state.scoops > 0) {
      announce('🍦 Welcome back! Mya kept scooping — ' +
        TikLive.fmtNum(state.scoops) + ' scoops sold so far!');
    }
  }
  draw();
  render();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      state = freshState();
      store.clear();
      $('ic-party').classList.add('hidden');
      $('ic-alert').classList.add('hidden');
      $('ic-bubble').classList.add('hidden');
      $('ic-combo').classList.add('hidden');
      $('ic-golden').classList.add('hidden');
      $('ic-command').classList.add('hidden');
      $('ic-attract').classList.add('hidden');
      particles = []; arcs = [];
      $('ic-feed').innerHTML = '';
      feed = TikLive.feed(4);
      $('ic-feed').appendChild(feed.root);
      announce('Mya is scooping! Share the live to sell a scoop 🍦');
      draw();
      render();
    },
    getState: function () {
      var s = stage();
      return {
        game: SETTINGS.gameId,
        scoops: state.scoops,
        level: state.stageIndex + 1,
        stage: s.name,
        goal: s.goal,
        scoopsToGo: Math.max(0, s.goal - state.scoops),
        levelUps: state.levelUps,
        likes: state.likes,
        likeMilestones: state.likeMilestones,
        freeze: Math.round(state.freeze),
        queue: state.queue.map(function (q) { return q.name; }),
        rosesInQueue: state.queue.filter(function (q) {
          return q.roseUntil > now();
        }).length,
        topScooper: Object.keys(state.board).sort(function (a, b) {
          return state.board[b] - state.board[a];
        })[0] || null,
        lastFlavour: state.lastFlavour,
        lastEvent: state.lastEvent,
        totalShares: state.totalShares, totalFollows: state.totalFollows,
        totalGifts: state.totalGifts, totalComments: state.totalComments,
        totalJoins: state.totalJoins,
        combo: state.combo, comboBest: state.comboBest,
        goldenArmed: state.goldenArmed, goldenWinner: state.goldenWinner,
        goldenWins: state.goldenWins, goldenNextAt: state.goldenNextAt,
        featuredFlavour: state.featuredFlavour,
        milestone100: state.milestone100, milestone500: state.milestone500,
        followGoal: state.followGoal,
        likeGoal: SETTINGS.likeGoals[Math.min(state.likeGoalIdx, SETTINGS.likeGoals.length - 1)],
        attract: state.attract,
        weather: weatherOverride || (now() < state.weatherUntil ? state.weather : null),
        sessionScoops: state.sessionScoops,
        biggestGift: state.biggestGift,
        muted: TikLive.audio.isMuted(), tts: ttsEnabled,
        clean: document.body.classList.contains('ic-clean')
      };
    }
  });
})();
