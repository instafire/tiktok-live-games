/* Zombie Lawn — lane garden defence: villain viewers send zombies bearing
   their photo to eat the brains in the house, hero viewers plant fighting
   vegetables, and the lawn decides the winner. Best-of-3 rounds. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every value below is a suggested default (not stated on the source
  // page) and is editable here.
  var SETTINGS = {
    gameId: '078-zombie-lawn',
    villainKeywords: ['zombie'],        // join the villains (suggested)
    heroKeywords: ['plant', 'hero'],    // join the heroes (suggested)
    sideSwitchBetweenRoundsOnly: true,  // no switching mid-round
    lanes: 5,
    plantingMs: 2500,            // TEST-SHORTENED planting phase
                                 // (real stream: 20000, suggested)
    battleMs: 9500,              // TEST-SHORTENED round battle
                                 // (real stream: 180000 = 3 minutes)
    intermissionMs: 14000,       // ceremony / side-switch window
                                 // (real stream: 15000, suggested)
    roundsToWinMatch: 2,         // best-of-3
    houseBrains: 1,              // breaches that end a round (suggested 1)
    timerExpiryWinner: 'heroes', // 'heroes' | 'moreUnits' (see README)
    startingSun: 3,              // hero energy at round start
    startingHorde: 0,            // villain energy at round start
    likesPerEnergy: 10,          // per batch of 10 likes: +1 sun / +1 horde
    unenlistedLikeSide: 'hero',  // likes from side-less viewers feed heroes
    sunBurstCost: 5,             // banked sun auto-fires a sun burst
    sunBurstDamage: 18,          // ...damaging every zombie on the lawn
    hordeSpawnCost: 5,           // banked horde auto-sends a free zombie
    unenlistedGiftSide: 'balance', // 'balance' (weaker side) | 'hero' | 'villain'
    // Unit stats. Medium/large each had two suggested jobs per side;
    // pick one here, flip the setting for the other.
    mediumHeroUnit: 'multi',     // 'multi' multi-shooter | 'wall' wall plant
    mediumVillainUnit: 'armoured', // 'armoured' | 'fast'
    largeHeroMode: 'champion',   // 'champion' | 'sunburst'
    largeVillainMode: 'giant',   // 'giant' | 'wave' (wave of five)
    largeSunburstDamage: 40,
    waveOfFiveCount: 5,
    units: {
      shooter:  { side: 'hero',    icon: '🫛', label: 'Pea Shooter',   hp: 40,  damage: 7,  shotMs: 700 },
      wall:     { side: 'hero',    icon: '🥔', label: 'Wall Potato',   hp: 130, damage: 2,  shotMs: 900 },
      multi:    { side: 'hero',    icon: '🌽', label: 'Corn Cannon',   hp: 55,  damage: 14, shotMs: 700 },
      champion: { side: 'hero',    icon: '🎃', label: 'Pumpkin Champion', hp: 95, damage: 26, shotMs: 600 },
      zombie:   { side: 'villain', icon: '🧟', label: 'Zombie',        hp: 34,  damage: 6,  speed: 2.4 },
      fast:     { side: 'villain', icon: '🧟‍♂️', label: 'Fast Zombie',   hp: 26,  damage: 6,  speed: 4.2 },
      armoured: { side: 'villain', icon: '🛡️', label: 'Armoured Zombie', hp: 85, damage: 8, speed: 2.0 },
      giant:    { side: 'villain', icon: '🧌', label: 'Giant Zombie',  hp: 240, damage: 16, speed: 1.5 }
    },
    maxPlants: 15,               // concurrent caps keep the lawn readable
    maxZombies: 18,
    aiPlantsAtStart: 3,          // empty room: AI defence already planted
    wavesPerRound: 4,            // AI zombie waves during the battle
    waveEveryMs: 2200,           // TEST-SHORTENED (real stream: 25000)
    trickleMs: 6000,             // one-sided room: AI feeds the empty side
    leaderboardRows: 3,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'planting',        // planting -> battle -> ceremony -> planting
      round: 1, match: 1,
      heroScore: 0, villainScore: 0, heroMatches: 0, villainMatches: 0,
      sides: {},                // viewer name -> 'hero' | 'villain'
      contributions: {},        // name -> {viewer, side, points}
      plants: [], zombies: [],  // units (see spawnUnit)
      brains: SETTINGS.houseBrains,
      sun: SETTINGS.startingSun, horde: SETTINGS.startingHorde,
      likeRemainder: {}, followedThisRound: {},
      wavesSent: 0, nextWaveAt: 0, lastTrickleAt: 0, spawnCounter: 0,
      phaseEndsAt: 0, ceremony: null, lastBreach: null,
      unitsSpawned: 0, zombiesDefeated: 0, plantsEaten: 0, sunBursts: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(3);
  var heroBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var villainBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var sunBar = TikLive.progressBar('☀️ SUN');
  var hordeBar = TikLive.progressBar('🦴 HORDE');
  var $ = function (id) { return document.getElementById(id); };
  $('zl-feed').appendChild(feed.root);
  $('zl-hero-board').appendChild(heroBoard.root);
  $('zl-villain-board').appendChild(villainBoard.root);
  $('zl-sunbar').appendChild(sunBar.root);
  $('zl-hordebar').appendChild(hordeBar.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('zl-moment').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function credit(viewer, side, points) {
    if (!viewer || !viewer.name) return;
    var c = state.contributions[viewer.name];
    if (!c) c = state.contributions[viewer.name] =
      { viewer: viewer, side: side, points: 0 };
    c.viewer = viewer; c.side = side; c.points += points;
  }
  function topContributors(side) {
    return Object.keys(state.contributions)
      .map(function (n) {
        return { name: n, viewer: state.contributions[n].viewer,
          side: state.contributions[n].side,
          points: state.contributions[n].points };
      })
      .filter(function (c) { return c.side === side; })
      .sort(function (a, b) { return b.points - a.points; });
  }
  function sidePlayers(side) {
    return Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === side;
    }).length;
  }
  function burst(emoji) {
    var fx = $('zl-fx');
    for (var i = 0; i < 6; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'zl-burst';
          s.textContent = [emoji, '✨', '🌻'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function peaFx(lane, y) {
    var s = document.createElement('span');
    s.className = 'zl-pea';
    s.textContent = '🟢';
    s.style.left = laneX(lane) + '%';
    s.style.top = y + '%';
    $('zl-fx').appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 480);
  }
  function laneX(lane) { return (lane + 0.5) * (100 / SETTINGS.lanes); }

  // ------------------------------------------------------------ units
  function pickPlantLane() {
    // Lane with the most zombies, then fewest plants.
    var best = 0, bestScore = -Infinity;
    for (var l = 0; l < SETTINGS.lanes; l++) {
      var z = state.zombies.filter(function (u) { return u.lane === l; }).length;
      var p = state.plants.filter(function (u) { return u.lane === l; }).length;
      var score = z * 10 - p;
      if (score > bestScore) { bestScore = score; best = l; }
    }
    return best;
  }
  function pickZombieLane() {
    // Lane with the fewest plants (sneaky), rotating ties.
    var best = state.spawnCounter % SETTINGS.lanes, bestPlants = Infinity;
    for (var i = 0; i < SETTINGS.lanes; i++) {
      var l = (state.spawnCounter + i) % SETTINGS.lanes;
      var p = state.plants.filter(function (u) { return u.lane === l; }).length;
      if (p < bestPlants) { bestPlants = p; best = l; }
    }
    return best;
  }
  function plantRowY(lane) {
    var inLane = state.plants.filter(function (u) { return u.lane === lane; }).length;
    return [86, 74, 62][Math.min(2, inLane)];
  }
  // Returns the unit, or null when the side's cap is full.
  function spawnUnit(kind, viewer, gold) {
    var def = SETTINGS.units[kind];
    if (!def) return null;
    var isPlant = def.side === 'hero';
    if (isPlant && state.plants.length >= SETTINGS.maxPlants) return null;
    if (!isPlant && state.zombies.length >= SETTINGS.maxZombies) return null;
    state.spawnCounter++;
    var lane = isPlant ? pickPlantLane() : pickZombieLane();
    var unit = {
      id: state.spawnCounter, kind: kind, side: def.side, icon: def.icon,
      label: def.label, lane: lane,
      y: isPlant ? plantRowY(lane) : 4 + (state.spawnCounter % 3) * 5,
      hp: def.hp, maxHp: def.hp, damage: def.damage,
      speed: def.speed || 0, shotMs: def.shotMs || 0,
      nextShotAt: Date.now() + 400, gold: !!gold, warned: false,
      owner: viewer ? viewer.name : null, viewer: viewer || null
    };
    (isPlant ? state.plants : state.zombies).push(unit);
    state.unitsSpawned++;
    return unit;
  }
  // A paid gift at the unit cap still does something: sun burst / horde buff.
  function capOverflow(side, viewer) {
    if (side === 'hero') {
      damageAllZombies(SETTINGS.sunBurstDamage, 'cap');
      feed.push({ viewer: viewer, text: '☀️ lawn full — gift becomes a sun burst!' });
      setMoment('☀️ Plant cap reached — ' + viewer.name + '\'s gift bursts as sun!');
    } else {
      state.zombies.forEach(function (z) { z.hp += 10; z.maxHp += 10; });
      feed.push({ viewer: viewer, text: '🦴 lawn full — horde grows tougher (+10 HP each)!' });
      setMoment('🦴 Zombie cap reached — ' + viewer.name + '\'s gift toughens the horde!');
    }
    burst(side === 'hero' ? '☀️' : '🦴');
  }
  function damageAllZombies(amount, why) {
    var killed = 0;
    state.zombies.forEach(function (z) {
      z.hp -= amount;
      if (z.hp <= 0) killed++;
    });
    state.zombies = state.zombies.filter(function (z) { return z.hp > 0; });
    state.zombiesDefeated += killed;
    if (why === 'sun') state.sunBursts++;
    return killed;
  }
  function ensureSide(viewer) {
    var side = state.sides[viewer.name];
    if (side) return side;
    if (SETTINGS.unenlistedGiftSide === 'hero') side = 'hero';
    else if (SETTINGS.unenlistedGiftSide === 'villain') side = 'villain';
    else side = state.plants.length <= state.zombies.length ? 'hero' : 'villain';
    state.sides[viewer.name] = side;
    feed.push({ viewer: viewer, text: (side === 'hero' ? '🌻' : '🧟') +
      ' auto-enlisted with the ' + (side === 'hero' ? 'heroes' : 'villains') + '!' });
    return side;
  }

  // ------------------------------------------------------------ round flow
  function setupRound() {
    state.plants = [];
    state.zombies = [];
    state.brains = SETTINGS.houseBrains;
    state.sun = SETTINGS.startingSun;
    state.horde = SETTINGS.startingHorde;
    state.wavesSent = 0;
    state.followedThisRound = {};
    state.ceremony = null;
    state.lastBreach = null;
    state.phase = 'planting';
    state.phaseEndsAt = Date.now() + SETTINGS.plantingMs;
    $('zl-ceremony').classList.add('hidden');
    // AI defence so an empty lawn is alive from the first second.
    for (var i = 0; i < SETTINGS.aiPlantsAtStart; i++) {
      var u = spawnUnit('shooter', null, false);
      if (u) { u.lane = [0, 2, 4, 1, 3][i % 5]; u.y = 86; u.owner = 'AI gardener 🤖'; }
    }
    setMoment('🌱 Round ' + state.round + ' planting phase — comment PLANT/HERO 🌻 or ZOMBIE 🧟, gifts field your units!');
    feed.push({ viewer: null, text: '🌱 Round ' + state.round +
      ' — planting phase! Score heroes ' + state.heroScore +
      ' – ' + state.villainScore + ' villains.' });
    renderAll();
  }
  function startBattle() {
    state.phase = 'battle';
    state.phaseEndsAt = Date.now() + SETTINGS.battleMs;
    state.nextWaveAt = Date.now() + 600;
    setMoment('🧟 The zombies are coming! Heroes defend the brains 🧠 — gifts field more units!');
    feed.push({ viewer: null, text: '🧟 Battle! ' + state.plants.length +
      ' plants vs the incoming horde.' });
    TikLive.audio.thud();
    renderAll();
  }
  function endRound(winner, why) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.phaseEndsAt = Date.now() + SETTINGS.intermissionMs;
    if (winner === 'hero') state.heroScore++; else state.villainScore++;
    var matchWinner = null;
    if (state.heroScore >= SETTINGS.roundsToWinMatch) matchWinner = 'hero';
    if (state.villainScore >= SETTINGS.roundsToWinMatch) matchWinner = 'villain';
    if (matchWinner === 'hero') state.heroMatches++;
    if (matchWinner === 'villain') state.villainMatches++;
    var topHero = topContributors('hero')[0] || null;
    var topVillain = topContributors('villain')[0] || null;
    state.ceremony = { winner: winner, why: why, round: state.round,
      heroScore: state.heroScore, villainScore: state.villainScore,
      matchWinner: matchWinner, brainsLeft: state.brains,
      plantsLeft: state.plants.length, zombiesLeft: state.zombies.length,
      topHero: topHero ? { name: topHero.name, points: topHero.points } : null,
      topVillain: topVillain ? { name: topVillain.name, points: topVillain.points } : null };
    $('zl-ceremony-emoji').textContent = winner === 'hero' ? '🏆🌻🧠' : '🏆🧟🧠';
    $('zl-ceremony-title').textContent = matchWinner
      ? (matchWinner === 'hero' ? '🌻 HEROES WIN THE MATCH!' : '🧟 VILLAINS WIN THE MATCH!')
      : (winner === 'hero' ? '🌻 HEROES WIN ROUND ' + state.round + '!'
                           : '🧟 VILLAINS WIN ROUND ' + state.round + '!');
    var whyText = why === 'breach'
      ? 'A zombie reached the house and ate the brains! 🧠'
      : why === 'cleared'
        ? 'Every zombie was destroyed — the lawn is safe! 🌻'
        : 'The timer ran out with the house intact. 🏠';
    $('zl-ceremony-sub').textContent = whyText +
      ' Score: heroes ' + state.heroScore + ' – ' + state.villainScore +
      ' villains (best of ' + (SETTINGS.roundsToWinMatch * 2 - 1) + '). ' +
      (matchWinner ? 'A new match starts soon — sides can switch now!'
                   : 'Intermission: comment PLANT or ZOMBIE to switch sides!');
    var stand = [];
    if (topHero) stand.push({ c: topHero, medal: '🌻' });
    if (topVillain) stand.push({ c: topVillain, medal: '🧟' });
    $('zl-ceremony-stand').innerHTML = stand.map(function (s, i) {
      return '<div class="zl-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="zl-stand-medal">' + s.medal + '</span>' +
        TikLive.avatarHTML(s.c.viewer, 64) +
        '<span class="zl-stand-name">' + TikLive.escapeHtml(s.c.name) + '</span>' +
        '<span class="zl-stand-pts">⭐ ' + TikLive.fmtNum(s.c.points) + ' pts</span></div>';
    }).join('');
    $('zl-ceremony').classList.remove('hidden');
    setMoment(winner === 'hero'
      ? '🏆 Heroes hold the lawn! Brains safe 🧠'
      : '🧠 The zombies eat the brains! Villains take the round!');
    feed.push({ viewer: null, text: (winner === 'hero' ? '🌻' : '🧟') +
      ' round ' + state.round + ' to the ' +
      (winner === 'hero' ? 'heroes' : 'villains') + ' — score ' +
      state.heroScore + '–' + state.villainScore });
    if (winner === 'hero') { TikLive.audio.fanfare(); burst('🌻'); }
    else { TikLive.audio.sad(); burst('🧠'); }
    renderAll(); save();
  }
  function nextRound() {
    if (state.ceremony && state.ceremony.matchWinner) {
      state.match++;
      state.round = 1;
      state.heroScore = 0;
      state.villainScore = 0;
      feed.push({ viewer: null, text: '🏆 New match ' + state.match +
        ' — first to ' + SETTINGS.roundsToWinMatch + ' rounds!' });
    } else {
      state.round++;
    }
    setupRound();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var now = Date.now();
    $('zl-brains').textContent = '🧠'.repeat(Math.max(0, state.brains)) || '0';
    $('zl-plants').textContent = state.plants.length + '/' + SETTINGS.maxPlants;
    $('zl-zombies').textContent = state.zombies.length + '/' + SETTINGS.maxZombies;
    $('zl-score').textContent = state.heroScore + '–' + state.villainScore;
    sunBar.set(state.sun, SETTINGS.sunBurstCost);
    sunBar.setLabel('☀️ SUN ' + state.sun + ' / ' + SETTINGS.sunBurstCost + ' burst');
    hordeBar.set(state.horde, SETTINGS.hordeSpawnCost);
    hordeBar.setLabel('🦴 HORDE ' + state.horde + ' / ' + SETTINGS.hordeSpawnCost + ' zombie');
    if (state.phase === 'planting') {
      $('zl-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('zl-next').innerHTML = '🌱 Planting phase — comment <b>PLANT</b>/<b>HERO</b> 🌻 or <b>ZOMBIE</b> 🧟!';
    } else if (state.phase === 'battle') {
      $('zl-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('zl-next').innerHTML = '🧟 Round ' + state.round + ' battle — wave ' +
        state.wavesSent + '/' + SETTINGS.wavesPerRound +
        ' · gifts field units for your side!';
    } else {
      $('zl-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('zl-next').textContent = '🏆 Intermission — comment PLANT or ZOMBIE to switch sides!';
    }
  }
  function unitHtml(u) {
    var pct = Math.max(0, Math.min(100, Math.round((u.hp / u.maxHp) * 100)));
    return '<div class="zl-unit ' + (u.side === 'hero' ? 'plant' : 'zombie') +
      (u.gold ? ' gold' : '') + '" style="left:' + laneX(u.lane) +
      '%;top:' + u.y + '%">' +
      '<span class="zl-face"><span class="zl-emoji">' + u.icon + '</span>' +
      (u.viewer ? TikLive.avatarHTML(u.viewer, 36) : '') + '</span>' +
      '<span class="zl-name">' + (u.gold ? '👑 ' : '') +
      TikLive.escapeHtml(u.owner || u.label) + '</span>' +
      '<span class="zl-hp"><span class="zl-hp-fill" style="display:block;width:' +
      pct + '%"></span></span></div>';
  }
  function renderLawn() {
    $('zl-units').innerHTML =
      state.plants.map(unitHtml).join('') + state.zombies.map(unitHtml).join('');
  }
  function renderBoards() {
    heroBoard.render(topContributors('hero').slice(0, SETTINGS.leaderboardRows)
      .map(function (c) {
        return { name: c.name, photoUrl: c.viewer.photoUrl || '',
          value: c.points, color: TikLive.colorFor(c.name) };
      }));
    villainBoard.render(topContributors('villain').slice(0, SETTINGS.leaderboardRows)
      .map(function (c) {
        return { name: c.name, photoUrl: c.viewer.photoUrl || '',
          value: c.points, color: TikLive.colorFor(c.name) };
      }));
  }
  function renderAll() { renderHud(); renderLawn(); renderBoards(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, match: state.match,
      heroScore: state.heroScore, villainScore: state.villainScore,
      heroMatches: state.heroMatches, villainMatches: state.villainMatches,
      sides: state.sides });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.match = saved.match || 1;
    state.heroScore = saved.heroScore || 0;
    state.villainScore = saved.villainScore || 0;
    state.heroMatches = saved.heroMatches || 0;
    state.villainMatches = saved.villainMatches || 0;
    state.sides = saved.sides || {};
  }

  // ------------------------------------------------------------ spawning by input
  function fieldUnit(viewer, side, kind, gold, why) {
    var unit = spawnUnit(kind, viewer, gold);
    if (!unit) { capOverflow(side, viewer); renderAll(); return null; }
    feed.push({ viewer: viewer, text: unit.icon + ' ' + unit.label +
      ' fielded' + (why ? ' (' + why + ')' : '') + '!' });
    setMoment(unit.icon + ' ' + viewer.name + ' fields a ' + unit.label +
      ' for the ' + (side === 'hero' ? 'heroes 🌻' : 'villains 🧟') + '!');
    renderAll();
    return unit;
  }
  function basicKind(side) { return side === 'hero' ? 'shooter' : 'zombie'; }
  function applyGift(ev) {
    var tier = TikLive.tier(ev.coins);
    var side = ensureSide(ev.viewer);
    credit(ev.viewer, side, tier === 'small' ? 10 : tier === 'medium' ? 30 : 80);
    if (tier === 'small') {
      fieldUnit(ev.viewer, side, basicKind(side), false, 'small gift');
      TikLive.audio.pop();
    } else if (tier === 'medium') {
      fieldUnit(ev.viewer, side,
        side === 'hero' ? SETTINGS.mediumHeroUnit : SETTINGS.mediumVillainUnit,
        false, 'medium gift');
      TikLive.audio.chaChing();
    } else if (side === 'hero') {
      if (SETTINGS.largeHeroMode === 'sunburst') {
        var killed = damageAllZombies(SETTINGS.largeSunburstDamage, 'sun');
        feed.push({ viewer: ev.viewer, text: '☀️ SUN BURST −' +
          SETTINGS.largeSunburstDamage + ' to every zombie (' + killed + ' down)!' });
        setMoment('☀️ ' + ev.viewer.name + ' unleashes a SUN BURST!');
        burst('☀️');
      } else {
        fieldUnit(ev.viewer, side, 'champion', false, 'large gift');
      }
      TikLive.audio.fanfare(); burst('🎃');
    } else {
      if (SETTINGS.largeVillainMode === 'wave') {
        var sent = 0;
        for (var i = 0; i < SETTINGS.waveOfFiveCount; i++) {
          if (spawnUnit('zombie', ev.viewer, false)) sent++;
        }
        if (!sent) capOverflow(side, ev.viewer);
        else {
          feed.push({ viewer: ev.viewer, text: '🧟 wave of ' + sent + ' zombies shambles in!' });
          setMoment('🧟 ' + ev.viewer.name + ' sends a wave of ' + sent + ' zombies!');
        }
        renderAll();
      } else {
        fieldUnit(ev.viewer, side, 'giant', false, 'large gift');
      }
      TikLive.audio.thud(); burst('🧟');
    }
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var wantsVillain = SETTINGS.villainKeywords.some(function (k) {
      return words.indexOf(k) !== -1;
    });
    var wantsHero = SETTINGS.heroKeywords.some(function (k) {
      return words.indexOf(k) !== -1;
    });
    var want = wantsVillain ? 'villain' : wantsHero ? 'hero' : null;
    if (want) {
      var current = state.sides[ev.viewer.name];
      if (current === want) return; // repeat side word = no-op
      if (current && SETTINGS.sideSwitchBetweenRoundsOnly &&
          state.phase !== 'ceremony') {
        feed.push({ viewer: ev.viewer, text: '🚫 side switch blocked mid-round — wait for intermission!' });
        setMoment('🚫 ' + ev.viewer.name + ' stays with the ' +
          (current === 'hero' ? 'heroes 🌻' : 'villains 🧟') +
          ' — switching only between rounds!');
        return;
      }
      state.sides[ev.viewer.name] = want;
      credit(ev.viewer, want, 1);
      feed.push({ viewer: ev.viewer, text: (want === 'hero' ? '🌻' : '🧟') +
        (current ? ' switches to the ' : ' joins the ') +
        (want === 'hero' ? 'heroes!' : 'villains!') });
      setMoment((want === 'hero' ? '🌻 ' : '🧟 ') + ev.viewer.name +
        ' fights for the ' + (want === 'hero' ? 'heroes — gifts plant defenders!' : 'villains — gifts send zombies!'));
      TikLive.audio.pop();
      renderAll(); save();
      return;
    }
    feed.push({ viewer: ev.viewer, text: state.sides[ev.viewer.name]
      ? '💬 cheers for the ' +
        (state.sides[ev.viewer.name] === 'hero' ? 'heroes 🌻' : 'villains 🧟')
      : '💬 comment PLANT 🌻 or ZOMBIE 🧟 to pick a side!' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerEnergy);
    if (batches > 0) {
      state.likeRemainder[name] -= batches * SETTINGS.likesPerEnergy;
      var side = state.sides[name] || SETTINGS.unenlistedLikeSide;
      credit(ev.viewer, side, batches);
      if (side === 'hero') {
        state.sun += batches;
        feed.push({ viewer: ev.viewer, text: '☀️ +' + batches + ' sun energy (banked ' + state.sun + ')' });
      } else {
        state.horde += batches;
        feed.push({ viewer: ev.viewer, text: '🦴 +' + batches + ' horde points (banked ' + state.horde + ')' });
        while (state.horde >= SETTINGS.hordeSpawnCost) {
          state.horde -= SETTINGS.hordeSpawnCost;
          var z = spawnUnit('zombie', ev.viewer, false);
          if (z) {
            feed.push({ viewer: ev.viewer, text: '🧟 horde energy sends a free zombie!' });
            setMoment('🧟 Horde energy — a free zombie shambles in for ' + name + '!');
          } else capOverflow('villain', ev.viewer);
        }
      }
      renderAll();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    applyGift(ev);
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var side = ensureSide(ev.viewer);
    credit(ev.viewer, side, 10);
    fieldUnit(ev.viewer, side, basicKind(side), false, 'share');
    TikLive.audio.pop();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var side = ensureSide(ev.viewer);
    credit(ev.viewer, side, 10);
    if (state.followedThisRound[ev.viewer.name]) {
      feed.push({ viewer: ev.viewer, text: '➕ already fielded a gold-trim unit this round!' });
      renderAll();
      return;
    }
    state.followedThisRound[ev.viewer.name] = true;
    fieldUnit(ev.viewer, side, basicKind(side), true, 'follow, gold trim');
    TikLive.audio.chaChing(); burst('👑');
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived at the lawn — comment PLANT 🌻 or ZOMBIE 🧟 to pick a side!' });
    burst('✨');
  });

  // ------------------------------------------------------------ combat loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // disconnect: freeze the round
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      if (state.nextWaveAt) state.nextWaveAt += dt;
      return;
    }
    if (state.phase === 'planting' && now >= state.phaseEndsAt) { startBattle(); return; }
    if (state.phase === 'ceremony' && now >= state.phaseEndsAt) { nextRound(); return; }
    if (state.phase !== 'battle') { renderHud(); return; }

    // AI zombie waves.
    if (state.wavesSent < SETTINGS.wavesPerRound && now >= state.nextWaveAt) {
      state.wavesSent++;
      state.nextWaveAt = now + SETTINGS.waveEveryMs;
      var wz = spawnUnit('zombie', null, false);
      if (wz) wz.owner = 'AI horde 🤖';
      feed.push({ viewer: null, text: '🧟 Wave ' + state.wavesSent + '/' +
        SETTINGS.wavesPerRound + ' shambles in from the fog!' });
      setMoment('🧟 Wave ' + state.wavesSent + ' — zombies in the fog!');
      TikLive.audio.beep(196, 200);
    }
    // One-sided room: AI trickle for the side with no players.
    if (now - state.lastTrickleAt >= SETTINGS.trickleMs) {
      state.lastTrickleAt = now;
      if (sidePlayers('hero') === 0 && state.plants.length < 6) {
        var ap = spawnUnit('shooter', null, false);
        if (ap) { ap.owner = 'AI gardener 🤖'; feed.push({ viewer: null, text: '🤖 AI gardener plants a defender (no hero players).' }); }
      }
      if (sidePlayers('villain') === 0 && state.zombies.length < 3) {
        var az = spawnUnit('zombie', null, false);
        if (az) { az.owner = 'AI horde 🤖'; feed.push({ viewer: null, text: '🤖 AI horde sends a zombie (no villain players).' }); }
      }
    }
    // Banked sun auto-bursts when zombies are on the lawn.
    if (state.sun >= SETTINGS.sunBurstCost && state.zombies.length >= 2) {
      state.sun -= SETTINGS.sunBurstCost;
      var killed = damageAllZombies(SETTINGS.sunBurstDamage, 'sun');
      feed.push({ viewer: null, text: '☀️ sun burst −' + SETTINGS.sunBurstDamage +
        ' to every zombie (' + killed + ' down)!' });
      setMoment('☀️ SUN BURST scorches the horde!');
      TikLive.audio.chaChing(); burst('☀️');
    }
    // Plants fire at the nearest zombie in their lane.
    state.plants.forEach(function (p) {
      if (now < p.nextShotAt) return;
      var target = null;
      state.zombies.forEach(function (z) {
        if (z.lane === p.lane && z.y < p.y + 4 && (!target || z.y > target.y)) target = z;
      });
      if (!target) return;
      p.nextShotAt = now + p.shotMs;
      target.hp -= p.damage;
      peaFx(p.lane, target.y);
      if (target.hp <= 0) {
        state.zombies = state.zombies.filter(function (z) { return z !== target; });
        state.zombiesDefeated++;
        feed.push({ viewer: p.viewer, text: p.icon + ' splats a ' +
          target.label + (target.owner ? ' (' + target.owner + ')' : '') + '!' });
        TikLive.audio.pop();
      }
    });
    // Zombies shamble down their lane, eating plants in the way.
    var breached = null;
    state.zombies.slice().forEach(function (z) {
      var meal = null;
      state.plants.forEach(function (p) {
        if (p.lane === z.lane && p.y > z.y && p.y - z.y < 9 &&
            (!meal || p.y < meal.y)) meal = p;
      });
      if (meal) {
        meal.hp -= z.damage * (dt / 1000);
        if (meal.hp <= 0) {
          state.plants = state.plants.filter(function (p) { return p !== meal; });
          state.plantsEaten++;
          feed.push({ viewer: z.viewer, text: '🧟 eats a ' + meal.label +
            (meal.owner ? ' (' + meal.owner + ')' : '') + '!' });
          setMoment('🧟 A zombie eats through the defence in lane ' + (z.lane + 1) + '!');
          TikLive.audio.thud();
        }
      } else {
        z.y += z.speed * (dt / 1000);
      }
      if (z.y > 72 && !z.warned) {
        z.warned = true;
        feed.push({ viewer: z.viewer, text: '🚨 zombie nearing the house in lane ' + (z.lane + 1) + '!' });
        setMoment('🚨 Alarm — a zombie is nearing the house!');
        TikLive.audio.beep(988, 180);
      }
      if (z.y >= 92 && !breached) breached = z;
    });
    renderAll();
    if (breached) {
      state.zombies = state.zombies.filter(function (z) { return z !== breached; });
      state.brains--;
      state.lastBreach = { owner: breached.owner, lane: breached.lane,
        brainsLeft: state.brains };
      renderAll();
      if (state.brains <= 0) { endRound('villain', 'breach'); return; }
      feed.push({ viewer: breached.viewer, text: '🧠 breach! ' +
        state.brains + ' brain(s) left!' });
    }
    if (state.wavesSent >= SETTINGS.wavesPerRound && !state.zombies.length) {
      endRound('hero', 'cleared'); return;
    }
    if (now >= state.phaseEndsAt) {
      var winner = 'hero';
      if (SETTINGS.timerExpiryWinner === 'moreUnits' && state.zombies.length) {
        winner = state.zombies.length > state.plants.length ? 'villain' : 'hero';
      }
      endRound(winner, 'timer');
    }
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var zlC = $('zl-canvas'), zlX = zlC.getContext('2d');
  var zlParts = [], zlT0 = Date.now();
  var zlPrev = { phase: '', plants: 0, zombies: 0, gifts: 0, bursts: 0, brains: 99, defeated: 0, eaten: 0 };
  var zlBurstAt = 0, zlShakeAt = 0;
  var ZL_SHIRTS = ['#7c3aed', '#b45309', '#0f766e', '#be185d', '#334155', '#a16207'];
  var ZL_PANTS = ['#44403c', '#1e3a5f', '#57534e', '#3f3f46'];
  function zlHash(s) { var h = 11; s = String(s || 'unit'); for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0; return h; }
  function zlRR(x, y, w, h, r) { zlX.beginPath(); zlX.moveTo(x + r, y); zlX.arcTo(x + w, y, x + w, y + h, r); zlX.arcTo(x + w, y + h, x, y + h, r); zlX.arcTo(x, y + h, x, y, r); zlX.arcTo(x, y, x + w, y, r); zlX.closePath(); }
  function zlCirc(x, y, r, c) { zlX.fillStyle = c; zlX.beginPath(); zlX.arc(x, y, r, 0, 7); zlX.fill(); }
  function zlEll(x, y, rx, ry, c, rot) { zlX.fillStyle = c; zlX.beginPath(); zlX.ellipse(x, y, rx, ry, rot || 0, 0, 7); zlX.fill(); }
  function zlLine(x1, y1, x2, y2, c, w) { zlX.strokeStyle = c; zlX.lineWidth = w; zlX.lineCap = 'round'; zlX.beginPath(); zlX.moveTo(x1, y1); zlX.lineTo(x2, y2); zlX.stroke(); }
  function zlPoly(pts, c) { zlX.fillStyle = c; zlX.beginPath(); zlX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) zlX.lineTo(pts[i][0], pts[i][1]); zlX.closePath(); zlX.fill(); }
  function zlSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) zlParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 14, life: 1, decay: 0.008 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.4 });
    if (zlParts.length > 460) zlParts.splice(0, zlParts.length - 460);
  }
  function zlDrawParts() {
    for (var i = zlParts.length - 1; i >= 0; i--) { var p = zlParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { zlParts.splice(i, 1); continue; }
      zlX.save(); zlX.globalAlpha = Math.min(1, p.life * 1.6); zlX.translate(p.x, p.y); zlX.rotate(p.rot); zlX.fillStyle = p.c;
      if (p.rect) zlX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { zlX.beginPath(); zlX.arc(0, 0, p.s / 2, 0, 7); zlX.fill(); }
      zlX.restore(); }
    zlX.globalAlpha = 1;
  }
  function zlLaneX(lane) { return (lane + 0.5) * (1032 / SETTINGS.lanes); }
  function zlMapY(yPct) { return 208 + yPct * 6.45; }
  function zlTag(x, y, unit) {
    var name = String(unit.owner || unit.label).replace(' 🤖', '');
    var label = (unit.gold ? '👑 ' : '') + name;
    zlX.font = '900 20px system-ui, sans-serif';
    var w = Math.min(196, zlX.measureText(label).width + 44);
    zlX.fillStyle = unit.side === 'hero' ? 'rgba(20,83,45,.92)' : 'rgba(59,7,100,.92)';
    zlRR(x - w / 2, y - 16, w, 32, 16); zlX.fill();
    zlX.strokeStyle = unit.gold ? '#fde68a' : unit.side === 'hero' ? '#a3e635' : '#c084fc';
    zlX.lineWidth = 2.4; zlRR(x - w / 2, y - 16, w, 32, 16); zlX.stroke();
    zlCirc(x - w / 2 + 18, y, 11.5, TikLive.colorFor(name));
    zlX.fillStyle = '#fff'; zlX.font = '900 15px system-ui, sans-serif'; zlX.textAlign = 'center'; zlX.textBaseline = 'middle';
    zlX.fillText((name.trim().charAt(0) || '?').toUpperCase(), x - w / 2 + 18, y + 1);
    zlX.font = '900 20px system-ui, sans-serif'; zlX.textAlign = 'left';
    zlX.fillText(label, x - w / 2 + 35, y + 1);
    zlX.textAlign = 'center';
    // HP bar under tag
    var pct = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    zlX.fillStyle = 'rgba(0,0,0,.6)'; zlRR(x - 42, y + 19, 84, 10, 5); zlX.fill();
    zlX.fillStyle = pct > 0.5 ? '#4ade80' : pct > 0.25 ? '#facc15' : '#f87171';
    if (pct > 0) { zlRR(x - 42, y + 19, Math.max(10, 84 * pct), 10, 5); zlX.fill(); }
  }
  function zlLeaf(x, y, s, rot, c) {
    zlX.save(); zlX.translate(x, y); zlX.rotate(rot);
    zlX.fillStyle = c; zlX.beginPath();
    zlX.moveTo(0, 0); zlX.quadraticCurveTo(26 * s, -18 * s, 52 * s, 0);
    zlX.quadraticCurveTo(26 * s, 16 * s, 0, 0); zlX.closePath(); zlX.fill();
    zlX.strokeStyle = 'rgba(20,83,45,.55)'; zlX.lineWidth = 2.6 * s;
    zlX.beginPath(); zlX.moveTo(3 * s, 0); zlX.lineTo(48 * s, 0); zlX.stroke();
    zlX.restore();
  }
  function zlEyes(x, y, s, mood, t, h) {
    var blink = (t * 0.6 + h % 3) % 3.8 > 3.65;
    if (mood === 'dizzy') {
      zlX.strokeStyle = '#1c0a00'; zlX.lineWidth = 3.4 * s; zlX.lineCap = 'round';
      [-13, 13].forEach(function (ex) {
        zlLine(x + (ex - 6) * s, y - 6 * s, x + (ex + 6) * s, y + 6 * s, '#1c0a00', 3.4 * s);
        zlLine(x + (ex + 6) * s, y - 6 * s, x + (ex - 6) * s, y + 6 * s, '#1c0a00', 3.4 * s);
      });
      return;
    }
    if (blink) { zlLine(x - 18 * s, y, x - 6 * s, y, '#1c0a00', 3.4 * s); zlLine(x + 6 * s, y, x + 18 * s, y, '#1c0a00', 3.4 * s); return; }
    var look = mood === 'up' ? -3.4 * s : mood === 'down' ? 3 * s : 0;
    [-13, 13].forEach(function (ex) {
      zlCirc(x + ex * s, y, 8.6 * s, '#fff');
      zlCirc(x + ex * s, y + look, 4.4 * s, '#1c0a00');
      zlCirc(x + ex * s + 1.6 * s, y + look - 1.8 * s, 1.5 * s, '#fff');
    });
    zlX.strokeStyle = 'rgba(28,10,0,.75)'; zlX.lineWidth = 3.4 * s; zlX.lineCap = 'round';
    if (mood === 'determined' || mood === 'up') {
      zlX.beginPath(); zlX.moveTo(x - 22 * s, y - 13 * s); zlX.lineTo(x - 5 * s, y - 9 * s); zlX.stroke();
      zlX.beginPath(); zlX.moveTo(x + 22 * s, y - 13 * s); zlX.lineTo(x + 5 * s, y - 9 * s); zlX.stroke();
    } else if (mood === 'worried') {
      zlX.beginPath(); zlX.moveTo(x - 22 * s, y - 8 * s); zlX.lineTo(x - 5 * s, y - 14 * s); zlX.stroke();
      zlX.beginPath(); zlX.moveTo(x + 22 * s, y - 8 * s); zlX.lineTo(x + 5 * s, y - 14 * s); zlX.stroke();
    }
  }
  function zlCrown(x, y, s) {
    zlPoly([[x - 19 * s, y], [x - 19 * s, y - 20 * s], [x - 7 * s, y - 9 * s], [x, y - 25 * s], [x + 8 * s, y - 9 * s], [x + 19 * s, y - 20 * s], [x + 19 * s, y]], '#fbbf24');
    zlCirc(x, y - 10 * s, 4 * s, '#dc2626'); zlCirc(x - 12 * s, y - 6 * s, 3 * s, '#38bdf8'); zlCirc(x + 12 * s, y - 6 * s, 3 * s, '#4ade80');
  }
  // Fighting vegetable. (x,y)=soil base.
  function zlPlant(x, y, s, unit, t, opts) {
    opts = opts || {};
    var h = zlHash(unit.owner || unit.kind) + unit.id * 17;
    var sway = Math.sin(t * 2.2 + h) * 0.05;
    var bounce = opts.cheer ? -Math.abs(Math.sin(t * 5.4 + h)) * 13 * s : Math.sin(t * 2.6 + h) * 2.6 * s;
    var hurt = unit.hp / unit.maxHp < 0.35;
    zlEll(x, y + 6 * s, 52 * s, 12 * s, 'rgba(41,24,8,.5)');
    zlEll(x, y + 2 * s, 46 * s, 11 * s, '#5b3a1a');
    zlEll(x - 14 * s, y, 20 * s, 7 * s, '#7c5226'); zlEll(x + 18 * s, y + 2 * s, 16 * s, 6 * s, '#6b4423');
    if (unit.gold) { zlX.strokeStyle = 'rgba(251,191,36,.85)'; zlX.lineWidth = 4 * s;
      zlX.beginPath(); zlX.ellipse(x, y + 2 * s, 58 * s, 15 * s, 0, 0, 7); zlX.stroke(); }
    zlX.save(); zlX.translate(x, y + bounce); zlX.rotate(sway + (opts.wilt ? 0.14 : 0));
    var kind = unit.kind;
    if (kind === 'wall') {
      // roots / feet
      zlLine(-18 * s, -4 * s, -30 * s, 4 * s, '#a16207', 9 * s); zlLine(18 * s, -4 * s, 30 * s, 4 * s, '#a16207', 9 * s);
      var pg = zlX.createRadialGradient(-16 * s, -84 * s, 10 * s, 0, -56 * s, 78 * s);
      pg.addColorStop(0, '#e7c08a'); pg.addColorStop(0.6, '#c98d4b'); pg.addColorStop(1, '#96662c');
      zlX.fillStyle = pg; zlX.beginPath(); zlX.ellipse(0, -56 * s, 52 * s, 60 * s, 0, 0, 7); zlX.fill();
      zlX.strokeStyle = 'rgba(92,52,12,.55)'; zlX.lineWidth = 3.4 * s; zlX.stroke();
      [[-30, -84], [26, -96], [-38, -40], [34, -30], [8, -118], [-12, -22]].forEach(function (sp) {
        zlEll(sp[0] * s, sp[1] * s, 7 * s, 5 * s, 'rgba(120,72,20,.55)'); });
      // sprout
      zlLine(0, -112 * s, 2 * s, -132 * s, '#16a34a', 7 * s);
      zlLeaf(2 * s, -132 * s, 0.72 * s, -0.7, '#22c55e'); zlLeaf(2 * s, -132 * s, 0.72 * s, Math.PI + 0.7, '#16a34a');
      // stubby arms (up when cheering)
      var ay = opts.cheer ? -96 * s : -48 * s;
      zlLine(-46 * s, -62 * s, -66 * s, ay, '#b07a38', 13 * s); zlLine(46 * s, -62 * s, 66 * s, ay, '#b07a38', 13 * s);
      zlCirc(-67 * s, ay, 9 * s, '#c98d4b'); zlCirc(67 * s, ay, 9 * s, '#c98d4b');
      zlEyes(0, -76 * s, s, hurt ? 'dizzy' : 'worried', t, h);
      zlEll(-28 * s, -56 * s, 9 * s, 6 * s, 'rgba(244,114,182,.5)'); zlEll(28 * s, -56 * s, 9 * s, 6 * s, 'rgba(244,114,182,.5)');
      zlX.strokeStyle = '#7c2d12'; zlX.lineWidth = 3.6 * s;
      zlX.beginPath(); zlX.arc(0, -38 * s, 10 * s, Math.PI * 1.15, Math.PI * 1.85); zlX.stroke(); // worried frown
      // bandage
      zlX.save(); zlX.translate(30 * s, -104 * s); zlX.rotate(0.5);
      zlX.fillStyle = '#fde68a'; zlRR(-19 * s, -7 * s, 38 * s, 14 * s, 7 * s); zlX.fill();
      zlCirc(0, 0, 5 * s, '#f59e0b'); zlX.restore();
      if (unit.gold) zlCrown(0, -126 * s, s);
    } else if (kind === 'multi') {
      // husk leaves
      zlLeaf(-8 * s, -16 * s, 1.25 * s, Math.PI - 0.55, '#16a34a');
      zlLeaf(8 * s, -16 * s, 1.25 * s, 0.55, '#22c55e');
      zlLeaf(-6 * s, -34 * s, 1.05 * s, Math.PI - 1.0, '#15803d');
      zlLeaf(6 * s, -34 * s, 1.05 * s, 1.0, '#4ade80');
      // cob body with kernels
      var cg = zlX.createLinearGradient(-34 * s, 0, 34 * s, 0);
      cg.addColorStop(0, '#f59e0b'); cg.addColorStop(0.5, '#fde047'); cg.addColorStop(1, '#d97706');
      zlX.fillStyle = cg; zlX.beginPath(); zlX.ellipse(0, -78 * s, 37 * s, 66 * s, 0, 0, 7); zlX.fill();
      zlX.strokeStyle = 'rgba(146,64,14,.55)'; zlX.lineWidth = 3.2 * s; zlX.stroke();
      zlX.save(); zlX.beginPath(); zlX.ellipse(0, -78 * s, 37 * s, 66 * s, 0, 0, 7); zlX.clip();
      for (var ky = 0; ky < 9; ky++) for (var kx = 0; kx < 5; kx++) {
        zlCirc((-26 + kx * 13 + (ky % 2) * 6) * s, (-136 + ky * 15) * s, 5.6 * s, ky % 2 ? 'rgba(255,247,204,.75)' : 'rgba(217,119,6,.5)');
      }
      zlX.restore();
      // top barrel mouth
      zlEll(0, -142 * s, 17 * s, 10 * s, '#92400e'); zlEll(0, -144 * s, 11 * s, 6 * s, '#451a03');
      // leaf arms flexing
      var fy = opts.cheer ? -118 * s : -72 * s;
      zlLeaf(-30 * s, -78 * s, 0.95 * s, opts.cheer ? Math.PI + 0.9 : Math.PI - 0.35, '#16a34a');
      zlLeaf(30 * s, -78 * s, 0.95 * s, opts.cheer ? -0.9 : 0.35, '#22c55e');
      zlEyes(0, -96 * s, s, hurt ? 'dizzy' : 'up', t, h);
      zlEll(-24 * s, -76 * s, 8 * s, 5.4 * s, 'rgba(244,114,182,.55)'); zlEll(24 * s, -76 * s, 8 * s, 5.4 * s, 'rgba(244,114,182,.55)');
      zlX.strokeStyle = '#7c2d12'; zlX.lineWidth = 3.8 * s;
      zlX.beginPath(); zlX.arc(0, -72 * s, 12 * s, 0.15, Math.PI - 0.15); zlX.stroke();
      // headband
      zlX.fillStyle = '#dc2626'; zlRR(-36 * s, -122 * s, 72 * s, 13 * s, 6 * s); zlX.fill();
      zlCirc(0, -115 * s, 6.4 * s, '#fff'); zlCirc(0, -115 * s, 3.4 * s, '#dc2626');
      if (unit.gold) zlCrown(0, -150 * s, s);
    } else if (kind === 'champion') {
      // vine cape behind
      zlPoly([[-44 * s, -96 * s], [-78 * s, -8 * s], [-30 * s, -16 * s]], '#14532d');
      zlPoly([[44 * s, -96 * s], [78 * s, -8 * s], [30 * s, -16 * s]], '#166534');
      zlLeaf(-52 * s, -30 * s, 0.9 * s, Math.PI - 0.4, '#16a34a'); zlLeaf(52 * s, -30 * s, 0.9 * s, 0.4, '#22c55e');
      // pumpkin body with ridges
      var og = zlX.createRadialGradient(-20 * s, -96 * s, 12 * s, 0, -62 * s, 84 * s);
      og.addColorStop(0, '#fdba74'); og.addColorStop(0.55, '#f97316'); og.addColorStop(1, '#c2410c');
      zlX.fillStyle = og; zlX.beginPath(); zlX.ellipse(0, -62 * s, 58 * s, 56 * s, 0, 0, 7); zlX.fill();
      zlX.strokeStyle = 'rgba(124,45,18,.6)'; zlX.lineWidth = 3.6 * s; zlX.stroke();
      zlX.save(); zlX.beginPath(); zlX.ellipse(0, -62 * s, 58 * s, 56 * s, 0, 0, 7); zlX.clip();
      [-38, -19, 0, 19, 38].forEach(function (rx) {
        zlX.strokeStyle = 'rgba(154,52,18,.55)'; zlX.lineWidth = 4.4 * s;
        zlX.beginPath(); zlX.ellipse(rx * s, -62 * s, 22 * s, 58 * s, 0, 0, 7); zlX.stroke();
      });
      zlEll(-26 * s, -96 * s, 20 * s, 12 * s, 'rgba(255,237,213,.5)', -0.5);
      zlX.restore();
      // stem + leaf
      zlX.fillStyle = '#365314'; zlRR(-8 * s, -134 * s, 16 * s, 26 * s, 7 * s); zlX.fill();
      zlLeaf(6 * s, -128 * s, 0.85 * s, -0.45, '#22c55e');
      // flexed vine arms
      var cy2 = opts.cheer ? -128 * s : -88 * s;
      zlLine(-50 * s, -74 * s, -76 * s, cy2 + 26 * s, '#16a34a', 14 * s);
      zlLine(50 * s, -74 * s, 76 * s, cy2 + 26 * s, '#16a34a', 14 * s);
      zlLeaf(-76 * s, cy2 + 26 * s, 0.8 * s, Math.PI + 0.7, '#22c55e');
      zlLeaf(76 * s, cy2 + 26 * s, 0.8 * s, -0.7, '#16a34a');
      // carved glowing face
      var glow = 0.75 + 0.25 * Math.sin(t * 4 + h);
      zlX.fillStyle = 'rgba(254,240,138,' + glow + ')';
      zlPoly([[-32 * s, -84 * s], [-12 * s, -84 * s], [-22 * s, -64 * s]], 'rgba(254,240,138,' + glow + ')');
      zlPoly([[12 * s, -84 * s], [32 * s, -84 * s], [22 * s, -64 * s]], 'rgba(254,240,138,' + glow + ')');
      zlPoly([[-6 * s, -62 * s], [6 * s, -62 * s], [0, -50 * s]], 'rgba(254,240,138,' + glow + ')');
      zlX.beginPath();
      zlX.moveTo(-36 * s, -44 * s); zlX.quadraticCurveTo(0, -22 * s, 36 * s, -44 * s);
      zlX.lineTo(26 * s, -34 * s); zlX.lineTo(16 * s, -44 * s); zlX.lineTo(6 * s, -33 * s);
      zlX.lineTo(-5 * s, -44 * s); zlX.lineTo(-16 * s, -34 * s); zlX.lineTo(-26 * s, -44 * s);
      zlX.closePath(); zlX.fill();
      // medal vine necklace
      zlCirc(0, -16 * s, 10 * s, '#fbbf24'); zlCirc(0, -16 * s, 6 * s, '#fef08a');
      if (unit.gold) zlCrown(0, -138 * s, s);
    } else { // shooter pea pod
      // stem + base leaves
      zlLine(0, -8 * s, 0, -52 * s, '#15803d', 13 * s);
      zlLeaf(-4 * s, -12 * s, 1.15 * s, Math.PI - 0.3, '#16a34a');
      zlLeaf(4 * s, -12 * s, 1.15 * s, 0.3, '#22c55e');
      zlLeaf(-2 * s, -26 * s, 0.9 * s, Math.PI - 0.9, '#15803d');
      // leaf arms
      zlLeaf(-16 * s, -62 * s, 0.85 * s, opts.cheer ? Math.PI + 0.85 : Math.PI - 0.5, '#16a34a');
      zlLeaf(16 * s, -62 * s, 0.85 * s, opts.cheer ? -0.85 : 0.5, '#4ade80');
      // head
      var hg = zlX.createRadialGradient(-14 * s, -104 * s, 8 * s, 0, -84 * s, 56 * s);
      hg.addColorStop(0, '#bbf7d0'); hg.addColorStop(0.55, '#4ade80'); hg.addColorStop(1, '#16a34a');
      zlCirc(0, -84 * s, 40 * s, '#16a34a'); zlX.fillStyle = hg;
      zlX.beginPath(); zlX.arc(0, -84 * s, 40 * s, 0, 7); zlX.fill();
      zlX.strokeStyle = 'rgba(20,83,45,.55)'; zlX.lineWidth = 3.2 * s; zlX.stroke();
      // snout barrel pointing up-lane
      var recoil = opts.firing ? Math.sin(t * 16 + h) * 3 * s : 0;
      zlX.save(); zlX.translate(0, -116 * s + recoil);
      zlX.fillStyle = '#22c55e'; zlRR(-15 * s, -34 * s, 30 * s, 40 * s, 13 * s); zlX.fill();
      zlX.strokeStyle = 'rgba(20,83,45,.55)'; zlX.lineWidth = 3 * s; zlRR(-15 * s, -34 * s, 30 * s, 40 * s, 13 * s); zlX.stroke();
      zlEll(0, -34 * s, 15 * s, 8.6 * s, '#14532d'); zlEll(0, -35 * s, 9.6 * s, 5.4 * s, '#052e16');
      zlEll(-6 * s, -18 * s, 5 * s, 12 * s, 'rgba(187,247,208,.7)');
      zlX.restore();
      // leaf hair tuft
      zlLeaf(-6 * s, -118 * s, 0.66 * s, Math.PI + 0.55, '#16a34a');
      zlLeaf(8 * s, -120 * s, 0.66 * s, -0.55, '#22c55e');
      zlEyes(0, -88 * s, s, hurt ? 'dizzy' : 'up', t, h);
      zlEll(-26 * s, -70 * s, 8.6 * s, 5.6 * s, 'rgba(244,114,182,.55)'); zlEll(26 * s, -70 * s, 8.6 * s, 5.6 * s, 'rgba(244,114,182,.55)');
      zlX.strokeStyle = '#14532d'; zlX.lineWidth = 3.8 * s;
      zlX.beginPath(); zlX.arc(0, -66 * s, 11 * s, 0.2, Math.PI - 0.2); zlX.stroke();
      if (unit.gold) zlCrown(24 * s, -122 * s, 0.85 * s);
    }
    zlX.restore();
  }
  // Zombie. (x,y)=feet.
  function zlZombie(x, y, s, unit, t, opts) {
    opts = opts || {};
    var h = zlHash(unit.owner || unit.kind) + unit.id * 23;
    var shirt = ZL_SHIRTS[h % 6], pants = ZL_PANTS[h % 4];
    var giant = unit.kind === 'giant', fast = unit.kind === 'fast', armoured = unit.kind === 'armoured';
    if (giant) s *= 1.62;
    var shamble = Math.sin(t * (fast ? 9 : 4.6) + h);
    var tilt = shamble * (fast ? 0.05 : 0.075) + (fast ? 0.1 : 0);
    var bob = Math.abs(Math.cos(t * (fast ? 9 : 4.6) + h)) * -4 * s + (opts.cheer ? -Math.abs(Math.sin(t * 5 + h)) * 10 * s : 0);
    var hipY = y - 56 * s + bob;
    zlEll(x, y + 5 * s, (giant ? 58 : 42) * s, 9 * s, 'rgba(5,46,22,.45)');
    if (unit.gold) { zlX.strokeStyle = 'rgba(251,191,36,.85)'; zlX.lineWidth = 4 * s;
      zlX.beginPath(); zlX.ellipse(x, y + 2 * s, 56 * s, 14 * s, 0, 0, 7); zlX.stroke(); }
    if (fast) { // motion lines
      zlX.strokeStyle = 'rgba(255,255,255,.55)'; zlX.lineWidth = 4 * s; zlX.lineCap = 'round';
      for (var mi = 0; mi < 3; mi++) { var my = hipY - 70 * s + mi * 34 * s;
        zlX.beginPath(); zlX.moveTo(x - 78 * s, my); zlX.lineTo(x - 44 * s, my); zlX.stroke(); }
    }
    zlX.save(); zlX.translate(x, y + bob); zlX.rotate(tilt); zlX.translate(-x, -(y + bob));
    // legs + shoes (shambling steps)
    var sw = shamble * (fast ? 17 : 12) * s;
    zlLine(x - 13 * s, hipY, x - 15 * s + sw, y - 10 * s + bob * 0.3, pants, 17 * s);
    zlLine(x + 13 * s, hipY, x + 15 * s - sw, y - 10 * s + bob * 0.3, pants, 17 * s);
    // torn cuffs
    zlPoly([[x - 24 * s + sw * 0.7, y - 26 * s], [x - 6 * s + sw * 0.7, y - 26 * s], [x - 15 * s + sw * 0.7, y - 14 * s]], pants);
    zlPoly([[x + 6 * s - sw * 0.7, y - 26 * s], [x + 24 * s - sw * 0.7, y - 26 * s], [x + 15 * s - sw * 0.7, y - 14 * s]], pants);
    zlEll(x - 11 * s + sw, y - 5 * s + bob * 0.3, 15 * s, 7 * s, fast ? '#dc2626' : '#292524');
    zlEll(x + 19 * s - sw, y - 5 * s + bob * 0.3, 15 * s, 7 * s, fast ? '#f8fafc' : '#44403c');
    if (fast) { zlLine(x - 22 * s + sw, y - 8 * s, x + sw, y - 8 * s, '#fff', 4 * s); }
    // torso: torn shirt (giant belly)
    var tw = giant ? 42 : 30;
    zlX.fillStyle = shirt; zlRR(x - tw * s, hipY - 64 * s, tw * 2 * s, 68 * s, 17 * s); zlX.fill();
    zlX.strokeStyle = 'rgba(0,0,0,.4)'; zlX.lineWidth = 2.6 * s; zlRR(x - tw * s, hipY - 64 * s, tw * 2 * s, 68 * s, 17 * s); zlX.stroke();
    if (giant) zlEll(x, hipY - 22 * s, 34 * s, 28 * s, '#84cc16');
    // torn patches + ribs peek
    zlPoly([[x - tw * s, hipY - 30 * s], [x - (tw - 16) * s, hipY - 38 * s], [x - (tw - 8) * s, hipY - 16 * s]], 'rgba(0,0,0,.35)');
    zlX.strokeStyle = 'rgba(254,249,195,.8)'; zlX.lineWidth = 3.4 * s;
    for (var rb = 0; rb < 3; rb++) { zlX.beginPath(); zlX.arc(x + 12 * s, hipY - (44 - rb * 11) * s, 13 * s, 0.4, 2.2); zlX.stroke(); }
    zlX.fillStyle = '#fbbf24'; zlRR(x - tw * s, hipY - 8 * s, tw * 2 * s, 9 * s, 4 * s); zlX.fill();
    var shY = hipY - 54 * s;
    // arms reaching forward/down toward house (or up cheering)
    var reach = opts.cheer ? -52 * s : 30 * s + Math.sin(t * 3.4 + h) * 7 * s;
    var handY = shY + reach, handX = giant ? 58 : 46;
    zlLine(x - (tw - 4) * s, shY, x - handX * s, handY, shirt, 15 * s);
    zlLine(x + (tw - 4) * s, shY, x + handX * s, handY + (opts.cheer ? -8 * s : 9 * s), shirt, 15 * s);
    // green hands with fingers
    [[-handX, handY], [handX, handY + (opts.cheer ? -8 * s : 9 * s)]].forEach(function (hd) {
      var hx = x + hd[0] * s, hy = hd[1];
      zlCirc(hx, hy, 10.5 * s, '#65a30d');
      for (var fi = -1; fi <= 1; fi++)
        zlLine(hx + fi * 7 * s, hy + 6 * s, hx + fi * 9 * s, hy + (opts.cheer ? -8 : 17) * s, '#65a30d', 5.4 * s);
    });
    if (giant) { // club in right hand
      zlX.save(); zlX.translate(x + handX * s, handY + 9 * s); zlX.rotate(0.7 + Math.sin(t * 2.4 + h) * 0.16);
      zlX.fillStyle = '#78350f'; zlRR(-8 * s, -6 * s, 16 * s, 74 * s, 8 * s); zlX.fill();
      zlEll(0, 66 * s, 19 * s, 24 * s, '#92400e');
      zlCirc(-7 * s, 56 * s, 4 * s, '#d6d3d1'); zlCirc(8 * s, 74 * s, 4 * s, '#d6d3d1'); zlCirc(0, 84 * s, 4 * s, '#d6d3d1');
      zlX.restore();
    }
    if (armoured) {
      // chestplate + shield + pauldrons over torso/arms
      var ag = zlX.createLinearGradient(x - 34 * s, 0, x + 34 * s, 0);
      ag.addColorStop(0, '#94a3b8'); ag.addColorStop(0.5, '#e2e8f0'); ag.addColorStop(1, '#64748b');
      zlX.fillStyle = ag; zlRR(x - 33 * s, hipY - 66 * s, 66 * s, 58 * s, 16 * s); zlX.fill();
      zlX.strokeStyle = '#475569'; zlX.lineWidth = 3.4 * s; zlRR(x - 33 * s, hipY - 66 * s, 66 * s, 58 * s, 16 * s); zlX.stroke();
      zlLine(x, hipY - 66 * s, x, hipY - 10 * s, 'rgba(71,85,105,.7)', 3.4 * s);
      zlCirc(x, hipY - 40 * s, 11 * s, '#7c3aed'); zlCirc(x, hipY - 40 * s, 6 * s, '#ddd6fe');
      zlEll(x - 38 * s, shY - 4 * s, 19 * s, 15 * s, '#94a3b8'); zlEll(x + 38 * s, shY - 4 * s, 19 * s, 15 * s, '#94a3b8');
      // shield front-left
      zlX.save(); zlX.translate(x - 52 * s, hipY - 26 * s); zlX.rotate(0.1);
      zlX.fillStyle = '#475569'; zlX.beginPath();
      zlX.moveTo(-27 * s, -40 * s); zlX.lineTo(27 * s, -40 * s); zlX.lineTo(27 * s, 8 * s);
      zlX.quadraticCurveTo(27 * s, 38 * s, 0, 50 * s); zlX.quadraticCurveTo(-27 * s, 38 * s, -27 * s, 8 * s);
      zlX.closePath(); zlX.fill();
      zlX.strokeStyle = '#cbd5e1'; zlX.lineWidth = 4 * s; zlX.stroke();
      zlX.fillStyle = '#7c3aed'; zlX.beginPath();
      zlX.moveTo(-18 * s, -31 * s); zlX.lineTo(18 * s, -31 * s); zlX.lineTo(18 * s, 6 * s);
      zlX.quadraticCurveTo(18 * s, 28 * s, 0, 38 * s); zlX.quadraticCurveTo(-18 * s, 28 * s, -18 * s, 6 * s);
      zlX.closePath(); zlX.fill();
      zlX.fillStyle = '#fef08a'; zlX.font = '900 ' + Math.round(30 * s) + 'px system-ui, sans-serif';
      zlX.textAlign = 'center'; zlX.textBaseline = 'middle'; zlX.fillText('Z', 0, -4 * s);
      zlX.restore();
    }
    // head: green skin, hair patches, mismatched eyes, teeth
    var fY = hipY - 90 * s;
    zlCirc(x - 25 * s, fY + 3 * s, 7.4 * s, '#65a30d'); zlCirc(x + 25 * s, fY + 3 * s, 7.4 * s, '#65a30d');
    var skg = zlX.createRadialGradient(x - 10 * s, fY - 12 * s, 6 * s, x, fY, 34 * s);
    skg.addColorStop(0, '#bef264'); skg.addColorStop(0.6, '#84cc16'); skg.addColorStop(1, '#4d7c0f');
    zlX.fillStyle = skg; zlX.beginPath(); zlX.arc(x, fY, 27 * s, 0, 7); zlX.fill();
    zlX.strokeStyle = 'rgba(54,83,20,.6)'; zlX.lineWidth = 2.8 * s; zlX.stroke();
    // hair tufts
    zlX.strokeStyle = '#292524'; zlX.lineWidth = 5 * s; zlX.lineCap = 'round';
    [[-16, -20, -24, -34], [-4, -26, -6, -42], [10, -24, 18, -38], [20, -16, 30, -26]].forEach(function (hp) {
      zlX.beginPath(); zlX.moveTo(x + hp[0] * s, fY + hp[1] * s);
      zlX.quadraticCurveTo(x + hp[2] * s, fY + (hp[3] + 8) * s, x + hp[2] * s, fY + hp[3] * s); zlX.stroke();
    });
    // stitches on forehead
    zlLine(x + 12 * s, fY - 20 * s, x + 24 * s, fY - 12 * s, 'rgba(41,37,36,.8)', 2.8 * s);
    [-1, 0, 1].forEach(function (st) { zlLine(x + (18 + st * 4) * s, fY - (19 + st * 2.4) * s, x + (18 + st * 4) * s, fY - (12 + st * 2.4) * s, 'rgba(41,37,36,.8)', 2.4 * s); });
    if (opts.dizzy) {
      zlEyes(x, fY - 4 * s, s, 'dizzy', t, h);
      for (var di = 0; di < 3; di++) { var da = t * 3.4 + di * 2.1 + h;
        zlCirc(x + Math.cos(da) * 36 * s, fY - 34 * s + Math.sin(da) * 9 * s, 5 * s, '#fde047'); }
    } else {
      // mismatched: one big, one small, looking down at brains
      zlCirc(x - 11 * s, fY - 4 * s, 9 * s, '#fef9c3'); zlCirc(x - 11 * s, fY, 4.4 * s, '#1c0a00'); zlCirc(x - 9.4 * s, fY - 2 * s, 1.5 * s, '#fff');
      zlCirc(x + 12 * s, fY - 5 * s, 6.4 * s, '#fef9c3'); zlCirc(x + 12 * s, fY - 2 * s, 3.2 * s, '#991b1b');
      zlX.strokeStyle = 'rgba(28,10,0,.75)'; zlX.lineWidth = 3.4 * s;
      zlX.beginPath(); zlX.moveTo(x - 21 * s, fY - 15 * s); zlX.lineTo(x - 4 * s, fY - 11 * s); zlX.stroke();
      zlX.beginPath(); zlX.moveTo(x + 21 * s, fY - 14 * s); zlX.lineTo(x + 5 * s, fY - 11 * s); zlX.stroke();
    }
    zlEll(x, fY + 5 * s, 3.6 * s, 5 * s, 'rgba(77,124,15,.7)');
    zlEll(x - 18 * s, fY + 9 * s, 7 * s, 4.6 * s, 'rgba(101,163,13,.65)');
    zlEll(x + 18 * s, fY + 9 * s, 7 * s, 4.6 * s, 'rgba(101,163,13,.65)');
    // open mouth with teeth (wider when eating)
    var mw = opts.eating ? 15 : 12, mh = opts.eating ? 11 + Math.abs(Math.sin(t * 9 + h)) * 6 : 8;
    zlEll(x, fY + 16 * s, mw * s, mh * s, '#450a0a');
    zlX.fillStyle = '#fef9c3';
    for (var th = 0; th < 4; th++) zlPoly([[x + (-11 + th * 7) * s, fY + (16 - mh + 2) * s], [x + (-5 + th * 7) * s, fY + (16 - mh + 2) * s], [x + (-8 + th * 7) * s, fY + (16 - mh + 9) * s]], '#fef9c3');
    zlEll(x + 8 * s, fY + (18 + mh) * s, 3 * s, 6 * s, 'rgba(163,230,53,.85)'); // drool
    if (fast) { // headband + tails
      zlX.fillStyle = '#dc2626'; zlRR(x - 27 * s, fY - 24 * s, 54 * s, 12 * s, 6 * s); zlX.fill();
      zlCirc(x, fY - 18 * s, 5.6 * s, '#fff');
      var flut = Math.sin(t * 11 + h) * 6 * s;
      zlPoly([[x - 27 * s, fY - 20 * s], [x - 52 * s, fY - 12 * s + flut], [x - 27 * s, fY - 10 * s]], '#b91c1c');
    }
    if (armoured) { // helmet dome + plume + visor band
      zlX.fillStyle = '#94a3b8'; zlX.beginPath(); zlX.ellipse(x, fY - 12 * s, 31 * s, 26 * s, 0, Math.PI, 7); zlX.fill();
      zlX.strokeStyle = '#475569'; zlX.lineWidth = 3.4 * s; zlX.stroke();
      zlEll(x - 12 * s, fY - 28 * s, 13 * s, 7 * s, 'rgba(255,255,255,.65)', -0.5);
      zlX.fillStyle = '#7c3aed';
      for (var pl = 0; pl < 5; pl++) zlEll(x + (-20 + pl * 10) * s, fY - (40 + Math.sin(pl * 1.4) * 5) * s, 8 * s, 13 * s, '#7c3aed');
      zlX.fillStyle = '#64748b'; zlRR(x - 31 * s, fY - 16 * s, 62 * s, 10 * s, 5 * s); zlX.fill();
      zlCirc(x - 22 * s, fY - 11 * s, 3.4 * s, '#e2e8f0'); zlCirc(x + 22 * s, fY - 11 * s, 3.4 * s, '#e2e8f0');
    }
    if (unit.gold) zlCrown(x + 18 * s, fY - (armoured ? 44 : 30) * s, 0.85 * s);
    zlX.restore();
  }
  function zlScene(t) {
    // twilight sky
    var g = zlX.createLinearGradient(0, 0, 0, 1000);
    g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.16, '#4c1d95'); g.addColorStop(0.26, '#9a3412'); g.addColorStop(0.34, '#365314'); g.addColorStop(1, '#14532d');
    zlX.fillStyle = g; zlX.fillRect(0, 0, 1032, 1000);
    for (var si = 0; si < 40; si++) {
      zlX.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(t * 1.8 + si * 2.4));
      zlCirc((si * 181) % 1032, (si * 53) % 150, si % 5 === 0 ? 2.8 : 1.7, '#fff');
    }
    zlX.globalAlpha = 1;
    // crescent moon with sleepy face
    var mg = zlX.createRadialGradient(908, 92, 8, 908, 92, 130);
    mg.addColorStop(0, 'rgba(254,249,195,.9)'); mg.addColorStop(0.4, 'rgba(253,224,71,.32)'); mg.addColorStop(1, 'rgba(253,224,71,0)');
    zlX.fillStyle = mg; zlX.fillRect(770, 0, 262, 240);
    zlCirc(908, 92, 44, '#fef08a'); zlCirc(908, 92, 38, '#fde047');
    zlCirc(934, 78, 34, '#3b1470');
    zlLine(884, 88, 896, 88, '#854d0e', 3.6); zlCirc(888, 104, 4, '#854d0e');
    zlEll(882, 100, 7, 4.6, 'rgba(251,146,60,.7)');
    // bats
    zlX.strokeStyle = 'rgba(15,10,40,.9)'; zlX.lineWidth = 4; zlX.lineCap = 'round';
    for (var bi = 0; bi < 4; bi++) {
      var bx = ((bi * 280 + t * (30 + bi * 8)) % 1180) - 70, by = 62 + (bi % 3) * 36 + Math.sin(t * 2.2 + bi) * 9;
      var flap = Math.sin(t * 13 + bi * 2) * 10;
      zlX.beginPath(); zlX.moveTo(bx - 20, by + flap); zlX.quadraticCurveTo(bx - 8, by - 9, bx, by);
      zlX.quadraticCurveTo(bx + 8, by - 9, bx + 20, by + flap); zlX.stroke();
      zlCirc(bx, by + 2, 4.6, 'rgba(15,10,40,.95)');
    }
    // distant hills + dead trees + graveyard
    zlEll(170, 262, 340, 78, '#2e1065'); zlEll(870, 258, 350, 84, '#3b1470'); zlEll(516, 276, 430, 70, '#365314');
    [66, 966].forEach(function (tx, i) {
      zlX.strokeStyle = '#1c0a2e'; zlX.lineCap = 'round';
      zlLine(tx, 268, tx + (i ? -8 : 8), 168, '#1c0a2e', 17);
      zlLine(tx + (i ? -6 : 6), 200, tx + (i ? 44 : -44), 150, '#1c0a2e', 10);
      zlLine(tx + (i ? -4 : 4), 182, tx + (i ? -48 : 48), 128, '#1c0a2e', 9);
      zlLine(tx + (i ? 44 : -44), 150, tx + (i ? 66 : -66), 122, '#1c0a2e', 6);
      zlLine(tx + (i ? -48 : 48), 128, tx + (i ? -70 : 70), 104, '#1c0a2e', 6);
      // crow with glowing eyes
      var cx2 = tx + (i ? 48 : -48), cy2 = 142;
      zlEll(cx2, cy2, 15, 10, '#0f0a28'); zlCirc(cx2 + (i ? 13 : -13), cy2 - 7, 8, '#0f0a28');
      zlPoly([[cx2 + (i ? 20 : -20), cy2 - 8], [cx2 + (i ? 32 : -32), cy2 - 4], [cx2 + (i ? 20 : -20), cy2 - 1]], '#f59e0b');
      zlCirc(cx2 + (i ? 15 : -15), cy2 - 9, 2.4, '#f87171');
    });
    // iron fence + tombstones along top of lawn
    zlX.fillStyle = '#1f2937';
    for (var fi = 0; fi < 26; fi++) { var fx = 14 + fi * 40; zlRR(fx, 216, 7, 54, 3); zlX.fill(); zlPoly([[fx - 2, 218], [fx + 3.5, 202], [fx + 9, 218]], '#1f2937'); }
    zlRR(0, 232, 1032, 8, 4); zlX.fill(); zlRR(0, 254, 1032, 8, 4); zlX.fill();
    [[128, 0], [322, 1], [516, 0], [710, 1], [904, 0]].forEach(function (ts, i) {
      var tx = ts[0], tilt = (i % 2 ? 0.06 : -0.05);
      zlX.save(); zlX.translate(tx, 262); zlX.rotate(tilt);
      zlX.fillStyle = i % 2 ? '#6b7280' : '#9ca3af';
      zlRR(-30, -64, 60, 66, 26); zlX.fill();
      zlX.strokeStyle = 'rgba(31,41,55,.6)'; zlX.lineWidth = 3; zlRR(-30, -64, 60, 66, 26); zlX.stroke();
      zlX.fillStyle = 'rgba(31,41,55,.75)'; zlX.font = '900 21px system-ui, sans-serif';
      zlX.textAlign = 'center'; zlX.textBaseline = 'middle'; zlX.fillText('RIP', 0, -40);
      zlLine(-16, -24, 16, -24, 'rgba(31,41,55,.55)', 3.4); zlLine(-12, -13, 12, -13, 'rgba(31,41,55,.45)', 3.4);
      zlEll(0, 2, 38, 8, 'rgba(20,83,45,.8)');
      zlX.restore();
    });
    // lawn: 5 mowed lanes + checker rows
    var laneW = 1032 / SETTINGS.lanes;
    for (var l = 0; l < SETTINGS.lanes; l++) {
      zlX.fillStyle = l % 2 ? '#4d7c0f' : '#65a30d';
      zlX.fillRect(l * laneW, 266, laneW, 586);
      for (var r = 0; r < 7; r++) if ((l + r) % 2 === 0) {
        zlX.fillStyle = 'rgba(255,255,255,.055)';
        zlX.fillRect(l * laneW, 266 + r * 84, laneW, 84);
      }
      // dirt wear strip down lane centre
      zlEll(l * laneW + laneW / 2, 560, 44, 300, 'rgba(92,58,26,.16)');
    }
    zlX.strokeStyle = 'rgba(236,252,203,.4)'; zlX.lineWidth = 4; zlX.setLineDash([16, 14]);
    for (var dl = 1; dl < SETTINGS.lanes; dl++) {
      zlX.beginPath(); zlX.moveTo(dl * laneW, 272); zlX.lineTo(dl * laneW, 846); zlX.stroke();
    }
    zlX.setLineDash([]);
    // grass tufts + flowers (deterministic scatter)
    for (var gi = 0; gi < 46; gi++) {
      var gx = (gi * 149) % 1010 + 11, gy = 286 + (gi * 83) % 548;
      zlX.strokeStyle = gi % 3 ? '#3f6212' : '#84cc16'; zlX.lineWidth = 3; zlX.lineCap = 'round';
      zlX.beginPath(); zlX.moveTo(gx, gy); zlX.quadraticCurveTo(gx - 5, gy - 13, gx - 9, gy - 17); zlX.stroke();
      zlX.beginPath(); zlX.moveTo(gx, gy); zlX.quadraticCurveTo(gx + 2, gy - 15, gx + 8, gy - 19); zlX.stroke();
      if (gi % 6 === 0) { var fc = ['#f472b6', '#fde047', '#fff', '#c084fc'][gi % 4];
        for (var pt = 0; pt < 5; pt++) zlCirc(gx + Math.cos(pt * 1.26) * 6, gy - 22 + Math.sin(pt * 1.26) * 6, 4.6, fc);
        zlCirc(gx, gy - 22, 4, '#f59e0b'); }
    }
    // stepping stones to house door
    for (var st2 = 0; st2 < 4; st2++) zlEll(516 + (st2 % 2 ? 16 : -16), 700 + st2 * 42, 34, 13, 'rgba(214,211,209,.75)');
    // sprinklers arcing at lawn sides
    [36, 996].forEach(function (sx2, i) {
      zlCirc(sx2, 830, 10, '#64748b'); zlCirc(sx2, 822, 6, '#cbd5e1');
      zlX.strokeStyle = 'rgba(186,230,253,.65)'; zlX.lineWidth = 3.4;
      for (var arc = 0; arc < 3; arc++) {
        zlX.beginPath(); zlX.moveTo(sx2, 820);
        zlX.quadraticCurveTo(sx2 + (i ? -1 : 1) * (70 + arc * 34), 720 - arc * 16, sx2 + (i ? -1 : 1) * (130 + arc * 44), 836);
        zlX.stroke();
      }
    });
    // drifting fog banks over graveyard + lawn top
    for (var fo = 0; fo < 6; fo++) {
      var fox = ((fo * 230 + t * (16 + fo * 5)) % 1300) - 140, foy = 238 + (fo % 3) * 34;
      zlEll(fox, foy, 150, 27, 'rgba(226,232,240,.30)');
      zlEll(fox + 70, foy + 10, 110, 21, 'rgba(226,232,240,.24)');
      zlEll(fox - 76, foy + 8, 96, 19, 'rgba(226,232,240,.22)');
    }
    // glowing eyes in the fog when planting (horde waiting)
    if (state.phase === 'planting') {
      for (var ei = 0; ei < 5; ei++) {
        var ex = 110 + ei * 205 + Math.sin(t * 1.4 + ei * 2) * 12, ey = 300 + (ei % 2) * 26;
        zlCirc(ex - 11, ey, 4.6, 'rgba(248,113,113,.95)'); zlCirc(ex + 11, ey, 4.6, 'rgba(248,113,113,.95)');
      }
    }
    zlHouse(t);
    // fireflies
    for (var ff = 0; ff < 14; ff++) {
      var ffx = (ff * 173 + Math.sin(t * 0.8 + ff * 2.6) * 46 + 1032) % 1032;
      var ffy = 360 + (ff * 61) % 440 + Math.cos(t * 1.1 + ff) * 18;
      zlX.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(t * 2.2 + ff * 1.7));
      zlCirc(ffx, ffy, 3.6, '#fde68a');
    }
    zlX.globalAlpha = 1;
  }
  function zlHouse(t) {
    var alarm = state.zombies.some(function (z) { return z.y > 72; }) && state.phase === 'battle';
    // porch roof across bottom
    zlX.fillStyle = '#451a03'; zlRR(-10, 836, 1052, 26, 10); zlX.fill();
    for (var sh = 0; sh < 14; sh++) { zlX.fillStyle = sh % 2 ? '#7c2d12' : '#92400e'; zlRR(6 + sh * 74, 838, 68, 22, 8); zlX.fill(); }
    // siding
    var wg = zlX.createLinearGradient(0, 862, 0, 1000);
    wg.addColorStop(0, '#fef3c7'); wg.addColorStop(1, '#fcd9a0');
    zlX.fillStyle = wg; zlX.fillRect(0, 862, 1032, 138);
    zlX.strokeStyle = 'rgba(146,64,14,.35)'; zlX.lineWidth = 3;
    for (var sl = 0; sl < 4; sl++) { zlX.beginPath(); zlX.moveTo(0, 890 + sl * 30); zlX.lineTo(1032, 890 + sl * 30); zlX.stroke(); }
    // windows with curtains + cat silhouette
    [150, 882].forEach(function (wx, i) {
      zlX.fillStyle = '#78350f'; zlRR(wx - 66, 878, 132, 96, 12); zlX.fill();
      var glow = zlX.createRadialGradient(wx, 926, 8, wx, 926, 84);
      glow.addColorStop(0, '#fef9c3'); glow.addColorStop(1, '#f59e0b');
      zlX.fillStyle = glow; zlRR(wx - 56, 888, 112, 76, 9); zlX.fill();
      zlLine(wx, 888, wx, 964, '#78350f', 6); zlLine(wx - 56, 926, wx + 56, 926, '#78350f', 6);
      zlPoly([[wx - 56, 888], [wx - 22, 888], [wx - 40, 964], [wx - 56, 964]], 'rgba(190,24,93,.75)');
      zlPoly([[wx + 56, 888], [wx + 22, 888], [wx + 40, 964], [wx + 56, 964]], 'rgba(190,24,93,.75)');
      if (i === 0) { // cat in window
        zlEll(wx + 24, 950, 17, 12, '#292524'); zlCirc(wx + 38, 938, 10, '#292524');
        zlPoly([[wx + 31, 932], [wx + 33, 920], [wx + 39, 930]], '#292524');
        zlPoly([[wx + 41, 930], [wx + 47, 920], [wx + 48, 933]], '#292524');
        zlCirc(wx + 35, 937, 2.2, '#fde047'); zlCirc(wx + 43, 937, 2.2, '#fde047');
        zlX.strokeStyle = '#292524'; zlX.lineWidth = 5; zlX.lineCap = 'round';
        zlX.beginPath(); zlX.moveTo(wx + 8, 952); zlX.quadraticCurveTo(wx - 6, 936 + Math.sin(t * 2.4) * 5, wx + 2, 922); zlX.stroke();
      } else { // plant pot silhouette
        zlPoly([[wx - 18, 964], [wx + 18, 964], [wx + 12, 938], [wx - 12, 938]], '#b45309');
        zlLeaf(wx, 940, 0.62, -1.2, '#166534'); zlLeaf(wx, 940, 0.62, Math.PI + 1.2, '#15803d'); zlLeaf(wx, 938, 0.58, -1.57, '#16a34a');
      }
      // flower box
      zlX.fillStyle = '#92400e'; zlRR(wx - 62, 968, 124, 18, 7); zlX.fill();
      for (var fb = 0; fb < 6; fb++) zlCirc(wx - 48 + fb * 19, 966, 7, ['#f472b6', '#fde047', '#fff'][fb % 3]);
    });
    // centre door + brain jar pedestal
    zlX.fillStyle = '#7c2d12'; zlRR(446, 866, 140, 134, 16); zlX.fill();
    zlX.fillStyle = '#9a3412'; zlRR(458, 878, 116, 110, 12); zlX.fill();
    zlEll(516, 912, 30, 24, '#fef08a'); zlX.strokeStyle = '#78350f'; zlX.lineWidth = 5;
    zlX.beginPath(); zlX.ellipse(516, 912, 30, 24, 0, 0, 7); zlX.stroke();
    zlLine(516, 888, 516, 936, '#78350f', 5);
    zlCirc(562, 946, 7, '#fbbf24');
    // wreath
    zlX.strokeStyle = '#166534'; zlX.lineWidth = 11;
    zlX.beginPath(); zlX.arc(516, 912, 40, 0, 7); zlX.stroke();
    for (var wr = 0; wr < 8; wr++) zlCirc(516 + Math.cos(wr * 0.79 + t * 0.2) * 40, 912 + Math.sin(wr * 0.79 + t * 0.2) * 40, 6, wr % 2 ? '#f472b6' : '#fde047');
    // brain in glowing jar on pedestal before door
    var pulse = 1 + Math.sin(t * 3.2) * 0.05;
    var bg2 = zlX.createRadialGradient(516, 946, 6, 516, 946, 86);
    bg2.addColorStop(0, 'rgba(244,114,182,.75)'); bg2.addColorStop(1, 'rgba(244,114,182,0)');
    zlX.fillStyle = bg2; zlX.fillRect(424, 856, 184, 144);
    zlX.fillStyle = '#57534e'; zlRR(484, 972, 64, 28, 8); zlX.fill();
    zlX.fillStyle = 'rgba(186,230,253,.45)'; zlRR(482, 902, 68, 74, 18); zlX.fill();
    zlX.strokeStyle = 'rgba(224,242,254,.9)'; zlX.lineWidth = 3.6; zlRR(482, 902, 68, 74, 18); zlX.stroke();
    zlX.fillStyle = '#92400e'; zlRR(478, 892, 76, 14, 7); zlX.fill();
    zlX.save(); zlX.translate(516, 940); zlX.scale(pulse, pulse);
    zlEll(-13, -4, 17, 14, '#f9a8d4'); zlEll(13, -4, 17, 14, '#f472b6'); zlEll(0, -14, 18, 13, '#fbcfe8');
    zlX.strokeStyle = 'rgba(190,24,93,.65)'; zlX.lineWidth = 3;
    zlX.beginPath(); zlX.arc(-13, -6, 9, 0.4, 2.6); zlX.stroke();
    zlX.beginPath(); zlX.arc(13, -6, 9, 0.5, 2.8); zlX.stroke();
    zlX.beginPath(); zlX.moveTo(0, -26); zlX.quadraticCurveTo(4, -12, 0, 2); zlX.stroke();
    zlCirc(-7, 2, 2.6, '#1c0a00'); zlCirc(8, 2, 2.6, '#1c0a00');
    zlX.restore();
    if (state.brains <= 0) { zlX.fillStyle = 'rgba(69,10,10,.55)'; zlRR(446, 866, 140, 134, 16); zlX.fill(); }
    // porch pillars + lanterns (alarm flash)
    [330, 702].forEach(function (px, i) {
      zlX.fillStyle = '#fff7ed'; zlRR(px - 13, 862, 26, 138, 9); zlX.fill();
      zlX.fillStyle = '#e7c08a'; zlRR(px - 17, 862, 34, 16, 7); zlX.fill(); zlRR(px - 17, 976, 34, 16, 7); zlX.fill();
      var lampOn = alarm ? Math.sin(t * 10) > 0 : true;
      zlLine(px, 862, px, 884, '#44403c', 4);
      zlCirc(px, 898, 17, alarm && lampOn ? '#f87171' : '#fde68a');
      zlX.strokeStyle = '#92400e'; zlX.lineWidth = 3.4; zlX.beginPath(); zlX.arc(px, 898, 17, 0, 7); zlX.stroke();
      zlCirc(px, 898, 7, '#fff7cc');
    });
    // bushes + mailbox + welcome sign
    [60, 300, 732, 972].forEach(function (bx, i) {
      zlCirc(bx, 972, 38, '#166534'); zlCirc(bx - 30, 984, 27, '#15803d'); zlCirc(bx + 30, 984, 27, '#22c55e');
      for (var bf = 0; bf < 5; bf++) zlCirc(bx - 26 + bf * 14, 958 + (bf % 3) * 9, 5, ['#f472b6', '#fff', '#fde047'][bf % 3]);
    });
    zlX.fillStyle = '#334155'; zlRR(38, 892, 74, 42, 18); zlX.fill();
    zlX.fillStyle = '#475569'; zlRR(38, 892, 74, 16, 8); zlX.fill();
    zlLine(75, 934, 75, 982, '#78350f', 9);
    zlPoly([[112, 896], [112, 872], [132, 884]], '#dc2626');
    zlX.fillStyle = '#fff'; zlX.font = '900 19px system-ui, sans-serif'; zlX.textAlign = 'center'; zlX.textBaseline = 'middle';
    zlX.fillText('🧠', 75, 914);
    zlX.fillStyle = 'rgba(69,26,3,.92)'; zlRR(796, 884, 196, 40, 12); zlX.fill();
    zlX.strokeStyle = '#fbbf24'; zlX.lineWidth = 2.8; zlRR(796, 884, 196, 40, 12); zlX.stroke();
    zlX.fillStyle = '#fef3c7'; zlX.font = '900 21px system-ui, sans-serif';
    zlX.fillText('PROTECT BRAINS!', 894, 905);
    if (alarm) {
      zlX.fillStyle = 'rgba(220,38,38,' + (0.10 + 0.08 * Math.sin(t * 9)) + ')';
      zlX.fillRect(0, 0, 1032, 1000);
      zlX.fillStyle = '#fecaca'; zlX.font = '900 34px system-ui, sans-serif';
      zlX.fillText('🚨 ZOMBIE AT THE HOUSE! 🚨', 516, 300);
    }
  }
  function zlDraw(t) {
    var now = Date.now();
    if (state.phase !== zlPrev.phase) {
      if (state.phase === 'ceremony') {
        var heroWon = state.ceremony && state.ceremony.winner === 'hero';
        zlSpawn(516, 420, 90, heroWon ? ['#fde047', '#4ade80', '#f472b6', '#fff'] : ['#a3e635', '#c084fc', '#f472b6', '#fff'], 640, 340, 15, 230);
        zlShakeAt = now;
      }
      zlPrev.phase = state.phase;
    }
    if (state.plants.length > zlPrev.plants && zlPrev.plants > 0)
      zlSpawn(516, 720, 24, ['#4ade80', '#bbf7d0', '#fde047'], 560, 200, 11, 260);
    if (state.zombies.length > zlPrev.zombies && zlPrev.zombies > 0)
      zlSpawn(516, 320, 24, ['#a3e635', '#e2e8f0', '#c084fc'], 560, 160, 11, 220);
    zlPrev.plants = state.plants.length; zlPrev.zombies = state.zombies.length;
    if (state.totalGifts > zlPrev.gifts) { zlSpawn(516, 520, 32, ['#fde047', '#f472b6', '#fff'], 520, 260, 13, 240); zlPrev.gifts = state.totalGifts; }
    if (state.sunBursts > zlPrev.bursts) { zlBurstAt = now; zlPrev.bursts = state.sunBursts; }
    if (state.brains < zlPrev.brains) { zlShakeAt = now; zlSpawn(516, 920, 60, ['#f472b6', '#f87171', '#fff'], 420, 300, 14, 300); }
    zlPrev.brains = state.brains;
    if (state.zombiesDefeated > zlPrev.defeated) { zlSpawn(180 + Math.random() * 670, 380 + Math.random() * 300, 26, ['#a3e635', '#fef9c3', '#fff'], 300, 220, 12, 300); zlPrev.defeated = state.zombiesDefeated; }
    if (state.plantsEaten > zlPrev.eaten) { zlSpawn(180 + Math.random() * 670, 640 + Math.random() * 140, 26, ['#4ade80', '#fde047', '#fff'], 300, 220, 12, 300); zlPrev.eaten = state.plantsEaten; }
    if (state.phase === 'ceremony' && Math.random() < 0.26)
      zlSpawn(140 + Math.random() * 750, 380 + Math.random() * 90, 3, ['#fde047', '#4ade80', '#f472b6', '#fff'], 140, 70, 13, 210);
    if (Math.random() < 0.22) // falling leaves
      zlParts.push({ x: Math.random() * 1032, y: 250, vx: Math.sin(t * 2) * 36, vy: 42 + Math.random() * 36, life: 1, decay: 0.005, c: ['#84cc16', '#f59e0b', '#4ade80'][Math.floor(Math.random() * 3)], s: 10 + Math.random() * 8, g: 8, rot: Math.random() * 7, vr: 0.08, rect: true });

    zlX.save();
    if (now - zlShakeAt < 420) { var sh = (1 - (now - zlShakeAt) / 420) * 9; zlX.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh); }
    zlScene(t);
    var ceremony = state.phase === 'ceremony';
    var heroWon2 = ceremony && state.ceremony && state.ceremony.winner === 'hero';
    // pea projectiles (presentation: cycle from plant to nearest zombie in lane)
    if (state.phase === 'battle') {
      state.plants.forEach(function (p) {
        var target = null;
        state.zombies.forEach(function (z) {
          if (z.lane === p.lane && z.y < p.y + 4 && (!target || z.y > target.y)) target = z;
        });
        if (!target) return;
        var shots = p.kind === 'multi' ? 3 : 1;
        for (var si2 = 0; si2 < shots; si2++) {
          var ph = (t * 1.5 + p.id * 0.37 + si2 * 0.33) % 1;
          var px = zlLaneX(p.lane) + (si2 - (shots - 1) / 2) * 26;
          var py = zlMapY(p.y) - 150 + (zlMapY(target.y) - 70 - (zlMapY(p.y) - 150)) * ph;
          var pr = p.kind === 'champion' ? 15 : p.kind === 'multi' ? 10 : 11;
          zlCirc(px, py, pr, p.kind === 'champion' ? '#f97316' : '#4ade80');
          zlCirc(px - pr * 0.35, py - pr * 0.35, pr * 0.38, 'rgba(255,255,255,.85)');
          if (ph > 0.93 && Math.random() < 0.5)
            zlSpawn(px, py, 3, ['#4ade80', '#fef9c3'], 170, 110, 9, 320);
        }
      });
    }
    // units sorted by depth
    var units = state.plants.concat(state.zombies).slice().sort(function (a, b) { return a.y - b.y; });
    var ceremonyZombieX = {};
    if (ceremony) state.zombies.forEach(function (z, i) {
      ceremonyZombieX[z.id] = state.zombies.length <= 1 ? 516 : 118 + i * (796 / (state.zombies.length - 1));
    });
    units.forEach(function (u) {
      var jitter = (((u.id * 37) % 3) - 1) * 32;
      var x = zlLaneX(u.lane) + jitter + (u.side === 'hero' ? (u.y - 74) * 1.7 : 0), y = zlMapY(u.y);
      if (ceremony && u.side === 'villain') { x = ceremonyZombieX[u.id]; y = 486 + ((u.id * 29) % 3) * 34; }
      var s = 0.60 + (u.y / 100) * 0.30;
      if (u.kind === 'champion' || u.kind === 'wall') s *= 1.08;
      if (u.side === 'hero') {
        var firing = state.phase === 'battle' && state.zombies.some(function (z) { return z.lane === u.lane && z.y < u.y + 4; });
        zlPlant(x, y, s, u, t, { cheer: heroWon2, wilt: ceremony && !heroWon2, firing: firing });
      } else {
        var eating = state.phase === 'battle' && state.plants.some(function (p) {
          return p.lane === u.lane && p.y > u.y && p.y - u.y < 9;
        });
        zlZombie(x, y, s, u, t, { cheer: ceremony && !heroWon2, dizzy: heroWon2, eating: eating });
        if (eating && Math.random() < 0.35)
          zlSpawn(x, y - 60 * s, 2, ['#4ade80', '#bbf7d0'], 180, 130, 9, 320);
      }
      zlTag(x, y + 30, u);
    });
    if (!units.length) {
      zlX.fillStyle = 'rgba(20,83,45,.88)'; zlRR(216, 500, 600, 62, 31); zlX.fill();
      zlX.fillStyle = '#ecfccb'; zlX.font = '900 30px system-ui, sans-serif'; zlX.textAlign = 'center'; zlX.textBaseline = 'middle';
      zlX.fillText('Comment PLANT 🌻 or ZOMBIE 🧟 to pick a side!', 516, 532);
    }
    // sun burst rays
    if (now - zlBurstAt < 800) {
      var ba = 1 - (now - zlBurstAt) / 800;
      var rg = zlX.createRadialGradient(516, 300, 20, 516, 300, 720);
      rg.addColorStop(0, 'rgba(254,249,195,' + (0.85 * ba) + ')');
      rg.addColorStop(0.5, 'rgba(253,224,71,' + (0.4 * ba) + ')');
      rg.addColorStop(1, 'rgba(253,224,71,0)');
      zlX.fillStyle = rg; zlX.fillRect(0, 0, 1032, 1000);
      zlX.save(); zlX.translate(516, 300); zlX.rotate(t * 0.7);
      zlX.fillStyle = 'rgba(253,224,71,' + (0.35 * ba) + ')';
      for (var ray = 0; ray < 12; ray++) { zlX.rotate(Math.PI / 6); zlPoly([[0, 0], [760, -34], [760, 34]], 'rgba(253,224,71,' + (0.30 * ba) + ')'); }
      zlX.restore();
      zlCirc(516, 300, 58, '#fef08a'); zlCirc(516, 300, 44, '#fde047');
      zlCirc(502, 292, 5, '#854d0e'); zlCirc(530, 292, 5, '#854d0e');
      zlX.strokeStyle = '#854d0e'; zlX.lineWidth = 4.4;
      zlX.beginPath(); zlX.arc(516, 302, 19, 0.25, Math.PI - 0.25); zlX.stroke();
      if (Math.random() < 0.8) zlSpawn(180 + Math.random() * 670, 340 + Math.random() * 320, 4, ['#fde047', '#fff'], 300, 200, 11, 260);
    }
    zlDrawParts();
    zlX.restore();
  }
  function zlLoop() { zlDraw((Date.now() - zlT0) / 1000); requestAnimationFrame(zlLoop); }
  requestAnimationFrame(zlLoop);


  // ------------------------------------------------------------ boot
  restore();
  setupRound();
  feed.push({ viewer: null, text: '🧟 Welcome to Zombie Lawn! Comment PLANT/HERO 🌻 or ZOMBIE 🧟 — gifts field your units!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'plant' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'zombie' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'hero' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'zombie' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'zombie' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'plant' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Maya', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'plant' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'brains!' }, delayMs: 500 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        round: state.round, match: state.match,
        heroScore: state.heroScore, villainScore: state.villainScore,
        heroMatches: state.heroMatches, villainMatches: state.villainMatches,
        brains: state.brains, sun: state.sun, horde: state.horde,
        heroPlayers: sidePlayers('hero'), villainPlayers: sidePlayers('villain'),
        sides: state.sides,
        plants: state.plants.map(function (u) {
          return { kind: u.kind, lane: u.lane, hp: Math.ceil(u.hp), owner: u.owner, gold: u.gold };
        }),
        zombies: state.zombies.map(function (u) {
          return { kind: u.kind, lane: u.lane, y: Math.round(u.y),
            hp: Math.ceil(u.hp), owner: u.owner, gold: u.gold };
        }),
        wavesSent: state.wavesSent, unitsSpawned: state.unitsSpawned,
        zombiesDefeated: state.zombiesDefeated, plantsEaten: state.plantsEaten,
        sunBursts: state.sunBursts, lastBreach: state.lastBreach,
        ceremony: state.ceremony,
        topHeroes: topContributors('hero').slice(0, 5).map(function (c) {
          return { name: c.name, points: c.points };
        }),
        topVillains: topContributors('villain').slice(0, 5).map(function (c) {
          return { name: c.name, points: c.points };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      store.clear();
      setupRound();
    }
  });
})();


/* ===== PASS-2 JUICE LAYER (visual/audio only — scoring, event mapping,
   persistence and test sequences untouched) ===== */
