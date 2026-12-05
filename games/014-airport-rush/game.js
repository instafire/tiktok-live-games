/* Airport Rush — chat queues, clears security, boards the plane and flies
   to the city the chat votes for. Likes fill the tank, gifts buy the upgrades.
   Gift mapping (decided, see README): low tier = fast-track/priority — the
   sender jumps to the front of the queue (the two are the same action,
   merged); medium tier = fuel truck AND first-class seat (both fire);
   large tier = captain's seat; coins >= privateJetMinCoins (default 2000)
   = a private jet that takes off alongside the plane. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '014-airport-rush',
    fuelNeeded: 1000,            // fuel per flight; ?fuel=N overrides at boot
    likeFuel: 2,                 // fuel per like
    fuelTruckFuel: 300,          // medium gift: fuel added by the fuel truck
    boardingIntervalMs: 2500,    // one traveller boards every 2.5s
    flightSeconds: 10,           // time in the air before landing
    postcardSeconds: 12,         // postcard screen length before the next flight
    queueVisibleCap: 40,         // visible queue cap; rest shown as a standby count
    privateJetMinCoins: 2000,    // gift of >= this many coins = private jet
    defaultDestination: 'Tokyo', // destination when nobody voted
    persistMs: 5 * 60 * 1000,    // keep ranks / flight number 5 min across reloads
    rankThresholds: [            // frequent-flyer ranks (flights completed)
      { flights: 1, name: 'Bronze Flyer' },
      { flights: 3, name: 'Silver Flyer' },
      { flights: 5, name: 'Gold Flyer' },
      { flights: 10, name: 'Platinum Flyer' },
      { flights: 20, name: 'Diamond Flyer' }
    ],
    cities: [ // 30-city destination list (expose the list as a setting)
      { name: 'Tokyo', flag: '🇯🇵', aliases: ['tokyo'] },
      { name: 'Paris', flag: '🇫🇷', aliases: ['paris'] },
      { name: 'London', flag: '🇬🇧', aliases: ['london'] },
      { name: 'New York', flag: '🇺🇸', aliases: ['new york', 'nyc'] },
      { name: 'Dubai', flag: '🇦🇪', aliases: ['dubai'] },
      { name: 'Singapore', flag: '🇸🇬', aliases: ['singapore'] },
      { name: 'Sydney', flag: '🇦🇺', aliases: ['sydney'] },
      { name: 'Rome', flag: '🇮🇹', aliases: ['rome'] },
      { name: 'Barcelona', flag: '🇪🇸', aliases: ['barcelona'] },
      { name: 'Bangkok', flag: '🇹🇭', aliases: ['bangkok'] },
      { name: 'Hong Kong', flag: '🇭🇰', aliases: ['hong kong'] },
      { name: 'Los Angeles', flag: '🇺🇸', aliases: ['los angeles', 'la'] },
      { name: 'Toronto', flag: '🇨🇦', aliases: ['toronto'] },
      { name: 'Berlin', flag: '🇩🇪', aliases: ['berlin'] },
      { name: 'Amsterdam', flag: '🇳🇱', aliases: ['amsterdam'] },
      { name: 'Seoul', flag: '🇰🇷', aliases: ['seoul'] },
      { name: 'Mumbai', flag: '🇮🇳', aliases: ['mumbai', 'bombay'] },
      { name: 'Rio de Janeiro', flag: '🇧🇷', aliases: ['rio de janeiro', 'rio'] },
      { name: 'Cairo', flag: '🇪🇬', aliases: ['cairo'] },
      { name: 'Cape Town', flag: '🇿🇦', aliases: ['cape town'] },
      { name: 'Reykjavik', flag: '🇮🇸', aliases: ['reykjavik'] },
      { name: 'Santorini', flag: '🇬🇷', aliases: ['santorini'] },
      { name: 'Bali', flag: '🇮🇩', aliases: ['bali'] },
      { name: 'Mexico City', flag: '🇲🇽', aliases: ['mexico city', 'mexico'] },
      { name: 'Istanbul', flag: '🇹🇷', aliases: ['istanbul'] },
      { name: 'Vienna', flag: '🇦🇹', aliases: ['vienna'] },
      { name: 'Zurich', flag: '🇨🇭', aliases: ['zurich'] },
      { name: 'Honolulu', flag: '🇺🇸', aliases: ['honolulu', 'hawaii'] },
      { name: 'Maldives', flag: '🇲🇻', aliases: ['maldives'] },
      { name: 'Kyoto', flag: '🇯🇵', aliases: ['kyoto'] }
    ]
  };

  // ?fuel=N overrides the fuel needed per flight at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var fuelOverride = parseInt(params.get('fuel') || '', 10);
  if (fuelOverride > 0) SETTINGS.fuelNeeded = fuelOverride;

  // ------------------------------------------------------------ state
  var cityByName = {};
  SETTINGS.cities.forEach(function (c) { cityByName[c.name] = c; });

  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(SETTINGS.persistMs) || {};
  var feed = TikLive.feed(5);
  var fuelBar = TikLive.progressBar('⛽ FUEL');
  var queue = TikLive.createQueue({ minGapMs: 200 });

  var state = {
    flight: saved.flight || 1,
    phase: 'boarding', // boarding | flying | landed
    fuel: 0,
    nextFuel: 0,       // fuel truck / likes arriving mid-flight go to the next flight
    queue: [],         // travellers waiting: {name, photoUrl, color, firstClass, newFlyer, bubble}
    boarded: [],       // travellers on the plane this flight
    captain: null,     // viewer in the captain's seat
    privateJets: [],   // {viewer} jets flying alongside this flight
    votes: {},         // city -> {count, firstAt}
    votesByViewer: {}, // name -> city
    nextVotes: {},
    nextVotesByViewer: {},
    nextCaptain: null,
    nextJets: [],
    ranks: saved.ranks || {}, // name -> flights completed
    totalLikes: saved.totalLikes || 0,
    totalGifts: 0,
    events: 0,
    phaseEndsAt: 0,
    postcardLeft: 0,
    lastPostcard: null, // {destination, passengers:[names], jets:[names]}
    lastBoardedAt: Date.now()
  };

  var flightEl = document.getElementById('ap-flight');
  var phaseEl = document.getElementById('ap-phase');
  var paxEl = document.getElementById('ap-pax');
  var voteListEl = document.getElementById('ap-vote-list');
  var planeEl = document.getElementById('ap-plane');
  var hangarEl = document.getElementById('ap-plane-wrap');
  var routeEl = document.getElementById('ap-route');
  var routeCaption = document.getElementById('ap-route-caption');
  var windowsEl = document.getElementById('ap-windows');
  var captainEl = document.getElementById('ap-captain');
  var jetsEl = document.getElementById('ap-jets');
  var queueEl = document.getElementById('ap-queue');
  var standbyEl = document.getElementById('ap-standby');
  var statusEl = document.getElementById('ap-status');
  var overlayEl = document.getElementById('ap-overlay');
  document.getElementById('ap-fuel').appendChild(fuelBar.root);
  document.getElementById('ap-feed').appendChild(feed.root);
  // ---- pass-2 juice state
  var apFloaters = [], apShakeUntil = 0, apShakeMag = 0, apFuelShown = 0;
  var apLastEventAt = Date.now(), apEventCount = 0, apStreak = 0, apStreakUntil = 0;
  var apPrevVoteOrder = [], apTensionKey = '', apPrevPhase = 'boarding';
  var apCalloutEl = document.getElementById('ap-callout');
  var apComboEl = document.getElementById('ap-combo');
  var apCtaEl = document.getElementById('ap-cta');
  var apCalloutTimer = null;
  function apFloater(x, y, text, color, size) {
    apFloaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 44, at: Date.now() });
    if (apFloaters.length > 12) apFloaters.shift();
  }
  function apShake(mag, ms) { apShakeMag = mag; apShakeUntil = Date.now() + ms; }
  function apCallout(text, good, ms) {
    apCalloutEl.textContent = text;
    apCalloutEl.className = 'show' + (good ? ' good' : '');
    clearTimeout(apCalloutTimer);
    apCalloutTimer = setTimeout(function () { apCalloutEl.className = 'hidden'; }, ms || 2500);
  }
  function apBumpStreak() {
    var now = Date.now();
    apStreak = now < apStreakUntil ? apStreak + 1 : 1;
    apStreakUntil = now + 7000;
    if (apStreak >= 3) {
      apComboEl.textContent = '🧳 BOARDING RUSH x' + apStreak;
      apComboEl.className = 'show';
      TikLive.audio.beep(600 + apStreak * 70, 100);
    }
  }
  function apNoteEvent() { apLastEventAt = Date.now(); apEventCount++; apBumpStreak(); }
  var apMuteBtn = document.getElementById('ap-mute');
  function apSyncMute() { apMuteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  apMuteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); apSyncMute(); });
  apSyncMute();

  // ------------------------------------------------------------ helpers
  function rankFor(name) {
    var flights = state.ranks[name] || 0;
    var rank = null;
    SETTINGS.rankThresholds.forEach(function (t) { if (flights >= t.flights) rank = t.name; });
    return rank;
  }
  function matchCity(text) {
    if (!text) return null;
    var t = text.toLowerCase();
    for (var i = 0; i < SETTINGS.cities.length; i++) {
      var c = SETTINGS.cities[i];
      for (var j = 0; j < c.aliases.length; j++) {
        var a = c.aliases[j];
        if (a.length <= 3) {
          if (new RegExp('(^|[^a-z])' + a.replace('.', '\\.') + '([^a-z]|$)').test(t)) return c.name;
        } else if (t.indexOf(a) !== -1) return c.name;
      }
    }
    return null;
  }
  function findTraveller(name) {
    for (var i = 0; i < state.queue.length; i++) if (state.queue[i].name === name) return { list: 'queue', index: i, t: state.queue[i] };
    if (state.phase !== 'boarding') return null;
    for (var j = 0; j < state.boarded.length; j++) if (state.boarded[j].name === name) return { list: 'boarded', index: j, t: state.boarded[j] };
    return null;
  }
  function addTraveller(viewer, atFront) {
    var t = { name: viewer.name, photoUrl: viewer.photoUrl, color: TikLive.colorFor(viewer.name), firstClass: false, newFlyer: false, bubble: '' };
    if (atFront) state.queue.unshift(t); else state.queue.push(t);
    return t;
  }
  function leadingCity() {
    var best = null;
    Object.keys(state.votes).forEach(function (name) {
      var v = state.votes[name];
      if (!best || v.count > best.count || (v.count === best.count && v.firstAt < best.firstAt)) best = { name: name, count: v.count, firstAt: v.firstAt };
    });
    return best;
  }
  function addFuel(amount) {
    if (state.phase === 'boarding') state.fuel = Math.min(SETTINGS.fuelNeeded, state.fuel + amount);
    else state.nextFuel = Math.min(SETTINGS.fuelNeeded, state.nextFuel + amount);
  }
  function save() {
    store.save({ flight: state.flight, ranks: state.ranks, totalLikes: state.totalLikes });
  }

  // ------------------------------------------------------------ rendering
  function render() {
    flightEl.textContent = 'FLIGHT ' + state.flight;
    phaseEl.textContent = state.phase === 'boarding' ? 'BOARDING' : state.phase === 'flying' ? '✈ IN FLIGHT' : '🛬 LANDED';
    paxEl.textContent = '🧳 ' + state.boarded.length + ' aboard • ' + state.queue.length + ' in queue';
    fuelBar.set(Math.round(apFuelShown), SETTINGS.fuelNeeded);
    if (state.phase !== apPrevPhase) {
      apPrevPhase = state.phase;
      phaseEl.classList.remove('ap-pop'); void phaseEl.offsetWidth; phaseEl.classList.add('ap-pop');
    }
    fuelBar.setLabel(state.phase === 'boarding' ? '⛽ FUEL' : '⛽ FUEL (next flight: ' + TikLive.fmtNum(state.nextFuel) + ')');

    // vote leaderboard, top 3
    var votes = state.phase === 'boarding' ? state.votes : state.nextVotes;
    var top = Object.keys(votes).map(function (n) {
      return { name: n, count: votes[n].count, firstAt: votes[n].firstAt };
    }).sort(function (a, b) { return b.count - a.count || a.firstAt - b.firstAt; }).slice(0, 3);
    var apVoteOrder = top.map(function (v) { return v.name; });
    voteListEl.innerHTML = top.length
      ? top.map(function (v, i) {
        var apPrevIdx = apPrevVoteOrder.indexOf(v.name);
        var apRankCls = apPrevIdx > i ? ' ap-rankup' : '';
        return '<span class="ap-vote-chip' + (i === 0 ? ' ap-vote-lead' : '') + apRankCls + '">' + (i === 1 ? '🥈 ' : i === 0 ? '🥇 ' : '🥉 ') + (i + 1) + '. ' +
          cityByName[v.name].flag + ' ' + TikLive.escapeHtml(v.name) + ' — ' + v.count + ' vote' + (v.count > 1 ? 's' : '') + '</span>';
      }).join('')
      : '<span class="ap-vote-none">No votes yet — comment a city name to vote!</span>';
    apPrevVoteOrder = apVoteOrder;
    // persistent prompt = the one action that matters right now
    var apLead = top[0], apSecond = top[1];
    apCtaEl.textContent = state.phase === 'flying' ? '✈️ In flight! 💬 Comment to queue + vote the NEXT city'
      : state.phase === 'landed' ? '🛬 Landed! 💬 Comment to board the next flight'
      : !state.boarded.length && !state.queue.length ? '💬 Comment to board! Then vote a city — Tokyo? Paris? Bali?'
      : state.fuel >= SETTINGS.fuelNeeded ? '⛽ TANK FULL — last call! 🎁 Fast track to jump the queue!'
      : state.fuel > SETTINGS.fuelNeeded * 0.8 ? '❤️ Almost there — likes finish the tank! 🗳️ Vote your city NOW'
      : '💬 Comment = board + vote city  ❤️ Likes = fuel  🎁 Gifts = fast track / first class / captain';
    apCtaEl.classList.toggle('ap-attract', Date.now() - apLastEventAt > 18000 || apEventCount === 0);
    var apTKey = state.phase !== 'boarding' ? '' :
      state.fuel >= SETTINGS.fuelNeeded && !state.boarded.length ? 'nopax' :
      apLead && apSecond && apLead.count - apSecond.count <= 1 && apLead.count >= 2 ? 'closevote' :
      state.fuel > SETTINGS.fuelNeeded * 0.85 ? 'almost' : '';
    if (apTKey && apTKey !== apTensionKey) {
      if (apTKey === 'nopax') apCallout('⚠️ TANK FULL, NO PASSENGERS!');
      else if (apTKey === 'closevote') apCallout('🗳️ ' + apLead.name + ' vs ' + apSecond.name + ' — TOO CLOSE!');
      else apCallout('⛽ ALMOST READY TO FLY!', true);
    }
    apTensionKey = apTKey;

    // plane windows: boarded faces, first class gets a gold frame
    var shown = state.boarded.slice(0, 12);
    windowsEl.innerHTML = shown.map(function (t) {
      var rank = rankFor(t.name);
      return '<span class="ap-window' + (t.firstClass ? ' ap-first' : '') + '" title="' + TikLive.escapeHtml(t.name) + (rank ? ' — ' + rank : '') + '">' +
        TikLive.avatarHTML({ name: t.name, photoUrl: t.photoUrl, color: t.color }, 44) + '</span>';
    }).join('') + (state.boarded.length > 12 ? '<span class="ap-window-more">+' + (state.boarded.length - 12) + '</span>' : '');
    captainEl.innerHTML = state.captain
      ? TikLive.avatarHTML({ name: state.captain.name, photoUrl: state.captain.photoUrl, color: state.captain.color }, 52)
      : '👨‍✈️';

    // private jets flying alongside
    jetsEl.innerHTML = state.privateJets.map(function (j) {
      return '<div class="ap-jet">🛩️ ' + TikLive.avatarHTML({ name: j.viewer.name, photoUrl: j.viewer.photoUrl, color: TikLive.colorFor(j.viewer.name) }, 40) +
        ' <span>' + TikLive.escapeHtml(j.viewer.name) + '\'s private jet</span></div>';
    }).join('');

    // queue (visible cap) + standby count
    var visible = state.queue.slice(0, SETTINGS.queueVisibleCap);
    queueEl.innerHTML = visible.map(function (t, i) {
      var rank = rankFor(t.name);
      return '<span class="ap-trav' + (t.firstClass ? ' ap-first' : '') + '">' +
        '<span class="ap-trav-pos">' + (i + 1) + '</span>' + TikLive.avatarHTML(t, 44) +
        '<span class="ap-trav-name">' + TikLive.escapeHtml(t.name) + '</span><span class="ap-trav-bag">🧳</span>' +
        (t.newFlyer ? '<span class="ap-badge">NEW FLYER</span>' : '') +
        (t.firstClass ? '<span class="ap-badge ap-badge-gold">FIRST CLASS</span>' : '') +
        (rank ? '<span class="ap-badge ap-badge-rank">' + rank + '</span>' : '') +
        (t.bubble ? '<span class="ap-bubble">“' + TikLive.escapeHtml(t.bubble) + '”</span>' : '') +
        '</span>';
    }).join('') || '<span class="ap-queue-empty">Queue empty — comment to board!</span>';
    var extra = state.queue.length - SETTINGS.queueVisibleCap;
    standbyEl.textContent = extra > 0 ? '⏳ +' + extra + ' travellers on standby' : '';

    planeEl.classList.toggle('ap-flying', state.phase === 'flying');
    renderFlightPath(Date.now());
    if (state.phase === 'boarding') {
      statusEl.textContent = state.boarded.length === 0 && state.queue.length === 0
        ? 'Comment to board! The plane waits — no take-off with zero passengers.'
        : state.fuel >= SETTINGS.fuelNeeded
          ? 'Tank full! Boarding the last travellers, then we fly…'
          : 'Boarding… ' + state.boarded.length + ' aboard, ' + state.queue.length + ' in queue. Likes fill the tank!';
    }
  }

  function renderFlightPath(now) {
    var progress = state.phase === 'flying'
      ? Math.max(0, Math.min(1, 1 - (state.phaseEndsAt - now) / (SETTINGS.flightSeconds * 1000)))
      : state.phase === 'landed' ? 1 : 0;
    var leg = state.phase === 'boarding' ? 'gate' : state.phase === 'landed' ? 'arrived'
      : progress < .25 ? 'climb' : progress > .77 ? 'approach' : 'cruise';
    hangarEl.dataset.leg = leg;
    routeEl.style.setProperty('--route', (progress * 100) + '%');
    if (state.phase === 'boarding') routeCaption.textContent = 'Gate A1 · flight ' + state.flight;
    else {
      var verb = { climb: 'Departed for ', cruise: 'En route to ', approach: 'Approaching ', arrived: 'Arrived in ' };
      routeCaption.textContent = verb[leg] + state.lastPostcard.destination;
    }
  }

  // ------------------------------------------------------------ flight flow
  function takeOff() {
    var dest = leadingCity();
    var destName = dest ? dest.name : SETTINGS.defaultDestination;
    state.phase = 'flying';
    state.phaseEndsAt = Date.now() + SETTINGS.flightSeconds * 1000;
    // frequent-flyer ranks: every boarded passenger banks one flight
    state.boarded.forEach(function (t) { state.ranks[t.name] = (state.ranks[t.name] || 0) + 1; });
    state.lastPostcard = {
      destination: destName,
      passengers: state.boarded.map(function (t) { return { name: t.name, photoUrl: t.photoUrl, color: t.color, firstClass: t.firstClass }; }),
      jets: state.privateJets.map(function (j) { return j.viewer.name; })
    };
    var flag = cityByName[destName] ? cityByName[destName].flag : '✈️';
    apCallout('🛫 TAKEOFF FOR ' + destName.toUpperCase() + '!', true, 3200);
    apShake(9, 650); apFloater(540, 300, '🛫 ' + flag + ' ' + destName + '!', '#fef08a', 58);
    feed.push({ viewer: { name: 'Tower' }, text: '🛫 Flight ' + state.flight + ' taking off for ' + flag + ' ' + destName + ' with ' + state.boarded.length + ' passengers!' });
    TikLive.audio.fanfare();
    planeEl.classList.add('ap-takeoff');
    save();
    render();
  }
  function land() {
    state.phase = 'landed';
    state.postcardLeft = SETTINGS.postcardSeconds;
    var pc = state.lastPostcard;
    var flag = cityByName[pc.destination] ? cityByName[pc.destination].flag : '✈️';
    document.getElementById('ap-overlay-dest').textContent = flag + ' ' + pc.destination;
    document.getElementById('ap-overlay-sub').textContent = 'Flight ' + state.flight + ' landed — ' + pc.passengers.length + ' passenger' + (pc.passengers.length === 1 ? '' : 's') + ' on board';
    document.getElementById('ap-overlay-pax').innerHTML = pc.passengers.map(function (p) {
      return '<span class="ap-pc-pax">' + TikLive.avatarHTML(p, 56) + '<span>' + TikLive.escapeHtml(p.name) + '</span></span>';
    }).join('') || '<div class="ap-pc-none">No passengers this flight</div>';
    document.getElementById('ap-overlay-jets').textContent = pc.jets.length
      ? '🛩️ Private jets alongside: ' + pc.jets.join(', ')
      : '';
    document.getElementById('ap-overlay-note').textContent = 'Next flight boards in ' + state.postcardLeft + 's!';
    overlayEl.classList.remove('hidden');
    apShake(6, 450); apCallout('🛬 WELCOME TO ' + pc.destination.toUpperCase() + '!', true, 3200);
    TikLive.audio.chaChing(); // camera-shutter stand-in on the postcard
    render();
  }
  function nextFlight() {
    state.flight++;
    state.phase = 'boarding';
    state.fuel = state.nextFuel;
    state.nextFuel = 0;
    state.boarded = [];
    state.captain = state.nextCaptain;
    state.privateJets = state.nextJets;
    state.votes = state.nextVotes;
    state.votesByViewer = state.nextVotesByViewer;
    state.nextCaptain = null; state.nextJets = [];
    state.nextVotes = {}; state.nextVotesByViewer = {};
    state.lastBoardedAt = Date.now();
    overlayEl.classList.add('hidden');
    planeEl.classList.remove('ap-takeoff');
    statusEl.textContent = 'Flight ' + state.flight + ' boarding — comment to board!';
    save();
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    apNoteEvent();
    state.events++;
    var text = (ev.text || '').trim();
    var city = matchCity(text);
    var found = findTraveller(ev.viewer.name);
    if (!found) {
      var t = addTraveller(ev.viewer, false);
      apFloater(300 + Math.random() * 480, 700, '🧳 ' + ev.viewer.name + ' boards!', '#bae6fd', 40);
      feed.push({ viewer: ev.viewer, text: 'joined the queue! 🧳 ' + (city ? 'Voted for ' + cityByName[city].flag + ' ' + city : 'Comment a city name to vote for the destination!') });
      TikLive.audio.pop();
    } else {
      // one traveller per viewer per flight; later comments are chat bubbles
      if (text.length) {
        found.t.bubble = text.length > 40 ? text.slice(0, 40) + '…' : text;
        feed.push({ viewer: ev.viewer, text: '💬 ' + text });
      }
    }
    if (city) {
      var voting = state.phase === 'boarding' ? state.votes : state.nextVotes;
      var voters = state.phase === 'boarding' ? state.votesByViewer : state.nextVotesByViewer;
      var prev = voters[ev.viewer.name];
      if (prev && prev !== city) {
        voting[prev].count--;
        if (voting[prev].count <= 0) delete voting[prev];
      }
      if (prev !== city) {
        voters[ev.viewer.name] = city;
        if (!voting[city]) voting[city] = { count: 0, firstAt: Date.now() };
        voting[city].count++;
        feed.push({ viewer: ev.viewer, text: 'Voted ' + cityByName[city].flag + ' ' + city +
          (state.phase === 'boarding' ? '' : ' for the next flight') + ' (' + voting[city].count + ' votes)' });
      }
    }
    render();
  });
  TikLive.on('like', function (ev) {
    apNoteEvent();
    var n = ev.count || 1;
    if (n >= 20) apFloater(640, 560, '⛽ +' + (n * SETTINGS.likeFuel) + ' FUEL', '#fde68a', 46);
    state.totalLikes += n;
    state.events++;
    addFuel(n * SETTINGS.likeFuel);
    render();
  });
  TikLive.on('gift', function (ev) {
    apNoteEvent();
    state.totalGifts++;
    var apTier0 = ev.tier || TikLive.tier(ev.coins);
    TikLive.audio.beep(apTier0 === 'large' ? 1040 : apTier0 === 'medium' ? 820 : 600, 120);
    apFloater(540, 240, ev.coins >= SETTINGS.privateJetMinCoins ? '🛩️ PRIVATE JET…' : apTier0 === 'large' ? '🧑‍✈️ CAPTAIN…' : apTier0 === 'medium' ? '🚛 FUEL TRUCK…' : '⚡ FAST TRACK…', '#fef08a', 46);
    state.events++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    queue.push({
      run: function () {
        if (tier === 'small') {
          // fast-track AND priority boarding are the same action: front of queue
          var found = findTraveller(ev.viewer.name);
          var t;
          if (found && found.list === 'queue') {
            t = state.queue.splice(found.index, 1)[0];
            state.queue.unshift(t);
          } else if (found) {
            feed.push({ viewer: ev.viewer, text: 'already aboard — fast track spent, enjoy the flight! ✈️' });
            render();
            return;
          } else {
            t = addTraveller(ev.viewer, true);
          }
          apCallout('⚡ ' + ev.viewer.name + ' FAST-TRACKS TO THE FRONT!', true);
          apFloater(205, 700, '⚡ ' + ev.viewer.name + '!', '#fde68a', 48);
          feed.push({ viewer: ev.viewer, text: '⚡ FAST TRACK! Jumped to the front of the queue!' });
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          // BOTH jobs fire: fuel truck + first-class seat
          addFuel(SETTINGS.fuelTruckFuel);
          var f = findTraveller(ev.viewer.name);
          var trav = f ? f.t : addTraveller(ev.viewer, false);
          trav.firstClass = true;
          apCallout('🚛 FUEL TRUCK + 🥇 FIRST CLASS!', true);
          apFloater(760, 620, '⛽ +' + SETTINGS.fuelTruckFuel, '#fde68a', 52);
          feed.push({ viewer: ev.viewer, text: '🚛 FUEL TRUCK +' + SETTINGS.fuelTruckFuel + ' fuel & 🥇 FIRST CLASS seat with a gold window frame!' });
          TikLive.audio.chaChing();
        } else {
          if (ev.coins >= SETTINGS.privateJetMinCoins) {
            // private jet: sender flies their own jet alongside the plane
            var pf = findTraveller(ev.viewer.name);
            if (pf && pf.list === 'queue') state.queue.splice(pf.index, 1);
            if (pf && pf.list === 'boarded') state.boarded.splice(pf.index, 1);
            var jets = state.phase === 'boarding' ? state.privateJets : state.nextJets;
            if (!jets.some(function (jet) { return jet.viewer.name === ev.viewer.name; })) jets.push({ viewer: ev.viewer });
            apCallout('🛩️ ' + ev.viewer.name + ' GETS A PRIVATE JET!', true, 3200); apShake(7, 500);
            feed.push({ viewer: ev.viewer, text: '🛩️ PRIVATE JET! ' + ev.viewer.name + ' takes off in their own jet alongside the plane!' });
            TikLive.audio.fanfare();
          } else {
            var cf = findTraveller(ev.viewer.name);
            var cap = cf ? cf.t : addTraveller(ev.viewer, true);
            var seat = { name: cap.name, photoUrl: cap.photoUrl, color: cap.color };
            if (state.phase === 'boarding') state.captain = seat;
            else state.nextCaptain = seat;
            if (cf && cf.list === 'queue') { state.queue.splice(cf.index, 1); state.queue.unshift(cap); }
            apCallout('🧑‍✈️ ' + ev.viewer.name + ' IS CAPTAIN!', true, 3200);
            apFloater(168, 300, '🧑‍✈️ SALUTE!', '#fde68a', 44);
            feed.push({ viewer: ev.viewer, text: '🧑‍✈️ CAPTAIN\'S SEAT! ' + ev.viewer.name + ' is flying the plane!' });
            TikLive.audio.fanfare();
          }
        }
        render();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    apNoteEvent(); apFloater(400, 700, '✈️ NEW FLYER ' + ev.viewer.name + '!', '#bae6fd', 42);
    state.events++;
    var f = findTraveller(ev.viewer.name);
    var t = f ? f.t : addTraveller(ev.viewer, false);
    t.newFlyer = true;
    feed.push({ viewer: ev.viewer, text: 'followed — new flyer badge! ✈️' });
    render();
  });
  TikLive.on('share', function (ev) {
    apNoteEvent(); TikLive.audio.chaChing();
    state.events++;
    feed.push({ viewer: ev.viewer, text: 'shared the stream! ✈️' });
    var plane = document.createElement('div');
    plane.className = 'ap-paper-plane';
    plane.textContent = '✈️';
    document.getElementById('ap-scene').appendChild(plane);
    setTimeout(function () { if (plane.parentNode) plane.parentNode.removeChild(plane); }, 2600);
    TikLive.audio.pop();
  });
  TikLive.on('join', function (ev) {
    apNoteEvent(); apFloater(300, 700, '👋 ' + ev.viewer.name, '#bae6fd', 40);
    state.events++;
    feed.push({ viewer: ev.viewer, text: 'joined the terminal! Comment to board ✈️' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes boarding
    var now = Date.now();
    var apFuelTarget = state.phase === 'boarding' ? state.fuel : state.nextFuel;
    if (Math.abs(apFuelTarget - apFuelShown) > 0.5) {
      var apPrevFuel = apFuelShown;
      apFuelShown += (apFuelTarget - apFuelShown) * 0.28; // fuel gauge tweens
      fuelBar.set(Math.round(apFuelShown), SETTINGS.fuelNeeded);
      var apValEl = fuelBar.root.querySelector('.tl-bar-value');
      if (apValEl) apValEl.classList.toggle('ap-pop', Math.abs(apFuelShown - apPrevFuel) > 6);
    }
    if (Date.now() > apStreakUntil && apStreak) { apStreak = 0; apComboEl.className = 'hidden'; }
    if (state.phase === 'boarding') {
      if (state.queue.length && now - state.lastBoardedAt >= SETTINGS.boardingIntervalMs) {
        state.lastBoardedAt = now;
        var t = state.queue.shift();
        state.boarded.push(t);
        feed.push({ viewer: { name: t.name, photoUrl: t.photoUrl }, text: 'boarded! 🛫 Seat ' + state.boarded.length });
        apFloater(224, 430, '🛫 Seat ' + state.boarded.length + ' — ' + t.name, '#bbf7d0', 40);
        TikLive.audio.beep(760 + state.boarded.length * 45, 120); // boarding chime climbs per seat
        render();
      }
      if (state.fuel >= SETTINGS.fuelNeeded && state.boarded.length >= 1) takeOff();
    } else if (state.phase === 'flying') {
      if (now >= state.phaseEndsAt) land();
      else renderFlightPath(now);
    } else if (state.phase === 'landed') {
      state.postcardLeft -= 0.1;
      document.getElementById('ap-overlay-note').textContent = 'Next flight boards in ' + Math.max(0, Math.ceil(state.postcardLeft)) + 's!';
      if (state.postcardLeft <= 0) nextFlight();
    }
  }, 100);

  // ------------------------------------------------------------ canvas scene (presentation only)
  // Detailed terminal + plane + traveller characters drawn from live state.
  // Reactions are detected by watching state deltas; mechanics above untouched.
  var apCanvas = document.getElementById('ap-canvas');
  var ax = apCanvas && apCanvas.getContext ? apCanvas.getContext('2d') : null;
  var apParts = [], apBubbles = [], apTruckUntil = 0, apBoardAnim = null;
  var apSeen = { queue: 0, boarded: 0, fuel: 0, captain: null, jets: 0, phase: 'boarding', leader: null };
  var apReduced = false;
  try { apReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* ignore */ }
  function apHash(s) { var h = 2166136261; s = String(s || '?'); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h; }
  function apRnd(seed) { var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function aRR(x, y, w, h, r) { ax.beginPath(); ax.moveTo(x + r, y); ax.arcTo(x + w, y, x + w, y + h, r); ax.arcTo(x + w, y + h, x, y + h, r); ax.arcTo(x, y + h, x, y, r); ax.arcTo(x, y, x + w, y, r); ax.closePath(); }
  function aCirc(x, y, r, fill) { ax.beginPath(); ax.arc(x, y, r, 0, 6.2832); ax.fillStyle = fill; ax.fill(); }
  function aEll(x, y, rx, ry, fill, rot) { ax.beginPath(); ax.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); ax.fillStyle = fill; ax.fill(); }
  function aLine(x1, y1, x2, y2, w, col) { ax.beginPath(); ax.moveTo(x1, y1); ax.lineTo(x2, y2); ax.lineWidth = w; ax.lineCap = 'round'; ax.strokeStyle = col; ax.stroke(); }
  function aPoly(pts, fill) { ax.beginPath(); ax.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ax.lineTo(pts[i][0], pts[i][1]); ax.closePath(); ax.fillStyle = fill; ax.fill(); }
  function aText(txt, x, y, size, col, align, weight) {
    ax.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    ax.textAlign = align || 'center'; ax.textBaseline = 'middle'; ax.fillStyle = col;
    ax.fillText(txt, x, y);
  }
  function apBurst(x, y, n, cols, kind, power) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.2832, sp = (0.6 + Math.random() * 2.8) * (power || 1);
      apParts.push({ x: x, y: y, vx: Math.cos(a) * sp * 62, vy: Math.sin(a) * sp * 62 - 90, life: 0, ttl: 0.8 + Math.random() * 1.0, size: 5 + Math.random() * 10, col: cols[i % cols.length], kind: kind || 'confetti', rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 10 });
    }
    if (apParts.length > 340) apParts.splice(0, apParts.length - 340);
  }
  var AP_SKINS = ['#ffd9ae', '#f2c49b', '#d99a63', '#a96b3f', '#7c4a26', '#ffe3c2'];
  var AP_HAIRS = ['#2b1a10', '#4a2c17', '#8a5a2b', '#d9a441', '#b91c1c', '#374151', '#e5e7eb', '#7c3aed'];
  var AP_OUTFITS = ['#e11d48', '#0284c7', '#059669', '#d97706', '#7c3aed', '#db2777', '#0d9488', '#ea580c', '#2563eb', '#65a30d'];
  function apLook(name) {
    var h = apHash(name);
    return {
      skin: AP_SKINS[h % AP_SKINS.length],
      hair: AP_HAIRS[(h >> 3) % AP_HAIRS.length],
      outfit: AP_OUTFITS[(h >> 5) % AP_OUTFITS.length],
      pants: ['#334155', '#1e3a5f', '#5b3a29', '#374151', '#7f1d2d'][(h >> 7) % 5],
      hairStyle: (h >> 9) % 5,        // 0 spiky 1 bun 2 long 3 curly 4 cap
      pattern: (h >> 11) % 3,         // 0 plain 1 stripes 2 dots
      accessory: (h >> 13) % 4,       // 0 none 1 glasses 2 headphones 3 scarf
      bag: AP_OUTFITS[(h >> 15) % AP_OUTFITS.length],
      mood: (h >> 17) % 3
    };
  }
  function apFace(hx, hy, r, look, t, seed, mood) {
    var blink = ((t * 0.45 + seed) % 3.4) > 3.28;
    aEll(hx, hy, r * 0.92, r, look.skin);
    aCirc(hx - r * 0.92, hy + r * 0.05, r * 0.2, look.skin);
    aCirc(hx + r * 0.92, hy + r * 0.05, r * 0.2, look.skin);
    // hair by style
    if (look.hairStyle === 2) { // long
      aEll(hx, hy + r * 0.28, r * 1.08, r * 1.28, look.hair);
      aEll(hx, hy + r * 0.08, r * 0.9, r * 0.98, look.skin);
      ax.beginPath(); ax.arc(hx, hy - r * 0.12, r * 0.94, 3.3, 6.1); ax.lineWidth = r * 0.42; ax.strokeStyle = look.hair; ax.stroke();
    } else if (look.hairStyle === 1) { // bun
      aCirc(hx, hy - r * 1.12, r * 0.42, look.hair);
      ax.beginPath(); ax.arc(hx, hy - r * 0.08, r * 0.94, 3.25, 6.15); ax.lineWidth = r * 0.5; ax.strokeStyle = look.hair; ax.stroke();
      aCirc(hx + r * 0.5, hy - r * 0.82, r * 0.15, '#f59e0b');
    } else if (look.hairStyle === 3) { // curly
      for (var c = 0; c < 7; c++) { var a = 3.2 + c / 6 * 3.0; aCirc(hx + Math.cos(a) * r * 0.82, hy + Math.sin(a) * r * 0.88 - r * 0.12, r * 0.36, look.hair); }
    } else if (look.hairStyle === 4) { // cap
      ax.beginPath(); ax.arc(hx, hy - r * 0.18, r * 0.98, 3.14, 6.28); ax.fillStyle = look.outfit; ax.fill();
      aEll(hx + r * 0.95, hy - r * 0.22, r * 0.62, r * 0.16, look.outfit);
      aCirc(hx, hy - r * 1.12, r * 0.14, '#fff');
    } else { // spiky
      ax.beginPath(); ax.moveTo(hx - r * 0.95, hy - r * 0.05);
      for (var i = 0; i <= 6; i++) { var a2 = 3.14 + i / 6 * 3.14, rr = r * (1.0 + (i % 2) * 0.24); ax.lineTo(hx + Math.cos(a2) * rr, hy + Math.sin(a2) * rr * 0.9); }
      ax.quadraticCurveTo(hx, hy - r * 0.4, hx - r * 0.95, hy - r * 0.05);
      ax.fillStyle = look.hair; ax.fill();
    }
    // eyes / brows / nose / mouth
    [-1, 1].forEach(function (s) {
      var ex = hx + s * r * 0.34, ey = hy + r * 0.02;
      if (blink || mood === 2) { aLine(ex - r * 0.14, ey, ex + r * 0.14, ey, r * 0.09, '#1f2937'); }
      else { var apLookX = Math.sin(t * 0.7 + seed) * r * 0.05; aEll(ex, ey, r * 0.15, r * 0.19, '#fff'); aCirc(ex + apLookX, ey + r * 0.02, r * 0.085, '#1f2937'); aCirc(ex + apLookX + r * 0.04, ey - r * 0.05, r * 0.032, '#fff'); }
      aLine(ex - r * 0.16, ey - r * 0.34, ex + r * 0.16, ey - r * (mood === 1 ? 0.44 : 0.36), r * 0.09, look.hair);
    });
    aLine(hx, hy + r * 0.16, hx - r * 0.06, hy + r * 0.36, r * 0.07, 'rgba(140,90,60,.8)');
    if (mood === 1) { aEll(hx, hy + r * 0.62, r * 0.2, r * 0.26, '#7c2d12'); aEll(hx, hy + r * 0.74, r * 0.12, r * 0.1, '#e11d48'); }
    else if (mood === 2) { aEll(hx, hy + r * 0.64, r * 0.13, r * 0.16, '#9a5a44'); }
    else {
      ax.beginPath(); ax.arc(hx, hy + r * 0.42, r * 0.34, 0.35, 2.8); ax.lineWidth = r * 0.11; ax.strokeStyle = '#7c2d12'; ax.stroke();
      aEll(hx, hy + r * 0.60, r * 0.16, r * 0.09, 'rgba(225,29,72,.55)');
    }
    aEll(hx - r * 0.58, hy + r * 0.4, r * 0.2, r * 0.13, 'rgba(244,114,182,.5)');
    aEll(hx + r * 0.58, hy + r * 0.4, r * 0.2, r * 0.13, 'rgba(244,114,182,.5)');
    if (look.accessory === 1) { // glasses
      [-1, 1].forEach(function (s) { ax.beginPath(); ax.arc(hx + s * r * 0.34, hy + r * 0.02, r * 0.27, 0, 6.2832); ax.lineWidth = r * 0.08; ax.strokeStyle = '#111827'; ax.stroke(); });
      aLine(hx - r * 0.07, hy, hx + r * 0.07, hy, r * 0.07, '#111827');
    } else if (look.accessory === 2) { // headphones
      ax.beginPath(); ax.arc(hx, hy - r * 0.02, r * 1.04, 3.4, 6.0); ax.lineWidth = r * 0.15; ax.strokeStyle = '#111827'; ax.stroke();
      [-1, 1].forEach(function (s) { aRR(hx + s * r * 1.02 - r * 0.17, hy - r * 0.3, r * 0.34, r * 0.64, r * 0.15); ax.fillStyle = '#dc2626'; ax.fill(); aCirc(hx + s * r * 1.02, hy + r * 0.02, r * 0.09, '#fca5a5'); });
    }
  }
  // Full traveller: outfit, arms, suitcase, idle bob/wave. h = height.
  function apTraveller(cx, feetY, h, trav, t, opts) {
    opts = opts || {};
    var look = apLook(trav.name);
    var seed = apHash(trav.name) % 100 / 17;
    var bob = Math.sin(t * 2.4 + seed * 5) * h * 0.012;
    if (Date.now() - apLastEventAt > 25000) bob = Math.sin(t * 0.9 + seed) * h * 0.006; // sleepy idle sway
    var hop = opts.hop ? Math.abs(Math.sin(t * 7 + seed)) * h * 0.07 : 0;
    ax.save(); ax.translate(cx, feetY); ax.scale(1 + hop / h * 0.35, 1 - hop / h * 0.3); ax.translate(-cx, -feetY); // hop squash
    var hipY = feetY - h * 0.44 + bob - hop, shY = feetY - h * 0.72 + bob - hop;
    aEll(cx, feetY + h * 0.018, h * 0.27, h * 0.038, 'rgba(8,47,73,.35)');
    // suitcase (right side, handle in hand)
    var bagX = cx + h * 0.30, bagY = feetY - h * 0.34 - hop * 0.4;
    if (!opts.noBag) {
    aLine(bagX, bagY, bagX, bagY - h * 0.20, h * 0.028, '#64748b');
    aLine(bagX - h * 0.05, bagY - h * 0.20, bagX + h * 0.05, bagY - h * 0.20, h * 0.032, '#334155');
    aRR(bagX - h * 0.115, bagY, h * 0.23, h * 0.30, h * 0.045); ax.fillStyle = look.bag; ax.fill();
    ax.lineWidth = h * 0.016; ax.strokeStyle = 'rgba(0,0,0,.35)'; ax.stroke();
    aLine(bagX - h * 0.115, bagY + h * 0.10, bagX + h * 0.115, bagY + h * 0.10, h * 0.02, 'rgba(255,255,255,.5)');
    aLine(bagX - h * 0.115, bagY + h * 0.20, bagX + h * 0.115, bagY + h * 0.20, h * 0.02, 'rgba(0,0,0,.22)');
    aCirc(bagX - h * 0.045, bagY + h * 0.155, h * 0.032, '#fef08a');
    aText('✈', bagX - h * 0.045, bagY + h * 0.16, h * 0.05, '#0369a1');
    aRR(bagX + h * 0.02, bagY + h * 0.12, h * 0.07, h * 0.05, h * 0.012); ax.fillStyle = '#fff'; ax.fill();
    aCirc(bagX - h * 0.07, feetY - h * 0.012, h * 0.026, '#1f2937');
    aCirc(bagX + h * 0.07, feetY - h * 0.012, h * 0.026, '#1f2937');
    }
    // legs + shoes
    [-1, 1].forEach(function (s) {
      var step = opts.walk ? Math.sin(t * 9 + seed + (s > 0 ? 3.14 : 0)) * h * 0.07 : s * h * 0.055;
      var fx = cx + step, fy = feetY - hop - (opts.walk ? Math.max(0, Math.cos(t * 9 + seed + (s > 0 ? 3.14 : 0))) * h * 0.05 : 0);
      aLine(cx + s * h * 0.045, hipY, fx, fy - h * 0.035, h * 0.082, look.pants);
      aEll(fx + h * 0.03, fy - h * 0.018, h * 0.075, h * 0.034, '#f8fafc');
      aEll(fx + h * 0.03, fy - h * 0.002, h * 0.075, h * 0.018, look.outfit);
    });
    // torso with pattern
    ax.save();
    aRR(cx - h * 0.145, shY - h * 0.03, h * 0.29, hipY - shY + h * 0.09, h * 0.07);
    ax.fillStyle = look.outfit; ax.fill(); ax.clip();
    if (look.pattern === 1) { for (var st = 0; st < 4; st++) { ax.fillStyle = 'rgba(255,255,255,.45)'; ax.fillRect(cx - h * 0.15, shY + st * h * 0.085, h * 0.3, h * 0.035); } }
    else if (look.pattern === 2) { for (var dt = 0; dt < 9; dt++) aCirc(cx - h * 0.09 + (dt % 3) * h * 0.09, shY + h * 0.05 + Math.floor(dt / 3) * h * 0.1, h * 0.022, 'rgba(255,255,255,.65)'); }
    ax.fillStyle = 'rgba(255,255,255,.22)'; ax.fillRect(cx - h * 0.145, shY - h * 0.03, h * 0.29, h * 0.07);
    ax.restore();
    aRR(cx - h * 0.06, hipY + h * 0.015, h * 0.12, h * 0.055, h * 0.02); ax.fillStyle = 'rgba(0,0,0,.28)'; ax.fill(); // pocket
    if (look.accessory === 3) { aEll(cx, shY - h * 0.015, h * 0.13, h * 0.05, '#f59e0b'); aRR(cx + h * 0.05, shY, h * 0.07, h * 0.17, h * 0.03); ax.fillStyle = '#d97706'; ax.fill(); }
    // arms: left waves (front/new) or rests; right holds suitcase
    var wave = opts.wave;
    var lhX = wave ? cx - h * 0.24 + Math.sin(t * 8 + seed) * h * 0.05 : cx - h * 0.20;
    var lhY = wave ? shY - h * 0.20 : hipY + h * 0.02;
    aLine(cx - h * 0.13, shY + h * 0.02, (cx - h * 0.13 + lhX) / 2 - h * 0.03, (shY + lhY) / 2 + h * 0.04, h * 0.068, look.outfit);
    aLine((cx - h * 0.13 + lhX) / 2 - h * 0.03, (shY + lhY) / 2 + h * 0.04, lhX, lhY, h * 0.055, look.skin);
    aCirc(lhX, lhY, h * 0.042, look.skin);
    if (opts.noBag) {
      var rhX = cx + h * 0.26 + Math.sin(t * 4.5 + seed) * h * 0.04, rhY = shY - h * 0.18;
      aLine(cx + h * 0.13, shY + h * 0.02, rhX, rhY, h * 0.068, look.outfit);
      aCirc(rhX, rhY, h * 0.042, look.skin);
      aLine(rhX, rhY, rhX + h * 0.05, rhY - h * 0.16, h * 0.045, '#f97316');
      aCirc(rhX + h * 0.05, rhY - h * 0.17, h * 0.035, '#fdba74');
    } else {
      aLine(cx + h * 0.13, shY + h * 0.02, bagX - h * 0.02, bagY - h * 0.20, h * 0.068, look.outfit);
      aCirc(bagX - h * 0.02, bagY - h * 0.20, h * 0.042, look.skin);
    }
    // passport in left hand when not waving
    if (!wave) { ax.save(); ax.translate(lhX, lhY); ax.rotate(-0.3); aRR(-h * 0.045, -h * 0.06, h * 0.09, h * 0.12, h * 0.015); ax.fillStyle = '#1e3a5f'; ax.fill(); aCirc(0, -h * 0.01, h * 0.026, '#fbbf24'); ax.restore(); }
    apFace(cx, shY - h * 0.155 + bob * 0.4, h * 0.135, look, t, seed, opts.mood != null ? opts.mood : look.mood);
    if (trav.firstClass) { // gold crown
      var cy = shY - h * 0.155 - h * 0.135 * 1.18;
      aPoly([[cx - h * 0.075, cy], [cx - h * 0.075, cy - h * 0.07], [cx - h * 0.035, cy - h * 0.028], [cx, cy - h * 0.085], [cx + h * 0.035, cy - h * 0.028], [cx + h * 0.075, cy - h * 0.07], [cx + h * 0.075, cy]], '#fbbf24');
      aCirc(cx, cy - h * 0.035, h * 0.018, '#e11d48');
    }
    ax.restore();
  }
  function apNameTag(cx, y, trav, pos) {
    var label = (pos != null ? pos + ' · ' : '') + trav.name;
    ax.font = '900 27px system-ui, sans-serif';
    var w = Math.min(250, ax.measureText(label).width + 34);
    aRR(cx - w / 2, y - 21, w, 42, 21);
    ax.fillStyle = trav.firstClass ? 'rgba(254,243,199,.96)' : 'rgba(255,255,255,.94)'; ax.fill();
    ax.lineWidth = 3; ax.strokeStyle = trav.firstClass ? '#f59e0b' : 'rgba(3,105,161,.55)'; ax.stroke();
    aCirc(cx - w / 2 + 22, y, 13, trav.color || '#0284c7');
    aText(String(trav.name).charAt(0).toUpperCase(), cx - w / 2 + 22, y + 1, 19, '#fff');
    aText(label, cx + 14, y + 1, 27, '#0c4a6e');
    var badges = [];
    if (trav.newFlyer) badges.push(['NEW FLYER', '#0284c7']);
    if (trav.firstClass) badges.push(['FIRST CLASS', '#d97706']);
    var rank = rankFor(trav.name);
    if (rank) badges.push([rank.replace(' Flyer', '').toUpperCase(), '#7c3aed']);
    badges.slice(0, 2).forEach(function (b, i) {
      ax.font = '900 19px system-ui, sans-serif';
      var bw = ax.measureText(b[0]).width + 22;
      aRR(cx - bw / 2, y + 26 + i * 30, bw, 27, 13); ax.fillStyle = b[1]; ax.fill();
      aText(b[0], cx, y + 40 + i * 30, 19, '#fff');
    });
  }
  function apCloud(x, y, s, alpha) {
    ax.globalAlpha = alpha;
    aEll(x, y, 74 * s, 34 * s, '#ffffff');
    aEll(x - 52 * s, y + 10 * s, 50 * s, 26 * s, '#ffffff');
    aEll(x + 56 * s, y + 9 * s, 54 * s, 28 * s, '#ffffff');
    aEll(x + 4 * s, y - 22 * s, 46 * s, 30 * s, '#ffffff');
    aEll(x - 18 * s, y + 16 * s, 58 * s, 18 * s, 'rgba(186,230,253,.8)');
    ax.globalAlpha = 1;
  }
  function apMiniJet(cx, cy, s, name, t) {
    aEll(cx, cy + 34 * s, 90 * s, 13 * s, 'rgba(8,47,73,.18)');
    // contrail
    for (var i = 0; i < 5; i++) aEll(cx + 96 * s + i * 34 * s, cy + 6 * s + Math.sin(t * 3 + i) * 4 * s, (16 - i * 2) * s, (8 - i) * s, 'rgba(255,255,255,' + (0.55 - i * 0.1) + ')');
    aPoly([[cx + 52 * s, cy - 8 * s], [cx + 86 * s, cy - 58 * s], [cx + 108 * s, cy - 58 * s], [cx + 92 * s, cy - 6 * s]], '#7c3aed'); // tail
    var body = ax.createLinearGradient(cx, cy - 30 * s, cx, cy + 30 * s);
    body.addColorStop(0, '#ffffff'); body.addColorStop(0.6, '#e0e7ff'); body.addColorStop(1, '#a5b4fc');
    ax.beginPath(); ax.ellipse(cx, cy, 104 * s, 30 * s, 0, 0, 6.2832); ax.fillStyle = body; ax.fill();
    ax.lineWidth = 3 * s; ax.strokeStyle = 'rgba(76,29,149,.5)'; ax.stroke();
    aPoly([[cx - 6 * s, cy + 14 * s], [cx + 44 * s, cy + 58 * s], [cx + 70 * s, cy + 58 * s], [cx + 34 * s, cy + 10 * s]], '#8b5cf6'); // wing
    aEll(cx + 42 * s, cy + 40 * s, 17 * s, 12 * s, '#4c1d95');
    for (var wnd = 0; wnd < 4; wnd++) aCirc(cx - 58 * s + wnd * 30 * s, cy - 7 * s, 9 * s, '#bae6fd');
    aEll(cx - 88 * s, cy - 8 * s, 15 * s, 11 * s, '#1e3a5f'); // cockpit
    aLine(cx - 70 * s, cy + 16 * s, cx + 80 * s, cy + 16 * s, 7 * s, '#f59e0b');
    if (name) {
      ax.font = '900 25px system-ui, sans-serif';
      var label = '🛩 ' + name + "'s jet", w = ax.measureText(label).width + 30;
      aRR(cx - w / 2, cy - 96 * s, w, 40, 20); ax.fillStyle = 'rgba(76,29,149,.92)'; ax.fill();
      ax.lineWidth = 2.5; ax.strokeStyle = '#fbbf24'; ax.stroke();
      aText(label, cx, cy - 75 * s, 25, '#fff');
    }
  }

  function apDraw(now) {
    if (!ax) return;
    var t = apReduced ? 1.2 : now / 1000;
    var W = 1080, H = 1060;
    var flying = state.phase === 'flying', landed = state.phase === 'landed';
    ax.save();
    var apSpool = state.phase === 'boarding' && state.fuel > SETTINGS.fuelNeeded * 0.9 && !apReduced ? 2.2 : 0;
    var apWallNow = Date.now(); // shake/floaters stamped with Date.now(), rAF now is performance time
    if ((apWallNow < apShakeUntil || apSpool) && !apReduced) {
      var apShK = apWallNow < apShakeUntil ? Math.min(1, (apShakeUntil - apWallNow) / 650) : 0.4;
      var apMag = Math.max(apShakeMag * apShK, apSpool);
      ax.translate((Math.random() - .5) * apMag * 2, (Math.random() - .5) * apMag * 1.3);
    }
    var progress = flying ? Math.max(0, Math.min(1, 1 - (state.phaseEndsAt - apWallNow) / (SETTINGS.flightSeconds * 1000))) : landed ? 1 : 0;
    var lift = flying ? Math.sin(Math.min(1, progress * 1.15) * 1.45) : 0; // 0..~1 airborne
    if (landed) lift = 0;
    // --- sky
    var sky = ax.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2fb3f5'); sky.addColorStop(0.42, '#8fdcff'); sky.addColorStop(0.68, '#d8f4ff'); sky.addColorStop(1, '#fef3c7');
    ax.fillStyle = sky; ax.fillRect(0, 0, W, H);
    // smiling sun
    var sunX = 952, sunY = 104;
    for (var ray = 0; ray < 8; ray++) {
      var ra = ray / 8 * 6.2832 + t * 0.12;
      aLine(sunX + Math.cos(ra) * 66, sunY + Math.sin(ra) * 66, sunX + Math.cos(ra) * 88, sunY + Math.sin(ra) * 88, 9, 'rgba(251,191,36,.85)');
    }
    aCirc(sunX, sunY, 58, '#fde047'); aCirc(sunX, sunY, 58, 'rgba(251,191,36,.0)');
    ax.beginPath(); ax.arc(sunX, sunY, 58, 0, 6.2832); ax.lineWidth = 5; ax.strokeStyle = '#f59e0b'; ax.stroke();
    aCirc(sunX - 19, sunY - 8, 6, '#92400e'); aCirc(sunX + 19, sunY - 8, 6, '#92400e');
    ax.beginPath(); ax.arc(sunX, sunY + 6, 24, 0.3, 2.85); ax.lineWidth = 6; ax.strokeStyle = '#92400e'; ax.stroke();
    aEll(sunX - 34, sunY + 12, 11, 7, 'rgba(244,114,182,.65)'); aEll(sunX + 34, sunY + 12, 11, 7, 'rgba(244,114,182,.65)');
    // clouds (faster when flying)
    var cloudSpeed = 12 + lift * 130;
    for (var cl = 0; cl < 6; cl++) {
      var cxp = ((apRnd(cl * 7 + 1) * (W + 420) - t * cloudSpeed * (0.6 + cl * 0.14)) % (W + 420) + W + 420) % (W + 420) - 210;
      apCloud(cxp, 66 + apRnd(cl * 3) * 210 + lift * 60, 0.65 + apRnd(cl * 5) * 0.75, 0.92);
    }
    // birds
    for (var bd = 0; bd < 4; bd++) {
      var bx = ((bd * 290 + t * 34) % (W + 160)) - 80, by = 130 + bd * 44 + Math.sin(t * 2 + bd * 2) * 9;
      var flap = Math.sin(t * 9 + bd * 1.7) * 9;
      aLine(bx - 17, by - flap, bx, by, 4.5, 'rgba(12,74,110,.75)');
      aLine(bx, by, bx + 17, by - flap, 4.5, 'rgba(12,74,110,.75)');
    }
    // route arc while flying
    if (flying || landed) {
      ax.save(); ax.setLineDash([16, 14]); ax.lineWidth = 6; ax.strokeStyle = 'rgba(255,255,255,.9)';
      ax.beginPath(); ax.moveTo(70, 250); ax.quadraticCurveTo(540, 30, 990, 230); ax.stroke(); ax.restore();
      var rp = progress, rx = (1 - rp) * (1 - rp) * 70 + 2 * (1 - rp) * rp * 540 + rp * rp * 990;
      var ry = (1 - rp) * (1 - rp) * 250 + 2 * (1 - rp) * rp * 30 + rp * rp * 230;
      aCirc(rx, ry, 17, '#ea580c'); aCirc(rx, ry, 17, 'rgba(0,0,0,0)');
      ax.beginPath(); ax.arc(rx, ry, 17, 0, 6.2832); ax.lineWidth = 5; ax.strokeStyle = '#fff'; ax.stroke();
      aText('✈', rx, ry + 1, 22, '#fff');
      var dest = state.lastPostcard ? state.lastPostcard.destination : SETTINGS.defaultDestination;
      var flag = cityByName[dest] ? cityByName[dest].flag : '✈️';
      aCirc(70, 250, 13, '#0284c7'); aCirc(990, 230, 13, '#e11d48');
      ax.font = '900 34px system-ui, sans-serif';
      var dl = flag + ' ' + dest, dw = ax.measureText(dl).width + 44;
      aRR(990 - dw, 140, dw, 56, 28); ax.fillStyle = 'rgba(255,255,255,.95)'; ax.fill();
      ax.lineWidth = 4; ax.strokeStyle = '#f59e0b'; ax.stroke();
      aText(dl, 990 - dw / 2, 169, 34, '#9a3412');
    }
    var groundDrop = lift * 150; // ground falls away in flight
    // --- distant mountains + city + control tower
    ax.globalAlpha = 1 - lift * 0.55;
    aPoly([[0, 560 + groundDrop], [190, 380 + groundDrop], [360, 560 + groundDrop]], 'rgba(56,130,180,.5)');
    aPoly([[250, 560 + groundDrop], [470, 350 + groundDrop], [680, 560 + groundDrop]], 'rgba(45,110,165,.45)');
    aPoly([[430, 402 + groundDrop], [470, 350 + groundDrop], [512, 402 + groundDrop], [488, 388 + groundDrop], [470, 404 + groundDrop], [452, 388 + groundDrop]], 'rgba(255,255,255,.9)');
    for (var bld = 0; bld < 12; bld++) {
      var bw = 46 + apRnd(bld * 3) * 40, bh = 70 + apRnd(bld * 7) * 130, bx2 = 600 + bld * 42;
      ax.fillStyle = 'rgba(30,90,140,' + (0.35 + apRnd(bld) * 0.25) + ')';
      ax.fillRect(bx2, 585 + groundDrop - bh, bw * 0.8, bh);
      for (var wn = 0; wn < 6; wn++) if (apRnd(bld * 20 + wn) > 0.45) { ax.fillStyle = 'rgba(254,243,199,.85)'; ax.fillRect(bx2 + 6 + (wn % 3) * 13, 600 + groundDrop - bh + Math.floor(wn / 3) * 24, 8, 11); }
    }
    // control tower
    var twX = 1006, twBase = 600 + groundDrop;
    aPoly([[twX - 26, twBase], [twX - 15, twBase - 210], [twX + 15, twBase - 210], [twX + 26, twBase]], '#e2e8f0');
    aRR(twX - 44, twBase - 262, 88, 56, 10); ax.fillStyle = '#164e63'; ax.fill();
    aRR(twX - 44, twBase - 262, 88, 24, 10); ax.fillStyle = '#67e8f9'; ax.fill();
    aLine(twX, twBase - 262, twX, twBase - 300, 5, '#475569');
    aCirc(twX, twBase - 306, 8, Math.sin(t * 5) > 0 ? '#ef4444' : '#991b1b');
    ax.globalAlpha = 1;
    // --- terminal building (left, behind plane tail of queue)
    ax.globalAlpha = 1 - lift * 0.7;
    var termY = 300 + groundDrop;
    aRR(-30, termY, 400, 330, 22); ax.fillStyle = '#f1f5f9'; ax.fill();
    ax.lineWidth = 5; ax.strokeStyle = 'rgba(12,74,110,.45)'; ax.stroke();
    aRR(-30, termY, 400, 64, 22); ax.fillStyle = '#0369a1'; ax.fill();
    aText('✈ MYA AIRPORT', 168, termY + 33, 36, '#fff');
    for (var col = 0; col < 4; col++) for (var row = 0; row < 3; row++) {
      var gx = 18 + col * 92, gy = termY + 86 + row * 78;
      var glass = ax.createLinearGradient(gx, gy, gx + 74, gy + 60);
      glass.addColorStop(0, '#bae6fd'); glass.addColorStop(0.5, '#7dd3fc'); glass.addColorStop(1, '#38bdf8');
      aRR(gx, gy, 74, 60, 9); ax.fillStyle = glass; ax.fill();
      aLine(gx + 10, gy + 52, gx + 40, gy + 8, 7, 'rgba(255,255,255,.55)');
      if ((col + row) % 3 === 0) { aCirc(gx + 37, gy + 34, 13, 'rgba(12,74,110,.55)'); aEll(gx + 37, gy + 58, 17, 12, 'rgba(12,74,110,.55)'); }
    }
    ax.globalAlpha = 1;
    // --- tarmac
    var tarY = 628 + groundDrop;
    var tar = ax.createLinearGradient(0, tarY, 0, H);
    tar.addColorStop(0, '#94a3b8'); tar.addColorStop(0.25, '#cbd5e1'); tar.addColorStop(1, '#fef3c7');
    ax.fillStyle = tar; ax.fillRect(0, tarY, W, H - tarY);
    ax.fillStyle = 'rgba(255,255,255,.75)'; ax.fillRect(0, tarY, W, 8);
    for (var dash = 0; dash < 9; dash++) { ax.fillStyle = 'rgba(253,224,71,.9)'; ax.fillRect(30 + dash * 122 - (flying ? (t * 260) % 122 : 0), tarY + 96, 66, 11); }
    aText('GATE A1', 905, tarY + 52, 34, 'rgba(255,255,255,.8)');
    aEll(540, tarY + 58, 430, 34, 'rgba(8,47,73,' + (0.20 - lift * 0.12) + ')'); // plane shadow
    // cones
    [120, 330, 760, 965].forEach(function (cnx, ci) {
      var cny = tarY + 118 + (ci % 2) * 16;
      aPoly([[cnx - 20, cny], [cnx, cny - 52], [cnx + 20, cny]], '#f97316');
      aLine(cnx - 11, cny - 26, cnx + 11, cny - 26, 9, '#fff');
      aRR(cnx - 26, cny - 4, 52, 10, 4); ax.fillStyle = '#c2410c'; ax.fill();
    });
    // --- THE PLANE
    var planeY = 452 - lift * 168 + Math.sin(t * 1.8) * (flying ? 7 : 1.5);
    var tilt = flying ? -0.055 + Math.sin(t * 1.8) * 0.012 : landed ? 0.01 : 0;
    ax.save(); ax.translate(540, planeY); ax.rotate(tilt); ax.translate(-540, -planeY);
    // tail fin
    var tailG = ax.createLinearGradient(830, planeY - 230, 990, planeY);
    tailG.addColorStop(0, '#fb923c'); tailG.addColorStop(0.6, '#ea580c'); tailG.addColorStop(1, '#be123c');
    aPoly([[842, planeY - 58], [918, planeY - 238], [982, planeY - 238], [962, planeY - 40]], tailG);
    aText('★', 928, planeY - 168, 64, 'rgba(255,255,255,.95)');
    aPoly([[880, planeY + 66], [968, planeY + 128], [990, planeY + 104], [940, planeY + 52]], '#0369a1'); // rear winglet
    // fuselage
    var fus = ax.createLinearGradient(0, planeY - 105, 0, planeY + 105);
    fus.addColorStop(0, '#ffffff'); fus.addColorStop(0.45, '#f1f8fc'); fus.addColorStop(0.78, '#cfe8f5'); fus.addColorStop(1, '#8fc3dd');
    ax.beginPath();
    ax.moveTo(88, planeY + 6);
    ax.quadraticCurveTo(96, planeY - 92, 250, planeY - 100);
    ax.lineTo(880, planeY - 88);
    ax.quadraticCurveTo(972, planeY - 80, 972, planeY - 6);
    ax.quadraticCurveTo(972, planeY + 72, 860, planeY + 88);
    ax.lineTo(300, planeY + 100);
    ax.quadraticCurveTo(120, planeY + 96, 88, planeY + 6);
    ax.fillStyle = fus; ax.fill();
    ax.lineWidth = 5; ax.strokeStyle = 'rgba(3,105,161,.55)'; ax.stroke();
    // livery wave
    ax.save(); ax.clip();
    ax.beginPath(); ax.moveTo(60, planeY + 52);
    ax.quadraticCurveTo(360, planeY - 6, 640, planeY + 42);
    ax.quadraticCurveTo(850, planeY + 74, 990, planeY + 18);
    ax.lineTo(990, planeY + 120); ax.lineTo(60, planeY + 120); ax.closePath();
    var liv = ax.createLinearGradient(60, 0, 990, 0);
    liv.addColorStop(0, '#0284c7'); liv.addColorStop(0.55, '#0d9488'); liv.addColorStop(1, '#f97316');
    ax.fillStyle = liv; ax.fill();
    ax.beginPath(); ax.moveTo(60, planeY + 66);
    ax.quadraticCurveTo(380, planeY + 8, 660, planeY + 56);
    ax.quadraticCurveTo(860, planeY + 88, 990, planeY + 34);
    ax.lineWidth = 9; ax.strokeStyle = '#fbbf24'; ax.stroke();
    aEll(430, planeY - 84, 320, 30, 'rgba(255,255,255,.75)'); // top shine
    ax.restore();
    aText('MYA AIR', 560, planeY - 62, 44, '#075985');
    aText('✈', 408, planeY - 62, 40, '#ea580c');
    // door + stairs (boarding)
    aRR(196, planeY - 58, 56, 118, 16); ax.fillStyle = 'rgba(224,242,254,.9)'; ax.fill();
    ax.lineWidth = 4; ax.strokeStyle = 'rgba(3,105,161,.7)'; ax.stroke();
    aCirc(224, planeY - 28, 15, '#bae6fd'); aCirc(240, planeY + 8, 6, '#0369a1');
    if (!flying) {
      var stairTopY = planeY + 62, stairBotY = tarY + 66;
      aPoly([[196, stairTopY], [252, stairTopY], [150, stairBotY], [96, stairBotY]], '#e2e8f0');
      for (var stp = 0; stp < 6; stp++) {
        var sf = stp / 6;
        aLine(196 - 100 * sf, stairTopY + (stairBotY - stairTopY) * sf, 252 - 102 * sf, stairTopY + (stairBotY - stairTopY) * sf, 7, '#94a3b8');
      }
      aLine(196, stairTopY - 34, 96, stairBotY - 34, 7, '#0369a1');
      aLine(252, stairTopY - 34, 150, stairBotY - 34, 7, '#0369a1');
      aCirc(112, stairBotY + 12, 15, '#1f2937'); aCirc(140, stairBotY + 12, 15, '#1f2937');
    }
    // cockpit + captain
    ax.save();
    ax.beginPath(); ax.ellipse(168, planeY - 42, 52, 44, -0.15, 0, 6.2832); ax.clip();
    var cock = ax.createLinearGradient(116, planeY - 86, 220, planeY);
    cock.addColorStop(0, '#bae6fd'); cock.addColorStop(1, '#38bdf8');
    ax.fillStyle = cock; ax.fillRect(110, planeY - 92, 120, 100);
    var capName = state.captain ? state.captain.name : 'Captain';
    apFace(168, planeY - 34, 34, apLook(capName), t, 3, 0);
    // captain hat
    ax.beginPath(); ax.arc(168, planeY - 62, 36, 3.14, 6.28); ax.fillStyle = '#1e3a5f'; ax.fill();
    aEll(168, planeY - 62, 44, 10, '#111827');
    aText('★', 168, planeY - 78, 24, '#fbbf24');
    ax.restore();
    ax.beginPath(); ax.ellipse(168, planeY - 42, 52, 44, -0.15, 0, 6.2832);
    ax.lineWidth = 6; ax.strokeStyle = state.captain ? '#f59e0b' : '#075985'; ax.stroke();
    if (state.captain) {
      ax.font = '900 25px system-ui, sans-serif';
      var capLabel = '🧑‍✈️ ' + state.captain.name, capW = ax.measureText(capLabel).width + 30;
      aRR(168 - capW / 2, planeY - 152, capW, 42, 21); ax.fillStyle = 'rgba(30,58,95,.94)'; ax.fill();
      ax.lineWidth = 3; ax.strokeStyle = '#fbbf24'; ax.stroke();
      aText(capLabel, 168, planeY - 130, 25, '#fff');
    }
    // passenger windows with faces
    for (var wi = 0; wi < 9; wi++) {
      var wx = 316 + wi * 74, wy = planeY - 18;
      var pax = state.boarded[wi];
      ax.save();
      ax.beginPath(); ax.arc(wx, wy, 31, 0, 6.2832); ax.clip();
      var winG = ax.createLinearGradient(wx, wy - 31, wx, wy + 31);
      winG.addColorStop(0, '#e0f2fe'); winG.addColorStop(1, '#7dd3fc');
      ax.fillStyle = winG; ax.fillRect(wx - 32, wy - 32, 64, 64);
      if (pax) {
        apFace(wx, wy + 11, 23, apLook(pax.name), t, wi * 1.3, apLook(pax.name).mood);
        if (pax.firstClass) aText('👑', wx + 20, wy - 22, 26, '#f59e0b');
      } else {
        aRR(wx - 17, wy + 2, 34, 32, 9); ax.fillStyle = 'rgba(3,105,161,.4)'; ax.fill(); // empty seat
        aLine(wx - 20, wy - 24, wx + 4, wy + 18, 7, 'rgba(255,255,255,.6)');
      }
      ax.restore();
      ax.beginPath(); ax.arc(wx, wy, 31, 0, 6.2832);
      ax.lineWidth = pax && pax.firstClass ? 7 : 5;
      ax.strokeStyle = pax && pax.firstClass ? '#f59e0b' : 'rgba(3,105,161,.65)'; ax.stroke();
    }
    if (state.boarded.length > 9) aText('+' + (state.boarded.length - 9) + ' aboard', 900, planeY - 18, 27, '#075985');
    // wing + engines
    var wingG = ax.createLinearGradient(430, planeY + 40, 700, planeY + 190);
    wingG.addColorStop(0, '#e8f4fa'); wingG.addColorStop(1, '#7fb6d4');
    aPoly([[462, planeY + 56], [652, planeY + 56], [798, planeY + 208], [712, planeY + 222], [540, planeY + 108]], wingG);
    ax.beginPath(); ax.moveTo(462, planeY + 56); ax.lineTo(652, planeY + 56); ax.lineTo(798, planeY + 208); ax.lineTo(712, planeY + 222); ax.lineTo(540, planeY + 108); ax.closePath();
    ax.lineWidth = 4; ax.strokeStyle = 'rgba(3,105,161,.5)'; ax.stroke();
    aLine(556, planeY + 96, 736, planeY + 202, 5, 'rgba(3,105,161,.4)');
    aPoly([[766, planeY + 172], [798, planeY + 208], [768, planeY + 224], [740, planeY + 192]], '#ea580c'); // winglet
    [592, 706].forEach(function (ex, ei) {
      var ey = planeY + 140 + ei * 30;
      aEll(ex, ey, 46, 34, '#e2e8f0');
      ax.beginPath(); ax.ellipse(ex, ey, 46, 34, 0, 0, 6.2832); ax.lineWidth = 4; ax.strokeStyle = 'rgba(3,105,161,.55)'; ax.stroke();
      aCirc(ex - 22, ey, 23, '#164e63');
      for (var bl = 0; bl < 6; bl++) {
        var ba = bl / 6 * 6.2832 + t * (flying ? 22 : 3);
        aLine(ex - 22, ey, ex - 22 + Math.cos(ba) * 19, ey + Math.sin(ba) * 19, 6, '#a5f3fc');
      }
      aCirc(ex - 22, ey, 6, '#f8fafc');
      aLine(ex + 30, ey + 12, ex + 86, ey + 16, 8, 'rgba(255,255,255,.65)');
    });
    // wheels (retract in flight)
    if (lift < 0.55) {
      [[300, 0], [505, 1]].forEach(function (wh) {
        var wy2 = planeY + 128 + wh[1] * 14;
        aLine(wh[0], planeY + 84, wh[0], wy2, 11, '#475569');
        aCirc(wh[0], wy2 + 16, 24, '#1f2937'); aCirc(wh[0], wy2 + 16, 11, '#cbd5e1'); aCirc(wh[0], wy2 + 16, 4, '#475569');
      });
    }
    aCirc(540, planeY - 104, 8, Math.sin(t * 6) > 0 ? '#ef4444' : '#991b1b'); // beacon
    aCirc(96, planeY + 8, 7, '#22c55e'); aCirc(968, planeY - 6, 7, '#ef4444');
    ax.restore();
    // private jets alongside
    state.privateJets.slice(0, 3).forEach(function (jet, ji) {
      var jx = 300 + ji * 300 + Math.sin(t * 0.7 + ji * 2.1) * 36;
      var jy = (flying ? 300 : 218) + ji * 66 + Math.sin(t * 1.6 + ji * 2) * 13 - lift * 60;
      apMiniJet(jx, jy, 0.82, jet.viewer.name, t);
    });
    // fuel truck (drives in on medium gift)
    var truckP = now < apTruckUntil ? Math.min(1, 1 - (apTruckUntil - now) / 3800) : 0;
    if (truckP > 0 && !flying) {
      var trX = 1180 - Math.sin(Math.min(1, truckP * 1.25) * 1.57) * 330;
      var trY = tarY + 92;
      aEll(trX, trY + 52, 130, 16, 'rgba(8,47,73,.3)');
      aRR(trX - 128, trY - 66, 168, 88, 26); ax.fillStyle = '#f8fafc'; ax.fill();
      ax.lineWidth = 4; ax.strokeStyle = '#94a3b8'; ax.stroke();
      aText('⛽ FUEL', trX - 44, trY - 22, 32, '#c2410c');
      aRR(trX + 44, trY - 52, 76, 74, 14); ax.fillStyle = '#f97316'; ax.fill();
      aRR(trX + 58, trY - 44, 48, 36, 8); ax.fillStyle = '#bae6fd'; ax.fill();
      apFace(trX + 82, trY - 26, 17, apLook('Driver'), t, 8, 0);
      aCirc(trX - 78, trY + 34, 24, '#1f2937'); aCirc(trX - 78, trY + 34, 11, '#cbd5e1');
      aCirc(trX + 78, trY + 34, 24, '#1f2937'); aCirc(trX + 78, trY + 34, 11, '#cbd5e1');
      // hose to wing + fuel droplets
      ax.beginPath(); ax.moveTo(trX - 110, trY - 40);
      ax.quadraticCurveTo(trX - 220, trY - 130, 612, planeY + 96);
      ax.lineWidth = 11; ax.strokeStyle = '#334155'; ax.stroke();
      for (var fd = 0; fd < 6; fd++) {
        var fp = (t * 1.4 + fd / 6) % 1;
        var fx2 = (1 - fp) * (1 - fp) * (trX - 110) + 2 * (1 - fp) * fp * (trX - 220) + fp * fp * 612;
        var fy2 = (1 - fp) * (1 - fp) * (trY - 40) + 2 * (1 - fp) * fp * (trY - 130) + fp * fp * (planeY + 96);
        aCirc(fx2, fy2, 8, '#fbbf24');
      }
    }
    // luggage cart + bags
    if (!flying) {
      var cartX = 852, cartY = tarY + 118;
      aRR(cartX - 86, cartY - 44, 172, 62, 10); ax.fillStyle = 'rgba(226,232,240,.92)'; ax.fill();
      ax.lineWidth = 4; ax.strokeStyle = '#64748b'; ax.stroke();
      [[-52, '#e11d48'], [0, '#0284c7'], [52, '#d97706']].forEach(function (bg2) {
        aRR(cartX + bg2[0] - 26, cartY - 72, 52, 44, 8); ax.fillStyle = bg2[1]; ax.fill();
        aLine(cartX + bg2[0] - 12, cartY - 72, cartX + bg2[0] - 12, cartY - 86, 6, '#475569');
        aLine(cartX + bg2[0] + 12, cartY - 72, cartX + bg2[0] + 12, cartY - 86, 6, '#475569');
      });
      aCirc(cartX - 58, cartY + 30, 17, '#1f2937'); aCirc(cartX + 58, cartY + 30, 17, '#1f2937');
      aLine(cartX - 86, cartY + 4, cartX - 128, cartY + 22, 8, '#64748b');
    }
    // ground crew marshaller with wands near nose
    if (!flying) {
      var crew = { name: 'Crew' }, crewLook = apLook('Crew');
      var crewX = 128, crewFeet = tarY + 150;
      apTraveller(crewX, crewFeet, 168, crew, t, { wave: true, mood: 0, noBag: true });
      aRR(crewX - 26, crewFeet - 128, 52, 44, 10); ax.fillStyle = 'rgba(249,115,22,.92)'; ax.fill();
      aLine(crewX - 26, crewFeet - 106, crewX + 26, crewFeet - 106, 8, '#fde047');
      var wandA = Math.sin(t * 4.5) * 0.5;
      aLine(crewX - 44, crewFeet - 158, crewX - 44 + Math.sin(wandA) * 34, crewFeet - 196, 9, '#f97316');
      aCirc(crewX - 44 + Math.sin(wandA) * 34, crewFeet - 198, 8, '#fdba74');
    }
    // --- foreground queue at security gate
    var floorY = 806;
    var floorG = ax.createLinearGradient(0, floorY, 0, H);
    floorG.addColorStop(0, 'rgba(255,251,235,.0)'); floorG.addColorStop(0.35, 'rgba(255,243,199,.88)'); floorG.addColorStop(1, '#fde68a');
    ax.fillStyle = floorG; ax.fillRect(0, floorY, W, H - floorY);
    // security arch (right) + gate sign
    var archX = 962;
    aRR(archX - 66, 800, 20, 196, 9); ax.fillStyle = '#475569'; ax.fill();
    aRR(archX + 46, 800, 20, 196, 9); ax.fillStyle = '#475569'; ax.fill();
    aRR(archX - 76, 762, 172, 48, 14); ax.fillStyle = '#164e63'; ax.fill();
    aText('🛂 GATE A1', archX + 10, 787, 28, '#a5f3fc');
    for (var lamp = 0; lamp < 3; lamp++) aCirc(archX - 30 + lamp * 40, 826, 9, Math.sin(t * 4 + lamp * 2.1) > 0 ? '#22c55e' : '#14532d');
    aRR(archX - 62, 936, 148, 60, 12); ax.fillStyle = '#334155'; ax.fill();
    aRR(archX - 40, 880, 62, 58, 10); ax.fillStyle = '#0d9488'; ax.fill();
    aLine(archX - 24, 880, archX - 24, 862, 7, '#475569'); aLine(archX + 6, 880, archX + 6, 862, 7, '#475569');
    aCirc(archX - 9, 908, 13, '#fef08a'); aText('✈', archX - 9, 909, 17, '#0369a1');
    for (var belt = 0; belt < 4; belt++) aLine(archX - 50 + belt * 36, 952, archX - 50 + belt * 36, 982, 6, 'rgba(255,255,255,.35)');

    // rope barrier posts
    [70, 330, 590, 850].forEach(function (postX) {
      aLine(postX, 1006, postX, 928, 9, '#92400e'); aCirc(postX, 922, 12, '#fbbf24');
      aEll(postX, 1010, 26, 8, '#78350f');
    });
    ax.beginPath(); ax.moveTo(70, 934);
    [330, 590, 850].forEach(function (postX) { ax.quadraticCurveTo(postX - 130, 972, postX, 934); });
    ax.lineWidth = 9; ax.strokeStyle = '#b91c1c'; ax.stroke();
    // queue characters (front = left, nearest gate)
    var shownQ = state.queue.slice(0, 7);
    shownQ.forEach(function (trav, i) {
      var qx2 = 205 + i * 112;
      var qh = 228 - i * 5;
      apTraveller(qx2, 1018, qh, trav, t, { wave: i === 0 || trav.newFlyer, hop: state.fuel >= SETTINGS.fuelNeeded, mood: trav.bubble ? 1 : Date.now() - apLastEventAt > 25000 ? 2 : null });
      apNameTag(qx2, 1018 - qh - 34 - (i % 2) * 52, trav, i + 1);
      if (trav.bubble) {
        ax.font = '800 24px system-ui, sans-serif';
        var bt = '“' + (trav.bubble.length > 16 ? trav.bubble.slice(0, 16) + '…' : trav.bubble) + '”';
        var bw2 = Math.min(270, ax.measureText(bt).width + 30);
        var bubY = 1018 - qh - 118 - (i % 2) * 52;
        aRR(qx2 - bw2 / 2, bubY - 24, bw2, 48, 18); ax.fillStyle = 'rgba(255,255,255,.96)'; ax.fill();
        ax.lineWidth = 3; ax.strokeStyle = 'rgba(3,105,161,.5)'; ax.stroke();
        aPoly([[qx2 - 10, bubY + 22], [qx2 + 14, bubY + 22], [qx2, bubY + 42]], 'rgba(255,255,255,.96)');
        aText(bt, qx2, bubY + 1, 24, '#334155');
      }
    });
    if (state.queue.length > shownQ.length) {
      aRR(836, 880, 196, 54, 16); ax.fillStyle = 'rgba(154,52,18,.94)'; ax.fill();
      aText('+' + (state.queue.length - shownQ.length) + ' in queue', 934, 908, 28, '#fff7ed');
    }
    if (!state.queue.length && !flying) {
      aRR(300, 872, 480, 62, 31); ax.fillStyle = 'rgba(255,255,255,.95)'; ax.fill();
      ax.lineWidth = 4; ax.strokeStyle = '#f59e0b'; ax.stroke();
      aText(state.boarded.length ? '✈ All aboard — likes fill the tank!' : '💬 Comment to board the plane!', 540, 904, 31, '#9a3412');
    }
    if (flying) {
      aRR(290, 872, 500, 62, 31); ax.fillStyle = 'rgba(8,47,73,.9)'; ax.fill();
      aText('✈ In flight — comment to queue next!', 540, 904, 30, '#e0f2fe');
    }
    // boarding walk-up animation (last boarded climbs stairs)
    if (apBoardAnim && !flying) {
      var bp = (now - apBoardAnim.at) / 1300;
      if (bp >= 1) apBoardAnim = null;
      else {
        var bx3 = 168 + (224 - 168) * bp, by3 = 1018 - (1018 - (planeY + 66)) * bp * bp;
        apTraveller(bx3, by3, 228 - bp * 90, apBoardAnim.trav, t, { walk: true, wave: bp > 0.6, mood: 1 });
      }
    }
    // speech bubbles (votes / reactions)
    apBubbles = apBubbles.filter(function (b) {
      b.life += 1 / 60;
      var by4 = b.y - b.life * 38, alpha = Math.max(0, 1 - b.life / 2.4);
      ax.globalAlpha = alpha;
      ax.font = '900 28px system-ui, sans-serif';
      var w2 = Math.min(430, ax.measureText(b.text).width + 42);
      aRR(b.x - w2 / 2, by4 - 32, w2, 60, 20); ax.fillStyle = 'rgba(255,255,255,.96)'; ax.fill();
      ax.lineWidth = 3; ax.strokeStyle = '#f59e0b'; ax.stroke();
      aPoly([[b.x - 13, by4 + 26], [b.x + 15, by4 + 26], [b.x, by4 + 50]], 'rgba(255,255,255,.96)');
      aText(b.text, b.x, by4 - 1, 28, '#7c2d12');
      ax.globalAlpha = 1;
      return b.life < 2.4;
    });
    // particles
    apParts = apParts.filter(function (p) {
      p.life += 1 / 60; p.x += p.vx / 60; p.y += p.vy / 60; p.vy += 260 / 60; p.rot += p.vr / 60;
      var a = Math.max(0, 1 - p.life / p.ttl);
      ax.save(); ax.globalAlpha = a; ax.translate(p.x, p.y); ax.rotate(p.rot);
      if (p.kind === 'heart') {
        ax.beginPath(); ax.moveTo(0, p.size * 0.8);
        ax.bezierCurveTo(-p.size * 1.5, -p.size * 0.4, -p.size * 0.4, -p.size * 1.3, 0, -p.size * 0.4);
        ax.bezierCurveTo(p.size * 0.4, -p.size * 1.3, p.size * 1.5, -p.size * 0.4, 0, p.size * 0.8);
        ax.fillStyle = p.col; ax.fill();
      } else if (p.kind === 'star') {
        ax.beginPath();
        for (var sp = 0; sp < 8; sp++) { var aa = sp / 8 * 6.2832, rad = sp % 2 ? p.size * 0.45 : p.size * 1.25; ax.lineTo(Math.cos(aa) * rad, Math.sin(aa) * rad); }
        ax.closePath(); ax.fillStyle = p.col; ax.fill();
      } else if (p.kind === 'drop') { aEll(0, 0, p.size * 0.55, p.size * 0.85, p.col); }
      else { ax.fillStyle = p.col; ax.fillRect(-p.size * 0.7, -p.size * 0.4, p.size * 1.4, p.size * 0.8); }
      ax.restore();
      return p.life < p.ttl;
    });
    // --- reaction detection (state deltas only)
    if (state.queue.length > apSeen.queue) {
      var nt = state.queue[state.queue.length - 1];
      if (nt) apBubbles = [{ x: 400 + Math.random() * 300, y: 664, text: '🧳 ' + nt.name + ' joined the queue!', life: 0 }];
      apBurst(240, 820, 14, ['#fbbf24', '#7dd3fc', '#f472b6'], 'star', 0.9);
    }
    apSeen.queue = state.queue.length;
    if (state.boarded.length > apSeen.boarded) {
      var bt2 = state.boarded[state.boarded.length - 1];
      if (bt2) apBoardAnim = { trav: bt2, at: now };
      apBurst(230, planeY, 22, ['#86efac', '#fde68a', '#7dd3fc'], 'star', 1.1);
    }
    apSeen.boarded = state.boarded.length;
    if (state.fuel > apSeen.fuel + 90) { apTruckUntil = now + 3800; apBurst(640, planeY + 90, 18, ['#fbbf24', '#f97316'], 'drop', 1.0); }
    else if (state.fuel > apSeen.fuel + 4) apBurst(640, planeY + 80, 7, ['#f472b6', '#fb7185'], 'heart', 0.7);
    apSeen.fuel = state.fuel;
    var capNow = state.captain ? state.captain.name : null;
    if (capNow !== apSeen.captain) {
      apSeen.captain = capNow;
      if (capNow) { apBurst(168, planeY - 60, 26, ['#fbbf24', '#fff7ed', '#7dd3fc'], 'star', 1.2); apBubbles = [{ x: 360, y: 240, text: '🧑‍✈️ ' + capNow + ' is captain!', life: 0 }]; }
    }
    if (state.privateJets.length > apSeen.jets) {
      var nj = state.privateJets[state.privateJets.length - 1];
      apBurst(540, 240, 34, ['#a78bfa', '#fbbf24', '#f472b6', '#7dd3fc'], 'confetti', 1.5);
      if (nj) apBubbles = [{ x: 540, y: 150, text: '🛩️ ' + nj.viewer.name + "'s private jet!", life: 0 }];
    }
    apSeen.jets = state.privateJets.length;
    // floating score text (top layer)
    apFloaters = apFloaters.filter(function (f) { return apWallNow - f.at < 1550; });
    apFloaters.forEach(function (f) {
      var age = (apWallNow - f.at) / 1550;
      var pop = age < 0.16 ? 0.6 + age / 0.16 * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      ax.save(); ax.translate(f.x, f.y - age * 108); ax.scale(pop, pop);
      ax.globalAlpha = age > 0.72 ? 1 - (age - 0.72) / 0.28 : 1;
      ax.font = '900 ' + f.size + 'px system-ui, sans-serif'; ax.textAlign = 'center';
      ax.lineWidth = 9; ax.strokeStyle = 'rgba(8,47,73,.88)'; ax.strokeText(f.text, 0, 0);
      ax.fillStyle = f.color; ax.fillText(f.text, 0, 0); ax.restore();
    });
    ax.restore();
    var lead = leadingCity();
    var leadNow = lead ? lead.name : null;
    if (leadNow !== apSeen.leader) {
      apSeen.leader = leadNow;
      if (leadNow) apBubbles = [{ x: 540, y: 664, text: '🗳️ ' + (cityByName[leadNow] ? cityByName[leadNow].flag + ' ' : '') + leadNow + ' is leading!', life: 0 }];
    }
    if (state.phase !== apSeen.phase) {
      apSeen.phase = state.phase;
      if (state.phase === 'flying') apBurst(540, 420, 46, ['#ffffff', '#fbbf24', '#7dd3fc', '#f472b6'], 'confetti', 1.7);
      if (state.phase === 'landed') apBurst(540, 380, 60, ['#fbbf24', '#86efac', '#f472b6', '#7dd3fc'], 'confetti', 1.8);
    }
  }
  if (ax) {
    var apLastFrame = 0;
    var apLoop = function (now) { if (now - apLastFrame >= 33) { apLastFrame = now; try { apDraw(now); } catch (e) { /* art must never break the game */ } } requestAnimationFrame(apLoop); };
    requestAnimationFrame(apLoop);
  }

  // ------------------------------------------------------------ boot
  render();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Tokyo!' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'Paris please' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Tokyo' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 60 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 2500 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'Bali!' }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'Paris' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'so excited!!' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = leadingCity();
      return {
        game: SETTINGS.gameId, flight: state.flight, phase: state.phase,
        fuel: Math.round(state.fuel), fuelNeeded: SETTINGS.fuelNeeded, nextFuel: Math.round(state.nextFuel),
        queue: state.queue.length, boarded: state.boarded.length,
        leader: top ? top.name : null, leaderVotes: top ? top.count : 0,
        votes: Object.keys(state.votes).length,
        captain: state.captain ? state.captain.name : null,
        firstClass: state.queue.concat(state.boarded).filter(function (t) { return t.firstClass; }).length,
        privateJets: state.privateJets.length,
        ranks: state.ranks, totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        events: state.events,
        lastDestination: state.lastPostcard ? state.lastPostcard.destination : null
      };
    },
    reset: function () {
      state.flight = 1;
      state.phase = 'boarding';
      state.fuel = 0;
      state.nextFuel = 0;
      state.queue = [];
      state.boarded = [];
      state.captain = null;
      state.privateJets = [];
      state.votes = {};
      state.votesByViewer = {};
      state.nextVotes = {}; state.nextVotesByViewer = {};
      state.nextCaptain = null; state.nextJets = [];
      state.ranks = {};
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.events = 0;
      state.lastPostcard = null;
      state.lastBoardedAt = Date.now();
      overlayEl.classList.add('hidden');
      planeEl.classList.remove('ap-takeoff');
      store.clear();
      render();
    }
  });
})();
