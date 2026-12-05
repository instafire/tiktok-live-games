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
      ? TikLive.avatarHTML(state.viewers[heroName] || { name: heroName }, 130)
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
          { name: r[1] }, 72) +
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

  // ------------------------------------------------------------ render
  function boardRows(map) {
    return Object.keys(map).map(function (n) {
      var v = state.viewers[n] || { name: n };
      return { name: n, photoUrl: v.photoUrl, color: v.color, value: map[n] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function render() {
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

    // Entities on the road (x: 14 = hero, 96 = horizon).
    var html = '';
    state.entities.forEach(function (e) {
      var left = 6 + e.x * 0.88;
      if (e.kind === 'zombie') {
        html += '<div class="dr-ent' + (e.brute ? ' brute' : '') +
          '" style="left:' + left + '%">' +
          (e.viewer ? '<span class="dr-ent-face">' +
            TikLive.avatarHTML(e.viewer, e.brute ? 64 : 50) + '</span>' : '') +
          '<span class="dr-ent-emoji">' + (e.brute ? '🧟‍♂️' : '🧟') + '</span>' +
          (e.viewer ? '<span class="dr-ent-name">' +
            TikLive.escapeHtml(e.viewer.name) + '</span>' : '') +
          (e.brute && e.hp > 1 ? '<span class="dr-ent-hp">💪×' + e.hp +
            '</span>' : '') + '</div>';
      } else {
        html += '<div class="dr-ent obstacle" style="left:' + left +
          '%"><span class="dr-ent-emoji">' + e.emoji + '</span>' +
          '<span class="dr-ent-name">' +
          (e.dodge === 'jump' ? '⬆️ JUMP' : '⬇️ SLIDE') + '</span></div>';
      }
    });
    $('dr-entities').innerHTML = html;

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
