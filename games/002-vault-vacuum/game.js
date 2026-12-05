'use strict';
/* VAULT VACUUM — vacuum-tycoon: suck a cash pile out of a bank vault,
   bank it, climb the machine ladder to the golden truck.
   Engine: TikLive (../../engine/tiklive.js). Stage is 1080x1920. */

var SETTINGS = {
  gameId: '002-vault-vacuum',
  startingPileValue: 5000,    // cash value of the first pile
  cashPerUnitVacuumed: 1,     // $ banked per unit of pile vacuumed
  likeSuction: 1,             // suction added per like
  likeSuctionDurationMs: 500, // how long each like's suction lasts
  likeBucketMs: 500,
  machines: [                 // ladder — last entry is the win condition
    { name: 'Hand Vac',         price: 0,     suction: 2 },
    { name: 'Shop Vac',         price: 250,   suction: 6 },
    { name: 'Turbo Vac',        price: 1000,  suction: 15 },
    { name: 'Mega Sucker',      price: 3000,  suction: 35 },
    { name: 'Vault Hoover 9000', price: 8000, suction: 80 },
    { name: 'Golden Truck',     price: 20000, suction: 200 }
  ],
  autoBuy: true,              // buy the next machine automatically when affordable
  pileRespawnMultiplier: 1.5, // fresh pile value = old pile value x this
  followCashBonus: 25,
  giftSmall: { suctionPct: 0.10, durationMs: 10000 }, // +10% suction for 10s
  giftMediumCashBonus: 250,   // instant cash bonus
  giftLargeHelperDurationMs: 30000,
  giftLargeHelperSuction: 10,
  maxHelpers: 5,              // cap simultaneous helper machines; rest queue
  bundleCooldownMs: 30000,    // 1 cash bundle per viewer per 30s
  bundleCashValue: 10,        // value each viewer bundle adds to the pile
  joinWord: 'ME',
  sessionTimerMs: 0,          // optional session timer; 0 = off
  persistMs: 300000           // keep cash + machine level 5 min across disconnect/reload
};

var $ = function (id) { return document.getElementById(id); };
var TICK_MS = 100;

var S = {
  cash: 0,
  pileValue: SETTINGS.startingPileValue,
  pileRemaining: SETTINGS.startingPileValue,
  pileNumber: 1,
  machineIndex: 0,
  totalVacuumed: 0,
  totalLikes: 0, totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0,
  bundlesSpawned: 0,
  likeBoosts: [],             // {amount, until}
  giftBoostPct: 0,
  giftBoostUntil: 0,
  helpers: [],                // {name, photoUrl, until}
  helperQueue: [],            // viewer names waiting for a helper slot
  topGifters: {},             // name -> {name, photoUrl, value}
  won: false,
  paused: false,
  startedAt: Date.now(),
  sessionOver: false,
  events: 0
};

var store = TikLive.createStore(SETTINGS.gameId);
var attackQueue = TikLive.createQueue({ minGapMs: 250 });
var cooldowns = TikLive.createCooldowns();
var lastTick = Date.now();
var billNodes = [];
var flyingCash = 0;
var cashMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- HUD
var barPile = TikLive.progressBar('PILE REMAINING');
$('barPile').appendChild(barPile.root);
var barSuction = TikLive.progressBar('SUCTION');
$('barSuction').appendChild(barSuction.root);
var feed = TikLive.feed(5);
$('feed').appendChild(feed.root);
var lb = TikLive.leaderboard(5);
$('lb').appendChild(lb.root);

function banner(text, ms) {
  var b = $('banner');
  b.textContent = text;
  b.hidden = false;
  clearTimeout(b._t);
  b._t = setTimeout(function () { b.hidden = true; }, ms || 3000);
}

function sparkle(gold) {
  var fx = $('fx');
  var colors = gold
    ? ['#ffd700', '#ffec8b', '#ffb700', '#fff6bf']
    : ['#7CFC00', '#2ed573', '#a3e635', '#bef264'];
  for (var i = 0; i < 22; i++) {
    var s = document.createElement('div');
    s.className = 'vv-spark';
    s.style.left = (320 + Math.random() * 440) + 'px';
    s.style.top = (300 + Math.random() * 420) + 'px';
    s.style.background = colors[i % colors.length];
    fx.appendChild(s);
    (function (el) { setTimeout(function () { el.remove(); }, 1600); })(s);
  }
}

