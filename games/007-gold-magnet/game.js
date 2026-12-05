// Gold Magnet — chat pulls gold out of a vault; gifts help (lightning) or sabotage
// (reset / extra gold / jail). Reaching 0 clears the vault and opens a bigger one.
// Gift mapping: small = extra gold, medium = lightning OR jail (alternates, so both
// mid-tier mechanics fire), large = reset. See README for the reasoning.
'use strict';

var SETTINGS = {
  startCoins: 10000,            // vault 1 size; override with ?coins=N
  vaultScale: [10000, 15000, 20000], // sizes for vaults 1, 2, 3, then +5000 each
  basePullPerSec: 2,            // slow auto-pull so an empty room still progresses
  likePullPower: 1,             // each like = +1 pull power for 0.5s
  likePowerWindowMs: 500,
  lightningCoins: 50,           // mid-tier gift (lightning): burst of coins pulled
  resetChunk: 500,              // large-tier gift: coins added back
  resetCooldownMs: 60000,       // reset gift cooldown
  extraGoldCoins: 100,          // small-tier gift: coins poured back in
  jailDurationMs: 10000,        // mid-tier gift (jail): magnet caged, no pulling
  commentCoinCooldownMs: 30000, // 1 named coin per viewer per 30s
  followPullCoins: 10,          // follow = 10 coins pulled instantly
  winDelayMs: 10000,            // win screen length before next vault
  persistMs: 5 * 60 * 1000,     // persist coin count 5 min across reloads
  muted: false
};

var GAME_ID = '007-gold-magnet';
var urlCoins = parseInt(new URLSearchParams(location.search).get('coins') || '', 10);
var store = TikLive.createStore(GAME_ID);
var saved = store.load(SETTINGS.persistMs) || {};

function vaultSize(n) {
  if (n <= SETTINGS.vaultScale.length) return SETTINGS.vaultScale[n - 1];
  return SETTINGS.vaultScale[SETTINGS.vaultScale.length - 1] + (n - SETTINGS.vaultScale.length) * 5000;
}

var state = {
  coins: isNaN(urlCoins) ? (saved.coins != null ? saved.coins : SETTINGS.startCoins) : urlCoins,
  vault: saved.vault || 1,
  vaultTotal: isNaN(urlCoins) ? (saved.vaultTotal || SETTINGS.startCoins) : urlCoins,
  phase: 'pulling',             // 'pulling' | 'won'
  wonAt: 0,
  pullPower: 0,                 // like-driven extra pull (decays)
  pullPowerUntil: 0,
  jailedUntil: 0,
  lastResetAt: 0,
  medGiftCount: 0,              // alternates lightning / jail on medium gifts
  helpers: {},                  // name -> coins pulled for the vault
  saboteurs: {},                // name -> coins added back
  namedCoins: [],               // {name, photoUrl} stamped coins in the vault
  coinCooldowns: {},
  events: 0,
  wins: saved.wins || 0,
  pulledTotal: 0
};

var canvas = document.getElementById('scene');
var ctx = canvas.getContext('2d');
var coinsEl = document.getElementById('coins');
var vaultNumEl = document.getElementById('vault-num');
var vaultSizeEl = document.getElementById('vault-size');
var progressFill = document.getElementById('progress-fill');
var pullRateEl = document.getElementById('pull-rate');
var jailLineEl = document.getElementById('jail-line');
var helpersEl = document.getElementById('helpers');
var saboteursEl = document.getElementById('saboteurs');
var winEl = document.getElementById('win');
var feed = TikLive.feed(4);
document.getElementById('feed-wrap').appendChild(feed.root);

var particles = [];             // flying coins {x,y,vx,vy,r,spin}
var flashes = [];               // lightning flash lines
var rainCoins = [];             // extra-gold rain
var lastTick = Date.now();
var lastSave = 0;
var clinkAt = 0;
var coinClock = 0;
var pullPosition = 540;
var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function isJailed() { return Date.now() < state.jailedUntil; }
function pullRate() {
  if (state.phase !== 'pulling' || isJailed()) return 0;
  var likeBoost = Date.now() < state.pullPowerUntil ? state.pullPower : 0;
  return SETTINGS.basePullPerSec + likeBoost;
}
function addCoins(n, viewer, sabotage) {
  if (state.phase !== 'pulling') return 0;
  var before = state.coins;
  state.coins = Math.min(state.vaultTotal, state.coins + n);
  var added = state.coins - before;
  if (viewer && sabotage && added) state.saboteurs[viewer.name] = (state.saboteurs[viewer.name] || 0) + added;
  renderStrips();
  return Math.round(added);
}
function pullCoins(n, viewer) {
  if (state.phase !== 'pulling') return;
  var before = state.coins;
  state.coins = Math.max(0, state.coins - n);
  var pulled = before - state.coins;
  state.pulledTotal += pulled;
  if (viewer) state.helpers[viewer.name] = (state.helpers[viewer.name] || 0) + pulled;
  spawnCoins(Math.min(14, Math.ceil(pulled)));
  renderStrips();
  if (state.coins <= 0) winVault();
}
function spawnCoins(n) {
  if (reducedMotion.matches) return;
  var fill = state.vaultTotal ? state.coins / state.vaultTotal : 0;
  for (var i = 0; i < n; i++) {
    particles.push({
      x: 216 + Math.random() * 648, y: 1006 - fill * 300 - Math.random() * 68,
      pole: i % 2 ? 1 : -1, r: 13 + Math.random() * 8,
      spin: Math.random() * Math.PI, born: coinClock, duration: .68 + Math.random() * .76
    });
  }
  if (particles.length > 85) particles.splice(0, particles.length - 85);
}

function doLightning(viewer) {
  var before = state.coins;
  pullCoins(SETTINGS.lightningCoins, viewer);
  flashes.push({ at: Date.now(), x: pullPosition });
  react('lightning', 900);
  feed.push({ viewer: viewer, text: '⚡ LIGHTNING! −' + Math.round(before - state.coins) + ' coins!' });
  TikLive.audio.beep(1400, 120);
}
function doJail(viewer) {
  state.jailedUntil = Date.now() + SETTINGS.jailDurationMs;
  react('jail', SETTINGS.jailDurationMs);
  feed.push({ viewer: viewer, text: '🔒 JAILED the magnet for ' + (SETTINGS.jailDurationMs / 1000) + 's!' });
  TikLive.audio.thud();
}
function doReset(viewer) {
  var now = Date.now();
  if (now - state.lastResetAt < SETTINGS.resetCooldownMs) {
    feed.push({ viewer: viewer, text: 'reset on cooldown — try again soon' });
    return;
  }
  state.lastResetAt = now;
  react('reset', 2600);
  var added = addCoins(SETTINGS.resetChunk, viewer, true);
  for (var i = 0; i < 16; i++) rainCoins.push({ x: Math.random() * 1080, y: -20 - Math.random() * 200, vy: 300 + Math.random() * 200 });
  feed.push({ viewer: viewer, text: '😈 RESET! +' + added + ' coins back!' });
  TikLive.audio.sad();
}
function winVault() {
  state.phase = 'won';
  state.wonAt = Date.now();
  state.wins++;
  TikLive.audio.fanfare();
  document.getElementById('win-sub').textContent = 'Vault ' + state.vault + ' cleared — ' + TikLive.fmtNum(state.pulledTotal) + ' coins pulled!';
  var topH = topList(state.helpers, 3), topS = topList(state.saboteurs, 3);
  document.getElementById('win-lists').innerHTML =
    '⚡ Top helpers: ' + TikLive.escapeHtml(topH || '—') + '<br>😈 Top saboteurs: ' + TikLive.escapeHtml(topS || '—');
  winEl.classList.remove('hidden');
  store.save({ coins: 0, vault: state.vault, vaultTotal: state.vaultTotal, wins: state.wins });
}
function nextVault() {
  state.vault++;
  state.vaultTotal = vaultSize(state.vault);
  state.coins = state.vaultTotal;
  state.phase = 'pulling';
  state.helpers = {}; state.saboteurs = {};
  state.namedCoins = [];
  state.pulledTotal = 0;
  winEl.classList.add('hidden');
  renderStrips();
  store.save({ coins: state.coins, vault: state.vault, vaultTotal: state.vaultTotal, wins: state.wins });
}
function topList(map, n) {
  return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, n)
    .map(function (k) { return k + ' (' + TikLive.fmtNum(Math.round(map[k])) + ')'; }).join('  •  ') || '';
}
function renderStrips() {
  function chips(el, map) {
    var top = Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 4);
    el.innerHTML = '';
    top.forEach(function (n) {
      var chip = TikLive.el('div', 'chip');
      chip.innerHTML = TikLive.avatarHTML(TikLive.viewerFrom(n), 36) + ' ' + TikLive.escapeHtml(n) + ' ' + TikLive.fmtNum(Math.round(map[n]));
      el.appendChild(chip);
    });
    if (!top.length) el.innerHTML = '<span style="color:#a1805a;font-size:24px">—</span>';
  }
  chips(helpersEl, state.helpers);
  chips(saboteursEl, state.saboteurs);
}

