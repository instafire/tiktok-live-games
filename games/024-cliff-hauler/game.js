/* Cliff Hauler — haul a very long trailer along a narrow foggy cliff road.
   Chat builds guard rails or sends goats, rockfalls and fog. Reach the
   delivery point; falling off restarts from the last checkpoint. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '024-cliff-hauler',
    roadLengthM: 3000,        // one continuous road, metres per run (suggested default)
    checkpointCount: 3,       // checkpoints per run; falling restarts from the last one
    baseSpeedMps: 16,         // truck cruising speed, metres/second
    likeBoostMps: 6,          // extra speed while a like boost is active
    likeBoostMs: 4000,        // like boost duration after a like bucket
    autoDrive: true,          // true = truck steers itself toward centre; streamer can still nudge
    steeringSensitivity: 0.9, // how hard auto-drive / manual steering pulls toward centre
    driftPerSec: 0.35,        // random wander that pushes the truck toward the edge
    smallTierIsHelp: true,    // small gift = guard rail (help). Flip to false: small gift = fog (hazard)
    mediumTierAlternates: true, // medium gifts alternate goat / rockfall
    largeGiftRails: 3,        // large gift = road-crew convoy: this many rail segments + fog/rocks cleared
    railLengthM: 120,         // metres of cliff edge one rail segment protects
    railMaxAhead: 6,          // rails cap: at most this many segments ahead of the truck
    hazardCooldowns: { goat: 5000, rockfall: 4000, fog: 6000 }, // per-type rate limits (ms)
    fogBaseline: 0.25,        // baseline fog density 0..1
    fogMax: 0.85,             // fog can never exceed this — the road can't be permanently fogged
    fogDecayPerSec: 0.08,     // fog thins back toward baseline
    fallPenaltyMs: 3000,      // pause after a fall before restarting at the checkpoint
    deliveryPauseMs: 2500,    // fanfare pause before the next, harder run
    emptyRoomRailIntervalMs: 12000, // empty room: a baseline rail appears this often if few ahead
    checkpointRestart: true   // true = fall restarts at last checkpoint; false = full restart
  };

  // ------------------------------------------------------------ state
  var state = {
    distance: 0,          // metres along the road this run
    speed: 0,             // current m/s
    offset: 0,            // lateral position: -1 = cliff edge, +1 = mountain wall
    swing: 0,             // trailer swing: -1..1, |swing| > 1.25 = trailer falls
    checkpointIdx: 0,     // checkpoints passed this run
    deliveries: 0,        // completed runs tonight (session score)
    falls: 0,
    rails: [],            // {start, end, side:'left', gifter}
    goats: [],            // {pos, lane, gifter, phase}
    rocks: [],            // {pos, lane, gifter}
    fogLevel: SETTINGS.fogBaseline,
    boostUntil: 0,
    steerInput: 0,        // -1..1 manual nudge, decays to 0
    status: 'driving',    // 'driving' | 'fallen' | 'delivered'
    statusAt: Date.now(),
    graceUntil: 0,        // brief no-fall grace right after a checkpoint restart
    fallReason: '',
    difficulty: 1,
    totalLikes: 0,
    totalGifts: 0,
    totalRails: 0,
    totalHazards: 0,
    rateLimited: 0,
    lastGifter: '',
    lastBaselineRailAt: Date.now(),
    mediumFlip: false     // alternates goat / rockfall for medium gifts
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    state.boostUntil = Date.now() + SETTINGS.likeBoostMs;
    feed.push({ viewer: null, text: '❤️ +' + batch + ' likes — tiny speed boost!' });
    renderHud();
  });
  var progress = TikLive.progressBar('Distance to delivery');

  var canvas = document.getElementById('ch-canvas');
  var ctx = canvas.getContext('2d');
  var statusEl = document.getElementById('ch-status');
  var warningEl = document.getElementById('ch-warning');
  var hazardsEl = document.getElementById('ch-hazards');
  var fogEl = document.getElementById('ch-fog');
  var deliveriesEl = document.getElementById('ch-deliveries');
  var checkpointEl = document.getElementById('ch-checkpoint');
  var speedEl = document.getElementById('ch-speed');
  var railsEl = document.getElementById('ch-rails');
  var fallsEl = document.getElementById('ch-falls');
  var fallOverlayEl = document.getElementById('ch-fall-overlay');
  var deliveryOverlayEl = document.getElementById('ch-delivery-overlay');
  document.getElementById('ch-feed').appendChild(feed.root);
  document.getElementById('ch-progress').appendChild(progress.root);

  var TRUCK_Y = 950;         // truck screen y on the canvas
  var PX_PER_M = 2.0;        // metres ahead -> screen px (visible ~450m)
  var EDGE_LIMIT = 1.0;

  function checkpointDistances() {
    var out = [];
    for (var i = 1; i <= SETTINGS.checkpointCount; i++) {
      out.push(Math.round(SETTINGS.roadLengthM * i / (SETTINGS.checkpointCount + 1)));
    }
    return out;
  }
  function railsAhead() {
    var n = 0;
    for (var i = 0; i < state.rails.length; i++) {
      if (state.rails[i].end > state.distance) n++;
    }
    return n;
  }
  function railCovering(dist) {
    for (var i = 0; i < state.rails.length; i++) {
      if (state.rails[i].side === 'left' && dist >= state.rails[i].start && dist <= state.rails[i].end) return state.rails[i];
    }
    return null;
  }

  // ------------------------------------------------------------ rendering
  // Road geometry: the road runs up the centre, narrow at the top (far).
  function roadHalfAt(y) {
    var t = Math.max(0, Math.min(1, (y - 60) / (TRUCK_Y - 60)));
    return 70 + t * 230;
  }
  function roadCentreX() { return 540; }
  function yForAhead(aheadM) { return TRUCK_Y - aheadM * PX_PER_M; }
  function draw() {
    var W = 1080, H = 1180;
    // sky + valley
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#7c6aa8'); sky.addColorStop(0.35, '#a89cc4');
    sky.addColorStop(0.55, '#c9b8a3'); sky.addColorStop(1, '#5b7a5e');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // distant valley ridges
    ctx.fillStyle = 'rgba(90,90,130,0.5)';
    ctx.beginPath(); ctx.moveTo(0, 420);
    for (var x = 0; x <= W; x += 90) ctx.lineTo(x, 380 + Math.sin(x * 0.02) * 40);
    ctx.lineTo(W, 1180); ctx.lineTo(0, 1180); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(70,110,80,0.55)';
    ctx.beginPath(); ctx.moveTo(0, 700);
    for (var x2 = 0; x2 <= W; x2 += 90) ctx.lineTo(x2, 660 + Math.cos(x2 * 0.015) * 50);
    ctx.lineTo(W, 1180); ctx.lineTo(0, 1180); ctx.closePath(); ctx.fill();
    // fog banks drifting low over the valley
    ctx.fillStyle = 'rgba(230,230,240,' + (0.10 + state.fogLevel * 0.25) + ')';
    for (var i = 0; i < 4; i++) {
      var fy = 500 + i * 170;
      ctx.beginPath();
      ctx.ellipse(540 + Math.sin(Date.now() / 4000 + i * 2) * 160, fy, 420, 46, 0, 0, 7);
      ctx.fill();
    }
    // road trapezoid
    var topY = 40, botY = 1180;
    ctx.beginPath();
    ctx.moveTo(roadCentreX() - roadHalfAt(topY), topY);
    ctx.lineTo(roadCentreX() + roadHalfAt(topY), topY);
    ctx.lineTo(roadCentreX() + roadHalfAt(botY), botY);
    ctx.lineTo(roadCentreX() - roadHalfAt(botY), botY);
    ctx.closePath();
    ctx.fillStyle = '#4a4a55'; ctx.fill();
    ctx.strokeStyle = '#2c2c33'; ctx.lineWidth = 4; ctx.stroke();
    // centre dashes (scroll with distance)
    ctx.strokeStyle = 'rgba(250,204,21,0.85)'; ctx.lineWidth = 8;
    ctx.setLineDash([46, 40]);
    ctx.lineDashOffset = -(state.distance * PX_PER_M) % 86;
    ctx.beginPath(); ctx.moveTo(roadCentreX(), topY); ctx.lineTo(roadCentreX(), botY); ctx.stroke();
    ctx.setLineDash([]);
    // cliff edge (left) + mountain wall (right)
    ctx.strokeStyle = '#8b5a2b'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(roadCentreX() - roadHalfAt(topY), topY); ctx.lineTo(roadCentreX() - roadHalfAt(botY), botY); ctx.stroke();
    ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(roadCentreX() + roadHalfAt(topY), topY); ctx.lineTo(roadCentreX() + roadHalfAt(botY), botY); ctx.stroke();
    // guard rails ahead (left edge, with sender tags)
    state.rails.forEach(function (r) {
      if (r.end < state.distance) return;
      var y0 = yForAhead(Math.max(0, r.start - state.distance));
      var y1 = yForAhead(Math.max(0, r.end - state.distance));
      if (y1 < 40) return;
      var xa0 = roadCentreX() - roadHalfAt(Math.max(40, y0)) - 8;
      var xa1 = roadCentreX() - roadHalfAt(Math.max(40, y1)) - 8;
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(xa1, Math.max(40, y1)); ctx.lineTo(xa0, y0); ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      for (var py = Math.max(60, y1); py <= y0; py += 44) {
        ctx.fillRect(roadCentreX() - roadHalfAt(py) - 14, py - 14, 10, 28);
      }
      if (r.gifter) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('🛡️ ' + r.gifter, Math.max(12, xa0 - 190), Math.max(64, (y0 + y1) / 2));
      }
    });
    // checkpoints on the road
    checkpointDistances().forEach(function (d, i) {
      var ahead = d - state.distance;
      if (ahead < 0 || ahead > 460) return;
      var y = yForAhead(ahead);
      ctx.strokeStyle = i < state.checkpointIdx ? '#22c55e' : '#f8fafc';
      ctx.lineWidth = 6; ctx.setLineDash([18, 12]);
      ctx.beginPath(); ctx.moveTo(roadCentreX() - roadHalfAt(y), y); ctx.lineTo(roadCentreX() + roadHalfAt(y), y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🚩 CP' + (i + 1), roadCentreX(), y - 12);
    });
    // delivery point
    var endAhead = SETTINGS.roadLengthM - state.distance;
    if (endAhead >= 0 && endAhead <= 460) {
      var ey = yForAhead(endAhead);
      ctx.fillStyle = '#22c55e'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🏁 DELIVERY', roadCentreX(), ey - 14);
    }
    // rocks
    state.rocks.forEach(function (rk) {
      var ahead = rk.pos - state.distance;
      if (ahead < -20 || ahead > 460) return;
      var y = yForAhead(ahead);
      var half = roadHalfAt(y);
      var rx = roadCentreX() + rk.lane * half * 0.85;
      ctx.fillStyle = '#78716c';
      ctx.beginPath(); ctx.arc(rx, y, 26, 0, 7); ctx.fill();
      ctx.fillStyle = '#57534e';
      ctx.beginPath(); ctx.arc(rx - 18, y + 10, 16, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(rx + 20, y + 8, 13, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(rk.gifter || '', rx, y - 36);
    });
    // goats
    state.goats.forEach(function (g) {
      var ahead = g.pos - state.distance;
      if (ahead < -20 || ahead > 460) return;
      var y = yForAhead(ahead);
      var half = roadHalfAt(y);
      var gx = roadCentreX() + g.lane * half * 0.85;
      ctx.font = '64px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🐐', gx, y + 22);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(g.gifter || '', gx, y - 44);
    });
    // trailer + truck (chase cam: trailer swings behind, above the truck)
    var truckHalf = roadHalfAt(TRUCK_Y);
    var truckX = roadCentreX() + state.offset * truckHalf * 0.85;
    var trailerX = roadCentreX() + (state.offset - state.swing * 0.55) * truckHalf * 0.85;
    var trailerY = TRUCK_Y - 190;
    ctx.save();
    ctx.translate(trailerX, trailerY);
    ctx.rotate(state.swing * 0.28);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(-150, -70, 300, 140);
    ctx.fillStyle = '#fca5a5';
    ctx.fillRect(-150, -70, 300, 26);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LONG HAUL', 0, 8);
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(-110, 78, 22, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(110, 78, 22, 0, 7); ctx.fill();
    ctx.restore();
    // hitch
    ctx.strokeStyle = '#374151'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(trailerX, trailerY + 70); ctx.lineTo(truckX, TRUCK_Y - 60); ctx.stroke();
    // truck cab
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(truckX - 90, TRUCK_Y - 70, 180, 130);
    ctx.fillStyle = '#93c5fd';
    ctx.fillRect(truckX - 70, TRUCK_Y - 60, 140, 44);
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(truckX - 55, TRUCK_Y + 66, 24, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(truckX + 55, TRUCK_Y + 66, 24, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🚚', truckX, TRUCK_Y - 84);
    // edge sparks when a rail saves the truck
    if (state.offset <= -0.98 && railCovering(state.distance)) {
      ctx.fillStyle = '#fbbf24'; ctx.font = '70px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('✨', truckX - 120, TRUCK_Y - 40);
    }
    // fog wash over the whole scene
    if (state.fogLevel > 0.05) {
      ctx.fillStyle = 'rgba(226,232,240,' + (state.fogLevel * 0.55).toFixed(2) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }
  function renderHud() {
    deliveriesEl.textContent = '📦 ' + state.deliveries + ' deliver' + (state.deliveries === 1 ? 'y' : 'ies');
    checkpointEl.textContent = '🚩 Checkpoint ' + state.checkpointIdx + '/' + SETTINGS.checkpointCount;
    speedEl.textContent = '💨 ' + Math.round(state.speed * 3.6) + ' km/h';
    railsEl.textContent = '🛡️ ' + railsAhead() + ' rails ahead';
    fallsEl.textContent = '💥 ' + state.falls + ' fall' + (state.falls === 1 ? '' : 's');
    progress.set(state.distance, SETTINGS.roadLengthM);
    progress.setLabel('Distance to delivery — run #' + (state.deliveries + 1) + (state.difficulty > 1 ? ' (harder ×' + state.difficulty + ')' : ''));
    fogEl.style.opacity = String(Math.min(0.85, state.fogLevel));
    warningEl.classList.toggle('hidden', !(state.status === 'driving' && Math.abs(state.offset) > 0.75));
    var icons = [];
    if (state.goats.length) icons.push('🐐 ×' + state.goats.length);
    if (state.rocks.length) icons.push('🪨 ×' + state.rocks.length);
    if (state.fogLevel > 0.5) icons.push('🌫️ thick fog');
    hazardsEl.textContent = icons.join('   ');
    hazardsEl.style.display = icons.length ? 'block' : 'none';
  }

  // ------------------------------------------------------------ actions
  function addRail(gifter) {
    if (railsAhead() >= SETTINGS.railMaxAhead) {
      feed.push({ viewer: null, text: '🛡️ rail cap reached (' + SETTINGS.railMaxAhead + ' ahead) — gift held, thank you!' });
      return false;
    }
    var start = state.distance + 40;
    state.rails.push({ start: start, end: start + SETTINGS.railLengthM, side: 'left', gifter: gifter || '' });
    state.totalRails++;
    return true;
  }
  function sendGoat(gifter) {
    state.goats.push({
      pos: state.distance + 180 + Math.random() * 120,
      lane: (Math.random() * 1.4 - 0.7), gifter: gifter || '', phase: Math.random() * 6
    });
    state.totalHazards++;
    feed.push({ viewer: null, text: '🐐 ' + (gifter || 'someone') + ' sent a GOAT onto the road!' });
    TikLive.audio.beep(300, 200);
  }
  function sendRockfall(gifter) {
    for (var i = 0; i < 3; i++) {
      state.rocks.push({
        pos: state.distance + 150 + i * 55 + Math.random() * 30,
        lane: (Math.random() * 1.5 - 0.75), gifter: gifter || ''
      });
    }
    state.totalHazards++;
    feed.push({ viewer: null, text: '🪨 ' + (gifter || 'someone') + ' sent a ROCKFALL ahead!' });
    TikLive.audio.thud();
  }
  function sendFog(gifter) {
    state.fogLevel = Math.min(SETTINGS.fogMax, state.fogLevel + 0.35);
    state.totalHazards++;
    feed.push({ viewer: null, text: '🌫️ ' + (gifter || 'someone') + ' thickened the fog — visibility down for a few seconds!' });
  }
  function fall(reason) {
    if (state.status !== 'driving') return;
    state.status = 'fallen';
    state.statusAt = Date.now();
    state.falls++;
    state.fallReason = reason;
    var at = Math.round(state.distance);
    document.getElementById('ch-fall-sub').textContent =
      (reason === 'trailer' ? 'The trailer swung too far and dragged the truck off!' : 'The truck went over the cliff edge!') +
      ' Distance reached: ' + TikLive.fmtNum(at) + ' m. Restarting from the last checkpoint…';
    fallOverlayEl.classList.remove('hidden');
    statusEl.textContent = '💥 OFF THE CLIFF at ' + TikLive.fmtNum(at) + ' m — restarting from checkpoint…';
    TikLive.audio.sad();
    setTimeout(function () { TikLive.audio.thud(); }, 400);
    feed.push({ viewer: null, text: '💥 OFF THE CLIFF at ' + TikLive.fmtNum(at) + ' m!' });
    save();
  }
  function restartFromCheckpoint() {
    fallOverlayEl.classList.add('hidden');
    var cps = checkpointDistances();
    var restartAt = 0;
    if (SETTINGS.checkpointRestart && state.checkpointIdx > 0) restartAt = cps[state.checkpointIdx - 1];
    state.distance = restartAt;
    state.offset = 0;
    state.swing = 0;
    state.speed = 0;
    state.goats = [];
    state.rocks = [];
    state.fogLevel = SETTINGS.fogBaseline;
    state.status = 'driving';
    state.statusAt = Date.now();
    state.graceUntil = Date.now() + 2000; // brief no-fall grace so the restart isn't an instant re-fall
    statusEl.textContent = 'Back on the road at checkpoint ' + state.checkpointIdx + ' — drive carefully!';
    renderHud();
    save();
  }
  function deliver() {
    state.status = 'delivered';
    state.statusAt = Date.now();
    state.deliveries++;
    document.getElementById('ch-delivery-sub').textContent =
      'Run #' + state.deliveries + ' delivered! ' + TikLive.fmtNum(SETTINGS.roadLengthM) +
      ' m hauled with ' + state.falls + ' fall' + (state.falls === 1 ? '' : 's') + ' tonight. Next run: narrower road, thicker fog.';
    deliveryOverlayEl.classList.remove('hidden');
    statusEl.textContent = '🎉 DELIVERY COMPLETE! Next run gets harder…';
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎉 DELIVERY COMPLETE — run #' + state.deliveries + '!' });
    save();
  }
  function nextRun() {
    deliveryOverlayEl.classList.add('hidden');
    state.difficulty++;
    state.distance = 0;
    state.offset = 0;
    state.swing = 0;
    state.speed = 0;
    state.checkpointIdx = 0;
    state.goats = [];
    state.rocks = [];
    state.rails = [];
    state.fogLevel = Math.min(SETTINGS.fogMax, SETTINGS.fogBaseline + 0.1 * (state.difficulty - 1));
    state.status = 'driving';
    state.statusAt = Date.now();
    statusEl.textContent = 'Run #' + (state.deliveries + 1) + ' — harder road, thicker fog. Drive!';
    renderHud();
    save();
  }
  function save() {
    store.save({
      distance: Math.round(state.distance), deliveries: state.deliveries,
      falls: state.falls, checkpointIdx: state.checkpointIdx,
      totalGifts: state.totalGifts, totalLikes: state.totalLikes,
      difficulty: state.difficulty
    });
  }

  // ------------------------------------------------------------ main tick (100ms)
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses the truck; resume on reconnect
    var now = Date.now();
    if (state.status === 'fallen' && now - state.statusAt >= SETTINGS.fallPenaltyMs) { restartFromCheckpoint(); return; }
    if (state.status === 'delivered' && now - state.statusAt >= SETTINGS.deliveryPauseMs) { nextRun(); return; }
    if (state.status !== 'driving') { draw(); return; }
    var dt = 0.1;
    // speed: base + like boost, eased up from a stop
    var target = SETTINGS.baseSpeedMps + (now < state.boostUntil ? SETTINGS.likeBoostMps : 0);
    state.speed += (target - state.speed) * 0.08;
    state.distance += state.speed * dt;
    // steering: auto-drive pulls toward centre, manual input nudges, drift pushes out
    var drift = (Math.random() - 0.5) * 2 * SETTINGS.driftPerSec * state.difficulty * dt;
    var steer = 0;
    if (SETTINGS.autoDrive) steer = -state.offset * SETTINGS.steeringSensitivity * dt * 2;
    steer += state.steerInput * SETTINGS.steeringSensitivity * dt * 2.4;
    state.offset += drift + steer;
    state.steerInput *= 0.9;
    // trailer swing follows lateral movement, then settles
    state.swing += (state.offset - state.swing) * 0.12;
    state.swing *= 0.985;
    // mountain wall (right): bounce back with a speed penalty
    if (state.offset > EDGE_LIMIT) {
      state.offset = EDGE_LIMIT;
      state.speed *= 0.9;
      state.swing += 0.15;
    }
    // cliff edge (left): a rail (or restart grace) saves the truck, otherwise it falls
    if (state.offset < -EDGE_LIMIT) {
      var rail = railCovering(state.distance);
      if (rail || now < state.graceUntil) {
        state.offset = -EDGE_LIMIT;
        state.speed *= 0.95;
        state.swing += 0.1;
      } else {
        fall('cliff');
        draw(); renderHud(); return;
      }
    }
    if (Math.abs(state.swing) > 1.25 && now >= state.graceUntil) { fall('trailer'); draw(); renderHud(); return; }
    // goats wander; hitting one knocks the trailer
    for (var gi = state.goats.length - 1; gi >= 0; gi--) {
      var g = state.goats[gi];
      g.lane += Math.sin(now / 700 + g.phase) * 0.004;
      if (g.pos < state.distance - 50) { state.goats.splice(gi, 1); continue; }
      if (Math.abs(g.pos - state.distance) < 14 && Math.abs(g.lane - state.offset) < 0.35) {
        state.goats.splice(gi, 1);
        state.swing += (state.offset >= 0 ? 0.7 : -0.7);
        state.speed *= 0.7;
        feed.push({ viewer: null, text: '🐐 GOAT HIT! The trailer swings wildly!' });
        TikLive.audio.beep(500, 250);
      }
    }
    // rocks: hitting one slows the truck and whips the trailer
    for (var ri = state.rocks.length - 1; ri >= 0; ri--) {
      var rk = state.rocks[ri];
      if (rk.pos < state.distance - 50) { state.rocks.splice(ri, 1); continue; }
      if (Math.abs(rk.pos - state.distance) < 12 && Math.abs(rk.lane - state.offset) < 0.3) {
        state.rocks.splice(ri, 1);
        state.swing += (state.offset >= 0 ? 0.9 : -0.9);
        state.speed *= 0.6;
        feed.push({ viewer: null, text: '🪨 ROCK HIT! The trailer whips sideways!' });
        TikLive.audio.thud();
      }
    }
    // rails behind the truck are spent
    for (var li = state.rails.length - 1; li >= 0; li--) {
      if (state.rails[li].end < state.distance - 20) state.rails.splice(li, 1);
    }
    // fog thins back toward baseline
    if (state.fogLevel > SETTINGS.fogBaseline) {
      state.fogLevel = Math.max(SETTINGS.fogBaseline, state.fogLevel - SETTINGS.fogDecayPerSec * dt);
    }
    // empty room: a slow baseline of rails keeps the run winnable
    if (railsAhead() < 2 && now - state.lastBaselineRailAt >= SETTINGS.emptyRoomRailIntervalMs) {
      state.lastBaselineRailAt = now;
      if (addRail('Road Crew')) feed.push({ viewer: null, text: '🛡️ Road Crew bolts on a baseline rail segment.' });
    }
    // checkpoints
    var cps = checkpointDistances();
    if (state.checkpointIdx < cps.length && state.distance >= cps[state.checkpointIdx]) {
      state.checkpointIdx++;
      statusEl.textContent = '🚩 Checkpoint ' + state.checkpointIdx + '/' + SETTINGS.checkpointCount + ' reached — nice driving!';
      feed.push({ viewer: null, text: '🚩 Checkpoint ' + state.checkpointIdx + ' reached!' });
      TikLive.audio.chaChing();
      save();
    }
    // delivery
    if (state.distance >= SETTINGS.roadLengthM) { deliver(); draw(); renderHud(); return; }
    statusEl.textContent = 'Hauling… ' + Math.round(state.distance) + ' m / ' + TikLive.fmtNum(SETTINGS.roadLengthM) + ' m' +
      (state.fogLevel > 0.5 ? ' — 🌫️ thick fog!' : '') +
      (Math.abs(state.offset) > 0.75 ? ' — ⚠️ edge!' : '');
    draw();
    renderHud();
  }, 100);

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.lastGifter = ev.viewer.name;
    var tier = ev.tier || TikLive.tier(ev.coins || 0);
    if (tier === 'small') {
      if (SETTINGS.smallTierIsHelp) {
        if (addRail(ev.viewer.name)) {
          feed.push({ viewer: ev.viewer, text: '🛡️ gifted a guard rail segment ahead of the truck!' });
          TikLive.audio.pop();
        }
      } else {
        if (!cooldowns.check('fog', SETTINGS.hazardCooldowns.fog)) {
          state.rateLimited++;
          feed.push({ viewer: ev.viewer, text: '🌫️ fog gift rate-limited — the road is already foggy enough!' });
        } else sendFog(ev.viewer.name);
      }
    } else if (tier === 'medium') {
      var kind;
      if (SETTINGS.mediumTierAlternates) { kind = state.mediumFlip ? 'rockfall' : 'goat'; state.mediumFlip = !state.mediumFlip; }
      else kind = 'goat';
      if (kind === 'goat') {
        if (!cooldowns.check('goat', SETTINGS.hazardCooldowns.goat)) {
          state.rateLimited++;
          feed.push({ viewer: ev.viewer, text: '🐐 goat gift rate-limited — one goat at a time!' });
        } else sendGoat(ev.viewer.name);
      } else {
        if (!cooldowns.check('rockfall', SETTINGS.hazardCooldowns.rockfall)) {
          state.rateLimited++;
          feed.push({ viewer: ev.viewer, text: '🪨 rockfall gift rate-limited — the cliff needs a breather!' });
        } else sendRockfall(ev.viewer.name);
      }
    } else {
      // large: road-crew convoy — rails + clear fog and rocks
      var added = 0;
      for (var i = 0; i < SETTINGS.largeGiftRails; i++) { if (addRail(ev.viewer.name)) added++; }
      state.rocks = [];
      state.fogLevel = SETTINGS.fogBaseline;
      feed.push({ viewer: ev.viewer, text: '🚚💨 ' + ev.viewer.name + ' sent the ROAD-CREW CONVOY: ' + added + ' rails, fog cleared, rocks cleared!' });
      TikLive.audio.fanfare();
    }
    renderHud();
    save();
  });
  TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });
  TikLive.on('comment', function (ev) {
    feed.push({ viewer: ev.viewer, text: '💬 "' + (ev.text.length > 60 ? ev.text.slice(0, 60) + '…' : ev.text) + '" — roadside ticker' });
  });
  TikLive.on('follow', function (ev) {
    if (addRail(ev.viewer.name)) {
      feed.push({ viewer: ev.viewer, text: '🎀 new follower — one FREE rail segment, on the house!' });
      TikLive.audio.pop();
    }
    renderHud();
    save();
  });
  TikLive.on('share', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — the valley echoes! (ticker only)' });
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the cliffside — hold on tight! 🚚' });
  });

  // ------------------------------------------------------------ controls
  function steer(dir) { state.steerInput = dir; }
  var leftBtn = document.getElementById('ch-steer-left');
  var rightBtn = document.getElementById('ch-steer-right');
  leftBtn.addEventListener('pointerdown', function () { steer(-1); });
  rightBtn.addEventListener('pointerdown', function () { steer(1); });
  leftBtn.addEventListener('pointerup', function () { state.steerInput = 0; });
  rightBtn.addEventListener('pointerup', function () { state.steerInput = 0; });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') steer(-1);
    else if (e.key === 'ArrowRight') steer(1);
  });

  // ------------------------------------------------------------ boot
  var saved = store.load(1000 * 60 * 60 * 6);
  if (saved && saved.deliveries) state.deliveries = saved.deliveries;
  if (saved && saved.falls) state.falls = saved.falls;
  draw();
  renderHud();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'careful, that trailer is so long!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'goat!! 🐐' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        distance: Math.round(state.distance),
        speed: Math.round(state.speed * 10) / 10,
        offset: Math.round(state.offset * 100) / 100,
        swing: Math.round(state.swing * 100) / 100,
        checkpointIdx: state.checkpointIdx,
        deliveries: state.deliveries,
        falls: state.falls,
        railsAhead: railsAhead(),
        totalRails: state.totalRails,
        totalHazards: state.totalHazards,
        rateLimited: state.rateLimited,
        fogLevel: Math.round(state.fogLevel * 100) / 100,
        goatsActive: state.goats.length,
        rocksActive: state.rocks.length,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        status: state.status,
        difficulty: state.difficulty,
        lastGifter: state.lastGifter
      };
    },
    reset: function () {
      state.distance = 0;
      state.speed = 0;
      state.offset = 0;
      state.swing = 0;
      state.checkpointIdx = 0;
      state.deliveries = 0;
      state.falls = 0;
      state.rails = [];
      state.goats = [];
      state.rocks = [];
      state.fogLevel = SETTINGS.fogBaseline;
      state.boostUntil = 0;
      state.steerInput = 0;
      state.status = 'driving';
      state.statusAt = Date.now();
      state.graceUntil = 0;
      state.difficulty = 1;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalRails = 0;
      state.totalHazards = 0;
      state.rateLimited = 0;
      state.lastGifter = '';
      state.lastBaselineRailAt = Date.now();
      state.mediumFlip = false;
      fallOverlayEl.classList.add('hidden');
      deliveryOverlayEl.classList.add('hidden');
      statusEl.textContent = 'Engine warming up…';
      store.clear();
      draw();
      renderHud();
    }
  });
})();
