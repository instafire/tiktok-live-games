/* Sky Pilot — fly airport A to airport B and land safely. Viewers type
   BOARD/FLY to take a cabin seat; small gifts bump the controls and
   damage the hull, medium/large gifts repair it, likes feed thrust.
   Hull at zero or a hard landing crashes the flight. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '094-sky-pilot',
    // Join flow (suggested default — no keyword stated on the page).
    boardKeywords: ['board', 'fly'],
    capacity: 24,                 // visible passenger seats; rest standby
    routes: [                     // departure -> destination pairs, rotate
      { from: 'YYZ Toronto', to: 'YVR Vancouver' },
      { from: 'YVR Vancouver', to: 'YYC Calgary' },
      { from: 'YYC Calgary', to: 'YUL Montreal' },
      { from: 'YUL Montreal', to: 'YYZ Toronto' }
    ],
    boardingMs: 2500,             // TEST-SHORTENED (real stream: 30000)
    flightMs: 8000,               // TEST-SHORTENED (real: 240000-480000,
                                  // 4-8 min depending on route length)
    recapMs: 2800,                // TEST-SHORTENED (real: 20000 recap)
    hullStart: 100,               // hull integrity %
    // Gift table (suggested defaults — not stated on the source page).
    smallDamage: 5,               // 💥 passenger bumps controls, -5% hull
    mediumRepair: 15,             // 🔧 mechanic repair, +15% hull
    largeRepair: 40,              // 🚨 emergency repair, +40% hull
    largeSabotageDamage: 20,      // 🌪️ turbulence sabotage, -20% hull
    // JUDGMENT CALL: the prompt gives the large gift two opposite jobs
    // (emergency repair OR dramatic sabotage). Default picked: repair —
    // the biggest gift saves the plane. Flip to 'sabotage' for chaos.
    largeGiftMode: 'repair',      // 'repair' | 'sabotage'
    peacefulFlight: false,        // true: damage gifts become applause
    damageGlobalGapMs: 900,       // TEST-SHORTENED (real: 10000 — damage
                                  // capped at 1 per 10s; extras QUEUE,
                                  // a paid gift is never dropped)
    giftCooldownMs: 0,            // TEST-SHORTENED (real: 30000 per viewer;
                                  // queued, never dropped, while cooling)
    giftGapMs: 350,               // gift effects play one at a time
    likesPerThrust: 100,          // every 100 likes: +2% thrust for 5s
    thrustBoostPct: 2,
    thrustBoostMs: 5000,
    safeVspeedFpm: 900,           // landing fails above this descent rate
    baseVspeedFpm: 380,           // healthy-plane touchdown descent rate
    hullVspeedPerPct: 7,          // each missing hull % adds descent rate
    turbulenceVspeed: 160,        // recent damage shakes the approach
    turbulenceMs: 4000,
    // Streamer flies the approach with ↑/↓ (trim descent rate) or a
    // click to flare. Unattended fallback: autopilot flares by itself
    // so OBS never stalls; streamer input always pre-empts it.
    autoPilotFlareFpm: 150,       // set 0 to disable the fallback
    trimStepFpm: 120,
    botFillTo: 3,                 // empty room: bot passengers fill to 3
    autoBoardOnFollow: true,      // follow boards a passenger automatically
    autoBoardOnGift: true,        // unseated gifter auto-boards (paid
                                  // gifts never drop); false = standby
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'boarding',        // boarding -> flying -> ceremony -> boarding
      routeIndex: 0,
      hull: SETTINGS.hullStart,
      progress: 0,              // 0..1 along the route
      phaseEndsAt: Date.now() + SETTINGS.boardingMs,
      flightStartedAt: 0,
      passengers: [],           // [{name, photoUrl, bot}]
      standby: [],
      viewers: {},
      repaired: {},             // name -> hull % repaired this flight
      damaged: {},              // name -> hull % damaged this flight
      pendingGifts: [],         // queued gift effects, never dropped
      lastGiftAt: {},           // name -> ts (per-viewer cooldown)
      lastDamageAt: 0,
      lastGiftPlayedAt: 0,
      likeBank: 0,
      thrustBoostUntil: 0,
      turbulenceUntil: 0,
      streamerTrimFpm: 0,       // ↑/↓ trim on approach (pre-empts autopilot)
      streamerTouchedApproach: false,
      result: null,             // {landed, vspeed, flightMs, pax}
      landed: 0, crashed: 0,    // persisted
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(7 * 24 * 3600 * 1000);
  if (saved) { state.landed = saved.landed || 0; state.crashed = saved.crashed || 0; }
  var feed = TikLive.feed(5);
  var repairBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var damageBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var hullBar = TikLive.progressBar('🛡️ HULL INTEGRITY');
  var distBar = TikLive.progressBar('🧭 DISTANCE TO DESTINATION');
  var $ = function (id) { return document.getElementById(id); };
  $('sp-feed').appendChild(feed.root);
  $('sp-repairers').appendChild(repairBoard.root);
  $('sp-damagers').appendChild(damageBoard.root);
  $('sp-hull-bar').appendChild(hullBar.root);
  $('sp-dist-bar').appendChild(distBar.root);

  // ------------------------------------------------------------ helpers
  function route() { return SETTINGS.routes[state.routeIndex % SETTINGS.routes.length]; }
  function setMoment(t) { $('sp-moment').textContent = t; }
  function setLast(html) { $('sp-last').innerHTML = html; }
  function toast(text) {
    var t = $('sp-toast');
    t.textContent = text;
    t.className = '';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { t.className = 'hidden'; }, 2200);
  }
  function burst(emoji) {
    var fx = $('sp-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sp-burst';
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
  function rowsFrom(map) {
    return Object.keys(map).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl || '', color: TikLive.colorFor(name), value: map[name] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function rememberViewer(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '' };
  }
  function isSeated(name) {
    return state.passengers.some(function (p) { return p.name === name; });
  }
  function board(ev, how) {
    rememberViewer(ev);
    var name = ev.viewer.name;
    if (isSeated(name)) return 'seated';
    if (state.standby.some(function (p) { return p.name === name; })) return 'standby';
    var pax = { name: name, photoUrl: ev.viewer.photoUrl || '', bot: false };
    if (state.passengers.length < SETTINGS.capacity) {
      state.passengers.push(pax);
      feed.push({ viewer: ev.viewer, text: '💺 boards the plane! (' + how + ')' });
      setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>💺 <b>' +
        TikLive.escapeHtml(name) + '</b> took seat ' + state.passengers.length +
        ' of ' + SETTINGS.capacity + '!</span>');
      TikLive.audio.pop();
      render();
      return 'seated';
    }
    state.standby.push(pax);
    feed.push({ viewer: ev.viewer, text: '🧍 standby #' + state.standby.length + ' — plane full!' });
    render();
    return 'standby';
  }

  // ------------------------------------------------------------ flight flow
  function startBoarding(nextRoute) {
    if (nextRoute) state.routeIndex++;
    var standby = state.standby;
    state.phase = 'boarding';
    state.hull = SETTINGS.hullStart;
    state.progress = 0;
    state.passengers = [];
    state.standby = [];
    state.repaired = {};
    state.damaged = {};
    state.streamerTrimFpm = 0;
    state.streamerTouchedApproach = false;
    state.result = null;
    state.phaseEndsAt = Date.now() + SETTINGS.boardingMs;
    $('sp-ceremony').className = 'hidden';
    // Standby from last flight boards first.
    standby.forEach(function (p) {
      board({ viewer: { name: p.name, photoUrl: p.photoUrl } }, 'standby priority');
    });
    setMoment('🛫 Now boarding ' + route().from + ' → ' + route().to + ' — type BOARD!');
    feed.push({ viewer: null, text: '🪑 Boarding ' + route().from + ' → ' + route().to });
    render();
  }
  function takeoff() {
    state.phase = 'flying';
    state.flightStartedAt = Date.now();
    // Empty room: bot passengers so the cabin is never bare.
    var bots = ['Bot Mia', 'Bot Leo', 'Bot Zoe', 'Bot Kai'];
    var bi = 0;
    while (state.passengers.length < SETTINGS.botFillTo && bi < bots.length) {
      state.passengers.push({ name: bots[bi], photoUrl: '', bot: true });
      state.viewers[bots[bi]] = { name: bots[bi], photoUrl: '' };
      bi++;
    }
    setMoment('🛫 Wheels up! ' + route().from + ' → ' + route().to + ' — keep the hull intact!');
    feed.push({ viewer: null, text: '🛫 Takeoff! ' + state.passengers.length + ' aboard' });
    TikLive.audio.fanfare();
    burst('🛫');
    render();
  }
  function touchdownVspeed() {
    var v = SETTINGS.baseVspeedFpm +
      (SETTINGS.hullStart - state.hull) * SETTINGS.hullVspeedPerPct;
    if (Date.now() < state.turbulenceUntil) v += SETTINGS.turbulenceVspeed;
    if (state.streamerTouchedApproach) v += state.streamerTrimFpm;
    else v -= SETTINGS.autoPilotFlareFpm; // unattended fallback flare
    return Math.max(60, Math.round(v));
  }
  function endFlight(landed, reason) {
    var vspeed = touchdownVspeed();
    state.phase = 'ceremony';
    state.phaseEndsAt = Date.now() + SETTINGS.recapMs;
    state.result = {
      landed: landed, reason: reason, vspeed: vspeed,
      flightMs: state.flightStartedAt ? Date.now() - state.flightStartedAt : 0,
      pax: state.passengers.length, hull: Math.round(state.hull),
      route: route().from + ' → ' + route().to
    };
    if (landed) { state.landed++; TikLive.audio.fanfare(); burst('🎉'); }
    else { state.crashed++; TikLive.audio.sad(); burst('💥'); }
    store.save({ landed: state.landed, crashed: state.crashed });
    $('sp-ceremony-emoji').textContent = landed ? '🛬🎉👏' : '💥🛩️📦';
    $('sp-ceremony-title').textContent = landed ? 'FLIGHT COMPLETE!' : 'FLIGHT LOST!';
    var secs = Math.round(state.result.flightMs / 1000);
    $('sp-ceremony-sub').innerHTML =
      TikLive.escapeHtml(state.result.route) + '<br>' +
      (landed
        ? 'Touchdown at ' + vspeed + ' fpm (safe under ' + SETTINGS.safeVspeedFpm +
          ') · hull ' + state.result.hull + '% · ' + state.result.pax +
          ' passengers · flight time ' + secs + 's 👏'
        : TikLive.escapeHtml(reason) + ' · ' + state.result.pax +
          ' passengers · flight time ' + secs + 's') +
      '<br>Next route boarding in a moment — type BOARD!';
    var top = rowsFrom(state.repaired).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('sp-ceremony-stand').innerHTML = top.length
      ? top.map(function (r, i) {
          return '<div class="sp-stand' + (i === 0 ? ' first' : '') + '">' +
            '<span class="sp-stand-medal">' + medals[i] + '</span>' +
            TikLive.avatarHTML(r, 72) +
            '<span class="sp-stand-name">' + TikLive.escapeHtml(r.name) + '</span>' +
            '<span class="sp-stand-kg">🔧 +' + r.value + '% hull</span></div>';
        }).join('')
      : '<div class="sp-stand"><span class="sp-stand-medal">🔧</span>' +
        '<span class="sp-stand-name">No repairs needed</span></div>';
    $('sp-ceremony').className = '';
    feed.push({ viewer: null, text: landed ? '🛬 Landed safely at ' + route().to + '!' : '💥 ' + reason });
    render();
  }
  function land() {
    var v = touchdownVspeed();
    if (v > SETTINGS.safeVspeedFpm) {
      endFlight(false, 'Hard landing at ' + v + ' fpm — over the ' +
        SETTINGS.safeVspeedFpm + ' fpm safe limit!');
    } else {
      endFlight(true, 'safe touchdown');
    }
  }

  // ------------------------------------------------------------ gift effects
  function applyGift(g) {
    var ev = g.ev;
    var name = ev.viewer.name;
    rememberViewer(ev);
    if (SETTINGS.autoBoardOnGift && !isSeated(name)) board(ev, 'gift auto-board');
    var tier = TikLive.tier(ev.coins);
    var delta = 0, label = '', emoji = '🎁';
    if (tier === 'small') { delta = -SETTINGS.smallDamage; label = 'bumped the controls'; emoji = '💥'; }
    else if (tier === 'medium') { delta = SETTINGS.mediumRepair; label = 'repaired the engine'; emoji = '🔧'; }
    else if (SETTINGS.largeGiftMode === 'sabotage') {
      delta = -SETTINGS.largeSabotageDamage; label = 'summoned turbulence'; emoji = '🌪️';
    } else { delta = SETTINGS.largeRepair; label = 'emergency-repaired the plane'; emoji = '🚨'; }
    if (SETTINGS.peacefulFlight && delta < 0) {
      toast('👏 ' + name + ' applauds — peaceful flight, no damage!');
      feed.push({ viewer: ev.viewer, text: '👏 peaceful applause (damage disabled)' });
      render();
      return;
    }
    var before = state.hull;
    state.hull = Math.max(0, Math.min(SETTINGS.hullStart, state.hull + delta));
    var applied = Math.round(state.hull - before);
    if (applied > 0) state.repaired[name] = (state.repaired[name] || 0) + applied;
    if (applied < 0) {
      state.damaged[name] = (state.damaged[name] || 0) - applied;
      state.turbulenceUntil = Date.now() + SETTINGS.turbulenceMs;
      var sky = $('sp-sky');
      sky.className = 'shake';
      setTimeout(function () { sky.className = ''; }, 480);
      TikLive.audio.thud();
    } else if (applied > 0) {
      TikLive.audio.chaChing();
    } else {
      TikLive.audio.pop();
    }
    toast(emoji + ' ' + name + ' ' + label + '! ' +
      (applied > 0 ? '+' : '') + applied + '% hull');
    feed.push({ viewer: ev.viewer, text: emoji + ' ' + label + ' (' +
      (applied > 0 ? '+' : '') + applied + '% hull)' });
    setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>' + emoji + ' <b>' +
      TikLive.escapeHtml(name) + '</b> ' + label + ' — hull ' +
      Math.round(state.hull) + '%</span>');
    burst(emoji);
    if (state.hull <= 0 && state.phase === 'flying') {
      endFlight(false, 'Hull integrity hit 0% — the plane broke up!');
    }
    render();
  }
  function pumpGifts() {
    if (!state.pendingGifts.length) return;
    var now = Date.now();
    if (now - state.lastGiftPlayedAt < SETTINGS.giftGapMs) return;
    var head = state.pendingGifts[0];
    var tier = TikLive.tier(head.ev.coins);
    var isDamage = tier === 'small' ||
      (tier === 'large' && SETTINGS.largeGiftMode === 'sabotage');
    // Damage cap + per-viewer cooldown delay the effect; the paid gift
    // stays queued and always plays. Overflow carries over.
    if (isDamage && now - state.lastDamageAt < SETTINGS.damageGlobalGapMs) return;
    var last = state.lastGiftAt[head.ev.viewer.name] || 0;
    if (SETTINGS.giftCooldownMs > 0 && now - last < SETTINGS.giftCooldownMs) return;
    state.pendingGifts.shift();
    state.lastGiftPlayedAt = now;
    state.lastGiftAt[head.ev.viewer.name] = now;
    if (isDamage) state.lastDamageAt = now;
    applyGift(head);
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeBank += batch;
    var boosts = Math.floor(state.likeBank / SETTINGS.likesPerThrust);
    if (boosts > 0) {
      state.likeBank -= boosts * SETTINGS.likesPerThrust;
      state.thrustBoostUntil = Date.now() + SETTINGS.thrustBoostMs;
      toast('🔥 Likes feed the engines! +' + SETTINGS.thrustBoostPct + '% thrust!');
      feed.push({ viewer: null, text: '🔥 +' + SETTINGS.thrustBoostPct + '% thrust from likes!' });
      TikLive.audio.pop();
      render();
    }
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    rememberViewer(ev);
    var text = (ev.text || '').trim().toLowerCase();
    var word = text.split(/\s+/)[0];
    if (SETTINGS.boardKeywords.indexOf(word) !== -1) {
      if (state.phase === 'ceremony') {
        feed.push({ viewer: ev.viewer, text: '🪑 will board the next flight — hold on!' });
        if (!state.standby.some(function (p) { return p.name === ev.viewer.name; }) &&
            !isSeated(ev.viewer.name)) {
          state.standby.push({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', bot: false });
        }
        render();
        return;
      }
      board(ev, 'BOARD');
      return;
    }
    if (!state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) return;
    feed.push({ viewer: ev.viewer, text: isSeated(ev.viewer.name)
      ? '💺 cheers from their seat!' : '👋 type BOARD to take a seat!' });
    render();
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    rememberViewer(ev);
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev);
    state.pendingGifts.push({ ev: ev, at: Date.now() });
    pumpGifts();
    render();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    rememberViewer(ev);
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    toast('👏 Cabin applause for ' + ev.viewer.name + '!');
    feed.push({ viewer: ev.viewer, text: '🔁 shared — cabin applauds! 👏' });
    burst('👏');
    TikLive.audio.pop();
    render();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '➕ followed the airline!' });
    if (SETTINGS.autoBoardOnFollow && state.phase !== 'ceremony') board(ev, 'follow');
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '👋 at the gate — type BOARD to fly!' });
    render();
  });

  // Streamer controls: ↑/↓ trim descent on approach, click = flare.
  // Any streamer input pre-empts the autopilot fallback.
  document.addEventListener('keydown', function (ev) {
    if (state.phase !== 'flying' || state.progress < 0.7) return;
    if (ev.key === 'ArrowUp') {
      state.streamerTouchedApproach = true;
      state.streamerTrimFpm -= SETTINGS.trimStepFpm;
      toast('🕹️ Streamer trims up — V/S ' + touchdownVspeed() + ' fpm');
    } else if (ev.key === 'ArrowDown') {
      state.streamerTouchedApproach = true;
      state.streamerTrimFpm += SETTINGS.trimStepFpm;
      toast('🕹️ Streamer pushes down — V/S ' + touchdownVspeed() + ' fpm');
    } else return;
    render();
  });
  $('sp-scene').addEventListener('click', function () {
    if (state.phase !== 'flying' || state.progress < 0.7) return;
    state.streamerTouchedApproach = true;
    state.streamerTrimFpm -= SETTINGS.trimStepFpm;
    toast('🕹️ Streamer flares — V/S ' + touchdownVspeed() + ' fpm');
    render();
  });

  // ------------------------------------------------------------ render + tick
  function subPhase() {
    if (state.phase !== 'flying') return state.phase;
    if (state.progress < 0.15) return 'takeoff';
    if (state.progress < 0.75) return 'cruise';
    return 'descent';
  }
  function render() {
    var r = route();
    var sub = subPhase();
    $('sp-phase').textContent = state.phase === 'boarding' ? 'BOARDING'
      : state.phase === 'ceremony' ? (state.result && state.result.landed ? 'LANDED' : 'CRASHED')
      : sub.toUpperCase();
    $('sp-route').textContent = r.from.split(' ')[0] + ' → ' + r.to.split(' ')[0];
    $('sp-pax').textContent = state.passengers.length + ' / ' + SETTINGS.capacity;
    $('sp-flights').textContent = state.landed + ' landed · ' + state.crashed + ' lost';
    hullBar.set(Math.round(state.hull), SETTINGS.hullStart);
    hullBar.setValueText(Math.round(state.hull) + '% hull');
    distBar.set(Math.round(state.progress * 100), 100);
    distBar.setValueText(r.from + ' → ' + r.to + ' · ' +
      Math.round(state.progress * 100) + '%');
    var alt = state.phase === 'flying'
      ? Math.round(Math.sin(Math.min(1, state.progress) * Math.PI) * 35000) : 0;
    var boosted = Date.now() < state.thrustBoostUntil;
    var speed = state.phase === 'flying'
      ? Math.round(140 + Math.sin(Math.min(1, state.progress) * Math.PI) * 320 + (boosted ? 12 : 0)) : 0;
    $('sp-alt').textContent = 'ALT ' + TikLive.fmtNum(alt) + ' ft';
    $('sp-speed').textContent = 'SPD ' + speed + ' kt';
    $('sp-thrust').textContent = 'THRUST ' + (100 + (boosted ? SETTINGS.thrustBoostPct : 0)) + '%';
    $('sp-vspeed').textContent = sub === 'descent'
      ? 'V/S ' + touchdownVspeed() + ' fpm' : 'V/S — fpm';
    $('sp-queue').textContent = '🎁 queue ' + state.pendingGifts.length;
    var banner = $('sp-banner');
    if (state.phase === 'boarding') {
      var secs = Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));
      banner.className = 'boarding';
      banner.textContent = '🪑 NOW BOARDING ' + r.from + ' → ' + r.to +
        ' — TYPE BOARD! (' + secs + 's)';
    } else if (state.phase === 'ceremony') {
      banner.className = 'done';
      banner.textContent = state.result && state.result.landed
        ? '🛬 FLIGHT COMPLETE — WELCOME TO ' + r.to.toUpperCase() + '!'
        : '💥 FLIGHT LOST — NEXT ROUTE SOON';
    } else if (state.hull <= 30) {
      banner.className = 'danger';
      banner.textContent = '🚨 HULL CRITICAL ' + Math.round(state.hull) + '% — REPAIR GIFTS NEEDED!';
    } else {
      banner.className = 'flying';
      banner.textContent = sub === 'takeoff' ? '🛫 TAKEOFF — ' + r.from + ' → ' + r.to
        : sub === 'descent' ? '🛬 FINAL APPROACH TO ' + r.to + ' — V/S ' + touchdownVspeed() + ' fpm'
        : '✈️ CRUISING TO ' + r.to + ' — hull ' + Math.round(state.hull) + '%';
    }
    var plane = $('sp-plane');
    var left = 6 + state.progress * 72;
    var bottom = state.phase === 'boarding' ? 22
      : 24 + Math.sin(Math.min(1, state.progress) * Math.PI) * 44;
    plane.style.left = left + '%';
    plane.style.bottom = bottom + '%';
    plane.style.transform = 'rotate(' + (sub === 'takeoff' ? -14 : sub === 'descent' ? 10 : 0) + 'deg)';
    $('sp-runway-label').textContent = 'RUNWAY ' + r.to.toUpperCase();
    // Cabin seats.
    var seatsHtml = '';
    for (var i = 0; i < SETTINGS.capacity; i++) {
      var p = state.passengers[i];
      if (p) {
        seatsHtml += '<div class="sp-seat filled">' +
          TikLive.avatarHTML(p, 44) +
          '<span class="sp-seat-name">' + TikLive.escapeHtml(p.name) + '</span></div>';
      } else {
        seatsHtml += '<div class="sp-seat empty"><span class="sp-seat-emoji">💺</span>' +
          '<span class="sp-seat-name">BOARD</span></div>';
      }
    }
    $('sp-seats').innerHTML = seatsHtml;
    $('sp-standby').textContent = state.standby.length
      ? '· 🧍 standby: ' + state.standby.map(function (p) { return p.name; }).join(', ')
      : '';
    repairBoard.render(rowsFrom(state.repaired));
    damageBoard.render(rowsFrom(state.damaged));
  }
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = now - lastTick;
    lastTick = now;
    if (!TikLive.isConnected()) return; // disconnect freezes the flight
    pumpGifts();
    if (state.phase === 'boarding' && now >= state.phaseEndsAt) takeoff();
    else if (state.phase === 'flying') {
      var boosted = now < state.thrustBoostUntil;
      state.progress += (dt / SETTINGS.flightMs) * (boosted ? 1.25 : 1);
      if (state.progress >= 1) { state.progress = 1; land(); }
    } else if (state.phase === 'ceremony' && now >= state.phaseEndsAt) {
      startBoarding(true);
    }
    render();
  }, 100);
  setInterval(function () {
    store.save({ landed: state.landed, crashed: state.crashed });
  }, SETTINGS.saveIntervalMs);

  function reset() {
    var landed = state.landed, crashed = state.crashed;
    state = freshState();
    state.landed = landed;
    state.crashed = crashed;
    $('sp-ceremony').className = 'hidden';
    feed.push({ viewer: null, text: '🔄 New flight — boarding open!' });
    render();
  }
  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        subPhase: subPhase(),
        route: route().from + ' -> ' + route().to,
        hull: Math.round(state.hull),
        progressPct: Math.round(state.progress * 100),
        passengers: state.passengers.map(function (p) { return p.name; }),
        standby: state.standby.map(function (p) { return p.name; }),
        pendingGifts: state.pendingGifts.length,
        vspeedFpm: touchdownVspeed(),
        result: state.result,
        landed: state.landed,
        crashed: state.crashed,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments,
        totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        totalJoins: state.totalJoins
      };
    }
  });
  render();
})();
