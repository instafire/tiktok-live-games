/* Sunbreak Bay — cartoon beach crime-city sandbox. Viewers live as citizens
   with their photo and type what their citizen does. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '032-sunbreak-bay',
    dayLengthMs: 60000,         // day timer. 60s is the TEST-FRIENDLY default so a
                                // scripted sequence can reach a day end; set to
                                // 10*60*1000 (10 minutes) for a real live stream.
    robberyChannelMs: 5000,     // bank robbery channel. Real stream: 20000.
    storeRobberyChannelMs: 4000,// store robbery channel. Real stream: 12000.
    workChannelMs: 5000,        // work shift channel. Real stream: 15000.
    robberySuccess: 0.6,        // bank robbery success chance
    storeRobberySuccess: 0.7,   // store robbery success chance
    robberyPayoutMin: 100,      // bank payout range; scaled up as the day progresses
    robberyPayoutMax: 300,
    storePayoutMin: 40,
    storePayoutMax: 80,
    workPay: 20,                // pay for one completed work shift
    taxiFareMin: 20,            // fare per completed taxi drop-off
    taxiFareMax: 50,
    copReward: 150,             // cop earns this for arresting a robber mid-robbery
    touristTip: 10,             // tourist tip to the nearest taxi driver
    followCash: 25,             // follow: local badge + this much starting cash
    hypePerLike: 1,             // hype per batched like
    hypePerCash: 10,            // 10 hype converts to $10 Bay Cash
    hypeCapPerMinutePerViewer: 50, // like-hype cap per viewer per minute
    roleSwitchCooldownMs: 10000,// cooldown between role-switch commands
    commandCooldownMs: 10000,   // one action command per viewer per 10s
    heistLengthMs: 30000,       // large gift: bank vault open for the whole chat
    heistPayoutBonus: 50,       // extra cash on robberies during a heist
    crewBonusCash: 40,          // medium gift: crew helps — bonus on next robbery
    escapeChance: 0.5,          // jailed citizen's escape attempt success chance
    heatPerFailedRobbery: 50,   // heat added on a failed robbery
    heatDecayPerSec: 1,         // heat decays this much per second
    maxCitizensOnScreen: 40,    // visible citizens; rest queued in the roster list
    npcCount: 8,                // ambient NPC citizens so the map is never dead
    npcActionEveryMs: 9000,     // an NPC performs an ambient action this often
    touristSpawnEveryMs: 12000, // ambient tourist spawns (shares spawn one instantly)
    dayOverlayMs: 6000,         // how long the Kingpin results stay up
    citizenSpeed: 90,           // px per second walking speed
    roles: {
      citizen: { label: 'Citizen', color: '#f59e0b', emoji: '🚶' },
      robber: { label: 'Robber', color: '#1f2937', emoji: '🦹' },
      cop: { label: 'Cop', color: '#2563eb', emoji: '👮' },
      taxi: { label: 'Taxi Driver', color: '#eab308', emoji: '🚕' },
      worker: { label: 'Worker', color: '#16a34a', emoji: '🧑‍🍳' }
    }
  };

  // ------------------------------------------------------------ map landmarks
  var LANDMARKS = {
    bank: { x: 780, y: 300, w: 220, h: 130, label: '🏦 BANK', color: '#fbbf24' },
    police: { x: 120, y: 300, w: 220, h: 130, label: '🚔 POLICE', color: '#3b82f6' },
    store: { x: 780, y: 560, w: 220, h: 120, label: '🏪 STORE', color: '#f97316' },
    taxiRank: { x: 120, y: 560, w: 220, h: 120, label: '🚕 TAXI RANK', color: '#eab308' },
    jail: { x: 430, y: 760, w: 220, h: 110, label: '🔒 JAIL', color: '#6b7280' },
    beach: { x: 0, y: 0, w: 1080, h: 120, label: '🏖️ BEACH', color: '#fde68a' }
  };
  function landmarkCenter(key) {
    var l = LANDMARKS[key];
    return { x: l.x + l.w / 2, y: l.y + l.h / 2 };
  }

  // ------------------------------------------------------------ state
  var state = {
    day: 1,
    dayEndsAt: Date.now() + SETTINGS.dayLengthMs,
    dayActive: true,
    heistUntil: 0,
    citizens: {},               // viewer name -> citizen object
    order: [],                  // viewer names in move-in order
    tourists: [],               // {x, y, target, state, tipped}
    npc: [],                    // ambient NPC citizens {name, x, y, tx, ty, role}
    lastKingpin: null,
    lastKingpinCash: 0,
    totalComments: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalShares: 0,
    totalFollows: 0,
    totalRobberies: 0,
    totalArrests: 0,
    totalFares: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var topBoard = TikLive.leaderboard(5);

  var canvas = document.getElementById('sb-canvas');
  var ctx = canvas.getContext('2d');
  var countdownEl = document.getElementById('sb-countdown');
  var dayNumEl = document.getElementById('sb-daynum');
  var citizensEl = document.getElementById('sb-citizens');
  var heatEl = document.getElementById('sb-heat');
  var jailedEl = document.getElementById('sb-jailed');
  var dayFillEl = document.getElementById('sb-day-fill');
  var dayOverlayEl = document.getElementById('sb-day-overlay');
  var jailEl = document.getElementById('sb-jail');
  document.getElementById('sb-top').appendChild(topBoard.root);
  document.getElementById('sb-feed').appendChild(feed.root);

  var lastTick = Date.now();
  var lastNpcAction = Date.now();
  var lastTouristSpawn = Date.now();
  var npcNames = ['Sunny', 'Palma', 'Rico', 'Marina', 'Sol', 'Bea', 'Coco', 'Dex'];

  // ------------------------------------------------------------ helpers
  function rand(min, max) { return min + Math.random() * (max - min); }
  function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function dayProgress() {
    return state.dayActive ? 1 - Math.max(0, state.dayEndsAt - Date.now()) / SETTINGS.dayLengthMs : 1;
  }
  function citizenCount() { return Object.keys(state.citizens).length; }
  function jailedCitizens() {
    return Object.keys(state.citizens).filter(function (n) { return state.citizens[n].jailed; });
  }
  function maxHeat() {
    var m = 0;
    Object.keys(state.citizens).forEach(function (n) { m = Math.max(m, state.citizens[n].heat || 0); });
    return Math.round(m);
  }
  function moveIn(viewer) {
    if (state.citizens[viewer.name]) return state.citizens[viewer.name];
    var c = {
      name: viewer.name, photoUrl: viewer.photoUrl || '',
      color: TikLive.colorFor(viewer.name),
      role: 'citizen', cash: 0, hype: 0, heat: 0,
      x: rand(60, 1020), y: rand(180, 700),
      tx: null, ty: null, state: 'idle', // idle | walking | channeling | jailed | driving
      action: null, channelEndsAt: 0, channelMs: 0,
      getawayCar: false, crew: false, badge: false,
      actionsCompleted: 0, firstEarnAt: 0,
      hypeWindowAt: 0, hypeThisMinute: 0,
      lastRoleSwitchAt: 0, fareTarget: null
    };
    state.citizens[viewer.name] = c;
    state.order.push(viewer.name);
    return c;
  }
  function earn(c, amount, reason) {
    c.cash += amount;
    c.actionsCompleted++;
    if (!c.firstEarnAt) c.firstEarnAt = Date.now();
    feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '💰 ' + reason + ' +$' + amount + ' (now $' + c.cash + ')' });
    TikLive.audio.chaChing();
    renderHud(); save();
  }
  function jail(c, reason) {
    c.jailed = true;
    c.state = 'jailed';
    c.action = null;
    var j = landmarkCenter('jail');
    c.x = j.x + rand(-70, 70); c.y = j.y + rand(-25, 25);
    c.tx = null; c.ty = null;
    feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🔒 BUSTED! ' + reason + ' — in jail for the rest of the day.' });
    TikLive.audio.sad();
    renderHud(); save();
  }
  function freeFromJail(c, reason) {
    c.jailed = false;
    c.state = 'idle';
    c.x = landmarkCenter('police').x; c.y = landmarkCenter('police').y + 110;
    feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🔓 ' + reason });
    renderHud(); save();
  }
  function walkTo(c, x, y, action, channelMs) {
    c.tx = x; c.ty = y;
    c.state = 'walking';
    c.action = action;
    c.channelMs = channelMs || 0;
  }
  function startChannel(c) {
    c.state = 'channeling';
    c.channelEndsAt = Date.now() + c.channelMs;
  }
  function resolveAction(c) {
    var action = c.action;
    c.state = 'idle';
    c.action = null;
    if (action === 'rob bank') {
      state.totalRobberies++;
      var heist = Date.now() < state.heistUntil;
      var success = heist || Math.random() < SETTINGS.robberySuccess;
      if (c.getawayCar && !success) { // getaway car: one robbery auto-escape
        c.getawayCar = false;
        success = true;
        feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🚗 Getaway car! The robbery should have failed — but the car screeches away with the loot!' });
      }
      if (success) {
        var payout = randInt(SETTINGS.robberyPayoutMin, SETTINGS.robberyPayoutMax) +
          Math.round(dayProgress() * 100) + (heist ? SETTINGS.heistPayoutBonus : 0) +
          (c.crew ? SETTINGS.crewBonusCash : 0);
        c.crew = false;
        earn(c, payout, (heist ? '🏦 HEIST bank robbery' : '🏦 Bank robbery') + ' succeeded!');
      } else {
        c.heat = Math.min(100, (c.heat || 0) + SETTINGS.heatPerFailedRobbery);
        jail(c, 'The bank robbery failed — the alarm went off!');
      }
    } else if (action === 'rob store') {
      state.totalRobberies++;
      if (Math.random() < SETTINGS.storeRobberySuccess) {
        var sp = randInt(SETTINGS.storePayoutMin, SETTINGS.storePayoutMax) + (c.crew ? SETTINGS.crewBonusCash : 0);
        c.crew = false;
        earn(c, sp, '🏪 Store robbery succeeded!');
      } else {
        c.heat = Math.min(100, (c.heat || 0) + SETTINGS.heatPerFailedRobbery);
        jail(c, 'The store robbery failed — the clerk hit the panic button!');
      }
    } else if (action === 'work') {
      earn(c, SETTINGS.workPay, '🧑‍🍳 Work shift completed!');
    } else if (action === 'taxi pickup') {
      // Picked up a tourist: drive to a drop-off point.
      var dest = { x: rand(80, 1000), y: rand(180, 700) };
      c.fareTarget = dest;
      c.state = 'driving';
      c.tx = dest.x; c.ty = dest.y;
      c.action = 'taxi dropoff';
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🚕 Picked up a tourist — driving to the drop-off…' });
    } else if (action === 'taxi dropoff') {
      state.totalFares++;
      var fare = randInt(SETTINGS.taxiFareMin, SETTINGS.taxiFareMax);
      earn(c, fare, '🚕 Taxi fare paid on drop-off!');
      // Head back to the rank for the next passenger.
      var rank = landmarkCenter('taxiRank');
      walkTo(c, rank.x + rand(-60, 60), rank.y + rand(-30, 30), 'taxi wait', 0);
    }
    renderHud(); save();
  }
  function activeRobbery() {
    var found = null;
    Object.keys(state.citizens).forEach(function (n) {
      var c = state.citizens[n];
      if (!c.jailed && (c.action === 'rob bank' || c.action === 'rob store') &&
        (c.state === 'walking' || c.state === 'channeling')) found = c;
    });
    return found;
  }
  function copIntercept() {
    // Any cop not busy walks to the bank to arrest a robber mid-robbery.
    var robber = activeRobbery();
    if (!robber) return;
    Object.keys(state.citizens).forEach(function (n) {
      var c = state.citizens[n];
      if (c.role === 'cop' && !c.jailed && c.state === 'idle') {
        var bank = landmarkCenter('bank');
        walkTo(c, bank.x, bank.y, 'arrest', 0);
        feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '👮 ' + c.name + ' is racing to the bank to stop ' + robber.name + '!' });
      }
    });
  }
  function doArrest(cop, robber) {
    cop.state = 'idle'; cop.action = null;
    state.totalArrests++;
    jail(robber, cop.name + ' the cop caught them mid-robbery!');
    earn(cop, SETTINGS.copReward, '👮 Arrest reward — caught ' + robber.name + ' mid-robbery!');
  }
  function spawnTourist() {
    state.tourists.push({
      x: rand(60, 1020), y: 140, tx: null, ty: null,
      state: 'arriving', name: 'Tourist', color: '#f472b6'
    });
    feed.push({ viewer: null, text: '🧳 A tourist arrived in Sunbreak Bay — taxi drivers, get ready!' });
  }
  function nearestTaxiDriver(x, y) {
    var best = null, bestD = Infinity;
    Object.keys(state.citizens).forEach(function (n) {
      var c = state.citizens[n];
      if (c.role === 'taxi' && !c.jailed) {
        var d = Math.hypot(c.x - x, c.y - y);
        if (d < bestD) { bestD = d; best = c; }
      }
    });
    return best;
  }
  function save() {
    var top = topCitizens(1)[0];
    store.save({
      day: state.day, dayActive: state.dayActive,
      citizens: citizenCount(), jailed: jailedCitizens().length,
      richest: top ? { name: top.name, cash: top.cash } : null,
      lastKingpin: state.lastKingpin,
      totalComments: state.totalComments, totalLikes: state.totalLikes,
      totalGifts: state.totalGifts, totalShares: state.totalShares,
      totalFollows: state.totalFollows,
      totalRobberies: state.totalRobberies, totalArrests: state.totalArrests,
      totalFares: state.totalFares
    });
  }
  function topCitizens(n) {
    return Object.keys(state.citizens).map(function (k) { return state.citizens[k]; })
      .sort(function (a, b) { return b.cash - a.cash; })
      .slice(0, n || 5);
  }

  // ------------------------------------------------------------ day flow
  function endDay() {
    state.dayActive = false;
    var ranked = Object.keys(state.citizens).map(function (k) { return state.citizens[k]; })
      .sort(function (a, b) {
        if (b.cash !== a.cash) return b.cash - a.cash;
        if ((a.firstEarnAt || Infinity) !== (b.firstEarnAt || Infinity)) return (a.firstEarnAt || Infinity) - (b.firstEarnAt || Infinity);
        return b.actionsCompleted - a.actionsCompleted;
      });
    var king = ranked[0];
    var sub = document.getElementById('sb-day-sub');
    if (king && king.cash > 0) {
      state.lastKingpin = king.name;
      state.lastKingpinCash = king.cash;
      var roleWord = king.role === 'cop' ? 'Top Cop of the Bay' : 'Kingpin of the Bay';
      document.getElementById('sb-day-title').textContent = '👑 ' + roleWord.toUpperCase() + '!';
      sub.textContent = king.name + ' ends the day richest with $' + king.cash + ' Bay Cash (' + king.actionsCompleted + ' actions). A new day dawns in Sunbreak Bay!';
      feed.push({ viewer: null, text: '👑 Day ' + state.day + ' ends — ' + king.name + ' is crowned ' + roleWord + ' with $' + king.cash + '!' });
    } else {
      state.lastKingpin = null;
      document.getElementById('sb-day-title').textContent = '🌅 A QUIET DAY IN THE BAY';
      sub.textContent = 'Nobody earned a dollar today. The board resets — a new day dawns!';
      feed.push({ viewer: null, text: '🌅 Day ' + state.day + ' ends quietly — no earnings. New day!' });
    }
    dayOverlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    renderHud(); save();
    setTimeout(function () {
      dayOverlayEl.classList.add('hidden');
      startDay();
    }, SETTINGS.dayOverlayMs);
  }
  function startDay() {
    state.day++;
    state.dayEndsAt = Date.now() + SETTINGS.dayLengthMs;
    state.dayActive = true;
    state.heistUntil = 0;
    state.tourists = [];
    Object.keys(state.citizens).forEach(function (n) {
      var c = state.citizens[n];
      c.cash = 0; c.heat = 0; c.hype = 0;
      c.actionsCompleted = 0; c.firstEarnAt = 0;
      c.getawayCar = false; c.crew = false;
      if (c.jailed) freeFromJail(c, 'Day ' + state.day + ' begins — released from jail!');
      else { c.state = 'idle'; c.action = null; c.tx = null; c.ty = null; }
    });
    feed.push({ viewer: null, text: '🌅 Day ' + state.day + ' begins in Sunbreak Bay! The board is reset — who gets rich today?' });
    renderHud(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var remaining = state.dayActive ? Math.max(0, state.dayEndsAt - Date.now()) : 0;
    countdownEl.textContent = fmtTime(remaining);
    dayNumEl.textContent = String(state.day);
    citizensEl.textContent = String(citizenCount());
    heatEl.textContent = String(maxHeat());
    jailedEl.textContent = String(jailedCitizens().length);
    dayFillEl.style.width = Math.round(dayProgress() * 100) + '%';
    var rows = topCitizens(5).map(function (c) {
      return {
        name: c.name + ' — ' + SETTINGS.roles[c.role].emoji + ' ' + SETTINGS.roles[c.role].label + (c.badge ? ' ⭐' : ''),
        photoUrl: c.photoUrl || '', value: c.cash, color: c.color
      };
    });
    topBoard.render(rows);
    var jailed = jailedCitizens();
    jailEl.innerHTML = '';
    if (!jailed.length) {
      jailEl.innerHTML = '<div class="sb-jail-empty">Jail is empty — for now.</div>';
    } else {
      jailed.forEach(function (n) {
        var c = state.citizens[n];
        var row = document.createElement('div');
        row.className = 'sb-jail-row';
        row.innerHTML = '<span class="sb-jail-dot" style="background:' + c.color + '"></span>' +
          '<span class="sb-jail-name">' + TikLive.escapeHtml(c.name) + '</span>' +
          '<span class="sb-jail-cash">$' + c.cash + '</span>';
        jailEl.appendChild(row);
      });
    }
  }
  // ---- presentation helpers (art only) ----
  var SKINS = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffcf9f', '#a0663a'];
  var HAIRS = ['#2b2118', '#5a3a1a', '#111111', '#8a5a2b', '#d9b36a', '#7a2e1d', '#e8e8e8'];
  var SHIRTS = ['#f472b6', '#38bdf8', '#4ade80', '#fbbf24', '#a78bfa', '#fb7185', '#2dd4bf', '#f97316'];
  function hashS(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rnd(seed) { var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round((n >> 16) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function pill(x, y, text, bg, fg, size) {
    ctx.font = '800 ' + (size || 19) + 'px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 20;
    ctx.fillStyle = bg; rr(x - w / 2, y, w, (size || 19) + 10, 13); ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.fillText(text, x, y + (size || 19) + 1);
    return w;
  }
  function drawPalm(x, y, s, now, seed) {
    var sway = Math.sin(now / 1400 + seed) * 5 * s;
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.ellipse(x + 8 * s, y + 4, 30 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 11 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 6 * s, y - 52 * s, x + 16 * s + sway, y - 96 * s); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3 * s;
    for (var ring = 1; ring < 5; ring++) {
      ctx.beginPath(); ctx.moveTo(x + ring * 2.6 * s - 5 * s, y - ring * 19 * s);
      ctx.lineTo(x + ring * 2.6 * s + 6 * s, y - ring * 19 * s - 3 * s); ctx.stroke();
    }
    var tx = x + 16 * s + sway, ty = y - 96 * s;
    for (var f = 0; f < 7; f++) {
      var a = -Math.PI * 0.95 + f * (Math.PI * 0.95 / 6) + Math.sin(now / 1100 + seed + f) * 0.05;
      var ex = tx + Math.cos(a) * 58 * s, ey = ty + Math.sin(a) * 34 * s + 16 * s;
      ctx.strokeStyle = f % 2 ? '#16a34a' : '#22c55e'; ctx.lineWidth = 8 * s;
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(a) * 34 * s, ty + Math.sin(a) * 30 * s - 12 * s, ex, ey); ctx.stroke();
      ctx.lineWidth = 3.5 * s; ctx.strokeStyle = '#4ade80';
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(a) * 34 * s, ty + Math.sin(a) * 30 * s - 14 * s, ex, ey - 3 * s); ctx.stroke();
    }
    ctx.fillStyle = '#78350f';
    ctx.beginPath(); ctx.arc(tx - 7 * s, ty + 7 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(tx + 8 * s, ty + 8 * s, 6.5 * s, 0, Math.PI * 2); ctx.fill();
  }
  function drawCar(x, y, s, body, taxi, now, siren) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(0, 20, 56, 9, 0, 0, Math.PI * 2); ctx.fill();
    var bg = ctx.createLinearGradient(0, -26, 0, 18);
    bg.addColorStop(0, shade(body, 1.25)); bg.addColorStop(1, shade(body, 0.75));
    ctx.fillStyle = bg; rr(-54, -8, 108, 27, 11); ctx.fill();
    ctx.fillStyle = shade(body, 0.92); rr(-34, -28, 66, 26, 10); ctx.fill();
    ctx.fillStyle = '#bae6fd'; rr(-29, -24, 26, 17, 5); ctx.fill(); rr(3, -24, 24, 17, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath(); ctx.moveTo(-26, -7); ctx.lineTo(-12, -24); ctx.lineTo(-4, -24); ctx.lineTo(-16, -7); ctx.fill();
    ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(50, 3, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(-50, 3, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111827';
    [-32, 32].forEach(function (wx) {
      ctx.beginPath(); ctx.arc(wx, 18, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d1d5db'; ctx.beginPath(); ctx.arc(wx, 18, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111827';
    });
    if (taxi) {
      ctx.fillStyle = '#111827'; ctx.fillRect(-54, 6, 108, 7);
      for (var ck = 0; ck < 9; ck++) { ctx.fillStyle = ck % 2 ? '#fff' : '#111827'; ctx.fillRect(-50 + ck * 12, 7, 6, 5); }
      ctx.fillStyle = '#fffbeb'; rr(-17, -42, 34, 15, 4); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 2; rr(-17, -42, 34, 15, 4); ctx.stroke();
      ctx.fillStyle = '#92400e'; ctx.font = '900 12px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('TAXI', 0, -30);
    }
    if (siren) {
      var flash = Math.floor(now / 220) % 2 === 0;
      ctx.fillStyle = flash ? '#ef4444' : '#7f1d1d'; rr(-20, -40, 19, 12, 5); ctx.fill();
      ctx.fillStyle = flash ? '#1e3a8a' : '#3b82f6'; rr(1, -40, 19, 12, 5); ctx.fill();
      var sg = ctx.createRadialGradient(0, -34, 4, 0, -34, 95);
      sg.addColorStop(0, flash ? 'rgba(239,68,68,.5)' : 'rgba(59,130,246,.5)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg; ctx.fillRect(-100, -130, 200, 190);
    }
    ctx.restore();
  }

  // Detailed citizen: face, hair/hat, role outfit, walk swing, reactions.
  function drawCitizen(x, y, s, o, now) {
    var h = hashS(o.name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var shirt = o.role === 'cop' ? '#2563eb' : o.role === 'robber' ? '#374151'
      : o.role === 'taxi' ? '#facc15' : o.role === 'worker' ? '#16a34a'
      : o.tourist ? '#fb7185' : SHIRTS[h % SHIRTS.length];
    var moving = o.moving, swing = moving ? Math.sin(now / 130 + h) : 0;
    var bob = moving ? -Math.abs(Math.cos(now / 130 + h)) * 4 : Math.sin(now / 650 + h) * 2;
    if (o.channeling) bob = Math.sin(now / 90 + h) * 2.5;
    var p2sq = 1 + (o.channeling ? Math.sin(now / 90 + h) * 0.05 : moving ? Math.abs(Math.cos(now / 130 + h)) * 0.06 : Math.sin(now / 650 + h) * 0.02); ctx.save(); ctx.translate(x, y + bob); ctx.scale(s * (1 - (p2sq - 1) * 0.7), s * p2sq); // pass-2 walk/channel squash
    // role ground ring + shadow
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath(); ctx.ellipse(0, 47, 25, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = SETTINGS.roles[o.role].color; ctx.lineWidth = 4;
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.ellipse(0, 47, 29, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    // legs (walk swing) + shoes
    var pants = o.role === 'cop' ? '#1e3a8a' : o.role === 'worker' ? '#f8fafc' : o.tourist ? '#f59e0b' : '#334155';
    ctx.strokeStyle = pants; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, 22); ctx.lineTo(-8 + swing * 13, 43 - Math.max(0, swing) * 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, 22); ctx.lineTo(8 - swing * 13, 43 - Math.max(0, -swing) * 5); ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.ellipse(-8 + swing * 13 + 3, 45 - Math.max(0, swing) * 5, 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8 - swing * 13 + 3, 45 - Math.max(0, -swing) * 5, 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    // arms
    var armSwing = o.channeling ? Math.sin(now / 80 + h) * 0.5 : swing * 0.8;
    ctx.strokeStyle = skin; ctx.lineWidth = 9;
    var handL = o.channeling ? [-30, 2 + armSwing * 14] : [-24, 16 - armSwing * 16];
    var handR = o.channeling ? [30, 2 - armSwing * 14] : [24, 16 + armSwing * 16];
    if (o.jailed) { handL = [-22, 22]; handR = [22, 22]; }
    ctx.beginPath(); ctx.moveTo(-17, -8); ctx.lineTo(handL[0], handL[1]); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(17, -8); ctx.lineTo(handR[0], handR[1]); ctx.stroke();
    ctx.strokeStyle = shade(shirt, 0.82); ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(-17, -8); ctx.lineTo(-17 + (handL[0] + 17) * 0.45, -8 + (handL[1] + 8) * 0.45); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(17, -8); ctx.lineTo(17 + (handR[0] - 17) * 0.45, -8 + (handR[1] + 8) * 0.45); ctx.stroke();
    // torso outfit
    var tg = ctx.createLinearGradient(0, -16, 0, 28);
    tg.addColorStop(0, shade(shirt, 1.18)); tg.addColorStop(1, shade(shirt, 0.75));
    ctx.fillStyle = tg; rr(-20, -16, 40, 44, 12); ctx.fill();
    if (o.role === 'robber') { // stripes + loot bag
      ctx.fillStyle = '#e5e7eb';
      for (var sb2 = 0; sb2 < 3; sb2++) ctx.fillRect(-20, -6 + sb2 * 12, 40, 6);
      ctx.fillStyle = '#a16207';
      ctx.beginPath(); ctx.ellipse(30, 22, 14, 17, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fde68a'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('$', 30, 28);
      ctx.fillStyle = '#713f12'; ctx.fillRect(24, 2, 12, 7);
    } else if (o.role === 'cop') { // badge, belt, tie
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(-10, -2, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#92400e'; ctx.font = '900 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('★', -10, 1);
      ctx.fillStyle = '#1e3a8a'; ctx.fillRect(-3, -14, 6, 30);
      ctx.fillStyle = '#111827'; ctx.fillRect(-20, 20, 40, 7);
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(-5, 21, 10, 5);
    } else if (o.role === 'taxi') {
      ctx.fillStyle = '#111827'; ctx.fillRect(-20, 8, 40, 8);
      for (var ck2 = 0; ck2 < 4; ck2++) { ctx.fillStyle = ck2 % 2 ? '#fff' : '#111827'; ctx.fillRect(-18 + ck2 * 10, 9, 5, 6); }
      ctx.font = '19px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🚕', 0, 2);
    } else if (o.role === 'worker') { // apron + neckerchief
      ctx.fillStyle = '#fffbeb'; rr(-14, -4, 28, 32, 6); ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.moveTo(-10, -15); ctx.lineTo(10, -15); ctx.lineTo(0, -3); ctx.closePath(); ctx.fill();
      ctx.font = '17px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🍳', 0, 16);
    } else if (o.tourist) { // camera + floral dots
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      [[-11, -4], [9, 4], [-4, 16], [13, -10]].forEach(function (d) {
        ctx.beginPath(); ctx.arc(d[0], d[1], 4, 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = '#1f2937'; rr(-11, 2, 22, 16, 4); ctx.fill();
      ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(0, 10, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e5e7eb'; ctx.beginPath(); ctx.arc(0, 10, 2.8, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = '900 16px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText((o.name.charAt(0) || '?').toUpperCase(), 0, 9);
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(-20, 18, 40, 5);
    }
    if (o.badge) { ctx.font = '19px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⭐', 19, -14); }
    // head
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(-19, -38, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(19, -38, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -40, 20, 0, Math.PI * 2); ctx.fill();
    // hair / hats by role
    if (o.role === 'cop') {
      ctx.fillStyle = '#1d4ed8'; ctx.beginPath(); ctx.arc(0, -46, 20, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#172554'; ctx.beginPath(); ctx.ellipse(0, -45, 26, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(0, -55, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#92400e'; ctx.font = '900 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('★', 0, -52);
    } else if (o.role === 'worker') {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-9, -56, 10, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(9, -56, 10, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -63, 12, 0, Math.PI * 2); ctx.fill();
      rr(-17, -52, 34, 11, 5); ctx.fill();
    } else if (o.role === 'taxi') {
      ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(0, -46, 20, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.ellipse(0, -45, 26, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.font = '14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🚕', 0, -50);
    } else if (o.tourist) {
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.ellipse(0, -50, 30, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -50, 17, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#f472b6'; ctx.fillRect(-17, -54, 34, 6);
    } else {
      ctx.fillStyle = hair;
      var style = h % 4;
      if (style === 0) { ctx.beginPath(); ctx.arc(0, -46, 20, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(0, -62, -20, -46); ctx.fill(); }
      else if (style === 1) { for (var sp = -2; sp <= 2; sp++) { ctx.beginPath(); ctx.moveTo(sp * 8 - 5, -54); ctx.lineTo(sp * 8, -72 - (2 - Math.abs(sp)) * 3); ctx.lineTo(sp * 8 + 5, -54); ctx.fill(); } }
      else if (style === 2) { ctx.beginPath(); ctx.arc(0, -44, 21, Math.PI, 0); ctx.fill(); ctx.fillRect(-21, -46, 7, 28); ctx.fillRect(14, -46, 7, 28); }
      else { ctx.beginPath(); ctx.arc(0, -48, 19, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); ctx.beginPath(); ctx.arc(0, -66, 8, 0, Math.PI * 2); ctx.fill(); }
    }
    // face
    ctx.fillStyle = 'rgba(244,114,182,.45)';
    ctx.beginPath(); ctx.arc(-12, -32, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(12, -32, 4.5, 0, Math.PI * 2); ctx.fill();
    if (o.role === 'robber') { // eye mask
      ctx.fillStyle = '#111827'; rr(-18, -48, 36, 14, 7); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(-7, -41, 4.6, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(7, -41, 4.6, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111827';
      var p2lx = window.__p2look ? window.__p2look.x * 2 : 0; // pass-2 robber eyes dart to the action
      ctx.beginPath(); ctx.arc(-6 + p2lx, -41, 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(8 + p2lx, -41, 2, 0, Math.PI * 2); ctx.fill();
    } else if (((now / 1000 + (h % 31) / 10) % 4.1) < 0.11 && !o.jailed) { // pass-2 blink
      ctx.strokeStyle = '#26221f'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-11, -41); ctx.lineTo(-3, -41); ctx.moveTo(3, -41); ctx.lineTo(11, -41); ctx.stroke();
    } else {
      ctx.fillStyle = '#26221f';
      var p2lx2 = window.__p2look ? window.__p2look.x * 2.2 : 0; // pass-2 look-at
      ctx.beginPath(); ctx.arc(-7 + p2lx2, -41, 2.7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(7 + p2lx2, -41, 2.7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-6, -42, 1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(8, -42, 1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#26221f'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      if (o.jailed) {
        ctx.beginPath(); ctx.moveTo(-11, -46); ctx.lineTo(-3, -49); ctx.moveTo(11, -46); ctx.lineTo(3, -49); ctx.stroke();
      } else if (o.channeling) {
        ctx.beginPath(); ctx.moveTo(-11, -49); ctx.lineTo(-3, -46); ctx.moveTo(11, -49); ctx.lineTo(3, -46); ctx.stroke();
      }
    }
    ctx.strokeStyle = '#7c2d3e'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
    if (o.jailed) { ctx.beginPath(); ctx.arc(0, -24, 6, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
    else if (o.channeling) {
      ctx.fillStyle = '#7c2d3e';
      ctx.beginPath(); ctx.ellipse(0, -28, 5, 3.4 + Math.abs(Math.sin(now / 120 + h)) * 2.4, 0, 0, Math.PI * 2); ctx.fill();
    } else { ctx.beginPath(); ctx.arc(0, -33, 7, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
    ctx.restore();
    // progress ring
    if (o.progress != null) {
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(x, y - 8 * s, 52 * s, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#4ade80';
      ctx.beginPath(); ctx.arc(x, y - 8 * s, 52 * s, -Math.PI / 2, -Math.PI / 2 + o.progress * Math.PI * 2); ctx.stroke();
    }
  }

  function drawBuilding(key, now) {
    var l = LANDMARKS[key];
    var heist = Date.now() < state.heistUntil;
    // sidewalk + shadow
    ctx.fillStyle = 'rgba(0,0,0,.28)'; rr(l.x - 8, l.y + 12, l.w + 16, l.h + 10, 16); ctx.fill();
    ctx.fillStyle = '#cbd5e1'; rr(l.x - 14, l.y + l.h - 6, l.w + 28, 26, 8); ctx.fill();
    ctx.fillStyle = 'rgba(100,116,139,.5)';
    for (var pv = 0; pv < 6; pv++) ctx.fillRect(l.x - 8 + pv * 42, l.y + l.h - 6, 3, 26);
    // facade with deco stripes
    var fg = ctx.createLinearGradient(0, l.y, 0, l.y + l.h);
    fg.addColorStop(0, shade(l.color, 1.22)); fg.addColorStop(1, shade(l.color, 0.78));
    ctx.fillStyle = fg; rr(l.x, l.y, l.w, l.h, 14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    for (var ds = 0; ds < 5; ds++) ctx.fillRect(l.x + 14 + ds * 46, l.y + 52, 10, l.h - 66);
    // roof parapet + deco fin
    ctx.fillStyle = shade(l.color, 0.62); rr(l.x - 6, l.y - 14, l.w + 12, 24, 9); ctx.fill();
    ctx.fillStyle = shade(l.color, 1.3); ctx.fillRect(l.x - 6, l.y - 14, l.w + 12, 6);
    ctx.fillStyle = shade(l.color, 0.7);
    ctx.beginPath(); ctx.moveTo(l.x + l.w / 2 - 20, l.y - 14); ctx.lineTo(l.x + l.w / 2, l.y - 44);
    ctx.lineTo(l.x + l.w / 2 + 20, l.y - 14); ctx.closePath(); ctx.fill();
    // windows
    for (var wy = 0; wy < 2; wy++) for (var wx = 0; wx < 4; wx++) {
      var winX = l.x + 20 + wx * 50, winY = l.y + 58 + wy * 34;
      if (key === 'jail') continue;
      var lit = rnd(hashS(key) + wx * 7 + wy * 13) > 0.35;
      ctx.fillStyle = lit ? '#fef9c3' : '#155e75';
      rr(winX, winY, 32, 24, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2.5; rr(winX, winY, 32, 24, 5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(winX + 16, winY); ctx.lineTo(winX + 16, winY + 24); ctx.stroke();
    }
    // door
    ctx.fillStyle = '#1f2937'; rr(l.x + l.w / 2 - 22, l.y + l.h - 52, 44, 52, 8); ctx.fill();
    ctx.fillStyle = '#7dd3fc'; rr(l.x + l.w / 2 - 16, l.y + l.h - 46, 13, 30, 4); ctx.fill();
    rr(l.x + l.w / 2 + 3, l.y + l.h - 46, 13, 30, 4); ctx.fill();
    // sign band
    ctx.fillStyle = 'rgba(2,6,23,.82)'; rr(l.x + 12, l.y + 8, l.w - 24, 42, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 2; rr(l.x + 12, l.y + 8, l.w - 24, 42, 11); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(l.label, l.x + l.w / 2, l.y + 38);

    if (key === 'bank') {
      // columns + pediment coins
      ctx.fillStyle = '#fffbeb';
      [26, 66, 140, 180].forEach(function (cxo) { ctx.fillRect(l.x + cxo, l.y + 54, 13, l.h - 62); });
      ctx.fillStyle = '#f59e0b';
      [40, 84, 128, 172].forEach(function (cxo, ci) {
        ctx.beginPath(); ctx.arc(l.x + cxo, l.y - 26 - Math.abs(Math.sin(now / 500 + ci)) * 5, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#92400e'; ctx.font = '900 13px system-ui, sans-serif'; ctx.fillText('$', l.x + cxo, l.y - 21 - Math.abs(Math.sin(now / 500 + ci)) * 5);
        ctx.fillStyle = '#f59e0b';
      });
      if (heist) { // open vault + alarm
        var pulse = 0.35 + Math.abs(Math.sin(now / 180)) * 0.45;
        ctx.fillStyle = 'rgba(220,38,38,' + pulse + ')'; rr(l.x - 10, l.y - 48, l.w + 20, l.h + 62, 20); ctx.fill();
        ctx.fillStyle = '#451a03'; ctx.beginPath(); ctx.arc(l.x + l.w / 2, l.y + 92, 34, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(l.x + l.w / 2, l.y + 92, 27, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#92400e'; ctx.font = '900 30px system-ui, sans-serif'; ctx.fillText('$', l.x + l.w / 2, l.y + 103);
        ctx.strokeStyle = '#78350f'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(l.x + l.w / 2 + 44, l.y + 92, 26, -1.2, 1.2); ctx.stroke();
        for (var mp = 0; mp < 8; mp++) {
          var mph = ((now / 1500) + mp / 8) % 1;
          ctx.globalAlpha = Math.sin(mph * Math.PI);
          ctx.font = '26px system-ui, sans-serif';
          ctx.fillText('💰', l.x + 30 + rnd(mp + 4) * (l.w - 60), l.y + 110 - mph * 130);
        }
        ctx.globalAlpha = 1;
      }
    } else if (key === 'police') {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(l.x + l.w / 2, l.y - 58); ctx.lineTo(l.x + l.w / 2 + 20, l.y - 50);
      ctx.lineTo(l.x + l.w / 2 + 17, l.y - 26); ctx.quadraticCurveTo(l.x + l.w / 2, l.y - 14, l.x + l.w / 2 - 17, l.y - 26);
      ctx.lineTo(l.x + l.w / 2 - 20, l.y - 50); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1e3a8a'; ctx.font = '900 20px system-ui, sans-serif'; ctx.fillText('★', l.x + l.w / 2, l.y - 32);
      drawCar(l.x + 62, l.y + l.h + 34, 0.82, '#f8fafc', false, now, heist || !!activeRobbery());
      ctx.fillStyle = '#2563eb'; ctx.fillRect(l.x + 18, l.y + l.h + 30, 88, 9);
    } else if (key === 'store') {
      // striped awning + goods window
      for (var aw = 0; aw < 8; aw++) {
        ctx.fillStyle = aw % 2 ? '#fff7ed' : '#ea580c';
        ctx.beginPath();
        ctx.moveTo(l.x + 10 + aw * 25, l.y + 54); ctx.lineTo(l.x + 35 + aw * 25, l.y + 54);
        ctx.lineTo(l.x + 30 + aw * 25, l.y + 78); ctx.lineTo(l.x + 15 + aw * 25, l.y + 78);
        ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(l.x + 22 + aw * 25, l.y + 78, 8, 0, Math.PI); ctx.fill();
      }
      ctx.font = '24px system-ui, sans-serif';
      ctx.fillText('🍦 🥤 🍩 🧸', l.x + l.w / 2, l.y + 112);
    } else if (key === 'taxiRank') {
      drawCar(l.x + 58, l.y + l.h + 36, 0.85, '#facc15', true, now, false);
      drawCar(l.x + 168, l.y + l.h + 36, 0.85, '#fde047', true, now, false);
      ctx.fillStyle = '#111827'; ctx.fillRect(l.x + l.w - 26, l.y - 56, 7, 60);
      ctx.fillStyle = '#facc15'; rr(l.x + l.w - 62, l.y - 92, 78, 40, 9); ctx.fill();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 3; rr(l.x + l.w - 62, l.y - 92, 78, 40, 9); ctx.stroke();
      ctx.fillStyle = '#111827'; ctx.font = '900 21px system-ui, sans-serif';
      ctx.fillText('TAXI', l.x + l.w - 23, l.y - 65);
    } else if (key === 'jail') {
      ctx.fillStyle = '#111827'; rr(l.x + 16, l.y + 56, l.w - 32, l.h - 64, 8); ctx.fill();
      ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      for (var b = 0; b < 7; b++) {
        ctx.beginPath(); ctx.moveTo(l.x + 34 + b * 26, l.y + 58); ctx.lineTo(l.x + 34 + b * 26, l.y + l.h - 10); ctx.stroke();
      }
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(l.x + 18, l.y + 84); ctx.lineTo(l.x + l.w - 18, l.y + 84); ctx.stroke();
      // watchtower + sweeping spotlight
      ctx.fillStyle = '#4b5563'; ctx.fillRect(l.x - 34, l.y - 66, 44, 66);
      ctx.fillStyle = '#374151';
      ctx.beginPath(); ctx.moveTo(l.x - 42, l.y - 66); ctx.lineTo(l.x - 12, l.y - 96); ctx.lineTo(l.x + 18, l.y - 66); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fef9c3'; rr(l.x - 26, l.y - 58, 28, 22, 4); ctx.fill();
      var sweep = Math.sin(now / 1600) * 0.7;
      var spot = ctx.createLinearGradient(l.x - 12, l.y - 48, l.x - 12 + Math.sin(sweep) * 320, l.y + 190);
      spot.addColorStop(0, 'rgba(254,249,195,.4)'); spot.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.fillStyle = spot;
      ctx.beginPath(); ctx.moveTo(l.x - 12, l.y - 48);
      ctx.lineTo(l.x - 90 + Math.sin(sweep) * 320, l.y + 200);
      ctx.lineTo(l.x + 70 + Math.sin(sweep) * 320, l.y + 200);
      ctx.closePath(); ctx.fill();
    }
  }

  function draw(now) {
    var W = canvas.width, H = canvas.height;
    var heist = Date.now() < state.heistUntil;
    // Sky + sun tracking the day, clouds, birds.
    var sky = ctx.createLinearGradient(0, 0, 0, 260);
    sky.addColorStop(0, '#0284c7'); sky.addColorStop(0.7, '#38bdf8'); sky.addColorStop(1, '#bae6fd');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 210);
    var prog = dayProgress();
    var sunX = 110 + prog * 860, sunY = 84 - Math.sin(prog * Math.PI) * 48;
    var sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
    sg.addColorStop(0, 'rgba(254,240,138,.95)'); sg.addColorStop(1, 'rgba(254,240,138,0)');
    ctx.fillStyle = sg; ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    for (var ray = 0; ray < 8; ray++) {
      var ra = ray * Math.PI / 4 + now / 2400;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(ra) * 44, sunY + Math.sin(ra) * 44);
      ctx.lineTo(sunX + Math.cos(ra) * 60, sunY + Math.sin(ra) * 60);
      ctx.stroke();
    }
    ctx.fillStyle = '#92400e';
    ctx.beginPath(); ctx.arc(sunX - 11, sunY - 4, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(sunX + 11, sunY - 4, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(sunX, sunY + 4, 13, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    for (var cl = 0; cl < 4; cl++) {
      var clx = ((cl * 330 + now / 90) % (W + 260)) - 130, cly = 44 + cl * 26;
      [[0, 0, 34], [34, 6, 26], [-34, 8, 24], [8, -14, 26]].forEach(function (puff) {
        ctx.beginPath(); ctx.arc(clx + puff[0], cly + puff[1], puff[2], 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.strokeStyle = 'rgba(12,74,110,.8)'; ctx.lineWidth = 3.4;
    for (var bd = 0; bd < 5; bd++) {
      var bdx = ((bd * 240 + now / 55) % (W + 120)) - 60, bdy = 60 + bd * 22 + Math.sin(now / 400 + bd) * 7;
      var flap = Math.sin(now / 160 + bd * 2) * 7;
      ctx.beginPath();
      ctx.moveTo(bdx - 15, bdy + flap); ctx.quadraticCurveTo(bdx - 5, bdy - 6, bdx, bdy);
      ctx.quadraticCurveTo(bdx + 5, bdy - 6, bdx + 15, bdy + flap);
      ctx.stroke();
    }
    // Ocean with waves, sparkles, sailboat.
    var oc = ctx.createLinearGradient(0, 92, 0, 178);
    oc.addColorStop(0, '#0ea5e9'); oc.addColorStop(1, '#22d3ee');
    ctx.fillStyle = oc; ctx.fillRect(0, 92, W, 86);
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (var wv = 0; wv < 9; wv++) {
      var wx = ((wv * 150 + now / 34) % (W + 160)) - 80, wy = 112 + (wv % 3) * 22;
      ctx.beginPath(); ctx.arc(wx, wy, 26, Math.PI * 1.08, Math.PI * 1.62); ctx.stroke();
      ctx.beginPath(); ctx.arc(wx + 44, wy, 26, Math.PI * 1.08, Math.PI * 1.62); ctx.stroke();
    }
    for (var spk = 0; spk < 26; spk++) {
      ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(now / 500 + spk * 1.7));
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(rnd(spk + 60) * W, 100 + rnd(spk + 90) * 68, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    var boatX = 760 + Math.sin(now / 2600) * 130, boatY = 128 + Math.sin(now / 700) * 4;
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(boatX - 34, boatY); ctx.lineTo(boatX + 34, boatY); ctx.lineTo(boatX + 22, boatY + 15); ctx.lineTo(boatX - 22, boatY + 15); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(boatX, boatY); ctx.lineTo(boatX, boatY - 52); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(boatX + 3, boatY - 50); ctx.lineTo(boatX + 3, boatY - 4); ctx.lineTo(boatX + 30, boatY - 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f472b6';
    ctx.beginPath(); ctx.moveTo(boatX - 3, boatY - 44); ctx.lineTo(boatX - 3, boatY - 4); ctx.lineTo(boatX - 24, boatY - 4); ctx.closePath(); ctx.fill();
    // Sand beach: foam edge, umbrellas, towels, ball, deco hotels.
    var sand = ctx.createLinearGradient(0, 168, 0, 268);
    sand.addColorStop(0, '#fef3c7'); sand.addColorStop(1, '#fcd34d');
    ctx.fillStyle = sand; ctx.fillRect(0, 168, W, 104);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (var fm = 0; fm < 12; fm++) {
      var fmx = fm * 96 + Math.sin(now / 700 + fm) * 14;
      ctx.beginPath(); ctx.ellipse(fmx, 172 + Math.sin(now / 600 + fm * 1.3) * 5, 58, 10, 0, 0, Math.PI * 2); ctx.fill();
    }
    var hotels = ['#fbcfe8', '#a5f3fc', '#ddd6fe', '#fed7aa', '#bbf7d0'];
    hotels.forEach(function (hc, hi) {
      var hx = 596 + hi * 94, hh = 62 + rnd(hi + 3) * 34;
      ctx.fillStyle = hc; rr(hx, 252 - hh, 80, hh, 8); ctx.fill();
      ctx.fillStyle = shade(hc, 0.72); ctx.fillRect(hx - 4, 252 - hh, 88, 10);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var hw2 = 0; hw2 < 3; hw2++) for (var hh2 = 0; hh2 < 3; hh2++)
        if (rnd(hi * 9 + hw2 * 3 + hh2) > 0.3) ctx.fillRect(hx + 12 + hw2 * 24, 262 - hh + hh2 * 20, 13, 13);
    });
    [[150, '#ef4444'], [330, '#3b82f6'], [500, '#a855f7']].forEach(function (um, ui) {
      var ux = um[0], uy = 238 + ui * 8;
      ctx.fillStyle = ui % 2 ? '#38bdf8' : '#f472b6'; rr(ux - 34, uy + 12, 76, 30, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(ux - 34, uy + 22, 76, 7);
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(ux, uy + 18); ctx.lineTo(ux + 8, uy - 30); ctx.stroke();
      for (var seg = 0; seg < 6; seg++) {
        ctx.fillStyle = seg % 2 ? '#fff7ed' : um[1];
        ctx.beginPath(); ctx.moveTo(ux + 8, uy - 34);
        ctx.arc(ux + 8, uy - 30, 52, Math.PI + seg * Math.PI / 6, Math.PI + (seg + 1) * Math.PI / 6);
        ctx.closePath(); ctx.fill();
      }
    });
    var bbX = 430 + Math.sin(now / 900) * 22, bbY = 252 - Math.abs(Math.sin(now / 480)) * 20;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bbX, bbY, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(bbX, bbY, 17, -0.6, 0.7); ctx.lineTo(bbX, bbY); ctx.fill();
    ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(bbX, bbY, 17, 1.6, 2.9); ctx.lineTo(bbX, bbY); ctx.fill();
    // City ground: boardwalk, streets, crosswalks, grass.
    ctx.fillStyle = '#b45309'; ctx.fillRect(0, 262, W, 22);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    for (var pl = 0; pl < 24; pl++) ctx.fillRect(pl * 46, 262, 4, 22);
    var ground = ctx.createLinearGradient(0, 284, 0, H);
    ground.addColorStop(0, '#64748b'); ground.addColorStop(1, '#334155');
    ctx.fillStyle = ground; ctx.fillRect(0, 284, W, H - 284);
    ctx.fillStyle = '#475569'; ctx.fillRect(0, 452, W, 86); // avenue
    ctx.fillRect(496, 284, 88, H - 284); // cross street
    ctx.fillStyle = '#facc15';
    for (var d = 0; d < 12; d++) ctx.fillRect(30 + d * 92, 490, 46, 7);
    for (var d2 = 0; d2 < 8; d2++) ctx.fillRect(536, 300 + d2 * 86, 7, 44);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (var cw = 0; cw < 5; cw++) ctx.fillRect(452 + cw * 4, 458 + cw * 16, 36, 9);
    for (var cw2 = 0; cw2 < 5; cw2++) ctx.fillRect(592, 458 + cw2 * 16, 36, 9);
    // grass corners + flower beds
    [[0, 700, 150, 260], [930, 700, 150, 260], [0, 284, 70, 168], [1010, 284, 70, 168]].forEach(function (gp, gi) {
      ctx.fillStyle = gi % 2 ? '#22c55e' : '#16a34a';
      rr(gp[0] - 10, gp[1], gp[2], gp[3], 26); ctx.fill();
      for (var fl = 0; fl < 14; fl++) {
        ctx.fillStyle = ['#f472b6', '#fde047', '#fff', '#fb923c'][fl % 4];
        ctx.beginPath();
        ctx.arc(gp[0] + 16 + rnd(gi * 20 + fl) * (gp[2] - 36), gp[1] + 18 + rnd(fl + gi * 7) * (gp[3] - 36), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    // benches + bushes
    [[66, 800], [1014, 800]].forEach(function (bn) {
      ctx.fillStyle = '#92400e'; rr(bn[0] - 44, bn[1], 88, 12, 5); ctx.fill(); rr(bn[0] - 44, bn[1] - 22, 88, 10, 5); ctx.fill();
      ctx.fillStyle = '#374151'; ctx.fillRect(bn[0] - 38, bn[1] + 12, 8, 18); ctx.fillRect(bn[0] + 30, bn[1] + 12, 8, 18);
    });
    [[40, 700], [1040, 700], [120, 900], [960, 900]].forEach(function (bu, bi) {
      ctx.fillStyle = bi % 2 ? '#15803d' : '#16a34a';
      [[0, 0, 30], [26, 8, 22], [-26, 8, 22]].forEach(function (puff) {
        ctx.beginPath(); ctx.arc(bu[0] + puff[0], bu[1] + puff[1], puff[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = '#f472b6';
      for (var bf = 0; bf < 6; bf++) { ctx.beginPath(); ctx.arc(bu[0] - 30 + rnd(bi * 8 + bf) * 60, bu[1] - 16 + rnd(bf + bi) * 30, 4, 0, Math.PI * 2); ctx.fill(); }
    });
    // street lamps
    [[400, 470], [680, 470], [400, 730], [680, 730]].forEach(function (lp) {
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lp[0], lp[1] + 44); ctx.lineTo(lp[0], lp[1] - 34); ctx.stroke();
      var lg = ctx.createRadialGradient(lp[0], lp[1] - 40, 3, lp[0], lp[1] - 40, 52);
      lg.addColorStop(0, 'rgba(254,249,195,.85)'); lg.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.fillStyle = lg; ctx.fillRect(lp[0] - 56, lp[1] - 96, 112, 112);
      ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(lp[0], lp[1] - 40, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 3; ctx.stroke();
    });
    // Buildings (bank/police/store/taxi/jail at their landmark rects)
    ['police', 'bank', 'taxiRank', 'store', 'jail'].forEach(function (key) { drawBuilding(key, now); });
    // Palms framing the scene
    drawPalm(52, 452, 1.05, now, 1); drawPalm(1006, 452, 1.05, now, 4);
    drawPalm(58, 918, 1.2, now, 7); drawPalm(994, 918, 1.2, now, 11);
    drawPalm(540, 300, 0.8, now, 15);
    // Everyone, depth-sorted: tourists, NPCs, citizens.
    var actors = [];
    state.tourists.forEach(function (t) {
      actors.push({ y: t.y, draw: function () {
        drawCitizen(t.x, t.y, 0.98, { name: 'tourist' + Math.round(t.x), role: 'citizen', tourist: true, moving: t.tx != null }, now);
        // suitcase
        ctx.fillStyle = '#7c3aed'; rr(t.x + 26, t.y + 12, 30, 38, 7); ctx.fill();
        ctx.strokeStyle = '#4c1d95'; ctx.lineWidth = 4; rr(t.x + 26, t.y + 12, 30, 38, 7); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(t.x + 34, t.y + 12); ctx.lineTo(t.x + 34, t.y + 2); ctx.lineTo(t.x + 48, t.y + 2); ctx.lineTo(t.x + 48, t.y + 12); ctx.stroke();
        ctx.fillStyle = '#fde68a'; ctx.fillRect(t.x + 30, t.y + 24, 22, 6);
        pill(t.x, t.y + 56, '🧳 tourist', 'rgba(131,24,67,.85)', '#fff', 18);
      } });
    });
    state.npc.forEach(function (n) {
      actors.push({ y: n.y, draw: function () {
        drawCitizen(n.x, n.y, 0.92, { name: n.name, role: n.role, moving: n.tx != null }, now);
        pill(n.x, n.y + 54, n.name, 'rgba(15,23,42,.72)', '#e2e8f0', 18);
      } });
    });
    Object.keys(state.citizens).forEach(function (name) {
      var c = state.citizens[name];
      actors.push({ y: c.y, draw: function () {
        var progress = null;
        if (c.state === 'channeling' && c.channelMs > 0) {
          progress = 1 - Math.max(0, c.channelEndsAt - now) / c.channelMs;
        }
        if (c.getawayCar) drawCar(c.x - 78, c.y + 26, 0.72, '#dc2626', false, now, false);
        if (c.crew) {
          drawCitizen(c.x - 52, c.y + 6, 0.72, { name: c.name + ' crew1', role: 'robber', moving: c.tx != null }, now);
          drawCitizen(c.x + 52, c.y + 6, 0.72, { name: c.name + ' crew2', role: 'robber', moving: c.tx != null }, now);
        }
        if (c.state === 'driving') drawCar(c.x, c.y + 30, 1.0, '#facc15', true, now, false);
        drawCitizen(c.x, c.y, 1.06, {
          name: c.name, role: c.role, moving: c.tx != null, jailed: c.jailed,
          channeling: c.state === 'channeling', progress: progress, badge: c.badge
        }, now);
        if (c.jailed) { // bars in front of the prisoner
          ctx.strokeStyle = 'rgba(156,163,175,.95)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
          for (var jb = -2; jb <= 2; jb++) {
            ctx.beginPath(); ctx.moveTo(c.x + jb * 24, c.y - 78); ctx.lineTo(c.x + jb * 24, c.y + 54); ctx.stroke();
          }
          ctx.lineWidth = 5;
          ctx.beginPath(); ctx.moveTo(c.x - 58, c.y - 40); ctx.lineTo(c.x + 58, c.y - 40); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(c.x - 58, c.y + 22); ctx.lineTo(c.x + 58, c.y + 22); ctx.stroke();
        }
        var label = c.name + (c.jailed ? ' 🔒' : c.getawayCar ? ' 🚗' : c.crew ? ' 👥' : '');
        pill(c.x, c.y + 58, label, 'rgba(2,6,23,.82)', '#fff', 20);
        if (c.cash > 0) pill(c.x, c.y + 90, '$' + c.cash, 'rgba(20,83,45,.9)', '#bbf7d0', 19);
        if (c.heat > 20 && !c.jailed) {
          ctx.font = '26px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('🔥', c.x + 34, c.y - 62 + Math.sin(now / 200) * 4);
        }
        if (c.state === 'channeling') {
          var act = c.action === 'rob bank' || c.action === 'rob store' ? '💰 ROBBING…' : '🍳 WORKING…';
          pill(c.x, c.y - 118, act, 'rgba(120,53,15,.92)', '#fef3c7', 20);
          ctx.font = '24px system-ui, sans-serif'; ctx.textAlign = 'center';
          for (var sk = 0; sk < 3; sk++) {
            var skph = ((now / 1100) + sk / 3) % 1;
            ctx.globalAlpha = Math.sin(skph * Math.PI);
            ctx.fillText(sk % 2 ? '✨' : '💵', c.x + Math.sin(sk * 2.2 + now / 400) * 44, c.y - 60 - skph * 56);
          }
          ctx.globalAlpha = 1;
        }
      } });
    });
    actors.sort(function (a, b) { return a.y - b.y; });
    actors.forEach(function (a) { a.draw(); });
    // Heist banner
    if (heist) {
      var hb = ctx.createLinearGradient(0, 0, W, 0);
      hb.addColorStop(0, '#991b1b'); hb.addColorStop(0.5, '#dc2626'); hb.addColorStop(1, '#991b1b');
      ctx.fillStyle = hb; ctx.fillRect(0, 284, W, 56);
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(0, 284, W, 4); ctx.fillRect(0, 336, W, 4);
      ctx.fillStyle = '#fff'; ctx.font = '900 31px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      ctx.fillText('💰 HEIST! The bank vault is OPEN — robberies pay extra!', W / 2, 322);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    }

    // Legend chips
    var legend = [['🦹', 'robber', '#1f2937'], ['👮', 'cop', '#2563eb'], ['🚕', 'taxi', '#a16207'], ['🧑‍🍳', 'worker', '#16a34a'], ['🚶', 'citizen', '#d97706']];
    ctx.fillStyle = 'rgba(2,6,23,.72)'; rr(170, H - 48, 740, 40, 20); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; rr(170, H - 48, 740, 40, 20); ctx.stroke();
    legend.forEach(function (lg, li) {
      var lx = 252 + li * 148;
      ctx.fillStyle = lg[2]; ctx.beginPath(); ctx.arc(lx - 52, H - 28, 13, 0, Math.PI * 2); ctx.fill();
      ctx.font = '21px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(lg[0], lx - 52, H - 21);
      ctx.fillStyle = '#fff'; ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(lg[1], lx - 34, H - 21);
    });
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ commands
  function normalise(s) {
    return ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  }
  function parseCommand(text) {
    var t = normalise(text);
    if (t.indexOf(' rob bank ') !== -1 || t.indexOf(' rob the bank ') !== -1) return 'rob bank';
    if (t.indexOf(' rob store ') !== -1 || t.indexOf(' rob the store ') !== -1 || t.indexOf(' rob shop ') !== -1) return 'rob store';
    if (t.indexOf(' become cop ') !== -1 || t.indexOf(' cop ') !== -1 || t.indexOf(' police ') !== -1) return 'become cop';
    if (t.indexOf(' drive taxi ') !== -1 || t.indexOf(' taxi ') !== -1 || t.indexOf(' drive a taxi ') !== -1) return 'drive taxi';
    if (t.indexOf(' work ') !== -1) return 'work';
    if (t.indexOf(' hide ') !== -1) return 'hide';
    if (t.indexOf(' escape ') !== -1) return 'escape';
    return null;
  }
  function runCommand(c, cmd) {
    if (cmd === 'rob bank') {
      if (c.role !== 'robber') { c.role = 'robber'; feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🦹 ' + c.name + ' is now a robber — heading for the bank!' }); }
      var bank = landmarkCenter('bank');
      walkTo(c, bank.x + rand(-40, 40), bank.y + 90, 'rob bank', SETTINGS.robberyChannelMs);
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🏦 ' + c.name + ' is heading to the bank…' });
    } else if (cmd === 'rob store') {
      if (c.role !== 'robber') { c.role = 'robber'; }
      var st = landmarkCenter('store');
      walkTo(c, st.x + rand(-40, 40), st.y + 80, 'rob store', SETTINGS.storeRobberyChannelMs);
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🏪 ' + c.name + ' is heading to the store…' });
    } else if (cmd === 'become cop') {
      c.role = 'cop';
      c.state = 'idle'; c.action = null; c.tx = null; c.ty = null;
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '👮 ' + c.name + ' is now a cop — patrolling Sunbreak Bay!' });
      copIntercept();
    } else if (cmd === 'drive taxi') {
      c.role = 'taxi';
      var rank = landmarkCenter('taxiRank');
      walkTo(c, rank.x + rand(-60, 60), rank.y + rand(-30, 30), 'taxi wait', 0);
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🚕 ' + c.name + ' is now a taxi driver — heading to the rank!' });
    } else if (cmd === 'work') {
      c.role = 'worker';
      var storeC = landmarkCenter('store');
      walkTo(c, storeC.x + rand(-40, 40), storeC.y + 80, 'work', SETTINGS.workChannelMs);
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🧑‍🍳 ' + c.name + ' is clocking in for a work shift…' });
    } else if (cmd === 'hide') {
      if (c.heat > 0) {
        c.heat = Math.max(0, c.heat - 30);
        feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🫥 ' + c.name + ' lays low — heat down to ' + Math.round(c.heat) + '.' });
      } else {
        feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🫥 ' + c.name + ' hides… but there is no heat to lose.' });
      }
      c.state = 'idle'; c.action = null; c.tx = null; c.ty = null;
    } else if (cmd === 'escape') {
      if (!c.jailed) {
        feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🏃 ' + c.name + ' tries to escape — but they are not in jail!' });
        return;
      }
      if (Math.random() < SETTINGS.escapeChance) {
        freeFromJail(c, c.name + ' escaped from jail!');
        TikLive.audio.pop();
      } else {
        feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: '🔒 ' + c.name + ' tried to escape — caught by the guards!' });
        TikLive.audio.sad();
      }
    }
    renderHud(); save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var c = moveIn(ev.viewer);
    var cmd = parseCommand(ev.text);
    if (!cmd) {
      if (state.order.filter(function (n) { return n === ev.viewer.name; }).length === 1 && c.actionsCompleted === 0 && c.cash === 0) {
        feed.push({ viewer: ev.viewer, text: '🌴 moved into Sunbreak Bay! Type: rob bank • rob store • become cop • drive taxi • work • hide • escape' });
      } else {
        feed.push({ viewer: ev.viewer, text: '💬 "' + (ev.text.length > 40 ? ev.text.slice(0, 40) + '…' : ev.text) + '" — no action in that comment. Try: rob bank, cop, taxi, work.' });
      }
      renderHud(); save();
      return;
    }
    if (c.jailed && cmd !== 'escape') {
      feed.push({ viewer: ev.viewer, text: '🔒 ' + c.name + ' is in jail — type "escape" to try to break out, or wait for the day to end.' });
      return;
    }
    if (c.state === 'walking' || c.state === 'channeling' || c.state === 'driving') {
      feed.push({ viewer: ev.viewer, text: '⏳ ' + c.name + ' is busy (' + (c.action || 'on the move') + ') — one action at a time!' });
      return;
    }
    if (!cooldowns.check('cmd:' + ev.viewer.name, SETTINGS.commandCooldownMs)) {
      feed.push({ viewer: ev.viewer, text: '⏳ One action per 10 seconds, ' + c.name + ' — hold on!' });
      return;
    }
    var isRoleSwitch = cmd === 'become cop' || cmd === 'drive taxi' || cmd === 'rob bank' || cmd === 'rob store' || cmd === 'work';
    if (isRoleSwitch && Date.now() - c.lastRoleSwitchAt < SETTINGS.roleSwitchCooldownMs && c.role !== 'citizen') {
      feed.push({ viewer: ev.viewer, text: '⏳ Role-switch cooldown — ' + c.name + ' must wait a few seconds to change jobs.' });
      return;
    }
    if (isRoleSwitch) c.lastRoleSwitchAt = Date.now();
    queueFx.push({ run: function () { runCommand(c, cmd); } });
  });
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    // Bucket is global; credit it to the most recent likers is not possible,
    // so likes are applied per-viewer in the handler below via a pending map.
    pendingLikeCash.flush(batch);
  });
  var pendingLikeCash = {
    pending: {}, // viewer name -> likes in the current bucket
    flush: function (batch) {
      var self = this;
      Object.keys(self.pending).forEach(function (name) {
        var c = state.citizens[name];
        var n = self.pending[name];
        if (!c || c.jailed) return;
        var now = Date.now();
        if (now - c.hypeWindowAt >= 60000) { c.hypeWindowAt = now; c.hypeThisMinute = 0; }
        var allowed = Math.max(0, SETTINGS.hypeCapPerMinutePerViewer - c.hypeThisMinute);
        var give = Math.min(n * SETTINGS.hypePerLike, allowed);
        if (give <= 0) return;
        c.hypeThisMinute += give;
        c.hype += give;
        while (c.hype >= SETTINGS.hypePerCash) {
          c.hype -= SETTINGS.hypePerCash;
          earn(c, SETTINGS.hypePerCash, '❤️ Hype converted!');
        }
      });
      self.pending = {};
      renderHud(); save();
    }
  };
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var c = moveIn(ev.viewer);
    pendingLikeCash.pending[ev.viewer.name] = (pendingLikeCash.pending[ev.viewer.name] || 0) + n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var c = moveIn(ev.viewer);
    queueFx.push({
      run: function () {
        if (ev.tier === 'large') {
          state.heistUntil = Date.now() + SETTINGS.heistLengthMs;
          feed.push({ viewer: ev.viewer, text: '💰 HEIST! ' + ev.viewer.name + ' blew the bank vault open for ' + Math.round(SETTINGS.heistLengthMs / 1000) + 's — robberies pay extra for everyone!' });
          TikLive.audio.fanfare();
        } else if (ev.tier === 'medium') {
          c.crew = true;
          feed.push({ viewer: ev.viewer, text: '👥 ' + ev.viewer.name + ' hired a crew of two! Next robbery pays +$' + SETTINGS.crewBonusCash + '.' });
          TikLive.audio.chaChing();
        } else {
          c.getawayCar = true;
          feed.push({ viewer: ev.viewer, text: '🚗 ' + ev.viewer.name + ' got a getaway car — one failed robbery auto-escapes!' });
          TikLive.audio.pop();
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    moveIn(ev.viewer);
    spawnTourist();
    renderHud(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var c = moveIn(ev.viewer);
    queueFx.push({
      run: function () {
        if (!c.badge) {
          c.badge = true;
          earn(c, SETTINGS.followCash, '⭐ Local badge! Follow bonus');
        } else {
          feed.push({ viewer: ev.viewer, text: '⭐ ' + c.name + ' already has the local badge.' });
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('join', function (ev) {
    var c = moveIn(ev.viewer);
    feed.push({ viewer: ev.viewer, text: '🌴 walked into Sunbreak Bay — welcome, ' + c.name + '! Type what to do: rob bank • cop • taxi • work' });
    renderHud(); save();
  });

  // ------------------------------------------------------------ loop
  function moveToward(o, dt) {
    if (o.tx == null) return true;
    var dx = o.tx - o.x, dy = o.ty - o.y;
    var d = Math.hypot(dx, dy);
    var step = SETTINGS.citizenSpeed * dt;
    if (d <= step) { o.x = o.tx; o.y = o.ty; o.tx = null; o.ty = null; return true; }
    o.x += dx / d * step;
    o.y += dy / d * step;
    return false;
  }
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the day timer
    var now = Date.now();
    var dt = Math.min(1, (now - lastTick) / 1000);
    lastTick = now;
    if (!state.dayActive) { renderHud(); return; }
    // Citizens: walk, channel, drive, arrest.
    Object.keys(state.citizens).forEach(function (name) {
      var c = state.citizens[name];
      if (c.jailed) return;
      c.heat = Math.max(0, (c.heat || 0) - SETTINGS.heatDecayPerSec * dt);
      if (c.state === 'walking' || c.state === 'driving') {
        if (moveToward(c, dt)) {
          if (c.action === 'arrest') {
            var robber = activeRobbery();
            if (robber) doArrest(c, robber);
            else { c.state = 'idle'; c.action = null; }
          } else if (c.action === 'taxi wait') {
            c.state = 'idle'; c.action = null;
            // A waiting tourist? Pick them up.
            var t = state.tourists.find(function (tt) { return tt.state === 'waiting'; });
            if (t) {
              state.tourists.splice(state.tourists.indexOf(t), 1);
              walkTo(c, t.x, t.y, 'taxi pickup', 0);
            }
          } else if (c.action === 'taxi pickup') {
            resolveAction(c);
          } else if (c.action === 'taxi dropoff') {
            resolveAction(c);
          } else if (c.channelMs > 0) {
            startChannel(c);
          } else {
            c.state = 'idle'; c.action = null;
          }
        }
      } else if (c.state === 'channeling') {
        if (now >= c.channelEndsAt) resolveAction(c);
      }
    });
    // Cops auto-intercept new robberies.
    copIntercept();
    // Tourists: walk to the taxi rank, wait, then tip the nearest taxi driver.
    state.tourists.forEach(function (t) {
      if (t.state === 'arriving') {
        var rank = landmarkCenter('taxiRank');
        if (!t.tx) { t.tx = rank.x + rand(-60, 60); t.ty = rank.y + rand(-20, 20); }
        if (moveToward(t, dt)) {
          t.state = 'waiting';
          var driver = nearestTaxiDriver(t.x, t.y);
          if (driver) {
            // Tip the nearest taxi driver, then leave.
            earn(driver, SETTINGS.touristTip, '🧳 Tourist tip!');
            t.state = 'leaving';
            t.tx = rand(60, 1020); t.ty = 140;
          }
        }
      } else if (t.state === 'leaving') {
        if (moveToward(t, dt)) t.state = 'done';
      }
    });
    state.tourists = state.tourists.filter(function (t) { return t.state !== 'done'; });
    // NPC ambient citizens wander; occasionally one does an ambient action.
    state.npc.forEach(function (n) {
      if (n.tx == null) {
        n.tx = rand(60, 1020); n.ty = rand(180, 700);
      } else if (moveToward(n, dt)) {
        n.tx = null; n.ty = null;
      }
    });
    if (now - lastNpcAction >= SETTINGS.npcActionEveryMs) {
      lastNpcAction = now;
      var n = state.npc[Math.floor(Math.random() * state.npc.length)];
      if (n) {
        var acts = ['bought an ice cream 🍦', 'took a selfie on the beach 📸', 'danced on the boardwalk 💃', 'fed the seagulls 🐦'];
        feed.push({ viewer: null, text: '🌴 NPC ' + n.name + ' ' + acts[Math.floor(Math.random() * acts.length)] });
      }
    }
    if (now - lastTouristSpawn >= SETTINGS.touristSpawnEveryMs) {
      lastTouristSpawn = now;
      if (state.tourists.length < 3) spawnTourist();
    }
    if (now >= state.dayEndsAt) { endDay(); return; }
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  for (var i = 0; i < SETTINGS.npcCount; i++) {
    state.npc.push({
      name: npcNames[i % npcNames.length],
      x: rand(60, 1020), y: rand(180, 700),
      tx: null, ty: null,
      role: ['citizen', 'citizen', 'taxi', 'worker'][i % 4],
      color: TikLive.colorFor(npcNames[i % npcNames.length] + i)
    });
  }
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'rob bank' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'become cop' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'drive taxi' }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'work' }, delayMs: 1200 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 25 }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'rob store' }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 1200 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 1200 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'hide' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'hello bay!' }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = topCitizens(1)[0];
      return {
        game: SETTINGS.gameId, day: state.day,
        dayActive: state.dayActive,
        remainingMs: state.dayActive ? Math.max(0, state.dayEndsAt - Date.now()) : 0,
        citizens: citizenCount(),
        jailed: jailedCitizens(),
        richest: top ? { name: top.name, cash: top.cash } : null,
        lastKingpin: state.lastKingpin,
        heistActive: Date.now() < state.heistUntil,
        tourists: state.tourists.length,
        totalComments: state.totalComments, totalLikes: state.totalLikes,
        totalGifts: state.totalGifts, totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        totalRobberies: state.totalRobberies, totalArrests: state.totalArrests,
        totalFares: state.totalFares
      };
    },
    reset: function () {
      state.day = 1;
      state.dayEndsAt = Date.now() + SETTINGS.dayLengthMs;
      state.dayActive = true;
      state.heistUntil = 0;
      state.citizens = {};
      state.order = [];
      state.tourists = [];
      state.lastKingpin = null;
      state.lastKingpinCash = 0;
      state.totalComments = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.totalRobberies = 0;
      state.totalArrests = 0;
      state.totalFares = 0;
      dayOverlayEl.classList.add('hidden');
      store.clear();
      renderHud();
    }
  });
})();

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#sb-canvas-wrap', cta: '#sb-cta', accent: '#f59e0b', accent2: '#2dd4bf',
  shape: 'coin', colors: ['#fbbf24','#fde68a','#2dd4bf','#fb7185','#ffffff'],
  grav: 0.22, drift: 1.4, rise: -0.2, heroLabel: '👑 RICHEST CITIZEN', prefix: '$', suffix: '',
  combo: '🌴 BAY BUZZ', scale: [440,523,587,659,784,880,1047,1175], leaderVerb: 'is now richest in the Bay',
  labels: { like: 'HYPE', share: '🔁 TOURIST TIP', follow: '➕ LOCAL FAN',
    giftSmall: '🚗 GETAWAY CAR', giftMedium: '👥 CREW +$40', giftLarge: '🏦 HEIST — VAULT OPEN' },
  prompts: ['💬 Type: rob bank · cop · taxi · work · hide', '❤️ Likes = hype → Bay Cash!',
    '🎁 Big gift = HEIST — vault opens for everyone!', '👮 Cops: race to the bank to arrest robbers'],
  attract: ['💬 Comment anything to move into Sunbreak Bay', '🏦 Type "rob bank" — big payout, jail if caught',
    '👮 Type "cop" and arrest robbers for $150', '👑 Richest citizen at day end is crowned Kingpin'],
  focal: function (ev) { var t = (ev.text || '').toLowerCase();
    if (t.indexOf('bank') !== -1 || t.indexOf('rob') !== -1) return [0.3, 0.3];
    if (t.indexOf('cop') !== -1) return [0.72, 0.36];
    if (t.indexOf('taxi') !== -1) return [0.5, 0.72];
    return [0.5, 0.42]; },
  commentLabel: function (ev) { var t = (ev.text || '').toLowerCase();
    if (t.indexOf('rob') !== -1) return '🏦 ROBBERY!';
    if (t.indexOf('cop') !== -1) return '👮 ON PATROL';
    if (t.indexOf('taxi') !== -1) return '🚕 TAXI!';
    if (t.indexOf('escape') !== -1) return '⛓️ BREAKOUT?';
    return null; },
  hero: function (s) { return { v: s.richest ? s.richest.cash : 0, danger: s.heistActive,
    sub: s.heistActive ? '🚨 HEIST LIVE — vault open, rob NOW!' :
      (s.richest ? '@' + s.richest.name + ' leads · ' + s.citizens + ' citizens · ' + s.jailed + ' in jail' : 'Move in — comment to spawn!') }; },
  leader: function (s) { return s.richest && s.richest.cash > 0 ? '@' + s.richest.name : null; },
  tension: function (s) {
    if (s.heistActive) return '🏦 VAULT OPEN — robberies pay extra!';
    if (s.dayActive && s.remainingMs < 30000 && s.remainingMs > 0) return '🌅 Day ending — last jobs, make them count!';
    if (s.jailed >= 3) return '⛓️ ' + s.jailed + ' citizens behind bars!';
    return null; },
  ended: function (p, s) { return p.dayActive && !s.dayActive; },
  recap: function (s) { return { title: '👑 ' + (s.lastKingpin || 'Nobody') + ' RULES THE BAY!',
    lines: ['🏦 Robberies: ' + s.totalRobberies + ' · 👮 Arrests: ' + s.totalArrests,
      '🚕 Taxi fares: ' + s.totalFares, 'Citizens today: ' + s.citizens + ' · jailed: ' + s.jailed] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

