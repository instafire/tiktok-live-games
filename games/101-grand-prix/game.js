/* Grand Prix — F1-style viewer race as a top-down canvas stand-in.
   Comment to claim a car; small gifts = DRS, medium = nitro, large =
   rocket overtake. First car home after the set laps wins; the
   timing tower shows live gaps. Bots fill the grid so a race always
   finishes, even in an empty room. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '101-grand-prix',
    // Race structure (suggested defaults — not stated on the page).
    lapsPerRace: 3,               // prompt suggested default: 3 laps
    trackUnitsPerLap: 1000,
    baseSpeed: 365,               // TEST-SCALED units/s (real: ~14 for a
                                  // 3–5 minute race at 1000 units/lap)
    skillSpread: 0.07,            // per-car pace variance ±7% (seeded)
    gridSize: 8,                  // prompt suggested 8–12 cars on track
    gridMs: 2200,                 // TEST-SHORTENED (real: 10000 grid+lights)
    ceremonyMs: 6500,             // TEST-SHORTENED (real: 15000 podium)
    raceTimerMs: 30000,           // TEST-SHORTENED (real: 300000 = 5 min;
                                  // on expiry the furthest car wins)
    autoRace: true,               // unattended fallback: grid -> lights ->
                                  // race -> podium loops on its own.
                                  // false = wait for the streamer button.
    joinWord: '',                 // '' = any comment claims a car;
                                  // set e.g. 'race' to require that word
    gridOrder: 'previous',        // 'previous' = last winner on pole;
                                  // 'random' = seeded shuffle
    // Gift -> boost mapping (suggested defaults, not on the page).
    drsMult: 1.25,                // small gift: +25% speed
    nitroMult: 1.50,              // medium gift: +50% + flame trail
    rocketMult: 1.50,             // large gift: surge + auto-overtake
    rocketJump: 18,               // units ahead of the car in front
    rocketLeaderSurge: 90,        // rocket jump when already leading
    boostMs: 2600,                // TEST-SHORTENED (real: 5000 per boost)
    maxActiveBoosts: 3,           // boost charges cap; extras queue FIFO
                                  // and carry over — paid gifts never drop
    rocketCooldownMs: 2000,       // TEST-SHORTENED (real: 10000 global;
                                  // rockets on cooldown wait in queue)
    giftGapMs: 220,               // min gap between gift effects (FIFO)
    sabotageEnabled: false,       // flip true: a rocket also spins the car
                                  // ahead (slows it) — prompt lists
                                  // sabotage as a streamer toggle
    sabotageMult: 0.55,
    sabotageMs: 2000,
    // Likes / share / follow (suggested defaults).
    likesPerBoost: 50,            // 50 likes = +5% speed, batched per viewer
    likeBoostMult: 1.05,
    shareBoostMult: 1.15,         // slipstream +15%
    followPermBonus: 0.02,        // pit crew: +2% permanent this race
    fuelDrain: 85,                // fuel % burned over a full race;
                                  // pit crew slows the drain
    photoFinishSec: 0.5,          // gap under this = photo finish replay
    rngSeed: 101,                 // seeded pace/grid; advances per race.
    randomizeSeedOnLoad: false,   // flip true for a fresh pattern
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var BOT_NAMES = ['Bot Vega', 'Bot Rio', 'Bot Kimi', 'Bot Ayrton',
    'Bot Mika', 'Bot Prost', 'Bot Senna', 'Bot Fangio', 'Bot Clark',
    'Bot Lauda', 'Bot Hunt', 'Bot Moss'];
  var CAR_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b',
    '#a855f7', '#ec4899', '#06b6d4', '#f97316', '#84cc16', '#eab308',
    '#6366f1', '#14b8a6'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'grid',              // grid -> race -> ceremony -> grid …
      raceNumber: 1,
      cars: [],                   // grid slots, in grid order
      queue: [],                  // viewer names waiting for next race
      pendingByName: {},          // name -> [boost kinds] banked (gifts
                                  // during ceremony / while queued)
      permByName: {},             // name -> permanent bonus banked
      likeBank: {},               // name -> likes toward next boost
      sponsors: {},               // name -> coins this race
      wins: {},                   // name -> race wins (persisted)
      viewers: {},
      giftQueue: [],              // pending gift effects, never dropped
      lastGiftAt: 0,
      rocketReadyAt: 0,
      phaseEndsAt: 0,
      raceStartedAt: 0,
      raceEndsAt: 0,
      paused: false,
      winner: null,
      photoFinish: false,
      finishGapSec: null,
      lastOrderKey: '',
      lastEvent: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      racesRun: 0,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var sponsorsBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var winsBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var fuelBar = TikLive.progressBar('⛽ LEADER FUEL');
  var boostBar = TikLive.progressBar('🚀 LEADER BOOST');
  var $ = function (id) { return document.getElementById(id); };
  $('gp-feed').appendChild(feed.root);
  $('gp-sponsors').appendChild(sponsorsBoard.root);
  $('gp-wins').appendChild(winsBoard.root);
  $('gp-fuel-bar').appendChild(fuelBar.root);
  $('gp-boost-bar').appendChild(boostBar.root);
  var canvas = $('gp-canvas');
  var ctx = canvas.getContext('2d');
  var imgCache = {};

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('gp-moment').textContent = t; }
  function setStatus(t) { $('gp-status').textContent = t; }
  function now() { return Date.now(); }
  function rng() { // mulberry32
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function totalDist() { return SETTINGS.lapsPerRace * SETTINGS.trackUnitsPerLap; }
  function burst(emoji) {
    var fx = $('gp-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'gp-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function carOf(name) {
    for (var i = 0; i < state.cars.length; i++) {
      if (state.cars[i].name === name && !state.cars[i].isBot) return state.cars[i];
    }
    return null;
  }
  function order() {
    return state.cars.slice().sort(function (a, b) { return b.dist - a.dist; });
  }
  function fuelOf(car) {
    var frac = Math.max(0, Math.min(1, car.dist / totalDist()));
    var drain = SETTINGS.fuelDrain * (car.pitCrew ? 0.8 : 1);
    return Math.max(0, Math.round(100 - frac * drain));
  }
  function boostMult(car, t) {
    var m = 1;
    car.boosts.forEach(function (b) { if (t < b.until) m *= b.mult; });
    if (car.slowUntil && t < car.slowUntil) m *= SETTINGS.sabotageMult;
    return Math.min(2.4, m);
  }

  // ------------------------------------------------------------ grid / race flow
  function makeCar(name, isBot, slot) {
    return {
      name: name, isBot: !!isBot, slot: slot,
      color: CAR_COLORS[slot % CAR_COLORS.length],
      number: slot + 1,
      dist: -slot * 30,
      skill: 1 + (rng() * 2 - 1) * SETTINGS.skillSpread,
      boosts: [], pendingBoosts: [], slowUntil: 0,
      pitCrew: false, permBonus: 0, finishedAt: 0
    };
  }
  function setupGrid() {
    state.phase = 'grid';
    state.winner = null;
    state.photoFinish = false;
    state.finishGapSec = null;
    state.sponsors = {};
    state.lastOrderKey = '';
    var entrants = state.queue.splice(0, SETTINGS.gridSize);
    // Banked gift boosts reserve a slot too (paid gifts never drop).
    Object.keys(state.pendingByName).forEach(function (n) {
      if (entrants.indexOf(n) === -1 && entrants.length < SETTINGS.gridSize) {
        entrants.push(n);
      }
    });
    if (SETTINGS.gridOrder === 'previous' && state.lastWinner &&
        entrants.indexOf(state.lastWinner) !== -1) {
      entrants.splice(entrants.indexOf(state.lastWinner), 1);
      entrants.unshift(state.lastWinner);
    } else if (SETTINGS.gridOrder === 'random') {
      for (var i = entrants.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var tmp = entrants[i]; entrants[i] = entrants[j]; entrants[j] = tmp;
      }
    }
    state.cars = [];
    for (var s = 0; s < SETTINGS.gridSize; s++) {
      if (s < entrants.length) {
        var car = makeCar(entrants[s], false, s);
        car.pendingBoosts = state.pendingByName[entrants[s]] || [];
        delete state.pendingByName[entrants[s]];
        car.permBonus = state.permByName[entrants[s]] || 0;
        car.pitCrew = car.permBonus > 0;
        delete state.permByName[entrants[s]];
        state.cars.push(car);
      } else {
        state.cars.push(makeCar(BOT_NAMES[s % BOT_NAMES.length], true, s));
      }
    }
    state.phaseEndsAt = SETTINGS.autoRace ? now() + SETTINGS.gridMs : Infinity;
    $('gp-ceremony').classList.add('hidden');
    $('gp-lights').classList.remove('hidden');
    feed.push({ viewer: null, text: '🏎️ Race #' + state.raceNumber +
      ' grid set — comment to claim a bot car before lights out!' });
    setStatus('🏎️ On the grid! Comment to claim a car — ' +
      SETTINGS.lapsPerRace + ' laps, first home wins!');
    setMoment('🚦 Lights coming up… gifts load DRS, nitro and rockets!');
    renderAll();
  }
  function lightsOut() {
    if (state.phase !== 'grid') return;
    state.phase = 'race';
    state.raceStartedAt = now();
    state.raceEndsAt = now() + SETTINGS.raceTimerMs;
    var lights = $('gp-lights').children;
    for (var i = 0; i < lights.length; i++) {
      lights[i].className = 'go';
    }
    setTimeout(function () { $('gp-lights').classList.add('hidden'); }, 800);
    setStatus('🟢 LIGHTS OUT! ' + SETTINGS.lapsPerRace +
      ' laps — gifts boost your driver!');
    setMoment('🏁 Away we go! Small = DRS · medium = nitro · large = rocket!');
    TikLive.audio.fanfare();
    burst('🟢');
    renderAll();
  }
  function finishRace(reason) {
    if (state.phase !== 'race') return;
    var ord = order();
    var winner = ord[0];
    var second = ord[1];
    state.phase = 'ceremony';
    state.winner = winner.name;
    state.lastWinner = winner.isBot ? null : winner.name;
    state.racesRun++;
    if (second) {
      var gapDist = Math.max(0, winner.dist - second.dist);
      var speed = Math.max(1, SETTINGS.baseSpeed * second.skill);
      state.finishGapSec = Math.round((gapDist / speed) * 100) / 100;
      state.photoFinish = state.finishGapSec < SETTINGS.photoFinishSec;
    }
    if (!winner.isBot) state.wins[winner.name] = (state.wins[winner.name] || 0) + 1;
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    var sponsors = Object.keys(state.sponsors).sort(function (a, b) {
      return state.sponsors[b] - state.sponsors[a];
    });
    var cer = $('gp-ceremony');
    $('gp-ceremony-title').textContent = '🏆 ' + winner.name + ' WINS!';
    $('gp-ceremony-face').innerHTML = state.viewers[winner.name]
      ? TikLive.avatarHTML(state.viewers[winner.name], 190) : '';
    $('gp-ceremony-sub').textContent =
      (reason === 'timer'
        ? '⏱️ Race timer expired — furthest car takes it. '
        : '🏁 First across the line after ' + SETTINGS.lapsPerRace + ' laps! ') +
      (state.photoFinish
        ? '📸 PHOTO FINISH — ' + second.name + ' just ' + state.finishGapSec +
          's behind! Replay shows ' + winner.name + ' by a nose. '
        : second ? second.name + ' P2, +' + state.finishGapSec + 's. ' : '') +
      (sponsors.length ? 'Top sponsor: ' + sponsors[0] + ' (' +
        state.sponsors[sponsors[0]] + ' coins). ' : '') +
      'Race #' + (state.raceNumber + 1) + ' grid forming' +
      (state.queue.length ? ' — ' + state.queue.length + ' queued driver(s) in first!' : '!');
    var medals = ['🥇', '🥈', '🥉'];
    $('gp-ceremony-stand').innerHTML = ord.slice(0, 3).map(function (car, i) {
      return '<div class="gp-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="gp-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[car.name] ? TikLive.avatarHTML(state.viewers[car.name], 60) : '') +
        '<span class="gp-stand-name">' + TikLive.escapeHtml(car.name) + '</span>' +
        '<span class="gp-stand-val">P' + (i + 1) + ' · lap ' +
        Math.min(SETTINGS.lapsPerRace, Math.floor(Math.max(0, car.dist) /
          SETTINGS.trackUnitsPerLap) + 1) + '</span></div>';
    }).join('');
    cer.classList.remove('hidden');
    $('gp-last').innerHTML = (state.viewers[winner.name]
      ? TikLive.avatarHTML(state.viewers[winner.name], 52) : '') +
      '<span>🏆 <b>' + TikLive.escapeHtml(winner.name) + '</b> wins race #' +
      state.raceNumber + (state.photoFinish ? ' in a 📸 photo finish!' : '!') +
      '</span>';
    setMoment('🏆 ' + winner.name + ' takes the trophy!');
    feed.push({ viewer: null, text: '🏆 ' + winner.name + ' wins race #' +
      state.raceNumber + (state.photoFinish ? ' (photo finish!)' : '') + '.' });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }

  // ------------------------------------------------------------ claiming + boosts
  // Claim a bot slot for a viewer. During the race the last-place bot
  // hands over its car (and its distance) so a paid gift always lands.
  function claimCar(viewer) {
    rememberViewer(viewer);
    var existing = carOf(viewer.name);
    if (existing) return existing;
    if (state.phase === 'ceremony') {
      if (state.queue.indexOf(viewer.name) === -1) state.queue.push(viewer.name);
      return null;
    }
    var bots = state.cars.filter(function (c) { return c.isBot; });
    if (!bots.length) {
      if (state.queue.indexOf(viewer.name) === -1) state.queue.push(viewer.name);
      return null;
    }
    var target = state.phase === 'race'
      ? bots.sort(function (a, b) { return a.dist - b.dist; })[0]
      : bots[bots.length - 1];
    target.name = viewer.name;
    target.isBot = false;
    target.pendingBoosts = (state.pendingByName[viewer.name] || [])
      .concat(target.pendingBoosts);
    delete state.pendingByName[viewer.name];
    if (state.permByName[viewer.name]) {
      target.permBonus = state.permByName[viewer.name];
      target.pitCrew = true;
      delete state.permByName[viewer.name];
    }
    var qi = state.queue.indexOf(viewer.name);
    if (qi !== -1) state.queue.splice(qi, 1);
    feed.push({ viewer: viewer, text: '🏎️ claimed car #' + target.number +
      ' (' + target.color + ')!' });
    setMoment('🏎️ ' + viewer.name + ' is on the grid in car #' + target.number + '!');
    TikLive.audio.pop();
    return target;
  }
  function queueBoost(name, kind) {
    var car = carOf(name);
    if (car) { car.pendingBoosts.push(kind); return; }
    if (!state.pendingByName[name]) state.pendingByName[name] = [];
    state.pendingByName[name].push(kind);
    if (state.queue.indexOf(name) === -1) state.queue.push(name);
  }
  function applyBoost(car, kind, t) {
    var mult = kind === 'drs' ? SETTINGS.drsMult
      : kind === 'nitro' ? SETTINGS.nitroMult
      : kind === 'rocket' ? SETTINGS.rocketMult
      : kind === 'slipstream' ? SETTINGS.shareBoostMult
      : SETTINGS.likeBoostMult;
    car.boosts.push({ kind: kind, mult: mult, until: t + SETTINGS.boostMs });
    if (kind === 'rocket') {
      var ord = order();
      var idx = ord.indexOf(car);
      if (idx > 0) {
        var ahead = ord[idx - 1];
        car.dist = Math.min(totalDist() - 1, ahead.dist + SETTINGS.rocketJump);
        if (SETTINGS.sabotageEnabled) ahead.slowUntil = t + SETTINGS.sabotageMs;
        feed.push({ viewer: state.viewers[car.name] || null,
          text: '🚀 ROCKET! ' + car.name + ' blasts past ' + ahead.name + '!' });
        setMoment('🚀 ' + car.name + ' rockets past ' + ahead.name + '!');
      } else {
        car.dist = Math.min(totalDist() - 1, car.dist + SETTINGS.rocketLeaderSurge);
        feed.push({ viewer: state.viewers[car.name] || null,
          text: '🚀 ROCKET surge — leader ' + car.name + ' stretches away!' });
        setMoment('🚀 Leader ' + car.name + ' rockets clear!');
      }
      TikLive.audio.chaChing();
      burst('🚀');
    } else if (kind === 'nitro') {
      feed.push({ viewer: state.viewers[car.name] || null,
        text: '🔥 NITRO for ' + car.name + ' (+50%)!' });
      setMoment('🔥 ' + car.name + ' hits the nitro!');
      TikLive.audio.beep(880, 160);
    } else if (kind === 'drs') {
      feed.push({ viewer: state.viewers[car.name] || null,
        text: '🪽 DRS open for ' + car.name + ' (+25%)!' });
      TikLive.audio.beep(660, 120);
    } else if (kind === 'slipstream') {
      feed.push({ viewer: state.viewers[car.name] || null,
        text: '💨 Slipstream boost for ' + car.name + ' (+15%)!' });
      TikLive.audio.pop();
    } else {
      feed.push({ viewer: state.viewers[car.name] || null,
        text: '❤️ Like boost for ' + car.name + ' (+5%)!' });
    }
    state.lastEvent = { type: 'boost', kind: kind, name: car.name };
  }
  function promoteBoosts(t) {
    state.cars.forEach(function (car) {
      car.boosts = car.boosts.filter(function (b) { return t < b.until; });
      while (car.pendingBoosts.length &&
             car.boosts.length < SETTINGS.maxActiveBoosts) {
        var kind = car.pendingBoosts[0];
        if (kind === 'rocket' && t < state.rocketReadyAt) break;
        car.pendingBoosts.shift();
        if (kind === 'rocket') state.rocketReadyAt = t + SETTINGS.rocketCooldownMs;
        applyBoost(car, kind, t);
      }
    });
  }
  function processGiftQueue() {
    if (!state.giftQueue.length) return;
    var t = now();
    if (t - state.lastGiftAt < SETTINGS.giftGapMs) return;
    var ev = state.giftQueue.shift();
    state.lastGiftAt = t;
    var car = claimCar(ev.viewer);
    var kind = ev.tier === 'large' ? 'rocket'
      : ev.tier === 'medium' ? 'nitro' : 'drs';
    if (car) car.pendingBoosts.push(kind);
    else queueBoost(ev.viewer.name, kind); // queued for next race, never dropped
    feed.push({ viewer: ev.viewer, text: '🎁 ' + ev.coins + ' coins → ' +
      kind.toUpperCase() + (car ? ' for car #' + car.number : ' banked for next race') });
    TikLive.audio.chaChing();
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var ord = order();
    var leader = ord[0];
    var lap = leader
      ? Math.min(SETTINGS.lapsPerRace,
          Math.floor(Math.max(0, leader.dist) / SETTINGS.trackUnitsPerLap) + 1)
      : 1;
    $('gp-lap').textContent = state.phase === 'grid'
      ? '– / ' + SETTINGS.lapsPerRace : lap + ' / ' + SETTINGS.lapsPerRace;
    $('gp-leader').textContent = leader ? leader.name : '—';
    var secs = state.phase === 'race'
      ? Math.max(0, Math.floor((now() - state.raceStartedAt) / 1000)) : 0;
    $('gp-timer').textContent = Math.floor(secs / 60) + ':' +
      ('0' + (secs % 60)).slice(-2);
    var humans = state.cars.filter(function (c) { return !c.isBot; }).length;
    $('gp-grid-count').textContent = humans + ' + ' +
      (state.cars.length - humans) + ' bots';
    if (leader) {
      fuelBar.set(fuelOf(leader), 100);
      fuelBar.setLabel('⛽ ' + leader.name + ' FUEL' +
        (leader.pitCrew ? ' (pit crew)' : ''));
      var t = now();
      var active = leader.boosts.filter(function (b) { return t < b.until; }).length;
      boostBar.set(active, SETTINGS.maxActiveBoosts);
      boostBar.setLabel('🚀 ' + leader.name + ' BOOST ×' +
        boostMult(leader, t).toFixed(2) +
        (leader.pendingBoosts.length
          ? ' (+' + leader.pendingBoosts.length + ' queued)' : ''));
    }
    var banner = $('gp-banner');
    banner.className = state.phase === 'race' ? 'race'
      : state.phase === 'ceremony' ? 'ceremony' : '';
    banner.textContent = state.paused ? '⏸️ PAUSED — streamer hold'
      : state.phase === 'grid'
        ? '💬 COMMENT TO CLAIM YOUR CAR — race #' + state.raceNumber + '!'
      : state.phase === 'race'
        ? '🏁 LAP ' + lap + '/' + SETTINGS.lapsPerRace + ' — ' +
          (leader ? leader.name : '') + ' leads!'
      : '🏆 ' + (state.winner || '') + ' WINS RACE #' + state.raceNumber + '!';
    // Timing tower with live gaps.
    var t2 = now();
    var html = '<div class="gp-tower-title">⏱️ TIMING TOWER</div>';
    ord.forEach(function (car, i) {
      var gap = i === 0 ? 'LEADER'
        : '+' + ((leader.dist - car.dist) /
            Math.max(1, SETTINGS.baseSpeed * car.skill)).toFixed(1) + 's';
      var tag = car.boosts.some(function (b) { return t2 < b.until && b.kind === 'rocket'; })
        ? ' 🚀'
        : car.boosts.some(function (b) { return t2 < b.until && b.kind === 'nitro'; })
          ? ' 🔥'
          : car.boosts.some(function (b) { return t2 < b.until; }) ? ' 🪽' : '';
      html += '<div class="gp-tower-row' + (i === 0 ? ' leader' : '') + '">' +
        '<span class="gp-tower-pos">P' + (i + 1) + '</span>' +
        TikLive.avatarHTML(state.viewers[car.name] ||
          { name: car.name, photoUrl: '' }, 34) +
        '<span class="gp-tower-name">' + TikLive.escapeHtml(car.name) + tag + '</span>' +
        '<span class="gp-tower-gap">' + gap + '</span></div>';
    });
    $('gp-tower').innerHTML = html;
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    sponsorsBoard.render(rows(state.sponsors));
    winsBoard.render(rows(state.wins));
  }
  function renderAll() { renderHud(); renderBoards(); draw(); }

  function draw() {
    var W = canvas.width, H = canvas.height;
    var cx = 630, cy = 475, rx = 295, ry = 335;
    ctx.clearRect(0, 0, W, H);
    // Grass stripes.
    for (var g = 0; g < 10; g++) {
      ctx.fillStyle = g % 2 ? '#166534' : '#14532d';
      ctx.fillRect(0, g * H / 10, W, H / 10 + 1);
    }
    // Grandstand with tiered seats and a roof casting shade on the crowd.
    ctx.fillStyle = '#0d1622';
    ctx.fillRect(344, 5, 674, 92);
    for (var row = 0; row < 3; row++) {
      ctx.fillStyle = '#314057';
      ctx.fillRect(351, 23 + row * 23, 660, 19);
      for (var seat = 0; seat < 30; seat++) {
        var seatX = 360 + seat * 22;
        var seatY = 30 + row * 23;
        ctx.fillStyle = CAR_COLORS[(seat * 3 + row) % CAR_COLORS.length];
        ctx.fillRect(seatX - 5, seatY, 10, 9);
        ctx.fillStyle = '#f6d8b6';
        ctx.beginPath(); ctx.arc(seatX, seatY - 2, 3.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.fillStyle = '#8297b3';
    ctx.fillRect(340, 6, 683, 12);
    ctx.fillStyle = '#d6e3ef';
    ctx.fillRect(340, 6, 683, 3);
    // Track: kerbs then asphalt.
    function ellipse(rx2, ry2, width, style, dash) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx2, ry2, 0, 0, Math.PI * 2);
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      ctx.setLineDash(dash || []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ellipse(rx, ry, 168, '#dc2626', [46, 46]);
    ellipse(rx, ry, 168, '#f8fafc', [0, 46, 46, 0]);
    var asphalt = ctx.createLinearGradient(0, 100, W, H);
    asphalt.addColorStop(0, '#505965'); asphalt.addColorStop(.58, '#354152'); asphalt.addColorStop(1, '#252d3a');
    ellipse(rx, ry, 150, asphalt);
    ellipse(rx + 43, ry + 43, 15, 'rgba(10,18,29,.26)');
    ellipse(rx - 31, ry - 31, 11, 'rgba(10,18,29,.22)');
    ellipse(rx - 75, ry - 75, 4, 'rgba(255,255,255,.5)');
    ellipse(rx + 75, ry + 75, 4, 'rgba(255,255,255,.5)');
    // Start/finish chequers at the bottom of the loop.
    for (var s = 0; s < 8; s++) {
      for (var r2 = 0; r2 < 2; r2++) {
        ctx.fillStyle = (s + r2) % 2 ? '#111827' : '#f8fafc';
        ctx.fillRect(cx - 8 + r2 * 16, cy + ry - 75 + s * 19, 16, 19);
      }
    }
    // Tyre stacks.
    [[cx - rx - 95, cy - ry + 40], [cx + rx + 60, cy - ry + 40],
     [cx - rx - 95, cy + ry - 70], [cx + rx + 60, cy + ry - 70]].forEach(function (p) {
      for (var i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(p[0], p[1] + i * 26, 17, 0, 7);
        ctx.fillStyle = '#1f2937'; ctx.fill();
        ctx.lineWidth = 5; ctx.strokeStyle = CAR_COLORS[i % 3]; ctx.stroke();
      }
    });
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏁 GRAND PRIX', cx, cy - 16);
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ctx.fillText(SETTINGS.lapsPerRace + ' laps · first home wins', cx, cy + 24);
    // Cars, back-markers first so the leader draws on top.
    var t = now();
    var positions = order();
    positions.slice().reverse().forEach(function (car) {
      var frac = ((car.dist % SETTINGS.trackUnitsPerLap) +
        SETTINGS.trackUnitsPerLap) % SETTINGS.trackUnitsPerLap /
        SETTINGS.trackUnitsPerLap;
      var ang = Math.PI / 2 - frac * Math.PI * 2; // start at bottom, run CCW
      var lane = ((car.slot % 3) - 1) * 38;
      var x = cx + (rx + lane) * Math.cos(ang);
      var y = cy + (ry + lane) * Math.sin(ang);
      var tx = (rx + lane) * Math.sin(ang);
      var ty = -(ry + lane) * Math.cos(ang);
      var heading = Math.atan2(ty, tx);
      var flaming = car.boosts.some(function (b) {
        return t < b.until && (b.kind === 'nitro' || b.kind === 'rocket');
      });
      var drs = car.boosts.some(function (b) {
        return t < b.until && b.kind === 'drs';
      });
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(heading);
      if (flaming) {
        var thrust = 49 + 19 * Math.sin(t / 32 + car.slot);
        var plume = ctx.createLinearGradient(-42 - thrust, 0, -40, 0);
        plume.addColorStop(0, 'rgba(251,91,50,0)');
        plume.addColorStop(.55, '#ff8729');
        plume.addColorStop(1, '#e0faff');
        ctx.fillStyle = plume;
        ctx.beginPath();
        ctx.moveTo(-41, -9);
        ctx.quadraticCurveTo(-68, -12, -42 - thrust, 2);
        ctx.quadraticCurveTo(-60, 12, -41, 9);
        ctx.fill();
      }
      // Body and an aerodynamic nose framed by the front wing.
      var bodyColor = ctx.createLinearGradient(0, -21, 0, 22);
      bodyColor.addColorStop(0, '#dce6ef');
      bodyColor.addColorStop(.18, car.color);
      bodyColor.addColorStop(.81, car.color);
      bodyColor.addColorStop(1, '#131e31');
      ctx.fillStyle = bodyColor;
      ctx.strokeStyle = 'rgba(0,0,0,.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-40, -19, 80, 38, 14);
      ctx.fill(); ctx.stroke();
      // Nose + rear wing (DRS flap opens flat).
      ctx.fillRect(34, -7, 22, 14);
      ctx.fillStyle = '#111827';
      ctx.fillRect(48, -17, 8, 34);
      ctx.fillRect(-46, drs ? -24 : -20, 10, drs ? 48 : 40);
      ctx.fillStyle = '#b3d5ed';
      ctx.fillRect(drs ? -43 : -45, -16, 2, 32);
      ctx.fillRect(49, -14, 2, 28);
      // Wheels.
      ctx.fillStyle = '#030712';
      [[26, -24], [26, 16], [-30, -24], [-30, 16]].forEach(function (w) {
        ctx.beginPath(); ctx.roundRect(w[0], w[1], 18, 9, 4); ctx.fill();
      });
      // Cockpit: driver photo or initial.
      var viewer = state.viewers[car.name];
      ctx.beginPath(); ctx.arc(2, 0, 17, 0, 7);
      ctx.fillStyle = '#f8fafc'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = car.color; ctx.stroke();
      var drewPhoto = false;
      if (viewer && viewer.photoUrl) {
        var img = imgCache[viewer.photoUrl];
        if (!img) {
          img = new Image();
          img.src = viewer.photoUrl;
          img.onerror = function () { imgCache[viewer.photoUrl] = null; };
          imgCache[viewer.photoUrl] = img;
        }
        if (img && img.complete && img.naturalWidth) {
          ctx.save();
          ctx.beginPath(); ctx.arc(2, 0, 15, 0, 7); ctx.clip();
          ctx.drawImage(img, -13, -15, 30, 30);
          ctx.restore();
          drewPhoto = true;
        }
      }
      if (!drewPhoto) {
        ctx.fillStyle = '#111827';
        ctx.font = '900 19px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText((car.name.trim().charAt(0) || '?').toUpperCase(), 2, 7);
      }
      ctx.fillStyle = '#fff';
      ctx.font = '900 17px system-ui, sans-serif';
      ctx.fillText('#' + car.number, -24, 6);
      ctx.restore();
      // Name tag (upright) — humans and the leader only, so the
      // grid pack stays readable.
      if (car.isBot && positions[0] !== car) return;
      ctx.font = '800 21px system-ui, sans-serif';
      ctx.textAlign = 'center';
      var label = car.name + (car.isBot ? '' : ' ⭐');
      var wdt = ctx.measureText(label).width + 18;
      ctx.fillStyle = 'rgba(3,7,18,.72)';
      ctx.beginPath(); ctx.roundRect(x - wdt / 2, y - 58, wdt, 30, 9); ctx.fill();
      ctx.fillStyle = car.isBot ? '#d1d5db' : '#fde68a';
      ctx.fillText(label, x, y - 36);
    });
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ raceNumber: state.raceNumber, wins: state.wins,
      racesRun: state.racesRun });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.raceNumber = saved.raceNumber || 1;
    state.wins = saved.wins || {};
    state.racesRun = saved.racesRun || 0;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (SETTINGS.joinWord && words.indexOf(SETTINGS.joinWord) === -1) {
      if (state.cooldowns.check('hint:' + ev.viewer.name, 4000)) {
        feed.push({ viewer: ev.viewer, text: '🏎️ comment ' +
          SETTINGS.joinWord.toUpperCase() + ' to claim a car!' });
      }
      return;
    }
    var had = !!carOf(ev.viewer.name);
    var car = claimCar(ev.viewer);
    if (!car && state.cooldowns.check('queue:' + ev.viewer.name, 4000)) {
      feed.push({ viewer: ev.viewer,
        text: '🏁 queued for race #' + (state.raceNumber + 1) + '!' });
    } else if (car && had &&
        state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) {
      feed.push({ viewer: ev.viewer, text: '📻 "' + ev.text.slice(0, 40) + '"' });
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    var name = ev.viewer.name;
    state.likeBank[name] = (state.likeBank[name] || 0) + (ev.count || 1);
    while (state.likeBank[name] >= SETTINGS.likesPerBoost) {
      state.likeBank[name] -= SETTINGS.likesPerBoost;
      var car = carOf(name);
      if (car) car.pendingBoosts.push('likes');
      else queueBoost(name, 'likes'); // banked until they claim a car
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    state.sponsors[ev.viewer.name] =
      (state.sponsors[ev.viewer.name] || 0) + (ev.coins || 0);
    state.giftQueue.push({ viewer: { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '' }, coins: ev.coins || 0,
      tier: TikLive.tier(ev.coins) });
    renderBoards();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var car = claimCar(ev.viewer);
    if (car) car.pendingBoosts.push('slipstream');
    else queueBoost(ev.viewer.name, 'slipstream');
    feed.push({ viewer: ev.viewer, text: '🔁 shared — slipstream boost!' });
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var car = claimCar(ev.viewer);
    if (car && !car.pitCrew) {
      car.pitCrew = true;
      car.permBonus += SETTINGS.followPermBonus;
      feed.push({ viewer: ev.viewer,
        text: '🔧 followed — pit crew joins car #' + car.number +
          ' (+2% pace, slower fuel burn)!' });
      setMoment('🔧 ' + ev.viewer.name + ' brings a pit crew!');
    } else if (!car) {
      state.permByName[ev.viewer.name] =
        (state.permByName[ev.viewer.name] || 0) + SETTINGS.followPermBonus;
      feed.push({ viewer: ev.viewer,
        text: '🔧 followed — pit crew ready for next race!' });
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer,
      text: '✨ arrived — comment to claim a car! 🏎️' });
    burst('✨');
  });

  // ------------------------------------------------------------ streamer controls
  function streamerStart() {
    if (state.phase === 'grid') lightsOut();
    else if (state.phase === 'ceremony') { state.raceNumber++; setupGrid(); }
  }
  function streamerNext() {
    if (state.phase === 'race') finishRace('streamer');
    else streamerStart();
  }
  $('gp-btn-start').addEventListener('click', streamerStart);
  $('gp-btn-next').addEventListener('click', streamerNext);
  $('gp-btn-pause').addEventListener('click', function () {
    state.paused = !state.paused;
    this.textContent = state.paused ? '▶️ Resume' : '⏸️ Pause';
    renderHud();
  });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); streamerStart(); }
  });

  // ------------------------------------------------------------ loop
  var lastTick = now();
  var lastHud = 0;
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected() || state.paused) { // freeze race + timers
      if (state.phaseEndsAt !== Infinity) state.phaseEndsAt += dt;
      if (state.raceEndsAt) state.raceEndsAt += dt;
      if (state.raceStartedAt) state.raceStartedAt += dt;
      state.cars.forEach(function (car) {
        car.boosts.forEach(function (b) { b.until += dt; });
        if (car.slowUntil) car.slowUntil += dt;
      });
      return;
    }
    processGiftQueue();
    if (state.phase === 'grid') {
      var lights = $('gp-lights').children;
      var remain = state.phaseEndsAt - t;
      var lit = SETTINGS.autoRace
        ? Math.max(0, Math.min(5,
            5 - Math.floor(remain / (SETTINGS.gridMs / 5))))
        : 0;
      for (var i = 0; i < lights.length; i++) {
        lights[i].className = i < lit ? 'on' : '';
      }
      if (SETTINGS.autoRace && t >= state.phaseEndsAt) lightsOut();
    } else if (state.phase === 'race') {
      promoteBoosts(t);
      state.cars.forEach(function (car) {
        var fuelFactor = fuelOf(car) < 15 ? 0.94 : 1;
        car.dist += SETTINGS.baseSpeed * car.skill *
          (1 + car.permBonus) * boostMult(car, t) * fuelFactor * dt / 1000;
      });
      var ord = order();
      var key = ord.map(function (c) { return c.name; }).join('|');
      if (state.lastOrderKey && key !== state.lastOrderKey &&
          ord[0].name !== state.lastOrderKey.split('|')[0]) {
        feed.push({ viewer: null, text: '👑 ' + ord[0].name +
          ' takes the lead!' });
        setMoment('👑 Lead change — ' + ord[0].name + ' P1!');
        TikLive.audio.beep(990, 140);
      }
      state.lastOrderKey = key;
      if (ord[0].dist >= totalDist()) finishRace('finish');
      else if (t >= state.raceEndsAt) finishRace('timer');
    } else if (state.phase === 'ceremony' && t >= state.phaseEndsAt) {
      state.raceNumber++;
      setupGrid();
    }
    draw();
    if (t - lastHud > 200) { lastHud = t; renderHud(); }
  }, 50);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  setupGrid();
  feed.push({ viewer: null,
    text: '🏎️ Welcome to Grand Prix! Comment to claim a car — gifts = DRS, nitro, rockets!' });

  var demo = [
    ['join', 'Ava', null, 200], ['comment', 'Ava', 'lets go!', 300],
    ['comment', 'Liam', 'mine!', 300], ['comment', 'Maya', 'vroom', 300],
    ['comment', 'Zoe', 'grid please', 300], ['like', 'Ava', 50, 400],
    ['gift', 'Liam', 10, 500], ['share', 'Maya', null, 500],
    ['gift', 'Zoe', 199, 600], ['follow', 'Ethan', null, 500],
    ['gift', 'Ava', 999, 700], ['like', 'Liam', 50, 500],
    ['gift', 'Maya', 10, 600], ['comment', 'Ivy', 'late entry!', 500],
    ['gift', 'Ethan', 199, 700], ['like', 'Zoe', 50, 500],
    ['share', 'Ava', null, 600], ['comment', 'Noah', 'next race!', 500],
    ['gift', 'Ivy', 10, 600], ['comment', 'Ava', 'photo finish?!', 600]
  ];
  window.__tikliveDemoSequence = demo.map(function (d) {
    var ev = { type: d[0], viewer: { name: d[1], photoUrl: '' } };
    if (d[0] === 'comment') ev.text = d[2];
    if (d[0] === 'like') ev.count = d[2];
    if (d[0] === 'gift') ev.coins = d[2];
    return { event: ev, delayMs: d[3] };
  });

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var ord = order();
      return {
        game: SETTINGS.gameId, phase: state.phase,
        raceNumber: state.raceNumber, racesRun: state.racesRun,
        lapsPerRace: SETTINGS.lapsPerRace,
        leader: ord.length ? ord[0].name : null,
        leaderLap: ord.length ? Math.min(SETTINGS.lapsPerRace,
          Math.floor(Math.max(0, ord[0].dist) / SETTINGS.trackUnitsPerLap) + 1) : 0,
        order: ord.map(function (c) {
          return { name: c.name, isBot: c.isBot, dist: Math.round(c.dist),
            boosts: c.boosts.length, pendingBoosts: c.pendingBoosts.length,
            pitCrew: c.pitCrew, fuel: fuelOf(c) };
        }),
        queue: state.queue.slice(),
        giftQueueLength: state.giftQueue.length,
        winner: state.winner, photoFinish: state.photoFinish,
        finishGapSec: state.finishGapSec,
        sponsors: Object.keys(state.sponsors).map(function (n) {
          return { name: n, value: state.sponsors[n] };
        }).sort(function (a, b) { return b.value - a.value; }),
        wins: state.wins, lastEvent: state.lastEvent, paused: state.paused,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('gp-ceremony').classList.add('hidden');
      $('gp-btn-pause').textContent = '⏸️ Pause';
      $('gp-last').textContent =
        '🏁 First car home after 3 laps takes the trophy — the timing tower shows live gaps!';
      store.clear();
      setupGrid();
    }
  });
})();