function drawSuction(vacuumed, suction) {
  if (cashMotion.matches || flyingCash >= 9) return;
  var nozzle = $('nozzle');
  var pile = $('pile');
  var origin = pile.getBoundingClientRect();
  var target = nozzle.getBoundingClientRect();
  var scale = origin.width / pile.offsetWidth;
  if (!scale) return;

  var bill = TikLive.el('span', 'vv-flying-bill', '$');
  var x = pile.offsetWidth * (.26 + Math.random() * .42);
  var y = pile.offsetHeight * (.46 + Math.random() * .45);
  var dx = (target.right - origin.left) / scale - x;
  var dy = ((target.top + target.bottom) / 2 - origin.top) / scale - y;
  var turn = Math.random() * 54 - 27;
  bill.style.left = x + 'px';
  bill.style.top = y + 'px';
  bill.setAttribute('aria-hidden', 'true');
  pile.append(bill);
  flyingCash++;
  var animation = bill.animate([
    { transform: 'translate(-50%, -50%) rotate(' + turn + 'deg) scale(.95)', opacity: .96 },
    { transform: 'translate(' + dx * .46 + 'px, ' + (dy * .5 - 36) + 'px) rotate(17deg) scale(.7)', offset: .48 },
    { transform: 'translate(' + dx + 'px, ' + dy + 'px) rotate(-14deg) scale(.12)', opacity: 0 }
  ], { duration: Math.max(280, 880 - suction * 3) });
  animation.finished.catch(function () {}).finally(function () {
    bill.remove();
    flyingCash--;
  });
  if (vacuumed >= 5) {
    nozzle.classList.add('vv-boosting');
  }
}

// ---------------------------------------------------------------- economy
function machine() { return SETTINGS.machines[S.machineIndex]; }
function nextMachine() { return SETTINGS.machines[S.machineIndex + 1] || null; }

function currentSuction() {
  var now = Date.now();
  var base = machine().suction;
  var like = 0;
  S.likeBoosts = S.likeBoosts.filter(function (b) { return b.until > now; });
  S.likeBoosts.forEach(function (b) { like += b.amount; });
  var gift = (now < S.giftBoostUntil) ? base * S.giftBoostPct : 0;
  var helpers = activeHelpers().length * SETTINGS.giftLargeHelperSuction;
  return base + like + gift + helpers;
}

function activeHelpers() {
  var now = Date.now();
  var before = S.helpers.length;
  S.helpers = S.helpers.filter(function (h) { return h.until > now; });
  if (S.helpers.length !== before) {
    // A slot freed up: pull the next queued helper in.
    while (S.helpers.length < SETTINGS.maxHelpers && S.helperQueue.length) {
      var v = S.helperQueue.shift();
      S.helpers.push({ name: v.name, photoUrl: v.photoUrl || '', until: Date.now() + SETTINGS.giftLargeHelperDurationMs });
      feed.push({ viewer: v, text: v.name + "'s helper machine started vacuuming!" });
    }
    renderHelpers();
  }
  return S.helpers;
}

function buyNext(auto) {
  var next = nextMachine();
  if (!next) return false;
  if (S.cash < next.price) return false;
  S.cash -= next.price;
  S.machineIndex++;
  TikLive.audio.chaChing();
  feed.push({ viewer: null, text: 'Upgraded to ' + next.name + '! Suction now ' + next.suction + '/s.' });
  banner('NEW MACHINE: ' + next.name + '!');
  sparkle(false);
  if (S.machineIndex === SETTINGS.machines.length - 1) winGame();
  renderLadder();
  renderHUD();
  save();
  return true;
}

function winGame() {
  if (S.won) return;
  S.won = true;
  $('winSub').textContent = 'Cash banked: $' + TikLive.fmtNum(Math.floor(S.cash)) +
    ' — pile #' + S.pileNumber + ' cleared ' + TikLive.fmtNum(Math.floor(S.totalVacuumed)) + ' in total.';
  var top = Object.keys(S.topGifters).map(function (k) { return S.topGifters[k]; })
    .sort(function (a, b) { return b.value - a.value; }).slice(0, 3);
  $('winTop').innerHTML = top.length
    ? '<div class="vv-h">TOP GIFTERS</div>' + top.map(function (g, i) {
        return '<div class="vv-vrow">' + (i + 1) + '. ' + TikLive.escapeHtml(g.name) + ' — $' + TikLive.fmtNum(g.value) + '</div>';
      }).join('')
    : '';
  $('winOverlay').hidden = false;
  TikLive.audio.fanfare();
  sparkle(true);
  feed.push({ viewer: null, text: 'GOLDEN TRUCK UNLOCKED — run complete!' });
  save();
}