function tick() {
  var now = Date.now();
  var dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  if (!TikLive.isConnected()) { requestAnimationFrame(tick); return; } // freeze on disconnect

  if (state.phase === 'pulling') {
    var rate = pullRate();
    if (rate > 0) {
      var pulled = Math.min(state.coins, rate * dt);
      state.coins = Math.max(0, state.coins - pulled);
      state.pulledTotal += pulled;
      if (Math.random() < rate * dt * 0.35) spawnCoins(1);
      if (now - clinkAt > 700 && particles.length) { clinkAt = now; TikLive.audio.beep(1800 + Math.random() * 600, 40); }
      if (state.coins <= 0) winVault();
    }
  } else {
    document.getElementById('win-timer').textContent = Math.max(0, Math.ceil((SETTINGS.winDelayMs - (now - state.wonAt)) / 1000));
    if (now - state.wonAt >= SETTINGS.winDelayMs) nextVault();
  }
  // Advance the crane and its coin streams on the simulation clock.
  coinClock += dt;
  if (!isJailed() && !reducedMotion.matches) {
    pullPosition += (540 + Math.sin(coinClock * .85) * 205 - pullPosition) * Math.min(1, dt * 6);
  }
  particles = particles.filter(function (p) { return coinClock - p.born < p.duration; });
  rainCoins.forEach(function (c) { c.y += c.vy * dt; });
  rainCoins = rainCoins.filter(function (c) { return c.y < 1000; });
  flashes = flashes.filter(function (f) { return now - f.at < 350; });

  if (now - lastSave > 15000) { lastSave = now; store.save({ coins: Math.round(state.coins), vault: state.vault, vaultTotal: state.vaultTotal, wins: state.wins }); }
  updateHud();
  draw();
  requestAnimationFrame(tick);
}

function updateHud() {
  coinsEl.textContent = TikLive.fmtNum(Math.ceil(state.coins));
  vaultNumEl.textContent = state.vault;
  vaultSizeEl.textContent = TikLive.fmtNum(state.vaultTotal);
  var done = state.vaultTotal > 0 ? (state.vaultTotal - state.coins) / state.vaultTotal * 100 : 0;
  progressFill.style.width = done + '%';
  pullRateEl.textContent = 'Pull: ' + (Math.round(pullRate() * 10) / 10) + '/s' + (Date.now() < state.pullPowerUntil ? ' ⚡+' + state.pullPower : '');
  jailLineEl.textContent = isJailed() ? '🔒 JAILED ' + Math.ceil((state.jailedUntil - Date.now()) / 1000) + 's' : '';
}

