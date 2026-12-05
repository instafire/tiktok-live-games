/* Dead Run — zombie endless run as a CSS stand-in for the 3D city.
   One survivor auto-runs to the safe zone; gifts spawn named zombies
   (small = zombie, medium = brute, large = horde by default — the
   prompt's medium/large tiers each had a help AND a sabotage job, so
   the mode settings below flip them to arming the survivor instead).
   Shares drop aid, likes feed stamina, RUN joins the supporter rail. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '104-dead-run',
    // Route (suggested defaults — not stated on the page).
    routeMeters: 300,             // TEST-SHORTENED (real: 1000 m safe zone)
    routeGrowthMeters: 60,        // TEST-SHORTENED (real: +250 m per run)
    baseSpeedMps: 38,             // TEST-SHORTENED (real: ~6 m/s, 2-5 min runs)
    speedRampPer250m: 0.08,       // +8% speed every 250 m (difficulty ramp)
    introAutoStartMs: 1800,       // unattended fallback: run auto-starts
    ceremonyMs: 3400,             // TEST-SHORTENED (real: 12000 results)
    tickMs: 100,
    // Survival.
    hitsToDeath: 3,               // 3 hits = death (prompt default)
    startAmmo: 6,
    startArmor: 0,
    // Gift mapping. OPPOSITE-JOB TIERS: medium is brute OR arm, large
    // is horde OR supply. Default picks sabotage (the concept line);
    // flip either setting to make that tier help the survivor instead.
    mediumGiftMode: 'brute',      // 'brute' | 'arm' (ammo + armour)
    largeGiftMode: 'horde',       // 'horde' | 'supply' (armour + ammo + heal)
    hordeSize: 5,                 // zombies per large gift
    hordeCapMs: 4000,             // TEST-SHORTENED (real: 1 horde / 15 s;
                                  // extras queue FIFO, never dropped)
    calmMode: false,              // true: horde gifts become supply drops
    bruteHp: 2,                   // shots to drop a brute
    armAmmo: 4, armArmor: 1,
    supplyAmmo: 5, supplyArmor: 1, supplyHeal: 1,
    // Likes: stamina trickle, batched by the engine like meter.
    likesPerBoost: 50,            // 50 likes = +5% speed for 5 s
    boostPct: 0.05, boostMs: 5000, maxBoostStacks: 4,
    // Share = aid drop (bandage if hurt, else ammo); follow = head start.
    shareAidHeal: 1, shareAidAmmo: 3,
    rescueCooldownMs: 8000,       // TEST-SHORTENED (real: 60000 per viewer)
    followHeadStartMeters: 25,    // banked for the next run
    joinKeyword: 'run',
    // World pressure so an empty room still ends naturally.
    obstacleEveryMs: 2300,        // wrecked cars / barriers
    strayZombieEveryMs: 6500,     // ambient zombie, no gifter
    autoDodge: true,              // unattended fallback: hero jumps/slides
                                  // obstacles alone; streamer keys/buttons
                                  // pre-empt. Gifts never trigger it.
    rngSeed: 104,
    randomizeSeedOnLoad: false,   // flip true for a fresh obstacle pattern
    leaderboardRows: 4,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'intro',             // intro -> running -> ceremony -> …
      runNumber: 1,
      routeMeters: SETTINGS.routeMeters,
      distance: 0,
      hp: SETTINGS.hitsToDeath,
      ammo: SETTINGS.startAmmo,
      armor: SETTINGS.startArmor,
      boostStacks: 0, boostUntil: 0, likeBank: 0,
      entities: [],               // {id,kind,x,hp,viewer,brute}
      nextEntityId: 1,
      hordeQueue: [],             // pending hordes, never dropped
      lastHordeAt: 0,
      supporters: {},             // name -> RUN count
      helpers: {}, saboteurs: {}, viewers: {},
      headStartBank: 0,
      outcome: null,              // 'safe' | 'dead'
      wins: 0, deaths: 0, bestDistance: 0, // persisted
      zombiesSpawned: 0, zombiesShot: 0, hitsTaken: 0, obstaclesDodged: 0,
      lastObstacleAt: 0, lastStrayAt: 0,
      heroActionUntil: 0, heroAction: '',
      ceremonyEndsAt: 0, introStartedAt: Date.now(),
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var helpersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var saboteursBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var routeBar = TikLive.progressBar('🚩 ROUTE TO SAFE ZONE');
  var $ = function (id) { return document.getElementById(id); };
  $('dr-feed').appendChild(feed.root);
  $('dr-helpers').appendChild(helpersBoard.root);
  $('dr-saboteurs').appendChild(saboteursBoard.root);
  $('dr-route-bar').appendChild(routeBar.root);

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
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
  function setMoment(t) { $('dr-moment').textContent = t; }
  function setStatus(t) { $('dr-status').textContent = t; }
  function setLast(t) { $('dr-last').textContent = t; }
  function burst(emoji) {
    var fx = $('dr-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'dr-burst';
          s.textContent = [emoji, '✨', '💨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (10 + Math.random() * 34) + '%';
          s.style.fontSize = (40 + Math.random() * 36) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1400);
        }, i * 110);
      })(i);
    }
  }
  function topOf(map) {
    var best = null;
    Object.keys(map).forEach(function (n) {
      if (!best || map[n] > map[best]) best = n;
    });
    return best;
  }
  function speedMps() {
    var ramp = 1 + SETTINGS.speedRampPer250m *
      Math.floor(state.distance / 250);
    var boost = now() < state.boostUntil
      ? 1 + SETTINGS.boostPct * state.boostStacks : 1;
    return SETTINGS.baseSpeedMps * ramp * boost;
  }

  // ------------------------------------------------------------ run flow
  function startRun() {
    state.phase = 'running';
    state.distance = Math.min(state.headStartBank, state.routeMeters - 10);
    if (state.headStartBank > 0) {
      feed.push({ viewer: null, text: '➕ Followers banked a +' +
        state.headStartBank + ' m head start!' });
      state.headStartBank = 0;
    }
    state.hp = SETTINGS.hitsToDeath;
    state.ammo = SETTINGS.startAmmo;
    state.armor = SETTINGS.startArmor;
    state.entities = [];
    state.helpers = {}; state.saboteurs = {};
    state.outcome = null;
    state.lastObstacleAt = now();
    state.lastStrayAt = now();
    $('dr-ceremony').classList.add('hidden');
    $('dr-banner').textContent = '🏃 RUN! ' + state.routeMeters +
      ' m to the safe zone — gifts spawn zombies!';
    $('dr-banner').className = '';
    setStatus('🏃 Run #' + state.runNumber + ' — ' + state.routeMeters +
      ' m of ruined city between you and safety.');
    feed.push({ viewer: null, text: '🏃 Run #' + state.runNumber +
      ' started — ' + state.routeMeters + ' m route.' });
    TikLive.audio.pop();
    render();
  }
  function endRun(outcome) {
    state.phase = 'ceremony';
    state.outcome = outcome;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    var dist = Math.floor(state.distance);
    if (dist > state.bestDistance) state.bestDistance = dist;
    if (outcome === 'safe') { state.wins++; TikLive.audio.fanfare(); burst('🎉'); }
    else { state.deaths++; TikLive.audio.sad(); TikLive.audio.thud(); }
    $('dr-banner').textContent = outcome === 'safe'
      ? '🏕️ SAFE ZONE REACHED!' : '🧟 THE HORDE GOT HIM AT ' + dist + ' m';
    $('dr-banner').className = outcome === 'safe' ? 'win' : 'dead';
    $('dr-ceremony').classList.remove('hidden');
    $('dr-ceremony').className = outcome === 'safe' ? '' : 'dead';
    $('dr-ceremony-emoji').textContent = outcome === 'safe'
      ? '🏕️🎉🏃' : '🧟💀🌆';
    $('dr-ceremony-title').textContent = outcome === 'safe'
      ? 'SAFE ZONE REACHED!' : 'DEAD AT ' + dist + ' m';
    var heroName = outcome === 'safe' ? topOf(state.helpers)
      : topOf(state.saboteurs);
    $('dr-ceremony-face').innerHTML = heroName
      ? TikLive.avatarHTML(state.viewers[heroName] || { name: heroName }, 66)
      : '<span style="font-size:110px">' +
        (outcome === 'safe' ? '🏃' : '🧟') + '</span>';
    $('dr-ceremony-sub').innerHTML =
      (heroName ? (outcome === 'safe' ? '🆘 Top helper: <b>'
        : '🧟 Top saboteur: <b>') +
        TikLive.escapeHtml(heroName) + '</b><br>' : '') +
      '📏 ' + dist + ' / ' + state.routeMeters + ' m · 🧟 ' +
      state.zombiesSpawned + ' spawned · 🔫 ' + state.zombiesShot +
      ' shot down<br>🏆 Session: ' + state.wins + ' escapes · ' +
      state.deaths + ' deaths · best ' + state.bestDistance + ' m<br>' +
      'Next run: ' + (state.routeMeters + SETTINGS.routeGrowthMeters) +
      ' m route, faster spawns…';
    renderStandings();
    save();
    render();
  }
  function renderStandings() {
    var rows = [];
    [['🆘', topOf(state.helpers), state.helpers],
     ['🧟', topOf(state.saboteurs), state.saboteurs],
     ['🏃', topOf(state.supporters), state.supporters]].forEach(function (r) {
      if (!r[1]) return;
      rows.push('<div class="dr-stand"><span class="dr-stand-medal">' + r[0] +
        '</span>' + TikLive.avatarHTML(state.viewers[r[1]] ||
          { name: r[1] }, 44) +
        '<span class="dr-stand-name">' + TikLive.escapeHtml(r[1]) +
        '</span><span class="dr-stand-val">' + r[2][r[1]] + '</span></div>');
    });
    $('dr-ceremony-stand').innerHTML = rows.join('');
  }

  // ------------------------------------------------------------ entities
  function spawnZombie(viewer, brute, x) {
    state.entities.push({
      id: state.nextEntityId++, kind: 'zombie',
      x: x == null ? 96 : x, hp: brute ? SETTINGS.bruteHp : 1,
      brute: !!brute, viewer: viewer || null
    });
    state.zombiesSpawned++;
  }
  function spawnObstacle() {
    var kinds = ['🚗', '🚧', '🛢️', '🚙'];
    state.entities.push({
      id: state.nextEntityId++, kind: 'obstacle', x: 96,
      hp: 1, brute: false, viewer: null,
      emoji: kinds[Math.floor(rng() * kinds.length)],
      dodge: rng() < 0.5 ? 'jump' : 'slide'
    });
  }
  function takeHit(source) {
    if (state.armor > 0) {
      state.armor--;
      setMoment('🛡️ Armour absorbed the hit from ' + source + '!');
      TikLive.audio.thud();
      return;
    }
    state.hp--;
    state.hitsTaken++;
    TikLive.audio.thud();
    burst('💥');
    setMoment('💥 HIT by ' + source + '! ' + Math.max(0, state.hp) +
      ' hearts left.');
    if (state.hp <= 0) endRun('dead');
  }
  function shootNearest(manual) {
    var target = null;
    state.entities.forEach(function (e) {
      if (e.kind === 'zombie' && (!target || e.x < target.x)) target = e;
    });
    if (!target) { if (manual) setMoment('🔫 No zombie in range.'); return false; }
    if (state.ammo <= 0) { if (manual) setMoment('🔫 Click — out of ammo! Share for aid.'); return false; }
    state.ammo--;
    target.hp--;
    TikLive.audio.beep(180, 90);
    if (target.hp <= 0) {
      state.entities = state.entities.filter(function (e) { return e !== target; });
      state.zombiesShot++;
      burst('💥');
      setMoment('🔫 Dropped ' + (target.viewer ? target.viewer.name + "'s " : '') +
        (target.brute ? 'BRUTE' : 'zombie') + '! Ammo left: ' + state.ammo);
    } else {
      setMoment('🔫 Brute staggered — one more shot!');
    }
    return true;
  }
  function heroDodge(kind) {
    state.heroAction = kind;
    state.heroActionUntil = now() + 650;
    $('dr-hero').className = kind;
    TikLive.audio.beep(kind === 'jump' ? 720 : 340, 110);
    setTimeout(function () { $('dr-hero').className = ''; }, 650);
  }

  // ------------------------------------------------------------ tick
  function tick() {
    var t = now();
    if (state.phase === 'intro' &&
        t - state.introStartedAt >= SETTINGS.introAutoStartMs) startRun();
    if (state.phase === 'ceremony' && t >= state.ceremonyEndsAt) {
      state.runNumber++;
      state.routeMeters += SETTINGS.routeGrowthMeters;
      startRun(); // queued hordes carry into the next run, never dropped
    }
    if (state.phase !== 'running') { render(); return; }

    // Queued hordes fire when the cap window opens.
    if (state.hordeQueue.length &&
        t - state.lastHordeAt >= SETTINGS.hordeCapMs) {
      var h = state.hordeQueue.shift();
      if (h.deferredTier === 'small') {
        spawnZombie(h.viewer, false);
        state.saboteurs[h.viewer.name] =
          (state.saboteurs[h.viewer.name] || 0) + 1;
        setMoment('🧟 Queued gift lands: ' + h.viewer.name + "'s zombie!");
      } else if (h.deferredTier === 'medium' &&
          SETTINGS.mediumGiftMode !== 'arm') {
        spawnZombie(h.viewer, true);
        state.saboteurs[h.viewer.name] =
          (state.saboteurs[h.viewer.name] || 0) + 2;
        setMoment('💪 Queued gift lands: ' + h.viewer.name + "'s BRUTE!");
      } else if (h.deferredTier === 'medium') {
        armSurvivor(h.viewer, SETTINGS.armAmmo, SETTINGS.armArmor, 0,
          'Arms drop');
      } else if (h.deferredTier === 'large' &&
          (SETTINGS.largeGiftMode === 'supply' || SETTINGS.calmMode)) {
        armSurvivor(h.viewer, SETTINGS.supplyAmmo, SETTINGS.supplyArmor,
          SETTINGS.supplyHeal, 'Supply drop');
      } else {
        if (h.deferredTier === 'large') {
          state.saboteurs[h.viewer.name] =
            (state.saboteurs[h.viewer.name] || 0) + 5;
        }
        fireHorde(h.viewer);
      }
    }
    if (t - state.lastObstacleAt >= SETTINGS.obstacleEveryMs) {
      state.lastObstacleAt = t;
      spawnObstacle();
    }
    if (t - state.lastStrayAt >= SETTINGS.strayZombieEveryMs) {
      state.lastStrayAt = t;
      spawnZombie(null, false);
      feed.push({ viewer: null, text: '🧟 A stray zombie shambles in…' });
    }

    state.distance += speedMps() * (SETTINGS.tickMs / 1000);
    var closing = 13 + state.distance / 60; // entities approach faster late
    var survivors = [];
    state.entities.forEach(function (e) {
      e.x -= closing * (SETTINGS.tickMs / 1000) * (e.brute ? 0.8 : 1);
      if (e.kind === 'zombie' && e.x <= 26 && state.ammo > 0) {
        // Auto-fire in range; streamer Shoot button pre-empts earlier.
        survivors.push(e);
        shootNearest(false);
        return;
      }
      if (e.x <= 14) {
        if (e.kind === 'obstacle') {
          if (SETTINGS.autoDodge || t < state.heroActionUntil) {
            state.obstaclesDodged++;
            heroDodge(e.dodge);
            setMoment((e.dodge === 'jump' ? '⬆️ Jumped' : '⬇️ Slid under') +
              ' the wreck! (' + state.obstaclesDodged + ' dodged)');
          } else {
            takeHit('a wrecked car');
          }
        } else {
          takeHit(e.viewer ? e.viewer.name + "'s zombie" : 'a stray zombie');
        }
        return; // entity consumed either way
      }
      survivors.push(e);
    });
    // shootNearest may have removed entities; keep only still-live ones.
    state.entities = survivors.filter(function (e) {
      return e.hp > 0;
    });
    if (state.phase === 'running' && state.distance >= state.routeMeters) {
      state.distance = state.routeMeters;
      endRun('safe');
    }
    render();
  }

  function fireHorde(viewer) {
    state.lastHordeAt = now();
    for (var i = 0; i < SETTINGS.hordeSize; i++) {
      spawnZombie(viewer, false, 92 + i * 4);
    }
    TikLive.audio.beep(98, 420);
    burst('🧟');
    setMoment('🌊 HORDE! ' + viewer.name + ' sent ' + SETTINGS.hordeSize +
      ' zombies at once!');
    feed.push({ viewer: viewer, text: '🌊 ' + viewer.name +
      ' sent a horde of ' + SETTINGS.hordeSize + '!' });
  }
  function armSurvivor(viewer, ammo, armor, heal, label) {
    state.ammo += ammo;
    state.armor += armor;
    if (heal) state.hp = Math.min(SETTINGS.hitsToDeath, state.hp + heal);
    state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + 3;
    TikLive.audio.chaChing();
    burst('📦');
    setMoment('📦 ' + label + ' from ' + viewer.name + '! +' + ammo +
      ' ammo' + (armor ? ', +' + armor + ' armour' : '') +
      (heal ? ', +' + heal + ' ❤️' : '') + '.');
    feed.push({ viewer: viewer, text: '📦 ' + viewer.name + ' dropped ' +
      label.toLowerCase() + ' for the survivor.' });
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(700, function (batch) {
    state.likeBank += batch;
    while (state.likeBank >= SETTINGS.likesPerBoost) {
      state.likeBank -= SETTINGS.likesPerBoost;
      if (state.phase === 'running') {
        state.boostStacks = Math.min(SETTINGS.maxBoostStacks,
          state.boostStacks + 1);
        state.boostUntil = now() + SETTINGS.boostMs;
        setMoment('❤️ Stamina surge! +' +
          Math.round(SETTINGS.boostPct * state.boostStacks * 100) +
          '% speed for ' + (SETTINGS.boostMs / 1000) + ' s.');
        TikLive.audio.pop();
      }
    }
    render();
  });

  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var viewer = rememberViewer(ev.viewer);
    if (state.phase === 'intro') startRun();
    if (state.phase === 'ceremony') {
      // Paid gifts never drop: queue the effect into the next run.
      state.hordeQueue.push({ viewer: viewer, deferredTier: ev.tier });
      feed.push({ viewer: viewer, text: '🎁 ' + viewer.name +
        "'s gift is queued for the next run." });
      render();
      return;
    }
    if (ev.tier === 'small') {
      spawnZombie(viewer, false);
      state.saboteurs[viewer.name] =
        (state.saboteurs[viewer.name] || 0) + 1;
      TikLive.audio.beep(140, 220);
      setMoment('🧟 ' + viewer.name + ' spawned a zombie — it wears their face!');
      feed.push({ viewer: viewer, text: '🧟 ' + viewer.name +
        ' sent a zombie (' + ev.coins + ' coins).' });
    } else if (ev.tier === 'medium') {
      if (SETTINGS.mediumGiftMode === 'arm') {
        armSurvivor(viewer, SETTINGS.armAmmo, SETTINGS.armArmor, 0, 'Arms drop');
      } else {
        spawnZombie(viewer, true);
        state.saboteurs[viewer.name] =
          (state.saboteurs[viewer.name] || 0) + 2;
        TikLive.audio.beep(110, 320);
        burst('💪');
        setMoment('💪 BRUTE! ' + viewer.name +
          "'s brute zombie takes " + SETTINGS.bruteHp + ' shots!');
        feed.push({ viewer: viewer, text: '💪 ' + viewer.name +
          ' sent a BRUTE zombie (' + ev.coins + ' coins).' });
      }
    } else { // large
      if (SETTINGS.largeGiftMode === 'supply' || SETTINGS.calmMode) {
        armSurvivor(viewer, SETTINGS.supplyAmmo, SETTINGS.supplyArmor,
          SETTINGS.supplyHeal, 'Supply drop');
      } else if (now() - state.lastHordeAt < SETTINGS.hordeCapMs) {
        state.hordeQueue.push({ viewer: viewer });
        state.saboteurs[viewer.name] =
          (state.saboteurs[viewer.name] || 0) + 5;
        setMoment('🌊 ' + viewer.name + "'s horde is queued (" +
          state.hordeQueue.length + ' waiting) — it will come.');
        feed.push({ viewer: viewer, text: '🌊 ' + viewer.name +
          "'s horde queued behind the cap." });
      } else {
        state.saboteurs[viewer.name] =
          (state.saboteurs[viewer.name] || 0) + 5;
        fireHorde(viewer);
      }
    }
    render();
  });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var viewer = rememberViewer(ev.viewer);
    var text = (ev.text || '').trim().toLowerCase();
    if (text === SETTINGS.joinKeyword || text.indexOf(SETTINGS.joinKeyword) === 0) {
      state.supporters[viewer.name] =
        (state.supporters[viewer.name] || 0) + 1;
      if (state.phase === 'intro') startRun();
      setLast('🏃 ' + viewer.name + ' joined the supporter rail! (' +
        Object.keys(state.supporters).length + ' supporters)');
      feed.push({ viewer: viewer, text: '🏃 ' + viewer.name +
        ' is cheering the run on.' });
      TikLive.audio.pop();
    } else {
      setLast('💬 ' + viewer.name + ': "' + ev.text +
        '" — type RUN to join the rail!');
    }
    render();
  });

  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count;
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count);
  });

  TikLive.on('share', function (ev) {
    state.totalShares++;
    var viewer = rememberViewer(ev.viewer);
    if (!state.cooldowns.check('rescue:' + viewer.name,
        SETTINGS.rescueCooldownMs)) {
      setMoment('🔁 ' + viewer.name + ' shared again — aid drop recharging.');
      render();
      return;
    }
    if (state.phase === 'intro') startRun();
    if (state.hp < SETTINGS.hitsToDeath) {
      state.hp = Math.min(SETTINGS.hitsToDeath,
        state.hp + SETTINGS.shareAidHeal);
      setMoment('🩹 Aid drop! ' + viewer.name + "'s share bandaged +1 ❤️.");
    } else {
      state.ammo += SETTINGS.shareAidAmmo;
      setMoment('📦 Aid drop! ' + viewer.name + "'s share brought +" +
        SETTINGS.shareAidAmmo + ' ammo.');
    }
    state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + 2;
    TikLive.audio.chaChing();
    burst('🩹');
    feed.push({ viewer: viewer, text: '🔁 ' + viewer.name +
      ' shared — aid drop delivered.' });
    render();
  });

  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var viewer = rememberViewer(ev.viewer);
    state.headStartBank += SETTINGS.followHeadStartMeters;
    state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + 1;
    setMoment('➕ ' + viewer.name + ' followed! +' +
      SETTINGS.followHeadStartMeters + ' m head start banked for next run (' +
      state.headStartBank + ' m total).');
    feed.push({ viewer: viewer, text: '➕ ' + viewer.name +
      ' followed — head start banked.' });
    TikLive.audio.pop();
    render();
  });

  TikLive.on('join', function (ev) {
    state.totalJoins++;
    var viewer = rememberViewer(ev.viewer);
    setLast('👋 ' + viewer.name +
      ' entered the city — gift to spawn a zombie, or share to drop aid!');
    render();
  });

  // ------------------------------------------------------------ streamer
  $('dr-btn-jump').addEventListener('click', function () { heroDodge('jump'); });
  $('dr-btn-slide').addEventListener('click', function () { heroDodge('slide'); });
  $('dr-btn-shoot').addEventListener('click', function () {
    if (state.phase === 'running') shootNearest(true);
    render();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowUp') heroDodge('jump');
    else if (e.key === 'ArrowDown') heroDodge('slide');
    else if (e.key === ' ') { e.preventDefault(); shootNearest(true); render(); }
  });

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never changes mechanics/scoring.
  var drCanvas = $('dr-canvas');
  var dctx = drCanvas.getContext('2d');
  var drParts = [];
  var drPrev = { hp: null, armor: null, ammo: null, shot: 0, ids: {} };
  var drFlashUntil = 0, drShakeUntil = 0, drMuzzleUntil = 0;
  var drTracer = null, drLastDraw = 0, drBgCache = null,
      drRoadCache = null, drSafeCache = null;
  function dHash(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) {
      h = (h * 31 + name.charCodeAt(i)) >>> 0;
    }
    return h;
  }
  function dRnd(i) {
    var v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }
  function dCirc(x, y, r, fill) {
    dctx.beginPath(); dctx.arc(x, y, r, 0, 7);
    dctx.fillStyle = fill; dctx.fill();
  }
  function dEll(x, y, rx, ry, fill, rot) {
    dctx.beginPath(); dctx.ellipse(x, y, rx, ry, rot || 0, 0, 7);
    dctx.fillStyle = fill; dctx.fill();
  }
  function dRR(x, y, w, h, r, fill) {
    dctx.beginPath(); dctx.roundRect(x, y, w, h, r);
    dctx.fillStyle = fill; dctx.fill();
  }
  function dLimb(x1, y1, x2, y2, w, color) {
    dctx.strokeStyle = color; dctx.lineWidth = w; dctx.lineCap = 'round';
    dctx.beginPath(); dctx.moveTo(x1, y1); dctx.lineTo(x2, y2); dctx.stroke();
  }
  function dSpawn(x, y, n, colors, speed, size, grav) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = speed * (0.3 + Math.random() * 0.9);
      drParts.push({ x: x, y: y, vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - speed * 0.4, born: now(),
        life: 550 + Math.random() * 700, size: size * (0.5 + Math.random()),
        color: colors[i % colors.length], shape: i % 3,
        rot: Math.random() * 6.28, grav: grav == null ? 320 : grav });
    }
    if (drParts.length > 380) drParts.splice(0, drParts.length - 380);
  }
  function dDrawParts(t, dt) {
    drParts = drParts.filter(function (p) { return t - p.born < p.life; });
    drParts.forEach(function (p) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += p.grav * dt; p.vx *= (1 - dt * 1.4); p.rot += dt * 6;
      dctx.save();
      dctx.globalAlpha = Math.max(0, 1 - (t - p.born) / p.life);
      dctx.translate(p.x, p.y); dctx.rotate(p.rot);
      dctx.fillStyle = p.color;
      if (p.shape === 0) { dctx.beginPath(); dctx.arc(0, 0, p.size, 0, 7); dctx.fill(); }
      else if (p.shape === 1) dctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
      else {
        dctx.beginPath();
        dctx.moveTo(0, -p.size * 1.4); dctx.lineTo(p.size * 1.2, p.size);
        dctx.lineTo(-p.size * 1.2, p.size); dctx.closePath(); dctx.fill();
      }
      dctx.restore();
    });
    dctx.globalAlpha = 1;
  }
  function dTag(x, y, text, dotColor, textColor) {
    dctx.font = '800 23px system-ui, sans-serif';
    var w = dctx.measureText(text).width + 40;
    dRR(x - w / 2, y - 17, w, 34, 17, 'rgba(5,8,6,.82)');
    dctx.lineWidth = 2.5; dctx.strokeStyle = dotColor;
    dctx.beginPath(); dctx.roundRect(x - w / 2, y - 17, w, 34, 17);
    dctx.stroke();
    dCirc(x - w / 2 + 18, y, 8, dotColor);
    dctx.fillStyle = textColor || '#ecfccb'; dctx.textAlign = 'center';
    dctx.fillText(text, x + 10, y + 8);
  }
  // ---- static backdrop: sky, skyline, ruined mid buildings (cached)
  function dBackdrop() {
    var W = drCanvas.width, H = drCanvas.height;
    var sky = dctx.createLinearGradient(0, 0, 0, 720);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(0.42, '#6d28d9');
    sky.addColorStop(0.72, '#c2410c'); sky.addColorStop(1, '#f59e0b');
    dctx.fillStyle = sky; dctx.fillRect(0, 0, W, H);
    // Stars in the upper sky.
    for (var s = 0; s < 90; s++) {
      dctx.globalAlpha = 0.25 + dRnd(s) * 0.7;
      dCirc(dRnd(s + 40) * W, dRnd(s + 80) * 330, 1.4 + dRnd(s) * 2, '#fff');
    }
    dctx.globalAlpha = 1;
    // Far skyline silhouettes + lit windows.
    var bx = -20;
    for (var b = 0; bx < W + 40; b++) {
      var bw = 70 + dRnd(b + 3) * 90;
      var bh = 210 + dRnd(b + 9) * 300;
      dctx.fillStyle = b % 2 ? '#27204d' : '#1f1a42';
      dctx.fillRect(bx, 640 - bh, bw, bh);
      if (b % 4 === 1) { // antenna + beacon
        dLimb(bx + bw / 2, 640 - bh, bx + bw / 2, 640 - bh - 52, 4, '#1f1a42');
        dCirc(bx + bw / 2, 640 - bh - 56, 5, '#ef4444');
      }
      for (var wy = 0; wy < Math.floor(bh / 34); wy++) {
        for (var wx = 0; wx < Math.floor(bw / 26); wx++) {
          if (dRnd(b * 91 + wy * 13 + wx * 7) > 0.62) {
            dctx.fillStyle = dRnd(wx + wy + b) > 0.3
              ? 'rgba(253,224,71,.85)' : 'rgba(125,211,252,.8)';
            dctx.fillRect(bx + 9 + wx * 26, 640 - bh + 14 + wy * 34, 12, 17);
          }
        }
      }
      bx += bw + 6;
    }
    // Water tower + crane silhouettes.
    dctx.fillStyle = '#241d4a';
    dctx.beginPath(); dctx.ellipse(858, 300, 62, 44, 0, 0, 7); dctx.fill();
    dctx.fillRect(796, 300, 124, 26);
    dLimb(820, 326, 800, 470, 9, '#241d4a');
    dLimb(896, 326, 916, 470, 9, '#241d4a');
    dLimb(812, 400, 904, 400, 6, '#241d4a');
    dLimb(120, 470, 120, 250, 10, '#241d4a');
    dLimb(120, 250, 330, 250, 9, '#241d4a');
    dLimb(120, 250, 60, 300, 6, '#241d4a');
    dLimb(300, 250, 300, 330, 4, '#241d4a');
    dctx.fillRect(278, 330, 44, 30);
    // Mid ruined buildings.
    var mids = [
      { x: -30, w: 250, h: 330, c: '#4a3428', roof: 26 },
      { x: 235, w: 210, h: 255, c: '#57402f', roof: -18 },
      { x: 460, w: 240, h: 310, c: '#43302a', roof: 34 },
      { x: 715, w: 200, h: 240, c: '#513a2c', roof: -24 },
      { x: 925, w: 150, h: 300, c: '#463228', roof: 20 }
    ];
    mids.forEach(function (m, mi) {
      var top = 706 - m.h;
      dctx.fillStyle = m.c;
      dctx.beginPath();
      dctx.moveTo(m.x, 706); dctx.lineTo(m.x, top + Math.abs(m.roof));
      dctx.lineTo(m.x + m.w * 0.45, top);
      dctx.lineTo(m.x + m.w * 0.7, top + Math.abs(m.roof) * 0.7);
      dctx.lineTo(m.x + m.w, top + m.roof * 0.4);
      dctx.lineTo(m.x + m.w, 706); dctx.closePath(); dctx.fill();
      // Brick courses.
      dctx.strokeStyle = 'rgba(0,0,0,.22)'; dctx.lineWidth = 2;
      for (var ly = top + 40; ly < 700; ly += 26) {
        dctx.beginPath(); dctx.moveTo(m.x + 4, ly);
        dctx.lineTo(m.x + m.w - 4, ly); dctx.stroke();
      }
      // Windows: broken, boarded, a few lit.
      for (var r = 0; r < Math.floor(m.h / 72); r++) {
        for (var cix = 0; cix < Math.floor(m.w / 62); cix++) {
          var wx2 = m.x + 22 + cix * 62, wy2 = top + 42 + r * 72;
          var kind = dRnd(mi * 57 + r * 11 + cix * 5);
          dctx.fillStyle = kind > 0.82 ? '#fbbf24' : '#17110e';
          dctx.fillRect(wx2, wy2, 38, 50);
          dctx.strokeStyle = 'rgba(255,255,255,.28)'; dctx.lineWidth = 3;
          dctx.strokeRect(wx2, wy2, 38, 50);
          if (kind <= 0.82 && kind > 0.45) { // boards
            dLimb(wx2 - 3, wy2 + 10, wx2 + 41, wy2 + 24, 9, '#8a5a33');
            dLimb(wx2 - 3, wy2 + 38, wx2 + 41, wy2 + 26, 9, '#75502e');
          } else if (kind <= 0.45) { // cracked glass
            dLimb(wx2 + 4, wy2 + 46, wx2 + 20, wy2 + 18, 2.5, 'rgba(186,230,253,.65)');
            dLimb(wx2 + 20, wy2 + 18, wx2 + 34, wy2 + 34, 2.5, 'rgba(186,230,253,.65)');
          }
        }
      }
      // Vines.
      dctx.strokeStyle = 'rgba(74,222,128,.5)'; dctx.lineWidth = 4;
      for (var v = 0; v < 3; v++) {
        var vx = m.x + 30 + dRnd(mi * 7 + v) * (m.w - 60);
        dctx.beginPath(); dctx.moveTo(vx, top + 16);
        dctx.quadraticCurveTo(vx + 18, top + 90, vx - 8, top + 150);
        dctx.stroke();
        for (var lf = 0; lf < 5; lf++) {
          dEll(vx + (lf % 2 ? 12 : -12), top + 40 + lf * 26, 10, 6,
            'rgba(74,222,128,.75)', lf);
        }
      }
    });
    // Faded wall sign.
    dctx.save();
    dctx.translate(575, 512); dctx.rotate(-0.03);
    dRR(-118, -40, 236, 80, 10, 'rgba(20,16,12,.72)');
    dctx.font = '900 44px system-ui, sans-serif'; dctx.textAlign = 'center';
    dctx.fillStyle = 'rgba(253,230,138,.88)';
    dctx.fillText('DEAD RUN', 0, 4);
    dctx.font = '800 21px system-ui, sans-serif';
    dctx.fillStyle = 'rgba(254,215,170,.8)';
    dctx.fillText('SAFE ZONE →', 0, 32);
    dctx.restore();
    // Hanging wires + birds.
    dctx.strokeStyle = 'rgba(10,8,20,.85)'; dctx.lineWidth = 4;
    [150, 196].forEach(function (wy3) {
      dctx.beginPath(); dctx.moveTo(0, wy3);
      dctx.quadraticCurveTo(W / 2, wy3 + 74, W, wy3 - 14); dctx.stroke();
    });
    for (var bd = 0; bd < 7; bd++) {
      var bxp = 180 + bd * 96 + dRnd(bd) * 30;
      var byp = 168 + Math.sin(bxp / W * Math.PI) * 34;
      dEll(bxp, byp, 13, 9, '#141126');
      dCirc(bxp + 12, byp - 6, 7, '#141126');
      dctx.beginPath(); dctx.moveTo(bxp + 18, byp - 6);
      dctx.lineTo(bxp + 27, byp - 3); dctx.lineTo(bxp + 18, byp - 1);
      dctx.closePath(); dctx.fillStyle = '#f59e0b'; dctx.fill();
      dLimb(bxp - 12, byp, bxp - 26, byp + 7, 5, '#141126');
    }
  }
  function dSafeZoneStatic() {
    var x = 902;
    // Tent.
    dctx.fillStyle = '#166534';
    dctx.beginPath(); dctx.moveTo(x - 6, 706); dctx.lineTo(x + 66, 592);
    dctx.lineTo(x + 138, 706); dctx.closePath(); dctx.fill();
    dctx.fillStyle = '#14532d';
    dctx.beginPath(); dctx.moveTo(x + 66, 592); dctx.lineTo(x + 138, 706);
    dctx.lineTo(x + 66, 706); dctx.closePath(); dctx.fill();
    dctx.fillStyle = '#052e16';
    dctx.beginPath(); dctx.moveTo(x + 42, 706); dctx.lineTo(x + 66, 640);
    dctx.lineTo(x + 90, 706); dctx.closePath(); dctx.fill();
    dEll(x + 66, 682, 13, 17, 'rgba(251,191,36,.95)');
    // Sandbags.
    for (var r = 0; r < 3; r++) {
      for (var i = 0; i < 4 - (r === 2 ? 1 : 0); i++) {
        dEll(x - 34 + i * 44 + r * 12, 700 - r * 24, 26, 14,
          r % 2 ? '#a16207' : '#ca8a04');
        dctx.lineWidth = 2; dctx.strokeStyle = 'rgba(0,0,0,.35)';
        dctx.beginPath();
        dctx.ellipse(x - 34 + i * 44 + r * 12, 700 - r * 24, 26, 14, 0, 0, 7);
        dctx.stroke();
      }
    }
    // Sign.
    dctx.save();
    dctx.shadowColor = 'rgba(34,197,94,.95)'; dctx.shadowBlur = 24;
    dRR(x - 58, 330, 196, 104, 18, 'rgba(20,83,45,.94)');
    dctx.restore();
    dctx.lineWidth = 4; dctx.strokeStyle = '#4ade80';
    dctx.beginPath(); dctx.roundRect(x - 58, 330, 196, 104, 18); dctx.stroke();
    dctx.font = '900 37px system-ui, sans-serif'; dctx.textAlign = 'center';
    dctx.fillStyle = '#bbf7d0';
    dctx.fillText('SAFE', x + 40, 376);
    dctx.fillText('ZONE', x + 40, 418);
    // String lights to the tent.
    for (var s = 0; s <= 8; s++) {
      var lx = x - 58 + s * 24;
      var ly = 322 + Math.sin(s / 8 * Math.PI) * 20;
      dCirc(lx, ly, 6, s % 2 ? '#fde68a' : '#86efac');
    }
  }
  function dSafeZone(t, glow) {
    var x = 902;
    var g = dctx.createRadialGradient(x + 40, 300, 20, x + 40, 300, 300);
    g.addColorStop(0, 'rgba(187,247,208,' + (0.32 + glow * 0.4) + ')');
    g.addColorStop(1, 'rgba(187,247,208,0)');
    dctx.fillStyle = g; dctx.fillRect(x - 260, 40, 560, 620);
    // Flag pole + waving flag.
    dLimb(x + 66, 592, x + 66, 452, 6, '#d6d3d1');
    var wave = Math.sin(t / 240) * 8;
    dctx.fillStyle = '#22c55e';
    dctx.beginPath(); dctx.moveTo(x + 66, 452);
    dctx.quadraticCurveTo(x + 112, 442 + wave, x + 148, 458 + wave);
    dctx.quadraticCurveTo(x + 110, 478 + wave, x + 66, 492);
    dctx.closePath(); dctx.fill();
    dctx.font = '30px system-ui, sans-serif'; dctx.textAlign = 'center';
    dctx.fillText('🏕️', x + 104, 478 + wave * 0.6);
  }
  function dRoadBase() {
    var W = drCanvas.width;
    // Sidewalk + road.
    dctx.fillStyle = '#57534e'; dctx.fillRect(0, 692, W, 34);
    dctx.fillStyle = 'rgba(255,255,255,.14)';
    for (var i = 0; i < 12; i++) dctx.fillRect(i * 92 + 8, 692, 4, 34);
    var road = dctx.createLinearGradient(0, 726, 0, 880);
    road.addColorStop(0, '#44403c'); road.addColorStop(1, '#1c1917');
    dctx.fillStyle = road; dctx.fillRect(0, 726, W, 160);
    dctx.fillStyle = '#fbbf24'; dctx.fillRect(0, 726, W, 7);
    [86, 520, 958].forEach(function (lx, li) {
      dLimb(lx, 706, lx, 470, 9, '#292524');
      dLimb(lx, 470, lx + (li === 2 ? -52 : 52), 452, 8, '#292524');
    });
  }
  function dRoad(t) {
    var W = drCanvas.width;
    // Scrolling lane dashes (distance-driven).
    var off = (state.distance * 9) % 150;
    dctx.fillStyle = 'rgba(254,243,199,.85)';
    for (var d = -1; d < 8; d++) {
      dRR(d * 150 - off + 20, 792, 84, 13, 6, 'rgba(254,243,199,.8)');
    }
    // Cracks + puddles + rubble + weeds.
    dctx.strokeStyle = 'rgba(0,0,0,.55)'; dctx.lineWidth = 3;
    for (var cr = 0; cr < 7; cr++) {
      var cxp = ((dRnd(cr + 31) * W - state.distance * 9) % W + W) % W;
      dctx.beginPath(); dctx.moveTo(cxp, 748 + dRnd(cr) * 60);
      dctx.lineTo(cxp + 34, 770 + dRnd(cr + 2) * 50);
      dctx.lineTo(cxp + 66, 756 + dRnd(cr + 4) * 60); dctx.stroke();
    }
    for (var pu = 0; pu < 4; pu++) {
      var pxp = ((dRnd(pu + 71) * W - state.distance * 9) % W + W) % W;
      dEll(pxp, 838 + pu * 6, 74, 13, 'rgba(125,211,252,.28)');
      dEll(pxp - 18, 835 + pu * 6, 30, 6, 'rgba(253,230,138,.35)');
    }
    for (var rb = 0; rb < 16; rb++) {
      var rxp = ((dRnd(rb + 51) * W - state.distance * 9) % W + W) % W;
      var ryp = 716 + dRnd(rb + 9) * 128;
      dctx.fillStyle = rb % 2 ? '#78716c' : '#57534e';
      dctx.beginPath();
      dctx.moveTo(rxp, ryp); dctx.lineTo(rxp + 16, ryp - 10);
      dctx.lineTo(rxp + 32, ryp); dctx.closePath(); dctx.fill();
    }
    dctx.strokeStyle = 'rgba(74,222,128,.8)'; dctx.lineWidth = 3.5;
    for (var wd = 0; wd < 10; wd++) {
      var wxp = ((dRnd(wd + 91) * W - state.distance * 9) % W + W) % W;
      for (var bl = -1; bl <= 1; bl++) {
        dctx.beginPath(); dctx.moveTo(wxp, 728);
        dctx.quadraticCurveTo(wxp + bl * 9, 706, wxp + bl * 16, 694);
        dctx.stroke();
      }
    }
    // Streetlights with flickering cones.
    [86, 520, 958].forEach(function (lx, li) {
      var hx = lx + (li === 2 ? -58 : 58);
      var flick = dRnd(Math.floor(t / 130) + li * 17) > 0.14 ? 1 : 0.25;
      var cone = dctx.createLinearGradient(hx, 452, hx, 730);
      cone.addColorStop(0, 'rgba(253,224,71,' + 0.34 * flick + ')');
      cone.addColorStop(1, 'rgba(253,224,71,0)');
      dctx.fillStyle = cone; dctx.beginPath();
      dctx.moveTo(hx, 452); dctx.lineTo(hx - 96, 730);
      dctx.lineTo(hx + 96, 730); dctx.closePath(); dctx.fill();
      dCirc(hx, 452, 13, flick > 0.5 ? '#fef08a' : '#a8a29e');
      dctx.lineWidth = 3.5; dctx.strokeStyle = '#292524';
      dctx.beginPath(); dctx.arc(hx, 452, 13, 0, 7); dctx.stroke();
    });
  }
  // ---- hero: detailed runner (run / jump / slide / celebrate / down)
  function dHero(t) {
    var hx = 196, feet = 820;
    var running = state.phase === 'running';
    var safe = state.phase === 'ceremony' && state.outcome === 'safe';
    var dead = state.phase === 'ceremony' && state.outcome === 'dead';
    var action = t < state.heroActionUntil ? state.heroAction : '';
    var jumpY = 0;
    if (action === 'jump') {
      var p = 1 - (state.heroActionUntil - t) / 650;
      jumpY = -Math.sin(Math.max(0, Math.min(1, p)) * Math.PI) * 205;
    }
    var bounce = safe ? -Math.abs(Math.sin(t / 190)) * 34
      : running ? Math.abs(Math.sin(t / 95)) * -9 : 0;
    var y = feet + jumpY + bounce;
    // Shadow + dust.
    dEll(hx + 6, feet + 12, 92 - Math.abs(jumpY) * 0.22, 15, 'rgba(0,0,0,.42)');
    if (running && !action && Math.random() < 0.55) {
      drParts.push({ x: hx - 52, y: feet + 4, vx: -90 - Math.random() * 70,
        vy: -26 - Math.random() * 40, born: t, life: 520,
        size: 7 + Math.random() * 8, color: 'rgba(214,211,209,.75)',
        shape: 0, rot: 0, grav: -60 });
    }
    if (now() < state.boostUntil && running) { // speed lines
      dctx.strokeStyle = 'rgba(254,243,199,.75)'; dctx.lineWidth = 5;
      dctx.lineCap = 'round';
      for (var sl = 0; sl < 5; sl++) {
        var sly = y - 300 + sl * 62 + Math.sin(t / 60 + sl) * 8;
        var slx = hx - 130 - ((t / 3 + sl * 70) % 190);
        dctx.beginPath(); dctx.moveTo(slx, sly);
        dctx.lineTo(slx + 74, sly); dctx.stroke();
      }
    }
    dctx.save();
    dctx.translate(hx, y);
    if (action === 'slide') { dctx.rotate(-0.92); dctx.translate(16, 58); }
    if (dead) { dctx.rotate(0.34); dctx.translate(-8, 26); }
    var ph = running && !action ? t / 92 : 0.7;
    // Backpack + bedroll (behind torso).
    dRR(-84, -268, 58, 108, 20, '#b45309');
    dRR(-84, -268, 58, 34, 16, '#92400e');
    dEll(-55, -282, 34, 17, '#0f766e');
    dRR(-76, -206, 42, 34, 9, '#d97706');
    dCirc(-55, -189, 8, '#fde68a');
    // Scarf flowing behind.
    dctx.fillStyle = '#dc2626'; dctx.beginPath();
    dctx.moveTo(18, -272);
    dctx.quadraticCurveTo(-70, -286 + Math.sin(t / 130) * 13,
      -138, -252 + Math.sin(t / 110) * 20);
    dctx.quadraticCurveTo(-72, -238, 14, -246);
    dctx.closePath(); dctx.fill();
    // Legs (run cycle / tucked jump / slide stretch).
    [-1, 1].forEach(function (side) {
      var hipX = side * 8, hipY = -150;
      var kneeX, kneeY, footX, footY;
      if (action === 'jump') {
        kneeX = 44 + side * 16; kneeY = -104;
        footX = 6 + side * 30; footY = -52;
      } else if (action === 'slide') {
        kneeX = 58; kneeY = -118 + side * 14;
        footX = 118; footY = -96 + side * 22;
      } else if (safe || dead || !running) {
        kneeX = side * 20; kneeY = -78;
        footX = side * 30; footY = -4;
      } else {
        var s = Math.sin(ph + (side > 0 ? 0 : Math.PI));
        var lift = Math.max(0, Math.cos(ph + (side > 0 ? 0 : Math.PI)));
        footX = s * 86; footY = -6 - lift * 52;
        kneeX = s * 44 + 22; kneeY = -82 - lift * 26;
      }
      dLimb(hipX, hipY, kneeX, kneeY, 27, side > 0 ? '#1e3a5f' : '#172c49');
      dLimb(kneeX, kneeY, footX, footY, 21, side > 0 ? '#24466e' : '#1b3355');
      // Shoe.
      dEll(footX + 13, footY + 2, 25, 11, side > 0 ? '#f97316' : '#ea580c');
      dRR(footX - 10, footY + 6, 50, 8, 4, '#f8fafc');
    });
    // Torso jacket leaning into the run.
    var lean = running ? 20 : 6;
    dctx.fillStyle = '#0f766e'; dctx.beginPath();
    dctx.moveTo(-30, -158); dctx.lineTo(-24 + lean, -276);
    dctx.quadraticCurveTo(28 + lean, -292, 46 + lean, -262);
    dctx.lineTo(38, -150); dctx.quadraticCurveTo(2, -136, -30, -158);
    dctx.closePath(); dctx.fill();
    dctx.fillStyle = '#115e59'; dctx.beginPath();
    dctx.moveTo(-30, -158); dctx.lineTo(38, -150); dctx.lineTo(34, -116);
    dctx.lineTo(-24, -122); dctx.closePath(); dctx.fill();
    dLimb(12 + lean, -278, 16, -152, 7, '#fde68a'); // zipper
    dRR(-16 + lean, -238, 30, 24, 6, '#134e4a');    // pocket
    dCirc(34 + lean, -252, 7, '#fbbf24');
    // Supporter badge on the chest.
    var top = topOf(state.supporters);
    dCirc(2 + lean, -208, 21, top ? TikLive.colorFor(top) : '#f59e0b');
    dctx.lineWidth = 4; dctx.strokeStyle = '#fde68a';
    dctx.beginPath(); dctx.arc(2 + lean, -208, 21, 0, 7); dctx.stroke();
    dctx.font = '900 24px system-ui, sans-serif'; dctx.textAlign = 'center';
    dctx.fillStyle = '#fff';
    dctx.fillText(top ? top.charAt(0).toUpperCase() : '★', 2 + lean, -200);
    // Arms: gun arm forward, back arm swinging / both up celebrating.
    var shX = 30 + lean, shY = -258;
    if (safe) {
      [-1, 1].forEach(function (side) {
        var wx = shX + side * 74, wy = -356 + Math.sin(t / 150 + side) * 12;
        dLimb(shX, shY, shX + side * 48, -312, 22, '#0f766e');
        dLimb(shX + side * 48, -312, wx, wy, 18, '#e8b08a');
        dCirc(wx, wy, 14, '#e8b08a');
      });
    } else {
      var swing = running && !action ? Math.sin(ph) * 42 : 0;
      dLimb(shX - 14, shY + 8, -34 - swing * 0.5, -206, 21, '#115e59');
      dLimb(-34 - swing * 0.5, -206, -58 - swing, -164, 17, '#d99a68');
      dCirc(-58 - swing, -164, 13, '#d99a68');
      var handX = 104, handY = -226 + (action === 'jump' ? -34 : 0);
      dLimb(shX, shY, 66, -214, 23, '#0f766e');
      dLimb(66, -214, handX, handY, 18, '#e8b08a');
      dCirc(handX, handY, 14, '#e8b08a');
      // Pistol.
      dRR(handX + 2, handY - 13, 52, 17, 5, '#1f2937');
      dRR(handX + 44, handY - 9, 22, 9, 3, '#374151');
      dRR(handX + 6, handY + 2, 15, 26, 5, '#111827');
      dCirc(handX + 30, handY - 16, 5, '#fbbf24');
      if (t < drMuzzleUntil) { // muzzle flash
        dctx.save(); dctx.translate(handX + 76, handY - 5);
        dctx.fillStyle = '#fde68a'; dctx.beginPath();
        for (var mf = 0; mf < 8; mf++) {
          var ma = mf * Math.PI / 4;
          var mr = mf % 2 ? 13 : 34;
          dctx.lineTo(Math.cos(ma) * mr, Math.sin(ma) * mr);
        }
        dctx.closePath(); dctx.fill();
        dCirc(0, 0, 11, '#fff7ed');
        dctx.restore();
      }
    }
    // Head: skin, hair, backwards cap, determined face.
    var headX = 44 + lean, headY = -308 + (dead ? 16 : 0);
    dCirc(headX, headY, 43, '#e8b08a');
    dEll(headX - 34, headY + 6, 11, 15, '#d99a68'); // ear
    dctx.fillStyle = '#3f2a1a'; dctx.beginPath();    // hair back
    dctx.arc(headX - 8, headY - 8, 41, Math.PI * 0.72, Math.PI * 1.62);
    dctx.quadraticCurveTo(headX - 30, headY + 34, headX - 42, headY + 22);
    dctx.closePath(); dctx.fill();
    dctx.fillStyle = '#dc2626'; dctx.beginPath();    // cap
    dctx.arc(headX + 2, headY - 14, 44, Math.PI * 0.98, Math.PI * 2.02);
    dctx.quadraticCurveTo(headX + 44, headY - 34, headX + 46, headY - 18);
    dctx.lineTo(headX - 42, headY - 18); dctx.closePath(); dctx.fill();
    dEll(headX - 58, headY - 22, 30, 10, '#b91c1c', -0.18); // brim behind
    dCirc(headX + 2, headY - 58, 9, '#fbbf24');
    dRR(headX - 40, headY - 26, 84, 13, 6, '#991b1b');
    if (safe) { // happy closed eye + grin
      dctx.strokeStyle = '#1f2937'; dctx.lineWidth = 5; dctx.lineCap = 'round';
      dctx.beginPath(); dctx.arc(headX + 20, headY + 2, 11,
        Math.PI * 1.1, Math.PI * 1.9); dctx.stroke();
      dctx.beginPath(); dctx.arc(headX + 22, headY + 14, 15,
        Math.PI * 0.1, Math.PI * 0.85); dctx.closePath();
      dctx.fillStyle = '#7f1d1d'; dctx.fill();
      dEll(headX + 24, headY + 24, 9, 6, '#f472b6');
    } else if (dead) { // dizzy X eye, flat mouth
      dctx.strokeStyle = '#1f2937'; dctx.lineWidth = 5; dctx.lineCap = 'round';
      dLimb(headX + 12, headY - 6, headX + 28, headY + 10, 5, '#1f2937');
      dLimb(headX + 28, headY - 6, headX + 12, headY + 10, 5, '#1f2937');
      dLimb(headX + 12, headY + 26, headX + 32, headY + 22, 5, '#7f1d1d');
    } else {
      dEll(headX + 21, headY + 1, 10, 13, '#fff');
      dCirc(headX + 25, headY + 2, 5.5, '#111827');
      dCirc(headX + 27, headY - 1, 2, '#fff');
      dLimb(headX + 8, headY - 17, headX + 32, headY - 10, 6, '#3f2a1a');
      dLimb(headX + 40, headY + 8, headX + 46, headY + 16, 5, '#c68642');
      dctx.strokeStyle = '#7f1d1d'; dctx.lineWidth = 5; dctx.lineCap = 'round';
      dctx.beginPath(); dctx.arc(headX + 24, headY + 20, 12,
        Math.PI * 0.15, Math.PI * 0.75); dctx.stroke();
      dEll(headX + 8, headY + 18, 11, 7, 'rgba(244,114,182,.45)');
    }
    dctx.restore();
    dTag(hx + 8, y - 392 + (action === 'slide' ? 130 : 0),
      safe ? '🏕️ SURVIVOR' : dead ? '💀 SURVIVOR' : '🏃 SURVIVOR',
      '#fbbf24', '#fef3c7');
  }
  // ---- zombie: named, torn outfit, reaching arms, shamble cycle
  function dZombie(e, x, feet, scale, t) {
    var name = e.viewer ? e.viewer.name : 'stray';
    var h = dHash(name + e.id);
    var brute = e.brute;
    var s = scale * (brute ? 1.3 : 1);
    var safe = state.phase === 'ceremony' && state.outcome === 'safe';
    var dead = state.phase === 'ceremony' && state.outcome === 'dead';
    var bounce = dead ? -Math.abs(Math.sin(t / 210 + e.id)) * 26
      : Math.sin(t / 340 + e.id * 2.1) * 5;
    var y = feet + bounce;
    var skin = ['#84cc16', '#65a30d', '#a3b18a', '#7fb069'][h % 4];
    var skinD = ['#4d7c0f', '#3f6212', '#6b7f59', '#527a4a'][h % 4];
    var shirt = e.viewer ? 'hsl(' + (h % 360) + ',55%,42%)' : '#57534e';
    var shirtD = e.viewer ? 'hsl(' + (h % 360) + ',55%,30%)' : '#44403c';
    dEll(x, feet + 11, 84 * s, 14 * s, 'rgba(0,0,0,.42)');
    if (brute) {
      dctx.save();
      dctx.shadowColor = 'rgba(239,68,68,.9)'; dctx.shadowBlur = 34;
      dCirc(x, y - 190 * s, 128 * s, 'rgba(239,68,68,.14)');
      dctx.restore();
    }
    dctx.save();
    dctx.translate(x, y); dctx.scale(s, s);
    dctx.rotate(safe ? Math.sin(t / 500 + e.id) * 0.06
      : Math.sin(t / 380 + e.id * 1.7) * 0.045);
    var ph = t / 330 + e.id * 2.4;
    // Legs shamble toward the hero (left).
    [-1, 1].forEach(function (side) {
      var step = safe || dead ? side * 24
        : Math.sin(ph + (side > 0 ? 0 : Math.PI)) * 46;
      var lift = safe || dead ? 0
        : Math.max(0, Math.cos(ph + (side > 0 ? 0 : Math.PI))) * 30;
      dLimb(side * 15, -138, step * 0.55 - 8, -74 - lift * 0.5,
        brute ? 34 : 26, side > 0 ? '#3f3f46' : '#2c2c31');
      dLimb(step * 0.55 - 8, -74 - lift * 0.5, step - 14, -6 - lift,
        brute ? 27 : 21, side > 0 ? '#4b4b52' : '#35353b');
      dEll(step - 26, -2 - lift, 24, 10, '#292524'); // shoe
      dRR(step - 48, 2 - lift, 46, 7, 3, '#78716c');
    });
    // Torso: torn shirt with jagged hem + belt.
    dctx.fillStyle = shirt; dctx.beginPath();
    dctx.moveTo(-46, -268); dctx.quadraticCurveTo(0, -288, 46, -268);
    dctx.lineTo(52, -150);
    for (var j = 0; j < 6; j++) {
      dctx.lineTo(36 - j * 15, -150 + (j % 2 ? 20 : 2));
    }
    dctx.lineTo(-52, -150); dctx.closePath(); dctx.fill();
    dctx.fillStyle = shirtD;
    dctx.fillRect(-50, -196, 100, 16);
    dRR(-16, -198, 32, 20, 4, '#fbbf24'); // buckle
    dEll(18, -232, 15, 20, skinD);        // torn hole showing skin
    dctx.strokeStyle = 'rgba(0,0,0,.4)'; dctx.lineWidth = 3;
    dctx.beginPath(); dctx.ellipse(18, -232, 15, 20, 0, 0, 7); dctx.stroke();
    if (brute) { // chest strap + muscles
      dLimb(-44, -272, 46, -196, 17, '#292524');
      dEll(-24, -248, 24, 17, shirtD); dEll(24, -248, 24, 17, shirtD);
    }
    // Arms reaching left (or up celebrating / down dizzy).
    [-1, 1].forEach(function (side) {
      var shX = side * 40, shY = -252 + side * 8;
      var handX, handY, elbX, elbY;
      if (dead) {
        handX = side * 82; handY = -352 + Math.sin(t / 170 + side) * 12;
        elbX = side * 66; elbY = -306;
      } else if (safe) {
        handX = side * 58; handY = -128; elbX = side * 56; elbY = -196;
      } else {
        var reach = Math.sin(t / 300 + e.id + side * 1.9) * 15;
        handX = -118 + reach; handY = -232 + side * 34 +
          Math.cos(t / 260 + e.id + side) * 11;
        elbX = -72; elbY = -238 + side * 26;
      }
      dLimb(shX, shY, elbX, elbY, brute ? 34 : 24, shirt);
      dLimb(elbX, elbY, handX, handY, brute ? 28 : 19, skin);
      dCirc(handX, handY, brute ? 18 : 14, skin);
      for (var f = -1; f <= 1; f++) { // claw fingers
        dLimb(handX, handY, handX - 17, handY + f * 13, 6, skinD);
      }
    });
    // Head.
    var headY = -316;
    dCirc(0, headY, brute ? 50 : 44, skin);
    dEll(-40, headY + 8, 10, 14, skinD); // ear
    var hair = h % 4;
    if (hair === 0) { // tufts
      dctx.fillStyle = '#292524';
      for (var tf = 0; tf < 5; tf++) {
        dctx.beginPath();
        dctx.moveTo(-34 + tf * 17, headY - 32);
        dctx.lineTo(-26 + tf * 17, headY - 62 - (tf % 2) * 12);
        dctx.lineTo(-14 + tf * 17, headY - 30);
        dctx.closePath(); dctx.fill();
      }
    } else if (hair === 1) { // flat cap
      dctx.fillStyle = '#44403c'; dctx.beginPath();
      dctx.arc(0, headY - 12, 46, Math.PI, 7); dctx.closePath(); dctx.fill();
      dEll(-48, headY - 16, 28, 9, '#292524', 0.15);
    } else if (hair === 2) { // side hair
      dctx.fillStyle = '#78350f'; dctx.beginPath();
      dctx.arc(10, headY - 10, 43, Math.PI * 1.05, Math.PI * 1.95);
      dctx.quadraticCurveTo(44, headY + 30, 34, headY + 38);
      dctx.lineTo(24, headY - 6); dctx.closePath(); dctx.fill();
    } else { // bald shine + scar
      dEll(-14, headY - 26, 17, 9, 'rgba(255,255,255,.4)', -0.5);
    }
    // Stitched scar.
    dLimb(18, headY - 30, 34, headY - 6, 4, skinD);
    for (var st = 0; st < 3; st++) {
      dLimb(20 + st * 6, headY - 26 + st * 8, 30 + st * 6,
        headY - 20 + st * 8, 3, '#1c1917');
    }
    if (safe) { // dizzy spirals
      [-17, 15].forEach(function (ex) {
        dctx.strokeStyle = '#1f2937'; dctx.lineWidth = 4;
        dctx.beginPath();
        for (var a = 0; a < 12; a++) {
          var ang = a * 0.65, rad = 2 + a * 1.05;
          var px = ex + Math.cos(ang) * rad, py = headY + Math.sin(ang) * rad;
          if (a === 0) dctx.moveTo(px, py); else dctx.lineTo(px, py);
        }
        dctx.stroke();
      });
      dEll(-2, headY + 30, 13, 9, '#365314');
    } else {
      // Eyes glaring left.
      [-19, 13].forEach(function (ex) {
        dEll(ex, headY + 1, 12, 14, '#fef9c3');
        dCirc(ex - 5, headY + 2, 6, brute ? '#dc2626' : '#111827');
        dCirc(ex - 7, headY - 1, 2.2, '#fff');
      });
      dLimb(-32, headY - 20, -8, headY - 12, 7, '#292524');
      dLimb(26, headY - 20, 4, headY - 12, 7, '#292524');
      // Open mouth + teeth.
      dEll(-6, headY + 30, 19, 14, '#365314');
      dctx.fillStyle = '#fefce8';
      for (var th = 0; th < 4; th++) {
        dctx.beginPath();
        dctx.moveTo(-22 + th * 11, headY + 20);
        dctx.lineTo(-17 + th * 11, headY + 33);
        dctx.lineTo(-12 + th * 11, headY + 20);
        dctx.closePath(); dctx.fill();
      }
      dEll(-4, headY + 39, 11, 6, '#65a30d');
    }
    dEll(28, headY + 20, 11, 7, 'rgba(101,163,13,.55)'); // cheek patch
    dctx.restore();
    // Name tag + brute HP pips.
    var label = (brute ? '💪 ' : '🧟 ') +
      (e.viewer ? e.viewer.name : 'STRAY');
    dTag(x, y - (398 + (e.id % 3) * 34) * s, label,
      e.viewer ? TikLive.colorFor(e.viewer.name) : '#a3a380',
      brute ? '#fecaca' : '#ecfccb');
    if (brute) {
      for (var hp = 0; hp < SETTINGS.bruteHp; hp++) {
        dctx.font = '26px system-ui, sans-serif'; dctx.textAlign = 'center';
        dctx.globalAlpha = hp < e.hp ? 1 : 0.28;
        dctx.fillText('❤️', x + (hp - (SETTINGS.bruteHp - 1) / 2) * 34,
          y - 356 * s);
      }
      dctx.globalAlpha = 1;
    }
  }
  // ---- obstacles: wrecked car / barrier / barrel, detailed
  function dObstacle(e, x, feet, scale, t) {
    var s = scale;
    dEll(x, feet + 10, 118 * s, 14 * s, 'rgba(0,0,0,.45)');
    dctx.save(); dctx.translate(x, feet); dctx.scale(s, s);
    if (e.emoji === '🚧') {
      [-72, 72].forEach(function (lx) {
        dLimb(lx, 0, lx - 14, -118, 13, '#57534e');
        dLimb(lx, 0, lx + 20, -118, 13, '#44403c');
      });
      dRR(-118, -168, 236, 58, 10, '#f8fafc');
      dctx.save();
      dctx.beginPath(); dctx.roundRect(-118, -168, 236, 58, 10); dctx.clip();
      dctx.fillStyle = '#ea580c';
      for (var i = -2; i < 6; i++) {
        dctx.beginPath();
        dctx.moveTo(i * 52, -110); dctx.lineTo(i * 52 + 30, -168);
        dctx.lineTo(i * 52 + 56, -168); dctx.lineTo(i * 52 + 26, -110);
        dctx.closePath(); dctx.fill();
      }
      dctx.restore();
      dctx.lineWidth = 4; dctx.strokeStyle = '#292524';
      dctx.beginPath(); dctx.roundRect(-118, -168, 236, 58, 10); dctx.stroke();
      var blink = Math.floor(t / 420) % 2 === 0;
      dCirc(0, -190, 17, blink ? '#fbbf24' : '#92400e');
      if (blink) {
        dctx.save(); dctx.shadowColor = '#f59e0b'; dctx.shadowBlur = 30;
        dCirc(0, -190, 12, '#fde68a'); dctx.restore();
      }
      dRR(-8, -178, 16, 12, 3, '#292524');
    } else if (e.emoji === '🛢️') {
      [-52, 30].forEach(function (bx, bi) {
        var bh = bi ? 128 : 158;
        var g = dctx.createLinearGradient(bx, 0, bx + 76, 0);
        g.addColorStop(0, bi ? '#7c2d12' : '#9a3412');
        g.addColorStop(0.5, bi ? '#c2410c' : '#ea580c');
        g.addColorStop(1, '#7c2d12');
        dRR(bx, -bh, 76, bh, 12, g);
        dEll(bx + 38, -bh, 38, 11, '#fdba74');
        [0.24, 0.52, 0.8].forEach(function (f) {
          dctx.fillStyle = 'rgba(0,0,0,.4)';
          dctx.fillRect(bx + 3, -bh * f, 70, 9);
        });
        dctx.font = '34px system-ui, sans-serif'; dctx.textAlign = 'center';
        dctx.fillText('☠️', bx + 38, -bh * 0.42);
        dEll(bx + 20, -bh * 0.66, 12, 20, 'rgba(0,0,0,.3)');
      });
      dEll(0, 4, 92, 12, 'rgba(101,163,13,.4)'); // spill
    } else { // wrecked car
      var body = e.emoji === '🚙' ? '#2563eb' : '#dc2626';
      var bodyD = e.emoji === '🚙' ? '#1e40af' : '#991b1b';
      dctx.fillStyle = body; dctx.beginPath();
      dctx.moveTo(-148, -34); dctx.quadraticCurveTo(-152, -86, -104, -92);
      dctx.lineTo(-58, -150); dctx.quadraticCurveTo(-48, -168, -18, -168);
      dctx.lineTo(56, -168); dctx.quadraticCurveTo(88, -168, 104, -128);
      dctx.lineTo(140, -96); dctx.quadraticCurveTo(156, -84, 150, -36);
      dctx.lineTo(112, -28); dctx.arc(78, -30, 36, 0, Math.PI, true);
      dctx.lineTo(-42, -28); dctx.arc(-76, -30, 36, 0, Math.PI, true);
      dctx.closePath(); dctx.fill();
      dctx.fillStyle = bodyD; dctx.fillRect(-148, -58, 298, 18);
      // Windows, cracked.
      dctx.fillStyle = '#bae6fd'; dctx.beginPath();
      dctx.moveTo(-50, -98); dctx.lineTo(-24, -156); dctx.lineTo(6, -156);
      dctx.lineTo(6, -98); dctx.closePath(); dctx.fill();
      dctx.beginPath();
      dctx.moveTo(18, -98); dctx.lineTo(18, -156); dctx.lineTo(54, -156);
      dctx.quadraticCurveTo(80, -140, 92, -98); dctx.closePath(); dctx.fill();
      dLimb(-38, -150, -12, -116, 3, 'rgba(255,255,255,.9)');
      dLimb(-12, -116, -34, -102, 3, 'rgba(255,255,255,.9)');
      dLimb(30, -152, 58, -120, 3, 'rgba(255,255,255,.9)');
      // Door, handle, rust, headlight, bumper.
      dctx.strokeStyle = 'rgba(0,0,0,.45)'; dctx.lineWidth = 4;
      dctx.strokeRect(-44, -94, 96, 62);
      dRR(28, -84, 26, 8, 4, '#1f2937');
      dEll(-112, -66, 24, 13, 'rgba(146,64,14,.75)');
      dEll(96, -52, 19, 11, 'rgba(146,64,14,.7)');
      dEll(-138, -74, 15, 11, '#fef08a');
      dRR(-160, -44, 26, 17, 6, '#9ca3af');
      dRR(138, -44, 26, 17, 6, '#9ca3af');
      // Wheels (one flat).
      [[-76, 34], [78, 30]].forEach(function (w, wi) {
        dCirc(w[0], -30, w[1], '#111827');
        dCirc(w[0], -30, w[1] * 0.52, '#6b7280');
        dCirc(w[0], -30, w[1] * 0.22, '#d1d5db');
        for (var sp = 0; sp < 5; sp++) {
          var a = sp * 1.2566 + wi;
          dLimb(w[0], -30, w[0] + Math.cos(a) * w[1] * 0.48,
            -30 + Math.sin(a) * w[1] * 0.48, 5, '#374151');
        }
      });
      // Smoke wisp from the hood.
      for (var sm = 0; sm < 4; sm++) {
        var sy = -176 - ((t / 14 + sm * 34) % 120);
        dEll(-96 + Math.sin(t / 300 + sm) * 14, sy,
          16 + sm * 6, 12 + sm * 4, 'rgba(214,211,209,.34)');
      }
    }
    dctx.restore();
    dTag(x, feet - 232 * s,
      e.dodge === 'jump' ? '⬆️ JUMP' : '⬇️ SLIDE', '#fbbf24', '#fef3c7');
  }
  function drawScene() {
    var W = drCanvas.width, H = drCanvas.height;
    var t = now();
    var dt = Math.min(0.05, Math.max(0.001, (t - drLastDraw) / 1000 || 0.016));
    drLastDraw = t;
    // Event reactions observed from state (presentation only).
    if (drPrev.hp != null) {
      if (state.hp < drPrev.hp || state.armor < drPrev.armor) {
        drShakeUntil = t + 340; drFlashUntil = t + 300;
        dSpawn(250, 560, 18, ['#ef4444', '#f97316', '#fde68a'], 240, 7);
      }
      if (state.ammo < drPrev.ammo && state.phase === 'running') {
        drMuzzleUntil = t + 130;
        var near = null;
        state.entities.forEach(function (e) {
          if (e.kind === 'zombie' && (!near || e.x < near.x)) near = e;
        });
        drTracer = { x: near ? (6 + near.x * 0.88) / 100 * W : 760,
          y: 560, until: t + 150 };
        dSpawn(drTracer.x, drTracer.y, 12,
          ['#a3e635', '#65a30d', '#fde68a'], 210, 6);
      }
      if (state.hp > drPrev.hp || state.ammo > drPrev.ammo + 2) {
        dSpawn(210, 520, 16, ['#4ade80', '#bbf7d0', '#fde68a'], 150, 6, 60);
      }
    }
    drPrev.hp = state.hp; drPrev.armor = state.armor;
    drPrev.ammo = state.ammo;
    var seen = {};
    state.entities.forEach(function (e) {
      seen[e.id] = 1;
      if (!drPrev.ids[e.id] && e.kind === 'zombie') {
        dSpawn((6 + e.x * 0.88) / 100 * W, 620, 12,
          ['#a3e635', '#365314', '#d9f99d'], 150, 7, 120);
      }
    });
    drPrev.ids = seen;

    dctx.clearRect(0, 0, W, H);
    dctx.save();
    if (t < drShakeUntil) {
      dctx.translate((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 12);
    }
    if (!drBgCache) {
      drBgCache = document.createElement('canvas');
      drBgCache.width = W; drBgCache.height = H;
      var mainCtx = dctx;
      dctx = drBgCache.getContext('2d');
      dBackdrop(); dRoadBase(); dSafeZoneStatic();
      dctx = mainCtx;
    }
    dctx.drawImage(drBgCache, 0, 0);
    // Moon + glow + drifting clouds.
    var mg = dctx.createRadialGradient(828, 168, 30, 828, 168, 190);
    mg.addColorStop(0, 'rgba(254,243,199,.55)');
    mg.addColorStop(1, 'rgba(254,243,199,0)');
    dctx.fillStyle = mg; dctx.fillRect(600, 0, 460, 400);
    dCirc(828, 168, 66, '#fef3c7');
    dCirc(800, 146, 15, '#fde68a'); dCirc(852, 192, 20, '#fde68a');
    dCirc(836, 132, 10, '#fcd34d'); dCirc(806, 196, 9, '#fcd34d');
    dctx.lineWidth = 4; dctx.strokeStyle = 'rgba(217,119,6,.55)';
    dctx.beginPath(); dctx.arc(828, 168, 66, 0, 7); dctx.stroke();
    for (var cl = 0; cl < 5; cl++) {
      var clx = ((dRnd(cl + 13) * (W + 420) + t / 90 * (0.5 + cl * 0.14)) %
        (W + 420)) - 210;
      var cly = 120 + cl * 62;
      dEll(clx, cly, 118, 27, 'rgba(30,27,75,.72)');
      dEll(clx + 62, cly - 18, 76, 24, 'rgba(30,27,75,.72)');
      dEll(clx - 70, cly - 10, 66, 20, 'rgba(49,46,129,.66)');
    }
    var glow = Math.max(0, Math.min(1, state.distance / state.routeMeters));
    dSafeZone(t, glow);
    dRoad(t);
    // Tracer.
    if (drTracer && t < drTracer.until) {
      dctx.strokeStyle = 'rgba(253,224,71,.95)'; dctx.lineWidth = 5;
      dctx.lineCap = 'round'; dctx.beginPath();
      dctx.moveTo(382, 594); dctx.lineTo(drTracer.x, drTracer.y);
      dctx.stroke();
      dCirc(drTracer.x, drTracer.y, 9, '#fff7ed');
    }
    // Entities sorted by lane depth, hero in front lane.
    var ents = state.entities.map(function (e) {
      return { e: e, x: (6 + e.x * 0.88) / 100 * W + ((e.id % 5) - 2) * 24,
        feet: 820 - (e.id % 3) * 30,
        scale: 0.9 + (e.id % 3) * 0.07 };
    }).sort(function (a, b) { return a.feet - b.feet; });
    ents.forEach(function (it) {
      if (it.e.kind === 'zombie') dZombie(it.e, it.x, it.feet, it.scale, t);
      else dObstacle(it.e, it.x, it.feet + 6, it.scale, t);
    });
    dHero(t);
    // Ambient embers + blowing paper.
    if (Math.random() < 0.5) {
      drParts.push({ x: Math.random() * W, y: 760,
        vx: 26 + Math.random() * 50, vy: -46 - Math.random() * 60,
        born: t, life: 2400, size: 3.4,
        color: Math.random() < 0.6 ? '#fb923c' : '#fde68a',
        shape: 0, rot: 0, grav: -26 });
    }
    dDrawParts(t, dt);
    // Ceremony confetti (safe) / green rain (dead).
    if (state.phase === 'ceremony') {
      for (var cf = 0; cf < 80; cf++) {
        var fx = dRnd(cf + 500) * W + Math.sin(t / 430 + cf) * 24;
        var fy = (dRnd(cf + 700) * H + t / 6.5 * (0.5 + dRnd(cf))) % H;
        dctx.save(); dctx.translate(fx, fy); dctx.rotate(t / 300 + cf * 1.7);
        dctx.fillStyle = state.outcome === 'safe'
          ? 'hsl(' + (cf * 41 % 360) + ',88%,64%)'
          : 'hsl(' + (95 + cf * 3 % 50) + ',70%,45%)';
        if (cf % 3) dctx.fillRect(-7, -3, 14, 6);
        else { dctx.beginPath(); dctx.arc(0, 0, 5, 0, 7); dctx.fill(); }
        dctx.restore();
      }
    }
    dctx.restore();
    if (t < drFlashUntil) { // hit vignette
      var vg = dctx.createRadialGradient(W / 2, H / 2, H * 0.3,
        W / 2, H / 2, H * 0.72);
      vg.addColorStop(0, 'rgba(220,38,38,0)');
      vg.addColorStop(1, 'rgba(220,38,38,.5)');
      dctx.fillStyle = vg; dctx.fillRect(0, 0, W, H);
    }
  }

  // ------------------------------------------------------------ render
  function boardRows(map) {
    return Object.keys(map).map(function (n) {
      var v = state.viewers[n] || { name: n };
      return { name: n, photoUrl: v.photoUrl, color: v.color, value: map[n] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  var lastRenderAt = 0;
  function render() {
    var rt = now();
    if (rt - lastRenderAt < 180) return;
    lastRenderAt = rt;
    $('dr-dist').textContent = Math.floor(state.distance) + ' / ' +
      state.routeMeters + ' m';
    var hearts = '';
    for (var i = 0; i < SETTINGS.hitsToDeath; i++) {
      hearts += i < state.hp ? '❤️' : '🖤';
    }
    $('dr-hp').textContent = hearts;
    $('dr-ammo').textContent = state.ammo + ' / ' + state.armor + '🛡️';
    $('dr-best').textContent = state.bestDistance + ' m';
    routeBar.set(Math.floor(state.distance), state.routeMeters);
    routeBar.setValueText(Math.floor(state.distance) + ' m · ' +
      Math.round(speedMps()) + ' m/s' +
      (now() < state.boostUntil ? ' · ❤️ BOOST' : '') +
      (state.hordeQueue.length ? ' · 🌊 ' + state.hordeQueue.length +
        ' horde queued' : ''));

    // Entities are drawn on the canvas (drawScene).
    // Top supporter badge on the hero + supporter rail.
    var top = topOf(state.supporters);
    $('dr-hero-badge').innerHTML = top
      ? TikLive.avatarHTML(state.viewers[top] || { name: top }, 56) : '';
    var rail = boardRows(state.supporters).slice(0, 10).map(function (r) {
      return '<span class="dr-rail-chip">' + TikLive.avatarHTML(r, 44) +
        TikLive.escapeHtml(r.name) + ' ×' + r.value + '</span>';
    }).join('');
    $('dr-rail').innerHTML = rail ||
      '<span class="dr-rail-empty">No supporters yet — type RUN!</span>';
    helpersBoard.render(boardRows(state.helpers));
    saboteursBoard.render(boardRows(state.saboteurs));
  }

  // ------------------------------------------------------------ persist
  function save() {
    store.save({ wins: state.wins, deaths: state.deaths,
      bestDistance: state.bestDistance, runNumber: state.runNumber,
      routeMeters: state.routeMeters });
  }
  (function restore() {
    var saved = store.load(7 * 24 * 3600 * 1000);
    if (saved) {
      state.wins = saved.wins || 0;
      state.deaths = saved.deaths || 0;
      state.bestDistance = saved.bestDistance || 0;
    }
  })();
  setInterval(save, SETTINGS.saveIntervalMs);
  setInterval(tick, SETTINGS.tickMs);
  var drLastRaf = 0;
  (function raf() {
    requestAnimationFrame(raf);
    var t = now();
    if (t - drLastRaf >= 66) { drLastRaf = t; drawScene(); }
  })();

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava' }, text: 'RUN' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Maya' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah' }, coins: 199 }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava' }, count: 100 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Zoe' } }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan' }, coins: 999 }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Luna' } }, delayMs: 400 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        runNumber: state.runNumber, routeMeters: state.routeMeters,
        distance: Math.floor(state.distance), hp: state.hp,
        ammo: state.ammo, armor: state.armor,
        entities: state.entities.length,
        hordeQueued: state.hordeQueue.length,
        supporters: Object.keys(state.supporters).length,
        helpers: state.helpers, saboteurs: state.saboteurs,
        headStartBank: state.headStartBank,
        outcome: state.outcome, wins: state.wins, deaths: state.deaths,
        bestDistance: state.bestDistance,
        zombiesSpawned: state.zombiesSpawned,
        zombiesShot: state.zombiesShot, hitsTaken: state.hitsTaken,
        obstaclesDodged: state.obstaclesDodged,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var keep = { wins: state.wins, deaths: state.deaths,
        bestDistance: state.bestDistance };
      state = freshState();
      state.wins = keep.wins; state.deaths = keep.deaths;
      state.bestDistance = keep.bestDistance;
      $('dr-ceremony').classList.add('hidden');
      render();
    }
  });
  render();
})();


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_104_dead_run) return; window.__p2_104_dead_run = true;
  var CFG = {"p": "dr", "react": "#dr-hero", "a": "#a3e635", "a2": "#ef4444", "side": "left", "promptStyle": "bar", "glyphs": ["🌫️", "🍂", "✨"], "particle": "circle", "pg": "", "wave": "triangle", "scale": [147, 175, 220, 294, 349], "prompt": "🎁 Help = ammo & armour · 😈 sabotage = zombies", "nextPrompt": "🏃 New run — gift to arm the survivor!", "teach": ["🏃 One survivor, one safe zone — distance is the score", "🎁 Gifts arm him… or spawn named zombies", "❤️ Likes keep him sprinting · 3 hearts total"], "gifts": ["🔫 AMMO DROP!", "🛡️ ARMOUR UP!", "💥 HEAVY SUPPORT!"], "like": "❤️ sprint!", "comment": "🧟 the horde stirs…", "mood": {"idle": "😰", "small": "😬", "medium": "😤", "large": "🤯", "end": "🏁"}, "moodPos": "top:356px;left:22px", "end": ["ceremony"], "combo": "SURVIVAL STREAK",hero:function(s){return{k:'🏃 '+(s.distance||0)+'m run',v:Math.max(0,(s.routeMeters||0)-(s.distance||0)),suf:'m to safety',sub:'❤️'.repeat(Math.max(0,s.hp||0))+' · 🔫 '+(s.ammo||0)+' ammo · 🧟 '+(s.entities||0)+' out',key:''};},tension:function(s){if(s.phase!=='running')return'';
 if((s.hp||0)<=1)return'💀 ONE HEART LEFT — armour him NOW!';
 var left=(s.routeMeters||0)-(s.distance||0);
 if(left<120&&left>0)return'🏁 SAFE ZONE '+Math.round(left)+'m — nearly home!';
 if((s.entities||0)>=6)return'🧟 HORDE SURGE — '+(s.entities)+' zombies on him!';
 if((s.hordeQueued||0)>=3)return'⚠️ More zombies queued — '+(s.hordeQueued)+' incoming!';
 return'';},recap:function(s){return (s.outcome==='safe'?'🏁 SAFE! ':'💀 Run over — ')+(s.distance||0)+'m · best '+(s.bestDistance||0)+'m · 🧟 '+(s.zombiesShot||0)+' shot';}};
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