function bankVacuumed(amount) {
  S.cash += amount * SETTINGS.cashPerUnitVacuumed;
  S.totalVacuumed += amount;
  S.pileRemaining -= amount;
  if (S.pileRemaining > 0) return;

  var firstPile = S.pileNumber;
  do {
    S.pileNumber++;
    var value = Math.round(S.pileValue * SETTINGS.pileRespawnMultiplier);
    if (value <= S.pileValue) {
      var equalPiles = Math.floor(-S.pileRemaining / Math.max(1, value));
      S.pileNumber += equalPiles;
      S.pileRemaining += equalPiles * Math.max(1, value);
    }
    S.pileValue = Math.max(1, value);
    S.pileRemaining += S.pileValue;
  } while (S.pileRemaining <= 0);

  TikLive.audio.chaChing();
  var cleared = S.pileNumber - firstPile;
  feed.push({ text: cleared + (cleared === 1 ? ' pile' : ' piles') + ' cleared. Fresh pile #' + S.pileNumber + '.' });
  banner('Pile #' + S.pileNumber + ' delivered · $' + TikLive.fmtNum(S.pileValue));
  sparkle(true);
}

function tick() {
  var now = Date.now();
  var dt = Math.min(500, now - lastTick);
  lastTick = now;
  if (S.paused) { renderHUD(); return; }
  var suction = currentSuction();
  var vac = suction * (dt / 1000);
  $('nozzle').classList.remove('vv-boosting');
  if (Number.isFinite(vac) && vac > 0) {
    bankVacuumed(vac);
    if (Math.random() < Math.min(.9, .18 + suction / 105)) drawSuction(vac, suction);
  }
  if (SETTINGS.autoBuy) { while (buyNext(true)) { /* keep climbing while affordable */ } }
  if (SETTINGS.sessionTimerMs > 0 && !S.sessionOver && now - S.startedAt >= SETTINGS.sessionTimerMs) {
    S.sessionOver = true;
    banner('Session time! Cash banked: $' + TikLive.fmtNum(Math.floor(S.cash)));
    feed.push({ viewer: null, text: 'Session timer ended — $' + TikLive.fmtNum(Math.floor(S.cash)) + ' banked.' });
  }
  renderHUD();
}
setInterval(tick, TICK_MS);

// ---------------------------------------------------------------- rendering
function renderPile() {
  var frac = S.pileValue > 0 ? S.pileRemaining / S.pileValue : 0;
  $('pileWrap').style.height = Math.round(70 + 330 * frac) + 'px';
  var visibleBills = Math.ceil(frac * billNodes.length);
  billNodes.forEach(function (bill, index) {
    bill.classList.toggle('vv-bill-spent', index >= visibleBills);
  });
}

function renderLadder() {
  var box = $('ladder');
  box.innerHTML = '';
  SETTINGS.machines.forEach(function (m, i) {
    var d = document.createElement('div');
    var cls = 'vv-machine';
    if (i < S.machineIndex) cls += ' vv-owned';
    else if (i === S.machineIndex) cls += ' vv-current';
    else if (i === S.machineIndex + 1) cls += ' vv-next';
    else cls += ' vv-locked';
    d.className = cls;
    var tag = i < S.machineIndex ? 'OWNED'
      : i === S.machineIndex ? 'IN USE'
      : i === S.machineIndex + 1 ? '$' + TikLive.fmtNum(m.price)
      : '$' + TikLive.fmtNum(m.price);
    d.innerHTML = '<span class="vv-m-name">' + TikLive.escapeHtml(m.name) + '</span>' +
      '<span class="vv-m-suction">' + m.suction + '/s</span>' +
      '<span class="vv-m-price">' + tag + '</span>';
    box.appendChild(d);
  });
  var next = nextMachine();
  $('btnBuy').textContent = next
    ? 'Buy ' + next.name + ' ($' + TikLive.fmtNum(next.price) + ')'
    : 'Golden Truck owned!';
  $('btnBuy').disabled = !next || S.cash < next.price;
  $('vault').dataset.machine = S.machineIndex;
}