// ---------------------------------------------------------------- canvas art
// Presentation only: mood/reaction timers never touch scoring or mechanics.
var reactKind = 'idle';         // lightning | jail | reset | rain | coin | cheer
var reactUntil = 0;
function react(kind, ms) { reactKind = kind; reactUntil = Date.now() + ms; }
function hashN(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function ell(x, y, rx, ry, color) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (color) ctx.fillStyle = color;
  ctx.fill();
}
function circ(x, y, r, color) { ell(x, y, r, r, color); }
function tri(x1, y1, x2, y2, x3, y3, color) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
}
function star4(x, y, r, color, alpha) {
  ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r); ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill(); ctx.restore();
}
function drawCoin(x, y, r, squash, stamp) {
  ctx.save(); ctx.translate(x, y); ctx.scale(Math.max(.18, squash), 1);
  circ(0, r * .14, r, '#92400e');
  var g = ctx.createRadialGradient(-r * .35, -r * .4, r * .15, 0, 0, r);
  g.addColorStop(0, '#fef08a'); g.addColorStop(.55, '#fbbf24'); g.addColorStop(1, '#d97706');
  circ(0, 0, r, g);
  ctx.strokeStyle = 'rgba(146,64,14,.75)'; ctx.lineWidth = Math.max(1.4, r * .09);
  ctx.beginPath(); ctx.arc(0, 0, r * .78, 0, Math.PI * 2); ctx.stroke();
  if (stamp && r > 11) star4(0, 0, r * .42, 'rgba(146,64,14,.8)');
  ell(-r * .38, -r * .45, r * .3, r * .16, 'rgba(255,255,255,.55)');
  ctx.restore();
}
function goldBar(x, y, w, angle) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle || 0);
  var h = w * .42;
  ctx.beginPath();
  ctx.moveTo(-w / 2, h / 2); ctx.lineTo(-w * .36, -h / 2); ctx.lineTo(w * .36, -h / 2); ctx.lineTo(w / 2, h / 2);
  ctx.closePath();
  var g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, '#fde68a'); g.addColorStop(.5, '#f59e0b'); g.addColorStop(1, '#b45309');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(120,53,15,.8)'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-w * .36, -h / 2); ctx.lineTo(-w * .24, h * .08); ctx.lineTo(w * .24, h * .08); ctx.lineTo(w * .36, -h / 2);
  ctx.closePath(); ctx.fillStyle = 'rgba(254,240,138,.85)'; ctx.fill();
  ctx.fillStyle = 'rgba(120,53,15,.9)'; ctx.font = '900 ' + Math.round(w * .2) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Au', 0, h * .24);
  ctx.restore();
}
function gem(x, y, s, color, light) {
  ctx.save(); ctx.translate(x, y);
  tri(-s, -s * .3, 0, s, s, -s * .3, color);
  tri(-s, -s * .3, -s * .45, -s, s * .45, -s, light);
  tri(-s * .45, -s, 0, s, s * .45, -s, color);
  tri(-s, -s * .3, -s * .45, -s, 0, -s * .3, light);
  tri(s, -s * .3, s * .45, -s, 0, -s * .3, light);
  ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-s, -s * .3); ctx.lineTo(s, -s * .3); ctx.stroke();
  ctx.restore();
}
function coinSack(x, y, s, t, wob) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 2 + wob) * .02);
  ell(0, 6 * s, 62 * s, 14 * s, 'rgba(0,0,0,.3)');
  ctx.beginPath();
  ctx.moveTo(-30 * s, -88 * s);
  ctx.bezierCurveTo(-72 * s, -58 * s, -78 * s, 0, -52 * s, 4 * s);
  ctx.bezierCurveTo(-24 * s, 14 * s, 24 * s, 14 * s, 52 * s, 4 * s);
  ctx.bezierCurveTo(78 * s, 0, 72 * s, -58 * s, 30 * s, -88 * s);
  ctx.closePath();
  var g = ctx.createLinearGradient(-60 * s, 0, 60 * s, 0);
  g.addColorStop(0, '#8a5a2b'); g.addColorStop(.45, '#c08a45'); g.addColorStop(1, '#7c4a21');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(69,26,3,.55)'; ctx.lineWidth = 3 * s; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-30 * s, -88 * s); ctx.quadraticCurveTo(0, -112 * s, 30 * s, -88 * s);
  ctx.quadraticCurveTo(0, -74 * s, -30 * s, -88 * s); ctx.fillStyle = '#a06a30'; ctx.fill();
  rr(-34 * s, -92 * s, 68 * s, 15 * s, 7 * s); ctx.fillStyle = '#6d3f16'; ctx.fill();
  circ(0, -34 * s, 25 * s, '#fbbf24');
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.arc(0, -34 * s, 19 * s, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#92400e'; ctx.font = '900 ' + Math.round(30 * s) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, -32 * s);
  ctx.restore();
}
function eye(x, y, r, lookX, lookY, mood, blink) {
  circ(x, y, r, '#ffffff');
  ctx.strokeStyle = 'rgba(69,26,3,.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  if (blink || mood === 'happy') {
    ctx.strokeStyle = '#451a03'; ctx.lineWidth = Math.max(2.5, r * .22); ctx.lineCap = 'round';
    ctx.beginPath();
    if (mood === 'happy' && !blink) ctx.arc(x, y + r * .25, r * .62, Math.PI * 1.12, Math.PI * 1.88);
    else { ctx.moveTo(x - r * .65, y); ctx.quadraticCurveTo(x, y + r * .3, x + r * .65, y); }
    ctx.stroke();
    return;
  }
  if (mood === 'dizzy') {
    ctx.strokeStyle = '#451a03'; ctx.lineWidth = Math.max(2.5, r * .2); ctx.lineCap = 'round';
    ctx.beginPath();
    for (var a = 0; a < Math.PI * 4.4; a += .35) {
      var rad = r * .72 * a / (Math.PI * 4.4);
      var px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    return;
  }
  var pr = mood === 'shocked' ? r * .3 : r * .48;
  circ(x + lookX * r * .32, y + lookY * r * .32, pr, '#2b1608');
  circ(x + lookX * r * .32 - pr * .35, y + lookY * r * .32 - pr * .4, pr * .34, '#fff');
}
function mouth(x, y, w, mood) {
  ctx.strokeStyle = '#451a03'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  if (mood === 'excited' || mood === 'laugh') {
    ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y + w * 1.25, x + w, y);
    ctx.quadraticCurveTo(x, y + w * .35, x - w, y); ctx.closePath();
    ctx.fillStyle = '#7f1d1d'; ctx.fill(); ctx.stroke();
    ell(x, y + w * .62, w * .55, w * .3, '#f472b6');
    ctx.fillStyle = '#fff'; ctx.fillRect(x - w * .8, y - 2, w * 1.6, w * .34);
  } else if (mood === 'annoyed' || mood === 'dizzy') {
    ctx.moveTo(x - w * .8, y + w * .35);
    ctx.quadraticCurveTo(x, y - w * .45, x + w * .8, y + w * .35); ctx.stroke();
  } else if (mood === 'shocked') {
    ell(x, y + w * .3, w * .42, w * .58, '#7f1d1d');
    ell(x, y + w * .58, w * .28, w * .24, '#f472b6');
  } else {
    ctx.moveTo(x - w, y - w * .15);
    ctx.quadraticCurveTo(x, y + w * .85, x + w, y - w * .15); ctx.stroke();
  }
}
function glove(x, y, s, flip, thumbUp) {
  ctx.save(); ctx.translate(x, y); ctx.scale(flip * s, s);
  circ(0, 0, 24, '#f8fafc');
  ctx.strokeStyle = 'rgba(100,116,139,.6)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 24, 0, Math.PI * 2); ctx.stroke();
  [-14, 0, 14].forEach(function (fx) {
    ctx.beginPath(); ctx.moveTo(fx, -20); ctx.quadraticCurveTo(fx + 3, -6, fx, 4); ctx.stroke();
  });
  if (thumbUp) {
    rr(14, -46, 17, 34, 8); ctx.fillStyle = '#f8fafc'; ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function drawGuardCat(x, feet, t, mood) {
  var bounce = (mood === 'excited' || mood === 'happy') ? Math.abs(Math.sin(t * 7)) * -12 : Math.sin(t * 2.2) * 3;
  var y = feet + bounce;
  ell(x, feet + 8, 86, 15, 'rgba(0,0,0,.35)');
  // striped tail curling out
  ctx.strokeStyle = '#d97706'; ctx.lineWidth = 21; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 44, y - 52);
  ctx.quadraticCurveTo(x + 116, y - 40, x + 108, y - 122 + Math.sin(t * 3.1) * 9); ctx.stroke();
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 21;
  [-100, -82].forEach(function (ty) {
    ctx.beginPath(); ctx.moveTo(x + 96, y + ty + Math.sin(t * 3.1) * 9);
    ctx.lineTo(x + 116, y + ty + 12 + Math.sin(t * 3.1) * 9); ctx.stroke();
  });
  // boots + legs
  rr(x - 46, y - 34, 38, 34, 10); ctx.fillStyle = '#1e293b'; ctx.fill();
  rr(x + 9, y - 34, 38, 34, 10); ctx.fillStyle = '#1e293b'; ctx.fill();
  ell(x - 30, y - 2, 27, 10, '#0f172a'); ell(x + 32, y - 2, 27, 10, '#0f172a');
  // uniform body
  ctx.beginPath();
  ctx.moveTo(x - 56, y - 128); ctx.quadraticCurveTo(x, y - 146, x + 56, y - 128);
  ctx.lineTo(x + 50, y - 30); ctx.quadraticCurveTo(x, y - 16, x - 50, y - 30);
  ctx.closePath();
  var ug = ctx.createLinearGradient(x - 56, 0, x + 56, 0);
  ug.addColorStop(0, '#1d4ed8'); ug.addColorStop(.5, '#2563eb'); ug.addColorStop(1, '#172554');
  ctx.fillStyle = ug; ctx.fill();
  tri(x - 24, y - 138, x + 24, y - 138, x, y - 78, '#f8fafc');       // shirt V
  tri(x - 9, y - 132, x + 9, y - 132, x, y - 88, '#dc2626');          // tie
  rr(x - 52, y - 62, 104, 17, 6); ctx.fillStyle = '#451a03'; ctx.fill(); // belt
  rr(x - 14, y - 61, 28, 15, 4); ctx.fillStyle = '#fbbf24'; ctx.fill();
  star4(x + 34, y - 112, 13, '#fde047');                              // badge
  circ(x + 34, y - 112, 4, '#b45309');
  // arms: cheering up / flashlight sweep / droop
  ctx.lineCap = 'round';
  if (mood === 'excited' || mood === 'happy') {
    ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 25;
    ctx.beginPath(); ctx.moveTo(x - 48, y - 118); ctx.quadraticCurveTo(x - 88, y - 150, x - 82, y - 196); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 48, y - 118); ctx.quadraticCurveTo(x + 88, y - 150, x + 82, y - 196); ctx.stroke();
    glove(x - 82, y - 204, .82, -1, true); glove(x + 82, y - 204, .82, 1, true);
  } else if (mood === 'dizzy' || mood === 'annoyed') {
    ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 25;
    ctx.beginPath(); ctx.moveTo(x - 48, y - 116); ctx.quadraticCurveTo(x - 78, y - 78, x - 70, y - 40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 48, y - 116); ctx.quadraticCurveTo(x + 80, y - 84, x + 72, y - 46); ctx.stroke();
    glove(x - 70, y - 34, .8, -1, false); glove(x + 72, y - 40, .8, 1, false);
  } else {
    var sweep = Math.sin(t * 1.35) * .5;
    ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 25;
    ctx.beginPath(); ctx.moveTo(x - 48, y - 116); ctx.quadraticCurveTo(x - 80, y - 88, x - 72, y - 52); ctx.stroke();
    glove(x - 72, y - 46, .8, -1, false);
    ctx.beginPath(); ctx.moveTo(x + 48, y - 116);
    ctx.quadraticCurveTo(x + 82, y - 104, x + 88, y - 82); ctx.stroke();
    // flashlight + beam toward the pile
    ctx.save(); ctx.translate(x + 92, y - 80); ctx.rotate(.5 + sweep * .55);
    var beam = ctx.createLinearGradient(0, 0, 300, 0);
    beam.addColorStop(0, 'rgba(254,240,138,.5)'); beam.addColorStop(1, 'rgba(254,240,138,0)');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(16, -9); ctx.lineTo(310, -74); ctx.lineTo(310, 74); ctx.lineTo(16, 9);
    ctx.closePath(); ctx.fill();
    rr(-16, -11, 34, 22, 6); ctx.fillStyle = '#334155'; ctx.fill();
    ell(19, 0, 7, 13, '#fef08a');
    ctx.restore();
    glove(x + 88, y - 82, .78, 1, false);
  }
  // head
  var hy = y - 186;
  tri(x - 52, hy - 34, x - 40, hy - 92, x - 8, hy - 52, '#f59e0b');
  tri(x + 52, hy - 34, x + 40, hy - 92, x + 8, hy - 52, '#f59e0b');
  tri(x - 44, hy - 46, x - 38, hy - 78, x - 18, hy - 54, '#fda4af');
  tri(x + 44, hy - 46, x + 38, hy - 78, x + 18, hy - 54, '#fda4af');
  var hg = ctx.createRadialGradient(x - 20, hy - 26, 12, x, hy, 72);
  hg.addColorStop(0, '#fcd34d'); hg.addColorStop(1, '#d97706');
  circ(x, hy, 62, hg);
  ctx.strokeStyle = 'rgba(146,64,14,.75)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  [-26, 0, 26].forEach(function (sx) {
    ctx.beginPath(); ctx.moveTo(x + sx, hy - 58); ctx.lineTo(x + sx * .8, hy - 40); ctx.stroke();
  });
  ell(x, hy + 30, 38, 27, '#fff7ed');
  var blink = (t % 3.4) < .13;
  eye(x - 25, hy - 8, 13, .55, .25, mood, blink);
  eye(x + 25, hy - 8, 13, .55, .25, mood, blink);
  tri(x - 8, hy + 16, x + 8, hy + 16, x, hy + 26, '#ec4899');
  mouth(x, hy + 32, 15, mood);
  ell(x - 44, hy + 20, 11, 7, 'rgba(244,114,182,.55)');
  ell(x + 44, hy + 20, 11, 7, 'rgba(244,114,182,.55)');
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3;
  [-1, 1].forEach(function (s) {
    for (var wI = 0; wI < 3; wI++) {
      ctx.beginPath(); ctx.moveTo(x + s * 34, hy + 22 + wI * 7);
      ctx.lineTo(x + s * 74, hy + 14 + wI * 11); ctx.stroke();
    }
  });
  // guard cap
  ctx.beginPath(); ctx.ellipse(x, hy - 44, 58, 34, 0, Math.PI, Math.PI * 2); ctx.closePath();
  ctx.fillStyle = '#1e3a8a'; ctx.fill();
  ell(x, hy - 42, 74, 13, '#172554');
  star4(x, hy - 58, 12, '#fde047');
}

