/* Butter Slide — tilt a hot pan, slide butter into every corner. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '021-butter-slide',
    roundSeconds: 90,           // round timer (suggested default; prompt range 60-120s)
    cornerCount: 4,             // corners to coat
    meltRatePerSec: 0.9,        // base butter melt per second
    meltRatePerRound: 0.18,     // extra melt per second each round (butter melts faster each round)
    hotMeltMultiplier: 1.35,    // melt speeds up when the pan is hotter than 70
    tempRiseBase: 0.35,         // pan temperature rise per second at rest
    tempRiseTilt: 1.3,          // extra temperature rise per second at full tilt
    burnTemp: 100,              // pan burns at this temperature = lose
    butterStart: 100,           // butter amount at the start of a pan
    butterPatAmount: 25,        // butter added by a butter-pat gift
    followTopUp: 10,            // butter added by a follow
    coatRatePerSec: 0.55,       // corner coating progress per second of butter contact
    likeTiltStrength: 0.9,      // tilt impulse per 10-like batch (0..1 scale)
    likeTiltDecayPerSec: 0.25,  // like tilt fades this fast
    autoTilt: true,             // empty room: slow auto-tilt toward the nearest uncoated corner
    autoTiltStrength: 0.35,
    autoTiltIdleMs: 8000,       // no events for this long -> auto-tilt kicks in
    // --- gift-tier judgement calls (see README.md) ---
    // Small tier does BOTH a help (butter pat) and a hazard (water drops) in
    // the prompt. Default: small = butter pat (help). Flip to false and small
    // gifts become water drops instead.
    smallTierIsHelp: true,
    // Medium tier does BOTH a help (spatula) and a hazard (paper towel) in
    // the prompt. Default: medium = spatula (help). Flip to false and medium
    // gifts become paper towels instead.
    midTierIsHelp: true,
    // Large tier has no job in the prompt. Default: ice cubes (hazard).
    // Set to 'butter' for a big butter pat (+40) instead.
    largeTierItem: 'ice',
    largeButterAmount: 40,
    iceFreezeMs: 4000,          // ice freezes the butter in place
    iceCooldownMs: 5000,        // hazard rate limit: max one ice per 5s
    towelCooldownMs: 3000,      // hazard rate limit: max one paper towel per 3s
    waterCooldownMs: 3000,      // hazard rate limit: max one water drop per 3s
    wetPatchSeconds: 8,         // water patch slows the slide this long
    waterCoolAmount: 25,        // water drops cool the pan by this much
    panShrinkPerRound: 0.08,    // pan slide-area shrinks 8% per round (min below)
    minPanRadius: 250,          // smallest slide-area radius (px, pan-local)
    panRadiusStart: 330,        // slide-area radius on round 1 (px, pan-local)
    tickMs: 50                  // physics tick
  };

  // ------------------------------------------------------------ state
  var state = {
    round: 1,
    wins: 0,
    losses: 0,
    butter: SETTINGS.butterStart,
    temp: 20,
    timeLeft: SETTINGS.roundSeconds,
    corners: [],                // {progress, coated}
    butterPos: { x: 0, y: 0 },  // px relative to pan centre
    butterVel: { x: 0, y: 0 },
    tilt: { x: 0, y: 0 },       // streamer tilt (drag / keys)
    likeTilt: { x: 0, y: 0 },   // decaying like impulse
    crowdDir: { x: 0, y: 1 },   // crowd-favourite direction (from comment votes)
    dirVotes: { up: 0, down: 0, left: 0, right: 0 },
    frozenUntil: 0,
    wetPatches: [],             // {x, y, until}
    status: 'playing',          // 'playing' | 'won' | 'lost'
    statusUntil: 0,
    statusReason: '',
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    lastEventAt: Date.now(),
    lastIceAt: 0,
    lastTowelAt: 0,
    lastWaterAt: 0,
    lastGifter: null,
    panRadius: SETTINGS.panRadiusStart,
    squelchAt: 0
  };
  for (var c = 0; c < SETTINGS.cornerCount; c++) state.corners.push({ progress: 0, coated: false });

  var feed = TikLive.feed(4);
  var butterBar = TikLive.progressBar('🧈 BUTTER');
  var tempBar = TikLive.progressBar('🌡️ PAN TEMPERATURE');

  var panEl = document.getElementById('bs-pan');
  var ringEl = document.getElementById('bs-ring');
  var butterEl = document.getElementById('bs-butter');
  var freezeBadgeEl = document.getElementById('bs-freeze-badge');
  var wetEl = document.getElementById('bs-wet');
  var tagsEl = document.getElementById('bs-tags');
  var statusEl = document.getElementById('bs-status');
  var tickerEl = document.getElementById('bs-ticker');
  var timerEl = document.getElementById('bs-timer');
  var roundEl = document.getElementById('bs-round');
  var winsEl = document.getElementById('bs-wins');
  var lossesEl = document.getElementById('bs-losses');
  var overlayEl = document.getElementById('bs-overlay');
  var cornerIconEls = Array.prototype.slice.call(document.querySelectorAll('.bs-corner-icon'));
  var cornerZoneEls = Array.prototype.slice.call(document.querySelectorAll('.bs-corner-zone'));
  document.getElementById('bs-feed').appendChild(feed.root);
  document.getElementById('bs-butter-bar').appendChild(butterBar.root);
  document.getElementById('bs-temp-bar').appendChild(tempBar.root);

  var PAN_CENTRE = 380;         // pan div is 760x760
  var BUTTER_HALF = 45;         // butter div is 90x90
  var CORNER_DIRS = [
    { x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: 1, y: 1 }
  ];

  // ------------------------------------------------------------ helpers
  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function vecLen(v) { return Math.sqrt(v.x * v.x + v.y * v.y); }
  function cornerPos(i) {
    var d = CORNER_DIRS[i % CORNER_DIRS.length];
    var dist = state.panRadius * 0.72;
    return { x: d.x * dist / Math.SQRT2, y: d.y * dist / Math.SQRT2 };
  }
  function nearestUncoatedCorner() {
    var best = -1, bestD = Infinity;
    for (var i = 0; i < state.corners.length; i++) {
      if (state.corners[i].coated) continue;
      var p = cornerPos(i);
      var d = Math.hypot(state.butterPos.x - p.x, state.butterPos.y - p.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  function dirToward(p) {
    var len = Math.hypot(p.x - state.butterPos.x, p.y - state.butterPos.y) || 1;
    return { x: (p.x - state.butterPos.x) / len, y: (p.y - state.butterPos.y) / len };
  }
  function showTag(emoji, name, label) {
    var tag = TikLive.el('div', 'bs-tag', emoji + ' ' + TikLive.escapeHtml(name) + ' — ' + TikLive.escapeHtml(label));
    tagsEl.appendChild(tag);
    while (tagsEl.children.length > 4) tagsEl.removeChild(tagsEl.firstChild);
    setTimeout(function () { if (tag.parentNode) tag.parentNode.removeChild(tag); }, 4000);
  }
  function setTicker(emoji, name, label) {
    state.lastGifter = { name: name, label: label };
    tickerEl.textContent = '🎁 Last gift: ' + emoji + ' ' + name + ' — ' + label;
  }
  function markEvent() { state.lastEventAt = Date.now(); }

  // ------------------------------------------------------------ rendering
  function render() {
    // Butter position + size (shrinks as it melts) + freeze state.
    var scale = 0.55 + 0.45 * Math.max(0, state.butter / 100);
    butterEl.style.transform = 'translate(' +
      (PAN_CENTRE + state.butterPos.x - BUTTER_HALF) + 'px,' +
      (PAN_CENTRE + state.butterPos.y - BUTTER_HALF) + 'px) scale(' + scale.toFixed(2) + ')';
    butterEl.classList.toggle('frozen', Date.now() < state.frozenUntil);
    freezeBadgeEl.style.display = Date.now() < state.frozenUntil ? 'block' : 'none';
    // Corners: position by current pan radius, gold fill by progress.
    for (var i = 0; i < cornerZoneEls.length; i++) {
      var p = cornerPos(i);
      var zone = cornerZoneEls[i];
      zone.style.left = (PAN_CENTRE + p.x - 100) + 'px';
      zone.style.top = (PAN_CENTRE + p.y - 100) + 'px';
      zone.classList.toggle('coated', state.corners[i].coated);
      zone.style.setProperty('--fill', state.corners[i].progress.toFixed(2));
      cornerIconEls[i].classList.toggle('lit', state.corners[i].coated);
    }
    // Slide-area ring shows the usable pan for this round.
    var ringSize = state.panRadius * 2;
    ringEl.style.width = ringSize + 'px';
    ringEl.style.height = ringSize + 'px';
    ringEl.style.left = (PAN_CENTRE - state.panRadius) + 'px';
    ringEl.style.top = (PAN_CENTRE - state.panRadius) + 'px';
    // Wet patches.
    var now = Date.now();
    state.wetPatches = state.wetPatches.filter(function (w) { return w.until > now; });
    wetEl.innerHTML = state.wetPatches.map(function (w) {
      return '<div class="bs-wet-patch" style="left:' + (PAN_CENTRE + w.x - 70) + 'px;top:' +
        (PAN_CENTRE + w.y - 70) + 'px;"></div>';
    }).join('');
    // HUD.
    timerEl.textContent = '⏱ ' + fmtTime(state.timeLeft);
    timerEl.classList.toggle('urgent', state.timeLeft <= 10 && state.status === 'playing');
    roundEl.textContent = 'ROUND ' + state.round;
    winsEl.textContent = '🏆 ' + state.wins + ' pan' + (state.wins === 1 ? '' : 's') + ' coated';
    lossesEl.textContent = '💧 ' + state.losses + ' pan' + (state.losses === 1 ? '' : 's') + ' lost';
    butterBar.set(state.butter, 100);
    butterBar.setLabel('🧈 BUTTER' + (Date.now() < state.frozenUntil ? ' — FROZEN ❄️' : ''));
    tempBar.set(state.temp, 100);
    tempBar.setLabel('🌡️ PAN TEMPERATURE' + (state.temp >= 80 ? ' — TOO HOT!' : ''));
    tempBar.setValueText(Math.round(state.temp) + '° / 100°');
  }

  // ------------------------------------------------------------ round flow
  function resetPan() {
    state.butter = SETTINGS.butterStart;
    state.temp = 20;
    state.timeLeft = SETTINGS.roundSeconds;
    state.corners = [];
    for (var i = 0; i < SETTINGS.cornerCount; i++) state.corners.push({ progress: 0, coated: false });
    state.butterPos = { x: 0, y: 0 };
    state.butterVel = { x: 0, y: 0 };
    state.tilt = { x: 0, y: 0 };
    state.likeTilt = { x: 0, y: 0 };
    state.frozenUntil = 0;
    state.wetPatches = [];
    state.status = 'playing';
    state.statusReason = '';
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Fresh pan! Tilt it and coat all ' + SETTINGS.cornerCount + ' corners.';
    render();
  }
  function winPan() {
    state.status = 'won';
    state.statusUntil = Date.now() + 3500;
    state.wins++;
    document.getElementById('bs-overlay-emoji').textContent = '🎉';
    document.getElementById('bs-overlay-title').textContent = 'PAN COATED!';
    document.getElementById('bs-overlay-sub').textContent =
      'All ' + SETTINGS.cornerCount + ' corners golden — round ' + state.round + ' done! Next pan is smaller and melts faster.';
    overlayEl.classList.remove('hidden');
    statusEl.textContent = '🎉 All corners coated! Next pan coming up…';
    feed.push({ viewer: null, text: '🎉 PAN COATED! Round ' + state.round + ' complete — the next pan melts faster!' });
    TikLive.audio.fanfare();
    render();
  }
  function losePan(reason) {
    state.status = 'lost';
    state.statusUntil = Date.now() + 3500;
    state.statusReason = reason;
    state.losses++;
    document.getElementById('bs-overlay-emoji').textContent = '💧';
    document.getElementById('bs-overlay-title').textContent = 'PAN LOST!';
    document.getElementById('bs-overlay-sub').textContent = reason + ' Fresh pan coming up — same round.';
    overlayEl.classList.remove('hidden');
    statusEl.textContent = '💧 ' + reason + ' Fresh pan coming up…';
    feed.push({ viewer: null, text: '💧 Pan lost: ' + reason });
    TikLive.audio.sad();
    render();
  }
  function nextRound() {
    state.round++;
    state.panRadius = Math.max(SETTINGS.minPanRadius,
      SETTINGS.panRadiusStart * Math.pow(1 - SETTINGS.panShrinkPerRound, state.round - 1));
    resetPan();
  }

  // ------------------------------------------------------------ gifts
  function giftButterPat(ev, amount) {
    state.butter = Math.min(100, state.butter + amount);
    feed.push({ viewer: ev.viewer, text: '🧈 sent a butter pat (+' + amount + ' butter)!' });
    showTag('🧈', ev.viewer.name, 'butter pat +' + amount);
    setTicker('🧈', ev.viewer.name, 'butter pat');
    TikLive.audio.pop();
  }
  function giftWater(ev) {
    var now = Date.now();
    if (now - state.lastWaterAt < SETTINGS.waterCooldownMs) {
      feed.push({ viewer: ev.viewer, text: '💧 water drops fizzled — hazard limit, try again in a moment!' });
      return;
    }
    state.lastWaterAt = now;
    state.temp = Math.max(15, state.temp - SETTINGS.waterCoolAmount);
    state.wetPatches.push({ x: state.butterPos.x, y: state.butterPos.y, until: now + SETTINGS.wetPatchSeconds * 1000 });
    feed.push({ viewer: ev.viewer, text: '💧 splashed water drops — the pan cools and the butter drags!' });
    showTag('💧', ev.viewer.name, 'water drops');
    setTicker('💧', ev.viewer.name, 'water drops');
    TikLive.audio.beep(300, 200);
  }
  function giftSpatula(ev) {
    var idx = nearestUncoatedCorner();
    if (idx === -1) {
      feed.push({ viewer: ev.viewer, text: '🥄 spatula ready — but every corner is already coated!' });
      return;
    }
    var d = dirToward(cornerPos(idx));
    state.butterVel.x += d.x * 520;
    state.butterVel.y += d.y * 520;
    feed.push({ viewer: ev.viewer, text: '🥄 sent a spatula — the butter gets nudged toward an uncoated corner!' });
    showTag('🥄', ev.viewer.name, 'spatula nudge');
    setTicker('🥄', ev.viewer.name, 'spatula nudge');
    TikLive.audio.beep(520, 120);
  }
  function giftTowel(ev) {
    var now = Date.now();
    if (now - state.lastTowelAt < SETTINGS.towelCooldownMs) {
      feed.push({ viewer: ev.viewer, text: '🧻 paper towel missed — hazard limit, try again in a moment!' });
      return;
    }
    state.lastTowelAt = now;
    var coatedIdx = -1;
    for (var i = state.corners.length - 1; i >= 0; i--) {
      if (state.corners[i].coated) { coatedIdx = i; break; }
    }
    if (coatedIdx === -1) {
      feed.push({ viewer: ev.viewer, text: '🧻 paper towel wiped the pan — but no corner was coated yet!' });
    } else {
      state.corners[coatedIdx].coated = false;
      state.corners[coatedIdx].progress = 0;
      feed.push({ viewer: ev.viewer, text: '🧻 paper towel wiped a corner clean — it needs coating again!' });
    }
    showTag('🧻', ev.viewer.name, 'paper towel');
    setTicker('🧻', ev.viewer.name, 'paper towel');
    TikLive.audio.beep(240, 200);
  }
  function giftIce(ev) {
    var now = Date.now();
    if (now - state.lastIceAt < SETTINGS.iceCooldownMs) {
      feed.push({ viewer: ev.viewer, text: '🧊 ice cubes bounced off — hazard limit, one ice per ' + (SETTINGS.iceCooldownMs / 1000) + 's!' });
      return;
    }
    state.lastIceAt = now;
    state.frozenUntil = now + SETTINGS.iceFreezeMs;
    state.butterVel = { x: 0, y: 0 };
    feed.push({ viewer: ev.viewer, text: '🧊 dropped ice cubes — the butter is FROZEN for ' + (SETTINGS.iceFreezeMs / 1000) + 's!' });
    showTag('🧊', ev.viewer.name, 'ice cubes');
    setTicker('🧊', ev.viewer.name, 'ice cubes');
    TikLive.audio.beep(180, 120);
    TikLive.audio.beep(420, 160);
  }
  function handleGift(ev) {
    state.totalGifts++;
    markEvent();
    if (ev.tier === 'small') {
      if (SETTINGS.smallTierIsHelp) giftButterPat(ev, SETTINGS.butterPatAmount);
      else giftWater(ev);
    } else if (ev.tier === 'medium') {
      if (SETTINGS.midTierIsHelp) giftSpatula(ev);
      else giftTowel(ev);
    } else {
      if (SETTINGS.largeTierItem === 'butter') giftButterPat(ev, SETTINGS.largeButterAmount);
      else giftIce(ev);
    }
    render();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    // Likes batch into tilt votes toward the most-liked (crowd-favourite) direction.
    var mag = Math.min(1, batch / 10) * SETTINGS.likeTiltStrength;
    state.likeTilt.x += state.crowdDir.x * mag;
    state.likeTilt.y += state.crowdDir.y * mag;
    var l = vecLen(state.likeTilt);
    if (l > 1.2) { state.likeTilt.x *= 1.2 / l; state.likeTilt.y *= 1.2 / l; }
    feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — the pan tilts with the crowd!' });
    markEvent();
  });
  var queueFx = TikLive.createQueue({ minGapMs: 200 });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    markEvent();
    var text = (ev.text || '').toLowerCase();
    var dir = null;
    if (/\b(left|west)\b/.test(text)) dir = 'left';
    else if (/\b(right|east)\b/.test(text)) dir = 'right';
    else if (/\b(up|north)\b/.test(text)) dir = 'up';
    else if (/\b(down|south)\b/.test(text)) dir = 'down';
    if (dir) {
      state.dirVotes[dir]++;
      var best = 'down', bestVotes = -1;
      ['up', 'down', 'left', 'right'].forEach(function (d) {
        if (state.dirVotes[d] > bestVotes) { bestVotes = state.dirVotes[d]; best = d; }
      });
      state.crowdDir = {
        up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
        left: { x: -1, y: 0 }, right: { x: 1, y: 0 }
      }[best];
      feed.push({ viewer: ev.viewer, text: '💬 voted tilt ' + dir.toUpperCase() + ' — crowd favourite is now ' + best.toUpperCase() + '!' });
    } else {
      feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    queueFx.push({ run: function () { handleGift(ev); } });
  });
  TikLive.on('follow', function (ev) {
    markEvent();
    state.butter = Math.min(100, state.butter + SETTINGS.followTopUp);
    feed.push({ viewer: ev.viewer, text: '➕ followed — a small butter top-up (+' + SETTINGS.followTopUp + ')!' });
    showTag('➕', ev.viewer.name, 'follow top-up');
    TikLive.audio.pop();
    render();
  });
  TikLive.on('share', function (ev) {
    markEvent();
    var idx = nearestUncoatedCorner();
    if (idx !== -1) {
      var d = dirToward(cornerPos(idx));
      state.butterVel.x += d.x * 260;
      state.butterVel.y += d.y * 260;
    }
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — a little nudge toward an uncoated corner!' });
    render();
  });
  TikLive.on('join', function (ev) {
    markEvent();
    feed.push({ viewer: ev.viewer, text: 'joined the kitchen — comment a direction to vote the tilt!' });
  });

  // ------------------------------------------------------------ streamer tilt (drag + keys)
  var dragging = false;
  function tiltFromPointer(e) {
    var r = panEl.getBoundingClientRect();
    var dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    var dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    var len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    state.tilt = { x: dx, y: dy };
  }
  panEl.addEventListener('pointerdown', function (e) { dragging = true; tiltFromPointer(e); });
  window.addEventListener('pointermove', function (e) { if (dragging) tiltFromPointer(e); });
  window.addEventListener('pointerup', function () { dragging = false; state.tilt = { x: 0, y: 0 }; });
  var keys = {};
  window.addEventListener('keydown', function (e) {
    keys[e.key] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(e.key) !== -1) e.preventDefault();
    updateKeyTilt();
  });
  window.addEventListener('keyup', function (e) { keys[e.key] = false; updateKeyTilt(); });
  function updateKeyTilt() {
    var x = 0, y = 0;
    if (keys.ArrowLeft || keys.a) x -= 1;
    if (keys.ArrowRight || keys.d) x += 1;
    if (keys.ArrowUp || keys.w) y -= 1;
    if (keys.ArrowDown || keys.s) y += 1;
    if (x !== 0 || y !== 0) state.tilt = { x: x, y: y };
    else if (!dragging) state.tilt = { x: 0, y: 0 };
  }

  // ------------------------------------------------------------ physics loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses timer + melt
    var dt = SETTINGS.tickMs / 1000;
    var now = Date.now();
    if (state.status !== 'playing') {
      if (now >= state.statusUntil) {
        if (state.status === 'won') nextRound();
        else resetPan();
      }
      render();
      return;
    }
    // Timer.
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      render();
      losePan('Time ran out with corners still uncoated.');
      return;
    }
    var frozen = now < state.frozenUntil;
    // Melt (paused while frozen).
    if (!frozen) {
      var melt = SETTINGS.meltRatePerSec + SETTINGS.meltRatePerRound * (state.round - 1);
      if (state.temp > 70) melt *= SETTINGS.hotMeltMultiplier;
      state.butter -= melt * dt;
      if (state.butter <= 0) {
        state.butter = 0;
        render();
        losePan('The butter melted away entirely.');
        return;
      }
    }
    // Temperature.
    var tiltMag = vecLen(state.tilt) + vecLen(state.likeTilt);
    state.temp += (SETTINGS.tempRiseBase + Math.min(1, tiltMag) * SETTINGS.tempRiseTilt) * dt;
    if (state.temp >= SETTINGS.burnTemp) {
      state.temp = SETTINGS.burnTemp;
      render();
      losePan('The pan overheated and the butter burned.');
      return;
    }
    // Tilt: streamer + likes + empty-room auto-tilt.
    var tx = state.tilt.x + state.likeTilt.x;
    var ty = state.tilt.y + state.likeTilt.y;
    if (SETTINGS.autoTilt && now - state.lastEventAt > SETTINGS.autoTiltIdleMs &&
        vecLen(state.tilt) === 0 && vecLen(state.likeTilt) < 0.05) {
      var idx = nearestUncoatedCorner();
      if (idx !== -1) {
        var d = dirToward(cornerPos(idx));
        tx += d.x * SETTINGS.autoTiltStrength;
        ty += d.y * SETTINGS.autoTiltStrength;
      }
    }
    var tLen = Math.hypot(tx, ty);
    if (tLen > 1.2) { tx *= 1.2 / tLen; ty *= 1.2 / tLen; }
    // Like tilt decays.
    var decay = Math.max(0, 1 - SETTINGS.likeTiltDecayPerSec * dt);
    state.likeTilt.x *= decay;
    state.likeTilt.y *= decay;
    // Slide physics.
    if (!frozen) {
      var accel = 1400;
      state.butterVel.x += tx * accel * dt;
      state.butterVel.y += ty * accel * dt;
      var inWet = false;
      for (var w = 0; w < state.wetPatches.length; w++) {
        if (Math.hypot(state.butterPos.x - state.wetPatches[w].x, state.butterPos.y - state.wetPatches[w].y) < 130) { inWet = true; break; }
      }
      var damping = inWet ? 4.5 : 2.0;
      var damp = Math.max(0, 1 - damping * dt);
      state.butterVel.x *= damp;
      state.butterVel.y *= damp;
      state.butterPos.x += state.butterVel.x * dt;
      state.butterPos.y += state.butterVel.y * dt;
      var dist = Math.hypot(state.butterPos.x, state.butterPos.y);
      var maxDist = state.panRadius - BUTTER_HALF;
      if (dist > maxDist) {
        state.butterPos.x *= maxDist / dist;
        state.butterPos.y *= maxDist / dist;
        state.butterVel.x *= -0.35;
        state.butterVel.y *= -0.35;
      }
      var speed = vecLen(state.butterVel);
      if (speed > 260 && now - state.squelchAt > 900) {
        state.squelchAt = now;
        TikLive.audio.beep(220, 90);
      }
    }
    // Coating: butter touching a corner coats it.
    for (var i = 0; i < state.corners.length; i++) {
      if (state.corners[i].coated) continue;
      var p = cornerPos(i);
      if (Math.hypot(state.butterPos.x - p.x, state.butterPos.y - p.y) < 120) {
        state.corners[i].progress += SETTINGS.coatRatePerSec * dt * (0.5 + 0.5 * (state.butter / 100));
        if (state.corners[i].progress >= 1) {
          state.corners[i].progress = 1;
          state.corners[i].coated = true;
          var names = ['NW', 'NE', 'SW', 'SE'];
          feed.push({ viewer: null, text: '✨ Corner ' + names[i] + ' coated in gold!' });
          TikLive.audio.beep(880, 150);
          var coated = state.corners.filter(function (k) { return k.coated; }).length;
          if (coated >= SETTINGS.cornerCount) {
            render();
            winPan();
            return;
          }
        }
      }
    }
    render();
  }, SETTINGS.tickMs);

  // ------------------------------------------------------------ boot
  render();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'tilt left!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 40 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'tilt up, go go go' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        round: state.round,
        wins: state.wins,
        losses: state.losses,
        status: state.status,
        statusReason: state.statusReason,
        cornersCoated: state.corners.filter(function (k) { return k.coated; }).length,
        cornerCount: SETTINGS.cornerCount,
        cornerProgress: state.corners.map(function (k) { return Math.round(k.progress * 100) / 100; }),
        butter: Math.round(state.butter * 10) / 10,
        temp: Math.round(state.temp * 10) / 10,
        timeLeft: Math.round(state.timeLeft * 10) / 10,
        frozen: Date.now() < state.frozenUntil,
        wetPatches: state.wetPatches.length,
        panRadius: Math.round(state.panRadius),
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments,
        lastGifter: state.lastGifter
      };
    },
    reset: function () {
      state.round = 1;
      state.wins = 0;
      state.losses = 0;
      state.panRadius = SETTINGS.panRadiusStart;
      state.dirVotes = { up: 0, down: 0, left: 0, right: 0 };
      state.crowdDir = { x: 0, y: 1 };
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.lastGifter = null;
      state.lastIceAt = 0;
      state.lastTowelAt = 0;
      state.lastWaterAt = 0;
      state.lastEventAt = Date.now();
      tickerEl.textContent = '🎁 Last gift: —';
      resetPan();
    }
  });
})();