function renderHelpers() {
  var box = $('helpers');
  box.innerHTML = '';
  activeHelpers().forEach(function (h) {
    var secs = Math.max(0, Math.ceil((h.until - Date.now()) / 1000));
    var d = document.createElement('div');
    d.className = 'vv-helper';
    d.innerHTML = TikLive.avatarHTML(h, 44) +
      '<span class="vv-helper-name">' + TikLive.escapeHtml(h.name) + '</span>' +
      '<span class="vv-helper-time">' + secs + 's</span>';
    box.appendChild(d);
  });
  if (S.helperQueue.length) {
    var q = document.createElement('div');
    q.className = 'vv-helper-queue';
    q.textContent = S.helperQueue.length + ' helper machine(s) queued';
    box.appendChild(q);
  }
}

function renderHUD() {
  var suction = currentSuction();
  var next = nextMachine();
  $('btnBuy').disabled = !next || S.cash < next.price;
  $('upgradePrice').textContent = next
    ? next.name + ' · $' + TikLive.fmtNum(Math.max(0, Math.ceil(next.price - S.cash))) + ' to buy'
    : 'All machines unlocked';
  $('upgradeProgress').style.width = (next ? Math.min(100, 100 * S.cash / next.price) : 100) + '%';
  $('vault').classList.toggle('vv-paused', S.paused);
  $('cashTotal').textContent = '$' + TikLive.fmtNum(Math.floor(S.cash));
  $('cashSub').textContent = 'Pile #' + S.pileNumber + ' — ' + machine().name + ' in use' +
    (S.won ? ' — GOLDEN TRUCK!' : '');
  barPile.set(Math.round(S.pileRemaining), S.pileValue);
  barPile.setLabel('PILE #' + S.pileNumber + ' REMAINING');
  barSuction.set(suction, 220);
  barSuction.setValueText(Math.round(suction * 10) / 10 + ' /s');
  $('suctionNum').textContent = (Math.round(suction * 10) / 10) + ' /s' +
    (S.giftBoostUntil > Date.now() ? '  (+' + Math.round(S.giftBoostPct * 100) + '% gift boost)' : '') +
    (S.likeBoosts.length ? '  (' + S.likeBoosts.length + ' like boosts)' : '');
  var top = Object.keys(S.topGifters).map(function (k) { return S.topGifters[k]; })
    .sort(function (a, b) { return b.value - a.value; }).slice(0, 5)
    .map(function (g) { return { name: g.name, photoUrl: g.photoUrl, value: g.value }; });
  lb.render(top);
  if (SETTINGS.sessionTimerMs > 0) {
    var left = Math.max(0, SETTINGS.sessionTimerMs - (Date.now() - S.startedAt));
    $('sessionInfo').textContent = S.sessionOver ? 'Session over' : 'Session: ' + Math.ceil(left / 1000) + 's left';
  } else {
    $('sessionInfo').textContent = '';
  }
  renderPile();
  renderHelpers();
  // Vacuum hum pitch proxy: nozzle wiggles faster with suction.
  $('nozzle').style.animationDuration = Math.max(0.25, 1.6 - suction / 60) + 's';
}

// Build the cash pile bills once (pure CSS art).
(function buildPile() {
  var pile = $('pile');
  for (var i = 0; i < 26; i++) {
    var b = document.createElement('div');
    b.className = 'vv-bill';
    b.textContent = '$';
    b.style.left = (10 + (i * 37) % 300) + 'px';
    b.style.bottom = Math.floor(i / 6) * 46 + 'px';
    b.style.transform = 'rotate(' + ((i * 29) % 24 - 12) + 'deg)';
    pile.appendChild(b);
    billNodes.push(b);
  }
})();

// ---------------------------------------------------------------- events
var likeMeter = TikLive.createLikeMeter(SETTINGS.likeBucketMs, function (n) {
  S.totalLikes += n;
  S.likeBoosts.push({ amount: n * SETTINGS.likeSuction, until: Date.now() + SETTINGS.likeSuctionDurationMs });
  renderHUD();
  save();
});