function drawRaccoon(x, feet, t, mood) {
  var laugh = mood === 'laugh';
  var bounce = laugh ? Math.abs(Math.sin(t * 9)) * -14 : Math.sin(t * 2.6 + 2) * 3;
  var y = feet + bounce;
  ell(x, feet + 8, 84, 15, 'rgba(0,0,0,.35)');
  // ringed tail
  ctx.lineCap = 'round';
  for (var seg = 0; seg < 5; seg++) {
    ctx.strokeStyle = seg % 2 ? '#475569' : '#94a3b8'; ctx.lineWidth = 30 - seg * 2;
    ctx.beginPath();
    var a0 = seg / 5, a1 = (seg + 1.15) / 5;
    ctx.moveTo(x - 44 - Math.sin(a0 * 2.4) * 36, y - 40 - a0 * 112);
    ctx.lineTo(x - 44 - Math.sin(a1 * 2.4) * 36 - Math.sin(t * 3.4) * 6 * a1, y - 40 - a1 * 112);
    ctx.stroke();
  }
  rr(x - 44, y - 32, 36, 32, 10); ctx.fillStyle = '#334155'; ctx.fill();
  rr(x + 8, y - 32, 36, 32, 10); ctx.fillStyle = '#334155'; ctx.fill();
  ell(x - 28, y - 2, 26, 10, '#1e293b'); ell(x + 30, y - 2, 26, 10, '#1e293b');
  // striped burglar body
  ctx.beginPath();
  ctx.moveTo(x - 54, y - 124); ctx.quadraticCurveTo(x, y - 142, x + 54, y - 124);
  ctx.lineTo(x + 48, y - 28); ctx.quadraticCurveTo(x, y - 14, x - 48, y - 28);
  ctx.closePath();
  ctx.save(); ctx.clip();
  ctx.fillStyle = '#e2e8f0'; ctx.fillRect(x - 60, y - 150, 120, 140);
  ctx.fillStyle = '#334155';
  [-132, -104, -76, -48].forEach(function (sy) { ctx.fillRect(x - 60, y + sy, 120, 15); });
  ctx.restore();
  ell(x, y - 74, 30, 40, 'rgba(248,250,252,.85)');
  // arms: one hauls the loot sack, other waves / points and laughs
  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 24;
  ctx.beginPath(); ctx.moveTo(x + 46, y - 112); ctx.quadraticCurveTo(x + 84, y - 92, x + 88, y - 62); ctx.stroke();
  glove(x + 88, y - 56, .72, 1, false);
  if (laugh || mood === 'excited') {
    ctx.beginPath(); ctx.moveTo(x - 46, y - 112);
    ctx.quadraticCurveTo(x - 88, y - 142, x - 84 + Math.sin(t * 10) * 8, y - 182); ctx.stroke();
    glove(x - 84 + Math.sin(t * 10) * 8, y - 190, .78, -1, false);
  } else {
    ctx.beginPath(); ctx.moveTo(x - 46, y - 112); ctx.quadraticCurveTo(x - 78, y - 86, x - 70, y - 50); ctx.stroke();
    glove(x - 70, y - 44, .72, -1, false);
  }
  coinSack(x + 82, feet - 2, .8, t, 4);
  // head with bandit mask
  var hy = y - 178;
  tri(x - 50, hy - 30, x - 44, hy - 84, x - 10, hy - 50, '#64748b');
  tri(x + 50, hy - 30, x + 44, hy - 84, x + 10, hy - 50, '#64748b');
  tri(x - 42, hy - 42, x - 39, hy - 70, x - 19, hy - 50, '#cbd5e1');
  tri(x + 42, hy - 42, x + 39, hy - 70, x + 19, hy - 50, '#cbd5e1');
  var hg = ctx.createRadialGradient(x - 18, hy - 24, 12, x, hy, 70);
  hg.addColorStop(0, '#cbd5e1'); hg.addColorStop(1, '#64748b');
  circ(x, hy, 60, hg);
  ell(x, hy + 30, 36, 26, '#f1f5f9');
  // mask band
  ctx.save();
  ctx.beginPath(); ctx.arc(x, hy, 60, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath(); ctx.ellipse(x, hy - 8, 64, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  var blink = ((t + 1.7) % 3.9) < .13;
  eye(x - 24, hy - 8, 12.5, -.5, .2, laugh ? 'happy' : mood, blink);
  eye(x + 24, hy - 8, 12.5, -.5, .2, laugh ? 'happy' : mood, blink);
  ell(x, hy + 18, 10, 7, '#1e293b');
  mouth(x, hy + 30, 16, laugh ? 'laugh' : mood === 'shocked' ? 'shocked' : 'idle');
  if (!laugh && mood !== 'shocked') { // sly grin tooth
    tri(x + 8, hy + 40, x + 20, hy + 38, x + 14, hy + 52, '#ffffff');
  }
  ell(x - 42, hy + 22, 10, 6, 'rgba(244,114,182,.4)');
  ell(x + 42, hy + 22, 10, 6, 'rgba(244,114,182,.4)');
  // beanie
  ctx.beginPath(); ctx.ellipse(x, hy - 42, 56, 32, 0, Math.PI, Math.PI * 2); ctx.closePath();
  ctx.fillStyle = '#7c3aed'; ctx.fill();
  rr(x - 58, hy - 50, 116, 16, 8); ctx.fillStyle = '#5b21b6'; ctx.fill();
  circ(x, hy - 76, 13, '#c4b5fd');
}

function drawMagnet(mx, my, t, mood, rate) {
  var jailed = isJailed();
  var sway = jailed ? Math.sin(t * 22) * 2.5 : Math.sin(t * 1.7) * 4;
  var bob = jailed ? 6 : Math.sin(t * 2.3) * 5 - Math.min(10, rate * .5);
  ctx.save(); ctx.translate(mx, my + bob); ctx.rotate(sway * Math.PI / 180 * .55);
  // arms behind the arch
  ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 30; ctx.lineCap = 'round';
  if (mood === 'excited' || mood === 'happy') {
    ctx.beginPath(); ctx.moveTo(-118, -52); ctx.quadraticCurveTo(-186, -96, -196, -164 + Math.sin(t * 9) * 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(118, -52); ctx.quadraticCurveTo(186, -96, 196, -164 - Math.sin(t * 9) * 10); ctx.stroke();
    glove(-198, -176 + Math.sin(t * 9) * 10, 1, -1, true);
    glove(198, -176 - Math.sin(t * 9) * 10, 1, 1, true);
  } else if (jailed || mood === 'annoyed') {
    ctx.beginPath(); ctx.moveTo(-118, -40); ctx.quadraticCurveTo(-172, 8, -164, 66); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(118, -40); ctx.quadraticCurveTo(172, 8, 164, 66); ctx.stroke();
    glove(-164, 76, .95, -1, false); glove(164, 76, .95, 1, false);
  } else {
    var wave = Math.sin(t * 4.6) * 14;
    ctx.beginPath(); ctx.moveTo(-118, -44); ctx.quadraticCurveTo(-176, -8, -170, 52); ctx.stroke();
    glove(-170, 62, .95, -1, false);
    ctx.beginPath(); ctx.moveTo(118, -52); ctx.quadraticCurveTo(182, -92, 188 + wave, -148); ctx.stroke();
    glove(190 + wave, -158, .95, 1, false);
  }
  // horseshoe body with enamel shading + outline
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#450a0a'; ctx.lineWidth = 92;
  ctx.beginPath(); ctx.arc(0, 0, 126, Math.PI, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-126, -4); ctx.lineTo(-126, 96); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(126, -4); ctx.lineTo(126, 96); ctx.stroke();
  var enamel = ctx.createLinearGradient(0, -176, 0, 110);
  enamel.addColorStop(0, '#fca5a5'); enamel.addColorStop(.32, '#ef4444');
  enamel.addColorStop(.72, '#dc2626'); enamel.addColorStop(1, '#7f1d1d');
  ctx.strokeStyle = enamel; ctx.lineWidth = 80;
  ctx.beginPath(); ctx.arc(0, 0, 126, Math.PI, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-126, -4); ctx.lineTo(-126, 52); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(126, -4); ctx.lineTo(126, 52); ctx.stroke();
  // glossy highlight sweep on the arch
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 148, Math.PI * 1.14, Math.PI * 1.52); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(-148, 6); ctx.lineTo(-148, 44); ctx.stroke();
  // white pole tips with N / S plates
  [-126, 126].forEach(function (px, i) {
    var pg = ctx.createLinearGradient(px - 40, 0, px + 40, 0);
    pg.addColorStop(0, '#cbd5e1'); pg.addColorStop(.45, '#ffffff'); pg.addColorStop(1, '#94a3b8');
    rr(px - 40, 48, 80, 62, 12); ctx.fillStyle = pg; ctx.fill();
    ctx.strokeStyle = 'rgba(71,85,105,.7)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = i ? '#2563eb' : '#dc2626';
    ctx.font = '900 40px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(i ? 'S' : 'N', px, 80);
    // coins stuck to each pole, jittering with pull strength
    var stuck = jailed ? 1 : 3 + Math.min(4, Math.floor(rate / 6));
    for (var sc = 0; sc < stuck; sc++) {
      var jx = (hashN(sc * 7 + i * 31) - .5) * 56 + (jailed ? 0 : Math.sin(t * 13 + sc * 2) * 2.4);
      drawCoin(px + jx, 116 + hashN(sc * 13 + i) * 22, 15 - sc * 1.2, .92, true);
    }
  });
  // rivets along the arch
  for (var rv = 0; rv < 7; rv++) {
    var ra = Math.PI + (rv + .5) / 7 * Math.PI;
    circ(Math.cos(ra) * 126, Math.sin(ra) * 126, 6, 'rgba(69,10,10,.55)');
    circ(Math.cos(ra) * 126 - 2, Math.sin(ra) * 126 - 2, 2.4, 'rgba(255,255,255,.7)');
  }
  // face plate on the crown
  ell(0, -118, 74, 56, '#fff7ed');
  ctx.strokeStyle = 'rgba(146,64,14,.45)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, -118, 74, 56, 0, 0, Math.PI * 2); ctx.stroke();
  var blink = (t % 3.1) < .12;
  var lookY = jailed ? -.3 : .65;
  eye(-30, -132, 17, Math.sin(t * .9) * .5, lookY, mood, blink);
  eye(30, -132, 17, Math.sin(t * .9) * .5, lookY, mood, blink);
  // brows
  ctx.strokeStyle = '#451a03'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath();
  if (mood === 'annoyed' || jailed) {
    ctx.moveTo(-48, -158); ctx.lineTo(-14, -146);
    ctx.moveTo(48, -158); ctx.lineTo(14, -146);
  } else {
    ctx.moveTo(-48, -152); ctx.quadraticCurveTo(-30, -162, -13, -152);
    ctx.moveTo(48, -152); ctx.quadraticCurveTo(30, -162, 13, -152);
  }
  ctx.stroke();
  mouth(0, -102, 22, mood);
  ell(-56, -104, 13, 8, 'rgba(244,114,182,.6)');
  ell(56, -104, 13, 8, 'rgba(244,114,182,.6)');
  // hard hat
  ctx.beginPath(); ctx.ellipse(0, -168, 72, 40, 0, Math.PI, Math.PI * 2); ctx.closePath();
  var hatG = ctx.createLinearGradient(0, -210, 0, -164);
  hatG.addColorStop(0, '#fde047'); hatG.addColorStop(1, '#f59e0b');
  ctx.fillStyle = hatG; ctx.fill();
  rr(-16, -214, 32, 34, 12); ctx.fillStyle = '#fbbf24'; ctx.fill();
  ell(0, -166, 92, 14, '#d97706');
  ell(-30, -192, 26, 9, 'rgba(255,255,255,.55)');
  star4(0, -186, 13, '#fff7ed');
  ctx.restore();
  return bob;
}

function draw() {
  var W = 1080, H = 1050;
  var t = coinClock;
  var now = Date.now();
  var rate = pullRate();
  var jailed = isJailed();
  var reacting = now < reactUntil;
  var mood = 'idle';
  if (state.phase === 'won') mood = 'happy';
  else if (jailed) mood = 'dizzy';
  else if (reacting && reactKind === 'lightning') mood = 'shocked';
  else if (reacting && (reactKind === 'reset' || reactKind === 'rain')) mood = 'annoyed';
  else if (rate > 8 || (reacting && reactKind === 'cheer')) mood = 'excited';
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // ---- back wall: warm brick vault chamber
  var wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#2a1a2e'); wall.addColorStop(.55, '#4a2c33'); wall.addColorStop(1, '#241722');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 3;
  for (var by = 44; by < 800; by += 56) {
    ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(W, by); ctx.stroke();
    for (var bx = ((by / 56) % 2) * 70; bx < W; bx += 140) {
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by + 56); ctx.stroke();
    }
  }
  // arched glow behind the vault door
  var glow = ctx.createRadialGradient(540, 470, 60, 540, 470, 560);
  glow.addColorStop(0, 'rgba(251,191,36,.34)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  // ---- giant round vault door (backdrop, slow spoke drift)
  ctx.save(); ctx.translate(540, 492);
  circ(0, 0, 448, '#17121f');
  var doorG = ctx.createRadialGradient(-130, -150, 80, 0, 0, 440);
  doorG.addColorStop(0, '#5b4a63'); doorG.addColorStop(.6, '#3d3049'); doorG.addColorStop(1, '#241b30');
  circ(0, 0, 428, doorG);
  ctx.strokeStyle = '#c59866'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(0, 0, 404, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(197,152,102,.45)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, 330, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 238, 0, Math.PI * 2); ctx.stroke();
  for (var bolt = 0; bolt < 16; bolt++) {
    var ba = bolt / 16 * Math.PI * 2;
    circ(Math.cos(ba) * 368, Math.sin(ba) * 368, 15, '#8a6a45');
    circ(Math.cos(ba) * 368 - 4, Math.sin(ba) * 368 - 4, 5, '#e7c491');
  }
  ctx.save(); ctx.rotate(Math.sin(t * .12) * .05);
  ctx.strokeStyle = 'rgba(231,196,145,.5)'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  for (var spoke = 0; spoke < 6; spoke++) {
    var sa = spoke / 6 * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(Math.cos(sa) * 66, Math.sin(sa) * 66);
    ctx.lineTo(Math.cos(sa) * 224, Math.sin(sa) * 224); ctx.stroke();
    circ(Math.cos(sa) * 224, Math.sin(sa) * 224, 17, 'rgba(231,196,145,.65)');
  }
  ctx.restore();
  circ(0, 0, 72, '#2c2138');
  ctx.strokeStyle = '#c59866'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(0, 0, 72, 0, Math.PI * 2); ctx.stroke();
  star4(0, 0, 34, 'rgba(251,191,36,.85)');
  ctx.restore();

  // ---- side pillars with rivets + wall lamps
  [0, W - 92].forEach(function (px, side) {
    var pg = ctx.createLinearGradient(px, 0, px + 92, 0);
    pg.addColorStop(0, side ? '#3a2a1c' : '#5a4128'); pg.addColorStop(.5, '#6d4f2c'); pg.addColorStop(1, side ? '#5a4128' : '#3a2a1c');
    ctx.fillStyle = pg; ctx.fillRect(px, 0, 92, H);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(side ? px : px + 84, 0, 8, H);
    for (var rv2 = 0; rv2 < 9; rv2++) {
      circ(px + 46, 70 + rv2 * 112, 9, '#2c1d0e');
      circ(px + 43, 67 + rv2 * 112, 3.4, '#e7c491');
    }
    // lamp
    var lx = side ? px + 6 : px + 86;
    var flick = .92 + Math.sin(t * 11 + side * 5) * .05 + Math.sin(t * 23) * .03;
    var lampGlow = ctx.createRadialGradient(lx, 252, 8, lx, 252, 250);
    lampGlow.addColorStop(0, 'rgba(254,240,138,' + (.5 * flick) + ')');
    lampGlow.addColorStop(1, 'rgba(254,240,138,0)');
    ctx.fillStyle = lampGlow; ctx.fillRect(lx - 250, 0, 500, 520);
    ctx.strokeStyle = '#1c1206'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(px + 46, 196); ctx.quadraticCurveTo(lx, 196, lx, 228); ctx.stroke();
    tri(lx - 34, 262, lx + 34, 262, lx, 222, '#78350f');
    circ(lx, 272, 17 * flick, '#fef08a');
    circ(lx, 272, 30 * flick, 'rgba(254,240,138,.35)');
  });

  // ---- shelves of treasure in the mid-background
  [[118, 618], [806, 618]].forEach(function (sh, si) {
    rr(sh[0] - 8, sh[1], 164, 16, 6); ctx.fillStyle = '#4a2f16'; ctx.fill();
    rr(sh[0] - 8, sh[1], 164, 6, 3); ctx.fillStyle = '#7c5226'; ctx.fill();
    goldBar(sh[0] + 38, sh[1] - 16, 72, -.05);
    goldBar(sh[0] + 42, sh[1] - 46, 64, .07);
    gem(sh[0] + 116, sh[1] - 26, 22, si ? '#38bdf8' : '#f472b6', si ? '#bae6fd' : '#fbcfe8');
    drawCoin(sh[0] + 140, sh[1] - 12, 15, .9, true);
    drawCoin(sh[0] + 122, sh[1] - 10, 12, .9, true);
  });

  // ---- floor with perspective boards
  var floorG = ctx.createLinearGradient(0, 806, 0, H);
  floorG.addColorStop(0, '#3d2a1e'); floorG.addColorStop(1, '#1d120b');
  ctx.fillStyle = floorG; ctx.fillRect(92, 806, W - 184, H - 806);
  ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 4;
  for (var fl = -5; fl <= 5; fl++) {
    ctx.beginPath(); ctx.moveTo(540 + fl * 74, 806); ctx.lineTo(540 + fl * 150, H); ctx.stroke();
  }
  [862, 934, 1018].forEach(function (fy) {
    ctx.beginPath(); ctx.moveTo(92, fy); ctx.lineTo(W - 92, fy); ctx.stroke();
  });

  // ---- gold mound (shrinks with coins remaining)
  var frac = state.vaultTotal > 0 ? state.coins / state.vaultTotal : 0;
  var pileH = 120 + frac * 300;
  var pileTop = H - pileH;
  function moundY(x) {
    var d = Math.abs(x - 540) / 470;
    return H - pileH * Math.max(0, 1 - d * d * .92) - Math.sin(x / 90) * 9;
  }
  // back mound (darker, offset) for depth
  ctx.beginPath(); ctx.moveTo(150, H);
  for (var mx2 = 150; mx2 <= 930; mx2 += 30) ctx.lineTo(mx2, moundY(mx2) + 46 - Math.sin(mx2 / 130) * 16);
  ctx.lineTo(930, H); ctx.closePath(); ctx.fillStyle = '#92400e'; ctx.fill();
  // main mound
  var moundG = ctx.createLinearGradient(0, pileTop, 0, H);
  moundG.addColorStop(0, '#f59e0b'); moundG.addColorStop(.55, '#d97706'); moundG.addColorStop(1, '#92400e');
  ctx.beginPath(); ctx.moveTo(96, H);
  for (var mx3 = 96; mx3 <= 984; mx3 += 24) ctx.lineTo(mx3, moundY(mx3));
  ctx.lineTo(984, H); ctx.closePath(); ctx.fillStyle = moundG; ctx.fill();
  // coin texture clipped to the mound
  ctx.save();
  ctx.beginPath(); ctx.moveTo(96, H);
  for (var mx4 = 96; mx4 <= 984; mx4 += 24) ctx.lineTo(mx4, moundY(mx4));
  ctx.lineTo(984, H); ctx.closePath(); ctx.clip();
  for (var c = 0; c < 330; c++) {
    var cx = 110 + hashN(c * 3.7) * 860;
    var surf = moundY(cx);
    var cy = surf + 8 + Math.pow(hashN(c * 9.1), 1.4) * (H - surf - 6);
    var cr = 11 + hashN(c * 5.3) * 13 * (0.55 + (cy - pileTop) / Math.max(60, pileH));
    ell(cx, cy + 3, cr, cr * .52, 'rgba(120,53,15,.65)');
    ell(cx, cy, cr, cr * .52, c % 5 === 0 ? '#fde68a' : c % 3 === 0 ? '#fbbf24' : '#f59e0b');
    ell(cx - cr * .3, cy - cr * .18, cr * .34, cr * .16, 'rgba(255,255,255,.5)');
  }
  // soft shadow under the magnet's sweep
  ell(pullPosition, pileTop + 128, 210, 34, 'rgba(69,26,3,.28)');
  ctx.restore();
  // treasures poking out of the mound
  goldBar(318, moundY(318) + 66, 104, -.16);
  goldBar(756, moundY(756) + 84, 96, .13);
  goldBar(700, moundY(700) + 44, 78, -.06);
  gem(408, moundY(408) + 96, 27, '#34d399', '#a7f3d0');
  gem(664, moundY(664) + 118, 23, '#a78bfa', '#ddd6fe');
  gem(540, moundY(540) + 52, 20, '#f87171', '#fecaca');
  // twinkling glints
  for (var gl = 0; gl < 16; gl++) {
    var gx = 150 + hashN(gl * 17.3) * 780;
    var gy = moundY(gx) + 16 + hashN(gl * 7.9) * 130;
    var tw = Math.max(0, Math.sin(t * 2.6 + gl * 1.93));
    if (tw > .55) star4(gx, gy, 7 + tw * 11, '#fef9c3', (tw - .55) * 1.9);
  }
  // named stamped coins standing on the mound
  state.namedCoins.slice(-6).forEach(function (nc, i, arr) {
    var nx = 540 + (i - (arr.length - 1) / 2) * 128;
    var ny = moundY(nx) + 6 + Math.sin(t * 2.4 + i * 1.4) * 4;
    ell(nx, ny + 40, 36, 9, 'rgba(69,26,3,.4)');
    drawCoin(nx, ny, 42, 1, false);
    ctx.fillStyle = '#92400e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var label = (nc.name || '?').slice(0, 7);
    var fs = 25;
    ctx.font = '900 ' + fs + 'px system-ui, sans-serif';
    while (ctx.measureText(label).width > 66 && fs > 13) { fs -= 2; ctx.font = '900 ' + fs + 'px system-ui, sans-serif'; }
    ctx.fillText(label, nx, ny + 1);
    star4(nx, ny - 26, 8, 'rgba(146,64,14,.85)');
  });

  // ---- crane rail + trolley + cables
  var mx = pullPosition, my = 372;
  ctx.fillStyle = '#17121f'; ctx.fillRect(92, 74, W - 184, 34);
  ctx.fillStyle = '#c59866'; ctx.fillRect(92, 74, W - 184, 6);
  ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(92, 96, W - 184, 4);
  for (var tie = 0; tie < 12; tie++) {
    ctx.fillStyle = '#2c2138'; ctx.fillRect(118 + tie * 78, 62, 14, 58);
  }
  // trolley
  rr(mx - 78, 48, 156, 74, 16);
  var trolG = ctx.createLinearGradient(0, 48, 0, 122);
  trolG.addColorStop(0, '#fbbf24'); trolG.addColorStop(1, '#b45309');
  ctx.fillStyle = trolG; ctx.fill();
  ctx.strokeStyle = 'rgba(69,26,3,.7)'; ctx.lineWidth = 4; ctx.stroke();
  [-46, 46].forEach(function (wx) {
    circ(mx + wx, 92, 19, '#1e293b');
    circ(mx + wx, 92, 8, '#94a3b8');
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 4;
    var wa = t * 3 + wx;
    ctx.beginPath(); ctx.moveTo(mx + wx - Math.cos(wa) * 14, 92 - Math.sin(wa) * 14);
    ctx.lineTo(mx + wx + Math.cos(wa) * 14, 92 + Math.sin(wa) * 14); ctx.stroke();
  });
  circ(mx - 60, 66, 9, jailed ? '#ef4444' : '#4ade80');
  if (!jailed && Math.sin(t * 6) > .2) circ(mx - 60, 66, 15, 'rgba(74,222,128,.3)');
  ctx.fillStyle = '#451a03'; ctx.font = '900 21px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('MAG-9000', mx + 10, 66);
  // cables down to the magnet crown
  ctx.strokeStyle = '#0f0a14'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(mx - 42, 118); ctx.lineTo(mx - 58, my - 196); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mx + 42, 118); ctx.lineTo(mx + 58, my - 196); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(mx - 45, 118); ctx.lineTo(mx - 61, my - 196); ctx.stroke();

  // ---- magnetic field arcs between the poles
  if (!jailed && state.phase === 'pulling') {
    var strength = Math.min(1, .3 + rate / 26);
    ctx.save();
    ctx.strokeStyle = 'rgba(125,211,252,' + (.34 + strength * .4) + ')';
    ctx.lineWidth = 4.5; ctx.setLineDash([13, 15]); ctx.lineDashOffset = -t * (46 + rate * 7);
    for (var arc = 0; arc < 3; arc++) {
      ctx.beginPath();
      ctx.ellipse(mx, my + 104, 126 - arc * 30, 46 + arc * 30, 0, Math.PI * .06, Math.PI * .94);
      ctx.stroke();
    }
    ctx.restore();
    // rising pull streaks from mound to poles
    ctx.save(); ctx.lineCap = 'round';
    for (var st = 0; st < 7; st++) {
      var sx2 = mx + (hashN(st * 3.1 + Math.floor(t * 2.2)) - .5) * 300;
      var sy2 = pileTop + 40 + hashN(st * 8.7 + Math.floor(t * 2.2)) * 90;
      ctx.strokeStyle = 'rgba(254,240,138,' + (.25 + strength * .45) + ')';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(sx2, sy2); ctx.lineTo(sx2 + (mx - sx2) * .16, sy2 - 44 - rate * 1.6); ctx.stroke();
    }
    ctx.restore();
  }

  var bob = drawMagnet(mx, my, t, mood, rate);

  // ---- characters in the foreground corners
  var guardMood = mood === 'dizzy' ? 'annoyed' : mood;
  var raccoonMood = jailed || (reacting && (reactKind === 'reset' || reactKind === 'rain')) ? 'laugh'
    : reacting && reactKind === 'lightning' ? 'shocked' : 'idle';
  drawGuardCat(168, 1026, t, guardMood);
  drawRaccoon(902, 1026, t, raccoonMood);
  // foreground coin stacks + sacks framing the bottom corners
  [[64, 1036, 5], [1016, 1036, 4]].forEach(function (stack, si) {
    for (var cs = 0; cs < stack[2]; cs++) {
      ell(stack[0] + Math.sin(cs * 2.2 + si) * 4, stack[1] - cs * 15, 40 - cs * 2, 14, cs % 2 ? '#f59e0b' : '#fbbf24');
      ell(stack[0] + Math.sin(cs * 2.2 + si) * 4 - 12, stack[1] - cs * 15 - 4, 13, 5, 'rgba(255,255,255,.5)');
    }
  });

  // ---- flying coins streaming into the poles (with trails)
  particles.forEach(function (p) {
    var pt = (coinClock - p.born) / p.duration;
    var eased = pt * pt;
    var poleX = mx + p.pole * 126;
    var x = p.x + (poleX - p.x) * eased + Math.sin(pt * Math.PI) * p.pole * 65;
    var y = p.y + (my + bob + 112 - p.y) * eased;
    ctx.strokeStyle = 'rgba(251,191,36,.4)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - (poleX - p.x) * .05, y + 26); ctx.lineTo(x, y + 6); ctx.stroke();
    drawCoin(x, y, p.r + 3, .25 + Math.abs(Math.cos(p.spin + pt * Math.PI * 4)) * .75, true);
  });

  // ---- extra-gold / reset coin rain
  rainCoins.forEach(function (c, i) {
    drawCoin(c.x, c.y, 19, .3 + Math.abs(Math.cos(t * 9 + i * 1.7)) * .7, true);
    star4(c.x + 22, c.y - 14, 7, '#fef9c3', .8);
  });

  // ---- lightning strikes
  flashes.forEach(function (flash) {
    var age = (now - flash.at) / 350;
    ctx.fillStyle = 'rgba(254,249,195,' + Math.max(0, .4 * (1 - age)) + ')';
    ctx.fillRect(0, 0, W, H);
    var lx = flash.x;
    var pts = [[lx + 150, -10], [lx + 74, 118], [lx + 138, 188], [lx + 36, 300], [lx + 66, my - 196]];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    [[26, 'rgba(56,189,248,.45)'], [15, 'rgba(253,224,71,.95)'], [6, '#ffffff']].forEach(function (pass) {
      ctx.strokeStyle = pass[1]; ctx.lineWidth = pass[0];
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      pts.slice(1).forEach(function (p) { ctx.lineTo(p[0], p[1]); });
      ctx.stroke();
      // branch
      ctx.lineWidth = pass[0] * .55;
      ctx.beginPath(); ctx.moveTo(lx + 74, 118); ctx.lineTo(lx - 6, 196); ctx.lineTo(lx + 30, 252); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(lx + 36, 300); ctx.lineTo(lx + 128, 352); ctx.stroke();
    });
    star4(lx + 66, my - 196, 44 * (1 - age * .5), '#fef08a', .95);
    for (var sp2 = 0; sp2 < 9; sp2++) {
      var sang = sp2 / 9 * Math.PI * 2 + age * 2;
      circ(lx + 66 + Math.cos(sang) * (40 + age * 90), my - 196 + Math.sin(sang) * (40 + age * 90), 5, '#fde047');
    }
  });

  // ---- jail cage over the magnet
  if (jailed) {
    var cx0 = mx - 232, cy0 = my - 252, cw = 464, ch = 452;
    ctx.fillStyle = 'rgba(15,23,42,.34)'; ctx.fillRect(cx0, cy0, cw, ch);
    // back frame (offset for depth)
    ctx.strokeStyle = 'rgba(100,116,139,.55)'; ctx.lineWidth = 11;
    ctx.strokeRect(cx0 + 26, cy0 - 22, cw, ch);
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 17;
    ctx.strokeRect(cx0, cy0, cw, ch);
    for (var b = 1; b < 7; b++) {
      var bx2 = cx0 + b * cw / 7;
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 15;
      ctx.beginPath(); ctx.moveTo(bx2, cy0); ctx.lineTo(bx2, cy0 + ch); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(bx2 - 4, cy0 + 6); ctx.lineTo(bx2 - 4, cy0 + ch - 6); ctx.stroke();
    }
    [cy0 + ch * .34, cy0 + ch * .68].forEach(function (hy2) {
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 13;
      ctx.beginPath(); ctx.moveTo(cx0, hy2); ctx.lineTo(cx0 + cw, hy2); ctx.stroke();
    });
    // hanging countdown sign
    ctx.strokeStyle = '#1c1206'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(mx - 74, cy0); ctx.lineTo(mx - 58, cy0 - 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(mx + 74, cy0); ctx.lineTo(mx + 58, cy0 - 34); ctx.stroke();
    rr(mx - 112, cy0 - 96, 224, 66, 16); ctx.fillStyle = '#7f1d1d'; ctx.fill();
    ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 38px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('JAILED ' + Math.ceil((state.jailedUntil - now) / 1000) + 's', mx, cy0 - 62);
    // big padlock on the cage door
    var lockY = cy0 + ch - 6;
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 15;
    ctx.beginPath(); ctx.arc(mx, lockY - 34, 34, Math.PI, 0); ctx.stroke();
    rr(mx - 46, lockY - 38, 92, 82, 16);
    var lockG = ctx.createLinearGradient(0, lockY - 38, 0, lockY + 44);
    lockG.addColorStop(0, '#fde047'); lockG.addColorStop(1, '#d97706');
    ctx.fillStyle = lockG; ctx.fill();
    ctx.strokeStyle = 'rgba(120,53,15,.8)'; ctx.lineWidth = 4; ctx.stroke();
    circ(mx, lockY - 4, 13, '#451a03');
    rr(mx - 6, lockY - 4, 12, 26, 6); ctx.fillStyle = '#451a03'; ctx.fill();
    eye(mx - 26, lockY - 20, 7, 0, -.4, 'annoyed', false);
    eye(mx + 26, lockY - 20, 7, 0, -.4, 'annoyed', false);
  }

  // ---- ambient dust motes + pull sparkles
  for (var dust = 0; dust < 26; dust++) {
    var dx = (hashN(dust * 3.3) * W + Math.sin(t * .4 + dust) * 22 + W) % W;
    var dy = (hashN(dust * 6.1) * 760 + t * (6 + dust % 5 * 2)) % 800;
    circ(dx, dy, 2 + dust % 3, 'rgba(254,240,138,.28)');
  }
  if (rate > 8 && !jailed) {
    for (var s = 0; s < 10; s++) {
      var sang2 = t * 2.4 + s / 10 * Math.PI * 2;
      star4(mx + Math.cos(sang2) * 226, my - 40 + Math.sin(sang2) * 150, 9 + Math.sin(t * 7 + s) * 4, '#fde047', .9);
    }
  }
  // win confetti
  if (state.phase === 'won') {
    var confCols = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80', '#c084fc'];
    for (var cf = 0; cf < 70; cf++) {
      var cfx = hashN(cf * 4.7) * W;
      var cfy = (hashN(cf * 8.3) * H + t * (130 + hashN(cf) * 160)) % H;
      ctx.save(); ctx.translate(cfx, cfy); ctx.rotate(t * 4 + cf);
      ctx.fillStyle = confCols[cf % 5]; ctx.fillRect(-8, -4, 16, 8);
      ctx.restore();
    }
  }
  // vignette
  var vig = ctx.createRadialGradient(540, 500, 420, 540, 520, 860);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.42)');
  ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- events
var likeMeter = TikLive.createLikeMeter(500, function (batch) {
  if (Date.now() >= state.pullPowerUntil) state.pullPower = 0;
  state.pullPower += batch * SETTINGS.likePullPower;
  state.pullPowerUntil = Date.now() + SETTINGS.likePowerWindowMs;
});
TikLive.on('like', function (ev) { state.events++; likeMeter.add(ev.count || 1); });
TikLive.on('gift', function (ev) {
  state.events++;
  var tier = ev.tier || TikLive.tier(ev.coins);
  if (tier === 'small') {
    var added = addCoins(SETTINGS.extraGoldCoins, ev.viewer, true);
    react('rain', 2200);
    for (var i = 0; i < 8; i++) rainCoins.push({ x: Math.random() * 1080, y: -20 - Math.random() * 150, vy: 300 + Math.random() * 200 });
    feed.push({ viewer: ev.viewer, text: '😈 +' + added + ' gold poured back!' });
  } else if (tier === 'medium') {
    state.medGiftCount++;
    if (state.medGiftCount % 2 === 1) doLightning(ev.viewer);
    else doJail(ev.viewer);
  } else {
    doReset(ev.viewer);
  }
});
TikLive.on('comment', function (ev) {
  state.events++;
  var now = Date.now();
  if (state.coinCooldowns[ev.viewer.name] && now - state.coinCooldowns[ev.viewer.name] < SETTINGS.commentCoinCooldownMs) return;
  state.coinCooldowns[ev.viewer.name] = now;
  state.namedCoins.push({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl });
  react('coin', 1200);
  if (state.namedCoins.length > 12) state.namedCoins.shift();
  feed.push({ viewer: ev.viewer, text: 'dropped their coin in the vault! 🪙' });
});
TikLive.on('follow', function (ev) {
  state.events++;
  pullCoins(SETTINGS.followPullCoins, ev.viewer);
  react('cheer', 1600);
  feed.push({ viewer: ev.viewer, text: 'followed! +' + SETTINGS.followPullCoins + ' coins pulled' });
});
TikLive.on('share', function (ev) {
  state.events++;
  spawnCoins(6);
  react('cheer', 1600);
  feed.push({ viewer: ev.viewer, text: 'shared! ✨ sparkle burst' });
  TikLive.audio.pop();
});
TikLive.on('join', function (ev) {
  state.events++;
  feed.push({ viewer: ev.viewer, text: 'joined the vault!' });
});

window.__tikliveDemoSequence = [
  { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
  { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'my coin!' }, delayMs: 200 },
  { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 100 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 300 },
  { event: { type: 'follow', viewer: { name: 'Leo', photoUrl: '' } }, delayMs: 200 },
  { event: { type: 'share', viewer: { name: 'Ruby', photoUrl: '' } }, delayMs: 200 }
];

TikLive.registerGame(GAME_ID, {
  settings: SETTINGS,
  getState: function () {
    return {
      coins: Math.ceil(state.coins), vault: state.vault, vaultTotal: state.vaultTotal,
      phase: state.phase, jailed: isJailed(), wins: state.wins,
      pulledTotal: Math.round(state.pulledTotal), pullPower: state.pullPower,
      namedCoins: state.namedCoins.length, events: state.events
    };
  },
  reset: function () {
    state.coins = isNaN(urlCoins) ? SETTINGS.startCoins : urlCoins;
    state.vault = 1; state.vaultTotal = state.coins; state.phase = 'pulling';
    state.helpers = {}; state.saboteurs = {}; state.namedCoins = [];
    state.pulledTotal = 0; state.wins = 0;
    winEl.classList.add('hidden');
    store.clear();
    renderStrips();
  }
});

if (SETTINGS.muted) TikLive.audio.setMuted(true);
renderStrips();
requestAnimationFrame(tick);
