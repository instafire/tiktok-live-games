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
    fuelBar.set(state.fuel, SETTINGS.fuelNeeded);
    fuelBar.setLabel(state.phase === 'boarding' ? '⛽ FUEL' : '⛽ FUEL (next flight: ' + TikLive.fmtNum(state.nextFuel) + ')');

    // vote leaderboard, top 3
    var votes = state.phase === 'boarding' ? state.votes : state.nextVotes;
    var top = Object.keys(votes).map(function (n) {
      return { name: n, count: votes[n].count, firstAt: votes[n].firstAt };
    }).sort(function (a, b) { return b.count - a.count || a.firstAt - b.firstAt; }).slice(0, 3);
    voteListEl.innerHTML = top.length
      ? top.map(function (v, i) {
        return '<span class="ap-vote-chip' + (i === 0 ? ' ap-vote-lead' : '') + '">' + (i + 1) + '. ' +
          cityByName[v.name].flag + ' ' + TikLive.escapeHtml(v.name) + ' — ' + v.count + ' vote' + (v.count > 1 ? 's' : '') + '</span>';
      }).join('')
      : '<span class="ap-vote-none">No votes yet — comment a city name to vote!</span>';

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
    state.events++;
    var text = (ev.text || '').trim();
    var city = matchCity(text);
    var found = findTraveller(ev.viewer.name);
    if (!found) {
      var t = addTraveller(ev.viewer, false);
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
    var n = ev.count || 1;
    state.totalLikes += n;
    state.events++;
    addFuel(n * SETTINGS.likeFuel);
    render();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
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
          feed.push({ viewer: ev.viewer, text: '⚡ FAST TRACK! Jumped to the front of the queue!' });
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          // BOTH jobs fire: fuel truck + first-class seat
          addFuel(SETTINGS.fuelTruckFuel);
          var f = findTraveller(ev.viewer.name);
          var trav = f ? f.t : addTraveller(ev.viewer, false);
          trav.firstClass = true;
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
            feed.push({ viewer: ev.viewer, text: '🛩️ PRIVATE JET! ' + ev.viewer.name + ' takes off in their own jet alongside the plane!' });
            TikLive.audio.fanfare();
          } else {
            var cf = findTraveller(ev.viewer.name);
            var cap = cf ? cf.t : addTraveller(ev.viewer, true);
            var seat = { name: cap.name, photoUrl: cap.photoUrl, color: cap.color };
            if (state.phase === 'boarding') state.captain = seat;
            else state.nextCaptain = seat;
            if (cf && cf.list === 'queue') { state.queue.splice(cf.index, 1); state.queue.unshift(cap); }
            feed.push({ viewer: ev.viewer, text: '🧑‍✈️ CAPTAIN\'S SEAT! ' + ev.viewer.name + ' is flying the plane!' });
            TikLive.audio.fanfare();
          }
        }
        render();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    state.events++;
    var f = findTraveller(ev.viewer.name);
    var t = f ? f.t : addTraveller(ev.viewer, false);
    t.newFlyer = true;
    feed.push({ viewer: ev.viewer, text: 'followed — new flyer badge! ✈️' });
    render();
  });
  TikLive.on('share', function (ev) {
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
    state.events++;
    feed.push({ viewer: ev.viewer, text: 'joined the terminal! Comment to board ✈️' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes boarding
    var now = Date.now();
    if (state.phase === 'boarding') {
      if (state.queue.length && now - state.lastBoardedAt >= SETTINGS.boardingIntervalMs) {
        state.lastBoardedAt = now;
        var t = state.queue.shift();
        state.boarded.push(t);
        feed.push({ viewer: { name: t.name, photoUrl: t.photoUrl }, text: 'boarded! 🛫 Seat ' + state.boarded.length });
        TikLive.audio.beep(880, 120);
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
