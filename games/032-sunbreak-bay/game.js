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
  function drawCitizen(x, y, color, role, initial, scale, progress) {
    scale = scale || 1;
    ctx.save();
    ctx.translate(x, y);
    // Role ring.
    ctx.fillStyle = SETTINGS.roles[role].color;
    ctx.beginPath(); ctx.arc(0, 0, 20 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, 15 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.round(15 * scale) + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(initial, 0, 5 * scale);
    // Role emoji badge.
    ctx.font = Math.round(18 * scale) + 'px system-ui, sans-serif';
    ctx.fillText(SETTINGS.roles[role].emoji, 16 * scale, -12 * scale);
    // Progress ring while channeling.
    if (progress != null) {
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 5 * scale;
      ctx.beginPath(); ctx.arc(0, 0, 26 * scale, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#4ade80';
      ctx.beginPath(); ctx.arc(0, 0, 26 * scale, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Sand + ocean.
    ctx.fillStyle = '#fde68a'; ctx.fillRect(0, 0, W, 150);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(0, 0, W, 70);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (var wv = 0; wv < 5; wv++) {
      var wx = ((wv * 230 + now / 40) % (W + 100)) - 50;
      ctx.beginPath(); ctx.ellipse(wx, 70, 60, 8, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(950, 40, 26, 0, Math.PI * 2); ctx.fill();
    // Street.
    ctx.fillStyle = '#334155'; ctx.fillRect(0, 150, W, H - 150);
    ctx.fillStyle = '#facc15';
    for (var d = 0; d < 12; d++) ctx.fillRect(40 + d * 90, 470, 44, 6);
    // Landmarks.
    Object.keys(LANDMARKS).forEach(function (key) {
      if (key === 'beach') return;
      var l = LANDMARKS[key];
      ctx.fillStyle = l.color;
      ctx.fillRect(l.x, l.y, l.w, l.h);
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.fillRect(l.x, l.y + l.h - 26, l.w, 26);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(l.label, l.x + l.w / 2, l.y + 34);
      if (key === 'jail') {
        ctx.strokeStyle = '#111827'; ctx.lineWidth = 4;
        for (var b = 0; b < 5; b++) {
          ctx.beginPath(); ctx.moveTo(l.x + 30 + b * 40, l.y + 44); ctx.lineTo(l.x + 30 + b * 40, l.y + l.h - 26); ctx.stroke();
        }
      }
    });
    // Heist banner.
    if (Date.now() < state.heistUntil) {
      ctx.fillStyle = 'rgba(220,38,38,.9)';
      ctx.fillRect(0, 150, W, 54);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('💰 HEIST! The bank vault is OPEN — robberies pay extra!', W / 2, 188);
    }
    // Palm trees.
    [[60, 200], [1020, 200], [60, 820], [1020, 820], [540, 200]].forEach(function (p) {
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0] + 6, p[1] - 44); ctx.stroke();
      ctx.fillStyle = '#22c55e';
      for (var f = 0; f < 5; f++) {
        var a = f * (Math.PI * 2 / 5) + now / 3000;
        ctx.beginPath(); ctx.ellipse(p[0] + 6 + Math.cos(a) * 22, p[1] - 48 + Math.sin(a) * 10, 24, 8, a, 0, Math.PI * 2); ctx.fill();
      }
    });
    // Tourists.
    state.tourists.forEach(function (t) {
      drawCitizen(t.x, t.y, t.color, 'citizen', '🧳', 0.9, null);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('tourist', t.x, t.y + 34);
    });
    // NPC ambient citizens.
    state.npc.forEach(function (n) {
      drawCitizen(n.x, n.y, n.color, n.role, n.name.charAt(0), 0.9, null);
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(n.name, n.x, n.y + 34);
    });
    // Player citizens.
    Object.keys(state.citizens).forEach(function (name) {
      var c = state.citizens[name];
      var progress = null;
      if (c.state === 'channeling' && c.channelMs > 0) {
        progress = 1 - Math.max(0, c.channelEndsAt - now) / c.channelMs;
      }
      drawCitizen(c.x, c.y, c.color, c.role, (c.name.charAt(0) || '?').toUpperCase(), 1, progress);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 19px system-ui, sans-serif'; ctx.textAlign = 'center';
      var label = c.name + (c.jailed ? ' 🔒' : c.getawayCar ? ' 🚗' : c.crew ? ' 👥' : '');
      ctx.fillText(label, c.x, c.y + 38);
      if (c.cash > 0) {
        ctx.fillStyle = '#4ade80'; ctx.font = 'bold 17px system-ui, sans-serif';
        ctx.fillText('$' + c.cash, c.x, c.y + 58);
      }
      if (c.state === 'channeling') {
        ctx.fillStyle = '#fef9c3'; ctx.font = 'bold 18px system-ui, sans-serif';
        ctx.fillText(c.action === 'rob bank' ? 'ROBBING…' : c.action === 'rob store' ? 'ROBBING…' : 'WORKING…', c.x, c.y - 44);
      }
    });
    // Legend.
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(20, H - 44, 700, 32);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('🦹 robber   👮 cop   🚕 taxi   🧑‍🍳 worker   🚶 citizen', 32, H - 20);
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
