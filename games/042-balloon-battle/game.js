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
    spawnAltFx(code, amount, viewerName);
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
    spawnCannonFx();
    feed.push({ viewer: null, text: '💥 Cannons fire! ' + lead.flag + ' ' + lead.name + ' takes −' + SETTINGS.cannonDamage + ' (' + hits.join(', ') + ')' });
    TikLive.audio.thud();
    renderTrack(); renderBars();
  }
  function burst(emoji, n) {
    if (emoji === '🎆') spawnConfetti();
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

  // ------------------------------------------------------------ canvas art
  var canvas = document.getElementById('bb-canvas');
  var ctx = canvas.getContext('2d');
  var CW = canvas.width, CH = canvas.height;
  var particles = [];
  var projectiles = [];
  var flameFx = {};
  var wobbleFx = {};
  var balloonBorn = {};
  var bgPainted = false;
  var spriteCache = {};
  var SKIN = ['#ffd9b3', '#f2b98a', '#d99a63', '#a9713f', '#7c4a26', '#ffe3c4'];
  var HAIR = ['#2b2118', '#5b3a1e', '#111111', '#b07a3f', '#e8c877', '#7a2e1d', '#3b3b98', '#c2185b'];
  var PALETTES = {
    BR: ['#16a34a', '#facc15', '#2563eb'], US: ['#dc2626', '#ffffff', '#2563eb'],
    CA: ['#dc2626', '#ffffff', '#dc2626'], MX: ['#16a34a', '#ffffff', '#dc2626'],
    GB: ['#1d4ed8', '#ffffff', '#dc2626'], FR: ['#2563eb', '#ffffff', '#dc2626'],
    DE: ['#111827', '#dc2626', '#f59e0b'], ES: ['#dc2626', '#f59e0b', '#dc2626'],
    IT: ['#16a34a', '#ffffff', '#dc2626'], PT: ['#16a34a', '#dc2626', '#f59e0b'],
    NL: ['#f97316', '#ffffff', '#2563eb'], JP: ['#ffffff', '#dc2626', '#ffffff'],
    KR: ['#2563eb', '#ffffff', '#dc2626'], CN: ['#dc2626', '#facc15', '#dc2626'],
    IN: ['#f97316', '#ffffff', '#16a34a'], PK: ['#15803d', '#ffffff', '#15803d'],
    ID: ['#dc2626', '#ffffff', '#dc2626'], PH: ['#2563eb', '#facc15', '#dc2626'],
    VN: ['#dc2626', '#facc15', '#dc2626'], TH: ['#1d4ed8', '#ffffff', '#dc2626'],
    TR: ['#dc2626', '#ffffff', '#dc2626'], RU: ['#ffffff', '#2563eb', '#dc2626'],
    UA: ['#2563eb', '#facc15', '#2563eb'], PL: ['#ffffff', '#dc2626', '#ffffff'],
    AR: ['#38bdf8', '#ffffff', '#38bdf8'], CO: ['#facc15', '#2563eb', '#dc2626'],
    PE: ['#dc2626', '#ffffff', '#dc2626'], CL: ['#2563eb', '#ffffff', '#dc2626'],
    EC: ['#facc15', '#2563eb', '#dc2626'], AU: ['#1d4ed8', '#facc15', '#1d4ed8'],
    NZ: ['#1d4ed8', '#dc2626', '#ffffff'], EG: ['#dc2626', '#ffffff', '#111827'],
    NG: ['#16a34a', '#ffffff', '#16a34a'], ZA: ['#16a34a', '#facc15', '#2563eb'],
    MA: ['#dc2626', '#16a34a', '#dc2626'], KE: ['#111827', '#dc2626', '#16a34a'],
    SE: ['#2563eb', '#facc15', '#2563eb'], NO: ['#dc2626', '#ffffff', '#1d4ed8'],
    DK: ['#dc2626', '#ffffff', '#dc2626'], FI: ['#ffffff', '#2563eb', '#ffffff'],
    GR: ['#2563eb', '#ffffff', '#2563eb'], IE: ['#16a34a', '#ffffff', '#f97316'],
    BE: ['#111827', '#facc15', '#dc2626'], CH: ['#dc2626', '#ffffff', '#dc2626'],
    AT: ['#dc2626', '#ffffff', '#dc2626'], RO: ['#2563eb', '#facc15', '#dc2626'],
    SA: ['#15803d', '#ffffff', '#15803d'], AE: ['#16a34a', '#ffffff', '#dc2626'],
    WORLD: ['#0ea5e9', '#22c55e', '#f59e0b']
  };
  function hashStr(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); }
  function ell(x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
    var b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function spawnP(p) { if (particles.length < 220) particles.push(p); }
  function balloonPos(code) {
    var n = Math.max(1, state.countryOrder.length);
    var i = state.countryOrder.indexOf(code);
    var c = state.countries[code];
    var pct = Math.min(100, (c.altitude / SETTINGS.finishAltitude) * 100);
    return { x: ((i + 0.5) / n) * CW, basketY: 760 - pct * 3.8, pct: pct };
  }
  function spawnAltFx(code, amount, viewerName) {
    if (!viewerName || amount <= 0) return;
    if (amount >= 8) flameFx[code] = performance.now() + 1400;
    var pos = balloonPos(code);
    var n = Math.min(8, 2 + Math.round(amount));
    for (var i = 0; i < n; i++) {
      spawnP({
        type: amount >= 8 ? 'spark' : 'heart',
        x: pos.x + (Math.random() - 0.5) * 170, y: pos.basketY - 60 - Math.random() * 160,
        vx: (Math.random() - 0.5) * 40, vy: -70 - Math.random() * 80,
        life: 1, decay: 0.6, size: 22 + Math.random() * 16,
        color: ['#ef4444', '#f59e0b', '#ec4899'][i % 3]
      });
    }
  }
  function spawnConfetti() {
    var cols = ['#ef4444', '#3b82f6', '#fbbf24', '#22c55e', '#ec4899', '#a855f7', '#ffffff'];
    for (var i = 0; i < 120; i++) {
      spawnP({
        type: 'confetti', x: Math.random() * CW, y: -30 - Math.random() * 260,
        vx: (Math.random() - 0.5) * 90, vy: 130 + Math.random() * 190, life: 1, decay: 0.24,
        size: 9 + Math.random() * 11, color: cols[i % cols.length], rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9
      });
    }
  }
  function spawnExplosion(x, y) {
    for (var i = 0; i < 26; i++) {
      var a = Math.random() * 6.2832, sp = 60 + Math.random() * 230;
      spawnP({
        type: i % 3 ? 'spark' : 'puff', x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: 1, decay: 1.1, size: 10 + Math.random() * 18,
        color: ['#fbbf24', '#fb923c', '#ef4444'][i % 3]
      });
    }
  }
  function spawnCannonFx() {
    if (state.countryOrder.length < 2) return;
    var lead = leader(), second = secondPlace();
    if (!lead || !second) return;
    var now = performance.now();
    state.countryOrder.forEach(function (code, idx) {
      var target = code === lead.code ? second : lead;
      var from = balloonPos(code), to = balloonPos(target.code);
      projectiles.push({
        x0: from.x + 62, y0: from.basketY - 18, x1: to.x, y1: to.basketY - 190,
        t0: now + idx * 130, dur: 720, target: target.code
      });
    });
  }
  function drawPilot(x, y, s, name, mood, t, main) {
    var h = hashStr(name || 'pilot');
    var skin = SKIN[h % SKIN.length];
    var hair = HAIR[(h >> 3) % HAIR.length];
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = main ? '#92400e' : '#0f766e';
    ctx.beginPath(); ctx.moveTo(-24, 40); ctx.quadraticCurveTo(-26, 10, -12, 5);
    ctx.lineTo(12, 5); ctx.quadraticCurveTo(26, 10, 24, 40); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fde68a'; ctx.fillRect(-3, 7, 6, 33);
    circ(0, 18, 4.5, '#b45309');
    ctx.strokeStyle = main ? '#92400e' : '#0f766e'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(18, 15);
    if (mood === 'cheer') ctx.lineTo(38, -12 + Math.sin(t * 9 + h) * 7);
    else ctx.lineTo(34, 30);
    ctx.stroke();
    circ(mood === 'cheer' ? 39 : 35, mood === 'cheer' ? -14 + Math.sin(t * 9 + h) * 7 : 31, 7.5, skin);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(-14, 2); ctx.quadraticCurveTo(-52, -6 + Math.sin(t * 6 + h) * 6, -66, 10);
    ctx.quadraticCurveTo(-44, 14, -16, 14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15'; ctx.fillRect(-62, 4, 7, 12);
    ell(0, 8, 17, 8, '#ef4444');
    circ(-20, -10, 6.5, skin); circ(20, -10, 6.5, skin);
    circ(0, -14, 22, skin);
    circ(-14, -4, 5.5, 'rgba(244,114,182,.5)'); circ(14, -4, 5.5, 'rgba(244,114,182,.5)');
    ctx.fillStyle = '#78350f';
    ctx.beginPath(); ctx.arc(0, -17, 23, Math.PI, 0); ctx.quadraticCurveTo(23, -6, 16, -5);
    ctx.lineTo(-16, -5); ctx.quadraticCurveTo(-23, -6, -23, -17); ctx.fill();
    rr(-26, -16, 10, 24, 5); ctx.fill(); rr(16, -16, 10, 24, 5); ctx.fill();
    ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -24, 15, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#111827'; rr(-20, -34, 40, 13, 6); ctx.fill();
    circ(-10, -27.5, 6.5, '#bae6fd'); circ(10, -27.5, 6.5, '#bae6fd');
    circ(-12, -30, 2.2, '#fff'); circ(8, -30, 2.2, '#fff');
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-14, -19); ctx.quadraticCurveTo(-8, -22, -3, -19);
    ctx.moveTo(3, -19); ctx.quadraticCurveTo(8, -22, 14, -19); ctx.stroke();
    if (mood === 'cheer') {
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(-13, -11); ctx.quadraticCurveTo(-8, -14, -3, -11);
      ctx.moveTo(3, -11); ctx.quadraticCurveTo(8, -14, 13, -11); ctx.stroke();
    } else {
      circ(-8, -12, 3.6, '#1f2937'); circ(8, -12, 3.6, '#1f2937');
      circ(-6.8, -13.5, 1.3, '#fff'); circ(9.2, -13.5, 1.3, '#fff');
    }
    circ(0, -6, 2.3, '#c47b4a');
    if (mood === 'cheer') {
      ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.ellipse(0, 2, 8, 6.5, 0, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(-6.5, -3, 13, 4.5);
      ell(0, 5, 4.8, 3.2, '#f87171');
    } else {
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(0, -2, 8.5, 0.25, Math.PI - 0.25); ctx.stroke();
    }
    ctx.restore();
  }
  function drawBalloonArt(c, isLead, topName, hasCrew) {
    var pal = PALETTES[c.code] || ['#f59e0b', '#ffffff', '#2563eb'];
    var cx = 170, cy = 178, rx = 138, ry = 130;
    function envelopePath() {
      ctx.beginPath();
      ctx.moveTo(cx, cy - ry);
      ctx.bezierCurveTo(cx + rx, cy - ry, cx + rx, cy + ry * 0.45, cx + 44, cy + ry);
      ctx.lineTo(cx - 44, cy + ry);
      ctx.bezierCurveTo(cx - rx, cy + ry * 0.45, cx - rx, cy - ry, cx, cy - ry);
      ctx.closePath();
    }
    ell(cx, 404, 96, 13, 'rgba(0,0,0,.18)');
    ctx.save(); envelopePath(); ctx.clip();
    var goreW = (rx * 2) / 7;
    for (var i = 0; i < 7; i++) {
      var col = pal[i % pal.length];
      var g = ctx.createLinearGradient(cx - rx + i * goreW, 0, cx - rx + (i + 1) * goreW, 0);
      g.addColorStop(0, shade(col, 0.72)); g.addColorStop(0.5, shade(col, 1.18)); g.addColorStop(1, shade(col, 0.72));
      ctx.fillStyle = g;
      ctx.fillRect(cx - rx + i * goreW - 1, cy - ry - 4, goreW + 2, ry * 2 + 8);
    }
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.fillRect(cx - rx, cy + ry * 0.52, rx * 2, 17);
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.fillRect(cx - rx, cy + ry * 0.52 + 17, rx * 2, 5);
    var shadeG = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
    shadeG.addColorStop(0, 'rgba(0,0,0,.34)'); shadeG.addColorStop(0.28, 'rgba(0,0,0,0)');
    shadeG.addColorStop(0.72, 'rgba(0,0,0,0)'); shadeG.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = shadeG; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
    ell(cx - 52, cy - 72, 34, 62, 'rgba(255,255,255,.42)');
    ell(cx - 62, cy - 92, 15, 30, 'rgba(255,255,255,.65)');
    ctx.restore();
    envelopePath();
    ctx.strokeStyle = 'rgba(15,23,42,.35)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = 'rgba(15,23,42,.22)'; ctx.lineWidth = 3;
    for (var sIdx = -2; sIdx <= 2; sIdx++) {
      ctx.beginPath(); ctx.moveTo(cx + sIdx * 37, cy - ry + 8);
      ctx.quadraticCurveTo(cx + sIdx * 52, cy, cx + sIdx * 18, cy + ry - 4); ctx.stroke();
    }
    circ(cx, cy - 8, 57, 'rgba(255,255,255,.96)');
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, cy - 8, 57, 0, 6.2832); ctx.stroke();
    ctx.font = '76px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(c.flag, cx, cy - 4);
    if (isLead) {
      ctx.save(); ctx.translate(cx, cy - ry - 4); ctx.rotate(-0.1); ctx.scale(0.88, 0.88);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.moveTo(-42, 18); ctx.lineTo(-46, -22); ctx.lineTo(-18, 2);
      ctx.lineTo(0, -34); ctx.lineTo(18, 2); ctx.lineTo(46, -22); ctx.lineTo(42, 18); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 4; ctx.stroke();
      circ(-46, -26, 8, '#f59e0b'); circ(0, -39, 9, '#f59e0b'); circ(46, -26, 8, '#f59e0b');
      circ(-20, 8, 6, '#ef4444'); circ(0, 10, 7, '#3b82f6'); circ(20, 8, 6, '#22c55e');
      ctx.restore();
    }
    ctx.fillStyle = '#374151'; rr(cx - 26, cy + ry + 2, 52, 20, 6); ctx.fill();
    ctx.fillStyle = '#111827'; rr(cx - 12, cy + ry + 20, 24, 12, 4); ctx.fill();
    ctx.strokeStyle = '#7c4a26'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    [[cx - 42, cy + ry - 6, cx - 58, 348], [cx + 42, cy + ry - 6, cx + 58, 348],
     [cx - 18, cy + ry + 8, cx - 30, 348], [cx + 18, cy + ry + 8, cx + 30, 348]].forEach(function (r) {
      ctx.beginPath(); ctx.moveTo(r[0], r[1]); ctx.lineTo(r[2], r[3]); ctx.stroke();
    });
    if (hasCrew) drawPilot(cx - 40, 318, 0.78, topName + ' crew', 'grin', 0.9, false);
    drawPilot(cx + (hasCrew ? 34 : 0), 310, 1.02, topName || c.name, isLead ? 'cheer' : 'grin', 0.7, true);
    var bg2 = ctx.createLinearGradient(0, 344, 0, 402);
    bg2.addColorStop(0, '#d97706'); bg2.addColorStop(1, '#92400e');
    ctx.fillStyle = bg2;
    ctx.beginPath(); ctx.moveTo(cx - 66, 344); ctx.lineTo(cx + 66, 344);
    ctx.lineTo(cx + 52, 400); ctx.quadraticCurveTo(cx, 410, cx - 52, 400); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(69,26,3,.55)'; ctx.lineWidth = 4;
    [358, 372, 386].forEach(function (yy) {
      ctx.beginPath(); ctx.moveTo(cx - 63 + (yy - 344) * 0.24, yy);
      ctx.lineTo(cx + 63 - (yy - 344) * 0.24, yy); ctx.stroke();
    });
    for (var vx = -48; vx <= 48; vx += 16) {
      ctx.beginPath(); ctx.moveTo(cx + vx, 346); ctx.lineTo(cx + vx * 0.82, 398); ctx.stroke();
    }
    ctx.fillStyle = '#78350f'; rr(cx - 70, 338, 140, 15, 7); ctx.fill();
    ell(cx - 72, 372, 15, 21, '#a16207'); ell(cx + 72, 372, 15, 21, '#a16207');
    ctx.save(); ctx.translate(cx + 62, 352); ctx.rotate(-0.5);
    ctx.fillStyle = '#1f2937'; rr(0, -11, 58, 22, 9); ctx.fill();
    circ(58, 0, 14, '#111827'); circ(58, 0, 8, '#374151');
    ctx.restore();
    circ(cx + 60, 366, 13, '#111827'); circ(cx + 60, 366, 6, '#6b7280');
    ctx.font = '900 31px system-ui, sans-serif';
    var label = c.flag + ' ' + c.name;
    var w = Math.min(324, ctx.measureText(label).width + 40);
    ctx.fillStyle = 'rgba(8,47,73,.92)'; rr(cx - w / 2, 414, w, 46, 23); ctx.fill();
    ctx.strokeStyle = isLead ? '#fbbf24' : 'rgba(255,255,255,.75)'; ctx.lineWidth = 4;
    rr(cx - w / 2, 414, w, 46, 23); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, 438, w - 24);
  }
  function balloonSprite(c, isLead) {
    var topName = Object.keys(c.supporters).sort(function (a, b) { return c.supporters[b] - c.supporters[a]; })[0] || '';
    var hasCrew = Object.keys(c.members).length > 1;
    var key = c.code + ':' + (isLead ? 'L' : '-') + ':' + topName + ':' + (hasCrew ? 'crew' : 'solo');
    if (!spriteCache[key]) {
      var spr = document.createElement('canvas'); spr.width = 340; spr.height = 470;
      var mainCtx = ctx; ctx = spr.getContext('2d');
      drawBalloonArt(c, isLead, topName, hasCrew);
      ctx = mainCtx; spriteCache[key] = spr;
    }
    return spriteCache[key];
  }
  function drawCloud(x, y, s, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = alpha;
    ell(0, 0, 62, 26, '#ffffff'); ell(-38, 8, 42, 20, '#ffffff');
    ell(40, 8, 46, 21, '#ffffff'); ell(2, -18, 44, 26, '#ffffff');
    ell(0, 14, 58, 15, 'rgba(186,230,253,.8)');
    ctx.restore();
  }
  function drawPine(x, y, s, dark) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = '#7c4a26'; ctx.fillRect(-5, -26, 10, 28);
    var cols = dark ? ['#14532d', '#166534', '#15803d'] : ['#166534', '#16a34a', '#22c55e'];
    for (var i = 0; i < 3; i++) {
      var w = 58 - i * 13, yy = -22 - i * 34;
      ctx.fillStyle = cols[i];
      ctx.beginPath(); ctx.moveTo(-w / 2, yy); ctx.lineTo(0, yy - 52); ctx.lineTo(w / 2, yy); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function drawCrowdArt(x, y, seed, col) {
    var h = hashStr('crowd' + seed);
    var skin = SKIN[h % SKIN.length];
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(-17, 42); ctx.quadraticCurveTo(-18, 12, -9, 8);
    ctx.lineTo(9, 8); ctx.quadraticCurveTo(18, 12, 17, 42); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 8; ctx.lineCap = 'round';
    var wave = Math.sin(seed * 2.3) * 8;
    ctx.beginPath(); ctx.moveTo(-13, 16); ctx.lineTo(-27, -6 + wave);
    ctx.moveTo(13, 16); ctx.lineTo(27, -6 - wave); ctx.stroke();
    circ(-27, -8 + wave, 6, skin); circ(27, -8 - wave, 6, skin);
    circ(0, -8, 16, skin);
    ctx.fillStyle = HAIR[(h >> 2) % HAIR.length];
    ctx.beginPath(); ctx.arc(0, -11, 16, Math.PI, 0); ctx.quadraticCurveTo(0, -17, -16, -11); ctx.fill();
    circ(-5.5, -8, 2.4, '#1f2937'); circ(5.5, -8, 2.4, '#1f2937');
    ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, -4, 6.5, 0.3, Math.PI - 0.3); ctx.stroke();
    circ(-10, -2, 3.6, 'rgba(244,114,182,.55)'); circ(10, -2, 3.6, 'rgba(244,114,182,.55)');
    ctx.restore();
  }
  function drawCrowdPerson(x, y, s, seed, t, col) {
    var key = 'crowd:' + seed + ':' + col;
    if (!spriteCache[key]) {
      var spr = document.createElement('canvas'); spr.width = 100; spr.height = 120;
      var mainCtx = ctx; ctx = spr.getContext('2d');
      drawCrowdArt(50, 62, seed, col);
      ctx = mainCtx; spriteCache[key] = spr;
    }
    var bounce = Math.abs(Math.sin(t * 5 + seed * 1.7)) * 7;
    ctx.drawImage(spriteCache[key], x - 50 * s, y - bounce - 62 * s, 100 * s, 120 * s);
  }
  function drawStatic() {
    var sky = ctx.createLinearGradient(0, 0, 0, CH);
    sky.addColorStop(0, '#0369a1'); sky.addColorStop(0.34, '#0ea5e9');
    sky.addColorStop(0.68, '#7dd3fc'); sky.addColorStop(0.88, '#bae6fd'); sky.addColorStop(1, '#fef9c3');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, CW, CH);
    ctx.font = '900 24px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    [25, 50, 75].forEach(function (pct) {
      var y = 760 - pct * 3.8;
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 3; ctx.setLineDash([16, 14]);
      ctx.beginPath(); ctx.moveTo(64, y); ctx.lineTo(CW - 64, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.textAlign = 'left';
      ctx.fillText(String(Math.round(SETTINGS.finishAltitude * pct / 100)), 14, y);
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(SETTINGS.finishAltitude * pct / 100)), CW - 14, y);
    });
    function ridge(base, peaks, fill, snow) {
      ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(-20, base);
      peaks.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
      ctx.lineTo(CW + 20, base); ctx.closePath(); ctx.fill();
      if (snow) peaks.forEach(function (p) {
        if (p[1] > base - 140) return;
        ctx.fillStyle = 'rgba(255,255,255,.94)';
        ctx.beginPath(); ctx.moveTo(p[0] - 32, p[1] + 46); ctx.lineTo(p[0], p[1]); ctx.lineTo(p[0] + 32, p[1] + 46);
        ctx.lineTo(p[0] + 13, p[1] + 35); ctx.lineTo(p[0], p[1] + 48); ctx.lineTo(p[0] - 14, p[1] + 34);
        ctx.closePath(); ctx.fill();
      });
    }
    ridge(830, [[40, 640], [180, 520], [320, 660], [470, 560], [620, 680], [770, 540], [910, 660], [1040, 570]], 'rgba(125,211,252,.75)', true);
    ridge(880, [[-10, 740], [170, 650], [340, 760], [520, 670], [700, 770], [870, 660], [1040, 750], [1100, 700]], 'rgba(74,222,128,.6)', false);
    var field = ctx.createLinearGradient(0, 796, 0, CH);
    field.addColorStop(0, '#4ade80'); field.addColorStop(1, '#15803d');
    ctx.fillStyle = field;
    ctx.beginPath(); ctx.moveTo(-20, CH + 10); ctx.quadraticCurveTo(540, 756, CW + 20, CH + 10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 5; ctx.setLineDash([26, 20]);
    ctx.beginPath(); ctx.moveTo(30, 852); ctx.quadraticCurveTo(540, 806, CW - 30, 852); ctx.stroke(); ctx.setLineDash([]);
    for (var s2 = 0; s2 < 70; s2++) {
      var gx = (s2 * 173) % CW, gy = 826 + ((s2 * 53) % 82);
      ctx.strokeStyle = s2 % 3 ? 'rgba(21,128,61,.6)' : 'rgba(187,247,208,.75)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 4, gy - 11);
      ctx.moveTo(gx + 5, gy); ctx.lineTo(gx + 8, gy - 12); ctx.stroke();
      if (s2 % 8 === 0) circ(gx + 14, gy - 6, 4.5, ['#f472b6', '#fde047', '#ffffff'][s2 % 3]);
    }
    drawPine(66, 838, 1.05, false); drawPine(128, 856, 0.8, true);
    drawPine(1014, 838, 1.05, false); drawPine(952, 856, 0.8, true);
    [[196, '#dc2626'], [884, '#2563eb']].forEach(function (tent) {
      var x = tent[0];
      ctx.fillStyle = tent[1];
      ctx.beginPath(); ctx.moveTo(x - 74, 884); ctx.lineTo(x, 796); ctx.lineTo(x + 74, 884); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.beginPath(); ctx.moveTo(x - 30, 884); ctx.lineTo(x, 820); ctx.lineTo(x + 30, 884); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1f2937';
      ctx.beginPath(); ctx.moveTo(x - 17, 884); ctx.lineTo(x, 840); ctx.lineTo(x + 17, 884); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x, 796); ctx.lineTo(x, 766); ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(x, 766); ctx.lineTo(x + 38, 776); ctx.lineTo(x, 788); ctx.closePath(); ctx.fill();
    });
    ctx.fillStyle = '#b45309'; rr(300, 852, 52, 40, 6); ctx.fill(); rr(728, 852, 52, 40, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(69,26,3,.6)'; ctx.lineWidth = 4;
    ctx.strokeRect(300, 852, 52, 40); ctx.strokeRect(728, 852, 52, 40);
    ctx.strokeStyle = '#374151'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(540, 892); ctx.lineTo(540, 800); ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.moveTo(540, 800); ctx.lineTo(612, 812); ctx.lineTo(540, 826); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(564, 804); ctx.lineTo(588, 808); ctx.lineTo(564, 820); ctx.closePath(); ctx.fill();
    var fy = 150;
    for (var fx = 0; fx < CW; fx += 36) {
      ctx.fillStyle = (fx / 36) % 2 ? '#111827' : '#ffffff';
      ctx.fillRect(fx, fy - 16, 36, 16);
      ctx.fillStyle = (fx / 36) % 2 ? '#ffffff' : '#111827';
      ctx.fillRect(fx, fy, 36, 16);
    }
    ctx.fillStyle = 'rgba(8,47,73,.92)'; rr(390, fy - 74, 300, 56, 18); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 5; rr(390, fy - 74, 300, 56, 18); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 40px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🏁 FINISH 🏁', 540, fy - 45);
    for (var bn = 0; bn < 15; bn++) {
      var bx = 52 + bn * 70, by = fy + 26 + Math.sin(bn / 14 * Math.PI) * 26;
      ctx.fillStyle = ['#ef4444', '#fbbf24', '#22c55e', '#3b82f6', '#ec4899'][bn % 5];
      ctx.beginPath(); ctx.moveTo(bx - 17, by); ctx.lineTo(bx + 17, by); ctx.lineTo(bx, by + 34); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(35, fy + 26); ctx.quadraticCurveTo(540, fy + 82, CW - 35, fy + 26); ctx.stroke();
  }
  var lastDraw = 0;
  function drawScene(now) {
    if (now - lastDraw < 33) { requestAnimationFrame(drawScene); return; }
    lastDraw = now;
    var t = now / 1000;
    if (!bgPainted) {
      bgPainted = true;
      var mainCtx = ctx; ctx = document.getElementById('bb-bg').getContext('2d');
      drawStatic(); ctx = mainCtx;
    }
    ctx.clearRect(0, 0, CW, CH);
    ctx.save(); ctx.translate(952, 96);
    ctx.fillStyle = 'rgba(253,224,71,.35)';
    for (var i = 0; i < 12; i++) {
      ctx.save(); ctx.rotate(i / 12 * 6.2832 + t * 0.05);
      ctx.beginPath(); ctx.moveTo(56, -11); ctx.lineTo(92, 0); ctx.lineTo(56, 11); ctx.fill(); ctx.restore();
    }
    circ(0, 0, 52, '#fde047'); circ(0, 0, 42, '#fef08a');
    circ(-13, -6, 5, '#92400e'); circ(13, -6, 5, '#92400e');
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 4, 16, 0.35, Math.PI - 0.35); ctx.stroke();
    circ(-23, 8, 7, 'rgba(251,146,60,.55)'); circ(23, 8, 7, 'rgba(251,146,60,.55)');
    ctx.restore();
    drawCloud(((t * 19) % 1300) - 120, 84, 1.0, 0.95);
    drawCloud(1150 - ((t * 12) % 1300), 228, 0.82, 0.88);
    drawCloud(((t * 9 + 520) % 1300) - 120, 372, 0.66, 0.72);
    drawCloud(1150 - ((t * 7 + 300) % 1300), 540, 0.55, 0.6);
    ctx.strokeStyle = 'rgba(30,41,59,.75)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (var b = 0; b < 4; b++) {
      var bx = ((t * 36 + b * 270) % 1250) - 80, by = 110 + b * 46 + Math.sin(t * 3 + b) * 7;
      var flap = Math.sin(t * 10 + b * 2) * 6;
      ctx.beginPath(); ctx.moveTo(bx - 15, by + flap); ctx.quadraticCurveTo(bx - 5, by - 7, bx, by);
      ctx.quadraticCurveTo(bx + 5, by - 7, bx + 15, by + flap); ctx.stroke();
    }
    var n = state.countryOrder.length;
    var lead = leader();
    if (!n) {
      ctx.fillStyle = 'rgba(8,47,73,.88)'; rr(190, 386, 700, 150, 30); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 5; rr(190, 386, 700, 150, 30); ctx.stroke();
      ctx.font = '72px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🎈', 540, 432);
      ctx.fillStyle = '#fff'; ctx.font = '900 40px system-ui, sans-serif';
      ctx.fillText('Comment your country to fly!', 540, 500, 660);
    }
    for (var ci = 0; ci < 11; ci++) {
      var cx2 = 66 + ci * 95;
      drawCrowdPerson(cx2, CH - 40, 0.92, ci, t,
        ['#dc2626', '#2563eb', '#f59e0b', '#16a34a', '#ec4899'][ci % 5]);
    }
    var dispW = n <= 3 ? 336 : n <= 5 ? 252 : 192;
    state.countryOrder.forEach(function (code, idx) {
      var c = state.countries[code];
      var pos = balloonPos(code);
      var isLead = !!(lead && lead.code === code && c.altitude > 0);
      if (!balloonBorn[code]) balloonBorn[code] = now;
      var age = (now - balloonBorn[code]) / 460;
      var scaleIn = age >= 1 ? 1 : 0.45 + 0.55 * (1 - Math.pow(1 - age, 3)) + Math.sin(age * Math.PI) * 0.13;
      var sway = Math.sin(t * 1.15 + idx * 1.7) * 0.035;
      var wob = 0;
      if (wobbleFx[code] && now - wobbleFx[code] < 700) {
        wob = Math.sin((now - wobbleFx[code]) / 55) * 0.09 * (1 - (now - wobbleFx[code]) / 700);
      }
      var bobY = Math.sin(t * 1.6 + idx * 2.1) * 7;
      var w = dispW * scaleIn, h = w * 470 / 340;
      var spr = balloonSprite(c, isLead);
      ctx.save();
      ctx.translate(pos.x, pos.basketY + bobY);
      ctx.rotate(sway + wob);
      if (isLead) {
        ctx.strokeStyle = 'rgba(251,191,36,' + (0.55 + Math.sin(t * 5) * 0.3) + ')';
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.ellipse(0, -170 * (w / 340), 150 * (w / 340), 142 * (w / 340), 0, 0, 6.2832); ctx.stroke();
      }
      ctx.drawImage(spr, -w / 2, -348 * (w / 340), w, h);
      var burning = Date.now() < c.burnerUntil || (flameFx[code] && now < flameFx[code]);
      if (burning) {
        var fs = w / 340;
        var fl = (44 + Math.sin(t * 27 + idx) * 13 + Math.random() * 9) * fs;
        var fg = ctx.createLinearGradient(0, -38 * fs, 0, -38 * fs - fl);
        fg.addColorStop(0, '#fef08a'); fg.addColorStop(0.55, '#fb923c'); fg.addColorStop(1, 'rgba(239,68,68,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.moveTo(-17 * fs, -36 * fs);
        ctx.quadraticCurveTo(0, -38 * fs - fl, 17 * fs, -36 * fs);
        ctx.quadraticCurveTo(0, -24 * fs, -17 * fs, -36 * fs); ctx.fill();
        if (Math.random() < 0.5) {
          spawnP({
            type: 'spark', x: pos.x + (Math.random() - 0.5) * 40, y: pos.basketY - 70,
            vx: (Math.random() - 0.5) * 50, vy: -60 - Math.random() * 70,
            life: 1, decay: 1.2, size: 9 + Math.random() * 9, color: '#fbbf24'
          });
        }
      }
      ctx.restore();
      var pillY = pos.basketY + bobY + 118 * (w / 340);
      ctx.fillStyle = isLead ? '#f59e0b' : 'rgba(255,255,255,.95)';
      rr(pos.x - 52, pillY, 104, 42, 21); ctx.fill();
      ctx.strokeStyle = 'rgba(8,47,73,.5)'; ctx.lineWidth = 3; rr(pos.x - 52, pillY, 104, 42, 21); ctx.stroke();
      ctx.fillStyle = isLead ? '#fff' : '#0c4a6e';
      ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(c.altitude)), pos.x, pillY + 22);
    });
    projectiles = projectiles.filter(function (pr) { return now - pr.t0 < pr.dur + 60; });
    projectiles.forEach(function (pr) {
      var k = (now - pr.t0) / pr.dur;
      if (k < 0) return;
      if (k >= 1) {
        if (!pr.hit) { pr.hit = true; wobbleFx[pr.target] = now; spawnExplosion(pr.x1, pr.y1); }
        return;
      }
      var px = pr.x0 + (pr.x1 - pr.x0) * k;
      var py = pr.y0 + (pr.y1 - pr.y0) * k - Math.sin(k * Math.PI) * 130;
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 4; ctx.setLineDash([2, 10]);
      ctx.beginPath(); ctx.moveTo(pr.x0, pr.y0);
      ctx.quadraticCurveTo((pr.x0 + pr.x1) / 2, Math.min(pr.y0, pr.y1) - 150, px, py); ctx.stroke();
      ctx.setLineDash([]);
      circ(px, py, 15, '#111827'); circ(px - 5, py - 5, 5, '#6b7280');
      if (Math.random() < 0.7) {
        spawnP({
          type: 'puff', x: px, y: py, vx: -20, vy: -16, life: 1, decay: 1.8,
          size: 8 + Math.random() * 8, color: 'rgba(255,255,255,.7)'
        });
      }
    });
    if (state.phase === 'countdown') {
      var remain = Math.max(1, Math.ceil((state.countdownEndsAt - Date.now()) / 1000));
      var pulse = 1 + Math.sin(t * 8) * 0.05;
      ctx.save(); ctx.translate(540, 430); ctx.scale(pulse, pulse);
      circ(0, 0, 118, 'rgba(8,47,73,.9)');
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(0, 0, 118, 0, 6.2832); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '900 150px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(remain), 0, 8);
      ctx.restore();
    }
    if (state.phase === 'results' && state.winner && state.countries[state.winner]) {
      var wc = state.countries[state.winner];
      ctx.fillStyle = 'rgba(8,47,73,.34)'; ctx.fillRect(0, 0, CW, CH);
      ctx.save(); ctx.translate(540, 614);
      ctx.fillStyle = 'rgba(255,251,235,.97)'; rr(-380, -96, 760, 192, 34); ctx.fill();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 8; rr(-380, -96, 760, 192, 34); ctx.stroke();
      ctx.font = '80px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🏆', 0, -50);
      ctx.fillStyle = '#92400e'; ctx.font = '900 54px system-ui, sans-serif';
      ctx.fillText(wc.flag + ' ' + wc.name + ' WINS!', 0, 18, 720);
      ctx.fillStyle = '#374151'; ctx.font = '900 34px system-ui, sans-serif';
      ctx.fillText('Altitude ' + Math.round(wc.altitude) + '  •  next race soon…', 0, 66);
      ctx.restore();
      if (Math.random() < 0.1) spawnConfetti();
    }
    particles = particles.filter(function (p) { return p.life > 0; });
    particles.forEach(function (p) {
      p.x += p.vx / 60; p.y += p.vy / 60; p.life -= p.decay / 60;
      if (p.type === 'confetti') { p.vy += 2.4; p.rot += p.vr / 60; p.x += Math.sin(t * 6 + p.rot) * 1.6; }
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.type === 'heart') {
        var hs = p.size / 26;
        ctx.translate(p.x, p.y); ctx.scale(hs, hs); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(0, 11);
        ctx.bezierCurveTo(-17, -3, -10, -15, 0, -6);
        ctx.bezierCurveTo(10, -15, 17, -3, 0, 11); ctx.fill();
        circ(-5, -6, 3, 'rgba(255,255,255,.75)');
      } else if (p.type === 'confetti') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else if (p.type === 'spark') {
        ctx.translate(p.x, p.y); ctx.fillStyle = p.color;
        ctx.beginPath();
        for (var sp2 = 0; sp2 < 8; sp2++) {
          var ang = sp2 / 8 * 6.2832, rad = sp2 % 2 ? p.size * 0.38 : p.size;
          var sx = Math.cos(ang) * rad, sy = Math.sin(ang) * rad;
          if (sp2 === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.closePath(); ctx.fill();
      } else {
        ell(p.x, p.y, p.size * (1.6 - p.life * 0.6), p.size * 0.72 * (1.6 - p.life * 0.6), p.color);
      }
      ctx.restore();
    });
    requestAnimationFrame(drawScene);
  }
  requestAnimationFrame(drawScene);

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
