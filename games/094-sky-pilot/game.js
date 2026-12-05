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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var skC = $('sp-canvas'), sk = skC.getContext('2d');
  var SW = 1032, SH = 960, skT0 = Date.now();
  var skParts = [], skFloats = [], skRings = [], skImgs = {};
  var skPrev = null, skShake = 0, skMood = 'idle', skMoodUntil = 0, skLastPax = '';
  var SK_SKIN = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var SK_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var SK_OUTFIT = ['#2563eb', '#dc2626', '#059669', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#65a30d', '#ea580c', '#0f766e'];
  var skClouds = [], skBirds = [], skStars = [];
  for (var sci = 0; sci < 12; sci++) skClouds.push({ x: (sci * 197) % 1180 - 80, y: 92 + (sci * 71) % 420, s: 0.55 + (sci % 4) * 0.32, v: 7 + (sci % 3) * 6, front: sci % 3 === 0 });
  for (var sbi = 0; sbi < 6; sbi++) skBirds.push({ x: sbi * 185, y: 150 + sbi * 38, v: 34 + sbi * 7, ph: sbi * 1.9 });
  for (var ssi = 0; ssi < 70; ssi++) skStars.push({ x: (ssi * 173) % SW, y: 70 + (ssi * 89) % 380, r: 1.2 + (ssi % 3), ph: ssi * 0.7 });
  function skHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function skRR(x, y, w, h, r) { sk.beginPath(); sk.moveTo(x + r, y); sk.arcTo(x + w, y, x + w, y + h, r); sk.arcTo(x + w, y + h, x, y + h, r); sk.arcTo(x, y + h, x, y, r); sk.arcTo(x, y, x + w, y, r); sk.closePath(); }
  function skCirc(x, y, r, c) { sk.fillStyle = c; sk.beginPath(); sk.arc(x, y, r, 0, 7); sk.fill(); }
  function skEll(x, y, rx, ry, c, rot) { sk.fillStyle = c; sk.beginPath(); sk.ellipse(x, y, rx, ry, rot || 0, 0, 7); sk.fill(); }
  function skLine(x1, y1, x2, y2, c, w) { sk.strokeStyle = c; sk.lineWidth = w; sk.lineCap = 'round'; sk.beginPath(); sk.moveTo(x1, y1); sk.lineTo(x2, y2); sk.stroke(); }
  function skPoly(pts, c) { sk.fillStyle = c; sk.beginPath(); sk.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) sk.lineTo(pts[i][0], pts[i][1]); sk.closePath(); sk.fill(); }
  function skShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    function cl(v) { return Math.min(255, Math.max(0, Math.round(v * f))); }
    return 'rgb(' + cl((n >> 16) & 255) + ',' + cl((n >> 8) & 255) + ',' + cl(n & 255) + ')';
  }
  function skText(txt, x, y, size, color, align) {
    sk.font = '900 ' + size + 'px system-ui, sans-serif';
    sk.textAlign = align || 'center'; sk.textBaseline = 'middle';
    sk.lineWidth = Math.max(3, size / 7); sk.strokeStyle = 'rgba(4,32,52,.85)';
    sk.strokeText(txt, x, y); sk.fillStyle = color; sk.fillText(txt, x, y);
  }
  function skSpawn(x, y, n, colors, spread, up, size, grav, shape) {
    for (var i = 0; i < n; i++) skParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10,
      life: 1, decay: 0.008 + Math.random() * 0.015, c: colors[i % colors.length],
      s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, shape: shape || (Math.random() < 0.45 ? 'rect' : 'dot') });
    if (skParts.length > 620) skParts.splice(0, skParts.length - 620);
  }
  function skDrawParts() {
    for (var i = skParts.length - 1; i >= 0; i--) { var p = skParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { skParts.splice(i, 1); continue; }
      sk.save(); sk.globalAlpha = Math.min(1, p.life * 1.7); sk.translate(p.x, p.y); sk.rotate(p.rot); sk.fillStyle = p.c;
      if (p.shape === 'rect') sk.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      else if (p.shape === 'heart') { sk.beginPath(); sk.moveTo(0, p.s * 0.42); sk.bezierCurveTo(-p.s * 0.75, -p.s * 0.1, -p.s * 0.32, -p.s * 0.72, 0, -p.s * 0.3); sk.bezierCurveTo(p.s * 0.32, -p.s * 0.72, p.s * 0.75, -p.s * 0.1, 0, p.s * 0.42); sk.fill(); }
      else if (p.shape === 'smoke') { sk.globalAlpha *= 0.3; sk.beginPath(); sk.arc(0, 0, p.s * (1.7 - p.life), 0, 7); sk.fill(); }
      else { sk.beginPath(); sk.arc(0, 0, p.s / 2, 0, 7); sk.fill(); }
      sk.restore(); }
    sk.globalAlpha = 1;
    for (var j = skRings.length - 1; j >= 0; j--) { var r = skRings[j]; r.r += 5.2; r.life -= 0.035;
      if (r.life <= 0) { skRings.splice(j, 1); continue; }
      sk.save(); sk.globalAlpha = r.life * 0.9; sk.strokeStyle = r.c; sk.lineWidth = 6;
      sk.beginPath(); sk.ellipse(r.x, r.y, r.r, r.r * 0.34, 0, 0, 7); sk.stroke(); sk.restore(); }
    sk.globalAlpha = 1;
  }
  function skFloat(x, y, text, color, size) { skFloats.push({ x: x, y: y, text: text, color: color, size: size || 38, life: 1 }); if (skFloats.length > 4) skFloats.splice(0, skFloats.length - 4); }
  function skDrawFloats() {
    for (var i = skFloats.length - 1; i >= 0; i--) { var f = skFloats[i];
      f.y -= 1.6; f.life -= 0.03;
      if (f.life <= 0) { skFloats.splice(i, 1); continue; }
      sk.save(); sk.globalAlpha = Math.min(1, f.life * 1.9); skText(f.text, f.x, f.y, f.size, f.color); sk.restore(); }
    sk.globalAlpha = 1;
  }
  function skPhoto(url) {
    if (!url) return null;
    if (!skImgs[url]) { var im = new Image(); im.src = url; skImgs[url] = im; }
    var i2 = skImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function skBadge(viewer, x, y, r, ring) {
    var img = viewer ? skPhoto(viewer.photoUrl) : null;
    skCirc(x, y, r + 3.5, ring || '#fde047');
    if (img) { sk.save(); sk.beginPath(); sk.arc(x, y, r, 0, 7); sk.clip(); sk.drawImage(img, x - r, y - r, r * 2, r * 2); sk.restore(); }
    else { skCirc(x, y, r, viewer ? TikLive.colorFor(viewer.name) : '#475569'); skText(viewer ? String(viewer.name).charAt(0).toUpperCase() : '?', x, y + 1, r * 1.15, '#fff'); }
  }
  // Head with hair/face. mood: happy|wow|sad|calm ; hat: none|captain|attendant
  function skHead(x, y, r, seed, mood, t, hat) {
    var h = skHash(seed), skin = SK_SKIN[h % SK_SKIN.length], hair = SK_HAIR[(h >> 3) % SK_HAIR.length];
    skCirc(x - r * 0.95, y + r * 0.08, r * 0.28, skin); skCirc(x + r * 0.95, y + r * 0.08, r * 0.28, skin);
    var hg = sk.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.2, x, y, r * 1.15);
    hg.addColorStop(0, skShade(skin, 1.12)); hg.addColorStop(1, skShade(skin, 0.88));
    sk.fillStyle = hg; sk.beginPath(); sk.arc(x, y, r, 0, 7); sk.fill();
    var style = h % 5; sk.fillStyle = hair;
    if (style === 0) { sk.beginPath(); sk.arc(x, y - r * 0.2, r, Math.PI * 1.02, Math.PI * 1.98); sk.quadraticCurveTo(x, y - r * 1.18, x - r, y - r * 0.2); sk.fill(); }
    else if (style === 1) { skCirc(x, y - r * 1.08, r * 0.45, hair); sk.beginPath(); sk.arc(x, y - r * 0.28, r, Math.PI, Math.PI * 2); sk.fill(); }
    else if (style === 2) { for (var mi = -2; mi <= 2; mi++) skPoly([[x + mi * r * 0.38 - r * 0.24, y - r * 0.82], [x + mi * r * 0.38, y - r * 1.65], [x + mi * r * 0.38 + r * 0.24, y - r * 0.82]], hair); }
    else if (style === 3) { skRR(x - r * 1.14, y - r * 0.9, r * 0.45, r * 2, r * 0.22); sk.fill(); skRR(x + r * 0.69, y - r * 0.9, r * 0.45, r * 2, r * 0.22); sk.fill(); sk.beginPath(); sk.arc(x, y - r * 0.28, r, Math.PI, Math.PI * 2); sk.fill(); }
    else { sk.beginPath(); sk.arc(x, y - r * 0.34, r * 0.97, Math.PI * 1.08, Math.PI * 1.92); sk.fill(); }
    if (hat === 'captain') {
      sk.fillStyle = '#1e3a5f'; sk.beginPath(); sk.arc(x, y - r * 0.42, r * 1.02, Math.PI, Math.PI * 2); sk.fill();
      sk.fillStyle = '#0f172a'; skRR(x - r * 1.05, y - r * 0.52, r * 2.1, r * 0.3, r * 0.14); sk.fill();
      sk.fillStyle = '#fde047'; sk.fillRect(x - r * 1.05, y - r * 0.3, r * 2.1, r * 0.12);
      skCirc(x, y - r * 0.78, r * 0.24, '#fde047'); skText('✈', x, y - r * 0.77, r * 0.42, '#1e3a5f');
      // headset
      sk.strokeStyle = '#0f172a'; sk.lineWidth = r * 0.16;
      sk.beginPath(); sk.arc(x, y - r * 0.1, r * 1.08, Math.PI * 1.05, Math.PI * 1.95); sk.stroke();
      skCirc(x - r * 1.05, y + r * 0.1, r * 0.3, '#0f172a'); skCirc(x + r * 1.05, y + r * 0.1, r * 0.3, '#0f172a');
      skLine(x + r * 1.05, y + r * 0.25, x + r * 0.55, y + r * 0.72, '#0f172a', r * 0.13);
      skCirc(x + r * 0.5, y + r * 0.74, r * 0.16, '#0f172a');
    } else if (hat === 'attendant') {
      sk.fillStyle = '#be123c'; skRR(x - r * 0.95, y - r * 1.02, r * 1.9, r * 0.42, r * 0.2); sk.fill();
      skCirc(x + r * 0.72, y - r * 0.82, r * 0.2, '#fde047');
    }
    var blink = (t * 0.9 + (h % 13) * 0.37) % 3.4 < 0.12;
    [-0.38, 0.38].forEach(function (dx) {
      if (blink || (mood === 'happy' && hat !== 'captain')) skLine(x + dx * r - r * 0.2, y + r * 0.06, x + dx * r + r * 0.2, y + r * 0.06, '#1f2937', Math.max(2, r * 0.11));
      else { skEll(x + dx * r, y + r * 0.03, r * 0.19, r * 0.24, '#fff'); skCirc(x + dx * r, y + r * 0.07, r * 0.12, '#1f2937'); skCirc(x + dx * r + r * 0.05, y, r * 0.05, '#fff'); }
    });
    if (mood === 'wow' || mood === 'sad') {
      skLine(x - r * 0.58, y - r * 0.18, x - r * 0.18, y - r * 0.34, '#1f2937', Math.max(2, r * 0.11));
      skLine(x + r * 0.58, y - r * 0.18, x + r * 0.18, y - r * 0.34, '#1f2937', Math.max(2, r * 0.11));
    }
    skEll(x - r * 0.65, y + r * 0.42, r * 0.22, r * 0.14, 'rgba(244,114,182,.55)');
    skEll(x + r * 0.65, y + r * 0.42, r * 0.22, r * 0.14, 'rgba(244,114,182,.55)');
    sk.strokeStyle = '#7c2d12'; sk.lineWidth = Math.max(2, r * 0.12); sk.lineCap = 'round'; sk.beginPath();
    if (mood === 'wow') { sk.fillStyle = '#7c2d12'; sk.beginPath(); sk.ellipse(x, y + r * 0.52, r * 0.2, r * 0.28, 0, 0, 7); sk.fill(); }
    else if (mood === 'sad') { sk.arc(x, y + r * 0.82, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); sk.stroke(); }
    else { sk.arc(x, y + r * 0.3, r * 0.38, Math.PI * 0.12, Math.PI * 0.88); sk.stroke(); }
  }
  // Seated passenger torso+arms inside a seat. pose: idle|cheer|scared|clap
  function skSeated(x, y, s, seed, mood, pose, t) {
    var h = skHash(seed), outfit = SK_OUTFIT[h % SK_OUTFIT.length], skin = SK_SKIN[h % SK_SKIN.length];
    var bob = Math.sin(t * 3 + (h % 10)) * 2 * s;
    var bounce = pose === 'cheer' ? Math.abs(Math.sin(t * 7 + (h % 7))) * 7 * s : 0;
    y = y + bob - bounce;
    function arm(sx, sy, ex, ey) { skLine(sx, sy, ex, ey, outfit, 11 * s); skCirc(ex, ey, 7 * s, skin); }
    if (pose === 'cheer' || pose === 'scared') {
      var wv = Math.sin(t * 8 + (h % 9)) * 6 * s;
      arm(x - 20 * s, y + 16 * s, x - 38 * s, y - 22 * s + wv); arm(x + 20 * s, y + 16 * s, x + 38 * s, y - 22 * s - wv);
    } else if (pose === 'clap') {
      var cl = Math.abs(Math.sin(t * 9 + (h % 9))) * 9 * s;
      arm(x - 20 * s, y + 16 * s, x - 6 * s - cl, y - 6 * s); arm(x + 20 * s, y + 16 * s, x + 6 * s + cl, y - 6 * s);
    } else { arm(x - 20 * s, y + 16 * s, x - 32 * s, y + 40 * s); arm(x + 20 * s, y + 16 * s, x + 32 * s, y + 40 * s); }
    var tg = sk.createLinearGradient(x, y + 8 * s, x, y + 52 * s);
    tg.addColorStop(0, skShade(outfit, 1.25)); tg.addColorStop(1, skShade(outfit, 0.72));
    sk.fillStyle = tg; skRR(x - 23 * s, y + 8 * s, 46 * s, 46 * s, 13 * s); sk.fill();
    sk.fillStyle = 'rgba(255,255,255,.9)'; sk.fillRect(x - 23 * s, y + 30 * s, 46 * s, 6 * s);
    skCirc(x, y + 20 * s, 6.5 * s, 'rgba(255,255,255,.92)');
    // seatbelt
    skLine(x - 20 * s, y + 14 * s, x + 16 * s, y + 48 * s, 'rgba(15,23,42,.65)', 5 * s);
    skHead(x, y - 16 * s, 24 * s, seed, mood, t);
  }
  function skCloud(x, y, s, alpha) {
    sk.save(); sk.globalAlpha = alpha;
    skEll(x, y, 62 * s, 30 * s, '#fff'); skEll(x - 44 * s, y + 10 * s, 42 * s, 23 * s, '#f0f9ff');
    skEll(x + 46 * s, y + 9 * s, 46 * s, 24 * s, '#fff'); skEll(x + 4 * s, y - 22 * s, 40 * s, 27 * s, '#fff');
    skEll(x, y + 18 * s, 58 * s, 16 * s, 'rgba(186,230,253,.8)');
    sk.restore();
  }
  function skPlanePos(t) {
    var sub = subPhase();
    if (state.phase === 'boarding') return { x: 520, y: 537, rot: 0, gear: true, sub: sub };
    if (state.phase === 'ceremony') return { x: 560, y: 537, rot: state.result && !state.result.landed ? 0.1 : 0, gear: true, sub: sub };
    var p = Math.min(1, state.progress);
    var x = 250 + p * 540;
    var y = 537 - Math.pow(Math.sin(p * Math.PI), 0.7) * 237 + Math.sin(t * 2.4) * 5;
    var rot = sub === 'takeoff' ? -0.16 : sub === 'descent' ? 0.1 : Math.sin(t * 1.8) * 0.02;
    if (Date.now() < state.turbulenceUntil) rot += Math.sin(t * 26) * 0.045;
    return { x: x, y: y, rot: rot, gear: p < 0.1 || p > 0.86, sub: sub };
  }
  function skDrawPlane(t) {
    var pos = skPlanePos(t), boosted = Date.now() < state.thrustBoostUntil;
    var damaged = state.hull < 72, critical = state.hull <= 32;
    // contrails
    if (state.phase === 'flying') {
      for (var ct = 0; ct < 3; ct++) {
        sk.save(); sk.globalAlpha = 0.32 - ct * 0.09;
        skEll(pos.x - 330 - ct * 66, pos.y + 26 + ct * 7, 78, 13 - ct * 3, '#fff'); sk.restore();
      }
      if (Math.random() < 0.6) skSpawn(pos.x - 300, pos.y + 30, 1, ['#ffffff'], 20, 4, 17, -14, 'smoke');
    }
    sk.save(); sk.translate(pos.x, pos.y); sk.rotate(pos.rot);
    skEll(6, 118, 270, 24, 'rgba(4,32,52,.28)');
    // tail fin + rear wing
    var tailG = sk.createLinearGradient(-300, -150, -190, 0);
    tailG.addColorStop(0, '#0284c7'); tailG.addColorStop(1, '#075985');
    sk.fillStyle = tailG;
    sk.beginPath(); sk.moveTo(-252, -38); sk.quadraticCurveTo(-300, -148, -262, -152);
    sk.quadraticCurveTo(-206, -150, -176, -46); sk.closePath(); sk.fill();
    skText('✈', -238, -104, 52, '#fde047');
    skPoly([[-268, 26], [-330, 78], [-292, 84], [-228, 44]], '#0369a1');
    // fuselage
    var fg = sk.createLinearGradient(0, -72, 0, 72);
    fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.42, '#e0f2fe'); fg.addColorStop(0.78, '#bae6fd'); fg.addColorStop(1, '#7dd3fc');
    sk.fillStyle = fg;
    sk.beginPath();
    sk.moveTo(-292, -34);
    sk.quadraticCurveTo(-300, 8, -262, 34);
    sk.lineTo(150, 52);
    sk.quadraticCurveTo(292, 46, 322, 2);
    sk.quadraticCurveTo(330, -34, 252, -52);
    sk.lineTo(-190, -58);
    sk.quadraticCurveTo(-268, -56, -292, -34);
    sk.closePath(); sk.fill();
    sk.strokeStyle = 'rgba(3,105,161,.55)'; sk.lineWidth = 3.5; sk.stroke();
    // belly stripe + cheatline
    sk.save(); sk.beginPath();
    sk.moveTo(-292, -34); sk.quadraticCurveTo(-300, 8, -262, 34); sk.lineTo(150, 52);
    sk.quadraticCurveTo(292, 46, 322, 2); sk.quadraticCurveTo(330, -34, 252, -52);
    sk.lineTo(-190, -58); sk.quadraticCurveTo(-268, -56, -292, -34); sk.closePath(); sk.clip();
    var stripe = sk.createLinearGradient(-300, 0, 330, 0);
    stripe.addColorStop(0, '#0369a1'); stripe.addColorStop(0.6, '#0ea5e9'); stripe.addColorStop(1, '#f59e0b');
    sk.fillStyle = stripe; sk.fillRect(-310, 26, 650, 17);
    sk.fillStyle = 'rgba(255,255,255,.65)'; sk.fillRect(-310, -56, 650, 15);
    if (damaged) { // scorch + dents scale with missing hull
      var scorch = Math.min(1, (100 - state.hull) / 70);
      sk.save(); sk.globalAlpha = 0.25 + scorch * 0.5;
      skEll(-60, 6, 88, 34, '#292524'); skEll(120, 22, 60, 24, '#44403c'); skEll(-190, -8, 52, 22, '#292524');
      sk.restore();
      sk.strokeStyle = 'rgba(41,37,36,.8)'; sk.lineWidth = 3;
      sk.beginPath(); sk.moveTo(58, -30); sk.lineTo(84, -6); sk.lineTo(70, 14); sk.lineTo(98, 34); sk.stroke();
      if (critical) { sk.beginPath(); sk.moveTo(-150, -36); sk.lineTo(-122, -8); sk.lineTo(-140, 18); sk.stroke(); }
    }
    sk.restore();
    // airline name
    sk.font = '900 30px system-ui, sans-serif'; sk.textAlign = 'left'; sk.textBaseline = 'middle';
    sk.fillStyle = '#075985'; sk.fillText('SKY PILOT AIR', -168, -34);
    // cockpit + pilot
    sk.fillStyle = '#0c2d48';
    sk.beginPath(); sk.moveTo(218, -48); sk.quadraticCurveTo(292, -40, 314, -8); sk.lineTo(238, -6);
    sk.quadraticCurveTo(220, -26, 218, -48); sk.closePath(); sk.fill();
    sk.save(); sk.beginPath(); sk.arc(262, -22, 25, 0, 7); sk.clip();
    sk.fillStyle = '#164e63'; sk.fillRect(232, -52, 62, 62);
    skHead(262, -18, 21, 'captain-sky', critical ? 'wow' : 'happy', t, 'captain');
    sk.restore();
    sk.strokeStyle = 'rgba(255,255,255,.85)'; sk.lineWidth = 3;
    sk.beginPath(); sk.arc(262, -22, 25, 0, 7); sk.stroke();
    skLine(238, -44, 240, -8, 'rgba(255,255,255,.5)', 4);
    // passenger windows with faces
    for (var wi = 0; wi < 9; wi++) {
      var wx = -196 + wi * 46, wy = -8;
      sk.fillStyle = '#0c2d48'; skRR(wx - 17, wy - 20, 34, 40, 15); sk.fill();
      var pax = state.passengers[wi];
      if (pax) {
        sk.save(); skRR(wx - 15, wy - 18, 30, 36, 13); sk.clip();
        sk.fillStyle = '#fef3c7'; sk.fillRect(wx - 15, wy - 18, 30, 36);
        var mood = Date.now() < skMoodUntil && skMood === 'scared' ? 'wow' : 'happy';
        skHead(wx, wy + 2, 14.5, pax.name, mood, t + wi);
        sk.restore();
      } else {
        sk.fillStyle = 'rgba(186,230,253,.85)'; skRR(wx - 13, wy - 16, 26, 32, 12); sk.fill();
        skLine(wx - 8, wy + 10, wx + 9, wy - 12, 'rgba(255,255,255,.9)', 5);
      }
      sk.strokeStyle = 'rgba(255,255,255,.9)'; sk.lineWidth = 2.5; skRR(wx - 17, wy - 20, 34, 40, 15); sk.stroke();
    }
    // doors
    [-232, 196].forEach(function (dx) {
      sk.strokeStyle = 'rgba(3,105,161,.7)'; sk.lineWidth = 3; skRR(dx - 17, -34, 34, 74, 14); sk.stroke();
      skCirc(dx + 9, 2, 3.5, '#075985');
    });
    // wing + engine
    var wingG = sk.createLinearGradient(0, 20, 0, 150);
    wingG.addColorStop(0, '#0ea5e9'); wingG.addColorStop(1, '#075985');
    sk.fillStyle = wingG;
    sk.beginPath(); sk.moveTo(-24, 30); sk.lineTo(96, 34); sk.quadraticCurveTo(58, 118, -6, 146);
    sk.quadraticCurveTo(-52, 96, -24, 30); sk.closePath(); sk.fill();
    sk.strokeStyle = 'rgba(255,255,255,.65)'; sk.lineWidth = 3; sk.stroke();
    skPoly([[-6, 146], [22, 112], [44, 128], [16, 152]], '#f59e0b'); // winglet tip
    skPoly([[-30, 44], [16, 48], [8, 78], [-38, 74]], '#075985'); // engine strut
    // engine nacelle
    var eg = sk.createLinearGradient(0, 62, 0, 122);
    eg.addColorStop(0, '#f8fafc'); eg.addColorStop(0.55, '#cbd5e1'); eg.addColorStop(1, '#64748b');
    sk.fillStyle = eg; skRR(-66, 64, 118, 56, 27); sk.fill();
    sk.strokeStyle = 'rgba(3,105,161,.6)'; sk.lineWidth = 3; skRR(-66, 64, 118, 56, 27); sk.stroke();
    skEll(48, 92, 15, 25, '#0f172a'); skEll(48, 92, 8, 15, '#334155');
    for (var fan = 0; fan < 6; fan++) {
      var fa = t * (state.phase === 'flying' ? 22 : 3) + fan * Math.PI / 3;
      skLine(48, 92, 48 + Math.cos(fa) * 7, 92 + Math.sin(fa) * 14, '#e2e8f0', 3);
    }
    sk.fillStyle = '#0284c7'; sk.fillRect(-66, 84, 104, 10);
    if (boosted && state.phase === 'flying') {
      var fl2 = 46 + Math.sin(t * 30) * 14;
      skPoly([[-66, 76], [-66 - fl2, 92], [-66, 108]], '#f97316');
      skPoly([[-66, 84], [-66 - fl2 * 0.62, 92], [-66, 100]], '#fde047');
    }
    // landing gear
    if (pos.gear) {
      [[196, 52], [-30, 108], [-96, 44]].forEach(function (g) {
        skLine(g[0], g[1], g[0], g[1] + 44, '#475569', 9);
        skCirc(g[0], g[1] + 52, 17, '#1f2937'); skCirc(g[0], g[1] + 52, 8, '#cbd5e1');
      });
    }
    // nav lights
    if (Math.sin(t * 4.4) > 0.2) { skCirc(-292, -40, 7, '#ef4444'); skCirc(322, 0, 6, '#22c55e'); }
    sk.restore();
    // smoke / sparks / repair sparkles in world space
    if ((damaged || Date.now() < state.turbulenceUntil) && state.phase === 'flying' && Math.random() < 0.45) {
      skSpawn(pos.x - 40, pos.y + 66, 1, ['#57534e', '#78716c', '#292524'], 50, 26, 19, -46, 'smoke');
      if (critical && Math.random() < 0.5) skSpawn(pos.x - 20, pos.y + 60, 3, ['#fde047', '#fb923c'], 240, 120, 9, 200);
    }
    if (Date.now() < skMoodUntil && skMood === 'repair' && Math.random() < 0.8) {
      skSpawn(pos.x + (Math.random() - 0.5) * 420, pos.y + (Math.random() - 0.5) * 90, 2, ['#86efac', '#fde047', '#fff'], 60, 70, 14, -30);
    }
    return pos;
  }
  function skAirport(x, code, t, flip) {
    // terminal + control tower
    sk.fillStyle = 'rgba(4,32,52,.30)'; skEll(x + 90, 612, 150, 16, 'rgba(4,32,52,.30)');
    var tg = sk.createLinearGradient(0, 470, 0, 610);
    tg.addColorStop(0, '#e2e8f0'); tg.addColorStop(1, '#94a3b8');
    sk.fillStyle = tg; skRR(x, 512, 196, 98, 12); sk.fill();
    sk.fillStyle = '#0369a1'; skRR(x - 8, 496, 212, 26, 12); sk.fill();
    for (var wnd = 0; wnd < 5; wnd++) { sk.fillStyle = '#164e63'; skRR(x + 14 + wnd * 37, 536, 27, 34, 6); sk.fill(); sk.fillStyle = 'rgba(186,230,253,.9)'; sk.fillRect(x + 17 + wnd * 37, 539, 21, 12); }
    sk.fillStyle = '#0c2d48'; skRR(x + 78, 572, 42, 38, 6); sk.fill();
    skText(code, x + 98, 482, 34, '#fff');
    // tower
    var tx = x + (flip ? -52 : 218);
    sk.fillStyle = '#cbd5e1'; skPoly([[tx - 15, 610], [tx - 9, 492], [tx + 9, 492], [tx + 15, 610]], '#cbd5e1');
    sk.fillStyle = '#164e63'; skRR(tx - 32, 452, 64, 44, 10); sk.fill();
    sk.fillStyle = 'rgba(186,230,253,.95)'; skRR(tx - 26, 459, 52, 22, 7); sk.fill();
    skHead(tx, 472, 10, 'tower-' + code, 'calm', t);
    sk.fillStyle = '#0369a1'; skRR(tx - 36, 442, 72, 14, 7); sk.fill();
    skLine(tx, 442, tx, 412, '#334155', 4);
    if (Math.sin(t * 3.6) > 0) skCirc(tx, 408, 6, '#ef4444');
    // windsock
    var wx2 = x + (flip ? 226 : -34);
    skLine(wx2, 610, wx2, 548, '#475569', 5);
    var sway = Math.sin(t * 3.2) * 6;
    skPoly([[wx2, 548], [wx2 + (flip ? -44 : 44), 556 + sway], [wx2, 568]], '#f97316');
    skPoly([[wx2 + (flip ? -15 : 15), 551], [wx2 + (flip ? -30 : 30), 554 + sway * 0.7], [wx2 + (flip ? -15 : 15), 564]], '#fff');
  }
  function skDetect(pos) {
    var snap = { hull: Math.round(state.hull), pax: state.passengers.length, phase: state.phase,
      shares: state.totalShares, boost: state.thrustBoostUntil, likes: state.totalLikes,
      standby: state.standby.length };
    if (!skPrev) { skPrev = snap; return; }
    var dh = snap.hull - skPrev.hull;
    if (dh < 0) {
      skMood = 'scared'; skMoodUntil = Date.now() + 2200; skShake = Math.max(skShake, 11);
      skSpawn(pos.x, pos.y + 40, 30, ['#fde047', '#fb923c', '#ef4444', '#fff'], 460, 320, 15, 300);
      skSpawn(pos.x - 40, pos.y + 66, 8, ['#57534e', '#78716c'], 140, 80, 20, -50, 'smoke');
      skFloat(pos.x, pos.y - 150, '💥 ' + dh + '% HULL!', '#fca5a5', 46);
    } else if (dh > 0) {
      skMood = 'repair'; skMoodUntil = Date.now() + 2400;
      skSpawn(pos.x, pos.y, 34, ['#86efac', '#fde047', '#fff', '#7dd3fc'], 520, 340, 15, 200);
      skRings.push({ x: pos.x, y: pos.y + 60, r: 40, life: 1, c: '#4ade80' });
      skFloat(pos.x, pos.y - 150, '🔧 +' + dh + '% HULL!', '#86efac', 46);
    }
    if (snap.pax > skPrev.pax) {
      var newest = state.passengers[state.passengers.length - 1];
      if (newest && newest.name !== skLastPax && !newest.bot) {
        skLastPax = newest.name;
        if (state.phase === 'boarding') skFloat(SW / 2, 588, '💺 ' + String(newest.name).slice(0, 16) + ' BOARDS!', '#fde047', 36);
        skSpawn(SW / 2, 680, 20, ['#fde047', '#7dd3fc', '#fff'], 420, 240, 14, 220);
      }
    }
    if (snap.boost !== skPrev.boost && snap.boost > Date.now()) {
      skFloat(pos.x - 120, pos.y - 130, '🔥 +THRUST!', '#fdba74', 42);
      skSpawn(pos.x - 320, pos.y + 80, 24, ['#f97316', '#fde047', '#fff'], 200, 160, 15, 60);
    }
    if (snap.shares > skPrev.shares) {
      skMood = 'clap'; skMoodUntil = Date.now() + 2600;
      skFloat(SW / 2, 640, '👏 CABIN APPLAUSE!', '#fff', 42);
      skSpawn(SW / 2, 700, 30, ['#f472b6', '#fde047', '#7dd3fc', '#86efac'], 560, 320, 15, 220);
    }
    if (snap.phase !== skPrev.phase) {
      if (snap.phase === 'flying') { skFloat(SW / 2, 212, '🛫 TAKEOFF!', '#fde047', 56); skMood = 'cheer'; skMoodUntil = Date.now() + 2600; }
      if (snap.phase === 'ceremony') {
        var landed = state.result && state.result.landed;
        skMood = landed ? 'cheer' : 'scared'; skMoodUntil = Date.now() + 4200;
        if (landed) for (var cf = 0; cf < 3; cf++) skSpawn(180 + cf * 336, 220, 42, ['#fde047', '#38bdf8', '#f87171', '#86efac', '#f472b6', '#fff'], 460, 380, 16, 230);
        else skShake = Math.max(skShake, 14);
      }
      if (snap.phase === 'boarding') skFloat(SW / 2, 300, '🪑 NOW BOARDING!', '#fff', 52);
    }
    skPrev = snap;
  }
  function skCabin(t) {
    // cabin wall
    var cg = sk.createLinearGradient(0, 620, 0, SH);
    cg.addColorStop(0, '#1e3a5f'); cg.addColorStop(1, '#0b1e3a');
    sk.fillStyle = cg; sk.fillRect(0, 620, SW, SH - 620);
    sk.fillStyle = '#38bdf8'; sk.fillRect(0, 620, SW, 5);
    // overhead bins + reading lights
    for (var bin = 0; bin < 6; bin++) {
      sk.fillStyle = 'rgba(226,232,240,.16)'; skRR(28 + bin * 166, 628, 150, 26, 12); sk.fill();
      sk.strokeStyle = 'rgba(125,211,252,.5)'; sk.lineWidth = 2; skRR(28 + bin * 166, 628, 150, 26, 12); sk.stroke();
      skCirc(103 + bin * 166, 641, 5, Math.sin(t * 2 + bin) > -0.4 ? '#fde047' : '#78716c');
    }
    skText('💺 CABIN', 96, 672, 30, '#bae6fd', 'left');
    if (state.standby.length) skText('🧍 standby: ' + state.standby.map(function (p) { return p.name; }).join(', ').slice(0, 42), 300, 672, 23, '#fde68a', 'left');
    // flight attendant with cart, right of title row
    skSeated(952, 644, 0.68, 'attendant-sky', 'happy', 'clap', t);
    sk.fillStyle = '#be123c'; skRR(934, 634, 44, 11, 6); sk.fill();
    sk.fillStyle = '#94a3b8'; skRR(886, 656, 42, 30, 7); sk.fill();
    skCirc(896, 692, 6, '#1f2937'); skCirc(918, 692, 6, '#1f2937');
    skText('🥤', 907, 670, 22, '#fff');
    var moodActive = Date.now() < skMoodUntil;
    var pose = moodActive ? (skMood === 'scared' ? 'scared' : skMood === 'clap' ? 'clap' : 'cheer') : 'idle';
    var mood = moodActive && skMood === 'scared' ? 'wow' : 'happy';
    // 8 x 3 seats
    for (var i = 0; i < SETTINGS.capacity; i++) {
      var col = i % 8, row = Math.floor(i / 8);
      var sx = 30 + col * 123, sy = 690 + row * 66;
      var p = state.passengers[i];
      // seat shell
      var sg2 = sk.createLinearGradient(sx, sy, sx, sy + 78);
      sg2.addColorStop(0, p ? '#155e86' : 'rgba(51,74,110,.85)'); sg2.addColorStop(1, p ? '#0c3a5c' : 'rgba(30,48,80,.85)');
      sk.fillStyle = sg2; skRR(sx, sy, 112, 62, 14); sk.fill();
      sk.strokeStyle = p ? '#38bdf8' : 'rgba(125,211,252,.4)'; sk.lineWidth = p ? 3.5 : 2.5;
      skRR(sx, sy, 112, 62, 14); sk.stroke();
      sk.fillStyle = p ? '#0ea5e9' : 'rgba(125,211,252,.25)';
      skRR(sx + 8, sy + 5, 96, 13, 7); sk.fill(); // headrest
      if (p) {
        skSeated(sx + 56, sy + 25, 0.57, p.name, mood, pose, t + i * 0.55);
        skBadge(p, sx + 92, sy + 16, 13, '#fde047');
        sk.font = '800 18px system-ui, sans-serif'; sk.textAlign = 'center'; sk.textBaseline = 'middle';
        var nm = String(p.name); if (sk.measureText(nm).width > 104) nm = nm.slice(0, 11) + '…';
        sk.fillStyle = 'rgba(4,32,52,.85)'; skRR(sx + 6, sy + 44, 100, 17, 8); sk.fill();
        sk.fillStyle = '#fff'; sk.fillText(nm, sx + 56, sy + 53);
      } else {
        skText('💺', sx + 56, sy + 27, 27, 'rgba(255,255,255,.75)');
        skText('BOARD', sx + 56, sy + 50, 18, 'rgba(186,230,253,.75)');
      }
    }
  }
  function skDraw(t) {
    var pos0 = skPlanePos(t);
    skDetect(pos0);
    sk.save();
    if (skShake > 0.3) { sk.translate((Math.random() - 0.5) * skShake, (Math.random() - 0.5) * skShake); skShake *= 0.88; }
    var sub = subPhase();
    var sunset = sub === 'descent' || state.phase === 'ceremony';
    var dawn = state.phase === 'boarding';
    var sky = sk.createLinearGradient(0, 0, 0, 620);
    if (sunset) { sky.addColorStop(0, '#312e81'); sky.addColorStop(0.45, '#9a3412'); sky.addColorStop(0.78, '#f59e0b'); sky.addColorStop(1, '#fde68a'); }
    else if (dawn) { sky.addColorStop(0, '#155e86'); sky.addColorStop(0.5, '#38bdf8'); sky.addColorStop(0.85, '#bae6fd'); sky.addColorStop(1, '#fef3c7'); }
    else { sky.addColorStop(0, '#0284c7'); sky.addColorStop(0.5, '#38bdf8'); sky.addColorStop(0.85, '#bae6fd'); sky.addColorStop(1, '#e0f2fe'); }
    sk.fillStyle = sky; sk.fillRect(-20, -20, SW + 40, 642);
    if (sunset) skStars.forEach(function (s) { sk.save(); sk.globalAlpha = 0.3 + 0.45 * Math.abs(Math.sin(t * 1.6 + s.ph)); skCirc(s.x, s.y, s.r, '#fff'); sk.restore(); });
    // sun
    var sunX = sunset ? 820 : 948, sunY = sunset ? 470 : 112;
    skCirc(sunX, sunY, 86, 'rgba(253,224,71,.30)'); skCirc(sunX, sunY, 58, 'rgba(253,224,71,.45)');
    var sung = sk.createRadialGradient(sunX - 14, sunY - 16, 8, sunX, sunY, 46);
    sung.addColorStop(0, '#fff7cc'); sung.addColorStop(1, '#f59e0b');
    sk.fillStyle = sung; sk.beginPath(); sk.arc(sunX, sunY, 44, 0, 7); sk.fill();
    skCirc(sunX - 14, sunY - 6, 4.5, '#92400e'); skCirc(sunX + 14, sunY - 6, 4.5, '#92400e');
    sk.strokeStyle = '#92400e'; sk.lineWidth = 4; sk.lineCap = 'round';
    sk.beginPath(); sk.arc(sunX, sunY + 6, 17, Math.PI * 0.15, Math.PI * 0.85); sk.stroke();
    // back clouds + balloon + birds
    skClouds.forEach(function (c) { if (!c.front) skCloud(((c.x + t * c.v) % 1240) - 110, c.y, c.s, 0.7); });
    var bx = 112 + Math.sin(t * 0.24) * 34, by = 262 + Math.sin(t * 0.8) * 13;
    skEll(bx, by, 42, 50, '#e11d48'); skEll(bx, by, 24, 50, '#f8fafc'); skEll(bx, by, 10, 50, '#2563eb');
    skLine(bx - 18, by + 42, bx - 13, by + 68, '#78350f', 3); skLine(bx + 18, by + 42, bx + 13, by + 68, '#78350f', 3);
    sk.fillStyle = '#92400e'; skRR(bx - 17, by + 66, 34, 26, 5); sk.fill();
    skHead(bx, by + 58, 11, 'balloon-pilot', 'happy', t);
    skBirds.forEach(function (b) {
      var bxx = ((b.x + t * b.v) % 1180) - 70, flap = Math.sin(t * 9 + b.ph) * 7;
      sk.strokeStyle = 'rgba(12,45,72,.8)'; sk.lineWidth = 3.5; sk.lineCap = 'round';
      sk.beginPath(); sk.moveTo(bxx - 15, b.y + flap); sk.quadraticCurveTo(bxx, b.y - 7, bxx + 2, b.y);
      sk.quadraticCurveTo(bxx + 6, b.y - 7, bxx + 19, b.y + flap); sk.stroke();
    });
    // route arc + pins
    var r = route(), fromCode = r.from.split(' ')[0], toCode = r.to.split(' ')[0];
    sk.strokeStyle = 'rgba(255,255,255,.85)'; sk.lineWidth = 4; sk.setLineDash([3, 13]); sk.lineCap = 'round';
    sk.beginPath(); sk.moveTo(126, 190); sk.quadraticCurveTo(SW / 2, 84, SW - 126, 190); sk.stroke(); sk.setLineDash([]);
    var pp = Math.min(1, state.progress);
    var arcX = (1 - pp) * (1 - pp) * 126 + 2 * (1 - pp) * pp * (SW / 2) + pp * pp * (SW - 126);
    var arcY = (1 - pp) * (1 - pp) * 190 + 2 * (1 - pp) * pp * 84 + pp * pp * 190;
    [[126, fromCode, '#0369a1'], [SW - 126, toCode, '#b45309']].forEach(function (pin) {
      skCirc(pin[0], 190, 27, pin[2]); skCirc(pin[0], 190, 21, '#fff');
      skText(pin[1], pin[0], 191, 19, pin[2]);
      skPoly([[pin[0] - 11, 210], [pin[0] + 11, 210], [pin[0], 234]], pin[2]);
    });
    sk.save(); sk.translate(arcX, arcY); sk.rotate(0.5 - pp);
    skText('✈️', 0, 0, 40, '#fff'); sk.restore();
    skText(r.from + '  →  ' + r.to, SW / 2, 128, 27, '#fff');
    // distant mountains + city
    skPoly([[-20, 620], [90, 452], [190, 560], [300, 428], [420, 580], [540, 470], [660, 590], [790, 442], [910, 566], [1052, 470], [1052, 620]], sunset ? 'rgba(76,29,60,.55)' : 'rgba(3,105,161,.38)');
    skPoly([[300, 428], [272, 468], [300, 458], [328, 470]], 'rgba(255,255,255,.85)');
    skPoly([[790, 442], [764, 480], [790, 470], [816, 482]], 'rgba(255,255,255,.85)');
    for (var bld = 0; bld < 18; bld++) {
      var bw = 34 + (bld * 37) % 30, bh = 44 + (bld * 53) % 86, bxx2 = bld * 60 - 8;
      sk.fillStyle = sunset ? 'rgba(49,24,60,.75)' : 'rgba(12,74,110,.55)';
      sk.fillRect(bxx2, 620 - bh, bw, bh);
      sk.fillStyle = sunset ? 'rgba(253,224,71,.9)' : 'rgba(224,242,254,.75)';
      for (var win = 0; win < 4; win++) if ((bld + win) % 2 === 0) sk.fillRect(bxx2 + 6 + (win % 2) * 16, 620 - bh + 10 + Math.floor(win / 2) * 22, 8, 11);
    }
    // ground + runway
    var gr = sk.createLinearGradient(0, 600, 0, 620);
    gr.addColorStop(0, '#65a30d'); gr.addColorStop(1, '#3f6212');
    sk.fillStyle = gr; sk.fillRect(-20, 598, SW + 40, 24);
    skAirport(36, fromCode, t, false);
    skAirport(SW - 232, toCode, t, true);
    // trees
    for (var tr = 0; tr < 7; tr++) {
      var trx = 300 + tr * 68 + (tr % 2) * 18;
      if (trx > 430 && trx < 640) continue;
      skLine(trx, 612, trx, 584, '#78350f', 7);
      skCirc(trx, 568, 24, '#15803d'); skCirc(trx - 17, 582, 17, '#16a34a'); skCirc(trx + 17, 582, 17, '#166534');
      skCirc(trx - 8, 560, 4, '#ef4444'); skCirc(trx + 10, 574, 4, '#ef4444');
    }
    // runway strip
    sk.fillStyle = '#3f3f46'; sk.fillRect(-20, 606, SW + 40, 16);
    for (var dash = 0; dash < 14; dash++) { sk.fillStyle = '#f8fafc'; sk.fillRect(24 + dash * 76, 612, 42, 5); }
    for (var rl = 0; rl < 12; rl++) skCirc(44 + rl * 88, 604, 4.5, Math.sin(t * 5 + rl) > 0 ? '#fde047' : '#a16207');
    // boarding extras: jet bridge, luggage cart, queue
    if (state.phase === 'boarding') {
      sk.fillStyle = '#cbd5e1'; skRR(196, 430, 150, 42, 10); sk.fill();
      sk.strokeStyle = 'rgba(3,105,161,.6)'; sk.lineWidth = 3; skRR(196, 430, 150, 42, 10); sk.stroke();
      for (var jb = 0; jb < 4; jb++) { sk.fillStyle = '#164e63'; skRR(212 + jb * 34, 442, 22, 18, 5); sk.fill(); }
      skLine(300, 472, 300, 606, '#475569', 10); skCirc(300, 612, 13, '#1f2937');
      // luggage cart
      sk.fillStyle = '#0369a1'; skRR(700, 556, 104, 40, 9); sk.fill();
      skCirc(722, 604, 13, '#1f2937'); skCirc(784, 604, 13, '#1f2937');
      [['#e11d48', 712], ['#f59e0b', 742], ['#2563eb', 770]].forEach(function (bag, bi2) {
        sk.fillStyle = bag[0]; skRR(bag[1], 522 - (bi2 % 2) * 8, 30, 38, 7); sk.fill();
        sk.strokeStyle = 'rgba(255,255,255,.8)'; sk.lineWidth = 3; skRR(bag[1] + 8, 512 - (bi2 % 2) * 8, 14, 12, 5); sk.stroke();
      });
      skSeated(856, 548, 0.72, 'ground-crew', 'happy', 'wave', t);
      sk.fillStyle = '#f97316'; skRR(832, 548, 48, 12, 6); sk.fill();
      // cones
      [380, 660, 920].forEach(function (cx2) {
        skPoly([[cx2 - 15, 610], [cx2, 572], [cx2 + 15, 610]], '#f97316');
        sk.fillStyle = '#fff'; sk.fillRect(cx2 - 9, 592, 18, 8);
      });
    }
    var pos = skDrawPlane(t);
    // front clouds sweep past
    skClouds.forEach(function (c) { if (c.front) skCloud(((c.x + t * c.v * 2.2) % 1320) - 150, c.y + 215, c.s * 1.05, 0.36); });
    // hull warning vignette
    if (state.hull <= 32 && state.phase === 'flying') {
      sk.save(); sk.globalAlpha = 0.16 + 0.1 * Math.sin(t * 6);
      var vg2 = sk.createRadialGradient(SW / 2, 320, 260, SW / 2, 320, 720);
      vg2.addColorStop(0, 'rgba(220,38,38,0)'); vg2.addColorStop(1, 'rgba(220,38,38,1)');
      sk.fillStyle = vg2; sk.fillRect(0, 0, SW, 620); sk.restore();
      skText('🚨 HULL CRITICAL — REPAIR!', SW / 2, 222, 40, '#fecaca');
    }
    if (state.phase === 'ceremony' && state.result && state.result.landed && Math.random() < 0.3) {
      skSpawn(Math.random() * SW, 130, 3, ['#fde047', '#38bdf8', '#f87171', '#86efac', '#f472b6'], 160, 60, 15, 210);
    }
    skCabin(t);
    skDrawParts(); skDrawFloats();
    sk.restore();
  }
  function skLoop() { skDraw((Date.now() - skT0) / 1000); requestAnimationFrame(skLoop); }
  requestAnimationFrame(skLoop);
})();