function spawnBundle(viewer) {
  S.bundlesSpawned++;
  S.pileValue += SETTINGS.bundleCashValue;
  S.pileRemaining += SETTINGS.bundleCashValue;
  var box = $('bundles');
  var d = document.createElement('div');
  d.className = 'vv-bundle';
  d.innerHTML = TikLive.avatarHTML(viewer, 40) +
    '<span class="vv-bundle-name">' + TikLive.escapeHtml(viewer.name) + '</span>' +
    '<span class="vv-bundle-cash">+$' + SETTINGS.bundleCashValue + '</span>';
  box.appendChild(d);
  setTimeout(function () { d.remove(); }, 4500);
  while (box.children.length > 6) box.removeChild(box.firstChild);
  feed.push({ viewer: viewer, text: viewer.name + ' dropped a cash bundle (+$' + SETTINGS.bundleCashValue + ')!' });
}

TikLive.on('comment', function (ev) {
  S.events++;
  S.totalComments++;
  var t = (ev.text || '').trim().toUpperCase();
  if (t === SETTINGS.joinWord) {
    banner('Welcome to the vault, ' + ev.viewer.name + '!');
    feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' joined the vault crew!' });
  }
  if (cooldowns.check('bundle:' + ev.viewer.name, SETTINGS.bundleCooldownMs)) {
    spawnBundle(ev.viewer);
  }
  renderHUD();
});

TikLive.on('like', function (ev) {
  S.events++;
  likeMeter.add(ev.count || 1);
});

TikLive.on('gift', function (ev) {
  S.events++;
  S.totalGifts++;
  var g = S.topGifters[ev.viewer.name] || { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', value: 0 };
  g.photoUrl = ev.viewer.photoUrl || g.photoUrl;
  g.value += ev.coins || 0;
  S.topGifters[ev.viewer.name] = g;
  attackQueue.push({ run: function () { doGift(ev); } });
  renderHUD();
});

function doGift(ev) {
  if (ev.tier === 'small') {
    S.giftBoostPct = Math.min(1, S.giftBoostPct + SETTINGS.giftSmall.suctionPct);
    S.giftBoostUntil = Date.now() + SETTINGS.giftSmall.durationMs;
    feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' boosted suction +' +
      Math.round(SETTINGS.giftSmall.suctionPct * 100) + '% for 10s!' });
    TikLive.audio.beep(740, 120);
  } else if (ev.tier === 'medium') {
    S.cash += SETTINGS.giftMediumCashBonus;
    feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' dropped a cash bonus of $' +
      TikLive.fmtNum(SETTINGS.giftMediumCashBonus) + '!' });
    TikLive.audio.chaChing();
    sparkle(false);
  } else {
    if (activeHelpers().length < SETTINGS.maxHelpers) {
      S.helpers.push({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', until: Date.now() + SETTINGS.giftLargeHelperDurationMs });
      feed.push({ viewer: ev.viewer, text: ev.viewer.name + "'s helper machine is vacuuming for 30s!" });
    } else {
      S.helperQueue.push(ev.viewer);
      feed.push({ viewer: ev.viewer, text: ev.viewer.name + "'s helper machine is queued (5 already running)!" });
    }
    TikLive.audio.chaChing();
    sparkle(true);
  }
  renderHUD();
  save();
}

TikLive.on('follow', function (ev) {
  S.events++;
  S.totalFollows++;
  S.cash += SETTINGS.followCashBonus;
  banner('Thanks for the follow, ' + ev.viewer.name + '! +$' + SETTINGS.followCashBonus);
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' followed — +$' + SETTINGS.followCashBonus + ' bonus!' });
  TikLive.audio.chaChing();
  renderHUD();
  save();
});

TikLive.on('share', function (ev) {
  S.events++;
  S.totalShares++;
  sparkle(true);
  banner(ev.viewer.name + ' shared the LIVE!');
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' shared the stream — golden sparkles!' });
  TikLive.audio.pop();
  renderHUD();
});

TikLive.on('join', function (ev) {
  S.events++;
  banner('Welcome, ' + ev.viewer.name + '!');
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' joined the stream.' });
});

// ---------------------------------------------------------------- controls
$('btnBuy').addEventListener('click', function () { buyNext(false); });
$('btnPause').addEventListener('click', function () {
  S.paused = !S.paused;
  this.textContent = S.paused ? 'Resume' : 'Pause';
  lastTick = Date.now();
});
$('btnReset').addEventListener('click', resetGame);
$('btnMute').addEventListener('click', function () {
  TikLive.audio.setMuted(!TikLive.audio.isMuted());
  this.textContent = TikLive.audio.isMuted() ? 'Unmute' : 'Mute';
});
$('btnKeepGoing').addEventListener('click', function () { $('winOverlay').hidden = true; });
if (TikLive.audio.isMuted()) $('btnMute').textContent = 'Unmute';

