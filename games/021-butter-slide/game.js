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

  // ------------------------------------------------------------ ART LAYER
  // Presentation only: canvas kitchen + characters behind the DOM.
  // Reads state; never writes it. DOM pan stays the drag target.
  (function art() {
    var canvas = document.getElementById('bs-canvas');
    var stage = document.getElementById('stage');
    if (!canvas || !stage) return;
    var ctx = canvas.getContext('2d');
    var W = 1080, H = 1920;
    var parts = [], floats = [], trail = [];
    var prev = { coated: 0, gifts: 0, likes: 0, status: 'playing', frozen: false };
    var cheerUntil = 0, start = performance.now();

    function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
    function ell(x, y, rx, ry, fill, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
    function line(x1, y1, x2, y2, col, w) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke(); }
    function grad(x, y, r, stops) { var g = ctx.createRadialGradient(x, y, 4, x, y, r); stops.forEach(function (s) { g.addColorStop(s[0], s[1]); }); return g; }
    function burst(x, y, n, cols, spd, grav, shape) {
      for (var i = 0; i < n; i++) { var a = Math.random() * 6.283, s = spd * (0.35 + Math.random());
        parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.55, life: 1, decay: 0.011 + Math.random() * 0.014, r: 5 + Math.random() * 9, col: cols[i % cols.length], grav: grav, shape: shape || 'c', rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3 }); }
    }
    function heart(x, y, s, col, a) { ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = a; ctx.beginPath(); ctx.moveTo(0, 10); ctx.bezierCurveTo(-16, -4, -8, -18, 0, -8); ctx.bezierCurveTo(8, -18, 16, -4, 0, 10); ctx.fillStyle = col; ctx.fill(); ctx.restore(); ctx.globalAlpha = 1; }
    function star(x, y, r, col, a, rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.globalAlpha = a; ctx.beginPath(); for (var i = 0; i < 8; i++) { var rad = i % 2 ? r * 0.42 : r, an = i * Math.PI / 4; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(an) * rad, Math.sin(an) * rad); } ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.restore(); ctx.globalAlpha = 1; }
    function eyes(x, y, dx, r, lookX, lookY, blink, happy) {
      [-1, 1].forEach(function (s) {
        if (happy) { ctx.beginPath(); ctx.arc(x + s * dx, y + 3, r * 1.15, Math.PI * 1.08, Math.PI * 1.92); ctx.strokeStyle = '#40260f'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke(); }
        else if (blink) line(x + s * dx - r, y, x + s * dx + r, y, '#40260f', 5);
        else { circ(x + s * dx, y, r + 3.5, '#fff'); circ(x + s * dx + lookX * r * 0.45, y + lookY * r * 0.45, r * 0.62, '#33200e'); circ(x + s * dx + lookX * r * 0.45 + 2.5, y + lookY * r * 0.45 - 2.5, r * 0.24, '#fff'); }
      });
    }
    function blush(x, y, dx, r) { ell(x - dx, y, r, r * 0.55, 'rgba(244,114,90,.5)'); ell(x + dx, y, r, r * 0.55, 'rgba(244,114,90,.5)'); }

    function drawKitchen(t, pan) {
      var g = ctx.createLinearGradient(0, 0, 0, 1180);
      g.addColorStop(0, '#ffe9c4'); g.addColorStop(0.45, '#ffd9a3'); g.addColorStop(1, '#f4b978');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 1180);
      // wall tiles
      ctx.strokeStyle = 'rgba(190,120,60,.16)'; ctx.lineWidth = 3;
      for (var x = 0; x <= W; x += 90) line(x, 0, x, 1120, 'rgba(190,120,60,.13)', 3);
      for (var y = 45; y < 1120; y += 90) line(0, y, W, y, 'rgba(190,120,60,.13)', 3);
      // window top-right with sun face + curtains
      ctx.save(); rr(806, 26, 248, 262, 26); ctx.clip();
      var wg = ctx.createLinearGradient(0, 26, 0, 288); wg.addColorStop(0, '#aee7ff'); wg.addColorStop(1, '#e8fbff');
      ctx.fillStyle = wg; ctx.fillRect(806, 26, 248, 262);
      circ(972, 104, 52, grad(972, 104, 70, [[0, '#fff3a6'], [1, '#ffb703']]));
      eyes(972, 98, 17, 6, 0, 0, false, true);
      ctx.beginPath(); ctx.arc(972, 112, 17, 0.15 * Math.PI, 0.85 * Math.PI); ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      blush(972, 116, 32, 10);
      ell(872, 196, 52, 22, 'rgba(255,255,255,.92)'); ell(906, 182, 38, 20, 'rgba(255,255,255,.92)');
      ell(986, 238, 58, 20, 'rgba(255,255,255,.85)');
      ctx.fillStyle = '#7ec850'; ctx.beginPath(); ctx.moveTo(806, 288); ctx.quadraticCurveTo(900, 224, 968, 262); ctx.quadraticCurveTo(1020, 238, 1054, 262); ctx.lineTo(1054, 288); ctx.closePath(); ctx.fill();
      ctx.restore();
      rr(806, 26, 248, 262, 26); ctx.strokeStyle = '#9a5a2e'; ctx.lineWidth = 12; ctx.stroke();
      line(930, 26, 930, 288, '#9a5a2e', 8); line(806, 157, 1054, 157, '#9a5a2e', 8);
      // curtains
      [[806, 1], [1054, -1]].forEach(function (c) {
        ctx.beginPath(); ctx.moveTo(c[0], 20);
        for (var i = 0; i <= 4; i++) ctx.quadraticCurveTo(c[0] + c[1] * (i % 2 ? 44 : 18), 70 + i * 52, c[0] + c[1] * 30, 96 + i * 52);
        ctx.lineTo(c[0], 300); ctx.closePath(); ctx.fillStyle = '#e4572e'; ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        for (var j = 0; j < 5; j++) circ(c[0] + c[1] * 20, 62 + j * 52, 6, 'rgba(255,255,255,.4)');
      });
      rr(790, 8, 280, 20, 10); ctx.fillStyle = '#7c4322'; ctx.fill();
      // shelf top-left with jars
      rr(18, 196, 286, 18, 8); ctx.fillStyle = '#9a5a2e'; ctx.fill();
      line(52, 214, 52, 244, '#7c4322', 9); line(268, 214, 268, 244, '#7c4322', 9);
      var jars = [[58, '#e4572e', 'jam'], [128, '#f4b942', 'honey'], [198, '#7ec850', 'herbs'], [262, '#e88bb0', 'sugar']];
      jars.forEach(function (j, i) {
        var bob = Math.sin(t * 1.6 + i * 1.7) * 2;
        rr(j[0] - 27, 128 + bob, 54, 68, 12); ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill();
        rr(j[0] - 22, 146 + bob, 44, 45, 9); ctx.fillStyle = j[1]; ctx.fill();
        rr(j[0] - 29, 116 + bob, 58, 17, 7); ctx.fillStyle = '#7c4322'; ctx.fill();
        rr(j[0] - 17, 158 + bob, 34, 20, 5); ctx.fillStyle = '#fff8e7'; ctx.fill();
        circ(j[0], 168 + bob, 5, j[1]);
      });
      // hanging utensils left
      line(24, 300, 24, 560, '#8a5a34', 6);
      [['spoon', 356], ['whisk', 452], ['ladle', 540]].forEach(function (u, i) {
        var sway = Math.sin(t * 1.3 + i * 2.1) * 5;
        ctx.save(); ctx.translate(24 + sway, u[1]); ctx.rotate(sway * 0.006);
        line(0, -52, 0, 8, '#6b7280', 8);
        if (u[0] === 'whisk') { for (var k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(0, 6); ctx.quadraticCurveTo(k * 13, 44, k * 5, 76); ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 4; ctx.stroke(); } }
        else ell(0, 34, u[0] === 'ladle' ? 27 : 20, 30, grad(-6, 24, 44, [[0, '#f3f4f6'], [1, '#9ca3af']]));
        ctx.restore();
      });
      // string lights
      ctx.beginPath(); ctx.moveTo(-10, 6);
      for (var s2 = 0; s2 < 6; s2++) ctx.quadraticCurveTo(90 + s2 * 180, 64, 180 + s2 * 180, 6);
      ctx.strokeStyle = 'rgba(90,50,20,.55)'; ctx.lineWidth = 4; ctx.stroke();
      var bulbCols = ['#ffd166', '#ff8fab', '#8ecae6', '#95d5b2', '#ffb703', '#f497b6'];
      for (var b = 0; b < 18; b++) {
        var bx = 34 + b * 59, by = 30 + Math.sin(b * 1.05) * 15 + Math.sin(t * 2.4 + b) * 2;
        circ(bx, by, 15, 'rgba(255,210,110,.28)');
        circ(bx, by, 8, bulbCols[b % 6]);
        circ(bx - 2.5, by - 2.5, 2.6, '#fff');
      }
      // bunting above pan
      var buntCols = ['#e4572e', '#f4b942', '#2a9d8f', '#e88bb0', '#4361ee'];
      ctx.beginPath(); ctx.moveTo(120, 268); ctx.quadraticCurveTo(540, 330, 960, 268);
      ctx.strokeStyle = 'rgba(90,50,20,.5)'; ctx.lineWidth = 4; ctx.stroke();
      for (var f = 0; f < 11; f++) {
        var u2 = f / 10, fx = 140 + u2 * 800, fy = 272 + Math.sin(u2 * Math.PI) * 42 + Math.sin(t * 2 + f) * 2;
        ctx.beginPath(); ctx.moveTo(fx - 26, fy); ctx.lineTo(fx + 26, fy); ctx.lineTo(fx, fy + 48); ctx.closePath();
        ctx.fillStyle = buntCols[f % 5]; ctx.fill();
      }
      // counter + cabinets below
      var cg = ctx.createLinearGradient(0, 1086, 0, 1200);
      cg.addColorStop(0, '#b07a45'); cg.addColorStop(0.18, '#96622f'); cg.addColorStop(1, '#6f4423');
      ctx.fillStyle = cg; ctx.fillRect(0, 1086, W, 114);
      ctx.fillStyle = 'rgba(255,235,200,.5)'; ctx.fillRect(0, 1086, W, 8);
      for (var px = 30; px < W; px += 130) line(px, 1104, px + 70, 1104, 'rgba(70,40,15,.28)', 4);
      var bg = ctx.createLinearGradient(0, 1200, 0, H);
      bg.addColorStop(0, '#5d3a22'); bg.addColorStop(0.35, '#472b18'); bg.addColorStop(1, '#2e1a0e');
      ctx.fillStyle = bg; ctx.fillRect(0, 1200, W, H - 1200);
      for (var d = 0; d < 3; d++) {
        rr(36 + d * 352, 1240, 316, 620, 22); ctx.strokeStyle = 'rgba(255,205,150,.14)'; ctx.lineWidth = 5; ctx.stroke();
        circ(196 + d * 352, 1306, 11, 'rgba(255,205,150,.22)');
      }
      // stove top + knobs + flame under pan
      ell(pan.cx, pan.cy + pan.r * 0.94, pan.r * 1.06, pan.r * 0.30, '#26262c');
      ell(pan.cx, pan.cy + pan.r * 0.94, pan.r * 0.92, pan.r * 0.24, '#17171c');
      var heat = 0.35 + state.temp / 100;
      for (var fl = 0; fl < 26; fl++) {
        var fa = Math.PI * (0.08 + 0.84 * fl / 25);
        var fx2 = pan.cx + Math.cos(fa) * pan.r * 0.80;
        var fy2 = pan.cy + pan.r * 0.86 + Math.sin(fa) * pan.r * 0.16;
        var fh = (46 + Math.sin(t * 11 + fl * 2.4) * 16) * heat;
        ctx.beginPath(); ctx.moveTo(fx2 - 13, fy2);
        ctx.quadraticCurveTo(fx2, fy2 - fh * 1.7, fx2 + 13, fy2);
        ctx.quadraticCurveTo(fx2, fy2 + 8, fx2 - 13, fy2);
        ctx.fillStyle = fl % 2 ? 'rgba(255,140,40,.85)' : 'rgba(66,165,245,.85)'; ctx.fill();
        circ(fx2, fy2 - fh * 0.4, 5, 'rgba(255,230,160,.9)');
      }
      [-300, -100, 100, 300].forEach(function (off, i) {
        circ(pan.cx + off, 1152, 27, grad(pan.cx + off - 8, 1142, 40, [[0, '#5b5b66'], [1, '#232329']]));
        line(pan.cx + off, 1152, pan.cx + off + Math.cos(-2.2 + i * 0.5 + state.temp / 55) * 20, 1152 + Math.sin(-2.2 + i * 0.5 + state.temp / 55) * 20, '#ffd166', 6);
      });
      // counter props: eggs bowl right, plant left
      ell(968, 1082, 74, 20, 'rgba(0,0,0,.18)');
      ctx.beginPath(); ctx.arc(968, 1046, 66, 0.08 * Math.PI, 0.92 * Math.PI); ctx.closePath(); ctx.fillStyle = '#2a9d8f'; ctx.fill();
      ell(968, 1046, 66, 15, '#1f7a6e');
      [[938, 1032], [968, 1022], [998, 1032]].forEach(function (e) { ell(e[0], e[1], 21, 26, grad(e[0] - 6, e[1] - 8, 34, [[0, '#ffffff'], [1, '#e8dcc8']])); });
      rr(56, 1026, 62, 58, 8); ctx.fillStyle = '#c65d3a'; ctx.fill();
      rr(48, 1012, 78, 20, 8); ctx.fillStyle = '#a34a2c'; ctx.fill();
      for (var lf = 0; lf < 7; lf++) {
        var la = -Math.PI / 2 + (lf - 3) * 0.42 + Math.sin(t * 1.8 + lf) * 0.05;
        ell(87 + Math.cos(la) * 44, 1006 + Math.sin(la) * 44, 13, 30, lf % 2 ? '#3f9d4e' : '#57b95e', la + Math.PI / 2);
      }
    }

    function drawPan(t, pan) {
      var tiltX = state.tilt.x + state.likeTilt.x, tiltY = state.tilt.y + state.likeTilt.y;
      var ox = tiltX * 14, oy = tiltY * 10;
      // handle with mitt
      ctx.save(); ctx.translate(pan.cx + pan.r * 0.86, pan.cy + oy); ctx.rotate(0.10 + tiltY * 0.05);
      rr(0, -34, 215, 68, 34); ctx.fillStyle = grad(60, -20, 190, [[0, '#4b4b55'], [1, '#1d1d22']]); ctx.fill();
      rr(150, -52, 96, 104, 40); ctx.fillStyle = '#e4572e'; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var st = 0; st < 3; st++) ctx.fillRect(166 + st * 26, -52, 12, 104);
      ell(196, 0, 30, 44, 'rgba(0,0,0,.14)');
      ctx.restore();
      // pan body (tilt squash)
      ctx.save(); ctx.translate(pan.cx + ox, pan.cy + oy); ctx.scale(1, 1 - Math.abs(tiltY) * 0.045); ctx.rotate(tiltX * 0.035);
      circ(0, 16, pan.r, 'rgba(0,0,0,.35)');
      circ(0, 0, pan.r, grad(-pan.r * 0.35, -pan.r * 0.4, pan.r * 1.5, [[0, '#5a5a66'], [0.45, '#2c2c33'], [0.85, '#17171c'], [1, '#0d0d10']]));
      circ(0, 0, pan.r * 0.93, grad(-pan.r * 0.3, -pan.r * 0.35, pan.r * 1.3, [[0, '#45454f'], [0.6, '#232329'], [1, '#131317']]));
      ctx.beginPath(); ctx.arc(0, 0, pan.r * 0.93, Math.PI * 1.05, Math.PI * 1.62); ctx.strokeStyle = 'rgba(255,255,255,.34)'; ctx.lineWidth = 13; ctx.lineCap = 'round'; ctx.stroke();
      // brushed rings
      [0.78, 0.62, 0.46].forEach(function (fr) { ctx.beginPath(); ctx.arc(0, 0, pan.r * fr, 0, 6.283); ctx.strokeStyle = 'rgba(255,255,255,.055)'; ctx.lineWidth = 9; ctx.stroke(); });
      ell(-pan.r * 0.28, -pan.r * 0.34, pan.r * 0.52, pan.r * 0.3, 'rgba(255,255,255,.13)', -0.6);
      circ(0, 0, pan.r * 0.42, grad(0, 0, pan.r * 0.45, [[0, 'rgba(255,190,80,.16)'], [1, 'rgba(255,190,80,0)']]));
      for (var hb = 0; hb < 26; hb++) { var ha = hb * 2.399, hr = pan.r * (0.18 + ((hb * 53) % 68) / 100); ell(Math.cos(ha) * hr, Math.sin(ha) * hr, 7, 3, 'rgba(120,200,110,.4)', ha); }
      // rivets
      [-0.5, 0, 0.5].forEach(function (a) { circ(Math.cos(a) * pan.r * 0.9, Math.sin(a) * pan.r * 0.9, 10, grad(0, 0, 14, [[0, '#e5e7eb'], [1, '#6b7280']])); });
      // slide ring
      ctx.beginPath(); ctx.arc(0, 0, state.panRadius * pan.k, 0, 6.283);
      ctx.setLineDash([16, 13]); ctx.strokeStyle = 'rgba(255,209,102,.55)'; ctx.lineWidth = 5; ctx.stroke(); ctx.setLineDash([]);
      // wet patches
      state.wetPatches.forEach(function (w) {
        ell(w.x * pan.k, w.y * pan.k, 82 * pan.k, 62 * pan.k, 'rgba(56,189,248,.4)');
        ell(w.x * pan.k - 22, w.y * pan.k - 14, 30, 13, 'rgba(255,255,255,.45)');
      });
      // butter trail
      trail.forEach(function (p) { ell(p.x, p.y, p.r, p.r * 0.62, 'rgba(255,205,70,' + (p.a * 0.4) + ')'); });
      // corner pools
      var names = ['NW', 'NE', 'SW', 'SE'];
      for (var i = 0; i < state.corners.length; i++) {
        var cp = cornerPos(i), cx = cp.x * pan.k, cy = cp.y * pan.k, cr = 120 * pan.k;
        var prog = state.corners[i].progress, coated = state.corners[i].coated;
        if (prog > 0.01) {
          var pr = cr * (0.35 + 0.65 * prog);
          ell(cx, cy + 6, pr, pr * 0.9, 'rgba(190,110,0,.5)');
          circ(cx, cy, pr, grad(cx - pr * 0.3, cy - pr * 0.35, pr * 1.4, [[0, '#fff0a8'], [0.55, '#ffd60a'], [1, '#f0a202']]));
          ell(cx - pr * 0.34, cy - pr * 0.4, pr * 0.3, pr * 0.15, 'rgba(255,255,255,.65)', -0.5);
          for (var bb = 0; bb < 5; bb++) circ(cx + Math.sin(t * 3 + bb * 2.2 + i) * pr * 0.55, cy + Math.cos(t * 2.6 + bb * 1.7) * pr * 0.45, 4 + (bb % 3) * 2.4, 'rgba(255,255,255,.55)');
        }
        ctx.beginPath(); ctx.arc(cx, cy, cr, 0, 6.283);
        ctx.setLineDash(coated ? [] : [14, 11]);
        ctx.strokeStyle = coated ? '#ffe98a' : 'rgba(255,209,102,.8)'; ctx.lineWidth = coated ? 7 : 5; ctx.stroke(); ctx.setLineDash([]);
        if (coated) { star(cx + cr * 0.72, cy - cr * 0.78, 22 + Math.sin(t * 4 + i) * 4, '#ffe066', 0.95, t * 1.5 + i); }
        var lx2 = cx - Math.sign(cp.x) * cr * 0.35, ly2 = cy + Math.sign(cp.y) * cr * 0.92;
        rr(lx2 - 44, ly2 - 22, 88, 44, 22); ctx.fillStyle = coated ? '#ffd60a' : 'rgba(0,0,0,.6)'; ctx.fill();
        ctx.strokeStyle = coated ? '#fff3b0' : 'rgba(255,209,102,.7)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.fillStyle = coated ? '#5c3a00' : '#ffe8c2'; ctx.font = '900 27px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((coated ? '✓ ' : '') + names[i], lx2, ly2 + 1);
      }
      // sizzle bubbles on hot surface
      var nb = Math.round(4 + state.temp / 7);
      for (var s3 = 0; s3 < nb; s3++) {
        var sa = s3 * 2.399 + Math.sin(t * 0.7 + s3) * 0.2, sr = pan.r * (0.25 + ((s3 * 37) % 60) / 100);
        var pulse = 0.6 + 0.4 * Math.sin(t * 6 + s3 * 1.9);
        circ(Math.cos(sa) * sr, Math.sin(sa) * sr, (4 + (s3 % 4) * 2) * pulse, 'rgba(255,220,140,.5)');
      }
      ctx.restore();
      return { ox: ox, oy: oy };
    }

    function drawButter(t, pan, off) {
      var frozen = Date.now() < state.frozenUntil;
      var speed = Math.hypot(state.butterVel.x, state.butterVel.y);
      var bx = pan.cx + off.ox + state.butterPos.x * pan.k;
      var by = pan.cy + off.oy + state.butterPos.y * pan.k;
      var size = (0.55 + 0.45 * Math.max(0, state.butter / 100)) * pan.k;
      var w = 168 * size, h = 138 * size;
      var squash = 1 + Math.min(0.16, speed / 2600) * Math.sin(t * 16);
      var lean = Math.max(-0.4, Math.min(0.4, state.butterVel.x / 900));
      var shiver = frozen ? Math.sin(t * 42) * 3 : 0;
      // melt puddle
      ell(bx, by + h * 0.52, w * 0.78, h * 0.3, frozen ? 'rgba(125,211,252,.5)' : 'rgba(255,196,40,.55)');
      ell(bx - w * 0.3, by + h * 0.56, w * 0.3, h * 0.15, 'rgba(255,224,120,.6)');
      ctx.save(); ctx.translate(bx + shiver, by); ctx.rotate(lean); ctx.scale(2 - squash > 1.16 ? 1.16 : 2 - squash, squash);
      // little arms
      var wave = Math.sin(t * (frozen ? 2 : 7)) * (frozen ? 4 : 13);
      line(-w * 0.44, h * 0.08, -w * 0.72, h * 0.08 - 26 - wave, frozen ? '#7dd3fc' : '#f0a202', 15);
      line(w * 0.44, h * 0.08, w * 0.72, h * 0.08 - 26 + wave, frozen ? '#7dd3fc' : '#f0a202', 15);
      circ(-w * 0.74, h * 0.08 - 30 - wave, 14, frozen ? '#bae6fd' : '#ffd60a');
      circ(w * 0.74, h * 0.08 - 30 + wave, 14, frozen ? '#bae6fd' : '#ffd60a');
      // pat body: 3D-ish slab
      rr(-w / 2 + 12, -h / 2 + 20, w, h, 34); ctx.fillStyle = frozen ? '#38bdf8' : '#e8930c'; ctx.fill();
      rr(-w / 2, -h / 2, w, h, 34);
      ctx.fillStyle = frozen ? grad(-w * 0.25, -h * 0.3, w, [[0, '#f0faff'], [0.5, '#bae6fd'], [1, '#7dd3fc']])
                             : grad(-w * 0.25, -h * 0.3, w, [[0, '#fff7c2'], [0.45, '#ffe066'], [1, '#ffb703']]);
      ctx.fill();
      ctx.strokeStyle = frozen ? 'rgba(2,132,199,.55)' : 'rgba(180,110,0,.5)'; ctx.lineWidth = 4; ctx.stroke();
      ell(-w * 0.27, -h * 0.3, w * 0.2, h * 0.11, 'rgba(255,255,255,.8)', -0.45);
      // drip down the front
      if (!frozen && state.temp > 45) {
        var drip = (t * 0.35 + 0.4) % 1;
        ell(w * 0.3, -h * 0.1 + drip * h * 0.55, 9, 14, 'rgba(255,205,70,.9)');
      }
      // face
      var lookX = Math.max(-1, Math.min(1, state.butterVel.x / 420));
      var lookY = Math.max(-1, Math.min(1, state.butterVel.y / 420));
      var blink = (t % 3.4) > 3.24;
      var happy = Date.now() < cheerUntil || state.status === 'won';
      eyes(0, -h * 0.08, w * 0.19, 11 * size + 4, lookX, lookY, blink || frozen, happy);
      blush(0, h * 0.1, w * 0.33, 17 * size + 5);
      if (frozen) {
        ell(0, h * 0.2, 13, 9, '#0369a1');
        // ice shell facets
        ctx.beginPath(); ctx.moveTo(-w * 0.52, -h * 0.2); ctx.lineTo(-w * 0.2, -h * 0.62); ctx.lineTo(w * 0.28, -h * 0.58); ctx.lineTo(w * 0.54, -h * 0.05); ctx.lineTo(w * 0.4, h * 0.52); ctx.lineTo(-w * 0.38, h * 0.55); ctx.closePath();
        ctx.fillStyle = 'rgba(186,230,253,.38)'; ctx.fill(); ctx.strokeStyle = 'rgba(224,242,254,.9)'; ctx.lineWidth = 5; ctx.stroke();
        line(-w * 0.2, -h * 0.62, -w * 0.05, 0, 'rgba(255,255,255,.75)', 4);
        line(w * 0.28, -h * 0.58, w * 0.05, h * 0.2, 'rgba(255,255,255,.75)', 4);
        ctx.font = '44px system-ui'; ctx.textAlign = 'center'; ctx.fillText('❄', w * 0.42, -h * 0.5);
      } else if (speed > 430) {
        ell(0, h * 0.2, 15, 19, '#7c3f00'); ell(0, h * 0.27, 10, 8, '#e88bb0');
      } else if (state.temp > 78) {
        ctx.beginPath(); ctx.arc(0, h * 0.3, 16, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = '#7c3f00'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke();
        [-1, 1].forEach(function (s) { var dy = ((t * 0.8 + (s > 0 ? 0.5 : 0)) % 1) * 44; ell(s * w * 0.46, -h * 0.3 + dy, 7, 11, 'rgba(56,189,248,.9)'); });
      } else {
        ctx.beginPath(); ctx.arc(0, h * 0.1, 20, 0.12 * Math.PI, 0.88 * Math.PI); ctx.strokeStyle = '#7c3f00'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke();
      }
      // tiny chef hat on the butter
      ctx.save(); ctx.translate(-w * 0.18, -h * 0.52); ctx.rotate(-0.14 + Math.sin(t * 3) * 0.04);
      circ(-24, -16, 24, '#fff'); circ(4, -30, 30, '#fff'); circ(30, -14, 22, '#fff');
      rr(-38, -14, 82, 26, 9); ctx.fillStyle = '#f3f4f6'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
      ctx.restore();
      // steam
      if (!frozen && state.temp > 32) {
        var nSteam = Math.round(2 + state.temp / 22);
        for (var i = 0; i < nSteam; i++) {
          var ph = (t * 0.42 + i / nSteam) % 1;
          var sx = bx + Math.sin(ph * 9 + i * 2.4) * 30 + (i - nSteam / 2) * 26;
          var sy = by - h * 0.62 - ph * 170;
          ell(sx, sy, 15 + ph * 30, 11 + ph * 20, 'rgba(255,255,255,' + (0.34 * (1 - ph)) + ')');
        }
      }
      return { x: bx, y: by, speed: speed, frozen: frozen };
    }

    function drawFlames(t, pan) {
      var heat = 0.35 + state.temp / 100;
      ell(pan.cx, pan.cy + pan.r * 0.99, pan.r * 0.86, 30, 'rgba(255,140,40,.22)');
      for (var fl = 0; fl < 24; fl++) {
        var fa = Math.PI * (0.10 + 0.80 * fl / 23);
        var fx2 = pan.cx + Math.cos(fa) * pan.r * 0.88;
        var fy2 = pan.cy + pan.r * 0.90 + Math.sin(fa) * pan.r * 0.13;
        var fh = (52 + Math.sin(t * 11 + fl * 2.4) * 18) * heat;
        ctx.beginPath(); ctx.moveTo(fx2 - 15, fy2);
        ctx.quadraticCurveTo(fx2, fy2 - fh * 1.8, fx2 + 15, fy2);
        ctx.quadraticCurveTo(fx2, fy2 + 9, fx2 - 15, fy2);
        ctx.fillStyle = fl % 2 ? 'rgba(255,140,40,.88)' : 'rgba(66,165,245,.88)'; ctx.fill();
        circ(fx2, fy2 - fh * 0.45, 6, 'rgba(255,230,160,.95)');
      }
    }
    function drawChef(t, butter) {
      var cheer = Date.now() < cheerUntil || state.status === 'won';
      var worried = state.temp > 80 || state.status === 'lost';
      var jump = cheer ? Math.abs(Math.sin(t * 7)) * 30 : 0;
      var bob = Math.sin(t * 2.2) * 5;
      var x = 134, feet = 1168 - jump, hipY = feet - 168 + bob;
      ell(x, 1174, 92, 17, 'rgba(0,0,0,.25)');
      // legs + shoes
      line(x - 34, hipY, x - 44, feet - 16, '#374151', 34);
      line(x + 34, hipY, x + 48, feet - 16, '#374151', 34);
      ell(x - 52, feet - 8, 34, 15, '#1f2937'); ell(x + 58, feet - 8, 34, 15, '#1f2937');
      // body: coat + apron
      ctx.beginPath(); ctx.moveTo(x - 86, hipY + 26); ctx.quadraticCurveTo(x - 96, hipY - 150, x - 52, hipY - 196);
      ctx.lineTo(x + 52, hipY - 196); ctx.quadraticCurveTo(x + 96, hipY - 150, x + 86, hipY + 26);
      ctx.quadraticCurveTo(x, hipY + 52, x - 86, hipY + 26); ctx.closePath();
      ctx.fillStyle = grad(x - 40, hipY - 160, 240, [[0, '#ffffff'], [1, '#e5e0d5']]); ctx.fill();
      ctx.strokeStyle = 'rgba(120,90,60,.35)'; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 58, hipY - 120); ctx.lineTo(x + 58, hipY - 120); ctx.lineTo(x + 72, hipY + 34);
      ctx.quadraticCurveTo(x, hipY + 56, x - 72, hipY + 34); ctx.closePath();
      ctx.fillStyle = '#e4572e'; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      for (var dt2 = 0; dt2 < 3; dt2++) for (var dt3 = 0; dt3 < 2; dt3++) circ(x - 36 + dt2 * 36, hipY - 72 + dt3 * 52, 7, 'rgba(255,255,255,.85)');
      rr(x - 34, hipY - 34, 68, 44, 9); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 4; ctx.stroke();
      // neckerchief
      ctx.beginPath(); ctx.moveTo(x - 44, hipY - 198); ctx.lineTo(x + 44, hipY - 198); ctx.lineTo(x, hipY - 138); ctx.closePath();
      ctx.fillStyle = '#2a9d8f'; ctx.fill(); circ(x, hipY - 192, 14, '#1f7a6e');
      // arms: left waves/cheers, right holds spatula toward pan
      var shY = hipY - 176;
      var waveA = cheer ? Math.sin(t * 10) * 0.5 : Math.sin(t * 2.2) * 0.12;
      var lx = x - 104, ly = shY - (cheer ? 108 : 6) + Math.sin(t * 10) * (cheer ? 16 : 3);
      line(x - 72, shY, lx, ly, '#f5f0e6', 36); circ(lx, ly, 21, '#f2b98a');
      line(lx, ly, lx - 16 + waveA * 22, ly - 34, '#f2b98a', 13);
      var rx = x + 128, ry = shY + 42 + Math.sin(t * 3.1) * 7;
      line(x + 72, shY, rx, ry, '#f5f0e6', 36); circ(rx, ry, 21, '#f2b98a');
      ctx.save(); ctx.translate(rx, ry); ctx.rotate(-0.28 + Math.sin(t * 3.1) * 0.09);
      rr(-9, -96, 18, 96, 8); ctx.fillStyle = '#9a5a2e'; ctx.fill();
      rr(-38, -168, 76, 78, 14); ctx.fillStyle = grad(-20, -160, 110, [[0, '#f3f4f6'], [1, '#9ca3af']]); ctx.fill();
      ctx.fillStyle = 'rgba(70,70,80,.5)';
      [-20, 0, 20].forEach(function (sx) { rr(sx - 5, -152, 10, 46, 5); ctx.fill(); });
      ctx.restore();
      // head
      var hy = hipY - 262 + bob * 0.6;
      circ(x - 64, hy + 6, 17, '#f2b98a'); circ(x + 64, hy + 6, 17, '#f2b98a');
      circ(x, hy, 66, grad(x - 24, hy - 28, 120, [[0, '#ffd9b3'], [1, '#eda96f']]));
      // hair sides
      ell(x - 60, hy - 22, 17, 38, '#5b3a1e'); ell(x + 60, hy - 22, 17, 38, '#5b3a1e');
      // toque
      circ(x - 44, hy - 76, 40, '#fff'); circ(x, hy - 98, 50, '#fff'); circ(x + 44, hy - 76, 40, '#fff');
      rr(x - 62, hy - 72, 124, 42, 12); ctx.fillStyle = '#f8f6f0'; ctx.fill();
      ctx.strokeStyle = 'rgba(120,90,60,.3)'; ctx.lineWidth = 3; ctx.stroke();
      [-38, 0, 38].forEach(function (off) { line(x + off, hy - 66, x + off, hy - 38, 'rgba(160,130,100,.35)', 5); });
      circ(x, hy - 140, 13, '#ffd60a');
      // face: eyes track butter
      var lookX = Math.max(-1, Math.min(1, (butter.x - x) / 520));
      var lookY = Math.max(-1, Math.min(1, (butter.y - hy) / 520));
      var blink = (t % 3.9) > 3.74;
      // brows
      line(x - 42, hy - 26 + (worried ? -6 : 0), x - 14, hy - 30 + (worried ? 7 : 0), '#5b3a1e', 8);
      line(x + 42, hy - 26 + (worried ? -6 : 0), x + 14, hy - 30 + (worried ? 7 : 0), '#5b3a1e', 8);
      eyes(x, hy - 6, 27, 9, lookX, lookY, blink, cheer);
      ell(x, hy + 14, 11, 14, '#e89a5f');
      blush(x, hy + 22, 46, 15);
      // moustache + mouth
      ell(x - 24, hy + 34, 27, 12, '#5b3a1e', 0.35); ell(x + 24, hy + 34, 27, 12, '#5b3a1e', -0.35);
      if (cheer || butter.speed > 520) { ell(x, hy + 52, 17, 14, '#7c2d12'); ell(x, hy + 58, 11, 7, '#e88bb0'); }
      else if (worried) { ctx.beginPath(); ctx.arc(x, hy + 66, 15, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(x, hy + 40, 19, 0.15 * Math.PI, 0.85 * Math.PI); ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke(); }
      if (worried) { var dy = (t * 0.9 % 1) * 40; ell(x + 70, hy - 34 + dy, 8, 12, 'rgba(56,189,248,.95)'); }
    }

    function drawCat(t, butter) {
      var x = 952, y = 1096, wag = Math.sin(t * 3.4) * 16;
      ell(x, y + 8, 62, 13, 'rgba(0,0,0,.2)');
      ctx.beginPath(); ctx.moveTo(x + 44, y - 18); ctx.quadraticCurveTo(x + 104, y - 30 + wag, x + 96, y - 96 + wag);
      ctx.strokeStyle = '#e8873a'; ctx.lineWidth = 17; ctx.lineCap = 'round'; ctx.stroke();
      circ(x + 96, y - 98 + wag, 13, '#fff3e0');
      ell(x, y - 44, 52, 50, grad(x - 18, y - 80, 110, [[0, '#ffb26b'], [1, '#e8873a']]));
      ell(x, y - 26, 30, 32, '#fff3e0');
      [-30, 30].forEach(function (off) { ell(x + off, y + 2, 20, 11, '#fff3e0'); });
      var hy = y - 112 + Math.sin(t * 2) * 3;
      [[-36, -1], [36, 1]].forEach(function (e) {
        ctx.beginPath(); ctx.moveTo(x + e[0] - 20, hy - 22); ctx.lineTo(x + e[0] + e[1] * 4, hy - 66); ctx.lineTo(x + e[0] + 24, hy - 26); ctx.closePath();
        ctx.fillStyle = '#e8873a'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(x + e[0] - 9, hy - 28); ctx.lineTo(x + e[0] + e[1] * 3, hy - 52); ctx.lineTo(x + e[0] + 13, hy - 30); ctx.closePath();
        ctx.fillStyle = '#f6b8c8'; ctx.fill();
      });
      circ(x, hy, 46, grad(x - 16, hy - 20, 90, [[0, '#ffc38a'], [1, '#e8873a']]));
      [-22, 0, 22].forEach(function (off) { line(x + off, hy - 44, x + off, hy - 28, '#c96a24', 6); });
      var lookX = Math.max(-1, Math.min(1, (butter.x - x) / 480));
      eyes(x, hy - 4, 19, 7, lookX, 0.3, (t % 4.6) > 4.44, Date.now() < cheerUntil);
      ctx.beginPath(); ctx.moveTo(x - 7, hy + 10); ctx.lineTo(x + 7, hy + 10); ctx.lineTo(x, hy + 18); ctx.closePath(); ctx.fillStyle = '#e56b8c'; ctx.fill();
      ctx.beginPath(); ctx.arc(x - 8, hy + 18, 8, 0, Math.PI); ctx.arc(x + 8, hy + 18, 8, 0, Math.PI);
      ctx.strokeStyle = '#8a4a16'; ctx.lineWidth = 4; ctx.stroke();
      [-1, 1].forEach(function (s) { for (var wI = 0; wI < 3; wI++) line(x + s * 26, hy + 8 + wI * 7, x + s * 62, hy + 2 + wI * 9, 'rgba(255,255,255,.85)', 3.5); });
      blush(x, hy + 16, 34, 11);
      // collar + bell
      ctx.beginPath(); ctx.arc(x, hy + 34, 34, 0.25 * Math.PI, 0.75 * Math.PI); ctx.strokeStyle = '#2a9d8f'; ctx.lineWidth = 11; ctx.stroke();
      circ(x, hy + 70, 11, grad(x - 3, hy + 65, 18, [[0, '#ffe98a'], [1, '#f0a202']]));
    }

    function frame(nowMs) {
      var t = (nowMs - start) / 1000;
      var sr = stage.getBoundingClientRect(), pr = panEl.getBoundingClientRect();
      var k = pr.width / 760 / (sr.width / W);
      var pan = { cx: (pr.left - sr.left) / (sr.width / W) + 380 * k, cy: (pr.top - sr.top) / (sr.height / H) + 380 * k, r: 380 * k, k: k };
      // reactions
      var coated = state.corners.filter(function (c) { return c.coated; }).length;
      var frozen = Date.now() < state.frozenUntil;
      if (coated > prev.coated) { cheerUntil = Date.now() + 1800; burst(pan.cx, pan.cy - 120, 42, ['#ffd60a', '#ff8fab', '#8ecae6', '#95d5b2'], 7, 0.16, 'r'); }
      if (state.totalGifts > prev.gifts) burst(pan.cx + state.butterPos.x * k, pan.cy + state.butterPos.y * k - 90, 22, ['#ffd166', '#fff3b0', '#ff8fab'], 5, 0.1, 's');
      if (state.totalLikes > prev.likes) { for (var i = 0; i < 5; i++) parts.push({ x: 140 + Math.random() * 800, y: 1130, vx: (Math.random() - 0.5) * 1.6, vy: -3.4 - Math.random() * 2, life: 1, decay: 0.008, r: 13 + Math.random() * 9, col: '#ff5d8f', grav: -0.012, shape: 'h', rot: 0, vr: 0 }); }
      if (state.status === 'won' && prev.status !== 'won') { cheerUntil = Date.now() + 3200; burst(540, 620, 110, ['#ffd60a', '#e4572e', '#2a9d8f', '#e88bb0', '#4361ee'], 10, 0.17, 'r'); }
      if (frozen && !prev.frozen) burst(pan.cx + state.butterPos.x * k, pan.cy + state.butterPos.y * k, 26, ['#bae6fd', '#e0f2fe', '#7dd3fc'], 5, 0.08, 's');
      prev = { coated: coated, gifts: state.totalGifts, likes: state.totalLikes, status: state.status, frozen: frozen };
      // trail
      var bx = pan.cx + state.butterPos.x * k, by = pan.cy + state.butterPos.y * k;
      if (Math.hypot(state.butterVel.x, state.butterVel.y) > 60 && !frozen) {
        trail.push({ x: bx, y: by + 46 * k, r: 44 * k * (0.55 + 0.45 * state.butter / 100), a: 1 });
        if (trail.length > 42) trail.shift();
      }
      trail.forEach(function (p) { p.a *= 0.965; });
      trail = trail.filter(function (p) { return p.a > 0.04; });

      ctx.clearRect(0, 0, W, H);
      drawKitchen(t, pan);
      var off = drawPan(t, pan);
      var butter = drawButter(t, pan, off);
      drawFlames(t, pan);
      drawChef(t, butter);
      drawCat(t, butter);
      // particles
      parts = parts.filter(function (p) { return p.life > 0; });
      parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.vy += p.grav; p.life -= p.decay; p.rot += p.vr;
        if (p.shape === 'h') heart(p.x, p.y, p.r / 16, p.col, Math.min(1, p.life));
        else if (p.shape === 's') star(p.x, p.y, p.r, p.col, Math.min(1, p.life), p.rot);
        else if (p.shape === 'r') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, p.life); ctx.fillStyle = p.col; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore(); ctx.globalAlpha = 1; }
        else circ(p.x, p.y, p.r * p.life, p.col);
      });
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();
})();
