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
  jumpReady: false,
  nextRock: SETTINGS.obstacleEveryM,
  impactAt: 0,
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
var likeMeter = TikLive.createLikeMeter(500, function (batch) {
  var gain = batch / SETTINGS.likesPerFuelPercent;
  if (gain > 0) addFuel(gain, null);
});
var lastTick = Date.now();
var sputterAt = 0;
var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var hazard = document.getElementById('rock-ahead');

function hillY(x) { // hill height (px above canvas bottom) at world-x metres
  return 260 + 150 * SETTINGS.hillSteepness * Math.sin(x * 0.045) + 60 * Math.sin(x * 0.11 + 1.7);
}
function slopeAt(x) {
  var d = (hillY(x + 2) - hillY(x - 2)) / 4;
  return Math.atan(d / 14) * 180 / Math.PI; // degrees, + = uphill
}

function addFuel(pct, viewer) {
  if (state.phase !== 'driving') { state.pendingFuel += pct; return; }
  state.fuel = Math.max(0, Math.min(100, state.fuel + pct));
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
  state.jumpReady = false;
  state.nextRock = SETTINGS.obstacleEveryM;
  state.impactAt = 0;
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
    // Give the queued jump enough time to reach its apex over the rock.
    var takeoff = Math.max(1.5, state.speedMps * SETTINGS.jumpDurationMs / 2000);
    if (state.jumpReady && state.fuel > 0 && state.nextRock - state.distance <= takeoff) {
      state.jumpReady = false;
      doJump();
    }
    while (SETTINGS.obstacleEveryM > 0 && state.distance >= state.nextRock) {
      state.nextRock += SETTINGS.obstacleEveryM;
      if (now < state.jumpUntil) {
        feed.push({ text: 'Rock cleared!' });
      } else {
        addFuel(-SETTINGS.obstacleFuelPenalty, null);
        state.speedMps *= .4;
        state.impactAt = now;
        TikLive.audio.thud();
        feed.push({ text: 'Hit a rock! −' + SETTINGS.obstacleFuelPenalty + '% fuel' });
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
  var rockLabel = SETTINGS.obstacleEveryM > 0 && state.phase === 'driving'
    ? 'Rock in ' + Math.max(0, Math.ceil(state.nextRock - state.distance)) + ' m' : '—';
  if (state.jumpReady) rockLabel += ' · JUMP READY';
  if (hazard.textContent !== rockLabel) hazard.textContent = rockLabel;
  promptEl.classList.toggle('hidden', !(state.phase === 'driving' && state.fuel <= 0 || state.phase === 'driving' && state.fuel < 10));
  promptEl.textContent = state.fuel <= 0 ? '⛽ OUT OF GAS — send a gift for gas!' : '⛽ LOW FUEL — gift gas to keep climbing!';
}

// ---------------------------------------------------------------- art
// Presentation only: layered parallax hills, a detailed jeep + fox driver,
// dust/exhaust/confetti particles and expression reactions. No state changes.
var fxParts = [];
var fxLastEvents = 0;
var fxLastFrame = 0;
function fxHash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function fxSpawn(x, y, vx, vy, life, size, color, shape) {
  if (fxParts.length > 220) fxParts.shift();
  fxParts.push({ x: x, y: y, vx: vx, vy: vy, life: life, max: life, size: size, color: color, shape: shape || 'dot', rot: Math.random() * 6.28, vr: (Math.random() - .5) * 9 });
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function ell(x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); }
function circ(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }

function drawCloud(x, y, s, alpha) {
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.fillStyle = '#dceefb';
  ell(x, y + 14 * s, 92 * s, 30 * s); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ell(x - 58 * s, y + 6 * s, 54 * s, 34 * s); ctx.fill();
  ell(x, y - 16 * s, 68 * s, 46 * s); ctx.fill();
  ell(x + 62 * s, y + 4 * s, 56 * s, 36 * s); ctx.fill();
  ell(x + 6 * s, y + 12 * s, 84 * s, 30 * s); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ell(x - 14 * s, y - 30 * s, 34 * s, 16 * s, -.3); ctx.fill();
  ctx.restore();
}
function drawPine(x, y, s, color, trunk) {
  ctx.fillStyle = trunk; ctx.fillRect(x - 4 * s, y - 22 * s, 8 * s, 24 * s);
  ctx.fillStyle = color;
  for (var i = 0; i < 3; i++) {
    var w = (46 - i * 11) * s, top = y - (96 - i * 26) * s, bot = y - (30 + i * 22) * s;
    ctx.beginPath(); ctx.moveTo(x - w, bot); ctx.quadraticCurveTo(x, bot - 14 * s, x + w, bot);
    ctx.lineTo(x + 7 * s, top + 26 * s); ctx.lineTo(x, top); ctx.lineTo(x - 7 * s, top + 26 * s); ctx.closePath(); ctx.fill();
  }
}
function drawBird(x, y, s, flap) {
  ctx.strokeStyle = 'rgba(30,58,95,.75)'; ctx.lineWidth = 4 * s; ctx.lineCap = 'round';
  var w = Math.sin(flap) * 9 * s;
  ctx.beginPath(); ctx.moveTo(x - 22 * s, y - w); ctx.quadraticCurveTo(x - 8 * s, y + 6 * s, x, y);
  ctx.quadraticCurveTo(x + 8 * s, y + 6 * s, x + 22 * s, y - w); ctx.stroke();
}

function draw() {
  var W = 1080, H = 1440, now = Date.now(), t = now / 1000;
  var dt = Math.min(.05, fxLastFrame ? (now - fxLastFrame) / 1000 : .016);
  fxLastFrame = now;
  var nitro = now < state.nitroUntil;
  var jumping = now < state.jumpUntil;
  var lowFuel = state.fuel < 15 && state.phase === 'driving';
  ctx.clearRect(0, 0, W, H);

  // ---- sky
  var sky = ctx.createLinearGradient(0, 0, 0, 980);
  sky.addColorStop(0, '#3d9be9'); sky.addColorStop(.42, '#79c7f2'); sky.addColorStop(.78, '#cdeffb'); sky.addColorStop(1, '#fff3c4');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // sun with slow rays + sleepy happy face
  var sunX = 892, sunY = 300;
  var glow = ctx.createRadialGradient(sunX, sunY, 40, sunX, sunY, 300);
  glow.addColorStop(0, 'rgba(255,240,170,.95)'); glow.addColorStop(.4, 'rgba(255,214,120,.45)'); glow.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 310, sunY - 310, 620, 620);
  ctx.save(); ctx.translate(sunX, sunY); ctx.rotate(reducedMotion.matches ? 0 : t * .05);
  ctx.fillStyle = 'rgba(255,205,84,.55)';
  for (var ri = 0; ri < 12; ri++) {
    ctx.rotate(Math.PI / 6);
    ctx.beginPath(); ctx.moveTo(86, -13); ctx.lineTo(138, 0); ctx.lineTo(86, 13); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  var sunG = ctx.createRadialGradient(sunX - 24, sunY - 28, 10, sunX, sunY, 84);
  sunG.addColorStop(0, '#fff8cf'); sunG.addColorStop(.7, '#ffe27a'); sunG.addColorStop(1, '#ffb84d');
  ctx.fillStyle = sunG; circ(sunX, sunY, 80); ctx.fill();
  ctx.strokeStyle = '#e8930c'; ctx.lineWidth = 5; ctx.stroke();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(sunX - 30, sunY - 12, 13, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.beginPath(); ctx.arc(sunX + 30, sunY - 12, 13, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.beginPath(); ctx.arc(sunX, sunY + 8, 26, Math.PI * .15, Math.PI * .85); ctx.stroke();
  ctx.fillStyle = 'rgba(249,115,22,.45)';
  ell(sunX - 48, sunY + 18, 14, 9); ctx.fill(); ell(sunX + 48, sunY + 18, 14, 9); ctx.fill();

  // clouds (parallax) + birds
  for (var ci = 0; ci < 6; ci++) {
    var span = 1500, cx = ((ci * 317 + fxHash(ci) * 180 - state.distance * 2.2 - (reducedMotion.matches ? 0 : t * 7)) % span + span) % span - 210;
    drawCloud(cx, 330 + fxHash(ci + 40) * 300, .75 + fxHash(ci + 80) * .8, .92);
  }
  for (var bi = 0; bi < 4; bi++) {
    var bx2 = ((bi * 430 + 200 - state.distance * 3.4 - (reducedMotion.matches ? 0 : t * 26)) % 1400 + 1400) % 1400 - 160;
    drawBird(bx2, 430 + bi * 62 + Math.sin(t * 1.3 + bi * 2) * 12, .8 + bi * .12, t * 7 + bi * 1.7);
  }

  // ---- far snow mountains
  ctx.fillStyle = '#8fb8d8';
  ctx.beginPath(); ctx.moveTo(0, 1010);
  for (var mx = 0; mx <= W; mx += 24) {
    var md = mx + state.distance * 1.6;
    ctx.lineTo(mx, 880 - 150 * Math.abs(Math.sin(md * .0042)) - 46 * Math.sin(md * .013 + 2));
  }
  ctx.lineTo(W, 1010); ctx.closePath(); ctx.fill();
  // ---- mid hills + pine forest silhouette
  var mid = ctx.createLinearGradient(0, 760, 0, 1180);
  mid.addColorStop(0, '#6db98a'); mid.addColorStop(1, '#3f8a63');
  ctx.fillStyle = mid;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (var hx = 0; hx <= W; hx += 18) {
    var hd = hx + state.distance * 3.4;
    ctx.lineTo(hx, 1010 - 118 * Math.sin(hd * .0058 + 1.2) - 40 * Math.cos(hd * .016));
  }
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  for (var pi = 0; pi < 26; pi++) {
    var pspan2 = 118, pidx = Math.floor(state.distance * 3.4 / pspan2) + pi;
    var px1 = pi * pspan2 - (state.distance * 3.4 % pspan2) + fxHash(pidx) * 44 - 60;
    var py1 = 1010 - 118 * Math.sin((px1 + state.distance * 3.4) * .0058 + 1.2) - 40 * Math.cos((px1 + state.distance * 3.4) * .016) + 26 + fxHash(pidx + 3) * 60;
    drawPine(px1, py1, .72 + fxHash(pidx + 6) * .65, pi % 3 ? '#2f7a52' : '#256b47', '#5b3a22');
  }

  // ---- main hill / meadow
  var carX = 360;
  var groundY = function (px) { return 1092 - (hillY(state.distance + (px - carX) / 6) - 260) * 1.18; };
  var ground = ctx.createLinearGradient(0, 760, 0, H);
  ground.addColorStop(0, '#9ed95e'); ground.addColorStop(.38, '#62b84f'); ground.addColorStop(.78, '#37915a'); ground.addColorStop(1, '#1f6b4a');
  ctx.fillStyle = ground;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (var gx = 0; gx <= W; gx += 10) ctx.lineTo(gx, groundY(gx));
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  // meadow light band just under the crest
  ctx.strokeStyle = 'rgba(220,252,160,.55)'; ctx.lineWidth = 16;
  ctx.beginPath();
  for (var lx = 0; lx <= W; lx += 12) { if (lx === 0) ctx.moveTo(lx, groundY(lx) + 30); else ctx.lineTo(lx, groundY(lx) + 30); }
  ctx.stroke();
  // grass texture strokes + flowers, keyed to world position
  var seg = 7; // metres per decor segment
  var firstSeg = Math.floor((state.distance - 62) / seg);
  for (var si = firstSeg; si < firstSeg + 34; si++) {
    var wx = si * seg, sx = carX + (wx - state.distance) * 6;
    if (sx < -70 || sx > W + 70) continue;
    var sy = groundY(sx), h1 = fxHash(si), h2 = fxHash(si + 500), h3 = fxHash(si + 900);
    // tuft
    ctx.strokeStyle = h1 > .5 ? '#2e8b4f' : '#57b84a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    var sway = reducedMotion.matches ? 0 : Math.sin(t * 2.2 + si) * 4;
    for (var bl = -1; bl <= 1; bl++) {
      ctx.beginPath(); ctx.moveTo(sx + bl * 9, sy + 44 + h2 * 90);
      ctx.quadraticCurveTo(sx + bl * 13 + sway, sy + 22 + h2 * 90, sx + bl * 18 + sway * 1.6, sy + 4 + h2 * 90);
      ctx.stroke();
    }
    if (h3 > .45) { // flower
      var fx0 = sx + 26, fy0 = sy + 58 + h1 * 130;
      var cols = ['#ff6b9d', '#ffd93d', '#ffffff', '#c084fc', '#ff8c42'];
      ctx.strokeStyle = '#2e8b4f'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(fx0, fy0 + 22); ctx.lineTo(fx0 + sway * .5, fy0); ctx.stroke();
      ctx.fillStyle = cols[Math.floor(h3 * 20) % cols.length];
      for (var pt = 0; pt < 5; pt++) { var pa = pt / 5 * Math.PI * 2; ell(fx0 + sway * .5 + Math.cos(pa) * 10, fy0 + Math.sin(pa) * 10, 9, 9); ctx.fill(); }
      ctx.fillStyle = '#f59e0b'; circ(fx0 + sway * .5, fy0, 7); ctx.fill();
    }
    if (h2 > .82) { // foreground pine on the meadow
      drawPine(sx - 34, sy + 66, 1.15 + h1 * .7, '#1e6b43', '#4a2f1a');
    }
  }

  // ---- dirt road
  function roadPath(dy) {
    ctx.beginPath();
    for (var rx = -20; rx <= W + 20; rx += 12) {
      var y = groundY(rx) + dy;
      if (rx === -20) ctx.moveTo(rx, y); else ctx.lineTo(rx, y);
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#6d4423'; ctx.lineWidth = 64; roadPath(6); ctx.stroke();
  var roadG = ctx.createLinearGradient(0, 800, 0, 1400);
  roadG.addColorStop(0, '#c98d54'); roadG.addColorStop(1, '#96602f');
  ctx.strokeStyle = roadG; ctx.lineWidth = 52; roadPath(2); ctx.stroke();
  // tire tracks
  ctx.strokeStyle = 'rgba(90,55,25,.5)'; ctx.lineWidth = 9; ctx.setLineDash([46, 30]); ctx.lineDashOffset = state.distance * 6;
  roadPath(-13); ctx.stroke(); roadPath(17); ctx.stroke();
  ctx.setLineDash([]);
  // worn centre dashes
  ctx.strokeStyle = 'rgba(255,244,214,.85)'; ctx.lineWidth = 7; ctx.setLineDash([34, 40]); ctx.lineDashOffset = state.distance * 6;
  roadPath(2); ctx.stroke(); ctx.setLineDash([]);
  // roadside stones
  for (var sti = firstSeg; sti < firstSeg + 34; sti++) {
    if (fxHash(sti + 1300) < .55) continue;
    var stx = carX + (sti * seg + 3 - state.distance) * 6;
    if (stx < -40 || stx > W + 40) continue;
    var sty = groundY(stx) + 40;
    ctx.fillStyle = '#9a8f7d'; ell(stx, sty, 17, 11); ctx.fill();
    ctx.fillStyle = '#c9bda6'; ell(stx - 4, sty - 4, 10, 6); ctx.fill();
  }

  // ---- distance signs every 50 m
  var firstSign = Math.max(50, Math.floor((state.distance - 60) / 50) * 50);
  for (var dm = firstSign; dm < state.distance + 140; dm += 50) {
    var dxs = carX + (dm - state.distance) * 6;
    if (dxs < -90 || dxs > W + 90) continue;
    var dys = groundY(dxs);
    ctx.fillStyle = '#7c4a21'; ctx.fillRect(dxs - 6, dys - 96, 12, 96);
    ctx.save(); ctx.translate(dxs, dys - 118); ctx.rotate(Math.sin(dm) * .03);
    ctx.fillStyle = '#fff7e0'; rr(-58, -34, 116, 66, 12); ctx.fill();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 6; ctx.stroke();
    ctx.fillStyle = '#92400e'; ctx.font = '900 38px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(dm + 'm', 0, 14);
    ctx.restore();
  }

  // ---- flags: best (gold, with arch ribbons) + viewer flags
  if (state.best > 0) {
    var bx = carX + (state.best - state.distance) * 6;
    if (bx > -120 && bx < W + 120) drawFlag(bx, groundY(bx), 'BEST ' + TikLive.fmtNum(state.best) + 'm', '#f59e0b', true, t);
  }
  state.flags.forEach(function (fl, i) {
    var fx = carX + (fl.at - state.distance) * 6;
    if (fx > -120 && fx < W + 120) drawFlag(fx, groundY(fx), fl.name, ['#ec4899', '#06b6d4', '#8b5cf6', '#f97316'][i % 4], false, t + i);
  });

  // ---- rocks with cracks, moss and a warning sign
  for (var o = state.nextRock - SETTINGS.obstacleEveryM; SETTINGS.obstacleEveryM > 0 && o <= state.distance + 200; o += SETTINGS.obstacleEveryM) {
    if (o <= 10) continue;
    var ox = carX + (o - state.distance) * 6;
    if (ox < -140 || ox > W + 140) continue;
    var oy = groundY(ox);
    // warning sign before the rock
    ctx.fillStyle = '#7c4a21'; ctx.fillRect(ox - 118, oy - 88, 10, 88);
    ctx.save(); ctx.translate(ox - 113, oy - 118); ctx.rotate(-.06);
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.moveTo(0, -42); ctx.lineTo(44, 34); ctx.lineTo(-44, 34); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 6; ctx.stroke();
    ctx.fillStyle = '#92400e'; ctx.font = '900 52px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', 0, 28);
    ctx.restore();
    ctx.fillStyle = 'rgba(20,40,30,.35)'; ell(ox, oy + 8, 74, 15); ctx.fill();
    var rockG = ctx.createLinearGradient(ox - 60, oy - 110, ox + 60, oy);
    rockG.addColorStop(0, '#b8b0a4'); rockG.addColorStop(.55, '#857c6e'); rockG.addColorStop(1, '#5d554a');
    ctx.fillStyle = rockG;
    ctx.beginPath();
    ctx.moveTo(ox - 66, oy + 4); ctx.lineTo(ox - 52, oy - 58); ctx.lineTo(ox - 18, oy - 104);
    ctx.lineTo(ox + 30, oy - 96); ctx.lineTo(ox + 62, oy - 48); ctx.lineTo(ox + 68, oy + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.moveTo(ox - 52, oy - 58); ctx.lineTo(ox - 18, oy - 104); ctx.lineTo(ox + 6, oy - 92); ctx.lineTo(ox - 26, oy - 44); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(40,34,28,.55)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ox - 8, oy - 92); ctx.lineTo(ox + 4, oy - 58); ctx.lineTo(ox - 10, oy - 30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox + 30, oy - 80); ctx.lineTo(ox + 22, oy - 46); ctx.stroke();
    ctx.fillStyle = '#4d9e57';
    ell(ox - 34, oy - 66, 20, 10, -.4); ctx.fill(); ell(ox + 38, oy - 34, 16, 9, .3); ctx.fill();
    // grumpy rock face
    ctx.fillStyle = '#3f382f'; circ(ox - 14, oy - 56, 6); ctx.fill(); circ(ox + 18, oy - 56, 6); ctx.fill();
    ctx.strokeStyle = '#3f382f'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(ox - 24, oy - 72); ctx.lineTo(ox - 4, oy - 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox + 28, oy - 72); ctx.lineTo(ox + 8, oy - 64); ctx.stroke();
    ctx.beginPath(); ctx.arc(ox + 2, oy - 22, 13, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  }

  // ---- particles: spawn from wheels / exhaust, burst on new events
  var carY = groundY(carX);
  var jumpH = 0;
  if (jumping) {
    var jp = 1 - (state.jumpUntil - now) / SETTINGS.jumpDurationMs;
    jumpH = Math.sin(jp * Math.PI) * 240;
  }
  if (!reducedMotion.matches && state.phase === 'driving' && state.speedMps > 2) {
    if (Math.random() < .75) fxSpawn(carX - 96, carY - jumpH - 8, -140 - Math.random() * 160 - state.speedMps * 6, -40 - Math.random() * 90, .55 + Math.random() * .4, 9 + Math.random() * 15, 'rgba(214,178,128,.75)');
    if (Math.random() < (nitro ? .95 : .4)) fxSpawn(carX - 178, carY - jumpH - 52, -220 - Math.random() * 140, -26 - Math.random() * 40, .5 + Math.random() * .35, nitro ? 13 : 10, nitro ? 'rgba(125,211,252,.8)' : 'rgba(226,232,240,.75)');
    if (lowFuel && Math.random() < .5) fxSpawn(carX + 120, carY - jumpH - 150, -30, -110 - Math.random() * 60, .9, 15 + Math.random() * 12, 'rgba(71,85,105,.6)');
  }
  if (state.events !== fxLastEvents) {
    if (fxLastEvents && state.phase === 'driving') {
      var cols2 = ['#ff6b9d', '#ffd93d', '#4ade80', '#38bdf8', '#c084fc'];
      for (var bi2 = 0; bi2 < 16; bi2++) {
        fxSpawn(carX + (Math.random() - .5) * 160, carY - jumpH - 190, (Math.random() - .5) * 330, -190 - Math.random() * 230, .85 + Math.random() * .5, 8 + Math.random() * 7, cols2[bi2 % cols2.length], 'confetti');
      }
    }
    fxLastEvents = state.events;
  }
  fxParts = fxParts.filter(function (p) { return p.life > 0; });
  fxParts.forEach(function (p) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.shape === 'confetti' ? 520 : -60) * dt; p.rot += p.vr * dt;
    var a = Math.max(0, Math.min(1, p.life / p.max));
    ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
    if (p.shape === 'confetti') ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    else { circ(0, 0, p.size * (1.6 - a * .6)); ctx.fill(); }
    ctx.restore();
  });

  // nitro speed lines
  if (nitro && !reducedMotion.matches) {
    ctx.strokeStyle = 'rgba(255,255,255,.24)'; ctx.lineCap = 'round';
    for (var sli = 0; sli < 6; sli++) {
      var sly = carY - jumpH - 30 - fxHash(sli + Math.floor(t * 9)) * 300;
      var slx = fxHash(sli * 7 + Math.floor(t * 9)) * 620;
      ctx.lineWidth = 5 + fxHash(sli) * 5;
      ctx.beginPath(); ctx.moveTo(slx, sly); ctx.lineTo(slx + 90 + fxHash(sli + 3) * 110, sly); ctx.stroke();
    }
  }

  drawJeep(carX, carY, jumpH, t, nitro, jumping, lowFuel);

  if (lowFuel) {
    ctx.fillStyle = 'rgba(220,38,38,' + (0.07 + 0.045 * Math.sin(now / 200)) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}

function drawFlag(x, y, label, color, isBest, t) {
  var wave = reducedMotion.matches ? 0 : Math.sin(t * 6 + x * .02) * 7;
  ctx.fillStyle = 'rgba(20,40,30,.3)'; ell(x + 8, y + 8, 34, 9); ctx.fill();
  ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x, y - 168); ctx.stroke();
  ctx.fillStyle = isBest ? '#fbbf24' : '#fff';
  circ(x, y - 176, isBest ? 15 : 10); ctx.fill();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3; ctx.stroke();
  // waving pennant
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + 4, y - 168);
  ctx.quadraticCurveTo(x + 62, y - 176 + wave, x + 118, y - 152 + wave * 1.5);
  ctx.quadraticCurveTo(x + 60, y - 132 + wave, x + 4, y - 118);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.4)';
  ctx.beginPath(); ctx.moveTo(x + 4, y - 168); ctx.quadraticCurveTo(x + 62, y - 176 + wave, x + 118, y - 152 + wave * 1.5);
  ctx.quadraticCurveTo(x + 60, y - 156 + wave, x + 4, y - 148); ctx.closePath(); ctx.fill();
  if (isBest) { ctx.fillStyle = '#fff7d6'; ctx.font = '30px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★', x + 42, y - 132 + wave); }
  // name plate
  ctx.font = '900 30px system-ui, sans-serif';
  var label2 = label.slice(0, 16), tw = Math.min(300, ctx.measureText(label2).width + 34);
  ctx.fillStyle = isBest ? '#92400e' : 'rgba(15,42,67,.88)';
  var plateX = Math.max(8, Math.min(1080 - tw - 8, x - 8));
  rr(plateX, y - 262, tw, 48, 14); ctx.fill();
  ctx.strokeStyle = isBest ? '#fbbf24' : 'rgba(255,255,255,.75)'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
  ctx.fillText(label2, plateX + 17, y - 228);
}

function drawJeep(carX, carY, jumpH, t, nitro, jumping, lowFuel) {
  var now = Date.now();
  var age = now - state.impactAt;
  var impact = !reducedMotion.matches && age < 440 ? Math.sin(age / 24) * 9 * (1 - age / 440) : 0;
  var bounce = reducedMotion.matches || jumping ? 0 : Math.sin(t * (4 + state.speedMps * .55)) * Math.min(5, state.speedMps * .22);
  var tilt = -state.slopeDeg * 0.011 + (jumping ? -.1 : 0);
  // shadow
  ctx.fillStyle = 'rgba(18,46,34,.42)';
  ell(carX, carY + 10, Math.max(86, 196 - jumpH * .34), 24); ctx.fill();

  ctx.save();
  ctx.translate(carX, carY - jumpH + impact + bounce);
  ctx.rotate(tilt);
  ctx.scale(1.62, 1.62); // jeep drawn in a ~230px local box, rendered ~370px wide

  // nitro flame (layered, flickering)
  if (nitro) {
    var fl = reducedMotion.matches ? 62 : 58 + Math.sin(t * 42) * 16 + Math.random() * 14;
    var layers = [['#2563eb', 1], ['#38bdf8', .74], ['#f97316', .5], ['#fde68a', .3]];
    layers.forEach(function (L) {
      ctx.fillStyle = L[0];
      ctx.beginPath();
      ctx.moveTo(-104, -44);
      ctx.quadraticCurveTo(-104 - fl * L[1] * .6, -58, -104 - fl * L[1] - 34, -34);
      ctx.quadraticCurveTo(-104 - fl * L[1] * .6, -12, -104, -24);
      ctx.closePath(); ctx.fill();
    });
  }
  // exhaust pipe
  ctx.fillStyle = '#475569'; rr(-112, -42, 26, 13, 5); ctx.fill();
  ctx.fillStyle = '#1e293b'; ell(-110, -35, 5, 6); ctx.fill();

  // spare tire on the back
  ctx.save(); ctx.translate(-104, -86); ctx.rotate(state.distance * .2);
  ctx.fillStyle = '#17202e'; circ(0, 0, 27); ctx.fill();
  ctx.strokeStyle = '#3c4a5e'; ctx.lineWidth = 5; circ(0, 0, 19); ctx.stroke();
  ctx.fillStyle = '#cbd5e1'; circ(0, 0, 9); ctx.fill();
  ctx.restore();
  // jerry can
  ctx.fillStyle = '#dc2626'; rr(-96, -128, 30, 38, 6); ctx.fill();
  ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-90, -120); ctx.lineTo(-72, -98); ctx.moveTo(-72, -120); ctx.lineTo(-90, -98); ctx.stroke();
  ctx.fillStyle = '#facc15'; rr(-88, -138, 14, 12, 3); ctx.fill();

  // body
  var paint = ctx.createLinearGradient(0, -118, 0, -18);
  paint.addColorStop(0, '#ffb26b'); paint.addColorStop(.3, '#f4603a'); paint.addColorStop(.78, '#d63a34'); paint.addColorStop(1, '#9c2b3e');
  ctx.fillStyle = paint;
  ctx.beginPath();
  ctx.moveTo(-98, -30); ctx.lineTo(-100, -78); ctx.quadraticCurveTo(-100, -92, -84, -92);
  ctx.lineTo(-38, -92); ctx.lineTo(34, -92);           // cabin base / hood line start
  ctx.quadraticCurveTo(84, -90, 104, -70);             // hood slope
  ctx.quadraticCurveTo(116, -56, 112, -38);
  ctx.lineTo(108, -28); ctx.quadraticCurveTo(60, -20, 0, -22);
  ctx.lineTo(-84, -24); ctx.quadraticCurveTo(-98, -24, -98, -30);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,20,20,.55)'; ctx.lineWidth = 4; ctx.stroke();
  // cream side stripe + door outline + handle
  ctx.fillStyle = '#fff1cf';
  ctx.beginPath(); ctx.moveTo(-98, -58); ctx.lineTo(110, -50); ctx.lineTo(109, -38); ctx.lineTo(-98, -44); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,20,20,.5)'; ctx.lineWidth = 3.5;
  rr(-30, -90, 62, 58, 9); ctx.stroke();
  ctx.fillStyle = '#7f1d1d'; rr(14, -76, 15, 6, 3); ctx.fill();
  // mud splatter
  ctx.fillStyle = 'rgba(101,62,28,.65)';
  [[-78, -34, 9], [-58, -27, 6], [72, -30, 8], [92, -40, 6], [40, -26, 5]].forEach(function (m) { ell(m[0], m[1], m[2], m[2] * .6); ctx.fill(); });
  // grille + headlight + bumper
  ctx.fillStyle = '#334155'; rr(96, -66, 17, 30, 6); ctx.fill();
  ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3;
  for (var gi = 0; gi < 3; gi++) { ctx.beginPath(); ctx.moveTo(99, -58 + gi * 9); ctx.lineTo(110, -58 + gi * 9); ctx.stroke(); }
  var lamp = ctx.createRadialGradient(92, -78, 2, 92, -78, 15);
  lamp.addColorStop(0, '#fffbe0'); lamp.addColorStop(1, '#fbbf24');
  ctx.fillStyle = lamp; circ(90, -78, 13); ctx.fill();
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.stroke();
  if (nitro || lowFuel) { // headlight beam glow
    ctx.fillStyle = 'rgba(253,224,71,.20)';
    ctx.beginPath(); ctx.moveTo(100, -86); ctx.lineTo(196, -58); ctx.lineTo(196, -6); ctx.lineTo(100, -68); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#e2e8f0'; rr(88, -30, 34, 13, 6); ctx.fill();
  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#e2e8f0'; rr(-116, -32, 26, 12, 6); ctx.fill(); ctx.stroke();

  // roll cage + windshield
  ctx.strokeStyle = '#26313f'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-66, -90); ctx.lineTo(-58, -150); ctx.quadraticCurveTo(-56, -162, -42, -162);
  ctx.lineTo(18, -162); ctx.quadraticCurveTo(32, -162, 36, -148); ctx.lineTo(42, -90); ctx.stroke();
  ctx.fillStyle = 'rgba(186,230,253,.5)';
  ctx.beginPath(); ctx.moveTo(20, -158); ctx.lineTo(34, -146); ctx.lineTo(40, -94); ctx.lineTo(22, -94); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(27, -148); ctx.lineTo(35, -104); ctx.stroke();

  drawDriver(t, nitro, jumping, lowFuel);

  // roof flag (latest flag viewer) — waving
  if (state.flags.length) {
    var wv = reducedMotion.matches ? 0 : Math.sin(t * 9) * 5;
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-44, -160); ctx.lineTo(-44, -204); ctx.stroke();
    ctx.fillStyle = '#ec4899';
    ctx.beginPath(); ctx.moveTo(-44, -204);
    ctx.quadraticCurveTo(-16, -210 + wv, 12, -196 + wv);
    ctx.quadraticCurveTo(-16, -186 + wv, -44, -182); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★', -28, -189 + wv * .6);
  }

  // wheel arches + wheels with tread, hubcap, suspension
  [-62, 62].forEach(function (x) {
    ctx.fillStyle = '#5b2333';
    ctx.beginPath(); ctx.arc(x, -26, 40, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff1cf'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(x, -26, 40, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
  });
  [-62, 62].forEach(function (x) {
    ctx.save(); ctx.translate(x, -26);
    ctx.rotate(state.distance * 6 / 30);
    ctx.fillStyle = '#141c28'; circ(0, 0, 31); ctx.fill();
    ctx.fillStyle = '#2b3648';
    for (var ti = 0; ti < 10; ti++) { ctx.save(); ctx.rotate(ti / 10 * Math.PI * 2); rr(22, -6, 10, 12, 3); ctx.fill(); ctx.restore(); }
    var hub = ctx.createRadialGradient(-5, -6, 2, 0, 0, 19);
    hub.addColorStop(0, '#f8fafc'); hub.addColorStop(.7, '#cbd5e1'); hub.addColorStop(1, '#7d8ea3');
    ctx.fillStyle = hub; circ(0, 0, 18); ctx.fill();
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#f4603a';
    for (var spi = 0; spi < 5; spi++) { ctx.save(); ctx.rotate(spi / 5 * Math.PI * 2); rr(4, -4, 12, 8, 3); ctx.fill(); ctx.restore(); }
    ctx.fillStyle = '#334155'; circ(0, 0, 6); ctx.fill();
    ctx.restore();
  });
  ctx.restore();
}

