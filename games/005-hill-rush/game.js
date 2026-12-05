// Hill Rush — chat fuels a hill-climb car. Run ends at 0% fuel; beat best distance to win the round.
'use strict';

var SETTINGS = {
  fuelStart: 100,               // % fuel at run start
  fuelDrainPerSec: 2.2,         // %/s on flat ground
  fuelDrainUphillExtra: 2.0,    // extra %/s at max slope
  likesPerFuelPercent: 100,     // likes = 1% fuel
  gasGiftFuel: 20,              // small-tier gift = +20% fuel
  followFuel: 5,                // follow = +5% fuel
  nitroDurationMs: 5000,        // medium-tier gift = nitro seconds
  nitroSpeedMult: 2,            // nitro speed multiplier
  shareNitroMs: 2000,           // share = brief nitro
  maxNitroStack: 2,             // never stack more than 2 nitro boosts
  jumpDurationMs: 900,          // medium-tier gift also queues one jump
  obstacleEveryM: 120,          // metres between obstacles
  obstacleFuelPenalty: 5,       // % fuel lost on hitting a rock unjumped
  hillSteepness: 1.0,           // hill amplitude multiplier
  baseSpeedMps: 14,             // metres per second on flat
  autoRestartDelayMs: 10000,    // results screen length
  idleRestartMs: 30000,         // auto-restart after 30s with no fuel (stalled)
  bestScope: 'all-time',        // 'all-time' | 'stream' (stream = session only)
  muted: false
};

var GAME_ID = '005-hill-rush';
var store = TikLive.createStore(GAME_ID);
var saved = store.load(7 * 24 * 3600 * 1000) || {};

var state = {
  phase: 'driving',             // 'driving' | 'results'
  fuel: SETTINGS.fuelStart,
  distance: 0,
  best: saved.best || 0,
  speedMps: 0,
  slopeDeg: 0,
  nitroUntil: 0,
  nitroCount: 0,
  jumpUntil: 0,
  jumpStart: 0,
  runs: saved.runs || 0,
  stalledMs: 0,
  resultsAt: 0,
  newBest: false,
  pendingFuel: 0,               // fuel gift received after run end -> next run
  donors: {},                   // name -> fuel donated
  flags: [],                    // {name, photoUrl, at} roadside flags this run
  flagViewers: {},
  events: 0
};

var canvas = document.getElementById('scene');
var ctx = canvas.getContext('2d');
var fuelFill = document.getElementById('fuel-fill');
var fuelText = document.getElementById('fuel-text');
var distEl = document.getElementById('dist');
var bestEl = document.getElementById('best');
var speedEl = document.getElementById('speed');
var slopeEl = document.getElementById('slope');
var nitroEl = document.getElementById('nitro');
var donorsEl = document.getElementById('donors');
var promptEl = document.getElementById('prompt');
var resultsEl = document.getElementById('results');
var feed = TikLive.feed(4);
document.getElementById('feed-wrap').appendChild(feed.root);

var queue = TikLive.createQueue({ minGapMs: 200 });
var cooldowns = TikLive.createCooldowns();
var likeMeter = TikLive.createLikeMeter(500, function (batch) {
  var gain = batch / SETTINGS.likesPerFuelPercent;
  if (gain > 0) addFuel(gain, null);
});
var lastTick = Date.now();
var sputterAt = 0;

function hillY(x) { // hill height (px above canvas bottom) at world-x metres
  return 260 + 150 * SETTINGS.hillSteepness * Math.sin(x * 0.045) + 60 * Math.sin(x * 0.11 + 1.7);
}
function slopeAt(x) {
  var d = (hillY(x + 2) - hillY(x - 2)) / 4;
  return Math.atan(d / 14) * 180 / Math.PI; // degrees, + = uphill
}

function addFuel(pct, viewer) {
  if (state.phase !== 'driving') { state.pendingFuel += pct; return; }
  state.fuel = Math.min(100, state.fuel + pct);
  if (viewer) {
    state.donors[viewer.name] = (state.donors[viewer.name] || 0) + pct;
    renderDonors();
  }
}
function startNitro(ms) {
  var now = Date.now();
  if (state.nitroCount >= SETTINGS.maxNitroStack && now < state.nitroUntil) return;
  state.nitroUntil = Math.max(state.nitroUntil, now) + ms;
  state.nitroCount = Math.min(SETTINGS.maxNitroStack, state.nitroCount + 1);
  TikLive.audio.beep(880, 200);
}
function doJump() {
  if (state.phase !== 'driving') return;
  var now = Date.now();
  if (now < state.jumpUntil) return;
  state.jumpStart = now;
  state.jumpUntil = now + SETTINGS.jumpDurationMs;
  TikLive.audio.beep(300, 150);
}
function obstacleAt(m) { return Math.round(m / SETTINGS.obstacleEveryM) * SETTINGS.obstacleEveryM; }

