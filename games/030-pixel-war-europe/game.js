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
    for (var d = 0; d < 15; d++) {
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
    var cp0 = cpos(countryById(countryId));
    spawnFx(cp0.x, cp0.y - 30, 'spark', Math.min(16, 4 + Math.round(give / 3)), countryById(countryId).color, '+' + Math.round(give));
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
    var op = cpos(country); spawnFx(op.x, op.y - 40, 'smoke', 12, '#94a3b8');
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
    survivors.forEach(function (c) { var dp = cpos(c); spawnFx(dp.x, dp.y - 90, 'confetti', 34); });
    spawnFx(540, 200, 'confetti', 50);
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
    spawnFx(540, 420, 'spark', 30, '#fde047');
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
  // ------------------------------------------------------------ presentation fx
  var fx = [];
  var cellCache = {};
  function cpos(c) { return { x: c.x, y: 46 + c.y * 0.755, rx: c.rx, ry: c.ry * 0.80 }; }
  function spawnFx(x, y, kind, n, color, text) {
    for (var i = 0; i < (n || 8); i++) {
      fx.push({
        kind: kind, x: x + (Math.random() - 0.5) * 110, y: y + (Math.random() - 0.5) * 70,
        vx: (Math.random() - 0.5) * 3.2, vy: kind === 'confetti' ? 1.4 + Math.random() * 2.6 : kind === 'smoke' ? -0.9 - Math.random() : -1.4 - Math.random() * 2.4,
        life: 1, decay: kind === 'confetti' ? 0.0035 + Math.random() * 0.005 : 0.008 + Math.random() * 0.011,
        size: 7 + Math.random() * 13, rot: Math.random() * 6.28,
        color: color || ['#fbbf24', '#f472b6', '#38bdf8', '#a3e635', '#fff'][i % 5],
        text: i === 0 ? text : null
      });
    }
    if (fx.length > 300) fx.splice(0, fx.length - 300);
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function hash2(a, b) {
    var h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return h - Math.floor(h);
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  var SHORT = { uk: 'UK', netherlands: 'Holland', czechia: 'Czechia' };
  var LABEL_OFF = {
    ireland: [-6, -6], uk: [-58, -64], norway: [-52, -58], sweden: [6, -86], finland: [62, -42],
    denmark: [6, -58], netherlands: [-78, -40], belgium: [-128, 54], germany: [34, -62],
    poland: [58, -62], czechia: [92, 14], france: [-52, -66], switzerland: [-96, 30],
    austria: [-64, 66], hungary: [112, 80], romania: [88, -18], ukraine: [18, -56],
    spain: [-20, -80], portugal: [-34, -66], italy: [96, -46], greece: [74, 18], turkey: [0, -62]
  };
  var SKIN = ['#f2c29b', '#8d5a3b', '#ffd9b3', '#c68642', '#6b4226'];
  function drawCitizen(x, y, s, color, skin, now, phase, happy) {
    var bob = Math.sin(now / 360 + phase) * 3.4;
    ctx.save(); ctx.translate(x, y + bob); ctx.scale(s, s);
    ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-3, -22); ctx.lineTo(-6, 0); ctx.moveTo(4, -22); ctx.lineTo(8, 0); ctx.stroke();
    ctx.fillStyle = color; rr(-13, -54, 26, 36, 10); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-13, -40, 26, 5);
    ctx.strokeStyle = skin; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(11, -46); ctx.lineTo(24, -34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-11, -46); ctx.lineTo(-20, happy ? -62 : -30); ctx.stroke();
    // lantern with warm glow
    ctx.fillStyle = 'rgba(251,191,36,.30)'; ctx.beginPath(); ctx.arc(29, -26, 17, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#78350f'; rr(22, -38, 14, 20, 3); ctx.fill();
    ctx.fillStyle = '#fde047'; rr(25, -34, 8, 12, 2); ctx.fill();
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(0, -66, 13.5, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#2b2118'; ctx.beginPath(); ctx.arc(0, -72, 13.5, Math.PI, 6.29); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(-4.5, -65, 1.9, 0, 6.29); ctx.arc(4.5, -65, 1.9, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2;
    ctx.beginPath();
    if (happy) ctx.arc(0, -60, 5, 0.3, Math.PI - 0.3);
    else { ctx.moveTo(-4, -57); ctx.lineTo(4, -57); }
    ctx.stroke();
    ctx.restore();
  }
  function drawCountry(c, idx, now) {
    var p = cpos(c);
    var light = state.lights[c.id];
    var isOut = state.out[c.id];
    var glow = isOut ? 0 : light / 100;
    var flicker = (!isOut && light < 28) ? (0.55 + 0.45 * Math.abs(Math.sin(now / 130 + idx * 2.4))) : 1;
    // halo
    if (!isOut) {
      var hg = ctx.createRadialGradient(p.x, p.y, 8, p.x, p.y, Math.max(p.rx, p.ry) * 1.55);
      hg.addColorStop(0, c.color + '55'); hg.addColorStop(1, c.color + '00');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.rx * 1.55, p.ry * 1.55, 0, 0, 6.29); ctx.fill();
    }
    // pixel-art landmass: chunky cells, noisy coastline, beveled shades (cells cached)
    var cache = cellCache[c.id];
    if (!cache) {
      cache = cellCache[c.id] = [];
      var cell0 = 20;
      for (var gy0 = Math.floor((p.y - p.ry) / cell0); gy0 <= Math.ceil((p.y + p.ry) / cell0); gy0++) {
        for (var gx0 = Math.floor((p.x - p.rx) / cell0); gx0 <= Math.ceil((p.x + p.rx) / cell0); gx0++) {
          var px0 = gx0 * cell0 + cell0 / 2, py0 = gy0 * cell0 + cell0 / 2;
          var d0 = Math.pow((px0 - p.x) / p.rx, 2) + Math.pow((py0 - p.y) / p.ry, 2);
          var h0 = hash2(gx0 + idx * 37, gy0 - idx * 17);
          if (d0 < 0.72 + h0 * 0.5) cache.push({ x: gx0 * cell0 + 1, y: gy0 * cell0 + 1, h: h0, edge: d0 > 0.62 });
        }
      }
    }
    ctx.fillStyle = 'rgba(2,6,23,.5)';
    ctx.beginPath(); ctx.ellipse(p.x + 4, p.y + 12, p.rx * 0.94, p.ry * 0.94, 0, 0, 6.29); ctx.fill();
    for (var ci = 0; ci < cache.length; ci++) {
      var cellI = cache[ci];
      if (isOut) {
        ctx.fillStyle = shade(c.color, 0.20 + cellI.h * 0.16);
      } else {
        var f = (0.30 + glow * 0.95) * (cellI.edge ? 0.72 : 1) * (0.86 + cellI.h * 0.30) * flicker;
        if (light < 28 && cellI.h > 0.35 + light / 40) f *= 0.45;
        ctx.fillStyle = shade(c.color, f);
      }
      ctx.fillRect(cellI.x, cellI.y, 18, 18);
      if (!isOut && glow > 0.35 && cellI.h > 0.82) {
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.fillRect(cellI.x + 1, cellI.y + 1, 6, 6);
      }
    }
    // twinkling city lights + capital star
    if (!isOut && light > 0) {
      cityDots[c.id].forEach(function (d) {
        var tw = 0.35 + 0.65 * Math.abs(Math.sin(now / 380 + d.phase));
        ctx.fillStyle = 'rgba(255,244,180,' + (tw * glow * flicker).toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(p.x + d.dx, p.y + d.dy * 0.8, 3.6, 0, 6.29); ctx.fill();
      });
      ctx.fillStyle = '#fff7cc';
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(now / 2400 + idx);
      ctx.beginPath();
      for (var sp = 0; sp < 8; sp++) {
        var sr = sp % 2 ? 4 : 10, sa = sp * Math.PI / 4;
        if (sp === 0) ctx.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
        else ctx.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
      }
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    // lantern citizen standing on the land
    if (!isOut && light > 6) {
      drawCitizen(p.x - p.rx * 0.42, p.y + p.ry * 0.78, 0.78, c.color, SKIN[idx % SKIN.length], now, idx * 1.37, light > 45);
    }
    if (isOut && Math.random() < 0.004) spawnFx(p.x, p.y - p.ry * 0.5, 'smoke', 1, '#94a3b8');
  }
  function drawCountryLabel(c, idx, now) {
    var p = cpos(c);
    var light = state.lights[c.id];
    var isOut = state.out[c.id];
    // label pill: flag + name + light
    var off = LABEL_OFF[c.id] || [0, -50];
    var lx = Math.max(86, Math.min(994, p.x + off[0]));
    var ly = Math.max(38, Math.min(922, p.y + off[1]));
    var label = c.flag + ' ' + (SHORT[c.id] || c.name) + ' ' + (isOut ? '🌑' : Math.round(light) + '%');
    ctx.font = '900 21px system-ui, sans-serif';
    var tw2 = ctx.measureText(label).width + 26;
    ctx.fillStyle = isOut ? 'rgba(15,23,42,.78)' : 'rgba(8,12,34,.72)';
    rr(lx - tw2 / 2, ly - 19, tw2, 38, 19); ctx.fill();
    ctx.strokeStyle = isOut ? 'rgba(148,163,184,.5)' : c.color;
    ctx.lineWidth = 2.6; ctx.stroke();
    ctx.fillStyle = isOut ? 'rgba(226,232,240,.92)' : '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(label, lx, ly + 7);
    if (!isOut && light < 28) {
      ctx.font = '900 19px system-ui, sans-serif';
      ctx.fillStyle = '#fca5a5';
      ctx.fillText('⚠ LOW', lx, ly + 42);
    }
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    var progress = state.nightActive
      ? 1 - Math.max(0, state.nightEndsAt - now) / SETTINGS.nightLengthMs
      : 1;
    // deep-sea night ocean
    var sea = ctx.createLinearGradient(0, 0, W, H);
    sea.addColorStop(0, '#04122e'); sea.addColorStop(0.55, '#0a2150'); sea.addColorStop(1, '#123a6e');
    ctx.fillStyle = sea; ctx.fillRect(0, 0, W, H);
    // dawn wash creeping from the east
    if (progress > 0.04) {
      var dg = ctx.createLinearGradient(W, 0, W * 0.25, 0);
      dg.addColorStop(0, 'rgba(251,146,60,' + (progress * 0.42).toFixed(2) + ')');
      dg.addColorStop(1, 'rgba(251,146,60,0)');
      ctx.fillStyle = dg; ctx.fillRect(0, 0, W, H);
    }
    // lat/long dotted grid
    ctx.fillStyle = 'rgba(125,211,252,.20)';
    for (var gx = 40; gx < W; gx += 56) for (var gy = 36; gy < H; gy += 56) ctx.fillRect(gx, gy, 3, 3);
    // stars + shooting star
    for (var s = 0; s < 80; s++) {
      var sx = (s * 211 + 29) % W, sy = (s * 149 + 11) % 330;
      var tw = 0.25 + 0.75 * Math.abs(Math.sin(now / 800 + s * 2.1));
      ctx.fillStyle = 'rgba(255,255,255,' + (tw * (1 - progress * 0.55)).toFixed(2) + ')';
      var ss = s % 9 === 0 ? 4.2 : 2.5;
      ctx.fillRect(sx, sy, ss, ss);
    }
    var shoot = (now % 9000) / 9000;
    if (shoot < 0.09) {
      var shx = 180 + shoot * 5200, shy = 70 + shoot * 1500;
      var shg = ctx.createLinearGradient(shx, shy, shx - 130, shy - 38);
      shg.addColorStop(0, 'rgba(255,255,255,.95)'); shg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = shg; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shx, shy); ctx.lineTo(shx - 130, shy - 38); ctx.stroke();
    }
    // aurora ribbons over Scandinavia
    for (var au = 0; au < 3; au++) {
      ctx.strokeStyle = ['rgba(52,211,153,.26)', 'rgba(56,189,248,.20)', 'rgba(167,139,250,.17)'][au];
      ctx.lineWidth = 15 - au * 3; ctx.lineCap = 'round';
      ctx.beginPath();
      for (var ax = 330; ax <= 900; ax += 38) {
        var ay = 40 + au * 22 + Math.sin(ax / 130 + now / 1500 + au * 1.4) * 22;
        if (ax === 330) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
      }
      ctx.stroke();
    }
    // crescent moon + halo (fades toward dawn)
    ctx.globalAlpha = 1 - progress * 0.45;
    ctx.fillStyle = 'rgba(254,249,195,.15)'; ctx.beginPath(); ctx.arc(96, 92, 76, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(96, 92, 46, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#071a3d'; ctx.beginPath(); ctx.arc(118, 76, 41, 0, 6.29); ctx.fill();
    ctx.globalAlpha = 1;
    // rising sun on the eastern edge
    var sunY = 760 - progress * 560;
    var sunG = ctx.createRadialGradient(1008, sunY, 6, 1008, sunY, 190);
    sunG.addColorStop(0, 'rgba(254,240,138,' + (0.25 + progress * 0.6).toFixed(2) + ')');
    sunG.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = sunG; ctx.beginPath(); ctx.arc(1008, sunY, 190, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(1008, sunY, 40, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(1008, sunY, 29, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(253,224,71,.75)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    for (var ray = 0; ray < 8; ray++) {
      var ra = ray * Math.PI / 4 + now / 5200;
      ctx.beginPath();
      ctx.moveTo(1008 + Math.cos(ra) * 52, sunY + Math.sin(ra) * 52);
      ctx.lineTo(1008 + Math.cos(ra) * (70 + Math.sin(now / 300 + ray) * 7), sunY + Math.sin(ra) * (70 + Math.sin(now / 300 + ray) * 7));
      ctx.stroke();
    }
    // ocean waves
    ctx.strokeStyle = 'rgba(125,211,252,.30)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (var wv = 0; wv < 26; wv++) {
      var wx = 36 + ((wv * 173 + Math.sin(now / 900 + wv) * 16) % 1000);
      var wy = 90 + ((wv * 239) % 820);
      ctx.beginPath(); ctx.arc(wx, wy, 17, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      ctx.beginPath(); ctx.arc(wx + 34, wy, 17, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
    }
    // sea labels
    ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(186,230,253,.5)';
    ctx.save(); ctx.translate(88, 560); ctx.rotate(-Math.PI / 2); ctx.fillText('A T L A N T I C', 0, 0); ctx.restore();
    ctx.fillText('M E D I T E R R A N E A N', 470, 902);
    ctx.fillText('B L A C K   S E A', 952, 618);
    // countries (dark first so lit neighbours glow over them)
    SETTINGS.countries.forEach(function (c, i) { if (state.out[c.id]) drawCountry(c, i, now); });
    SETTINGS.countries.forEach(function (c, i) { if (!state.out[c.id]) drawCountry(c, i, now); });
    SETTINGS.countries.forEach(function (c, i) { drawCountryLabel(c, i, now); });
    // compass rose
    ctx.save(); ctx.translate(996, 84);
    ctx.fillStyle = 'rgba(8,12,34,.62)'; ctx.beginPath(); ctx.arc(0, 0, 44, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(186,230,253,.65)'; ctx.lineWidth = 2.6; ctx.stroke();
    for (var cp = 0; cp < 4; cp++) {
      ctx.save(); ctx.rotate(cp * Math.PI / 2);
      ctx.fillStyle = cp === 0 ? '#f87171' : '#bae6fd';
      ctx.beginPath(); ctx.moveTo(0, -36); ctx.lineTo(9, 0); ctx.lineTo(-9, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#fff'; ctx.font = '900 22px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('N', 0, -50);
    ctx.restore();
    // particles / floating light gains
    fx = fx.filter(function (p) { return p.life > 0; });
    fx.forEach(function (p) {
      p.x += p.vx; p.y += p.vy;
      if (p.kind === 'confetti') p.vy += 0.05;
      if (p.kind === 'smoke') { p.size += 0.22; p.vx += Math.sin(now / 500 + p.rot) * 0.02; }
      p.life -= p.decay; p.rot += 0.07;
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life)) * (p.kind === 'smoke' ? 0.4 : 1);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.kind === 'smoke') {
        ctx.fillStyle = '#94a3b8'; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, 6.29); ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        for (var sp2 = 0; sp2 < 8; sp2++) {
          var sr2 = sp2 % 2 ? p.size * 0.42 : p.size, sa2 = sp2 * Math.PI / 4;
          if (sp2 === 0) ctx.moveTo(Math.cos(sa2) * sr2, Math.sin(sa2) * sr2);
          else ctx.lineTo(Math.cos(sa2) * sr2, Math.sin(sa2) * sr2);
        }
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      if (p.text) {
        ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(8,12,34,.85)';
        ctx.strokeText(p.text, p.x, p.y - 22);
        ctx.fillStyle = '#fde047'; ctx.fillText(p.text, p.x, p.y - 22);
      }
    });
    // bottom legend strip inside the scene
    ctx.fillStyle = 'rgba(4,10,30,.66)'; rr(150, H - 58, 600, 42, 21); ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,.45)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '800 22px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('🌍 EUROPE AT NIGHT — keep your country lit until dawn', 172, H - 29);
    // foreground lighthouse keepers (always on watch)
    [[64, '#f59e0b', 0], [1016, '#38bdf8', 2.2]].forEach(function (mk, mi) {
      ctx.fillStyle = '#1c2b4a';
      ctx.beginPath(); ctx.ellipse(mk[0], H - 26, 62, 30, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#2b3f66';
      ctx.beginPath(); ctx.ellipse(mk[0], H - 36, 48, 22, 0, 0, 6.29); ctx.fill();
      drawCitizen(mk[0], H - 40, 1.72, mk[1], SKIN[mi * 2], now, mk[2], !state.nightActive);
      // keeper hat
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.ellipse(mk[0], H - 40 - 132 + Math.sin(now / 360 + mk[2]) * 5.8, 30, 9, 0, 0, 6.29); ctx.fill();
      rr(mk[0] - 17, H - 40 - 158 + Math.sin(now / 360 + mk[2]) * 5.8, 34, 27, 8); ctx.fill();
    });
    // vignette
    var vg = ctx.createRadialGradient(540, 450, 400, 540, 450, 880);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,6,23,.45)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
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
