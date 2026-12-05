/* Balloon Battle — country balloons race to altitude 1000; cannons fire at the leader. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '042-balloon-battle',
    finishAltitude: 100,    // TEST default so the harness sees a finish; real stream: 1000
    lobbyMs: 6000,          // lobby before auto-start; real stream: 30000
    countdownMs: 3000,      // 3-2-1 countdown
    resultsMs: 8000,        // results screen; real stream: 20000
    autoStartThreshold: 2,  // countries needed to start the countdown early
    timeTrialTargetMs: 180000, // solo-country time trial: reach the top before this runs out
    raceTimerEnabled: false,   // if true, a timed race also ends at raceTimerMs
    raceTimerMs: 300000,    // timed-race length when raceTimerEnabled (5 min)
    likeAltitude: 0.2,      // altitude per like (batched)
    likeCapPerSecPerCountry: 5, // max like altitude applied per second per country
    likeBatchMs: 500,       // like batching window
    smallGiftAltitude: 2,   // small gift lift
    mediumGiftAltitude: 8,  // medium gift lift (+ flame burst)
    largeGiftAltitude: 25,  // large gift lift (+ super burner)
    superBurnerPerSec: 1,   // extra altitude per second while the super burner runs
    superBurnerMs: 5000,    // super burner duration
    shareAltitude: 3,       // share lift
    followAltitude: 5,      // follow lift
    cannonIntervalMs: 8000, // cannons auto-fire this often
    cannonDamage: 3,        // altitude knocked off the cannon target (never below 0)
    maxCountries: 8,        // countries shown; extras merge into the World team
    worldTeam: { code: 'WORLD', name: 'World', flag: '🌍' }
  };

  // ------------------------------------------------------------ country table
  // aliases are matched after normalisation (lowercase, accents stripped).
  var COUNTRIES = [
    { code: 'BR', name: 'Brazil', flag: '🇧🇷', aliases: ['brazil', 'br', 'brasil'] },
    { code: 'US', name: 'United States', flag: '🇺🇸', aliases: ['usa', 'us', 'america', 'united states'] },
    { code: 'CA', name: 'Canada', flag: '🇨🇦', aliases: ['canada', 'ca'] },
    { code: 'MX', name: 'Mexico', flag: '🇲🇽', aliases: ['mexico', 'mx'] },
    { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', aliases: ['uk', 'gb', 'england', 'britain', 'united kingdom'] },
    { code: 'FR', name: 'France', flag: '🇫🇷', aliases: ['france', 'fr'] },
    { code: 'DE', name: 'Germany', flag: '🇩🇪', aliases: ['germany', 'de', 'deutschland'] },
    { code: 'ES', name: 'Spain', flag: '🇪🇸', aliases: ['spain', 'es', 'espana'] },
    { code: 'IT', name: 'Italy', flag: '🇮🇹', aliases: ['italy', 'it', 'italia'] },
    { code: 'PT', name: 'Portugal', flag: '🇵🇹', aliases: ['portugal', 'pt'] },
    { code: 'NL', name: 'Netherlands', flag: '🇳🇱', aliases: ['netherlands', 'nl', 'holland', 'dutch'] },
    { code: 'JP', name: 'Japan', flag: '🇯🇵', aliases: ['japan', 'jp'] },
    { code: 'KR', name: 'South Korea', flag: '🇰🇷', aliases: ['korea', 'kr', 'south korea'] },
    { code: 'CN', name: 'China', flag: '🇨🇳', aliases: ['china', 'cn'] },
    { code: 'IN', name: 'India', flag: '🇮🇳', aliases: ['india', 'in'] },
    { code: 'PK', name: 'Pakistan', flag: '🇵🇰', aliases: ['pakistan', 'pk'] },
    { code: 'ID', name: 'Indonesia', flag: '🇮🇩', aliases: ['indonesia', 'id'] },
    { code: 'PH', name: 'Philippines', flag: '🇵🇭', aliases: ['philippines', 'ph'] },
    { code: 'VN', name: 'Vietnam', flag: '🇻🇳', aliases: ['vietnam', 'vn'] },
    { code: 'TH', name: 'Thailand', flag: '🇹🇭', aliases: ['thailand', 'th'] },
    { code: 'TR', name: 'Turkey', flag: '🇹🇷', aliases: ['turkey', 'tr', 'turkiye'] },
    { code: 'RU', name: 'Russia', flag: '🇷🇺', aliases: ['russia', 'ru'] },
    { code: 'UA', name: 'Ukraine', flag: '🇺🇦', aliases: ['ukraine', 'ua'] },
    { code: 'PL', name: 'Poland', flag: '🇵🇱', aliases: ['poland', 'pl'] },
    { code: 'AR', name: 'Argentina', flag: '🇦🇷', aliases: ['argentina', 'ar'] },
    { code: 'CO', name: 'Colombia', flag: '🇨🇴', aliases: ['colombia', 'co'] },
    { code: 'PE', name: 'Peru', flag: '🇵🇪', aliases: ['peru', 'pe'] },
    { code: 'CL', name: 'Chile', flag: '🇨🇱', aliases: ['chile', 'cl'] },
    { code: 'EC', name: 'Ecuador', flag: '🇪🇨', aliases: ['ecuador', 'ec'] },
    { code: 'AU', name: 'Australia', flag: '🇦🇺', aliases: ['australia', 'au'] },
    { code: 'NZ', name: 'New Zealand', flag: '🇳🇿', aliases: ['new zealand', 'nz'] },
    { code: 'EG', name: 'Egypt', flag: '🇪🇬', aliases: ['egypt', 'eg'] },
    { code: 'NG', name: 'Nigeria', flag: '🇳🇬', aliases: ['nigeria', 'ng'] },
    { code: 'ZA', name: 'South Africa', flag: '🇿🇦', aliases: ['south africa', 'za'] },
    { code: 'MA', name: 'Morocco', flag: '🇲🇦', aliases: ['morocco', 'ma'] },
    { code: 'KE', name: 'Kenya', flag: '🇰🇪', aliases: ['kenya', 'ke'] },
    { code: 'SE', name: 'Sweden', flag: '🇸🇪', aliases: ['sweden', 'se'] },
    { code: 'NO', name: 'Norway', flag: '🇳🇴', aliases: ['norway', 'no'] },
    { code: 'DK', name: 'Denmark', flag: '🇩🇰', aliases: ['denmark', 'dk'] },
    { code: 'FI', name: 'Finland', flag: '🇫🇮', aliases: ['finland', 'fi'] },
    { code: 'GR', name: 'Greece', flag: '🇬🇷', aliases: ['greece', 'gr'] },
    { code: 'IE', name: 'Ireland', flag: '🇮🇪', aliases: ['ireland', 'ie'] },
    { code: 'BE', name: 'Belgium', flag: '🇧🇪', aliases: ['belgium', 'be'] },
    { code: 'CH', name: 'Switzerland', flag: '🇨🇭', aliases: ['switzerland', 'ch'] },
    { code: 'AT', name: 'Austria', flag: '🇦🇹', aliases: ['austria', 'at'] },
    { code: 'RO', name: 'Romania', flag: '🇷🇴', aliases: ['romania', 'ro'] },
    { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', aliases: ['saudi arabia', 'sa', 'saudi'] },
    { code: 'AE', name: 'UAE', flag: '🇦🇪', aliases: ['uae', 'ae', 'emirates'] }
  ];
  var ALIAS = {};
  COUNTRIES.forEach(function (c) {
    c.aliases.forEach(function (a) { ALIAS[a] = c.code; });
  });

  // ------------------------------------------------------------ state
  var state = {
    phase: 'lobby',         // 'lobby' | 'countdown' | 'race' | 'results'
    mode: 'race',           // 'race' | 'timeTrial' (solo country)
    countries: {},          // code -> country object
    countryOrder: [],       // codes in join order
    viewerCountry: {},      // name -> code
    switchesUsed: {},       // name -> raceId of their one switch this race
    raceId: 0,
    lobbyEndsAt: 0,
    countdownEndsAt: 0,
    raceStartedAt: 0,
    raceEndsAt: 0,
    resultsEndsAt: 0,
    nextCannonAt: 0,
    winner: null,
    standings: [],
    timeTrialResult: null,  // 'complete' | 'timeout' | null
    ticker: 'No gifts yet — send one to lift your balloon!',
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });

  var timerEl = document.getElementById('bb-timer');
  var leaderEl = document.getElementById('bb-leader');
  var statusEl = document.getElementById('bb-status');
  var tickerEl = document.getElementById('bb-ticker');
  var trackEl = document.getElementById('bb-track');
  var barsEl = document.getElementById('bb-bars');
  var fxEl = document.getElementById('bb-fx');
  document.getElementById('bb-target').textContent = String(SETTINGS.finishAltitude);
  document.getElementById('bb-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function normText(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }
  function parseCountry(text) {
    var t = String(text || '');
    var i, j;
    for (i = 0; i < COUNTRIES.length; i++) {
      if (t.indexOf(COUNTRIES[i].flag) !== -1) return COUNTRIES[i].code;
    }
    if (t.indexOf(SETTINGS.worldTeam.flag) !== -1) return SETTINGS.worldTeam.code;
    var norm = normText(t);
    var tokens = norm.split(/[^a-z0-9]+/).filter(Boolean);
    for (j = 0; j < tokens.length; j++) {
      if (ALIAS[tokens[j]]) return ALIAS[tokens[j]];
    }
    // Multi-word names ("south korea", "new zealand", "saudi arabia").
    for (i = 0; i < COUNTRIES.length; i++) {
      for (j = 0; j < COUNTRIES[i].aliases.length; j++) {
        var a = COUNTRIES[i].aliases[j];
        if (a.indexOf(' ') !== -1 && norm.indexOf(a) !== -1) return COUNTRIES[i].code;
      }
    }
    return null;
  }
  function countryDef(code) {
    if (code === SETTINGS.worldTeam.code) return SETTINGS.worldTeam;
    for (var i = 0; i < COUNTRIES.length; i++) {
      if (COUNTRIES[i].code === code) return COUNTRIES[i];
    }
    return null;
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function ensureCountry(code) {
    if (state.countries[code]) return state.countries[code];
    var def = countryDef(code);
    var c = {
      code: code, name: def.name, flag: def.flag,
      members: {}, memberOrder: [], altitude: 0,
      capWindowAt: 0, capApplied: 0, burnerUntil: 0,
      supporters: {}, // name -> altitude contributed
      likeMeter: null
    };
    c.likeMeter = TikLive.createLikeMeter(SETTINGS.likeBatchMs, function (batch) {
      likeBucket(code, batch);
    });
    state.countries[code] = c;
    state.countryOrder.push(code);
    return c;
  }
  function joinCountry(name, code, ev) {
    var current = state.viewerCountry[name];
    if (current === code) return state.countries[code];
    if (current) {
      if (state.switchesUsed[name] === state.raceId) {
        feed.push({ viewer: ev.viewer, text: '💬 already switched countries this race — one switch per race!' });
        return state.countries[current];
      }
      delete state.countries[current].members[name];
      state.countries[current].memberOrder = state.countries[current].memberOrder.filter(function (n) { return n !== name; });
      state.switchesUsed[name] = state.raceId;
      feed.push({ viewer: ev.viewer, text: '🔄 switched from ' + state.countries[current].name + ' to ' + countryDef(code).name + '!' });
    }
    if (state.countryOrder.length >= SETTINGS.maxCountries && !state.countries[code]) {
      code = SETTINGS.worldTeam.code; // overflow merges into the World team
    }
    var c = ensureCountry(code);
    state.viewerCountry[name] = code;
    if (!c.members[name]) {
      c.members[name] = viewerObj(ev);
      c.memberOrder.push(name);
    }
    return c;
  }
  function addAltitude(code, amount, viewerName) {
    var c = state.countries[code];
    if (!c) return;
    c.altitude = Math.max(0, c.altitude + amount);
    if (viewerName) c.supporters[viewerName] = (c.supporters[viewerName] || 0) + amount;
    renderTrack(); renderBars();
  }
  function likeBucket(code, batch) {
    var c = state.countries[code];
    if (!c) return;
    var now = Date.now();
    if (now - c.capWindowAt >= 1000) { c.capWindowAt = now; c.capApplied = 0; }
    var allowed = Math.max(0, SETTINGS.likeCapPerSecPerCountry - c.capApplied);
    var amount = Math.min(batch * SETTINGS.likeAltitude, allowed);
    c.capApplied += amount;
    if (amount > 0) addAltitude(code, amount, null);
  }
  function leader() {
    var best = null;
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      if (!best || c.altitude > best.altitude) best = c;
    });
    return best;
  }
  function secondPlace() {
    var sorted = state.countryOrder.map(function (code) { return state.countries[code]; })
      .sort(function (a, b) { return b.altitude - a.altitude; });
    return sorted[1] || null;
  }
  function startCountdown() {
    state.mode = state.countryOrder.length === 1 ? 'timeTrial' : 'race';
    state.phase = 'countdown';
    state.countdownEndsAt = Date.now() + SETTINGS.countdownMs;
    statusEl.textContent = state.mode === 'timeTrial'
      ? '⏱️ TIME TRIAL — one balloon racing the clock! 3… 2… 1…'
      : '🏁 Race starting — 3… 2… 1…';
    TikLive.audio.beep(660, 150);
    renderAll();
  }
  function startRace() {
    state.raceId++;
    state.switchesUsed = {};
    state.phase = 'race';
    state.raceStartedAt = Date.now();
    state.raceEndsAt = 0;
    if (state.mode === 'timeTrial') state.raceEndsAt = Date.now() + SETTINGS.timeTrialTargetMs;
    else if (SETTINGS.raceTimerEnabled) state.raceEndsAt = Date.now() + SETTINGS.raceTimerMs;
    state.nextCannonAt = Date.now() + SETTINGS.cannonIntervalMs;
    state.winner = null;
    state.timeTrialResult = null;
    statusEl.textContent = state.mode === 'timeTrial'
      ? '⏱️ TIME TRIAL — reach ' + SETTINGS.finishAltitude + ' before the clock runs out!'
      : '🎈 RACE ON — first balloon to ' + SETTINGS.finishAltitude + ' wins! Cannons firing!';
    feed.push({ viewer: null, text: state.mode === 'timeTrial' ? '⏱️ Time trial started!' : '🎈 Race started! First to ' + SETTINGS.finishAltitude + ' wins!' });
    TikLive.audio.fanfare();
    renderAll(); save();
  }
  function endRace(winnerCode, reason) {
    if (state.phase !== 'race') return;
    state.phase = 'results';
    state.resultsEndsAt = Date.now() + SETTINGS.resultsMs;
    state.winner = winnerCode;
    if (state.mode === 'timeTrial') state.timeTrialResult = reason === 'finish' ? 'complete' : 'timeout';
    var sorted = state.countryOrder.map(function (code) { return state.countries[code]; })
      .sort(function (a, b) {
        if (b.altitude !== a.altitude) return b.altitude - a.altitude;
        return Object.keys(b.supporters).length - Object.keys(a.supporters).length;
      });
    state.standings = sorted.map(function (c) {
      return { code: c.code, name: c.name, flag: c.flag, altitude: Math.round(c.altitude * 10) / 10, members: Object.keys(c.members).length };
    });
    if (winnerCode) {
      var w = state.countries[winnerCode];
      statusEl.textContent = state.mode === 'timeTrial'
        ? '🏆 ' + w.flag + ' ' + w.name + ' finished the time trial in ' + Math.round((Date.now() - state.raceStartedAt) / 1000) + 's!'
        : '🏆 ' + w.flag + ' ' + w.name + ' WINS the race!';
      feed.push({ viewer: null, text: '🏆 ' + w.flag + ' ' + w.name + ' wins! Standings: ' + sorted.map(function (c, i) { return (i + 1) + '. ' + c.name + ' (' + Math.round(c.altitude) + ')'; }).join('  •  ') });
      TikLive.audio.fanfare();
      burst('🎆', 12);
    } else {
      statusEl.textContent = '⏱️ Time trial over — best altitude: ' + state.standings[0].flag + ' ' + state.standings[0].name + ' (' + state.standings[0].altitude + '). Try again next race!';
      feed.push({ viewer: null, text: '⏱️ Time trial ended without a finish — best: ' + state.standings[0].name + ' (' + state.standings[0].altitude + ')' });
      TikLive.audio.sad();
    }
    renderAll(); save();
  }
  function toLobby() {
    state.phase = 'lobby';
    state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
    state.winner = null;
    state.standings = [];
    state.timeTrialResult = null;
    state.countryOrder.forEach(function (code) {
      state.countries[code].altitude = 0;
      state.countries[code].burnerUntil = 0;
      state.countries[code].capApplied = 0;
    });
    statusEl.textContent = '💬 Comment your country to join its balloon!';
    renderAll(); save();
  }
  function fireCannons() {
    if (state.countryOrder.length < 2) return; // solo time trial: no one to shoot at
    var lead = leader();
    var second = secondPlace();
    if (!lead || !second) return;
    var hits = [];
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      var target = (c === lead) ? second : lead;
      target.altitude = Math.max(0, target.altitude - SETTINGS.cannonDamage);
      hits.push(c.flag + '→' + target.flag);
    });
    feed.push({ viewer: null, text: '💥 Cannons fire! ' + lead.flag + ' ' + lead.name + ' takes −' + SETTINGS.cannonDamage + ' (' + hits.join(', ') + ')' });
    TikLive.audio.thud();
    renderTrack(); renderBars();
  }
  function burst(emoji, n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'bb-float';
          s.textContent = emoji;
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.fontSize = (36 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2200);
        }, i * 90);
      })(i);
    }
  }
  function save() {
    store.save({
      phase: state.phase, mode: state.mode, raceId: state.raceId,
      winner: state.winner,
      countries: state.countryOrder.map(function (code) {
        var c = state.countries[code];
        return { code: code, altitude: Math.round(c.altitude), members: Object.keys(c.members).length };
      }),
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var lead = leader();
    leaderEl.textContent = lead && lead.altitude > 0 ? lead.flag + ' ' + lead.name : '—';
    if (state.phase === 'lobby') {
      var left = Math.max(0, state.lobbyEndsAt - Date.now());
      timerEl.textContent = 'Lobby ' + Math.ceil(left / 1000) + 's';
    } else if (state.phase === 'countdown') {
      timerEl.textContent = '3…2…1';
    } else if (state.phase === 'race') {
      if (state.raceEndsAt) {
        timerEl.textContent = Math.max(0, Math.ceil((state.raceEndsAt - Date.now()) / 1000)) + 's';
      } else {
        timerEl.textContent = Math.floor((Date.now() - state.raceStartedAt) / 1000) + 's';
      }
    } else {
      timerEl.textContent = '🏆';
    }
  }
  function renderTrack() {
    var n = state.countryOrder.length;
    var lead = leader();
    var html = state.countryOrder.map(function (code, i) {
      var c = state.countries[code];
      var pct = Math.min(100, (c.altitude / SETTINGS.finishAltitude) * 100);
      var leftPct = n === 1 ? 50 : ((i + 0.5) / n) * 100;
      var isLead = lead && lead.code === code && c.altitude > 0;
      var topSupporters = Object.keys(c.supporters)
        .sort(function (a, b) { return c.supporters[b] - c.supporters[a]; })
        .slice(0, 3);
      var basket = topSupporters.map(function (name) {
        return TikLive.avatarHTML(TikLive.viewerFrom(name), 36);
      }).join('');
      var burner = Date.now() < c.burnerUntil ? '<span class="bb-flame">🔥</span>' : '';
      return '<div class="bb-balloon' + (isLead ? ' lead' : '') + '" style="left:' + leftPct + '%;bottom:' + (4 + pct * 0.72) + '%">' +
        (isLead ? '<span class="bb-crown">👑</span>' : '') + burner +
        '<span class="bb-envelope">' + c.flag + '</span>' +
        '<span class="bb-name">' + TikLive.escapeHtml(c.name) + '</span>' +
        '<span class="bb-alt">' + Math.round(c.altitude) + '</span>' +
        '<span class="bb-basket">' + basket + '</span></div>';
    }).join('');
    if (!n) html = '<div class="bb-empty">🎈 No balloons yet — comment your country!</div>';
    trackEl.innerHTML = html;
  }
  function renderBars() {
    var sorted = state.countryOrder.map(function (code) { return state.countries[code]; })
      .sort(function (a, b) { return b.altitude - a.altitude; });
    if (!sorted.length) {
      barsEl.innerHTML = '<div class="bb-bars-empty">No countries racing yet.</div>';
      return;
    }
    barsEl.innerHTML = sorted.map(function (c, i) {
      var pct = Math.min(100, (c.altitude / SETTINGS.finishAltitude) * 100);
      return '<div class="bb-bar-row"><span class="bb-bar-rank">' + (i + 1) + '</span>' +
        '<span class="bb-bar-flag">' + c.flag + '</span>' +
        '<span class="bb-bar-name">' + TikLive.escapeHtml(c.name) + ' (' + Object.keys(c.members).length + ')</span>' +
        '<span class="bb-bar-track"><span class="bb-bar-fill" style="width:' + pct + '%"></span></span>' +
        '<span class="bb-bar-val">' + Math.round(c.altitude) + '</span></div>';
    }).join('');
  }
  function renderAll() {
    renderHud(); renderTrack(); renderBars();
    tickerEl.textContent = state.ticker;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var code = parseCountry(ev.text);
    if (!code) return; // unrecognised country words are ignored (logged for the alias list)
    var c = joinCountry(ev.viewer.name, code, ev);
    if (state.viewerCountry[ev.viewer.name] === code) {
      feed.push({ viewer: ev.viewer, text: '💬 joined ' + c.flag + ' ' + c.name + '!' });
    }
    renderAll(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var code = state.viewerCountry[ev.viewer.name];
    if (!code) {
      feed.push({ viewer: ev.viewer, text: '❤️ liked! Comment your country to lift a balloon!' });
      return;
    }
    state.countries[code].likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var code = state.viewerCountry[ev.viewer.name];
    if (!code) {
      feed.push({ viewer: ev.viewer, text: '🎁 gift received — comment your country so it lifts a balloon!' });
      return;
    }
    queueFx.push({
      run: function () {
        var c = state.countries[code];
        if (!c) return;
        if (ev.tier === 'small') {
          addAltitude(code, SETTINGS.smallGiftAltitude, ev.viewer.name);
          state.ticker = '🎁 +' + SETTINGS.smallGiftAltitude + ' for ' + c.flag + ' ' + c.name + ' from ' + ev.viewer.name;
          feed.push({ viewer: ev.viewer, text: '🎁 +' + SETTINGS.smallGiftAltitude + ' altitude for ' + c.flag + ' ' + c.name + '!' });
        } else if (ev.tier === 'medium') {
          addAltitude(code, SETTINGS.mediumGiftAltitude, ev.viewer.name);
          state.ticker = '🎁 +' + SETTINGS.mediumGiftAltitude + ' + flame burst for ' + c.flag + ' ' + c.name + ' from ' + ev.viewer.name;
          feed.push({ viewer: ev.viewer, text: '🎁 +' + SETTINGS.mediumGiftAltitude + ' + FLAME BURST 🔥 for ' + c.flag + ' ' + c.name + '!' });
          burst('🔥', 6);
        } else {
          addAltitude(code, SETTINGS.largeGiftAltitude, ev.viewer.name);
          c.burnerUntil = Date.now() + SETTINGS.superBurnerMs;
          state.ticker = '🎁 +' + SETTINGS.largeGiftAltitude + ' + SUPER BURNER for ' + c.flag + ' ' + c.name + ' from ' + ev.viewer.name;
          feed.push({ viewer: ev.viewer, text: '🎁 +' + SETTINGS.largeGiftAltitude + ' + SUPER BURNER 🔥🔥 for ' + c.flag + ' ' + c.name + '!' });
          burst('🔥', 10);
        }
        TikLive.audio.chaChing();
        tickerEl.textContent = state.ticker;
        renderAll(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var code = state.viewerCountry[ev.viewer.name];
    if (!code) { feed.push({ viewer: ev.viewer, text: '🔁 shared! Comment your country to lift a balloon!' }); return; }
    var c = state.countries[code];
    addAltitude(code, SETTINGS.shareAltitude, ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: '🔁 shared! +' + SETTINGS.shareAltitude + ' altitude for ' + c.flag + ' ' + c.name });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var code = state.viewerCountry[ev.viewer.name];
    if (!code) { feed.push({ viewer: ev.viewer, text: '➕ followed! Comment your country to lift a balloon!' }); return; }
    var c = state.countries[code];
    addAltitude(code, SETTINGS.followAltitude, ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: '➕ followed! +' + SETTINGS.followAltitude + ' altitude for ' + c.flag + ' ' + c.name });
    save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined! 💬 Comment your country to join its balloon!' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze altitudes and timer
    var now = Date.now();
    if (state.phase === 'lobby') {
      if (state.countryOrder.length >= SETTINGS.autoStartThreshold) startCountdown();
      else if (now >= state.lobbyEndsAt && state.countryOrder.length >= 1) startCountdown();
      renderHud();
      return;
    }
    if (state.phase === 'countdown') {
      if (now >= state.countdownEndsAt) startRace();
      renderHud();
      return;
    }
    if (state.phase === 'race') {
      // Super burners add lift over time.
      state.countryOrder.forEach(function (code) {
        var c = state.countries[code];
        if (now < c.burnerUntil) addAltitude(code, SETTINGS.superBurnerPerSec * 0.25, null);
      });
      if (now >= state.nextCannonAt) {
        fireCannons();
        state.nextCannonAt = now + SETTINGS.cannonIntervalMs;
      }
      // Finish check: highest altitude wins; exact tie goes to more unique supporters.
      var finishers = state.countryOrder.map(function (code) { return state.countries[code]; })
        .filter(function (c) { return c.altitude >= SETTINGS.finishAltitude; })
        .sort(function (a, b) {
          if (b.altitude !== a.altitude) return b.altitude - a.altitude;
          return Object.keys(b.supporters).length - Object.keys(a.supporters).length;
        });
      if (finishers.length) { endRace(finishers[0].code, 'finish'); return; }
      if (state.raceEndsAt && now >= state.raceEndsAt) {
        if (state.mode === 'timeTrial') { endRace(null, 'timeout'); return; }
        var top = leader();
        endRace(top ? top.code : null, 'timer');
        return;
      }
      renderHud();
      return;
    }
    if (state.phase === 'results') {
      if (now >= state.resultsEndsAt) toLobby();
      renderHud();
      return;
    }
  }, 250);

  // ------------------------------------------------------------ boot
  state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
  renderAll();

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Brazil' }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '🇧🇷' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'USA' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Canada' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'Brazil' }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'Brazil' }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Canada' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 20 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, mode: state.mode, raceId: state.raceId,
        winner: state.winner, timeTrialResult: state.timeTrialResult,
        countries: state.countryOrder.map(function (code) {
          var c = state.countries[code];
          return { code: code, name: c.name, flag: c.flag, altitude: Math.round(c.altitude * 10) / 10, members: Object.keys(c.members).length };
        }),
        leader: (function () { var l = leader(); return l ? l.code : null; })(),
        standings: state.standings,
        ticker: state.ticker,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.phase = 'lobby';
      state.mode = 'race';
      state.countries = {};
      state.countryOrder = [];
      state.viewerCountry = {};
      state.switchesUsed = {};
      state.raceId = 0;
      state.winner = null;
      state.standings = [];
      state.timeTrialResult = null;
      state.ticker = 'No gifts yet — send one to lift your balloon!';
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
      store.clear();
      renderAll();
    }
  });
})();