(function () {
  'use strict';
  var CFG = {"scene": "zl-scene", "lb": null, "anchor": [0.5, 0.5], "promptTop": 14, "accent": "#4d7c0f", "accent2": "#d9f99d", "glow": "rgba(163,230,53,.30)", "card": "rgba(26,46,5,.95)", "vig": "rgba(101,163,13,.6)", "palette": ["#a3e635", "#d9f99d", "#facc15", "#c084fc", "#ffffff"], "glyphs": ["\ud83e\udde0", "\ud83c\udf31", "\ud83e\udddf", "\u2600\ufe0f"], "shape": "circle", "gravity": 0.2, "burstUp": 5, "amb": [0.4, 0.3], "ambGlyph": false, "wave": "triangle", "scale": [262, 311, 349, 440, 523], "special": "stamp", "stampWord": "BRAINS!", "prompt": "\ud83d\udcac TYPE \u201cPLANT\u201d OR \u201cZOMBIE\u201d \u2014 PICK A SIDE!", "tips": ["\ud83c\udf31 Heroes plant fighting vegetables!", "\ud83e\udddf Villains send zombies for the brains!", "\ud83c\udf81 Gifts field stronger units!", "\ud83e\udde0 Zombie reaches the house = villains win!"], "attractTitle": "\ud83e\udddf ZOMBIE LAWN", "mood0": "\ud83c\udfe1 Lawn: quiet\u2026 too quiet", "comboWords": ["SPROUTING!", "HORDE GROWS!", "LAWN WAR!", "BRAIN FEVER!"], "labels": {"small": "{n} fields a unit! \ud83c\udf31", "medium": "{n} \u2014 BIG UNIT! \ud83c\udf3b", "large": "{n} \u2014 GOLD UNIT!! \ud83d\udc51", "like": "sun + \u2600\ufe0f", "comment": "{n} enlists \u2694\ufe0f", "follow": "{n} picks a side \ud83c\udfe1", "share": "{n} picks a side \ud83c\udfe1", "join": "{n} on the lawn \ud83c\udf3f"}, "mood": "return s.brains<=1?'\ud83c\udfe1 House: \ud83d\ude31 LAST BRAINS!':s.zombies.length>=6?'\ud83c\udfe1 Lawn: \ud83e\udddf horde incoming!':s.phase==='ceremony'?'\ud83c\udfe1 Lawn: \ud83c\udfc6 round decided':'\ud83c\udfe1 Lawn: \ud83d\udc40 quiet\u2026 too quiet';", "tension": "if(s.brains===1&&p.brains>1)return['last-brain','\ud83e\udde0 ONE brain left \u2014 heroes, HOLD THE LAWN!','alarm']; if(s.heroScore===s.villainScore&&s.heroScore>0&&p.heroScore!==p.villainScore)return['tied','\u2694\ufe0f Match TIED '+s.heroScore+'\u2013'+s.villainScore+' \u2014 next round takes it!','warm']; if(s.zombies.length>=7&&p.zombies.length<7)return['horde','\ud83e\udddf HORDE WARNING \u2014 '+s.zombies.length+' zombies on the lawn!','warm']; return null;", "celebrate": "if(s.heroScore>p.heroScore)return['\ud83c\udf31 HEROES TAKE THE ROUND!','Score '+s.heroScore+'\u2013'+s.villainScore+' \u00b7 brains saved: '+s.brains+'. Intermission \u2014 switch sides if you dare!']; if(s.villainScore>p.villainScore)return['\ud83e\udddf VILLAINS EAT THE BRAINS!','Score '+s.heroScore+'\u2013'+s.villainScore+' \u00b7 the house has fallen. Heroes, replant everything!']; return null;"};
  try { init(); } catch (e) { /* juice must never break the game */ }
  function init() {
    if (!window.TikLive) return;
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    scene.style.setProperty('--p2-accent', CFG.accent);
    scene.style.setProperty('--p2-accent2', CFG.accent2);
    scene.style.setProperty('--p2-glow', CFG.glow);
    scene.style.setProperty('--p2-card', CFG.card);
    var top = CFG.promptTop || 14;

    var spot = document.createElement('div'); spot.className = 'p2-spot';
    spot.style.left = (CFG.anchor[0] * 100) + '%'; spot.style.top = (CFG.anchor[1] * 100) + '%';
    scene.appendChild(spot);
    var vig = document.createElement('div'); vig.className = 'p2-vig';
    vig.style.boxShadow = 'inset 0 0 140px 50px ' + CFG.vig;
    scene.appendChild(vig);
    var fx = document.createElement('canvas'); fx.className = 'p2-fx';
    scene.appendChild(fx);
    var ctx = fx.getContext('2d');
    var W = 1032, H = 900;
    function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 900; fx.width = Math.round(W/2); fx.height = Math.round(H/2); }
    sizeFx(); window.addEventListener('resize', sizeFx); setTimeout(sizeFx, 600);

    var prompt = document.createElement('div'); prompt.className = 'p2-prompt';
    prompt.style.bottom = '92px'; prompt.textContent = CFG.prompt;
    scene.appendChild(prompt);
    var comboEl = document.createElement('div'); comboEl.className = 'p2-combo';
    comboEl.style.top = (top + 4) + 'px';
    comboEl.innerHTML = '<div class="p2-combo-n">x0</div><div class="p2-combo-w"></div><div class="p2-combo-bar"><div class="p2-combo-fill"></div></div>';
    scene.appendChild(comboEl);
    var comboN = comboEl.querySelector('.p2-combo-n'), comboW = comboEl.querySelector('.p2-combo-w'),
        comboFill = comboEl.querySelector('.p2-combo-fill');
    var moodEl = document.createElement('div'); moodEl.className = 'p2-mood';
    moodEl.style.top = (top + 84) + 'px'; moodEl.style.left = 'auto'; moodEl.style.right = '14px'; moodEl.style.transformOrigin = 'right center'; moodEl.textContent = CFG.mood0;
    scene.appendChild(moodEl);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute';
    muteBtn.style.top = (top + 2) + 'px'; muteBtn.title = 'Sound on/off';
    function paintMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
    paintMute();
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
    scene.appendChild(muteBtn);
    var tensionEl = document.createElement('div'); tensionEl.className = 'p2-tension';
    tensionEl.style.top = (top + 84) + 'px'; scene.appendChild(tensionEl);
    var cardEl = document.createElement('div'); cardEl.className = 'p2-card';
    cardEl.innerHTML = '<div class="p2-card-t"></div><div class="p2-card-s"></div>';
    scene.appendChild(cardEl);
    var stampEl = document.createElement('div'); stampEl.className = 'p2-stamp';
    scene.appendChild(stampEl);

    // ---------- synth SFX tiers (own context, mute shared with engine) ----------
    var AC = null;
    function tone(f, dur, type, gain, delay, slide) {
      if (TikLive.audio.isMuted()) return;
      try {
        if (!AC) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return; AC = new C(); }
        if (AC.state === 'suspended') AC.resume().catch(function () {});
        var t0 = AC.currentTime + (delay || 0);
        var o = AC.createOscillator(), g = AC.createGain();
        o.type = type || CFG.wave; o.frequency.setValueAtTime(f, t0);
        if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t0 + dur);
        g.gain.setValueAtTime(gain || 0.07, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur + 0.03);
      } catch (e) {}
    }
    function arp(n, step, dur, gain) {
      for (var i = 0; i < n; i++) tone(CFG.scale[i % CFG.scale.length] * (i >= CFG.scale.length ? 2 : 1), dur || 0.22, CFG.wave, gain || 0.07, i * (step || 0.09));
    }
    function sfx(kind) {
      if (kind === 'small') { tone(CFG.scale[0], 0.14, CFG.wave, 0.06); tone(CFG.scale[2], 0.18, CFG.wave, 0.05, 0.06); }
      else if (kind === 'medium') arp(3, 0.08, 0.24, 0.07);
      else if (kind === 'large') { tone(CFG.scale[0] / 2, 0.5, 'sine', 0.13, 0, -60); arp(5, 0.09, 0.3, 0.08); }
      else if (kind === 'combo') tone(CFG.scale[Math.min(CFG.scale.length - 1, combo)] * 2, 0.12, 'triangle', 0.05);
      else if (kind === 'alarm') { tone(196, 0.28, 'square', 0.05); tone(196, 0.28, 'square', 0.05, 0.34); }
      else if (kind === 'fanfare') { arp(6, 0.12, 0.42, 0.08); tone(CFG.scale[0] / 2, 0.8, 'sine', 0.1, 0); }
      else if (kind === 'sad') { tone(CFG.scale[2], 0.35, 'sine', 0.07); tone(CFG.scale[0], 0.55, 'sine', 0.07, 0.3, -40); }
      else tone(CFG.scale[1], 0.12, CFG.wave, 0.045);
    }

    // ---------- particles / floating text ----------
    var parts = [], floats = [], rings = [];
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function burst(x, y, n, power, glyphMix) {
      for (var i = 0; i < n; i++) {
        var a = rnd(0, Math.PI * 2), v = rnd(0.25, 1) * (power || 7);
        parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (CFG.burstUp || 3),
          g: CFG.gravity, life: 1, decay: rnd(0.008, 0.02), size: rnd(7, 20),
          rot: rnd(0, 6.3), vr: rnd(-0.25, 0.25),
          col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
          glyph: (glyphMix && Math.random() < glyphMix) ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null,
          shape: CFG.shape });
      }
      if (parts.length > 380) parts.splice(0, parts.length - 380);
    }
    function rain(n) {
      for (var i = 0; i < n; i++) parts.push({ x: rnd(0, W), y: rnd(-H * 0.35, -10), vx: rnd(-1.6, 1.6),
        vy: rnd(2.5, 6), g: 0.05, life: 1, decay: rnd(0.003, 0.007), size: rnd(9, 24),
        rot: rnd(0, 6.3), vr: rnd(-0.3, 0.3), col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
        glyph: Math.random() < 0.22 ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null, shape: CFG.shape });
    }
    function floatText(x, y, text, size, col) {
      floats.push({ x: x, y: y, text: text, size: size || 44, col: col || '#fff', t: 0 });
      if (floats.length > 4) floats.shift();
    }
    function ring(x, y, col, max) { rings.push({ x: x, y: y, r: 12, max: max || 260, col: col || CFG.accent2, a: 0.9 }); }
    // ambient parallax: far layer small/slow, near layer big/fast
    var amb = [];
    for (var ai = 0; ai < 24; ai++) amb.push({ x: Math.random(), y: Math.random(), far: ai < 15, ph: rnd(0, 6.3) });
    var lastT = performance.now();
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min(7, (now - lastT) / 16.7); lastT = now;
      ctx.setTransform(0.5,0,0,0.5,0,0); ctx.clearRect(0, 0, W, H);
      // ambient
      for (var i = 0; i < amb.length; i++) {
        var p = amb[i], sp = (p.far ? 0.00016 : 0.00042) * dt;
        p.x += CFG.amb[0] * sp; p.y += CFG.amb[1] * sp; p.ph += 0.02 * dt;
        if (p.x > 1.05) p.x = -0.05; if (p.x < -0.05) p.x = 1.05;
        if (p.y > 1.05) p.y = -0.05; if (p.y < -0.05) p.y = 1.05;
        var ax = p.x * W + Math.sin(p.ph) * (p.far ? 8 : 20), ay = p.y * H;
        ctx.globalAlpha = p.far ? 0.16 : 0.3;
        ctx.fillStyle = CFG.palette[i % CFG.palette.length];
        if (CFG.ambGlyph && !p.far) { ctx.font = '30px serif'; ctx.fillText(CFG.glyphs[i % CFG.glyphs.length], ax, ay); }
        else { ctx.beginPath(); ctx.arc(ax, ay, p.far ? 4 : 9, 0, 6.3); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      // rings
      rings = rings.filter(function (r) { return r.a > 0.02; });
      rings.forEach(function (r) {
        r.r += (r.max - r.r) * 0.09 * dt; r.a *= Math.pow(0.94, dt);
        ctx.globalAlpha = r.a; ctx.strokeStyle = r.col; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.3); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      // particles with gravity
      parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 60; });
      parts.forEach(function (p) {
        p.vy += p.g * dt; p.vx *= Math.pow(0.985, dt); p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        if (p.glyph) { ctx.font = (p.size * 1.7) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(p.glyph, 0, 0); }
        else if (p.shape === 'rect') { ctx.fillStyle = p.col; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
        else if (p.shape === 'bubble') { ctx.strokeStyle = p.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(-p.size / 6, -p.size / 6, p.size / 7, 0, 6.3); ctx.fill(); }
        else { ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.fill(); }
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      // floating score text: pop-in overshoot, rise, fade (tween, no teleport)
      floats = floats.filter(function (f) { return f.t < 1; });
      floats.forEach(function (f) {
        f.t += 0.02 * dt;
        var pop = f.t < 0.16 ? (0.4 + (f.t / 0.16) * 0.85) : 1.25 - Math.min(0.25, (f.t - 0.16) * 0.5);
        var y = f.y - f.t * 150;
        ctx.save(); ctx.translate(f.x, y); ctx.scale(pop, pop);
        ctx.globalAlpha = f.t > 0.72 ? Math.max(0, 1 - (f.t - 0.72) / 0.28) : 1;
        ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.col; ctx.fillText(f.text, 0, 0); ctx.restore();
      });
      ctx.globalAlpha = 1;
      // combo decay bar
      if (combo > 0) {
        var left = Math.max(0, 1 - (Date.now() - comboAt) / 4500);
        comboFill.style.width = (left * 100) + '%';
        if (left <= 0) { combo = 0; comboEl.classList.remove('p2-on'); }
      }
    }
    requestAnimationFrame(frame);

    // ---------- shake / hit-stop / squash ----------
    function shake(mag) {
      if (!scene.animate) return;
      var k = [], n = 7;
      for (var i = 0; i <= n; i++) {
        var d = mag * (1 - i / n);
        k.push({ transform: 'translate(' + rnd(-d, d).toFixed(1) + 'px,' + rnd(-d, d).toFixed(1) + 'px) rotate(' + rnd(-d, d) * 0.06 + 'deg)' });
      }
      k.push({ transform: 'none' });
      scene.animate(k, { duration: 420, easing: 'ease-out' });
    }
    function squash(el, sx, sy, base) {
      base = base || '';
      if (el && el.animate) el.animate([
        { transform: base + ' scale(' + sx + ',' + sy + ')' },
        { transform: base + ' scale(1.06,0.94)' },
        { transform: base + ' scale(1,1)' }
      ], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    }

    // ---------- combo / prompt rotation / attract ----------
    var combo = 0, comboAt = 0, comboShown = 0, lastEventAt = Date.now(), tipIdx = 0, attractOn = false;
    function comboWord() {
      var w = CFG.comboWords;
      return combo >= 12 ? w[3] : combo >= 8 ? w[2] : combo >= 5 ? w[1] : combo >= 3 ? w[0] : '';
    }
    function bumpCombo(weight) {
      var now = Date.now();
      combo = (now - comboAt < 4500) ? combo + weight : weight;
      comboAt = now;
      if (combo >= 2) {
        comboEl.classList.add('p2-on');
        var from = comboShown, to = combo, t0 = performance.now();
        (function countUp(t) {
          var k = Math.min(1, (t - t0) / 320);
          comboShown = Math.round(from + (to - from) * k);
          comboN.textContent = 'x' + comboShown;
          if (k < 1) requestAnimationFrame(countUp);
        })(t0);
        comboW.textContent = comboWord();
        squash(comboEl, 1.25, 0.78);
        if (combo === 5 || combo === 8 || combo === 12) {
          floatText(W / 2, H * 0.34, comboWord() + ' x' + combo + '!', 40, CFG.accent2);
          burst(W / 2, H * 0.36, 26, 8, 0.3); sfx('combo');
        }
      }
    }
    setInterval(function () {
      tipIdx++;
      var idle = Date.now() - lastEventAt;
      if (idle > 15000) { // attract mode teaches the format
        attractOn = true;
        showCard(CFG.attractTitle, CFG.tips[tipIdx % CFG.tips.length] + '<br><br>👇 ' + CFG.prompt, 5600);
      } else if (!attractOn) {
        prompt.classList.add('p2-fade');
        setTimeout(function () {
          prompt.textContent = (tipIdx % 5 === 4) ? CFG.tips[tipIdx % CFG.tips.length] : CFG.prompt;
          prompt.classList.remove('p2-fade');
        }, 360);
      }
    }, 8000);

    var cardTimer = null;
    function showCard(title, sub, ms) {
      cardEl.querySelector('.p2-card-t').innerHTML = title;
      cardEl.querySelector('.p2-card-s').innerHTML = sub;
      cardEl.classList.add('p2-on');
      squash(cardEl, 1.08, 0.92, 'translate(-50%,-50%)');
      clearTimeout(cardTimer);
      cardTimer = setTimeout(function () { cardEl.classList.remove('p2-on'); attractOn = false; }, ms || 4500);
    }
    var tensionTimer = null, tensionKey = '', tensionAt = 0;
    function showTension(key, text, level) {
      var now = Date.now();
      if (key === tensionKey && now - tensionAt < 12000) return;
      tensionKey = key; tensionAt = now;
      tensionEl.textContent = text;
      tensionEl.className = 'p2-tension p2-on' + (level ? ' p2-' + level : '');
      squash(tensionEl, 1.12, 0.88, 'translateX(-50%)');
      clearTimeout(tensionTimer);
      tensionTimer = setTimeout(function () { tensionEl.classList.remove('p2-on'); }, 3400);
    }
    function stamp(word) {
      stampEl.textContent = word;
      stampEl.classList.remove('p2-on'); void stampEl.offsetWidth;
      stampEl.classList.add('p2-on');
    }
    function celebrate(title, sub, sad) {
      showCard(title, sub, 3800);
      if (sad) { sfx('sad'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1600); return; }
      sfx('fanfare'); rain(90); shake(9);
      setTimeout(function () { rain(70); burst(W / 2, H * 0.4, 60, 11, 0.35); }, 650);
      if (CFG.special === 'stamp') stamp(CFG.stampWord);
    }

    // ---------- event reactions ----------
    function anchorPt(jit) {
      return [W * CFG.anchor[0] + rnd(-(jit || 230), jit || 230), H * CFG.anchor[1] + rnd(-120, 90)];
    }
    function react(ev) {
      lastEventAt = Date.now();
      if (attractOn) { cardEl.classList.remove('p2-on'); attractOn = false; }
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var pt = anchorPt();
      spot.style.left = (pt[0] / W * 100) + '%'; spot.style.top = (pt[1] / H * 100) + '%';
      if (ev.type === 'gift') {
        var t = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(t === 'large' ? 3 : t === 'medium' ? 2 : 1);
        if (t === 'small') {
          burst(pt[0], pt[1], 16, 6, 0.4); ring(pt[0], pt[1], CFG.accent2, 150);
          floatText(pt[0], pt[1] - 40, CFG.labels.small.replace('{n}', name), 34, '#fff'); sfx('small');
        } else if (t === 'medium') {
          burst(pt[0], pt[1], 38, 9, 0.45); ring(pt[0], pt[1], CFG.accent2, 280); shake(4);
          floatText(pt[0], pt[1] - 50, CFG.labels.medium.replace('{n}', name), 40, '#fff'); sfx('medium');
        } else { // large: anticipation charge, then follow-through explosion
          floatText(pt[0], pt[1] - 90, '⚡ ' + name + ' ⚡', 40, CFG.accent2);
          ring(pt[0], pt[1], '#fff', 120); squash(prompt, 0.9, 1.14, 'translateX(-50%)');
          setTimeout(function () {
            burst(pt[0], pt[1], 85, 13, 0.5); ring(pt[0], pt[1], CFG.accent2, 430);
            ring(pt[0], pt[1], '#fff', 300); shake(11);
            floatText(pt[0], pt[1] - 60, CFG.labels.large.replace('{n}', name), 50, CFG.accent2);
            if (CFG.special === 'stamp') stamp(CFG.stampWord);
            if (CFG.special === 'beam') { for (var i = 0; i < 46; i++) parts.push({ x: pt[0] + rnd(-26, 26), y: rnd(-40, pt[1]), vx: rnd(-1, 1), vy: rnd(9, 16), g: 0, life: 1, decay: 0.03, size: rnd(8, 18), rot: 0, vr: 0, col: CFG.palette[i % CFG.palette.length], glyph: null, shape: 'rect' }); }
            if (CFG.special === 'ripple') { ring(pt[0], pt[1], CFG.accent2, 560); setTimeout(function () { ring(pt[0], pt[1], '#fff', 640); }, 220); }
            sfx('large');
          }, 280);
        }
      } else if (ev.type === 'like') {
        bumpCombo(1);
        burst(pt[0], H * 0.92, Math.min(26, 6 + (ev.count || 1) / 3), 5, 0.6);
        floatText(pt[0], H * 0.86, CFG.labels.like.replace('{n}', name), 32, '#fda4af');
        if (Math.random() < 0.5) sfx('pop');
      } else if (ev.type === 'comment') {
        bumpCombo(1);
        burst(pt[0], pt[1], 9, 4.5, 0.5);
        floatText(pt[0], pt[1] - 30, CFG.labels.comment.replace('{n}', name), 30, '#fff');
        sfx('pop');
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(1);
        burst(pt[0], pt[1], 22, 7, 0.5); ring(pt[0], pt[1], CFG.accent2, 210);
        floatText(pt[0], pt[1] - 44, CFG.labels[ev.type].replace('{n}', name), 36, '#fff');
        sfx('medium');
      }
    }
    ['gift', 'like', 'comment', 'follow', 'share', 'join'].forEach(function (t) { TikLive.on(t, react); });

    // ---------- state polling: mood, tension, celebration, rank flash ----------
    var prev = null, prevMood = CFG.mood0;
    var tensionFn = new Function('s', 'p', CFG.tension);
    var celebrateFn = new Function('s', 'p', CFG.celebrate);
    var moodFn = new Function('s', CFG.mood);
    setInterval(function () {
      var s = null;
      try { s = window.__tiklive && window.__tiklive.state(); } catch (e) {}
      if (!s || s.error) return;
      try {
        var m = moodFn(s);
        if (m && m !== prevMood) { prevMood = m; moodEl.textContent = m; squash(moodEl, 1.18, 0.82); }
        if (prev) {
          var c = celebrateFn(s, prev);
          if (c) celebrate(c[0], c[1], c[2]);
          var t = tensionFn(s, prev);
          if (t) { showTension(t[0], t[1], t[2]); if (t[2] === 'alarm') { sfx('alarm'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1400); shake(8); } }
        }
      } catch (e) {}
      prev = s;
    }, 450);

    if (CFG.lb) {
      var lb = document.getElementById(CFG.lb);
      if (lb && window.MutationObserver) {
        var seen = {};
        new MutationObserver(function () {
          Array.prototype.forEach.call(lb.children, function (row, i) {
            var key = row.textContent.replace(/\s+/g, ' ').slice(0, 60);
            if (seen[i] && seen[i] !== key) {
              row.classList.remove('p2-rank-flash'); void row.offsetWidth;
              row.classList.add('p2-rank-flash');
            }
            seen[i] = key;
          });
        }).observe(lb, { childList: true, characterData: true, subtree: true });
      }
    }
  }
})();

