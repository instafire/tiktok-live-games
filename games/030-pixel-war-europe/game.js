/* Pixel War Europe — glowing pixel map of Europe at night. Keep your country's lights on until morning. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '030-pixel-war-europe',
    nightLengthMs: 15000,       // round timer: night length. 15s is the TEST-FRIENDLY default
                                // so a scripted sequence can reach a dawn; set to 45*60*1000
                                // (45 minutes) for a real live stream.
    drainFractionOfNight: 0.8,  // an unfed country drains to zero after this fraction of the night
    commentLight: 8,            // light added by one country comment
    likeLightPerLike: 0.4,      // light trickle per batched like (liker must have a country first)
    followLight: 10,            // one-off light boost for a follow
    giftLightBase: 4,           // gift light = base + coins/25, capped at giftLightCap
    giftLightPerCoin: 1 / 25,
    giftLightCap: 40,
    neighbourLight: 10,         // light a LARGE gift also gives each neighbouring country
    commentCooldownMs: 5000,    // per-user cooldown between light-giving comments
    maxLightPerSecondPerCountry: 20, // cap on light added per second per country (raid protection)
    leaderboardRows: 5,         // countries shown on the top-5 board
    autoRestart: true,          // start a new night automatically after dawn
    dawnOverlayMs: 6000,        // how long the dawn results stay up before the next night
    countries: [
      { id: 'ireland', name: 'Ireland', flag: '🇮🇪', x: 170, y: 330, rx: 70, ry: 55, color: '#22c55e', aliases: ['ireland', 'irish'] },
      { id: 'uk', name: 'United Kingdom', flag: '🇬🇧', x: 300, y: 300, rx: 80, ry: 110, color: '#3b82f6', aliases: ['uk', 'united kingdom', 'england', 'britain', 'great britain', 'london'] },
      { id: 'norway', name: 'Norway', flag: '🇳🇴', x: 560, y: 140, rx: 70, ry: 110, color: '#06b6d4', aliases: ['norway', 'norwegian'] },
      { id: 'sweden', name: 'Sweden', flag: '🇸🇪', x: 660, y: 220, rx: 75, ry: 110, color: '#eab308', aliases: ['sweden', 'swedish'] },
      { id: 'finland', name: 'Finland', flag: '🇫🇮', x: 800, y: 170, rx: 75, ry: 100, color: '#f8fafc', aliases: ['finland', 'finnish'] },
      { id: 'denmark', name: 'Denmark', flag: '🇩🇰', x: 560, y: 330, rx: 55, ry: 40, color: '#ef4444', aliases: ['denmark', 'danish'] },
      { id: 'netherlands', name: 'Netherlands', flag: '🇳🇱', x: 470, y: 420, rx: 55, ry: 50, color: '#f97316', aliases: ['netherlands', 'holland', 'dutch'] },
      { id: 'belgium', name: 'Belgium', flag: '🇧🇪', x: 440, y: 470, rx: 45, ry: 40, color: '#facc15', aliases: ['belgium', 'belgian'] },
      { id: 'germany', name: 'Germany', flag: '🇩🇪', x: 570, y: 470, rx: 85, ry: 80, color: '#a16207', aliases: ['germany', 'german', 'deutschland'] },
      { id: 'poland', name: 'Poland', flag: '🇵🇱', x: 720, y: 440, rx: 85, ry: 70, color: '#ec4899', aliases: ['poland', 'polish'] },
      { id: 'czechia', name: 'Czechia', flag: '🇨🇿', x: 650, y: 500, rx: 55, ry: 40, color: '#8b5cf6', aliases: ['czechia', 'czech republic', 'czech'] },
      { id: 'france', name: 'France', flag: '🇫🇷', x: 380, y: 560, rx: 95, ry: 95, color: '#60a5fa', aliases: ['france', 'french'] },
      { id: 'switzerland', name: 'Switzerland', flag: '🇨🇭', x: 520, y: 580, rx: 55, ry: 40, color: '#f87171', aliases: ['switzerland', 'swiss'] },
      { id: 'austria', name: 'Austria', flag: '🇦🇹', x: 640, y: 580, rx: 60, ry: 45, color: '#fb7185', aliases: ['austria', 'austrian'] },
      { id: 'hungary', name: 'Hungary', flag: '🇭🇺', x: 730, y: 600, rx: 55, ry: 40, color: '#34d399', aliases: ['hungary', 'hungarian'] },
      { id: 'romania', name: 'Romania', flag: '🇷🇴', x: 830, y: 600, rx: 70, ry: 55, color: '#fbbf24', aliases: ['romania', 'romanian'] },
      { id: 'ukraine', name: 'Ukraine', flag: '🇺🇦', x: 920, y: 470, rx: 90, ry: 75, color: '#38bdf8', aliases: ['ukraine', 'ukrainian'] },
      { id: 'spain', name: 'Spain', flag: '🇪🇸', x: 300, y: 770, rx: 100, ry: 80, color: '#f59e0b', aliases: ['spain', 'espana', 'spanish'] },
      { id: 'portugal', name: 'Portugal', flag: '🇵🇹', x: 170, y: 770, rx: 55, ry: 80, color: '#4ade80', aliases: ['portugal', 'portuguese'] },
      { id: 'italy', name: 'Italy', flag: '🇮🇹', x: 640, y: 700, rx: 60, ry: 110, color: '#a3e635', aliases: ['italy', 'italian', 'italia'] },
      { id: 'greece', name: 'Greece', flag: '🇬🇷', x: 700, y: 880, rx: 60, ry: 70, color: '#22d3ee', aliases: ['greece', 'greek'] },
      { id: 'turkey', name: 'Turkey', flag: '🇹🇷', x: 870, y: 830, rx: 90, ry: 60, color: '#f43f5e', aliases: ['turkey', 'turkiye', 'turkish'] }
    ],
    neighbours: { // large-gift spillover: country id -> neighbour ids
      france: ['spain', 'germany', 'italy', 'belgium', 'switzerland', 'uk'],
      germany: ['france', 'netherlands', 'belgium', 'poland', 'czechia', 'austria', 'switzerland', 'denmark'],
      spain: ['france', 'portugal'],
      italy: ['france', 'switzerland', 'austria'],
      poland: ['germany', 'czechia', 'ukraine'],
      uk: ['ireland', 'france'],
      ukraine: ['poland', 'romania'],
      greece: ['turkey', 'romania'],
      turkey: ['greece'],
      sweden: ['norway', 'finland'],
      norway: ['sweden'],
      finland: ['sweden']
    }
  };

  // ------------------------------------------------------------ state
  var state = {
    night: 1,
    nightEndsAt: Date.now() + SETTINGS.nightLengthMs,
    nightActive: true,
    lights: {},               // country id -> 0..100
    outOrder: [],             // country ids in the order they went dark
    out: {},                  // country id -> true once dark this night
    teams: {},                // viewer name -> country id
    teamMembers: {},          // country id -> {viewer name -> true}
    topContributors: {},      // country id -> {viewer name -> light given}
    lastWinners: [],
    lastOneOut: null,
    nightsCompleted: 0,
    totalComments: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalLightGiven: 0,
    lightAddedWindowAt: 0,
    lightAddedThisSecond: {}  // country id -> light added in the current second
  };
  SETTINGS.countries.forEach(function (c) {
    state.lights[c.id] = 100;
    state.teamMembers[c.id] = {};
    state.topContributors[c.id] = {};
  });
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var topBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var canvas = document.getElementById('pw-canvas');
  var ctx = canvas.getContext('2d');
  var countdownEl = document.getElementById('pw-countdown');
  var nightEl = document.getElementById('pw-night');
  var litEl = document.getElementById('pw-lit');
  var outEl = document.getElementById('pw-out');
  var dawnFillEl = document.getElementById('pw-dawn-fill');
  var dawnOverlayEl = document.getElementById('pw-dawn-overlay');
  document.getElementById('pw-top').appendChild(topBoard.root);
  document.getElementById('pw-feed').appendChild(feed.root);

  var lastTick = Date.now();
  var cityDots = {}; // country id -> [{dx,dy,phase}]
  SETTINGS.countries.forEach(function (c, i) {
    cityDots[c.id] = [];
    for (var d = 0; d < 5; d++) {
      cityDots[c.id].push({
        dx: ((i * 37 + d * 53) % 100 / 100 - 0.5) * c.rx * 1.4,
        dy: ((i * 71 + d * 29) % 100 / 100 - 0.5) * c.ry * 1.4,
        phase: (i + d) * 1.3
      });
    }
  });

  // ------------------------------------------------------------ helpers
  function countryById(id) {
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      if (SETTINGS.countries[i].id === id) return SETTINGS.countries[i];
    }
    return null;
  }
  function normaliseText(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ');
  }
  function matchCountry(text) {
    var raw = String(text || '');
    var norm = ' ' + normaliseText(raw).replace(/\s+/g, ' ').trim() + ' ';
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      var c = SETTINGS.countries[i];
      if (raw.indexOf(c.flag) !== -1) return c;
      for (var j = 0; j < c.aliases.length; j++) {
        var a = c.aliases[j];
        if (norm.indexOf(' ' + a + ' ') !== -1) return c;
      }
    }
    return null;
  }
  function drainPerSec() {
    return 100 / ((SETTINGS.nightLengthMs / 1000) * SETTINGS.drainFractionOfNight);
  }
  function addLight(countryId, amount, viewerName) {
    if (!state.nightActive || state.out[countryId]) return 0;
    var now = Date.now();
    if (now - state.lightAddedWindowAt >= 1000) {
      state.lightAddedWindowAt = now;
      state.lightAddedThisSecond = {};
    }
    var added = state.lightAddedThisSecond[countryId] || 0;
    var allowed = Math.max(0, SETTINGS.maxLightPerSecondPerCountry - added);
    var give = Math.min(amount, allowed);
    if (give <= 0) return 0;
    state.lightAddedThisSecond[countryId] = added + give;
    state.lights[countryId] = Math.min(100, state.lights[countryId] + give);
    state.totalLightGiven += give;
    if (viewerName) {
      state.topContributors[countryId][viewerName] = (state.topContributors[countryId][viewerName] || 0) + give;
    }
    return give;
  }
  function joinTeam(viewerName, country) {
    var prev = state.teams[viewerName];
    if (prev === country.id) return false;
    if (prev && state.teamMembers[prev]) delete state.teamMembers[prev][viewerName];
    state.teams[viewerName] = country.id;
    state.teamMembers[country.id][viewerName] = true;
    return true;
  }
  function countryOut(country) {
    if (state.out[country.id]) return;
    state.out[country.id] = true;
    state.outOrder.push(country.id);
    state.lastOneOut = country.id;
    feed.push({ viewer: null, text: '🌑 ' + country.flag + ' ' + country.name + ' went DARK! Its lights are out.' });
    TikLive.audio.sad();
    renderHud();
    save();
  }
  function dawn() {
    state.nightActive = false;
    state.nightsCompleted++;
    var survivors = SETTINGS.countries.filter(function (c) { return !state.out[c.id] && state.lights[c.id] > 0; });
    state.lastWinners = survivors.map(function (c) { return c.id; });
    var sub = document.getElementById('pw-dawn-sub');
    if (survivors.length) {
      var names = survivors.map(function (c) { return c.flag + ' ' + c.name; }).join(', ');
      sub.textContent = 'Morning breaks over Europe! Still lit: ' + names +
        '. ' + state.outOrder.length + ' countr' + (state.outOrder.length === 1 ? 'y' : 'ies') +
        ' went dark during the night. Confetti over the surviving lands!';
      feed.push({ viewer: null, text: '🌅 DAWN! Winners: ' + names });
    } else {
      var last = countryById(state.lastOneOut);
      sub.textContent = 'Every light went out before dawn… but ' +
        (last ? last.flag + ' ' + last.name : 'no one') +
        ' held on longest and takes the night. A new night begins soon!';
      feed.push({ viewer: null, text: '🌅 DAWN! All dark — last one out: ' + (last ? last.name : 'none') });
    }
    dawnOverlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    renderHud();
    save();
    if (SETTINGS.autoRestart) {
      setTimeout(function () {
        dawnOverlayEl.classList.add('hidden');
        newNight();
      }, SETTINGS.dawnOverlayMs);
    }
  }
  function newNight() {
    state.night++;
    state.nightEndsAt = Date.now() + SETTINGS.nightLengthMs;
    state.nightActive = true;
    state.outOrder = [];
    state.out = {};
    SETTINGS.countries.forEach(function (c) { state.lights[c.id] = 100; });
    feed.push({ viewer: null, text: '🌃 Night ' + state.night + ' begins — all of Europe glows again! Write your country!' });
    renderHud();
    save();
  }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function save() {
    var lights = {};
    SETTINGS.countries.forEach(function (c) { lights[c.id] = Math.round(state.lights[c.id]); });
    store.save({
      night: state.night, nightsCompleted: state.nightsCompleted,
      lights: lights, outCount: state.outOrder.length,
      lastWinners: state.lastWinners,
      teams: Object.keys(state.teams).length,
      totalComments: state.totalComments, totalLikes: state.totalLikes,
      totalGifts: state.totalGifts, totalLightGiven: Math.round(state.totalLightGiven)
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var remaining = state.nightActive ? Math.max(0, state.nightEndsAt - Date.now()) : 0;
    countdownEl.textContent = fmtTime(remaining);
    nightEl.textContent = String(state.night);
    var lit = SETTINGS.countries.filter(function (c) { return !state.out[c.id]; }).length;
    litEl.textContent = lit + ' / ' + SETTINGS.countries.length;
    outEl.textContent = String(state.outOrder.length);
    var progress = state.nightActive
      ? 1 - remaining / SETTINGS.nightLengthMs
      : 1;
    dawnFillEl.style.width = Math.round(progress * 100) + '%';
    var rows = SETTINGS.countries.slice().sort(function (a, b) { return state.lights[b.id] - state.lights[a.id]; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (c) {
        var top = state.topContributors[c.id];
        var best = '';
        var bestVal = 0;
        Object.keys(top).forEach(function (n) { if (top[n] > bestVal) { bestVal = top[n]; best = n; } });
        return {
          name: c.flag + ' ' + c.name + (best ? ' — ' + best : ''),
          photoUrl: '', value: Math.round(state.lights[c.id]), color: c.color
        };
      });
    topBoard.render(rows);
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Night sky.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#020617'); sky.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Stars.
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    for (var s = 0; s < 50; s++) {
      ctx.fillRect((s * 211) % W, (s * 149) % 260, 3, 3);
    }
    // Moon.
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath(); ctx.arc(120, 110, 46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(254,249,195,.2)';
    ctx.beginPath(); ctx.arc(120, 110, 72, 0, Math.PI * 2); ctx.fill();
    // Countries: glowing blobs, dimming as light drains.
    SETTINGS.countries.forEach(function (c) {
      var light = state.lights[c.id];
      var isOut = state.out[c.id];
      var glow = isOut ? 0 : light / 100;
      ctx.save();
      ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, Math.PI * 2);
      if (!isOut) {
        ctx.shadowColor = c.color;
        ctx.shadowBlur = 18 + glow * 30;
      }
      ctx.fillStyle = isOut ? '#1f2937' : c.color;
      ctx.globalAlpha = isOut ? 0.9 : 0.25 + glow * 0.75;
      ctx.fill();
      ctx.restore();
      // Twinkling city lights.
      if (!isOut && light > 0) {
        cityDots[c.id].forEach(function (d, i) {
          var tw = 0.4 + 0.6 * Math.abs(Math.sin(now / 400 + d.phase));
          ctx.fillStyle = 'rgba(255, 244, 180, ' + (tw * glow).toFixed(2) + ')';
          ctx.beginPath(); ctx.arc(c.x + d.dx, c.y + d.dy, 5, 0, Math.PI * 2); ctx.fill();
        });
      }
      // Label + light %.
      ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = isOut ? 'rgba(255,255,255,.35)' : '#fff';
      ctx.fillText(c.flag + ' ' + c.name, c.x, c.y - c.ry - 10);
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillStyle = isOut ? 'rgba(255,255,255,.3)' : (light < 25 ? '#fca5a5' : '#fef9c3');
      ctx.fillText(isOut ? 'DARK' : Math.round(light) + '%', c.x, c.y + 8);
    });
    // Dawn gradient creeping in from the east (right) as the timer runs down.
    var progress = state.nightActive
      ? 1 - Math.max(0, state.nightEndsAt - now) / SETTINGS.nightLengthMs
      : 1;
    if (progress > 0.05) {
      var dawnGrad = ctx.createLinearGradient(W, 0, W - W * 0.55, 0);
      dawnGrad.addColorStop(0, 'rgba(251, 146, 60, ' + (progress * 0.5).toFixed(2) + ')');
      dawnGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = dawnGrad;
      ctx.fillRect(0, 0, W, H);
    }
    // Compass + legend.
    ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.fillText('N ↑', W - 80, 60);
    ctx.fillText('EUROPE AT NIGHT — keep your country lit until dawn', 30, H - 24);
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var country = matchCountry(ev.text);
    if (!country) {
      feed.push({ viewer: ev.viewer, text: '💬 "' + (ev.text.length > 40 ? ev.text.slice(0, 40) + '…' : ev.text) + '" — no country in that comment. Write your country to light it up!' });
      save();
      return;
    }
    if (!cooldowns.check('light:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      feed.push({ viewer: ev.viewer, text: '💬 light on cooldown for ' + country.flag + ' ' + country.name + ' — try again in a few seconds' });
      return;
    }
    queueFx.push({
      run: function () {
        var switched = joinTeam(ev.viewer.name, country);
        var gave = addLight(country.id, SETTINGS.commentLight, ev.viewer.name);
        feed.push({
          viewer: ev.viewer,
          text: (switched ? 'joined ' : 'fed ') + country.flag + ' ' + country.name + ' +' + Math.round(gave) + ' light!' +
            (gave < SETTINGS.commentLight ? ' (country cap hit)' : '')
        });
        if (gave > 0) TikLive.audio.pop();
        renderHud();
        save();
      }
    });
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var countryId = state.teams[ev.viewer.name];
    if (!countryId) {
      feed.push({ viewer: ev.viewer, text: '🎁 sent a gift but has no country yet — write your country first to light it up!' });
      save();
      return;
    }
    var country = countryById(countryId);
    var amount = Math.min(SETTINGS.giftLightCap, SETTINGS.giftLightBase + (ev.coins || 0) * SETTINGS.giftLightPerCoin);
    queueFx.push({
      run: function () {
        var gave = addLight(country.id, amount, ev.viewer.name);
        var extra = '';
        if (ev.tier === 'large') {
          var nbs = SETTINGS.neighbours[country.id] || [];
          var lit = [];
          nbs.forEach(function (nbId) {
            if (addLight(nbId, SETTINGS.neighbourLight, ev.viewer.name) > 0) lit.push(countryById(nbId).name);
          });
          if (lit.length) extra = ' Neighbours lit too: ' + lit.join(', ') + '!';
        }
        feed.push({ viewer: ev.viewer, text: '🎁 big boost for ' + country.flag + ' ' + country.name + ' +' + Math.round(gave) + ' light!' + extra });
        TikLive.audio.chaChing();
        renderHud();
        save();
      }
    });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var countryId = state.teams[ev.viewer.name];
    if (!countryId) return; // likes only trickle once the liker has picked a country
    var gave = addLight(countryId, n * SETTINGS.likeLightPerLike, ev.viewer.name);
    if (gave > 0) { renderHud(); save(); }
  });
  TikLive.on('follow', function (ev) {
    var countryId = state.teams[ev.viewer.name];
    if (!countryId) {
      feed.push({ viewer: ev.viewer, text: '➕ followed — write your country to give it a light boost!' });
      return;
    }
    var country = countryById(countryId);
    queueFx.push({
      run: function () {
        var gave = addLight(country.id, SETTINGS.followLight, ev.viewer.name);
        feed.push({ viewer: ev.viewer, text: '➕ followed — +' + Math.round(gave) + ' light for ' + country.flag + ' ' + country.name + '!' });
        TikLive.audio.pop();
        renderHud();
        save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — tell your country to come light it up!' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the night — write your country to light it up! 🌍' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes drain + timer
    if (!state.nightActive) return;
    var now = Date.now();
    var dt = Math.min(1, (now - lastTick) / 1000);
    lastTick = now;
    var drain = drainPerSec() * dt;
    SETTINGS.countries.forEach(function (c) {
      if (state.out[c.id]) return;
      state.lights[c.id] = Math.max(0, state.lights[c.id] - drain);
      if (state.lights[c.id] <= 0) countryOut(c);
    });
    if (now >= state.nightEndsAt) { dawn(); return; }
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'France!' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'España' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Germany 🇩🇪' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Italy' }, delayMs: 1200 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 20 }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'Poland' }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'France' }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 1200 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'Greece' }, delayMs: 1200 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'hello everyone' }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var lights = {};
      SETTINGS.countries.forEach(function (c) { lights[c.id] = Math.round(state.lights[c.id]); });
      return {
        game: SETTINGS.gameId, night: state.night,
        nightsCompleted: state.nightsCompleted,
        nightActive: state.nightActive,
        remainingMs: state.nightActive ? Math.max(0, state.nightEndsAt - Date.now()) : 0,
        lights: lights,
        outCount: state.outOrder.length,
        outOrder: state.outOrder.slice(),
        lastWinners: state.lastWinners.slice(),
        lastOneOut: state.lastOneOut,
        teams: Object.keys(state.teams).length,
        totalComments: state.totalComments, totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalLightGiven: Math.round(state.totalLightGiven)
      };
    },
    reset: function () {
      state.night = 1;
      state.nightEndsAt = Date.now() + SETTINGS.nightLengthMs;
      state.nightActive = true;
      state.outOrder = [];
      state.out = {};
      state.teams = {};
      state.lastWinners = [];
      state.lastOneOut = null;
      state.nightsCompleted = 0;
      state.totalComments = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalLightGiven = 0;
      SETTINGS.countries.forEach(function (c) {
        state.lights[c.id] = 100;
        state.teamMembers[c.id] = {};
        state.topContributors[c.id] = {};
      });
      dawnOverlayEl.classList.add('hidden');
      store.clear();
      renderHud();
    }
  });
})();