/* ===== PASS 2 presentation layer (2026-12-05) =====
   Presentation only: reads window.__tiklive.state() + TikLive events.
   Never mutates game state, scoring, persistence or event mapping.
   Juice: anticipation squash -> pop, gravity particles, floating text,
   shake + hit-stop ring on big moments, combo chain w/ decay, count-up
   hero counter, rank-flip animation, tension callouts, phase-aware
   action prompt, attract teaching, end recap, synth SFX tiers + mute,
   reaction face (mood / look-at / blink / idle variety), 2-layer
   parallax ambient motes. */
(function () {
  'use strict';
  var CFG = {"scene": "sp-scene", "a": "#38bdf8", "b": "#fde047", "bg": "linear-gradient(180deg,rgba(8,47,73,.94),rgba(12,26,46,.94))", "skin": "#fcd9b8", "accessory": "pilot", "particle": "cloud", "ambient": "cloud", "drift": 1, "cols": ["#fff", "#bae6fd", "#fde047", "#fb923c"], "scale": [523, 784, 1047], "comboName": "CABIN BUZZ", "leadText": "HULL WARNING!", "endPhases": ["ceremony"], "giftText": ["{name} bumps the controls! -HULL", "{name}: MECHANIC REPAIR +HULL", "{name}: EMERGENCY REPAIR!"], "welcome": "{name} boards!", "commentFloat": null, "teach": ["\ud83d\udcac Type <b>BOARD</b> to take a seat", "\ud83c\udf81 Medium/large gifts <b>repair the hull</b>", "\u26a0\ufe0f Small gifts bump the controls \u2014 hull damage!"]};
  var scene = document.getElementById(CFG.scene);
  if (!scene || !window.TikLive) return;
  scene.style.setProperty('--p2a', CFG.a);
  scene.style.setProperty('--p2b', CFG.b);
  scene.style.setProperty('--p2bg', CFG.bg);
  function mk(tag, cls, html) { var d = document.createElement(tag); d.className = cls; if (html) d.innerHTML = html; scene.appendChild(d); return d; }
  var fx = mk('canvas', 'p2-fx'); var fxX = fx.getContext('2d');
  var flash = mk('div', 'p2-flash');
  var hero = mk('div', 'p2-hero',
    '<canvas class="p2-face" width="176" height="176"></canvas>' +
    '<div><div class="p2-kicker"></div><div class="p2-big"></div><div class="p2-sub"></div></div>' +
    '<div class="p2-delta"></div>');
  var faceC = hero.querySelector('.p2-face'), faceX = faceC.getContext('2d');
  var elK = hero.querySelector('.p2-kicker'), elBig = hero.querySelector('.p2-big'),
      elSub = hero.querySelector('.p2-sub'), elDelta = hero.querySelector('.p2-delta');
  if (CFG.heroTop != null) hero.style.top = CFG.heroTop + 'px';
  if (CFG.heroLeft) hero.style.left = CFG.heroLeft;
  var callout = mk('div', 'p2-callout');
  var comboEl = mk('div', 'p2-combo', '<div class="p2-combo-label"></div><div class="p2-combo-track"><div class="p2-combo-fill"></div></div>');
  var comboLabel = comboEl.querySelector('.p2-combo-label'), comboFill = comboEl.querySelector('.p2-combo-fill');
  var recap = mk('div', 'p2-recap'); recap.style.display = 'none';
  var prompt = mk('div', 'p2-prompt');
  var mute = mk('button', 'p2-mute'); mute.type = 'button'; mute.title = 'Toggle sound';
  function paintMute() { mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  mute.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
  paintMute();

  var W = 1032, H = 1000;
  function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 1000; fx.width = W; fx.height = H; }
  sizeFx(); window.addEventListener('resize', sizeFx);

  var parts = [], floats = [], motes = [];
  for (var i = 0; i < 22; i++) motes.push({ x: Math.random(), y: Math.random(), layer: i % 2, s: 0.5 + Math.random(), ph: Math.random() * 6.28 });
  var mood = 'idle', moodUntil = 0, lookX = 0, lookTarget = 0, popT = -9, shake = 0;
  var lastEventAt = Date.now(), combo = 0, comboUntil = 0, comboBest = 0;
  var calloutUntil = 0, lastCallout = '', lastCalloutAt = 0, lastTensionSfx = 0;
  var dispNum = null, targetNum = null, lastRankKey = null, lastPhase = null, prev = null, attractIdx = 0, attractAt = 0;
  var COLS = CFG.cols;
  function now() { return Date.now(); }
  function state() { try { return window.__tiklive.state() || {}; } catch (e) { return {}; } }
  function sfx(tier) {
    var s = CFG.scale;
    if (tier === 1) TikLive.audio.beep(s[0], 90);
    else if (tier === 2) { TikLive.audio.beep(s[0], 100); setTimeout(function () { TikLive.audio.beep(s[1], 130); }, 80); }
    else if (tier === 3) { TikLive.audio.thud(); [0, 1, 2].forEach(function (k) { setTimeout(function () { TikLive.audio.beep(s[k], 170); }, k * 95); }); }
  }
  function setMood(m, ms) { mood = m; moodUntil = now() + (ms || 1800); }
  function burst(x, y, n, power) {
    for (var k = 0; k < n; k++) {
      var ang = Math.random() * 6.283, sp = (0.25 + Math.random() * 0.75) * (power || 7);
      parts.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3.2,
        r: Math.random() * 6.28, vr: (Math.random() - .5) * .35, life: 1,
        decay: 0.008 + Math.random() * 0.012, size: 5 + Math.random() * 11,
        col: COLS[(Math.random() * COLS.length) | 0] });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function floatText(text, x, y, size, col) {
    size = size || 44;
    fxX.font = '900 ' + size + 'px system-ui, sans-serif';
    var tw = fxX.measureText(text).width;
    if (tw > W * 0.9) size = Math.max(26, Math.floor(size * W * 0.9 / tw));
    y = (y == null ? H * 0.42 : y) - (floats.length % 3) * 56;
    floats.push({ text: text, x: x == null ? W / 2 : x, y: y,
      vy: -3.1, life: 1, size: size, col: col || '#fff', t0: now() });
    if (floats.length > 3) floats.shift();
  }
  function showCallout(text, moodName) {
    if (!text || (text === lastCallout && now() - lastCalloutAt < 9000)) return;
    lastCallout = text; lastCalloutAt = now(); calloutUntil = now() + 2600;
    callout.textContent = text; callout.classList.add('p2-show');
    if (moodName) setMood(moodName, 2200);
    if (now() - lastTensionSfx > 6000) { lastTensionSfx = now(); TikLive.audio.beep(CFG.scale[0] / 2, 160); }
  }
  function bigMoment(power) {
    shake = Math.max(shake, power || 10); popT = now();
    flash.classList.remove('p2-go'); void flash.offsetWidth; flash.classList.add('p2-go');
    var ring = mk('div', 'p2-ring'); setTimeout(function () { ring.remove(); }, 700);
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  function rain(n) { for (var k = 0; k < n; k++) parts.push({ x: Math.random() * W, y: -30 - Math.random() * 260,
    vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.4, r: Math.random() * 6.28,
    vr: (Math.random() - .5) * .3, life: 1, decay: 0.0035, size: 6 + Math.random() * 10,
    col: COLS[(Math.random() * COLS.length) | 0] }); }

  /* ---- reaction face: mood, look-at, blink, idle variety, accessory ---- */
  function drawFace(t) {
    var x = faceX, S = 176, cx = S / 2, idleFor = now() - lastEventAt;
    var sincePop = (now() - popT) / 1000;
    var sq = sincePop < 0.45 ? 1 + Math.sin(sincePop / 0.45 * Math.PI) * 0.14 : 1;
    var bob = Math.sin(t * 2.1) * 3 + (mood === 'happy' ? Math.abs(Math.sin(t * 7)) * -7 : 0);
    lookX += (lookTarget - lookX) * 0.12;
    if (idleFor > 6000 && mood === 'idle') lookTarget = Math.sin(t * 0.55) * 0.85;
    x.clearRect(0, 0, S, S); x.save(); x.translate(cx, cx + bob); x.scale((2 - sq) * 0.84, sq * 0.84);
    x.fillStyle = CFG.a; x.beginPath(); x.ellipse(0, 86, 52, 30, 0, 0, 6.29); x.fill();
    x.fillStyle = CFG.skin; x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 58, 0, 6.29); x.fill(); x.stroke();
    x.fillStyle = 'rgba(244,114,182,.5)';
    [-36, 36].forEach(function (dx) { x.beginPath(); x.ellipse(dx, 20, 11, 7, 0, 0, 6.29); x.fill(); });
    var blink = (t % 3.7) < 0.12 && mood !== 'shock';
    var ex = lookX * 9, ey = mood === 'think' ? -3 : mood === 'scared' ? -5 : 0;
    [-22, 22].forEach(function (dx) {
      if (mood === 'happy' && !blink) {
        x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
        x.beginPath(); x.arc(dx, -4, 11, Math.PI * 1.12, Math.PI * 1.88); x.stroke(); return;
      }
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(dx, -8, 13, blink ? 2.5 : 15, 0, 0, 6.29); x.fill();
      if (!blink) { x.fillStyle = '#1f2937'; x.beginPath();
        x.arc(dx + ex, -8 + ey, mood === 'shock' || mood === 'scared' ? 4.5 : 6.5, 0, 6.29); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(dx + ex + 2.4, -11 + ey, 2.2, 0, 6.29); x.fill(); }
    });
    x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
    var browY = mood === 'shock' || mood === 'scared' ? -38 : mood === 'determined' ? -26 : -32;
    var tilt = mood === 'determined' ? 4 : mood === 'scared' ? -6 : 0;
    x.beginPath(); x.moveTo(-34, browY - tilt); x.lineTo(-11, browY + tilt); x.stroke();
    x.beginPath(); x.moveTo(34, browY - tilt); x.lineTo(11, browY + tilt); x.stroke();
    var yawn = mood === 'idle' && idleFor > 9000 && (t % 7) < 1.1;
    x.strokeStyle = '#7c2d12'; x.fillStyle = '#7c2d12'; x.lineWidth = 6;
    if (yawn || mood === 'shock' || mood === 'scared') {
      x.beginPath(); x.ellipse(0, 30, yawn ? 13 : 11, yawn ? 17 : 15, 0, 0, 6.29); x.fill();
    } else if (mood === 'happy') {
      x.beginPath(); x.arc(0, 16, 24, 0.15 * Math.PI, 0.85 * Math.PI); x.fill();
      x.fillStyle = '#fff'; x.fillRect(-19, 17, 38, 8);
    } else if (mood === 'determined') {
      x.beginPath(); x.moveTo(-16, 32); x.lineTo(16, 32); x.stroke();
    } else if (mood === 'think') {
      x.beginPath(); x.arc(8, 34, 9, 0, 6.29); x.stroke();
    } else {
      x.beginPath(); x.arc(0, 18, 18, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
    }
    drawAccessory(x, t);
    x.restore();
  }
  function drawAccessory(x, t) {
    var A = CFG.accessory;
    x.lineCap = 'round';
    if (A === 'robot') {
      x.strokeStyle = CFG.b; x.lineWidth = 6;
      x.beginPath(); x.moveTo(0, -56); x.lineTo(0, -82); x.stroke();
      x.fillStyle = CFG.b; x.beginPath(); x.arc(0, -88, 10 + Math.sin(t * 6) * 2, 0, 6.29); x.fill();
      x.fillStyle = CFG.a; [-64, 64].forEach(function (dx) { x.beginPath(); x.arc(dx, -4, 13, 0, 6.29); x.fill(); });
      x.fillStyle = '#111827'; x.beginPath(); x.moveTo(0, 66); x.lineTo(-24, 52); x.lineTo(-24, 80); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(0, 66); x.lineTo(24, 52); x.lineTo(24, 80); x.closePath(); x.fill();
    } else if (A === 'cap' || A === 'farmer' || A === 'hardhat' || A === 'pilot' || A === 'headband') {
      if (A === 'farmer') { x.fillStyle = '#eab308'; x.beginPath(); x.ellipse(0, -42, 78, 17, 0, 0, 6.29); x.fill();
        x.beginPath(); x.arc(0, -44, 42, Math.PI, 0); x.fill(); }
      else if (A === 'headband') { x.fillStyle = CFG.a; x.fillRect(-58, -46, 116, 22);
        x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -35, 9, 0, 6.29); x.fill(); }
      else { x.fillStyle = A === 'hardhat' ? '#f59e0b' : CFG.a;
        x.beginPath(); x.arc(0, -34, 58, Math.PI, 0); x.fill();
        x.fillRect(-66, -40, 132, A === 'hardhat' ? 12 : 10);
        if (A === 'cap') { x.fillStyle = CFG.b; x.beginPath(); x.ellipse(52, -36, 34, 10, 0.25, 0, 6.29); x.fill(); }
        if (A === 'pilot') { x.strokeStyle = '#111827'; x.lineWidth = 7;
          [-24, 24].forEach(function (dx) { x.beginPath(); x.arc(dx, -42, 17, 0, 6.29); x.stroke(); });
          x.beginPath(); x.moveTo(-7, -42); x.lineTo(7, -42); x.stroke(); } }
    } else if (A === 'split') {
      x.fillStyle = '#38bdf8'; x.beginPath(); x.arc(-30, -66, 17, 0, 6.29); x.fill();
      x.fillStyle = '#f87171'; x.beginPath(); x.arc(30, -66, 17, 0, 6.29); x.fill();
      x.strokeStyle = '#e5e7eb'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(-30, -50); x.quadraticCurveTo(0, -26, 30, -50); x.stroke();
    } else if (A === 'champ') {
      x.fillStyle = '#6b7280'; [-46, 46].forEach(function (dx) { x.beginPath(); x.arc(dx, -48, 16, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.b; x.beginPath(); x.moveTo(-58, -30); x.lineTo(58, -30); x.lineTo(44, -58); x.lineTo(-44, -58); x.closePath(); x.fill();
    } else if (A === 'keeper') {
      x.fillStyle = CFG.b; [-72, 72].forEach(function (dx) {
        x.beginPath(); x.ellipse(dx, 26 + Math.sin(t * 5 + dx) * 5, 20, 26, dx < 0 ? -0.4 : 0.4, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.a; x.fillRect(-58, -48, 116, 20);
    } else if (A === 'lantern') {
      var fl = 0.75 + Math.sin(t * 11) * 0.25;
      var g = x.createRadialGradient(66, 34, 2, 66, 34, 52);
      g.addColorStop(0, 'rgba(253,224,71,' + (0.85 * fl) + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
      x.fillStyle = g; x.beginPath(); x.arc(66, 34, 52, 0, 6.29); x.fill();
      x.strokeStyle = '#d6d3d1'; x.lineWidth = 5; x.strokeRect(52, 12, 28, 42);
      x.fillStyle = '#fde047'; x.beginPath(); x.ellipse(66, 34, 7, 12 * fl, 0, 0, 6.29); x.fill();
      x.fillStyle = '#292524'; x.beginPath(); x.arc(0, -38, 58, Math.PI, 0); x.fill();
    }
  }

  function drawShape(x, kind, s, col) {
    x.fillStyle = col; x.strokeStyle = col;
    if (kind === 'confetti' || kind === 'chip') x.fillRect(-s / 2, -s / 3, s, s * 0.66);
    else if (kind === 'spark' || kind === 'hay') { x.lineWidth = Math.max(2, s * 0.22); x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke(); }
    else if (kind === 'diamond') { x.beginPath(); x.moveTo(0, -s); x.lineTo(s * .7, 0); x.lineTo(0, s); x.lineTo(-s * .7, 0); x.closePath(); x.fill(); }
    else if (kind === 'star') { x.beginPath(); for (var k = 0; k < 10; k++) { var r = k % 2 ? s * .45 : s, a = k * Math.PI / 5 - Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); }
    else if (kind === 'cloud') { x.beginPath(); x.ellipse(0, 0, s * 1.7, s * .62, 0, 0, 6.29); x.fill();
      x.beginPath(); x.ellipse(-s * .6, -s * .35, s * .8, s * .5, 0, 0, 6.29); x.fill(); }
    else { x.beginPath(); x.arc(0, 0, s * .55, 0, 6.29); x.fill(); }
  }
  var GRAV = { ember: -0.045, ash: 0.03, cloud: 0.012, hay: 0.09 };
  function drawFx(t, dt) {
    fxX.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = m.layer ? 0.011 : 0.0045;
      m.x += sp * dt * CFG.drift; m.y += Math.sin(t * 0.7 + m.ph) * 0.00035 * dt * 60;
      if (m.x > 1.08) m.x = -0.08; if (m.x < -0.08) m.x = 1.08;
      fxX.save(); fxX.globalAlpha = m.layer ? 0.30 : 0.16;
      fxX.translate(m.x * W, m.y * H); fxX.rotate(Math.sin(t + m.ph) * 0.5);
      drawShape(fxX, CFG.ambient, (m.layer ? 15 : 8) * m.s, COLS[0]); fxX.restore();
    });
    var g = GRAV[CFG.particle] != null ? GRAV[CFG.particle] : 0.16;
    parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 50; });
    parts.forEach(function (p) {
      p.vy += g * dt * 3.2; p.vx *= 0.992; p.x += p.vx * dt * 3.2; p.y += p.vy * dt * 3.2;
      p.r += p.vr * dt * 3.2; p.life -= p.decay * dt * 3.2;
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, p.life));
      fxX.translate(p.x, p.y); fxX.rotate(p.r); drawShape(fxX, CFG.particle, p.size, p.col); fxX.restore();
    });
    floats = floats.filter(function (f) { return f.life > 0; });
    floats.forEach(function (f) {
      var age = (now() - f.t0) / 1000;
      f.vy += 0.028 * dt * 3.2; f.y += f.vy * dt * 3.2; f.life -= 0.017 * dt * 3.2;
      var scale = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : 1.15 - Math.min(0.15, (age - 0.18) * 0.2);
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
      fxX.translate(f.x, f.y); fxX.scale(scale, scale);
      fxX.font = '900 ' + f.size + 'px system-ui, sans-serif'; fxX.textAlign = 'center';
      fxX.lineWidth = 9; fxX.strokeStyle = 'rgba(0,0,0,.72)'; fxX.strokeText(f.text, 0, 0);
      fxX.fillStyle = f.col; fxX.fillText(f.text, 0, 0); fxX.restore();
    });
  }

  CFG.hero = function(s){return{kicker:'✈️ HULL INTEGRITY',tpl:'{n}%',num:Math.round(s.hull||0),
     rankKey:(s.hull||0)<35?'crit':(s.hull||0)<65?'warn':'ok',
     sub:(s.route||'')+' · '+(s.progressPct||0)+'% there · '+(s.passengers?s.passengers.length:0)+' aboard'};};
  CFG.prompt = function(s){return s.phase==='boarding'?'💬 Type <b>BOARD</b> — seats are filling!':
     s.phase==='flying'?'🎁 Repair the hull · ❤️ likes boost thrust':'🛬 Flight complete — next route boarding soon';};
  CFG.tension = function(s,p){if(s.phase==='flying'&&(s.hull||100)<35)return{text:'🚨 HULL CRITICAL — REPAIR NOW!',mood:'scared'};
     if(s.phase==='flying'&&(s.progressPct||0)>85)return{text:'🛬 FINAL APPROACH — HOLD THE HULL!',mood:'determined'};
     if(p&&(s.hull||0)<(p.hull||0)-4)return{text:'💥 TURBULENCE! HULL -'+Math.round((p.hull||0)-(s.hull||0))+'%',mood:'shock'};return null;};
  CFG.recap = function(s){return (s.crashed?'💥 Flight lost':'🛬 Landed')+' · hull '+Math.round(s.hull||0)+'% · '+(s.passengers?s.passengers.length:0)+' passengers · '+s.totalGifts+' gifts';};

  function poll() {
    var s = state();
    var h = CFG.hero(s) || {};
    elK.textContent = h.kicker || '';
    elSub.textContent = h.sub || '';
    if (h.num != null) {
      if (targetNum != null && h.num !== targetNum) {
        var d = h.num - targetNum;
        elDelta.textContent = (d > 0 ? '▲' : '▼') + Math.abs(Math.round(d));
        hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
      }
      targetNum = h.num; if (dispNum == null) dispNum = h.num;
    } else { targetNum = null; dispNum = null; elDelta.textContent = ''; }
    hero._tpl = h.tpl || h.big || '';
    if (h.rankKey != null && lastRankKey != null && h.rankKey !== lastRankKey && h.rankKey !== 'none' && lastRankKey !== 'none') {
      hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
      showCallout(CFG.leadText || 'LEAD CHANGE!', 'shock'); burst(W / 2, 190, 34, 8); sfx(2);
    }
    if (h.rankKey != null) lastRankKey = h.rankKey;
    var idle = now() - lastEventAt > 14000;
    if (idle) {
      if (now() - attractAt > 3600) { attractAt = now(); attractIdx = (attractIdx + 1) % CFG.teach.length; }
      prompt.innerHTML = CFG.teach[attractIdx]; prompt.classList.add('p2-attract');
    } else {
      prompt.innerHTML = CFG.prompt(s); prompt.classList.remove('p2-attract');
    }
    var ten = CFG.tension ? CFG.tension(s, prev) : null;
    if (ten) showCallout(ten.text || ten, ten.mood);
    var phase = s.phase || '';
    if (phase !== lastPhase) {
      if (CFG.endPhases.indexOf(phase) >= 0 && lastPhase !== null) {
        rain(110); bigMoment(9); setMood(CFG.endMood || 'happy', 4200); sfx(3);
        recap.innerHTML = CFG.recap(s); recap.style.display = 'block'; comboEl.style.display = 'none';
      } else if (CFG.endPhases.indexOf(phase) < 0) { recap.style.display = 'none'; comboEl.style.display = ''; }
      lastPhase = phase;
    }
    if (now() > calloutUntil) callout.classList.remove('p2-show');
    prev = s;
  }
  setInterval(poll, 160); poll();

  TikLive.on('*', function (ev) {
    var t = now(); lastEventAt = t;
    combo = t < comboUntil ? combo + 1 : 1;
    comboUntil = t + 4200; comboBest = Math.max(comboBest, combo);
    if (combo === 5 || combo === 10 || combo === 20) {
      burst(W / 2, H * 0.55, 30 + combo, 8); sfx(2); setMood('happy', 1400);
    }
    var name = (ev.viewer && ev.viewer.name) || 'Viewer';
    if (ev.type === 'gift') {
      var tier = ev.tier === 'large' ? 3 : ev.tier === 'medium' ? 2 : 1;
      lookTarget = tier === 3 ? 0 : (Math.random() < .5 ? -1 : 1);
      setMood(tier === 3 ? 'shock' : tier === 2 ? 'happy' : 'determined', tier === 3 ? 2600 : 1700);
      popT = t + 130;
      burst(W / 2 + (Math.random() - .5) * 360, H * 0.44, [0, 16, 34, 64][tier], 5 + tier * 2.4);
      floatText(CFG.giftText[tier - 1].replace('{name}', name), W / 2, H * 0.40, tier === 3 ? 50 : 38, CFG.b);
      if (tier === 3) bigMoment(13); else if (tier === 2) shake = Math.max(shake, 4);
      sfx(tier);
    } else if (ev.type === 'comment') {
      lookTarget = (name.charCodeAt(0) % 2) ? -0.9 : 0.9;
      if (mood === 'idle') setMood('think', 900);
      if (CFG.commentFloat) floatText(CFG.commentFloat.replace('{name}', name).replace('{text}', String(ev.text || '').slice(0, 14)),
        W * (0.24 + Math.random() * 0.52), H * 0.62, 36, '#fff');
    } else if (ev.type === 'like') {
      if ((ev.count || 1) >= 20) { burst(W * (0.2 + Math.random() * 0.6), H * 0.7, 14, 5); setMood('happy', 1100); }
    } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
      setMood('happy', 1500); burst(W / 2, H * 0.5, 18, 6);
      floatText(CFG.welcome.replace('{name}', name), W / 2, H * 0.46, 40, '#fff');
      sfx(1);
    }
  });

  var lastT = performance.now(), lastDraw = 0;
  function frame(ts) {
    var dt = Math.min(3, (ts - lastT) / 16.7); lastT = ts;
    if (ts - lastDraw < 33) { requestAnimationFrame(frame); return; }
    dt = Math.min(4, (ts - lastDraw) / 16.7); lastDraw = ts;
    var t = ts / 1000;
    if (mood !== 'idle' && now() > moodUntil) mood = 'idle';
    if (targetNum != null && dispNum != null) {
      dispNum += (targetNum - dispNum) * Math.min(1, 0.16 * dt);
      if (Math.abs(targetNum - dispNum) < 0.6) dispNum = targetNum;
      elBig.textContent = String(hero._tpl || '').replace('{n}', Math.round(dispNum).toLocaleString('en-US'));
    } else elBig.textContent = hero._tpl || '';
    var left = comboUntil - now();
    if (combo >= 3 && left > 0) {
      comboEl.classList.add('p2-on');
      comboLabel.textContent = CFG.comboName + ' x' + combo;
      comboFill.style.width = Math.max(0, left / 4200 * 100) + '%';
    } else comboEl.classList.remove('p2-on');
    if (shake > 0.25) {
      scene.style.transform = 'translate(' + ((Math.random() - .5) * shake) + 'px,' + ((Math.random() - .5) * shake) + 'px)';
      shake *= Math.pow(0.86, dt);
    } else if (scene.style.transform) scene.style.transform = '';
    drawFace(t); drawFx(t, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
