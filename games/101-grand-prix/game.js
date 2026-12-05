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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var gpParts = [], gpPrevEvent = null, gpFloat = null;
  var GP_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var GP_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#d6d3d1'];
  var GP_CONF = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#facc15', '#ffffff'];
  function gpHash(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function gpShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    return 'rgb(' + Math.min(255, Math.round(((n >> 16) & 255) * f)) + ',' + Math.min(255, Math.round(((n >> 8) & 255) * f)) + ',' + Math.min(255, Math.round((n & 255) * f)) + ')';
  }
  function gpRR(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function gpCirc(x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  function gpEll(x, y, rx, ry, c, rot) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, 7); ctx.fill(); }
  function gpLine(x1, y1, x2, y2, c, w) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function gpPoly(pts, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); ctx.fill(); }
  function gpPill(cx, cy, text, font, bg, fg) {
    ctx.font = font; var w = ctx.measureText(text).width + 30;
    gpRR(cx - w / 2, cy - 19, w, 38, 19); ctx.fillStyle = bg; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = fg; ctx.fillText(text, cx, cy + 1);
    return w;
  }
  function gpFace(x, y, r, skin, mood, t, seed) {
    gpCirc(x - r, y + r * 0.08, r * 0.23, skin); gpCirc(x + r, y + r * 0.08, r * 0.23, skin);
    gpCirc(x, y, r, skin);
    gpEll(x - r * 0.56, y + r * 0.44, r * 0.25, r * 0.15, 'rgba(244,114,182,.45)');
    gpEll(x + r * 0.56, y + r * 0.44, r * 0.25, r * 0.15, 'rgba(244,114,182,.45)');
    var blink = ((t + seed * 0.43) % 2.9) < 0.11;
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(2.4, r * 0.1); ctx.lineCap = 'round';
    if (mood === 'cheer' || blink) {
      [-1, 1].forEach(function (s) { ctx.beginPath(); ctx.arc(x + s * r * 0.37, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); });
    } else if (mood === 'focus') {
      [-1, 1].forEach(function (s) {
        gpCirc(x + s * r * 0.37, y - r * 0.1, r * 0.13, '#1f2937');
        gpCirc(x + s * r * 0.41, y - r * 0.15, r * 0.045, '#fff');
        gpLine(x + s * r * 0.58, y - r * 0.42, x + s * r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.11));
      });
    } else {
      gpCirc(x - r * 0.37, y - r * 0.12, r * 0.125, '#1f2937'); gpCirc(x + r * 0.37, y - r * 0.12, r * 0.125, '#1f2937');
      gpCirc(x - r * 0.33, y - r * 0.17, r * 0.042, '#fff'); gpCirc(x + r * 0.41, y - r * 0.17, r * 0.042, '#fff');
    }
    gpEll(x, y + r * 0.15, r * 0.09, r * 0.13, gpShade(skin, 0.85));
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = Math.max(2.4, r * 0.1);
    if (mood === 'cheer') {
      ctx.fillStyle = '#7c2d12'; ctx.beginPath(); ctx.arc(x, y + r * 0.34, r * 0.35, 0.08 * Math.PI, 0.92 * Math.PI); ctx.closePath(); ctx.fill();
      gpEll(x, y + r * 0.57, r * 0.18, r * 0.1, '#f472b6');
      ctx.fillStyle = '#fff'; ctx.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'focus') {
      gpEll(x, y + r * 0.52, r * 0.16, r * 0.2, '#7c2d12');
    } else {
      ctx.beginPath(); ctx.arc(x, y + r * 0.3, r * 0.33, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    }
  }
  function gpHair(x, y, r, hair, seed) {
    var style = seed % 5; ctx.fillStyle = hair;
    if (style === 0) { ctx.beginPath(); ctx.arc(x, y - r * 0.34, r * 1.0, Math.PI * 0.94, Math.PI * 2.06); ctx.closePath(); ctx.fill(); }
    else if (style === 1) {
      ctx.beginPath(); ctx.arc(x, y - r * 0.42, r * 0.9, Math.PI, 0); ctx.closePath(); ctx.fill();
      for (var i = -2; i <= 2; i++) gpPoly([[x + i * r * 0.34 - r * 0.16, y - r * 0.8], [x + i * r * 0.34 + r * 0.05, y - r * 1.34], [x + i * r * 0.34 + r * 0.2, y - r * 0.74]], hair);
    } else if (style === 2) {
      gpEll(x - r * 1.02, y + r * 0.4, r * 0.34, r * 1.0, hair); gpEll(x + r * 1.02, y + r * 0.4, r * 0.34, r * 1.0, hair);
      ctx.beginPath(); ctx.arc(x, y - r * 0.38, r * 1.02, Math.PI * 0.92, Math.PI * 2.08); ctx.closePath(); ctx.fill();
      gpCirc(x + r * 0.72, y - r * 0.86, r * 0.19, '#facc15');
    } else if (style === 3) {
      for (var j = 0; j < 7; j++) gpCirc(x - r * 0.78 + j * r * 0.26, y - r * (0.78 + (j % 2) * 0.22), r * 0.34, hair);
    } else {
      ctx.beginPath(); ctx.arc(x, y - r * 0.4, r * 0.98, Math.PI * 0.98, Math.PI * 2.02); ctx.closePath(); ctx.fill();
      gpRR(x - r * 1.0, y - r * 0.66, r * 2.0, r * 0.3, r * 0.14); ctx.fillStyle = '#334155'; ctx.fill();
      gpCirc(x, y - r * 0.51, r * 0.13, '#facc15');
    }
  }
  // Driver in race suit. pose: cheer|clap|wave|idle|trophy
  function gpPerson(x, feetY, h, name, suit, pose, t, opts) {
    opts = opts || {};
    var seed = gpHash(name), skin = GP_SKINS[seed % GP_SKINS.length], hair = GP_HAIR[(seed >> 3) % GP_HAIR.length];
    var suitD = gpShade(suit, 0.55);
    var bob = pose === 'cheer' || pose === 'trophy' ? Math.abs(Math.sin(t * 7 + seed)) * h * 0.045
      : pose === 'clap' ? Math.abs(Math.sin(t * 9 + seed)) * h * 0.02
      : Math.sin(t * 2.2 + seed) * h * 0.008;
    gpEll(x, feetY + 5, h * 0.3, h * 0.045, 'rgba(0,0,0,.45)');
    ctx.save(); ctx.translate(x, feetY - bob);
    var hipY = -h * 0.46, shY = -h * 0.78, headR = h * 0.115, headY = -h * 0.9;
    [-1, 1].forEach(function (s) {
      var fx = s * h * 0.15, fy = 0;
      if (pose === 'cheer') { fx = s * h * 0.2; fy = -Math.max(0, Math.sin(t * 7 + seed + s)) * h * 0.05; }
      var kx = s * h * 0.11, ky = (hipY + fy) / 2;
      gpLine(s * h * 0.09, hipY, kx, ky, suitD, h * 0.09);
      gpLine(kx, ky, fx, fy - h * 0.03, suitD, h * 0.075);
      gpLine(s * h * 0.13, hipY + h * 0.02, fx + s * h * 0.02, fy - h * 0.04, '#ffffff', h * 0.018);
      gpEll(fx + h * 0.045, fy - h * 0.018, h * 0.085, h * 0.035, '#111827');
      gpLine(fx - h * 0.03, fy - h * 0.052, fx + h * 0.11, fy - h * 0.052, suit, h * 0.018);
    });
    var tg = ctx.createLinearGradient(0, shY, 0, hipY);
    tg.addColorStop(0, suit); tg.addColorStop(1, suitD);
    gpPoly([[-h * 0.21, shY], [h * 0.21, shY], [h * 0.19, hipY + h * 0.07], [-h * 0.19, hipY + h * 0.07]], tg);
    gpPoly([[-h * 0.21, shY + h * 0.1], [h * 0.21, shY + h * 0.1], [h * 0.205, shY + h * 0.17], [-h * 0.205, shY + h * 0.17]], 'rgba(255,255,255,.92)');
    gpLine(0, shY + h * 0.03, 0, hipY + h * 0.06, 'rgba(0,0,0,.5)', h * 0.02);
    ctx.fillStyle = '#111827'; ctx.fillRect(-h * 0.19, hipY + h * 0.02, h * 0.38, h * 0.045);
    gpRR(-h * 0.045, hipY + h * 0.025, h * 0.09, h * 0.035, 3); ctx.fillStyle = '#facc15'; ctx.fill();
    gpRR(-h * 0.16, shY + h * 0.2, h * 0.1, h * 0.055, 3); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fill();
    gpRR(h * 0.06, shY + h * 0.2, h * 0.1, h * 0.055, 3); ctx.fillStyle = '#111827'; ctx.fill();
    if (opts.medal) {
      gpLine(-h * 0.07, shY + h * 0.04, 0, shY + h * 0.24, '#2563eb', h * 0.03);
      gpLine(h * 0.07, shY + h * 0.04, 0, shY + h * 0.24, '#dc2626', h * 0.03);
      gpCirc(0, shY + h * 0.28, h * 0.045, opts.medal);
      gpCirc(0, shY + h * 0.28, h * 0.028, 'rgba(255,255,255,.55)');
    }
    var hands = [];
    [-1, 1].forEach(function (s) {
      var hx, hy, ex, ey;
      if (pose === 'cheer' || pose === 'trophy') { hx = s * h * 0.34; hy = shY - h * 0.32 + Math.sin(t * 7 + s + seed) * h * 0.03; ex = s * h * 0.3; ey = shY - h * 0.12; }
      else if (pose === 'clap') { var cl = Math.abs(Math.sin(t * 9 + seed)) * h * 0.09; hx = s * (h * 0.05 + cl); hy = shY + h * 0.22; ex = s * h * 0.27; ey = shY + h * 0.24; }
      else if (pose === 'wave' && s === 1) { hx = h * 0.36 + Math.sin(t * 8 + seed) * h * 0.06; hy = shY - h * 0.3; ex = h * 0.3; ey = shY - h * 0.1; }
      else { hx = s * h * 0.27; hy = hipY + h * 0.04; ex = s * h * 0.26; ey = shY + h * 0.2; }
      gpLine(s * h * 0.19, shY + h * 0.04, ex, ey, suit, h * 0.085);
      gpLine(ex, ey, hx, hy, suit, h * 0.07);
      gpLine(s * h * 0.19, shY + h * 0.04, ex, ey, 'rgba(255,255,255,.5)', h * 0.02);
      gpCirc(hx, hy, h * 0.045, skin);
      hands.push([hx, hy]);
    });
    if (pose === 'trophy') {
      var tx = 0, ty = shY - h * 0.52 + Math.sin(t * 7 + seed) * h * 0.02, ts = h * 0.16;
      gpLine(hands[0][0], hands[0][1], tx - ts * 0.4, ty + ts * 0.5, skin, h * 0.04);
      gpLine(hands[1][0], hands[1][1], tx + ts * 0.4, ty + ts * 0.5, skin, h * 0.04);
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = ts * 0.16;
      ctx.beginPath(); ctx.arc(tx - ts * 0.62, ty + ts * 0.1, ts * 0.34, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(tx + ts * 0.62, ty + ts * 0.1, ts * 0.34, Math.PI * 1.5, Math.PI * 0.5); ctx.stroke();
      var gg = ctx.createLinearGradient(tx - ts, ty - ts, tx + ts, ty + ts);
      gg.addColorStop(0, '#fef08a'); gg.addColorStop(0.5, '#f59e0b'); gg.addColorStop(1, '#b45309');
      gpPoly([[tx - ts * 0.62, ty - ts * 0.55], [tx + ts * 0.62, ty - ts * 0.55], [tx + ts * 0.42, ty + ts * 0.35], [tx - ts * 0.42, ty + ts * 0.35]], gg);
      gpEll(tx, ty - ts * 0.55, ts * 0.62, ts * 0.14, '#fef9c3');
      ctx.fillStyle = gg; ctx.fillRect(tx - ts * 0.13, ty + ts * 0.35, ts * 0.26, ts * 0.34);
      gpRR(tx - ts * 0.45, ty + ts * 0.68, ts * 0.9, ts * 0.2, 4); ctx.fillStyle = '#78350f'; ctx.fill();
      gpCirc(tx, ty - ts * 0.05, ts * 0.2, 'rgba(255,255,255,.75)');
      ctx.fillStyle = '#b45309'; ctx.font = '900 ' + Math.round(ts * 0.34) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('1', tx, ty - ts * 0.03);
    }
    if (opts.helmet) { // helmet tucked under left arm
      var hx2 = -h * 0.3, hy2 = hipY - h * 0.02;
      gpCirc(hx2, hy2, h * 0.11, suit);
      ctx.beginPath(); ctx.arc(hx2, hy2, h * 0.11, Math.PI * 1.05, Math.PI * 1.95); ctx.lineWidth = h * 0.035; ctx.strokeStyle = '#fff'; ctx.stroke();
      gpEll(hx2 + h * 0.03, hy2 - h * 0.01, h * 0.075, h * 0.045, '#111827');
      gpEll(hx2 + h * 0.05, hy2 - h * 0.03, h * 0.03, h * 0.015, 'rgba(255,255,255,.8)');
    }
    gpEll(0, shY + h * 0.01, h * 0.09, h * 0.035, skin);
    gpFace(0, headY, headR, skin, pose === 'cheer' || pose === 'trophy' ? 'cheer' : 'happy', t, seed);
    if (opts.cap) {
      ctx.fillStyle = suit; ctx.beginPath(); ctx.arc(0, headY - headR * 0.32, headR * 1.02, Math.PI, 0); ctx.closePath(); ctx.fill();
      gpEll(0, headY - headR * 0.32, headR * 1.25, headR * 0.24, gpShade(suit, 0.7));
      gpCirc(0, headY - headR * 1.28, headR * 0.16, '#fff');
      ctx.fillStyle = '#fff'; ctx.font = '900 ' + Math.round(headR * 0.62) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(opts.number || ''), 0, headY - headR * 0.72);
    } else gpHair(0, headY, headR, hair, seed);
    ctx.restore();
  }
  function gpCrowd(x, y, w, rows, t, s) {
    for (var r = 0; r < rows; r++) {
      for (var i = 0; i < Math.floor(w / (26 * s)); i++) {
        var seed = gpHash('c' + r + '-' + i);
        var cx2 = x + 14 * s + i * 26 * s, cy2 = y + r * 30 * s + Math.abs(Math.sin(t * 5 + i * 0.7 + r)) * -4 * s;
        var col = CAR_COLORS[seed % CAR_COLORS.length];
        if ((seed >> 4) % 3 === 0) { gpLine(cx2 - 6 * s, cy2 + 8 * s, cx2 - 11 * s, cy2 - 8 * s, col, 4 * s); gpLine(cx2 + 6 * s, cy2 + 8 * s, cx2 + 11 * s, cy2 - 8 * s, col, 4 * s); }
        gpRR(cx2 - 8 * s, cy2 + 5 * s, 16 * s, 15 * s, 5 * s); ctx.fillStyle = col; ctx.fill();
        gpCirc(cx2, cy2, 7.5 * s, GP_SKINS[seed % GP_SKINS.length]);
        ctx.fillStyle = GP_HAIR[(seed >> 3) % GP_HAIR.length];
        ctx.beginPath(); ctx.arc(cx2, cy2 - 2 * s, 7.5 * s, Math.PI, 0); ctx.closePath(); ctx.fill();
      }
    }
  }
  function gpTree(x, y, s, t, seed) {
    gpEll(x, y + 4, 30 * s, 8 * s, 'rgba(0,0,0,.3)');
    gpLine(x, y, x + Math.sin(t * 1.4 + seed) * 3 * s, y - 34 * s, '#5b3a1e', 9 * s);
    var sway = Math.sin(t * 1.4 + seed) * 4 * s;
    [[0, -62, 34], [-26, -44, 25], [26, -44, 25], [0, -38, 28]].forEach(function (p, i) {
      gpCirc(x + p[0] * s + sway, y + p[1] * s, p[2] * s, ['#15803d', '#16a34a', '#22c55e', '#14532d'][i]);
    });
    gpCirc(x - 12 * s + sway, y - 66 * s, 6 * s, 'rgba(255,255,255,.25)');
  }
  function gpFlag(x, y, s, color, t, seed) {
    gpLine(x, y, x, y - 74 * s, '#e5e7eb', 4 * s);
    var wv = Math.sin(t * 6 + seed) * 5 * s;
    gpPoly([[x, y - 74 * s], [x + 44 * s, y - 66 * s + wv], [x, y - 52 * s]], color);
    gpPoly([[x, y - 66 * s], [x + 30 * s, y - 61 * s + wv * 0.7], [x, y - 56 * s]], 'rgba(255,255,255,.85)');
  }
  function gpConfetti(t, n, top, bottom) {
    for (var i = 0; i < n; i++) {
      var seed = gpHash('conf' + i);
      var x = (seed * 37 % 1032) + Math.sin(t * 2 + i) * 16;
      var y = top + ((seed * 53 + t * (70 + seed % 70)) % (bottom - top));
      ctx.save(); ctx.translate(x, y); ctx.rotate(t * (2 + seed % 3) + i);
      ctx.fillStyle = GP_CONF[i % GP_CONF.length];
      if (i % 3 === 0) { ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill(); }
      else ctx.fillRect(-7, -3, 14, 6);
      ctx.restore();
    }
  }
  function gpCar(x, y, heading, scale, car, t, flaming, drs, slip) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(heading); ctx.scale(scale, scale);
    gpEll(4, 10, 62, 30, 'rgba(0,0,0,.4)');
    if (slip) {
      ctx.strokeStyle = 'rgba(186,230,253,.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      [-26, 0, 26].forEach(function (oy, i) {
        ctx.beginPath(); ctx.moveTo(-58, oy);
        ctx.quadraticCurveTo(-92, oy + Math.sin(t * 18 + i * 2) * 7, -118 - (i % 2) * 22, oy);
        ctx.stroke();
      });
    }
    if (flaming) {
      var thrust = 52 + 20 * Math.sin(t * 34 + car.slot * 2);
      var plume = ctx.createLinearGradient(-58 - thrust, 0, -52, 0);
      plume.addColorStop(0, 'rgba(251,91,50,0)'); plume.addColorStop(0.5, '#ff8729');
      plume.addColorStop(0.82, '#facc15'); plume.addColorStop(1, '#e0faff');
      ctx.fillStyle = plume; ctx.beginPath();
      ctx.moveTo(-54, -11); ctx.quadraticCurveTo(-84, -15, -56 - thrust, 1);
      ctx.quadraticCurveTo(-78, 15, -54, 11); ctx.closePath(); ctx.fill();
      gpCirc(-56, 0, 9 + Math.sin(t * 40) * 2, 'rgba(224,250,255,.9)');
    }
    // suspension + tyres with rims and lettering
    [[38, -27], [38, 27], [-38, -27], [-38, 27]].forEach(function (wpos) {
      gpLine(wpos[0] * 0.55, wpos[1] * 0.45, wpos[0], wpos[1], '#111827', 5);
    });
    [[38, -30], [38, 30], [-38, -30], [-38, 30]].forEach(function (wpos) {
      gpRR(wpos[0] - 15, wpos[1] - 9, 30, 18, 7); ctx.fillStyle = '#0a0f1a'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.stroke();
      gpCirc(wpos[0], wpos[1], 6.5, '#374151'); gpCirc(wpos[0], wpos[1], 3, '#d1d5db');
      ctx.fillStyle = '#facc15'; ctx.font = '900 8px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('GP', wpos[0], wpos[1] - 13);
    });
    // floor + body
    gpRR(-52, -24, 104, 48, 16); ctx.fillStyle = '#111827'; ctx.fill();
    var bg = ctx.createLinearGradient(0, -24, 0, 24);
    bg.addColorStop(0, gpShade(car.color, 1.35)); bg.addColorStop(0.35, car.color);
    bg.addColorStop(0.8, car.color); bg.addColorStop(1, gpShade(car.color, 0.5));
    gpPoly([[-50, -17], [-18, -23], [22, -15], [56, -6], [62, 0], [56, 6], [22, 15], [-18, 23], [-50, 17]], bg);
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.stroke();
    // sidepods + cooling inlets
    [-1, 1].forEach(function (s) {
      gpRR(-34, s > 0 ? 12 : -23, 44, 11, 5); ctx.fillStyle = gpShade(car.color, 0.72); ctx.fill();
      gpRR(2, s > 0 ? 14 : -21, 12, 7, 3); ctx.fillStyle = '#0a0f1a'; ctx.fill();
    });
    // engine cover fin + airbox
    gpPoly([[-48, -5], [-16, -8], [-4, 0], [-16, 8], [-48, 5]], gpShade(car.color, 0.82));
    gpEll(-14, 0, 13, 8, '#111827'); gpEll(-16, 0, 8, 5, '#000');
    // cockpit, shoulders, helmet with visor
    gpEll(8, 0, 19, 14, '#0f172a');
    gpEll(2, 0, 11, 13, gpShade(car.color, 0.9));
    var viewer = state.viewers[car.name];
    var drewPhoto = false;
    if (viewer && viewer.photoUrl) {
      var img = imgCache[viewer.photoUrl];
      if (!img) { img = new Image(); img.src = viewer.photoUrl; img.onerror = function () { imgCache[viewer.photoUrl] = null; }; imgCache[viewer.photoUrl] = img; }
      if (img && img.complete && img.naturalWidth) {
        ctx.save(); ctx.beginPath(); ctx.arc(8, 0, 12, 0, 7); ctx.clip();
        ctx.drawImage(img, -4, -12, 24, 24); ctx.restore(); drewPhoto = true;
      }
    }
    if (!drewPhoto) {
      gpCirc(8, 0, 12.5, car.color);
      ctx.beginPath(); ctx.arc(8, 0, 12.5, Math.PI * 1.08, Math.PI * 1.92);
      ctx.lineWidth = 5; ctx.strokeStyle = '#ffffff'; ctx.stroke();
      gpEll(15, 0, 7, 9.5, '#111827');
      gpEll(17, -3, 3.5, 2, 'rgba(186,230,253,.95)');
      gpCirc(8, 0, 12.5, 'rgba(0,0,0,0)');
      ctx.beginPath(); ctx.arc(8, 0, 12.5, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.stroke();
    }
    // halo
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(10, 0, 19, Math.PI * 0.62, Math.PI * 1.38); ctx.stroke();
    gpLine(27, 0, 12, 0, '#111827', 5);
    // mirrors, nose number, stripe
    [-1, 1].forEach(function (s) { gpRR(20, s > 0 ? 17 : -22, 9, 5, 2); ctx.fillStyle = car.color; ctx.fill(); });
    gpPoly([[24, -3], [58, -1.5], [58, 1.5], [24, 3]], 'rgba(255,255,255,.9)');
    ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('#' + car.number, -34, 0);
    // front wing (multi-element) + rear wing (DRS flap)
    gpRR(56, -30, 10, 60, 4); ctx.fillStyle = '#111827'; ctx.fill();
    gpRR(60, -27, 4, 54, 2); ctx.fillStyle = car.color; ctx.fill();
    [-1, 1].forEach(function (s) { gpRR(52, s > 0 ? 24 : -32, 16, 8, 3); ctx.fillStyle = gpShade(car.color, 0.75); ctx.fill(); });
    gpLine(-44, 0, -56, 0, '#111827', 7);
    ctx.save(); ctx.translate(-58, 0); ctx.rotate(drs ? 0 : 0.16);
    gpRR(-6, drs ? -34 : -28, 12, drs ? 68 : 56, 5); ctx.fillStyle = '#111827'; ctx.fill();
    gpRR(-3, drs ? -31 : -25, 4, drs ? 62 : 50, 2); ctx.fillStyle = drs ? '#22d3ee' : car.color; ctx.fill();
    ctx.restore();
    if (drs) {
      ctx.fillStyle = '#a5f3fc'; ctx.font = '900 15px system-ui, sans-serif';
      ctx.fillText('DRS', -58, -44);
    }
    ctx.restore();
  }
  function gpSpawnParts(x, y, n, colors) {
    for (var i = 0; i < n; i++) gpParts.push({
      x: x, y: y, vx: (Math.random() - 0.5) * 190, vy: -Math.random() * 190 - 30,
      life: 1, decay: 0.014 + Math.random() * 0.016, c: colors[i % colors.length],
      s: 5 + Math.random() * 8, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.4
    });
    if (gpParts.length > 420) gpParts.splice(0, gpParts.length - 420);
  }
  function gpDrawParts() {
    for (var i = gpParts.length - 1; i >= 0; i--) {
      var p = gpParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += 330 / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { gpParts.splice(i, 1); continue; }
      ctx.save(); ctx.globalAlpha = Math.min(1, p.life * 1.7);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    var W = canvas.width, H = canvas.height;
    var t = now() / 1000;
    var ceremony = state.phase === 'ceremony';
    $('gp-tower').style.opacity = ceremony ? '0' : '1';
    $('gp-status').style.opacity = ceremony ? '0' : '1';
    if (state.lastEvent && state.lastEvent !== gpPrevEvent) {
      gpPrevEvent = state.lastEvent;
      var evKind = state.lastEvent.kind;
      gpFloat = {
        text: (evKind === 'rocket' ? '🚀 ROCKET! ' : evKind === 'nitro' ? '🔥 NITRO! '
          : evKind === 'drs' ? '🪽 DRS OPEN! ' : evKind === 'slipstream' ? '💨 SLIPSTREAM! ' : '❤️ LIKE BOOST! ')
          + state.lastEvent.name,
        color: evKind === 'rocket' ? '#fda4af' : evKind === 'nitro' ? '#fdba74' : '#a5f3fc',
        t0: t
      };
    }
    var cx = 628, cy = 462, rx = 292, ry = 308;
    ctx.clearRect(0, 0, W, H);
    // Layered grass with mow stripes + vignette depth.
    var grass = ctx.createLinearGradient(0, 0, 0, H);
    grass.addColorStop(0, '#1d7a3f'); grass.addColorStop(0.55, '#166534'); grass.addColorStop(1, '#0f4d28');
    ctx.fillStyle = grass; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.32);
    for (var g = -8; g < 9; g++) {
      ctx.fillStyle = g % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.06)';
      ctx.fillRect(-900, g * 92, 1800, 92);
    }
    ctx.restore();
    for (var sp = 0; sp < 130; sp++) {
      var sh = gpHash('grass' + sp);
      gpEll(sh * 37 % W, sh * 91 % H, 3 + sh % 5, 2, 'rgba(255,255,255,.07)');
    }
    // Grandstand (top right) with roof, crowd, banners.
    gpRR(648, 96, 372, 92, 14); ctx.fillStyle = '#0d1622'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.stroke();
    gpCrowd(660, 118, 348, 3, t, 0.92);
    gpPoly([[640, 102], [1028, 102], [1006, 74], [662, 74]], '#7f1d1d');
    gpPoly([[640, 102], [1028, 102], [1022, 90], [646, 90]], '#dc2626');
    ctx.fillStyle = '#fff'; ctx.font = '900 24px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🏁 GRAND PRIX 🏁', 834, 89);
    gpFlag(660, 190, 0.8, '#ef4444', t, 1); gpFlag(1006, 190, 0.8, '#3b82f6', t, 4);
    // Trees + marshal posts around the outside.
    gpTree(58, 560, 1.05, t, 2); gpTree(70, 760, 1.25, t, 5); gpTree(980, 430, 1.0, t, 8);
    gpTree(972, 660, 1.2, t, 3); gpTree(150, 905, 0.95, t, 7); gpTree(905, 905, 0.95, t, 6);
    // Track: kerbs, asphalt, racing line, edge lines.
    function ellipse(rx2, ry2, width, style, dash) {
      ctx.beginPath(); ctx.ellipse(cx, cy, rx2, ry2, 0, 0, Math.PI * 2);
      ctx.lineWidth = width; ctx.strokeStyle = style;
      ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
    }
    ellipse(rx, ry, 176, 'rgba(0,0,0,.35)');
    ellipse(rx, ry, 168, '#dc2626', [46, 46]);
    ellipse(rx, ry, 168, '#f8fafc', [0, 46, 46, 0]);
    var asphalt = ctx.createLinearGradient(0, 80, W, H);
    asphalt.addColorStop(0, '#59636f'); asphalt.addColorStop(0.55, '#39434f'); asphalt.addColorStop(1, '#252d3a');
    ellipse(rx, ry, 150, asphalt);
    ellipse(rx - 18, ry - 18, 34, 'rgba(10,18,29,.28)');
    ellipse(rx + 34, ry + 34, 16, 'rgba(10,18,29,.2)');
    ellipse(rx - 75, ry - 75, 5, 'rgba(255,255,255,.65)');
    ellipse(rx + 75, ry + 75, 5, 'rgba(255,255,255,.65)');
    ellipse(rx, ry, 4, 'rgba(250,204,21,.35)', [26, 30]);
    for (var ap = 0; ap < 90; ap++) {
      var ah = gpHash('asph' + ap), aa = (ah % 628) / 100, ar = ((ah >> 5) % 120) - 60;
      gpEll(cx + (rx + ar) * Math.cos(aa), cy + (ry + ar) * Math.sin(aa), 3, 2, 'rgba(255,255,255,.09)');
    }
    // Grid slots + start/finish chequers + gantry.
    for (var gs = 0; gs < 8; gs++) {
      var ga = Math.PI / 2 + gs * 0.055, gl = ((gs % 3) - 1) * 42;
      ctx.save();
      ctx.translate(cx + (rx + gl) * Math.cos(ga), cy + (ry + gl) * Math.sin(ga));
      ctx.rotate(Math.atan2(-(ry + gl) * Math.cos(ga), (rx + gl) * Math.sin(ga)));
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.strokeRect(-58, -34, 116, 68); ctx.restore();
    }
    for (var s2 = 0; s2 < 8; s2++) {
      for (var r2 = 0; r2 < 2; r2++) {
        ctx.fillStyle = (s2 + r2) % 2 ? '#111827' : '#f8fafc';
        ctx.fillRect(cx - 9 + r2 * 18, cy + ry - 76 + s2 * 19, 18, 19);
      }
    }
    gpLine(cx - 26, cy + ry - 92, cx - 26, cy + ry + 92, '#1f2937', 10);
    gpLine(cx + 44, cy + ry - 92, cx + 44, cy + ry + 92, '#1f2937', 10);
    gpRR(cx - 40, cy + ry - 108, 98, 30, 8); ctx.fillStyle = '#111827'; ctx.fill();
    ctx.fillStyle = '#facc15'; ctx.font = '900 19px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('START', cx + 9, cy + ry - 92);
    // Infield: pit building, logo, lake, crew.
    gpEll(cx, cy + 66, 168, 92, 'rgba(21,101,52,.55)');
    gpRR(cx - 128, cy - 96, 256, 74, 12); ctx.fillStyle = '#e2e8f0'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
    gpPoly([[cx - 140, cy - 94], [cx + 140, cy - 94], [cx + 118, cy - 122], [cx - 118, cy - 122]], '#b91c1c');
    for (var win = 0; win < 6; win++) {
      gpRR(cx - 112 + win * 40, cy - 84, 30, 26, 4);
      ctx.fillStyle = win % 2 ? '#7dd3fc' : '#bae6fd'; ctx.fill();
      gpLine(cx - 112 + win * 40, cy - 71, cx - 82 + win * 40, cy - 71, 'rgba(255,255,255,.8)', 3);
    }
    for (var door = 0; door < 4; door++) {
      gpRR(cx - 104 + door * 56, cy - 48, 42, 26, 4);
      ctx.fillStyle = CAR_COLORS[door]; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui, sans-serif';
      ctx.fillText('PIT ' + (door + 1), cx - 83 + door * 56, cy - 34);
    }
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = '900 35px system-ui, sans-serif';
    ctx.fillText('🏁 GRAND PRIX', cx, cy + 34);
    ctx.font = '800 25px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillText(SETTINGS.lapsPerRace + ' laps · first home wins', cx, cy + 70);
    gpTree(cx - 188, cy + 152, 0.75, t, 11); gpTree(cx + 190, cy + 148, 0.8, t, 13);
    // Tyre stacks with painted rings.
    [[cx - rx - 96, cy - ry + 66], [cx + rx + 58, cy - ry + 66],
     [cx - rx - 96, cy + ry - 44], [cx + rx + 58, cy + ry - 44]].forEach(function (p, pi) {
      for (var i = 0; i < 3; i++) {
        gpCirc(p[0], p[1] + i * 27, 18, '#111827');
        ctx.beginPath(); ctx.arc(p[0], p[1] + i * 27, 18, 0, 7);
        ctx.lineWidth = 6; ctx.strokeStyle = CAR_COLORS[(i + pi) % 3]; ctx.stroke();
        gpCirc(p[0], p[1] + i * 27, 7, '#374151');
      }
    });
    // Marshal with waving flag (right) + pit crew (infield bottom).
    if (!ceremony) gpPerson(802, 578, 92, 'Marshal', '#f97316', 'wave', t, { cap: true, number: 'M' });
    if (!ceremony) gpFlag(838, 578, 0.9, '#facc15', t, 9);
    if (!ceremony) {
      gpPerson(cx - 84, cy + 168, 84, 'Crew A', '#2563eb', state.phase === 'grid' ? 'wave' : 'clap', t, { cap: true, number: '🔧' });
      gpPerson(cx + 84, cy + 168, 84, 'Crew B', '#dc2626', state.phase === 'grid' ? 'idle' : 'clap', t, { cap: true, number: '⛽' });
    }
    // Cars, back-markers first so the leader draws on top.
    var tms = now();
    var positions = order();
    var carPos = {};
    if (!ceremony) positions.slice().reverse().forEach(function (car) {
      var frac = ((car.dist % SETTINGS.trackUnitsPerLap) + SETTINGS.trackUnitsPerLap) % SETTINGS.trackUnitsPerLap / SETTINGS.trackUnitsPerLap;
      var ang = Math.PI / 2 - frac * Math.PI * 2;
      var lane = ((car.slot % 3) - 1) * 42;
      var x = cx + (rx + lane) * Math.cos(ang);
      var y = cy + (ry + lane) * Math.sin(ang);
      if (state.phase === 'grid') y += Math.sin(t * 26 + car.slot * 2) * 1.6; // engine idle shake
      var heading = Math.atan2(-(ry + lane) * Math.cos(ang), (rx + lane) * Math.sin(ang));
      carPos[car.name] = [x, y];
      var flaming = car.boosts.some(function (b) { return tms < b.until && (b.kind === 'nitro' || b.kind === 'rocket'); });
      var drs = car.boosts.some(function (b) { return tms < b.until && b.kind === 'drs'; });
      var slip = car.boosts.some(function (b) { return tms < b.until && (b.kind === 'slipstream' || b.kind === 'likes'); });
      if (flaming && Math.random() < 0.65) {
        gpSpawnParts(x - Math.cos(heading) * 78, y - Math.sin(heading) * 78, 2, ['#f97316', '#facc15', '#e0faff']);
      }
      if (positions[0] === car && state.phase === 'race') {
        ctx.beginPath(); ctx.arc(x, y, 74 + Math.sin(t * 5) * 5, 0, 7);
        ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(250,204,21,.75)'; ctx.setLineDash([16, 12]); ctx.stroke(); ctx.setLineDash([]);
      }
      gpCar(x, y, heading, 0.96, car, t, flaming, drs, slip);
      if (car.pitCrew && !ceremony) gpPill(x + 52, y - 52, '🔧', '900 21px system-ui, sans-serif', 'rgba(3,7,18,.8)', '#fff');
      var posIdx = positions.indexOf(car);
      if (!ceremony && (!car.isBot || posIdx < 3)) {
        var label = (posIdx < 3 ? 'P' + (posIdx + 1) + ' ' : '') + car.name + (car.isBot ? '' : ' ⭐')
          + (flaming ? ' 🔥' : drs ? ' 🪽' : '');
        gpPill(x, y - 62 - (car.slot % 3) * 25, label, '800 21px system-ui, sans-serif',
          posIdx === 0 ? 'rgba(146,64,14,.92)' : 'rgba(3,7,18,.78)',
          car.isBot ? '#e5e7eb' : '#fde68a');
      }
    });
    gpDrawParts();
    if (gpFloat && t - gpFloat.t0 < 1.6 && !ceremony) {
      var fa = 1 - (t - gpFloat.t0) / 1.6;
      ctx.save(); ctx.globalAlpha = Math.min(1, fa * 2);
      ctx.font = '900 44px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(3,7,18,.94)';
      var fy = 196 - (t - gpFloat.t0) * 34;
      ctx.strokeText(gpFloat.text, 628, fy); ctx.fillStyle = gpFloat.color; ctx.fillText(gpFloat.text, 628, fy);
      ctx.restore();
    }
    if (ceremony) {
      // Podium celebration foreground: scene stays dominant under the card.
      ctx.fillStyle = 'rgba(3,10,24,.5)'; ctx.fillRect(0, 0, W, H);
      var ord = order().slice(0, 3);
      // Podium steps.
      var steps = [
        { car: ord[1], x: 318, top: 762, label: '2', medal: '#e5e7eb' },
        { car: ord[0], x: 516, top: 732, label: '1', medal: '#facc15' },
        { car: ord[2], x: 714, top: 786, label: '3', medal: '#f59e0b' }
      ];
      steps.forEach(function (st) {
        if (!st.car) return;
        var sg = ctx.createLinearGradient(0, st.top, 0, 912);
        sg.addColorStop(0, '#f8fafc'); sg.addColorStop(1, '#94a3b8');
        gpRR(st.x - 104, st.top, 208, 912 - st.top, 14); ctx.fillStyle = sg; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(15,23,42,.55)'; ctx.stroke();
        gpRR(st.x - 104, st.top, 208, 26, 12); ctx.fillStyle = st.car.color; ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.font = '900 64px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(st.label, st.x, st.top + 82);
        for (var chk = 0; chk < 6; chk++) {
          ctx.fillStyle = chk % 2 ? '#111827' : '#f8fafc';
          ctx.fillRect(st.x - 90 + chk * 30, 884, 30, 20);
        }
      });
      // Winner car parked front-left, P2 car front-right (foreground).
      if (ord[0]) gpCar(182, 864, -0.3, 1.42, ord[0], t, false, true, false);
      if (ord[1]) gpCar(862, 868, Math.PI + 0.28, 1.3, ord[1], t, false, false, false);
      steps.forEach(function (st, i) {
        if (!st.car) return;
        var isWin = i === 1;
        gpPerson(st.x, st.top + 4, isWin ? 230 : 218, st.car.name, st.car.color,
          isWin ? 'trophy' : 'cheer', t, { cap: true, number: st.car.number, medal: st.medal, helmet: !isWin });
        gpPill(st.x, st.top - (isWin ? 344 : 262), (isWin ? '👑 ' : '') + st.car.name,
          '900 27px system-ui, sans-serif', isWin ? 'rgba(146,64,14,.95)' : 'rgba(3,7,18,.85)',
          isWin ? '#fef08a' : '#fff');
      });
      // Champagne spray from both sides + confetti rain.
      [150, 882].forEach(function (sx, side) {
        var dir = side === 0 ? 1 : -1;
        gpPerson(sx, 928, 150, 'Crew spray ' + side, side ? '#2563eb' : '#dc2626', 'cheer', t, { cap: true, number: '🍾' });
        ctx.save(); ctx.translate(sx + dir * 34, 800); ctx.rotate(dir * 0.9);
        gpRR(-11, -34, 22, 52, 8); ctx.fillStyle = '#14532d'; ctx.fill();
        gpRR(-6, -52, 12, 22, 4); ctx.fillStyle = '#166534'; ctx.fill();
        gpRR(-11, -12, 22, 18, 3); ctx.fillStyle = '#fef9c3'; ctx.fill();
        ctx.restore();
        gpCirc(sx + dir * 62, 762, 15 + Math.sin(t * 16 + side) * 4, 'rgba(254,249,195,.85)');
        for (var pi2 = 0; pi2 < 42; pi2++) {
          var ph = ((t * 0.9 + pi2 / 42) % 1);
          var px = sx + dir * (30 + ph * 300);
          var py = 806 - Math.sin(ph * Math.PI) * 210 + (pi2 % 5) * 7;
          gpCirc(px, py, 4.5 + (pi2 % 3) * 1.6, 'rgba(254,249,195,.95)');
        }
      });
      gpConfetti(t, 130, 330, 980);
      gpFlag(92, 446, 1.05, '#ef4444', t, 2); gpFlag(940, 446, 1.05, '#22c55e', t, 6);
    }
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


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_101_grand_prix) return; window.__p2_101_grand_prix = true;
  var CFG = {"p": "gp", "react": "#gp-canvas", "a": "#f59e0b", "a2": "#22d3ee", "side": "right", "promptStyle": "pill", "glyphs": ["🏁", "💨", "✨"], "particle": "rect", "pg": "", "wave": "sawtooth", "scale": [196, 247, 294, 392, 494], "prompt": "💬 Comment = claim a car · 🎁 = DRS / nitro / ROCKET", "nextPrompt": "🏁 Next grid forming — comment to claim your car!", "teach": ["💬 Comment to claim a car — your name rides the cockpit", "🎁 Small = DRS · Medium = nitro · Large = rocket overtake", "❤️ 50 likes = +5% speed · 🔁 Share = slipstream"], "gifts": ["🪽 DRS OPEN!", "🔥 NITRO!", "🚀 ROCKET OVERTAKE!"], "like": "❤️ +speed", "comment": "🏎️ on the grid!", "mood": {"idle": "😤", "small": "😏", "medium": "🤩", "large": "😱", "end": "🏆"}, "moodPos": "top:356px;right:22px", "end": ["ceremony"], "rank":true,"combo": "PIT CREW COMBO",hero:function(s){var o=s.order||[];if(!o.length)return{k:'🏁 GRID',v:0,suf:' cars',sub:'comment to claim one',key:''};
 var gap=o.length>1?Math.max(0,o[0].dist-o[1].dist):0;
 return{k:'👑 '+(s.leader||'—'),v:gap,suf:' ahead',sub:'lap '+(s.leaderLap||1)+'/'+(s.lapsPerRace||3)+(o[1]?' · P2 '+o[1].name:''),key:s.leader||''};},tension:function(s){var o=s.order||[];if(s.phase!=='race'||o.length<2)return'';
 var gap=o[0].dist-o[1].dist,total=(s.lapsPerRace||3)*1000;
 if(o[0].dist>total-350&&gap<160)return'🏁 FINAL STRETCH — '+o[1].name+' is RIGHT THERE!';
 if(gap<60)return'⚔️ PHOTO-FINISH PACE — '+o[1].name+' within '+Math.round(gap)+' of the lead!';
 if(s.leaderLap>=(s.lapsPerRace||3))return'🔔 FINAL LAP — one rocket changes everything!';
 return'';},recap:function(s){return '🏆 '+(s.leader||'Winner')+' takes race #'+(s.raceNumber||1)+' · '+(s.racesRun||0)+' races run this session';}};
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

