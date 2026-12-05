/* Animal Run — a country race: gifts make your country's animal sprint. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '010-animal-run',
    trackLength: 1000,            // track length in units; ?track=N overrides at boot
    sprintSmall: 25,              // small gift: short sprint (velocity impulse)
    sprintMedium: 70,             // medium gift: long sprint
    sprintLarge: 130,             // large gift: sprint + speed boost
    largeBoostRate: 30,           // large gift: extra units/sec for boostSeconds
    largeBoostSeconds: 5,         // large gift speed-boost duration
    likeHopEvery: 50,             // every 50 likes for a country = small hop forward
    likeHopDistance: 15,          // hop distance in units
    followSprint: 70,             // follow = sprint for your country (medium strength)
    giftCooldownMs: 1000,         // 1s per-viewer cooldown on gift sprints
    maxLanes: 6,                  // cap on visible lanes; extra countries join as supporters
    idleJogAfterMs: 60000,        // no gifts for 60s -> all animals jog slowly so a race finishes
    idleJogSeconds: 120,          // idle jog crosses the track in ~120s
    resultsSeconds: 10,           // results screen length before the next race
    singleRaceTargetSeconds: 150, // one-country race: par time to beat the clock
    countries: [ // country -> animal (expose the list as a setting)
      { code: 'BRA', name: 'Brazil', flag: '🇧🇷', animal: 'Jaguar', emoji: '🐆', color: '#009739', aliases: ['brazil', 'brasil', 'bra'] },
      { code: 'USA', name: 'United States', flag: '🇺🇸', animal: 'Mustang', emoji: '🐎', color: '#B22234', aliases: ['usa', 'us', 'america', 'united states', 'u.s.', 'u.s.a'] },
      { code: 'CAN', name: 'Canada', flag: '🇨🇦', animal: 'Moose', emoji: '🫎', color: '#FF0000', aliases: ['canada', 'can'] },
      { code: 'GBR', name: 'United Kingdom', flag: '🇬🇧', animal: 'Bulldog', emoji: '🐶', color: '#012169', aliases: ['uk', 'england', 'britain', 'great britain', 'gb', 'united kingdom'] },
      { code: 'FRA', name: 'France', flag: '🇫🇷', animal: 'Rooster', emoji: '🐓', color: '#0055A4', aliases: ['france', 'fra'] },
      { code: 'DEU', name: 'Germany', flag: '🇩🇪', animal: 'Wolf', emoji: '🐺', color: '#111111', aliases: ['germany', 'deutschland', 'deu'] },
      { code: 'JPN', name: 'Japan', flag: '🇯🇵', animal: 'Fox', emoji: '🦊', color: '#BC002D', aliases: ['japan', 'jpn'] },
      { code: 'AUS', name: 'Australia', flag: '🇦🇺', animal: 'Kangaroo', emoji: '🦘', color: '#00247D', aliases: ['australia', 'aus', 'aussie'] },
      { code: 'IND', name: 'India', flag: '🇮🇳', animal: 'Tiger', emoji: '🐅', color: '#FF9933', aliases: ['india', 'ind'] },
      { code: 'MEX', name: 'Mexico', flag: '🇲🇽', animal: 'Coyote', emoji: '🐕', color: '#006847', aliases: ['mexico', 'méxico', 'mex'] }
    ]
  };

  // ?track=N overrides the track length (units) at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var trackOverride = parseInt(params.get('track') || '', 10);
  if (trackOverride > 0) SETTINGS.trackLength = trackOverride;

  // ------------------------------------------------------------ state
  var countryByCode = {};
  SETTINGS.countries.forEach(function (c) { countryByCode[c.code] = c; });

  var state = {
    race: 1,
    phase: 'racing', // racing | results
    raceStartedAt: Date.now(),
    raceElapsed: 0,
    resultsLeft: 0,
    lanes: {},       // code -> {pos, vel, boostUntil, likes, hops, supporters:{name:viewer}, gifters:{name:{viewer,points}}}
    laneOrder: [],
    viewers: {},     // name -> {country, warned}
    adopted: {},     // country code -> lane code it supports (when lanes are full)
    wins: {},        // code -> championship wins
    totalGifts: 0,
    totalLikes: 0,
    lastGiftAt: Date.now(),
    lastWinners: []
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);

  var trackEl = document.getElementById('ar-track');
  var tallyEl = document.getElementById('ar-tally');
  var statusEl = document.getElementById('ar-status');
  var raceEl = document.getElementById('ar-race');
  var clockEl = document.getElementById('ar-clock');
  var targetEl = document.getElementById('ar-target');
  var overlayEl = document.getElementById('ar-overlay');
  document.getElementById('ar-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function parseCountry(text) {
    if (!text) return null;
    var t = text.toLowerCase();
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      var c = SETTINGS.countries[i];
      if (t.indexOf(c.flag) !== -1) return c.code;
      for (var j = 0; j < c.aliases.length; j++) {
        var a = c.aliases[j];
        if (a.length <= 2) {
          if (new RegExp('(^|[^a-z])' + a.replace('.', '\\.') + '([^a-z]|$)').test(t)) return c.code;
        } else if (t.indexOf(a) !== -1) return c.code;
      }
    }
    return null;
  }
  function laneFor(code) {
    if (state.lanes[code]) return code;
    return state.adopted[code] || null;
  }
  function ensureLane(code) {
    if (laneFor(code)) return laneFor(code);
    if (state.laneOrder.length < SETTINGS.maxLanes) {
      state.lanes[code] = { pos: 0, vel: 0, boostUntil: 0, likes: 0, hops: 0, supporters: {}, gifters: {} };
      state.laneOrder.push(code);
      buildTrack();
      return code;
    }
    // lanes full: join as a supporter of the lane with the fewest supporters
    var best = null;
    state.laneOrder.forEach(function (lc) {
      var n = Object.keys(state.lanes[lc].supporters).length;
      if (!best || n < Object.keys(state.lanes[best].supporters).length) best = lc;
    });
    state.adopted[code] = best;
    return best;
  }
  function addSupporter(viewer, code) {
    var lane = ensureLane(code);
    state.lanes[lane].supporters[viewer.name] = viewer;
    return lane;
  }
  function sprint(code, impulse, viewer, points) {
    var lane = state.lanes[code];
    if (!lane || state.phase !== 'racing') return;
    lane.vel += impulse;
    if (viewer) {
      lane.call = viewer.name + (points >= 25 ? ' · MEGA SPRINT' : ' · SPRINT');
      lane.callUntil = Date.now() + 2300;
    }
    if (viewer && points) {
      var g = lane.gifters[viewer.name] || { viewer: viewer, points: 0 };
      g.points += points;
      lane.gifters[viewer.name] = g;
    }
    state.lastGiftAt = Date.now();
    renderTrack();
  }

  // ------------------------------------------------------------ rendering
  function buildTrack() {
    trackEl.innerHTML = '';
    state.laneOrder.forEach(function (code) {
      var c = countryByCode[code];
      var lane = TikLive.el('div', 'ar-lane');
      lane.id = 'ar-lane-' + code;
      lane.style.setProperty('--lane-color', c.color);
      lane.innerHTML =
        '<div class="ar-lane-head"><span class="ar-lane-flag">' + c.flag + '</span>' +
        '<span class="ar-lane-name">' + TikLive.escapeHtml(c.name) + ' — ' + TikLive.escapeHtml(c.animal) + '</span>' +
        '<span class="ar-lane-pct">0%</span></div>' +
        '<div class="ar-lane-track"><div class="ar-lane-fill" style="background:' + c.color + '"></div>' +
        '<div class="ar-lane-animal"><span class="ar-dust"></span><span class="ar-runner">' + c.emoji + '</span></div>' +
        '<div class="ar-lane-finish" aria-hidden="true"></div><span class="ar-lane-call"></span></div>' +
        '<div class="ar-lane-supporters"></div>';
      trackEl.appendChild(lane);
    });
    renderTally();
  }
  function renderTrack() {
    var now = Date.now();
    var order = state.laneOrder.slice().sort(function (a, b) { return state.lanes[b].pos - state.lanes[a].pos; });
    state.laneOrder.forEach(function (code) {
      var lane = state.lanes[code];
      var row = document.getElementById('ar-lane-' + code);
      if (!row) return;
      var pct = Math.min(100, (lane.pos / SETTINGS.trackLength) * 100);
      row.querySelector('.ar-lane-pct').textContent = '#' + (order.indexOf(code) + 1) + '  ·  ' + Math.floor(pct) + '%';
      row.querySelector('.ar-lane-fill').style.width = pct + '%';
      var runner = row.querySelector('.ar-lane-animal');
      runner.style.setProperty('--position', pct + '%');
      row.classList.toggle('ar-moving', state.phase === 'racing' && lane.moving > 1);
      row.classList.toggle('ar-boosted', state.phase === 'racing' && lane.boostUntil > now);
      row.classList.toggle('ar-hopping', lane.hopUntil > now);
      row.classList.toggle('ar-leading', order[0] === code && lane.pos > 0);
      row.querySelector('.ar-lane-call').textContent = lane.callUntil > now ? lane.call : '';

      var sup = row.querySelector('.ar-lane-supporters');
      var names = Object.keys(lane.supporters).slice(0, 6);
      var count = Object.keys(lane.supporters).length;
      var signature = JSON.stringify(names.map(function (name) { return [name, lane.supporters[name].photoUrl]; })) + count;
      if (sup.dataset.viewers === signature) return;
      sup.dataset.viewers = signature;
      sup.innerHTML = names.map(function (n) {
        return '<span class="ar-sup">' + TikLive.avatarHTML(lane.supporters[n], 34) + ' ' + TikLive.escapeHtml(n) + '</span>';
      }).join('') + (Object.keys(lane.supporters).length > 6 ? '<span class="ar-sup-more">+' + (Object.keys(lane.supporters).length - 6) + ' more</span>' : '');
    });
  }
  function renderTally() {
    var rows = Object.keys(state.wins).map(function (code) {
      return { code: code, wins: state.wins[code] };
    }).sort(function (a, b) { return b.wins - a.wins; });
    tallyEl.innerHTML = rows.length
      ? '<span class="ar-tally-label">🏆 CHAMPIONSHIP</span>' + rows.map(function (r) {
        return '<span class="ar-tally-chip">' + countryByCode[r.code].flag + ' ' + r.wins + '</span>';
      }).join('')
      : '<span class="ar-tally-label">🏆 CHAMPIONSHIP — no wins yet, first race decides!</span>';
  }
  function renderClock() {
    raceEl.textContent = 'RACE ' + state.race;
    var s = Math.floor(state.raceElapsed);
    clockEl.textContent = '⏱ ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    targetEl.textContent = state.laneOrder.length === 1
      ? '🎯 par ' + Math.floor(SETTINGS.singleRaceTargetSeconds / 60) + ':' + String(SETTINGS.singleRaceTargetSeconds % 60).padStart(2, '0')
      : '';
  }

  // ------------------------------------------------------------ race flow
  function finishRace(winners) {
    state.phase = 'results';
    state.resultsLeft = SETTINGS.resultsSeconds;
    state.lastWinners = winners;
    renderTrack();
    winners.forEach(function (code) {
      state.wins[code] = (state.wins[code] || 0) + 1;
    });
    var topGifters = [];
    winners.forEach(function (code) {
      Object.keys(state.lanes[code].gifters).forEach(function (n) { topGifters.push(state.lanes[code].gifters[n]); });
    });
    topGifters.sort(function (a, b) { return b.points - a.points; });
    topGifters = topGifters.slice(0, 3);
    var title, sub;
    if (winners.length > 1) {
      title = '🤝 DEAD HEAT!';
      sub = winners.map(function (w) { return countryByCode[w].flag + ' ' + countryByCode[w].name; }).join(' + ') + ' cross together — both credited!';
    } else {
      var w = winners[0];
      var beatClock = state.laneOrder.length === 1 && state.raceElapsed <= SETTINGS.singleRaceTargetSeconds;
      title = countryByCode[w].flag + ' ' + countryByCode[w].animal.toUpperCase() + ' WINS!';
      sub = countryByCode[w].name + ' takes race ' + state.race +
        (state.laneOrder.length === 1 ? (beatClock ? ' — beat the clock! 🎯' : ' — finished the solo run') : '') +
        ' • Championship: ' + state.wins[w] + ' win' + (state.wins[w] > 1 ? 's' : '') + ' · ' + state.raceElapsed.toFixed(1) + 's';
    }
    document.getElementById('ar-overlay-flag').textContent = winners.map(function (x) { return countryByCode[x].flag + countryByCode[x].emoji; }).join('  ');
    document.getElementById('ar-overlay-title').textContent = title;
    document.getElementById('ar-overlay-sub').textContent = sub;
    document.getElementById('ar-overlay-top').innerHTML = '<div class="ar-ov-head">TOP GIFTERS</div>' +
      (topGifters.length ? topGifters.map(function (g, i) {
        return '<div class="ar-ov-row">' + (i + 1) + '. ' + TikLive.avatarHTML(g.viewer, 40) + ' ' +
          TikLive.escapeHtml(g.viewer.name) + ' — ' + TikLive.fmtNum(g.points) + ' pts</div>';
      }).join('') : '<div class="ar-ov-row">No gifts this race — the animals jogged it out</div>');
    document.getElementById('ar-overlay-note').textContent = 'Next race starts in ' + state.resultsLeft + 's!';
    overlayEl.classList.remove('hidden');
    statusEl.textContent = title;
    TikLive.audio.fanfare();
    renderTally();
    save();
  }
  function resetRace() {
    state.laneOrder.forEach(function (code) {
      var lane = state.lanes[code];
      lane.pos = 0; lane.vel = 0; lane.moving = 0; lane.callUntil = 0; lane.hopUntil = 0; lane.boostUntil = 0; lane.likes = 0; lane.hops = 0; lane.gifters = {};
    });
    state.race++;
    state.phase = 'racing';
    state.raceStartedAt = Date.now();
    state.raceElapsed = 0;
    state.lastGiftAt = Date.now();
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Race ' + state.race + ' — comment your country or flag to join a team!';
    renderTrack();
    renderClock();
    save();
  }
  function save() {
    store.save({
      race: state.race, phase: state.phase, wins: state.wins,
      positions: state.laneOrder.map(function (code) { return { code: code, pos: state.lanes[code].pos }; }),
      totalGifts: state.totalGifts, totalLikes: state.totalLikes
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var code = parseCountry(ev.text);
    if (!code) {
      var v = state.viewers[ev.viewer.name];
      if (!v || !v.warned) {
        if (v) v.warned = true;
        else state.viewers[ev.viewer.name] = { country: null, warned: true };
        feed.push({ viewer: ev.viewer, text: 'try a country name or flag! 🌍' });
      }
      return;
    }
    var prev = state.viewers[ev.viewer.name];
    if (prev && prev.country === code) {
      feed.push({ viewer: ev.viewer, text: 'cheers on ' + countryByCode[code].flag + ' ' + countryByCode[code].animal + '! 🎉' });
      var laneCode = laneFor(code);
      if (laneCode) sprint(laneCode, 3, null, 0); // small cheer burst
      return;
    }
    if (prev && prev.country && state.phase === 'racing') {
      // switching countries mid-race is not allowed
      feed.push({ viewer: ev.viewer, text: 'no switching mid-race — you run with ' + countryByCode[prev.country].flag + ' this race!' });
      return;
    }
    state.viewers[ev.viewer.name] = { country: code, warned: prev ? prev.warned : false };
    var lane = addSupporter(ev.viewer, code);
    feed.push({ viewer: ev.viewer, text: 'joined ' + countryByCode[code].flag + ' ' + countryByCode[code].name + ' — go ' + countryByCode[code].animal + '! 🎉' });
    sprint(lane, 3, null, 0);
    renderTrack();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (state.phase !== 'racing') return;
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (!laneCode) return;
    var lane = state.lanes[laneCode];
    lane.likes += n;
    var hops = Math.floor(lane.likes / SETTINGS.likeHopEvery) - lane.hops;
    if (hops > 0) {
      lane.hops += hops;
      lane.pos += hops * SETTINGS.likeHopDistance;
      lane.hopUntil = Date.now() + 420;
      lane.call = ev.viewer.name + ' · LIKE HOP';
      lane.callUntil = Date.now() + 1500;
      feed.push({ viewer: ev.viewer, text: '❤️ ' + TikLive.fmtNum(lane.likes) + ' likes — ' + countryByCode[laneCode].animal + ' hops forward!' });
      renderTrack();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (!laneCode) {
      feed.push({ viewer: ev.viewer, text: 'sent a gift — comment your country to make an animal sprint! 🏁' });
      return;
    }
    if (!cooldowns.check('gift:' + ev.viewer.name, SETTINGS.giftCooldownMs)) return;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var race = state.race;
    queue.push({
      run: function () {
        if (race !== state.race || state.phase !== 'racing' || !state.lanes[laneCode]) return;
        if (tier === 'small') {
          sprint(laneCode, SETTINGS.sprintSmall, ev.viewer, 5);
          feed.push({ viewer: ev.viewer, text: '💨 ' + countryByCode[laneCode].animal + ' sprints!' });
        } else if (tier === 'medium') {
          sprint(laneCode, SETTINGS.sprintMedium, ev.viewer, 10);
          feed.push({ viewer: ev.viewer, text: '💨💨 LONG SPRINT for the ' + countryByCode[laneCode].animal + '!' });
        } else {
          sprint(laneCode, SETTINGS.sprintLarge, ev.viewer, 25);
          state.lanes[laneCode].boostUntil = Date.now() + SETTINGS.largeBoostSeconds * 1000;
          feed.push({ viewer: ev.viewer, text: '🔥 MEGA SPRINT + 5s speed boost for the ' + countryByCode[laneCode].animal + '!' });
        }
        TikLive.audio.pop();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (laneCode) {
      sprint(laneCode, SETTINGS.followSprint, ev.viewer, 5);
      feed.push({ viewer: ev.viewer, text: 'followed — sprint for the ' + countryByCode[laneCode].animal + '! 💨' });
    } else {
      feed.push({ viewer: ev.viewer, text: 'followed the stream! Comment your country to race 🏁' });
    }
  });
  TikLive.on('share', function (ev) {
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (laneCode) {
      feed.push({ viewer: ev.viewer, text: 'shared — confetti on the ' + countryByCode[laneCode].animal + '! 🎊' });
      sprint(laneCode, 5, null, 0);
    } else {
      feed.push({ viewer: ev.viewer, text: 'shared the stream! 🎊' });
    }
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the race! Comment your country or flag 🏁' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes positions
    var now = Date.now();
    if (state.phase === 'results') {
      state.resultsLeft -= 0.1;
      document.getElementById('ar-overlay-note').textContent = 'Next race starts in ' + Math.max(0, Math.ceil(state.resultsLeft)) + 's!';
      if (state.resultsLeft <= 0) resetRace();
      return;
    }
    state.raceElapsed += .1;
    var idle = now - state.lastGiftAt > SETTINGS.idleJogAfterMs;
    if (idle && !state.laneOrder.length) {
      SETTINGS.countries.slice(0, Math.min(2, SETTINGS.maxLanes)).forEach(function (country) { ensureLane(country.code); });
      statusEl.textContent = 'Exhibition race · join a country to cheer';
    }
    var jogRate = idle ? SETTINGS.trackLength / SETTINGS.idleJogSeconds : 0;
    var dt = 0.1;
    state.laneOrder.forEach(function (code) {
      var lane = state.lanes[code];
      var boost = now < lane.boostUntil ? SETTINGS.largeBoostRate : 0;
      lane.moving = jogRate + boost + lane.vel;
      lane.pos += lane.moving * dt;
      lane.vel *= 0.92; // sprint impulse decays
      if (lane.vel < 0.5) lane.vel = 0;
    });
    renderTrack();
    renderClock();
    // finish line: nose crosses first wins; same-tick crossers = dead heat
    var finishers = state.laneOrder.filter(function (code) { return state.lanes[code].pos >= SETTINGS.trackLength; });
    if (finishers.length) {
      finishRace(finishers);
      return;
    }
    // one-country race also ends on the clock if the animal never moves (par time)
    if (state.laneOrder.length === 1 && state.raceElapsed > SETTINGS.singleRaceTargetSeconds * 3) {
      finishRace(state.laneOrder.slice());
    }
  }, 100);

  // ------------------------------------------------------------ boot
  buildTrack();
  renderTrack();
  renderClock();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Brazil' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '🇨🇦' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Japan' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 60 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'Australia' }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'India' }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'Atlantis' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var pos = {};
      state.laneOrder.forEach(function (code) {
        pos[code] = {
          pos: Math.round(state.lanes[code].pos * 10) / 10,
          pct: Math.round((state.lanes[code].pos / SETTINGS.trackLength) * 100),
          supporters: Object.keys(state.lanes[code].supporters).length,
          likes: state.lanes[code].likes
        };
      });
      return {
        game: SETTINGS.gameId, race: state.race, phase: state.phase,
        positions: pos, wins: state.wins, lastWinners: state.lastWinners,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        lanes: state.laneOrder.length, viewersJoined: Object.keys(state.viewers).length
      };
    },
    reset: function () {
      state.lanes = {};
      state.laneOrder = [];
      state.viewers = {};
      state.adopted = {};
      state.wins = {};
      state.race = 1;
      state.phase = 'racing';
      state.raceStartedAt = Date.now();
      state.raceElapsed = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.lastGiftAt = Date.now();
      overlayEl.classList.add('hidden');
      store.clear();
      buildTrack();
      renderTrack();
      renderClock();
    }
  });
})();