function drawDriver(t, nitro, jumping, lowFuel) {
  // Fox driver: ears, cap + goggles, scarf, jacket, paws on the wheel.
  var bob = reducedMotion.matches ? 0 : Math.sin(t * 5.2) * 2.2;
  var blink = (t % 3.4) > 3.24 && !nitro;
  ctx.save(); ctx.translate(-8, bob);
  // scarf tails fluttering behind
  var flut = reducedMotion.matches ? 0 : Math.sin(t * 11) * 7;
  var scarfLen = nitro ? 46 : 28;
  ctx.fillStyle = '#0ea5b7';
  ctx.beginPath(); ctx.moveTo(-24, -104);
  ctx.quadraticCurveTo(-24 - scarfLen * .6, -122 + flut, -24 - scarfLen, -116 + flut * 1.5);
  ctx.quadraticCurveTo(-24 - scarfLen * .55, -104 + flut, -22, -98);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#facc15';
  ctx.beginPath(); ctx.moveTo(-24 - scarfLen, -116 + flut * 1.5); ctx.lineTo(-30 - scarfLen, -104 + flut * 1.5); ctx.lineTo(-16 - scarfLen * .82, -108 + flut); ctx.closePath(); ctx.fill();
  // jacket torso
  var jacket = ctx.createLinearGradient(0, -108, 0, -58);
  jacket.addColorStop(0, '#2f9e6e'); jacket.addColorStop(1, '#17714c');
  ctx.fillStyle = jacket;
  ctx.beginPath(); ctx.moveTo(-30, -58); ctx.quadraticCurveTo(-34, -102, -12, -108);
  ctx.lineTo(14, -106); ctx.quadraticCurveTo(30, -100, 28, -58); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#facc15'; ctx.fillRect(-4, -106, 7, 48); // zip
  ctx.fillStyle = '#fff7d6'; // collar
  ctx.beginPath(); ctx.moveTo(-16, -108); ctx.lineTo(0, -92); ctx.lineTo(16, -106); ctx.lineTo(8, -112); ctx.lineTo(-8, -112); ctx.closePath(); ctx.fill();
  // arm to steering wheel (or both paws up when jumping)
  ctx.strokeStyle = '#17714c'; ctx.lineWidth = 15; ctx.lineCap = 'round';
  if (jumping) {
    ctx.beginPath(); ctx.moveTo(16, -96); ctx.quadraticCurveTo(38, -128, 34, -152); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-20, -96); ctx.quadraticCurveTo(-42, -124, -38, -148); ctx.stroke();
    ctx.fillStyle = '#f59e0b'; circ(34, -156, 10); ctx.fill(); circ(-38, -152, 10); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(16, -94); ctx.quadraticCurveTo(36, -92, 42, -78); ctx.stroke();
    ctx.fillStyle = '#f59e0b'; circ(43, -76, 9); ctx.fill();
  }
  // steering wheel
  ctx.strokeStyle = '#26313f'; ctx.lineWidth = 7;
  circ(46, -80, 19); ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(46, -80); ctx.lineTo(46, -62); ctx.moveTo(46, -80); ctx.lineTo(30, -88); ctx.moveTo(46, -80); ctx.lineTo(62, -88); ctx.stroke();
  ctx.fillStyle = '#facc15'; circ(46, -80, 6); ctx.fill();

  // head
  var hx = 0, hy = -132;
  // ears
  [[-24, -.5], [22, .45]].forEach(function (e) {
    ctx.save(); ctx.translate(hx + e[0], hy - 20); ctx.rotate(e[1] + (nitro ? -.35 : 0));
    ctx.fillStyle = '#e86a17';
    ctx.beginPath(); ctx.moveTo(-13, 8); ctx.quadraticCurveTo(-10, -34, 2, -44); ctx.quadraticCurveTo(14, -30, 13, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath(); ctx.moveTo(-6, -18); ctx.quadraticCurveTo(-4, -34, 2, -40); ctx.quadraticCurveTo(8, -28, 7, -16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd9b0';
    ctx.beginPath(); ctx.moveTo(-7, 4); ctx.quadraticCurveTo(-5, -20, 1, -28); ctx.quadraticCurveTo(8, -16, 7, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
  });
  var fur = ctx.createRadialGradient(hx - 12, hy - 16, 8, hx, hy, 42);
  fur.addColorStop(0, '#ffb26b'); fur.addColorStop(.65, '#f5821f'); fur.addColorStop(1, '#d95f0e');
  ctx.fillStyle = fur; ell(hx, hy, 36, 34); ctx.fill();
  // cheek fluff
  ctx.fillStyle = '#f5821f';
  ctx.beginPath(); ctx.moveTo(hx - 34, hy + 2); ctx.lineTo(hx - 46, hy + 16); ctx.lineTo(hx - 30, hy + 18); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx + 34, hy + 2); ctx.lineTo(hx + 46, hy + 16); ctx.lineTo(hx + 30, hy + 18); ctx.closePath(); ctx.fill();
  // cream muzzle
  ctx.fillStyle = '#fff3dd'; ell(hx + 8, hy + 16, 24, 17); ctx.fill();
  ell(hx - 16, hy + 18, 13, 10); ctx.fill();
  // nose + mouth by mood
  ctx.fillStyle = '#40231a'; ell(hx + 24, hy + 8, 8, 6.5); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.7)'; ell(hx + 21, hy + 5, 3, 2.2); ctx.fill();
  ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  if (nitro || jumping) { // open grin with tongue
    ctx.fillStyle = '#8a3324';
    ctx.beginPath(); ctx.arc(hx + 12, hy + 16, 13, Math.PI * .05, Math.PI * .95); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff8fa3'; ell(hx + 12, hy + 25, 8, 5); ctx.fill();
    ctx.fillStyle = '#fff'; rr(hx + 2, hy + 15, 20, 6, 3); ctx.fill();
  } else if (lowFuel) { // worried wobble
    ctx.beginPath(); ctx.moveTo(hx + 2, hy + 26);
    ctx.quadraticCurveTo(hx + 8, hy + 20, hx + 14, hy + 26);
    ctx.quadraticCurveTo(hx + 20, hy + 31, hx + 26, hy + 25); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(hx + 13, hy + 15, 11, Math.PI * .12, Math.PI * .8); ctx.stroke();
  }
  // eyes + brows
  ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 5;
  if (lowFuel) {
    ctx.beginPath(); ctx.moveTo(hx - 24, hy - 22); ctx.lineTo(hx - 8, hy - 15); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + 26, hy - 22); ctx.lineTo(hx + 12, hy - 15); ctx.stroke();
  } else if (nitro) {
    ctx.beginPath(); ctx.moveTo(hx - 24, hy - 16); ctx.lineTo(hx - 8, hy - 21); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + 12, hy - 21); ctx.lineTo(hx + 26, hy - 16); ctx.stroke();
  }
  [[hx - 15], [hx + 17]].forEach(function (e) {
    if (blink) {
      ctx.strokeStyle = '#40231a'; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(e[0] - 8, hy - 6); ctx.quadraticCurveTo(e[0], hy - 1, e[0] + 8, hy - 6); ctx.stroke();
    } else {
      ctx.fillStyle = '#fff'; ell(e[0], hy - 7, 9.5, 11); ctx.fill();
      ctx.fillStyle = '#40231a'; ell(e[0] + (nitro ? 3.5 : 2), hy - 6, 5.2, 6.8); ctx.fill();
      ctx.fillStyle = '#fff'; circ(e[0] + 4, hy - 10, 2.4); ctx.fill();
    }
  });
  // blush + freckles
  ctx.fillStyle = 'rgba(244,114,182,.5)'; ell(hx - 27, hy + 10, 8, 5.5); ctx.fill();
  ctx.fillStyle = 'rgba(124,45,18,.55)';
  [[-4, 12], [2, 15], [30, 16]].forEach(function (f) { circ(hx + f[0], hy + f[1], 1.8); ctx.fill(); });
  // cap with brim + badge, goggles pushed up
  ctx.fillStyle = '#0e7490';
  ctx.beginPath(); ctx.arc(hx, hy - 16, 35, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(hx, hy - 34, hx - 35, hy - 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#155e75'; ell(hx + 34, hy - 20, 22, 7, .12); ctx.fill();
  ctx.fillStyle = '#facc15'; circ(hx, hy - 46, 7); ctx.fill();
  ctx.font = '900 15px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#92400e'; ctx.fillText('★', hx, hy - 41);
  ctx.strokeStyle = '#26313f'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(hx - 33, hy - 26); ctx.quadraticCurveTo(hx, hy - 40, hx + 33, hy - 26); ctx.stroke();
  [-16, 16].forEach(function (gx2) {
    ctx.fillStyle = 'rgba(125,211,252,.85)'; circ(hx + gx2, hy - 33, 12.5); ctx.fill();
    ctx.strokeStyle = '#26313f'; ctx.lineWidth = 4.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(hx + gx2 - 6, hy - 40); ctx.lineTo(hx + gx2 + 3, hy - 28); ctx.stroke();
  });
  ctx.restore();
}

// ---------------------------------------------------------------- events
TikLive.on('gift', function (ev) {
  state.events++;
  var tier = ev.tier || TikLive.tier(ev.coins);
  queue.push({ run: function () {
    if (tier === 'small') { addFuel(SETTINGS.gasGiftFuel, ev.viewer); feed.push({ viewer: ev.viewer, text: '⛽ +' + SETTINGS.gasGiftFuel + '% gas!' }); TikLive.audio.pop(); }
    else if (tier === 'medium') { startNitro(SETTINGS.nitroDurationMs); state.jumpReady = true; feed.push({ viewer: ev.viewer, text: 'Nitro on · jump armed for the next rock!' }); }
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
      jumpReady: state.jumpReady, nextRock: state.nextRock,
      nitro: Date.now() < state.nitroUntil, runs: state.runs,
      donors: Object.keys(state.donors).length, flags: state.flags.length, events: state.events
    };
  },
  reset: function () { state.pendingFuel = 0; startRun(); }
});

if (SETTINGS.muted) TikLive.audio.setMuted(true);
renderDonors();
requestAnimationFrame(tick);

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 292, shape: 'streak', physics: 'gravity', likeY: 1400,
  colors: ['#fb923c','#fde047','#ffffff','#a7f3d0'],
  mascot: {x:928,y:1320,r:78,body:'#fed7aa',accent:'#ea580c',kind:'helmet',label:'DRIVER'},
  reactSel: '#scene', muteBtn: true,
  teach: ['Small gift = +20% fuel!','Medium gift = NITRO + JUMP!','Big gift = FULL TANK!','Comment = plant YOUR flag!'],
  target: function(){ return {x:420,y:980}; },
  label: function(ev){
    if (ev.type==='gift') return ev.tier==='large'?'⛽ FULL TANK!':ev.tier==='medium'?'🔥 NITRO + JUMP!':'⛽ +20% FUEL!';
    if (ev.type==='follow') return '⛽ +5% FUEL!';
    if (ev.type==='share') return '🔥 MINI NITRO!';
    if (ev.type==='comment') return '🚩 '+ev.viewer.name;
    if (ev.type==='like') return '⛽ TRICKLE…';
    return null; },
  hero: function(s){ return {text:'🏎️ {v}m'+(s.best?' · BEST '+s.best+'m':''), value:s.distance||0}; },
  tension: function(s){
    if (s.phase==='results') return null;
    if ((s.fuel||100)<18) return '⛽ FUEL CRITICAL — '+s.fuel+'%! GIFT GAS!';
    if (s.best>100&&s.distance<s.best&&s.best-s.distance<60)
      return '🏁 '+(s.best-s.distance)+'m FROM THE RECORD!';
    if (s.nitro) return '🔥 NITRO BURNING — '+Math.round(s.speedMps||0)+' m/s!';
    if (s.nextRock!=null&&s.nextRock<25&&s.nextRock>0) return '🪨 ROCK AHEAD — JUMP GIFT?!';
    return null; },
  rank: null,
  watch: function(s,p){
    if (s.phase==='results'&&p.phase!=='results')
      return {celebrate:[(s.distance>=(s.best||0)&&s.distance>0?'🏆 NEW RECORD!':'🏁 RUN OVER'),
        'Distance: '+(s.distance||0)+'m · Best: '+(s.best||0)+'m · Donors: '+(s.donors||0)+
        '. New run in 10s — gift gas to go further!']};
    if (Math.floor((s.distance||0)/500)>Math.floor((p.distance||0)/500)&&(s.distance||0)>=500)
      return {toast:'🏁 '+(Math.floor(s.distance/500)*500)+'m MARKER!', mood:'excited'};
    return null; }
};
  var stage = document.getElementById('stage');
  if (!stage || !window.TikLive) return;
  function $(s){ return document.querySelector(s); }
  function clamp(v,a,b){ return v<a?a:v>b?b:v; }
  function rnd(a,b){ return a+Math.random()*(b-a); }
  function fmt(n){ return Math.round(n).toLocaleString('en-US'); }
  function state(){ try { return window.__tiklive.state()||{}; } catch(e){ return {}; } }

  /* ---------- DOM: hero pill, combo badge, rank toast, recap, flash, mute ---------- */
  var cv = document.createElement('canvas'); cv.width=1080; cv.height=1920; cv.className='p2-cv';
  stage.appendChild(cv);
  var ctx = cv.getContext('2d');
  var pill = document.createElement('div'); pill.className='p2-pill'; pill.style.top=CFG.heroTop+'px';
  pill.innerHTML='<span class="p2-pill-dot"></span><span class="p2-pill-txt"></span>';
  stage.appendChild(pill);
  var pillTxt = pill.querySelector('.p2-pill-txt');
  var comboEl = document.createElement('div'); comboEl.className='p2-combo'; comboEl.style.top=(CFG.heroTop+92)+'px';
  comboEl.innerHTML='<div class="p2-combo-n"></div><div class="p2-combo-bar"><i></i></div>';
  stage.appendChild(comboEl);
  var toast = document.createElement('div'); toast.className='p2-toast'; toast.style.top=(CFG.heroTop+92)+'px';
  stage.appendChild(toast);
  var recap = document.createElement('div'); recap.className='p2-recap'; recap.hidden=true;
  stage.appendChild(recap);
  var flash = document.createElement('div'); flash.className='p2-flash'; stage.appendChild(flash);
  if (CFG.muteBtn) {
    var mb=document.createElement('button'); mb.className='p2-mute'; mb.type='button';
    mb.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mb.title='Sound on/off';
    mb.addEventListener('click',function(){ TikLive.audio.setMuted(!TikLive.audio.isMuted());
      mb.textContent=TikLive.audio.isMuted()?'🔇':'🔊'; if(!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    stage.appendChild(mb);
  }

  /* ---------- particles / floaters / windup rings ---------- */
  var parts=[], floats=[], rings=[], ambient=[];
  var PHYS = CFG.physics; // gravity|flutter|bounce|magnet|rise
  for (var i=0;i<20;i++) ambient.push({x:rnd(0,1080),y:rnd(CFG.heroTop,CFG.heroTop+980),s:rnd(4,13),v:rnd(8,26),
    ph:rnd(0,6.28),far:i<13,col:CFG.colors[i%CFG.colors.length]});
  function burst(x,y,n,power,shape){
    for (var i=0;i<n && parts.length<340;i++){
      var a=rnd(0,6.283), sp=rnd(power*0.25,power);
      parts.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-power*0.35,s:rnd(5,14),
        rot:rnd(0,6.28),vr:rnd(-6,6),life:rnd(0.7,1.5),age:0,ph:rnd(0,6.28),
        col:CFG.colors[(Math.random()*CFG.colors.length)|0],shape:shape||CFG.shape});
    }
  }
  function confettiRain(n){
    for (var i=0;i<n;i++) parts.push({x:rnd(0,1080),y:rnd(-420,-20),vx:rnd(-40,40),vy:rnd(60,220),
      s:rnd(8,18),rot:rnd(0,6.28),vr:rnd(-8,8),life:rnd(2.2,3.6),age:0,ph:rnd(0,6.28),
      col:CFG.colors[(Math.random()*CFG.colors.length)|0],shape:'confetti',rain:true});
  }
  function floatText(x,y,text,col,size){
    floats.push({x:clamp(x+((floats.length%3)-1)*130,220,860),y:y-(floats.length%3)*64,text:text,col:col||'#fff',size:size||46,age:0,life:1.45});
    if (floats.length>4) floats.shift();
  }
  function drawShape(p,alpha){
    ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.rot); ctx.globalAlpha=alpha;
    ctx.fillStyle=p.col; ctx.strokeStyle=p.col; var s=p.s;
    ctx.beginPath();
    if (p.shape==='star'){ for(var k=0;k<10;k++){var r=k%2?s*0.45:s,a=k*Math.PI/5-Math.PI/2;
        k?ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r):ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r);} ctx.closePath(); ctx.fill(); }
    else if (p.shape==='coin'){ ctx.ellipse(0,0,s*Math.abs(Math.cos(p.rot*2))*0.9+2,s,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(-s*0.3,-s*0.35,s*0.22,s*0.34,0,0,6.29); ctx.fill(); }
    else if (p.shape==='bill'||p.shape==='paper'||p.shape==='confetti'||p.shape==='flag'){
      ctx.fillRect(-s,-s*0.58,s*2,s*1.16);
      if(p.shape==='bill'){ctx.fillStyle='rgba(255,255,255,.75)';ctx.beginPath();ctx.arc(0,0,s*0.34,0,6.29);ctx.fill();}
      if(p.shape==='paper'){ctx.fillStyle='rgba(0,0,0,.25)';ctx.fillRect(-s*0.7,-s*0.3,s*1.4,3);ctx.fillRect(-s*0.7,0,s*1.1,3);} }
    else if (p.shape==='leaf'){ ctx.moveTo(-s,s*0.5); ctx.quadraticCurveTo(-s,-s,s*1.3,-s*0.5);
      ctx.quadraticCurveTo(s*0.8,s*1.1,-s,s*0.5); ctx.fill(); }
    else if (p.shape==='heart'){ ctx.moveTo(0,s*0.9); ctx.bezierCurveTo(-2.2*s,-s*0.6,-s*0.6,-1.7*s,0,-s*0.65);
      ctx.bezierCurveTo(s*0.6,-1.7*s,2.2*s,-s*0.6,0,s*0.9); ctx.fill(); }
    else if (p.shape==='streak'){ ctx.ellipse(0,0,s*2.6,s*0.34,0,0,6.29); ctx.fill(); }
    else { ctx.arc(0,0,s,0,6.29); ctx.fill(); // ball / bubble / dot
      ctx.fillStyle='rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(-s*0.34,-s*0.36,s*0.28,0,6.29); ctx.fill(); }
    ctx.restore();
  }

  /* ---------- reactor mascot: expressions, look-at, idle variety, squash ---------- */
  var M = CFG.mascot; // {x,y,r,body,accent,kind,label} or null
  var mood='idle', moodUntil=0, lookX=0, lookY=0, lookTX=0, lookTY=0, squash=0, squashV=0;
  var nextIdleAct=Date.now()+rnd(3500,7000), idleAct='', idleActUntil=0;
  function setMood(m,ms){ mood=m; moodUntil=Date.now()+(ms||1400); }
  function drawMascot(now){
    if (!M) return;
    var t=now/1000, bob=Math.sin(t*2.1)*5;
    if (now>moodUntil && mood!=='idle') mood='idle';
    if (mood==='idle' && now>nextIdleAct){ idleAct=['yawn','lookL','lookR','hop','spin'][(Math.random()*5)|0];
      idleActUntil=now+1100; nextIdleAct=now+rnd(4000,8000); }
    var acting = mood==='idle' && now<idleActUntil;
    if (acting && idleAct==='hop') bob-=Math.abs(Math.sin((idleActUntil-now)/1100*Math.PI))*26;
    lookX+=(lookTX-lookX)*0.08; lookY+=(lookTY-lookY)*0.08;
    if (acting && idleAct==='lookL'){lookTX=-1;lookTY=0;} else if (acting && idleAct==='lookR'){lookTX=1;lookTY=0;}
    else if (now-lastEventAt>2600){ lookTX=Math.sin(t*0.5)*0.7; lookTY=Math.cos(t*0.37)*0.4; }
    squashV += (-squash*0.22 - squashV*0.16); squash += squashV; // spring follow-through
    var sy=1+squash, sx=1-squash*0.62, r=M.r;
    ctx.save(); ctx.translate(M.x,M.y+bob); ctx.scale(sx,sy);
    if (acting && idleAct==='spin') ctx.rotate(Math.sin((idleActUntil-now)/1100*Math.PI)*0.35);
    if (mood==='dizzy') ctx.rotate(Math.sin(t*14)*0.09);
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(0,r*1.04,r*0.86,r*0.2,0,0,6.29); ctx.fill();
    // body
    ctx.fillStyle=M.body; ctx.strokeStyle='rgba(0,0,0,.35)'; ctx.lineWidth=4;
    ctx.beginPath();
    if (M.kind==='phone'||M.kind==='printer') { var w=r*1.35,h=r*1.7;
      ctx.roundRect(-w/2,-h/2,w,h,r*0.32); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.92)'; ctx.beginPath(); ctx.roundRect(-w/2+9,-h/2+14,w-18,h-44,r*0.22); ctx.fill();
    } else { ctx.arc(0,0,r,0,6.29); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.9)'; ctx.beginPath(); ctx.ellipse(0,r*0.18,r*0.68,r*0.6,0,0,6.29); ctx.fill(); }
    // themed accessory
    ctx.fillStyle=M.accent; ctx.strokeStyle=M.accent;
    if (M.kind==='headband'){ ctx.fillRect(-r,-r*0.78,r*2,r*0.34);
      ctx.beginPath(); ctx.moveTo(r*0.8,-r*0.62); ctx.lineTo(r*1.35,-r*0.3); ctx.lineTo(r*0.85,-r*0.28); ctx.fill(); }
    else if (M.kind==='helmet'){ ctx.beginPath(); ctx.arc(0,-r*0.18,r*1.02,Math.PI,0); ctx.fill();
      ctx.fillRect(-r*1.05,-r*0.24,r*2.1,r*0.18); }
    else if (M.kind==='ears'){ [-0.62,0.62].forEach(function(e){ ctx.beginPath();
      ctx.moveTo(e*r-r*0.3,-r*0.72); ctx.lineTo(e*r,-r*1.42); ctx.lineTo(e*r+r*0.34,-r*0.66); ctx.closePath(); ctx.fill(); }); }
    else if (M.kind==='magnet'){ ctx.lineWidth=r*0.34; ctx.beginPath(); ctx.arc(0,-r*0.72,r*0.52,Math.PI,0); ctx.stroke();
      ctx.fillStyle='#e5e7eb'; ctx.fillRect(-r*0.69,-r*0.78,r*0.34,r*0.4); ctx.fillRect(r*0.35,-r*0.78,r*0.34,r*0.4); }
    else if (M.kind==='hat'){ ctx.beginPath(); ctx.ellipse(0,-r*0.74,r*1.05,r*0.26,0,0,6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(0,-r*0.78,r*0.62,Math.PI,0); ctx.fill(); }
    else if (M.kind==='cap'){ ctx.beginPath(); ctx.arc(0,-r*0.5,r*0.95,Math.PI,0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r*0.75,-r*0.52,r*0.62,r*0.16,0,0,6.29); ctx.fill(); }
    else if (M.kind==='antenna'){ ctx.lineWidth=6; ctx.beginPath(); ctx.moveTo(0,-r*0.95); ctx.lineTo(0,-r*1.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(0,-r*1.48,r*0.18,0,6.29); ctx.fill(); }
    // eyes (look-at + expression)
    var blink = (now%3400)<130, ey=-r*0.08, ex=r*0.34, px=lookX*r*0.13, py=lookY*r*0.1;
    ctx.strokeStyle='#1f2430'; ctx.fillStyle='#1f2430'; ctx.lineWidth=6; ctx.lineCap='round';
    [-ex,ex].forEach(function(cx){
      if (mood==='dizzy'){ ctx.beginPath();
        ctx.moveTo(cx-r*0.13,ey-r*0.13); ctx.lineTo(cx+r*0.13,ey+r*0.13);
        ctx.moveTo(cx+r*0.13,ey-r*0.13); ctx.lineTo(cx-r*0.13,ey+r*0.13); ctx.stroke(); }
      else if (mood==='excited'||mood==='happy'||blink||(acting&&idleAct==='yawn')){
        ctx.beginPath(); ctx.arc(cx,ey+r*0.05,r*0.15,Math.PI*1.08,Math.PI*1.92); ctx.stroke(); }
      else if (mood==='tense'||mood==='sad'){ ctx.beginPath(); ctx.arc(cx+px,ey+py,r*0.11,0,6.29); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx-r*0.16,ey-r*0.3); ctx.lineTo(cx+r*0.16,ey-r*0.18); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(cx+px,ey+py,mood==='shocked'?r*0.17:r*0.125,0,6.29); ctx.fill();
        ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(cx+px-r*0.04,ey+py-r*0.05,r*0.04,0,6.29); ctx.fill(); ctx.fillStyle='#1f2430'; }
    });
    // mouth
    ctx.beginPath();
    if (mood==='excited'||mood==='shocked'){ ctx.fillStyle='#7c2d12';
      ctx.ellipse(0,r*0.42,r*(mood==='shocked'?0.17:0.26),r*(mood==='shocked'?0.24:0.2),0,0,6.29); ctx.fill(); }
    else if (acting&&idleAct==='yawn'){ ctx.fillStyle='#7c2d12';
      ctx.ellipse(0,r*0.4,r*0.2,r*0.26,0,0,6.29); ctx.fill(); }
    else if (mood==='sad'||mood==='tense'){ ctx.arc(0,r*0.66,r*0.24,Math.PI*1.18,Math.PI*1.82); ctx.stroke(); }
    else if (mood==='dizzy'){ ctx.moveTo(-r*0.2,r*0.46);
      ctx.quadraticCurveTo(-r*0.07,r*0.32,0,r*0.46); ctx.quadraticCurveTo(r*0.07,r*0.6,r*0.2,r*0.46); ctx.stroke(); }
    else { ctx.arc(0,r*0.26,r*0.3,Math.PI*0.15,Math.PI*0.85); ctx.stroke(); }
    // cheeks
    ctx.fillStyle='rgba(244,114,182,.5)';
    [-r*0.58,r*0.58].forEach(function(cx){ ctx.beginPath(); ctx.ellipse(cx,r*0.3,r*0.15,r*0.09,0,0,6.29); ctx.fill(); });
    ctx.restore();
    if (M.label){ ctx.save(); ctx.font='800 29px system-ui,sans-serif'; ctx.textAlign='center';
      ctx.lineWidth=5; ctx.strokeStyle='rgba(0,0,0,.55)'; ctx.fillStyle='#fff';
      ctx.strokeText(M.label,M.x,M.y+r*1.32); ctx.fillText(M.label,M.x,M.y+r*1.32); ctx.restore(); }
  }

  /* ---------- shake / hit-stop / parallax sway (translate+scale props compose w/ stage fit) ---------- */
  var shakeAmp=0, hitStopUntil=0;
  function shake(a){ shakeAmp=Math.max(shakeAmp,a); }
  var reactEl = CFG.reactSel ? $(CFG.reactSel) : null;

  /* ---------- combo ---------- */
  var combo=0, comboUntil=0, lastEventAt=Date.now(), teachIdx=0;
  function bumpCombo(now){
    combo = now<comboUntil ? combo+1 : 1; comboUntil=now+4000;
    if (combo>=3){ comboEl.classList.add('on');
      comboEl.querySelector('.p2-combo-n').textContent='🔥 COMBO x'+combo;
      comboEl.classList.remove('pop'); void comboEl.offsetWidth; comboEl.classList.add('pop'); }
  }

  /* ---------- events: anticipation -> burst -> float; tiered SFX layer ---------- */
  var likeFloatAt=0;
  TikLive.on('*', function(ev){
    try{
      var now=Date.now(); lastEventAt=now;
      var pt = CFG.target(ev) || {x:540,y:820};
      lookTX=clamp((pt.x-540)/540,-1,1); lookTY=clamp((pt.y-960)/960,-1,1);
      var label = CFG.label(ev), dizzy = CFG.dizzy && CFG.dizzy(ev);
      if (ev.type==='like'){
        burst(rnd(180,900),CFG.likeY||1500,Math.min(9,3+(ev.count||1)/12),140,'heart');
        if (label && now-likeFloatAt>1600){ likeFloatAt=now; floatText(pt.x,pt.y-90,label,'#fda4af',38); }
        if (mood==='idle') setMood('happy',700);
        return;
      }
      bumpCombo(now);
      if (ev.type==='gift'){
        var tier=ev.tier||TikLive.tier(ev.coins);
        var wind = tier==='large'?330:tier==='medium'?230:150;      // anticipation
        rings.push({x:pt.x,y:pt.y,age:0,life:wind/1000,tier:tier});
        squashV -= tier==='large'?0.16:0.09;                        // inhale squash
        setMood(dizzy?'tense':'shocked',wind+500);
        setTimeout(function(){
          var n=tier==='large'?42:tier==='medium'?26:13, pw=tier==='large'?520:tier==='medium'?400:290;
          burst(pt.x,pt.y,n,pw); squashV += tier==='large'?0.2:0.12; // follow-through stretch
          shake(tier==='large'?17:tier==='medium'?8:3);
          if (tier==='large'){ hitStopUntil=Date.now()+70;
            flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
            if (reactEl){ reactEl.style.scale='1.015 0.985';
              setTimeout(function(){ reactEl.style.scale=''; },160); }
            TikLive.audio.thud(); }
          if (combo>=3) TikLive.audio.beep(Math.min(1180,520+combo*55),110); // rising combo pitch
          setMood(dizzy?'dizzy':tier==='large'?'excited':'happy',1500);
          if (label) floatText(pt.x,pt.y-120,label,
            tier==='large'?'#fde047':tier==='medium'?'#fbbf24':'#ffffff',
            tier==='large'?62:tier==='medium'?52:44);
        },wind);
      } else {
        burst(pt.x,pt.y,ev.type==='follow'||ev.type==='share'?18:9,300);
        squashV+=0.1; setMood(dizzy?'dizzy':'happy',1200);
        if (label) floatText(pt.x,pt.y-110,label,'#ffffff',44);
      }
    }catch(e){ /* juice must never break the game */ }
  });

  /* ---------- hero pill: count-up value, tension callouts, attract teaching ---------- */
  var heroVal=null, heroTarget=null, pillMode='', tensionKey='';
  function setPill(text,mode){
    if (pillTxt.textContent!==text) pillTxt.textContent=text;
    if (pillMode!==mode){ pillMode=mode; pill.className='p2-pill'+(mode?' '+mode:''); }
  }
  var prevState=null, prevRank={}, rankToastAt=0, recapUntil=0;
  function showToast(text){
    toast.textContent=text; toast.classList.remove('go'); void toast.offsetWidth; toast.classList.add('go');
  }
  function celebrate(title,sub){
    confettiRain(150); shake(10); setMood('excited',3200); squashV+=0.22;
    recap.innerHTML='<div class="p2-recap-t">'+title+'</div><div class="p2-recap-s">'+sub+'</div>';
    recap.hidden=false; recap.classList.remove('go'); void recap.offsetWidth; recap.classList.add('go');
    recapUntil=Date.now()+6500;
  }
  setInterval(function(){
    try{
      var now=Date.now(), s=state();
      if (recapUntil && now>recapUntil){ recap.hidden=true; recapUntil=0; }
      if (combo>=3 && now>comboUntil){
        if (combo>=5) floatText(540,CFG.heroTop+210,'COMBO x'+combo+' ENDED','#fca5a5',40);
        combo=0; comboEl.classList.remove('on');
      } else if (combo>=3) {
        comboEl.querySelector('.p2-combo-bar i').style.width=
          clamp((comboUntil-now)/4000*100,0,100)+'%';
      }
      // per-game watch: milestones / end celebration / recap
      if (prevState && CFG.watch){ var w=CFG.watch(s,prevState);
        if (w){ if (w.toast) showToast(w.toast);
          if (w.celebrate) celebrate(w.celebrate[0],w.celebrate[1]);
          if (w.mood) setMood(w.mood,1800); } }
      // rank-change animation (toast slide + pop)
      if (CFG.rank && now-rankToastAt>4500){
        var rows=(CFG.rank(s)||[]).filter(function(r){return r.value>0;})
          .sort(function(a,b){return b.value-a.value;});
        for (var i=0;i<rows.length;i++){
          var was=prevRank[rows[i].id];
          if (was!==undefined && was>i && i<3){
            showToast('▲ '+rows[i].label+' takes #'+(i+1)+'!');
            burst(240,CFG.heroTop+150,22,340,'star'); rankToastAt=now; break;
          }
        }
        prevRank={}; rows.forEach(function(r,i){ prevRank[r.id]=i; });
      }
      // pill content priority: tension > attract teaching > hero stat
      var ten = CFG.tension ? CFG.tension(s) : null;
      if (ten){
        if (ten!==tensionKey){ tensionKey=ten; TikLive.audio.beep(196,180); setMood('tense',1600); }
        setPill(ten,'tense');
      } else if (now-lastEventAt>12000){
        tensionKey='';
        var line=CFG.teach[teachIdx%CFG.teach.length];
        if (now%3500<260) teachIdx++;
        setPill('👉 '+line,'teach');
      } else {
        tensionKey='';
        var h=CFG.hero(s);
        if (h && typeof h.value==='number'){
          heroTarget=h.value;
          if (heroVal===null) heroVal=h.value;
          heroVal += (heroTarget-heroVal)*0.55;                    // count-up tween
          if (Math.abs(heroTarget-heroVal)<0.6) heroVal=heroTarget;
          setPill(h.text.replace('{v}',fmt(heroVal)),'');
        } else if (h) setPill(h.text,'');
      }
      prevState=s;
    }catch(e){ /* presentation only */ }
  },240);

  /* ---------- main loop: ambient parallax, physics, floaters, rings, mascot ---------- */
  var lastT=performance.now();
  function frame(now){
    requestAnimationFrame(frame);
    var dt=Math.min(0.05,(now-lastT)/1000); lastT=now;
    ctx.clearRect(0,0,1080,1920);
    var t=now/1000;
    // ambient: two depth layers drifting opposite = parallax depth
    ambient.forEach(function(p){
      p.y += (CFG.ambientDir||1)*p.v*dt*(p.far?0.45:1);
      p.x += Math.sin(t*0.7+p.ph)*(p.far?7:16)*dt;
      if (p.y>CFG.heroTop+1010){p.y=CFG.heroTop-30;p.x=rnd(0,1080);} if (p.y<CFG.heroTop-60){p.y=CFG.heroTop+980;p.x=rnd(0,1080);}
      drawShape({x:p.x,y:p.y,s:p.far?p.s*0.55:p.s,rot:p.ph+t*0.4,col:p.col,shape:CFG.shape},
        p.far?0.09:0.17);
    });
    var frozen = Date.now()<hitStopUntil;
    if (!frozen){
      parts=parts.filter(function(p){
        p.age+=dt; if (p.age>p.life||p.y>1980) return false;
        if (p.rain||PHYS==='flutter'){ p.vy+=260*dt; p.vx+=Math.sin(t*6+p.ph)*340*dt; p.vy*=0.985; }
        else if (PHYS==='magnet'&&!p.rain){ var dx=CFG.magnet.x-p.x,dy=CFG.magnet.y-p.y,
          d=Math.max(60,Math.hypot(dx,dy)); p.vx+=dx/d*1500*dt; p.vy+=dy/d*1500*dt; p.vx*=0.94; p.vy*=0.94;
          if (d<70) return false; }
        else if (PHYS==='rise'){ p.vy-=420*dt; p.vx*=0.96; p.vy*=0.97; }
        else { p.vy+=980*dt; p.vx*=0.99; }
        p.x+=p.vx*dt; p.y+=p.vy*dt; p.rot+=p.vr*dt;
        if (PHYS==='bounce'&&p.y>CFG.floorY&&p.vy>0){ p.y=CFG.floorY; p.vy*=-0.55; p.vx*=0.8; }
        return true;
      });
      floats=floats.filter(function(f){ f.age+=dt; return f.age<f.life; });
      rings=rings.filter(function(r){ r.age+=dt; return r.age<r.life; });
    }
    parts.forEach(function(p){ drawShape(p,clamp(1-p.age/p.life,0,1)); });
    rings.forEach(function(r){ // anticipation ring collapses onto target
      var k=r.age/r.life, rad=(1-k)*(r.tier==='large'?190:130)+26;
      ctx.save(); ctx.globalAlpha=0.25+k*0.65; ctx.lineWidth=5+k*7;
      ctx.strokeStyle=r.tier==='large'?'#fde047':'#ffffff';
      ctx.beginPath(); ctx.arc(r.x,r.y,rad,0,6.29); ctx.stroke(); ctx.restore();
    });
    floats.forEach(function(f){
      var k=f.age/f.life, pop=f.age<0.22?0.6+ (f.age/0.22)*0.55 : 1.15-Math.min(0.15,(f.age-0.22)*0.5);
      ctx.save(); ctx.globalAlpha=k>0.7?1-(k-0.7)/0.3:1;
      ctx.translate(f.x,f.y-k*150); ctx.scale(pop,pop);
      ctx.font='900 '+f.size+'px system-ui,sans-serif'; ctx.textAlign='center';
      ctx.lineWidth=9; ctx.strokeStyle='rgba(0,0,0,.6)'; ctx.strokeText(f.text,0,0);
      ctx.fillStyle=f.col; ctx.fillText(f.text,0,0); ctx.restore();
    });
    drawMascot(Date.now());
    // shake decay + slow parallax sway on the whole stage
    shakeAmp*=0.86; if (shakeAmp<0.2) shakeAmp=0;
    var sx2=Math.sin(t*0.45)*3+(shakeAmp?rnd(-shakeAmp,shakeAmp):0);
    var sy2=Math.cos(t*0.38)*2+(shakeAmp?rnd(-shakeAmp,shakeAmp)*0.7:0);
    stage.style.translate=sx2.toFixed(1)+'px '+sy2.toFixed(1)+'px';
  }
  requestAnimationFrame(frame);
})();

