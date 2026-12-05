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
      x: 216 + Math.random() * 648, y: 936 - fill * 175 - Math.random() * 68,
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
  feed.push({ viewer: viewer, text: '⚡ LIGHTNING! −' + Math.round(before - state.coins) + ' coins!' });
  TikLive.audio.beep(1400, 120);
}
function doJail(viewer) {
  state.jailedUntil = Date.now() + SETTINGS.jailDurationMs;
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
    .map(function (k) { return k + ' (' + TikLive.fmtNum(map[k]) + ')'; }).join('  •  ') || '';
}
function renderStrips() {
  function chips(el, map) {
    var top = Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 4);
    el.innerHTML = '';
    top.forEach(function (n) {
      var chip = TikLive.el('div', 'chip');
      chip.innerHTML = TikLive.avatarHTML(TikLive.viewerFrom(n), 36) + ' ' + TikLive.escapeHtml(n) + ' ' + TikLive.fmtNum(map[n]);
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

function draw() {
  var W = 1080, H = 980;
  ctx.clearRect(0, 0, W, H);
  // Stone ribs and a lit rail behind the moving crane.
  var backdrop = ctx.createLinearGradient(0, 0, 0, H);
  backdrop.addColorStop(0, '#302535'); backdrop.addColorStop(.67, '#58423d'); backdrop.addColorStop(1, '#221c26');
  ctx.fillStyle = backdrop; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#4a3413';
  ctx.fillRect(0, 0, 40, H); ctx.fillRect(W - 40, 0, 40, H);
  ctx.fillStyle = '#6b4d1f';
  for (var i = 0; i < 6; i++) { ctx.fillRect(60 + i * 170, 0, 8, H); }
  // gold pile (shrinks with coins remaining)
  var frac = state.vaultTotal > 0 ? state.coins / state.vaultTotal : 0;
  var pileH = 60 + frac * 260;
  ctx.fillStyle = '#b45309';
  ctx.beginPath(); ctx.moveTo(120, H); ctx.lineTo(300, H - pileH); ctx.lineTo(780, H - pileH); ctx.lineTo(960, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f59e0b';
  for (var c = 0; c < 90; c++) {
    var px = 180 + ((c * 137) % 720);
    var py = H - 20 - ((c * 89) % Math.max(20, pileH - 30));
    ctx.beginPath(); ctx.ellipse(px, py, 16, 8, 0, 0, Math.PI * 2); ctx.fill();
  }
  // named stamped coins on the pile
  state.namedCoins.slice(-6).forEach(function (nc, i) {
    var nx = 220 + i * 120, ny = H - pileH - 40;
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.arc(nx, ny, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#92400e'; ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText((nc.name || '?').slice(0, 6), nx, ny + 8);
    ctx.textAlign = 'left';
  });
  // magnet (horseshoe) sweeping over the pile
  var mx = pullPosition;
  var my = 300;
  ctx.fillStyle = '#181927'; ctx.fillRect(40, 49, 1000, 31);
  ctx.fillStyle = '#b68d66'; ctx.fillRect(40, 48, 1000, 5);
  ctx.fillStyle = '#201e2b'; ctx.fillRect(mx - 8, 67, 16, 141);
  ctx.fillStyle = '#c59866'; ctx.fillRect(mx - 45, 65, 90, 18);
  ctx.save();
  ctx.translate(mx, my);
  var enamel = ctx.createLinearGradient(0, -135, 0, 65);
  enamel.addColorStop(0, '#f9bd7f'); enamel.addColorStop(.39, '#e65b48'); enamel.addColorStop(1, '#7b263b');
  ctx.strokeStyle = enamel; ctx.lineWidth = 64; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 110, Math.PI, 0); ctx.stroke();
  ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 64;
  ctx.beginPath(); ctx.moveTo(-110, 0); ctx.lineTo(-110, 90); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(110, 0); ctx.lineTo(110, 90); ctx.stroke();
  ctx.fillStyle = '#fde047';
  ctx.beginPath(); ctx.arc(-110, 96, 20, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(110, 96, 20, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // jail cage
  if (isJailed()) {
    ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 14;
    ctx.strokeRect(mx - 170, my - 190, 340, 340);
    for (var b = -120; b <= 120; b += 60) {
      ctx.beginPath(); ctx.moveTo(mx + b, my - 190); ctx.lineTo(mx + b, my + 150); ctx.stroke();
    }
    ctx.fillStyle = '#f87171'; ctx.font = 'bold 40px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🔒 ' + Math.ceil((state.jailedUntil - Date.now()) / 1000) + 's', mx, my - 210);
    ctx.textAlign = 'left';
  }
  // flying coins streaming into the magnet
  particles.forEach(function (p) {
    var t = (coinClock - p.born) / p.duration;
    var eased = t * t;
    var poleX = mx + p.pole * 106;
    var x = p.x + (poleX - p.x) * eased + Math.sin(t * Math.PI) * p.pole * 65;
    var y = p.y + (my + 94 - p.y) * eased;
    var spin = p.spin + t * Math.PI * 4;
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * .8); ctx.scale(.25 + Math.abs(Math.cos(spin)) * .75, 1);
    ctx.fillStyle = '#ba7929';
    ctx.beginPath(); ctx.ellipse(0, 2, p.r, p.r * .65, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.ellipse(0, 0, p.r * 0.55, p.r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  });
  // lightning flashes
  flashes.forEach(function (flash) {
    ctx.strokeStyle = 'rgba(253,224,71,.95)'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath();
    var lx = flash.x;
    ctx.moveTo(lx + 120, 0); ctx.lineTo(lx + 60, 100); ctx.lineTo(lx + 125, 166); ctx.lineTo(lx + 10, 215);
    ctx.stroke();

  });
  // extra-gold rain
  rainCoins.forEach(function (c) {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.ellipse(c.x, c.y, 18, 9, 0, 0, Math.PI * 2); ctx.fill();
  });
  // sparkles around magnet when pulling hard
  if (pullRate() > 8) {
    for (var s = 0; s < 8; s++) {
      ctx.fillStyle = 'rgba(253,224,71,' + (0.4 + Math.random() * 0.5) + ')';
      ctx.beginPath(); ctx.arc(mx + (Math.random() - 0.5) * 360, my + (Math.random() - 0.5) * 200, 4 + Math.random() * 6, 0, Math.PI * 2); ctx.fill();
    }
  }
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
  if (state.namedCoins.length > 12) state.namedCoins.shift();
  feed.push({ viewer: ev.viewer, text: 'dropped their coin in the vault! 🪙' });
});
TikLive.on('follow', function (ev) {
  state.events++;
  pullCoins(SETTINGS.followPullCoins, ev.viewer);
  feed.push({ viewer: ev.viewer, text: 'followed! +' + SETTINGS.followPullCoins + ' coins pulled' });
});
TikLive.on('share', function (ev) {
  state.events++;
  spawnCoins(6);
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