function resetGame() {
  S.cash = 0;
  S.pileValue = SETTINGS.startingPileValue;
  S.pileRemaining = SETTINGS.startingPileValue;
  S.pileNumber = 1;
  S.machineIndex = 0;
  S.totalVacuumed = 0;
  S.totalLikes = 0; S.totalGifts = 0; S.totalComments = 0; S.totalShares = 0; S.totalFollows = 0;
  S.bundlesSpawned = 0;
  S.likeBoosts = [];
  S.giftBoostPct = 0; S.giftBoostUntil = 0;
  S.helpers = []; S.helperQueue = [];
  S.topGifters = {};
  S.won = false;
  S.paused = false;
  S.startedAt = Date.now();
  S.sessionOver = false;
  $('winOverlay').hidden = true;
  $('btnPause').textContent = 'Pause';
  feed.push({ viewer: null, text: 'Vault reset — fresh pile of $' + TikLive.fmtNum(SETTINGS.startingPileValue) + '!' });
  renderLadder();
  renderHUD();
  save();
}

// ---------------------------------------------------------------- persistence
function save() {
  store.save({
    cash: S.cash, pileValue: S.pileValue, pileRemaining: S.pileRemaining, pileNumber: S.pileNumber,
    machineIndex: S.machineIndex, totalVacuumed: S.totalVacuumed,
    totalLikes: S.totalLikes, totalGifts: S.totalGifts, totalComments: S.totalComments,
    totalShares: S.totalShares, totalFollows: S.totalFollows,
    bundlesSpawned: S.bundlesSpawned, topGifters: S.topGifters, won: S.won
  });
}
setInterval(save, 15000);

(function restore() {
  var saved = store.load(SETTINGS.persistMs);
  if (!saved) return;
  try {
    S.cash = saved.cash || 0;
    S.pileValue = saved.pileValue || SETTINGS.startingPileValue;
    S.pileRemaining = saved.pileRemaining ?? S.pileValue;
    S.pileNumber = saved.pileNumber || 1;
    S.machineIndex = Math.min(saved.machineIndex || 0, SETTINGS.machines.length - 1);
    S.totalVacuumed = saved.totalVacuumed || 0;
    S.totalLikes = saved.totalLikes || 0;
    S.totalGifts = saved.totalGifts || 0;
    S.totalComments = saved.totalComments || 0;
    S.totalShares = saved.totalShares || 0;
    S.totalFollows = saved.totalFollows || 0;
    S.bundlesSpawned = saved.bundlesSpawned || 0;
    S.topGifters = saved.topGifters || {};
    S.won = !!saved.won;
    if (S.won) $('winOverlay').hidden = false;
  } catch (e) { /* corrupt save: start fresh */ }
})();

// ---------------------------------------------------------------- demo sequence + register
window.__tikliveDemoSequence = [
  { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'ME' }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'lets gooo' }, delayMs: 300 },
  { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 400 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
  { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
  { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
  { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 100 }, delayMs: 400 },
  { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 400 },
  { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 400 },
  { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'ME' }, delayMs: 400 }
];

TikLive.registerGame(SETTINGS.gameId, {
  settings: SETTINGS,
  getState: function () {
    return {
      game: SETTINGS.gameId,
      cash: Math.floor(S.cash),
      pileRemaining: Math.floor(S.pileRemaining),
      pileValue: S.pileValue,
      pileNumber: S.pileNumber,
      machineIndex: S.machineIndex,
      machineName: machine().name,
      suction: Math.round(currentSuction() * 10) / 10,
      totalVacuumed: Math.floor(S.totalVacuumed),
      totalLikes: S.totalLikes,
      totalGifts: S.totalGifts,
      totalComments: S.totalComments,
      totalShares: S.totalShares,
      totalFollows: S.totalFollows,
      bundlesSpawned: S.bundlesSpawned,
      helpersActive: activeHelpers().length,
      helpersQueued: S.helperQueue.length,
      won: S.won,
      events: S.events,
      queueLength: attackQueue.length()
    };
  },
  reset: resetGame
});

renderLadder();
renderHUD();
