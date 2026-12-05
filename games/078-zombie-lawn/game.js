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