function endRun() {
  state.phase = 'results';
  state.resultsAt = Date.now();
  state.newBest = state.distance > state.best;
  if (state.newBest) {
    state.best = Math.round(state.distance);
    TikLive.audio.fanfare();
  } else {
    TikLive.audio.sad();
  }
  state.runs++;
  store.save({ best: state.best, runs: state.runs });
  document.getElementById('results-title').textContent = state.newBest ? '🏆 NEW BEST DISTANCE!' : 'OUT OF FUEL!';
  document.getElementById('results-dist').textContent = Math.round(state.distance) + ' m';
  document.getElementById('results-best').textContent = 'Best: ' + TikLive.fmtNum(state.best) + ' m  •  Run #' + state.runs;
  var top = Object.keys(state.donors).sort(function (a, b) { return state.donors[b] - state.donors[a]; }).slice(0, 3);
  document.getElementById('results-donors').textContent = top.length
    ? 'Top fuel donors: ' + top.map(function (n) { return n + ' +' + Math.round(state.donors[n]) + '%'; }).join('  •  ')
    : 'No fuel donors this run — send a gift for gas!';
  resultsEl.classList.remove('hidden');
}
function startRun() {
  state.phase = 'driving';
  state.fuel = Math.min(100, SETTINGS.fuelStart + state.pendingFuel);
  state.pendingFuel = 0;
  state.distance = 0;
  state.speedMps = 0;
  state.nitroUntil = 0;
  state.nitroCount = 0;
  state.jumpUntil = 0;
  state.stalledMs = 0;
  state.newBest = false;
  state.donors = {};
  state.flags = [];
  state.flagViewers = {};
  resultsEl.classList.add('hidden');
  renderDonors();
}

function renderDonors() {
  var top = Object.keys(state.donors).sort(function (a, b) { return state.donors[b] - state.donors[a]; }).slice(0, 5);
  donorsEl.innerHTML = '';
  top.forEach(function (n) {
    var chip = TikLive.el('div', 'donor-chip');
    chip.innerHTML = TikLive.avatarHTML(TikLive.viewerFrom(n), 36) + ' ' + TikLive.escapeHtml(n) + ' +' + Math.round(state.donors[n]) + '%';
    donorsEl.appendChild(chip);
  });
  if (!top.length) donorsEl.innerHTML = '<span style="color:#475569;font-size:26px">No donors yet — gift gas to get on the board</span>';
}

function tick() {
  var now = Date.now();
  var dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  if (!TikLive.isConnected()) { requestAnimationFrame(tick); return; } // freeze on disconnect

  if (state.phase === 'driving') {
    var slope = slopeAt(state.distance);
    state.slopeDeg = slope;
    var uphill = Math.max(0, slope) / 30;
    var nitro = now < state.nitroUntil;
    if (!nitro) state.nitroCount = 0;
    var target = state.fuel > 0 ? SETTINGS.baseSpeedMps * (1 - uphill * 0.45) * (nitro ? SETTINGS.nitroSpeedMult : 1) : 0;
    state.speedMps += (target - state.speedMps) * Math.min(1, dt * 2);
    state.distance += state.speedMps * dt;
    if (state.fuel > 0) {
      state.fuel -= (SETTINGS.fuelDrainPerSec + SETTINGS.fuelDrainUphillExtra * uphill) * dt;
      if (state.fuel <= 0) { state.fuel = 0; state.speedMps = 0; }
    }
    if (state.fuel <= 15 && now - sputterAt > 1200) { sputterAt = now; TikLive.audio.beep(180, 90); }
    // obstacle collision
    var obs = obstacleAt(state.distance);
    if (Math.abs(state.distance - obs) < 1.5 && state.distance > 10 && now >= state.jumpUntil) {
      if (cooldowns.check('obs' + obs, 3000)) {
        addFuel(-SETTINGS.obstacleFuelPenalty, null);
        state.speedMps *= 0.4;
        TikLive.audio.thud();
        feed.push({ viewer: null, text: '💥 Hit a rock! -' + SETTINGS.obstacleFuelPenalty + '% fuel' });
      }
    }
    if (state.fuel <= 0) {
      state.stalledMs += dt * 1000;
      if (state.stalledMs > 1500) endRun();
    } else state.stalledMs = 0;
  } else {
    var left = Math.ceil((SETTINGS.autoRestartDelayMs - (now - state.resultsAt)) / 1000);
    document.getElementById('results-timer').textContent = Math.max(0, left);
    if (now - state.resultsAt >= SETTINGS.autoRestartDelayMs) startRun();
  }
  updateHud();
  draw();
  requestAnimationFrame(tick);
}

function updateHud() {
  var f = Math.max(0, Math.round(state.fuel));
  fuelFill.style.width = f + '%';
  fuelFill.classList.toggle('low', f <= 20);
  fuelText.textContent = f + '%';
  distEl.textContent = TikLive.fmtNum(Math.round(state.distance));
  bestEl.textContent = TikLive.fmtNum(state.best);
  speedEl.textContent = Math.round(state.speedMps * 3.6);
  slopeEl.textContent = (state.slopeDeg >= 0 ? '+' : '') + Math.round(state.slopeDeg) + '°';
  nitroEl.textContent = Date.now() < state.nitroUntil ? '🔥 ' + Math.ceil((state.nitroUntil - Date.now()) / 1000) + 's' : '—';
  promptEl.classList.toggle('hidden', !(state.phase === 'driving' && state.fuel <= 0 || state.phase === 'driving' && state.fuel < 10));
  promptEl.textContent = state.fuel <= 0 ? '⛽ OUT OF GAS — send a gift for gas!' : '⛽ LOW FUEL — gift gas to keep climbing!';
}

function draw() {
  var W = 1080, H = 1180;
  ctx.clearRect(0, 0, W, H);
  // sun + clouds
  ctx.fillStyle = '#ffdf6b';
  ctx.beginPath(); ctx.arc(880, 130, 70, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  [[180, 120, 90], [520, 80, 70], [760, 200, 60]].forEach(function (c) {
    ctx.beginPath(); ctx.ellipse(c[0], c[1], c[2], 30, 0, 0, Math.PI * 2); ctx.fill();
  });
  // far hills (parallax)
  ctx.fillStyle = '#8fd07a';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (var x = 0; x <= W; x += 20) ctx.lineTo(x, H - 420 - 90 * Math.sin((state.distance * 0.3 + x) * 0.008));
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  // ground hill
  var carX = 300;
  var groundY = function (px) { return H - hillY(state.distance + (px - carX) / 6); };
  ctx.fillStyle = '#5da24a';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (var px = 0; px <= W; px += 12) ctx.lineTo(px, groundY(px));
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  // road
  ctx.strokeStyle = '#8d5a2b'; ctx.lineWidth = 26; ctx.lineCap = 'round';
  ctx.beginPath();
  for (var rx = 0; rx <= W; rx += 12) { var y = groundY(rx) - 8; if (rx === 0) ctx.moveTo(rx, y); else ctx.lineTo(rx, y); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 5; ctx.setLineDash([30, 26]);
  ctx.beginPath();
  for (var dx = 0; dx <= W; dx += 12) { var y2 = groundY(dx) - 8; if (dx === 0) ctx.moveTo(dx, y2); else ctx.lineTo(dx, y2); }
  ctx.stroke(); ctx.setLineDash([]);
  // best-distance flag
  if (state.best > 0) {
    var bx = carX + (state.best - state.distance) * 6;
    if (bx > -50 && bx < W + 50) drawFlag(bx, groundY(bx), '🏆 BEST ' + TikLive.fmtNum(state.best) + 'm', '#f59e0b');
  }
  // viewer flags
  state.flags.forEach(function (fl) {
    var fx = carX + (fl.at - state.distance) * 6;
    if (fx > -60 && fx < W + 60) drawFlag(fx, groundY(fx), fl.name, '#ec4899');
  });
  // obstacles (rocks)
  var nextObs = Math.ceil(state.distance / SETTINGS.obstacleEveryM) * SETTINGS.obstacleEveryM;
  for (var o = nextObs - SETTINGS.obstacleEveryM; o <= state.distance + 200; o += SETTINGS.obstacleEveryM) {
    if (o <= 10) continue;
    var ox = carX + (o - state.distance) * 6;
    if (ox < -80 || ox > W + 80) continue;
    var oy = groundY(ox);
    ctx.fillStyle = '#78716c';
    ctx.beginPath(); ctx.moveTo(ox - 34, oy - 6); ctx.lineTo(ox - 10, oy - 52); ctx.lineTo(ox + 22, oy - 44); ctx.lineTo(ox + 36, oy - 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a8a29e'; ctx.beginPath(); ctx.arc(ox, oy - 34, 12, 0, Math.PI * 2); ctx.fill();
  }
  // car
  var carY = groundY(carX);
  var jumpH = 0;
  if (Date.now() < state.jumpUntil) {
    var p = 1 - (state.jumpUntil - Date.now()) / SETTINGS.jumpDurationMs;
    jumpH = Math.sin(p * Math.PI) * 170;
  }
  var tilt = -state.slopeDeg * 0.012;
  ctx.save();
  ctx.translate(carX, carY - jumpH);
  ctx.rotate(tilt);
  if (Date.now() < state.nitroUntil) { // nitro flame
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.moveTo(-95, -38); ctx.lineTo(-150 - Math.random() * 40, -22); ctx.lineTo(-95, -6); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#dc2626'; // body
  ctx.beginPath(); ctx.roundRect(-90, -72, 180, 52, 14); ctx.fill();
  ctx.fillStyle = '#fca5a5';
  ctx.beginPath(); ctx.roundRect(-45, -108, 90, 44, 12); ctx.fill();
  ctx.fillStyle = '#bae6fd'; // window
  ctx.beginPath(); ctx.roundRect(-34, -100, 68, 30, 8); ctx.fill();
  ctx.fillStyle = '#1f2937'; // wheels
  ctx.beginPath(); ctx.arc(-52, -16, 26, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(52, -16, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d1d5db';
  ctx.beginPath(); ctx.arc(-52, -16, 11, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(52, -16, 11, 0, Math.PI * 2); ctx.fill();
  // roof flag (latest flag viewer)
  if (state.flags.length) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, -108); ctx.lineTo(0, -146); ctx.stroke();
    ctx.fillStyle = '#ec4899';
    ctx.beginPath(); ctx.moveTo(0, -146); ctx.lineTo(46, -134); ctx.lineTo(0, -122); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // low-fuel vignette
  if (state.fuel < 15 && state.phase === 'driving') {
    ctx.fillStyle = 'rgba(220,38,38,' + (0.08 + 0.05 * Math.sin(Date.now() / 200)) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}
function drawFlag(x, y, label, color) {
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x, y - 92); ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(x, y - 92); ctx.lineTo(x + 74, y - 78); ctx.lineTo(x, y - 62); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1e293b'; ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(label.slice(0, 14), x + 4, y - 100);
}

// ---------------------------------------------------------------- events
TikLive.on('gift', function (ev) {
  state.events++;
  var tier = ev.tier || TikLive.tier(ev.coins);
  queue.push({ run: function () {
    if (tier === 'small') { addFuel(SETTINGS.gasGiftFuel, ev.viewer); feed.push({ viewer: ev.viewer, text: '⛽ +' + SETTINGS.gasGiftFuel + '% gas!' }); TikLive.audio.pop(); }
    else if (tier === 'medium') { startNitro(SETTINGS.nitroDurationMs); doJump(); feed.push({ viewer: ev.viewer, text: '🔥 NITRO + JUMP!' }); }
    else { addFuel(100, ev.viewer); feed.push({ viewer: ev.viewer, text: '⛽ FULL TANK!' }); TikLive.audio.chaChing(); }
  } });
});
TikLive.on('like', function (ev) { state.events++; likeMeter.add(ev.count || 1); });
TikLive.on('comment', function (ev) {
  state.events++;
  if (!state.flagViewers[ev.viewer.name]) {
    state.flagViewers[ev.viewer.name] = true;
    state.flags.push({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl, at: state.distance });
    if (state.flags.length > 12) state.flags.shift();
    feed.push({ viewer: ev.viewer, text: '🚩 planted a flag!' });
  }
});
TikLive.on('follow', function (ev) {
  state.events++;
  addFuel(SETTINGS.followFuel, ev.viewer);
  feed.push({ viewer: ev.viewer, text: 'followed! +' + SETTINGS.followFuel + '% fuel' });
  TikLive.audio.pop();
});
TikLive.on('share', function (ev) {
  state.events++;
  startNitro(SETTINGS.shareNitroMs);
  feed.push({ viewer: ev.viewer, text: 'shared! brief nitro 🔥' });
});
TikLive.on('join', function (ev) {
  state.events++;
  feed.push({ viewer: ev.viewer, text: 'joined the climb!' });
});

window.__tikliveDemoSequence = [
  { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
  { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'go go go!' }, delayMs: 200 },
  { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 200 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 300 },
  { event: { type: 'follow', viewer: { name: 'Maya', photoUrl: '' } }, delayMs: 200 },
  { event: { type: 'share', viewer: { name: 'Leo', photoUrl: '' } }, delayMs: 200 }
];

TikLive.registerGame(GAME_ID, {
  settings: SETTINGS,
  getState: function () {
    return {
      phase: state.phase, distance: Math.round(state.distance), best: state.best,
      fuel: Math.round(state.fuel), speedMps: Math.round(state.speedMps * 10) / 10,
      nitro: Date.now() < state.nitroUntil, runs: state.runs,
      donors: Object.keys(state.donors).length, flags: state.flags.length, events: state.events
    };
  },
  reset: function () { state.pendingFuel = 0; startRun(); }
});

if (SETTINGS.muted) TikLive.audio.setMuted(true);
renderDonors();
requestAnimationFrame(tick);
