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
  if (window.__art) __art.sparkle(gold);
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
  if (window.__art) __art.upgrade();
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
  if (window.__art) __art.win();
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
  if (window.__art) __art.bundle(viewer);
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
  if (window.__art) __art.gift(ev.tier, ev.viewer);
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
  if (window.__art) __art.follow(ev.viewer);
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

/* ================================================================
   ART LAYER (presentation only) — canvas vault, cat operator,
   evolving vacuum machine, animated cash pile + suction stream.
   Reads S/SETTINGS, never writes game state.
   ================================================================ */
(function () {
  var canvas = $('vv-canvas'); if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height, TAU = Math.PI * 2;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var GROUND = 632;

  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function ell(x, y, rx, ry, c) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = c; ctx.fill(); }
  function circ(x, y, r, c) { ell(x, y, r, r, c); }
  function tri(x1, y1, x2, y2, x3, y3, c) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
    ctx.fillStyle = c; ctx.fill();
  }
  function line(x1, y1, x2, y2, c, w) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, Math.round(r * f)); g = Math.min(255, Math.round(g * f)); b = Math.min(255, Math.round(b * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h; }

  var particles = [], popups = [], flyers = [], bundles = [];
  var celebrateUntil = 0, boostUntil = 0, machinePopAt = 0, lastSpawn = 0;
  var MACHINE_COLS = ['#7dd3fc', '#fb923c', '#4ade80', '#c084fc', '#22d3ee', '#ffd700'];

  function burst(x, y, colors, n, speed, life, size) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, sp = speed * (.35 + Math.random() * .85);
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * .4,
        life: 0, max: life * (.6 + Math.random() * .7), size: size * (.6 + Math.random() * .9),
        color: colors[i % colors.length], grav: .14, shape: 'dot', rot: 0 });
    }
    if (particles.length > 380) particles.splice(0, particles.length - 380);
  }
  function coinShower(n) {
    for (var i = 0; i < n; i++) particles.push({
      x: 80 + Math.random() * (W - 160), y: -24 - Math.random() * 200,
      vx: (Math.random() - .5) * 1.6, vy: 2.4 + Math.random() * 2.6, life: 0,
      max: 170 + Math.random() * 70, size: 10 + Math.random() * 9,
      color: '#ffd700', grav: .03, shape: 'coin', rot: Math.random() * TAU, vr: (Math.random() - .5) * .35 });
  }
  function popup(x, y, text, color, size) {
    popups.push({ x: x, y: y, text: text, color: color, size: size || 46, life: 0 });
    if (popups.length > 8) popups.shift();
  }
  function pileGeom() {
    var frac = S.pileValue > 0 ? Math.max(0, Math.min(1, S.pileRemaining / S.pileValue)) : 0;
    return { frac: frac, cx: 726, base: 646, w: 300 + 170 * frac, h: 84 + 232 * frac };
  }
  function nozzlePos() {
    var catX = S.machineIndex >= 5 ? 486 : 424;
    return { x: catX + 118, y: 448, catX: catX };
  }

  window.__art = {
    sparkle: function (gold) {
      var p = pileGeom();
      burst(p.cx, p.base - p.h * .7, gold ? ['#ffd700', '#ffec8b', '#ffb700', '#fff6bf'] : ['#7CFC00', '#2ed573', '#a3e635'],
        gold ? 40 : 26, 7, 62, 8);
    },
    bundle: function (viewer) {
      bundles.push({ name: viewer.name, x: 600 + Math.random() * 260, y: -70, vy: 0, sway: Math.random() * TAU });
      if (bundles.length > 4) bundles.shift();
    },
    gift: function (tier, viewer) {
      var nz = nozzlePos();
      if (tier === 'small') { boostUntil = performance.now() + 2600; popup(nz.x + 60, nz.y - 96, 'SUCTION +10%', '#7dd3fc', 40); }
      else if (tier === 'medium') {
        coinShower(46);
        popup(516, 210, '+$' + SETTINGS.giftMediumCashBonus, '#7CFC00', 66);
        if (viewer) popup(516, 262, viewer.name, '#ffffff', 32);
      } else {
        celebrateUntil = performance.now() + 1600;
        burst(180, GROUND - 60, ['#ffd700', '#ffffff', '#7CFC00'], 34, 7, 58, 8);
        popup(240, GROUND - 190, 'HELPER IN!', '#ffd700', 42);
      }
    },
    upgrade: function () {
      machinePopAt = performance.now();
      celebrateUntil = performance.now() + 1800;
      burst(230, GROUND - 150, [MACHINE_COLS[S.machineIndex], '#ffffff', '#ffd700'], 44, 8.5, 66, 9);
    },
    win: function () { coinShower(110); celebrateUntil = performance.now() + 4200; },
    follow: function (viewer) {
      var nz = nozzlePos();
      for (var i = 0; i < 12; i++) particles.push({
        x: nz.catX - 70 + Math.random() * 150, y: GROUND - 190 - Math.random() * 40,
        vx: (Math.random() - .5) * .9, vy: -1.7 - Math.random() * 1.5, life: 0, max: 78,
        size: 10 + Math.random() * 8, color: '#ff6b9d', grav: -.012, shape: 'heart', rot: 0 });
      popup(nz.catX, GROUND - 300, '+$' + SETTINGS.followCashBonus, '#7CFC00', 44);
    }
  };

  /* ---------------- backdrop: vault interior ---------------- */
  function goldBar(x, y, s) {
    ctx.fillStyle = '#c9930a';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 14 * s, y - 17 * s);
    ctx.lineTo(x + 52 * s, y - 17 * s); ctx.lineTo(x + 66 * s, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd700';
    ctx.beginPath(); ctx.moveTo(x + 14 * s, y - 17 * s); ctx.lineTo(x + 52 * s, y - 17 * s);
    ctx.lineTo(x + 58 * s, y - 7 * s); ctx.lineTo(x + 8 * s, y - 7 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(x + 18 * s, y - 15 * s, 20 * s, 3.4 * s);
  }
  function moneyBag(x, y, s, label) {
    ell(x, y - 26 * s, 34 * s, 30 * s, '#3f9e57');
    ell(x - 11 * s, y - 40 * s, 15 * s, 17 * s, 'rgba(255,255,255,.20)');
    tri(x - 13 * s, y - 50 * s, x + 13 * s, y - 50 * s, x, y - 74 * s, '#2f7d43');
    ctx.fillStyle = '#8a5a1e'; rr(x - 15 * s, y - 56 * s, 30 * s, 9 * s, 4 * s); ctx.fill();
    if (label) {
      ctx.fillStyle = '#eaffea'; ctx.font = '900 ' + Math.round(30 * s) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', x, y - 25 * s);
    }
  }

  function drawBackdrop(t) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#46536b'); g.addColorStop(.55, '#333f55'); g.addColorStop(1, '#232c3f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // wall panels + rivets
    ctx.strokeStyle = 'rgba(10,16,30,.55)'; ctx.lineWidth = 4;
    for (var px = 0; px <= W; px += 172) { ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, 548); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, 274); ctx.lineTo(W, 274); ctx.stroke();
    ctx.fillStyle = '#8fa3bd';
    for (var rx = 22; rx < W; rx += 86) for (var ry = 22; ry < 548; ry += 126) circ(rx, ry, 4.5, '#8fa3bd');
    // warm light wash
    var wash = ctx.createRadialGradient(516, -80, 60, 516, -80, 760);
    wash.addColorStop(0, 'rgba(255,224,150,.30)'); wash.addColorStop(1, 'rgba(255,224,150,0)');
    ctx.fillStyle = wash; ctx.fillRect(0, 0, W, 560);

    // shelves with gold + bags (left wall)
    [150, 262].forEach(function (sy, si) {
      ctx.fillStyle = '#1c2537'; ctx.fillRect(24, sy, 308, 14);
      ctx.fillStyle = '#5d6d8c'; ctx.fillRect(24, sy, 308, 4);
      tri(44, sy + 14, 44, sy + 44, 76, sy + 14, '#39466a');
      tri(300, sy + 14, 300, sy + 44, 268, sy + 14, '#39466a');
      if (si === 0) { goldBar(40, sy, 1); goldBar(118, sy, 1); goldBar(79, sy - 19, 1); moneyBag(262, sy, .92, true); }
      else { moneyBag(84, sy, 1, true); moneyBag(168, sy, .85, true); goldBar(222, sy, 1); goldBar(252, sy - 19, .9); }
    });
    // vault sign plate
    ctx.fillStyle = '#171307'; rr(58, 34, 240, 58, 12); ctx.fill();
    ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 3.5; rr(58, 34, 240, 58, 12); ctx.stroke();
    ctx.fillStyle = '#ffd700'; ctx.font = '900 36px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('★ VAULT 7 ★', 178, 64);

    // giant vault door (right, behind pile)
    var dx = 726, dy = 262, dr = 208;
    circ(dx, dy, dr + 16, '#1a2233');
    var ring = ctx.createConicGradient ? null : null;
    circ(dx, dy, dr, '#5d6d8c');
    circ(dx, dy, dr - 26, '#46536b');
    circ(dx, dy, dr - 58, '#5d6d8c');
    circ(dx, dy, dr - 88, '#3a465e');
    // bolts around ring
    for (var bi = 0; bi < 16; bi++) {
      var ba = bi / 16 * TAU;
      circ(dx + Math.cos(ba) * (dr - 13), dy + Math.sin(ba) * (dr - 13), 9, '#2b3549');
      circ(dx + Math.cos(ba) * (dr - 13) - 2.5, dy + Math.sin(ba) * (dr - 13) - 2.5, 3.4, '#aebdd4');
    }
    // hinge blocks
    ctx.fillStyle = '#2b3549';
    rr(dx + dr - 6, dy - 120, 40, 62, 10); ctx.fill();
    rr(dx + dr - 6, dy + 58, 40, 62, 10); ctx.fill();
    circ(dx + dr + 14, dy - 89, 9, '#8fa3bd'); circ(dx + dr + 14, dy + 89, 9, '#8fa3bd');
    // rotating spoke wheel
    var rot = reduced ? .4 : t / 9000;
    ctx.strokeStyle = '#232c3f'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    for (var si2 = 0; si2 < 3; si2++) {
      var a = rot + si2 * TAU / 3;
      ctx.beginPath();
      ctx.moveTo(dx - Math.cos(a) * 104, dy - Math.sin(a) * 104);
      ctx.lineTo(dx + Math.cos(a) * 104, dy + Math.sin(a) * 104);
      ctx.stroke();
      circ(dx + Math.cos(a) * 104, dy + Math.sin(a) * 104, 15, '#232c3f');
      circ(dx - Math.cos(a) * 104, dy - Math.sin(a) * 104, 15, '#232c3f');
    }
    ctx.beginPath(); ctx.arc(dx, dy, 104, 0, TAU);
    ctx.strokeStyle = 'rgba(35,44,63,.65)'; ctx.lineWidth = 9; ctx.stroke();
    // gold hub + keypad
    var hub = ctx.createRadialGradient(dx - 14, dy - 16, 8, dx, dy, 56);
    hub.addColorStop(0, '#fff3b0'); hub.addColorStop(.6, '#ffd700'); hub.addColorStop(1, '#c9930a');
    ctx.fillStyle = hub; ctx.beginPath(); ctx.arc(dx, dy, 54, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#7a5a06'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#5a3d00'; ctx.font = '900 27px system-ui, sans-serif';
    ctx.fillText('VAULT', dx, dy - 8);
    ctx.font = '900 19px system-ui, sans-serif'; ctx.fillText('★ ★ ★', dx, dy + 20);
    ctx.fillStyle = '#131a30'; rr(dx - 196, dy + 96, 62, 82, 10); ctx.fill();
    ctx.strokeStyle = '#8fa3bd'; ctx.lineWidth = 3; rr(dx - 196, dy + 96, 62, 82, 10); ctx.stroke();
    for (var ky = 0; ky < 3; ky++) for (var kx = 0; kx < 3; kx++)
      circ(dx - 180 + kx * 16, dy + 118 + ky * 17, 5, (kx + ky) % 3 ? '#39466a' : '#4ade80');
    circ(dx - 165, dy + 106, 4, (Math.floor(t / 600) % 2) ? '#ff4757' : '#7a1f2b');

    // hanging lamps + cones
    [300, 560, 860].forEach(function (lx, li) {
      line(lx, 0, lx, 52, '#232c3f', 6);
      tri(lx - 42, 88, lx + 42, 88, lx, 46, '#2b3549');
      circ(lx, 92, 15, 'rgba(255,240,190,.4)'); circ(lx, 90, 9.5, '#fff3cf');
      var cone = ctx.createLinearGradient(lx, 92, lx, 620);
      cone.addColorStop(0, 'rgba(255,240,190,.15)'); cone.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = cone;
      ctx.beginPath(); ctx.moveTo(lx - 36, 92); ctx.lineTo(lx + 36, 92);
      ctx.lineTo(lx + 190, 630); ctx.lineTo(lx - 190, 630); ctx.closePath(); ctx.fill();
    });
    // security camera (top right)
    ctx.save(); ctx.translate(962, 44); ctx.rotate(.5);
    ctx.fillStyle = '#232c3f'; rr(-16, -16, 74, 34, 10); ctx.fill();
    circ(52, 1, 13, '#131a30'); circ(52, 1, 7, '#3b82f6'); circ(49, -2, 2.6, '#dbeafe');
    ctx.restore();
    circ(936, 26, 6, (Math.floor(t / 700) % 2) ? '#ff4757' : '#7a1f2b');
    line(962, 30, 962, 4, '#232c3f', 8);

    // floor: tiles, hazard stripe, red carpet
    var fg = ctx.createLinearGradient(0, 548, 0, H);
    fg.addColorStop(0, '#3d4a63'); fg.addColorStop(1, '#1e2739');
    ctx.fillStyle = fg; ctx.fillRect(0, 548, W, H - 548);
    ctx.strokeStyle = 'rgba(10,16,30,.5)'; ctx.lineWidth = 3;
    for (var fx = -200; fx < W + 200; fx += 128) {
      ctx.beginPath(); ctx.moveTo(fx, 548); ctx.lineTo(fx - 70, H); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, 600); ctx.lineTo(W, 600); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(0, 548, W, 5);
    for (var hz = 0; hz < W; hz += 56) {
      ctx.fillStyle = (hz / 56) % 2 ? '#f5b301' : '#232c3f';
      ctx.beginPath(); ctx.moveTo(hz, 548); ctx.lineTo(hz + 28, 548);
      ctx.lineTo(hz + 16, 566); ctx.lineTo(hz - 12, 566); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(150,28,44,.85)';
    ctx.beginPath(); ctx.moveTo(330, 566); ctx.lineTo(700, 566); ctx.lineTo(790, H); ctx.lineTo(240, H); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,0,.55)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(330, 566); ctx.lineTo(240, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(700, 566); ctx.lineTo(790, H); ctx.stroke();
  }

  /* ---------------- cash pile ---------------- */
  function billStack(x, y, w, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = '#2f8f4e'; rr(-w / 2, -15, w, 30, 5); ctx.fill();
    ctx.fillStyle = '#57c873'; rr(-w / 2, -15, w, 13, 5); ctx.fill();
    ctx.strokeStyle = '#1d5c33'; ctx.lineWidth = 2.5; rr(-w / 2, -15, w, 30, 5); ctx.stroke();
    ctx.fillStyle = '#f5d76e'; ctx.fillRect(-11, -15, 22, 30); // strap
    ctx.fillStyle = '#8a5a1e'; ctx.font = '900 15px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, 1);
    ell(-w / 2 + 17, 0, 8, 6, 'rgba(234,255,234,.65)');
    ell(w / 2 - 17, 0, 8, 6, 'rgba(234,255,234,.65)');
    ctx.restore();
  }
  function coinStack(x, y, n) {
    for (var i = 0; i < n; i++) {
      ell(x, y - i * 9, 21, 8, i % 2 ? '#f5b301' : '#ffd700');
      ctx.strokeStyle = '#b47a19'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(x, y - i * 9, 21, 8, 0, 0, TAU); ctx.stroke();
    }
    ell(x, y - (n - 1) * 9 - 2, 12, 4.5, '#fff3b0');
  }
  function gem(x, y, s, col) {
    tri(x - s, y - s * .4, x + s, y - s * .4, x, y + s, col);
    tri(x - s, y - s * .4, x, y - s, x + s, y - s * .4, shade(col, 1.35));
    tri(x - s * .4, y - s * .4, x, y + s * .5, x + s * .2, y - s * .4, 'rgba(255,255,255,.5)');
  }
  function drawPile(t) {
    var p = pileGeom();
    ell(p.cx, p.base + 8, p.w * .58, 26, 'rgba(4,8,18,.45)');
    // mound base
    var mg = ctx.createLinearGradient(0, p.base - p.h, 0, p.base);
    mg.addColorStop(0, '#57c873'); mg.addColorStop(1, '#23703c');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(p.cx - p.w / 2, p.base);
    ctx.quadraticCurveTo(p.cx - p.w / 2 - 8, p.base - p.h * .86, p.cx - p.w * .16, p.base - p.h);
    ctx.quadraticCurveTo(p.cx, p.base - p.h * 1.06, p.cx + p.w * .16, p.base - p.h);
    ctx.quadraticCurveTo(p.cx + p.w / 2 + 8, p.base - p.h * .86, p.cx + p.w / 2, p.base);
    ctx.closePath(); ctx.fill();
    // bill stacks in rows up the mound (count scales with remaining)
    var rows = 2 + Math.round(p.frac * 5);
    for (var r = 0; r < rows; r++) {
      var k = r / Math.max(1, rows - 1);
      var y = p.base - 18 - k * (p.h - 46);
      var rowW = p.w * (1 - k * .52);
      var n = Math.max(1, Math.round(rowW / 118));
      for (var i = 0; i < n; i++) {
        var x = p.cx + (r % 2 ? 24 : -24) + (n === 1 ? 0 : (i / (n - 1) - .5) * (rowW - 104));
        var jig = reduced || S.paused ? 0 : Math.sin(t / 130 + r * 2.1 + i * 1.7) * (1 + currentSuction() / 26);
        billStack(x + jig, y + Math.abs(jig) * .4, 104, ((r * 7 + i * 13) % 9 - 4) * .022);
      }
    }
    // loose bills, coins, gems, bags around the mound
    coinStack(p.cx - p.w / 2 + 26, p.base - 4, 3 + Math.round(p.frac * 4));
    coinStack(p.cx + p.w / 2 - 30, p.base - 4, 2 + Math.round(p.frac * 5));
    if (p.frac > .25) { goldBar(p.cx - p.w / 2 + 58, p.base - 6, .95); goldBar(p.cx + p.w / 2 - 128, p.base - 6, .95); }
    if (p.frac > .45) moneyBag(p.cx + p.w * .3, p.base - p.h * .52, .95, true);
    if (p.frac > .15) moneyBag(p.cx - p.w * .34, p.base - p.h * .34, .8, true);
    gem(p.cx - p.w * .18, p.base - p.h * .78, 17, '#38bdf8');
    gem(p.cx + p.w * .22, p.base - p.h * .66, 14, '#f472b6');
    gem(p.cx + 8, p.base - p.h - 6, 19, '#a78bfa');
    // glints
    if (!reduced) for (var gi = 0; gi < 7; gi++) {
      var gx = p.cx + Math.sin(gi * 2.4) * p.w * .36;
      var gy = p.base - p.h * (.3 + (gi % 4) * .18);
      var ga = Math.max(0, Math.sin(t / 480 + gi * 1.9));
      if (ga > .72) {
        ctx.strokeStyle = 'rgba(255,246,200,' + ga + ')'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        line(gx - 11, gy, gx + 11, gy, 'rgba(255,246,200,' + ga + ')', 3);
        line(gx, gy - 11, gx, gy + 11, 'rgba(255,246,200,' + ga + ')', 3);
      }
    }
  }

  /* ---------------- vacuum machine (evolves per tier) ---------------- */
  function wheel(x, y, r) {
    circ(x, y, r, '#1c2537'); circ(x, y, r * .55, '#8fa3bd'); circ(x, y, r * .24, '#39466a');
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r * .8, 0, TAU); ctx.stroke();
  }
  function gauge(x, y, r, frac, col) {
    circ(x, y, r, '#f4f7fb'); ctx.strokeStyle = '#39466a'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    for (var i = 0; i <= 4; i++) {
      var a = Math.PI * .75 + i * Math.PI * 1.5 / 4;
      line(x + Math.cos(a) * r * .72, y + Math.sin(a) * r * .72,
           x + Math.cos(a) * r * .9, y + Math.sin(a) * r * .9, '#39466a', 2.6);
    }
    var na = Math.PI * .75 + Math.min(1, frac) * Math.PI * 1.5;
    line(x, y, x + Math.cos(na) * r * .74, y + Math.sin(na) * r * .74, col, 4);
    circ(x, y, 4, '#39466a');
  }
  function drawMachine(t) {
    var idx = S.machineIndex, col = MACHINE_COLS[idx];
    var pop = 1;
    if (machinePopAt && performance.now() - machinePopAt < 520)
      pop = 1 + Math.sin((performance.now() - machinePopAt) / 520 * Math.PI) * .13;
    var shake = reduced || S.paused ? 0 : Math.sin(t / 42) * Math.min(2.4, .5 + currentSuction() / 42);
    ctx.save();
    ctx.translate(228 + shake, GROUND);
    ctx.scale(pop, pop);
    ell(0, 6, idx >= 5 ? 215 : 118, 17, 'rgba(4,8,18,.45)');
    if (idx === 0) { // Hand Vac: little canister
      ctx.fillStyle = shade(col, .8); rr(-62, -104, 124, 96, 26); ctx.fill();
      ctx.fillStyle = col; rr(-62, -104, 124, 34, 16); ctx.fill();
      ell(0, -58, 34, 26, 'rgba(255,255,255,.28)');
      ctx.strokeStyle = '#39466a'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(0, -104, 38, Math.PI, TAU); ctx.stroke();
      gauge(0, -82, 19, currentSuction() / 40, '#e11d48');
      wheel(-38, -6, 17); wheel(38, -6, 17);
      ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('HAND VAC', 0, -26);
    } else if (idx === 5) { // Golden Truck
      var tg = ctx.createLinearGradient(0, -230, 0, 0);
      tg.addColorStop(0, '#ffe873'); tg.addColorStop(1, '#d99a06');
      ctx.fillStyle = tg; rr(-208, -196, 268, 158, 16); ctx.fill();       // cargo bed
      ctx.strokeStyle = '#8a5a06'; ctx.lineWidth = 4; rr(-208, -196, 268, 158, 16); ctx.stroke();
      ctx.fillStyle = 'rgba(138,90,6,.5)';
      for (var sl = 0; sl < 4; sl++) ctx.fillRect(-196 + sl * 64, -188, 8, 142);
      moneyBag(-150, -196, 1.05, true); moneyBag(-62, -196, 1.15, true); goldBar(-196, -200, 1.05);
      ctx.fillStyle = tg;                                                   // cab
      ctx.beginPath(); ctx.moveTo(60, -38); ctx.lineTo(60, -168);
      ctx.quadraticCurveTo(60, -196, 92, -196); ctx.lineTo(140, -196);
      ctx.quadraticCurveTo(196, -150, 206, -96); ctx.lineTo(210, -38); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#8a5a06'; ctx.stroke();
      ctx.fillStyle = '#bfe6ff'; rr(78, -182, 66, 56, 10); ctx.fill();      // window
      ctx.fillStyle = 'rgba(255,255,255,.65)'; tri(86, -182, 112, -182, 92, -126, 'rgba(255,255,255,.65)');
      circ(196, -70, 14, '#fff3cf'); circ(196, -70, 20, 'rgba(255,243,207,.35)'); // headlight
      ctx.fillStyle = '#8a5a06'; rr(52, -52, 162, 16, 7); ctx.fill();
      ctx.fillStyle = '#5a3d00'; ctx.font = '900 27px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('GOLDEN TRUCK', -74, -104);
      ctx.font = '900 34px system-ui, sans-serif'; ctx.fillText('★ $ ★', -74, -62);
      wheel(-148, -8, 34); wheel(-52, -8, 34); wheel(140, -8, 38);
      if (!reduced && !S.paused && Math.random() < .3) particles.push({
        x: 228 - 222, y: GROUND - 46, vx: -2.4 - Math.random() * 2, vy: -.6 - Math.random(),
        life: 0, max: 40, size: 9 + Math.random() * 8, color: 'rgba(200,210,225,.8)', grav: -.02, shape: 'dot', rot: 0 });
    } else { // drum machines, growing + gaining kit
      var w = 138 + idx * 22, hgt = 158 + idx * 26;
      var bg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      bg.addColorStop(0, shade(col, .62)); bg.addColorStop(.38, shade(col, 1.12));
      bg.addColorStop(.62, col); bg.addColorStop(1, shade(col, .55));
      ctx.fillStyle = bg; rr(-w / 2, -hgt, w, hgt - 14, 30); ctx.fill();
      ctx.strokeStyle = 'rgba(10,16,30,.45)'; ctx.lineWidth = 4; rr(-w / 2, -hgt, w, hgt - 14, 30); ctx.stroke();
      ell(0, -hgt + 4, w / 2, 17, shade(col, 1.22));                        // lid
      ell(0, -hgt + 2, w / 2 - 16, 11, shade(col, .8));
      ctx.fillStyle = 'rgba(255,255,255,.30)'; rr(-w / 2 + 14, -hgt + 26, 20, hgt - 70, 10); ctx.fill();
      // ribbed bands
      ctx.fillStyle = 'rgba(10,16,30,.28)';
      ctx.fillRect(-w / 2, -hgt + 52, w, 9); ctx.fillRect(-w / 2, -64, w, 9);
      gauge(0, -hgt + 96, 27 + idx * 2, currentSuction() / 160, '#e11d48');
      ctx.fillStyle = '#fff'; ctx.font = '900 ' + (19 + idx) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(SETTINGS.machines[idx].name.toUpperCase(), 0, -40);
      // warning light
      var blinkOn = Math.floor(t / 420) % 2 === 0;
      circ(0, -hgt - 16, 17, blinkOn ? 'rgba(255,90,90,.4)' : 'rgba(255,90,90,.12)');
      circ(0, -hgt - 16, 10.5, blinkOn ? '#ff5a5a' : '#a33');
      ctx.fillStyle = '#39466a'; rr(-13, -hgt - 8, 26, 10, 4); ctx.fill();
      if (idx >= 2) { // turbo spoiler + exhaust flames
        ctx.fillStyle = shade(col, .7);
        tri(-w / 2 - 6, -hgt + 30, -w / 2 - 52, -hgt - 6, -w / 2 + 8, -hgt - 2, shade(col, .7));
        if (!reduced && !S.paused) {
          var fl = 16 + Math.random() * 22 + currentSuction() / 6;
          tri(-w / 2 - 4, -44, -w / 2 - 4 - fl, -34, -w / 2 - 4, -24, 'rgba(251,146,60,.9)');
          tri(-w / 2 - 4, -41, -w / 2 - 4 - fl * .62, -34, -w / 2 - 4, -27, 'rgba(255,220,120,.95)');
        }
      }
      if (idx >= 3) { // side tank + pipes
        ctx.fillStyle = shade(col, .75); rr(w / 2 - 8, -hgt + 60, 44, hgt - 110, 20); ctx.fill();
        ctx.strokeStyle = '#39466a'; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(w / 2 + 14, -hgt + 66);
        ctx.quadraticCurveTo(w / 2 + 14, -hgt + 22, w / 4, -hgt + 14); ctx.stroke();
        ell(w / 2 + 14, -hgt + 108, 13, 30, 'rgba(255,255,255,.3)');
      }
      if (idx >= 4) { // chrome crown + antenna + extra gauges
        ctx.fillStyle = '#e8f2ff';
        for (var cr = -2; cr <= 2; cr++) tri(cr * 26 - 11, -hgt - 24, cr * 26 + 11, -hgt - 24, cr * 26, -hgt - 58 - (2 - Math.abs(cr)) * 9, '#e8f2ff');
        gauge(-w / 2 + 30, -hgt + 96, 17, .7, '#2563eb');
        gauge(w / 2 - 30, -hgt + 96, 17, .45, '#16a34a');
        line(w / 2 - 6, -hgt - 20, w / 2 + 34, -hgt - 92, '#39466a', 5);
        circ(w / 2 + 36, -hgt - 96, 8, blinkOn ? '#22d3ee' : '#155e75');
      }
      wheel(-w / 2 + 26, -8, 21); wheel(w / 2 - 26, -8, 21);
    }
    ctx.restore();
  }

  /* ---------------- cat operator + hose + nozzle ---------------- */
  function drawCat(t, now) {
    var nz = nozzlePos(), x = nz.catX;
    var celebrate = now < celebrateUntil;
    var jump = celebrate && !reduced ? Math.abs(Math.sin(t / 200)) * 30 : 0;
    var bob = reduced || S.paused ? 0 : Math.abs(Math.sin(t / 320)) * 4;
    var lean = S.paused ? 0 : Math.min(.09, currentSuction() / 1400);
    ell(x, GROUND + 7, 66, 13, 'rgba(4,8,18,.45)');
    ctx.save();
    ctx.translate(x, GROUND - jump - bob);
    ctx.rotate(lean);
    var fur = '#f5a742', cream = '#fff3e0', dark = '#c77414';
    // tail
    var wag = reduced ? 0 : Math.sin(t / 260) * 9;
    ctx.strokeStyle = dark; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-32, -70);
    ctx.quadraticCurveTo(-78, -62 + wag, -84, -116 + wag); ctx.stroke();
    circ(-84, -116 + wag, 11, cream);
    // legs + boots
    [[-19, 0], [21, reduced ? 0 : Math.sin(t / 320) * 3]].forEach(function (leg) {
      line(leg[0], -62, leg[0] + leg[1], -16, '#33415e', 21);
      ctx.fillStyle = '#232c3f'; rr(leg[0] + leg[1] - 15, -17, 42, 16, 7); ctx.fill();
      ctx.fillStyle = '#ffd700'; ctx.fillRect(leg[0] + leg[1] - 15, -17, 42, 5);
    });
    // torso: striped shirt + hi-vis vest
    ctx.fillStyle = '#2e86ff'; rr(-42, -148, 84, 92, 22); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(-42, -128, 84, 11); ctx.fillRect(-42, -102, 84, 11);
    ctx.fillStyle = '#f5b301';
    ctx.beginPath(); ctx.moveTo(-42, -148); ctx.lineTo(-8, -148); ctx.lineTo(-16, -56); ctx.lineTo(-42, -56); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(42, -148); ctx.lineTo(8, -148); ctx.lineTo(16, -56); ctx.lineTo(42, -56); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8f2ff'; ctx.fillRect(-40, -96, 26, 9); ctx.fillRect(14, -96, 26, 9);
    // belt + pouch + keyring
    ctx.fillStyle = '#5a3d1e'; ctx.fillRect(-42, -66, 84, 13);
    ctx.fillStyle = '#ffd700'; rr(-10, -67, 20, 15, 3); ctx.fill();
    ctx.fillStyle = '#8a5a1e'; rr(24, -64, 24, 30, 6); ctx.fill();
    circ(-30, -48, 7, 'none'); ctx.strokeStyle = '#c7d4ea'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(-30, -46, 7, 0, TAU); ctx.stroke();
    line(-30, -39, -30, -28, '#ffd700', 5); line(-30, -31, -24, -31, '#ffd700', 4);
    // arms to nozzle (or up celebrating)
    var pawY = celebrate ? -196 : -118, pawX = celebrate ? 58 : 74;
    line(-36, -134, celebrate ? -62 : 30, celebrate ? -190 : -104, fur, 18);
    line(36, -134, pawX, pawY, fur, 18);
    circ(celebrate ? -66 : 34, celebrate ? -196 : -102, 15, cream);
    circ(pawX + 4, pawY, 15, cream);
    // head
    var tw = reduced ? 0 : Math.sin(t / 640) * 2;
    [-1, 1].forEach(function (s) {
      tri(s * 27, -196, s * 46, -244 + tw * s, s * 5, -216, fur);
      tri(s * 28, -202, s * 39, -232 + tw * s, s * 13, -213, '#ffb3c6');
    });
    var hg = ctx.createRadialGradient(-16, -200, 12, 0, -176, 60);
    hg.addColorStop(0, '#ffbe6b'); hg.addColorStop(1, '#e08a26');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(0, -176, 52, 47, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = dark; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    [-15, 0, 15].forEach(function (sx) { ctx.beginPath(); ctx.moveTo(sx, -216); ctx.lineTo(sx, -202); ctx.stroke(); });
    ell(0, -152, 28, 19, cream);
    tri(-7, -164, 7, -164, 0, -154, '#e56b93');
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2.8;
    [-1, 1].forEach(function (s) {
      ctx.beginPath(); ctx.moveTo(s * 31, -156); ctx.lineTo(s * 60, -162); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s * 31, -148); ctx.lineTo(s * 58, -144); ctx.stroke();
    });
    ell(-38, -156, 9.5, 5.5, 'rgba(255,120,150,.55)'); ell(38, -156, 9.5, 5.5, 'rgba(255,120,150,.55)');
    var blink = !reduced && (t % 3300) < 130;
    [-1, 1].forEach(function (s) {
      var ex = s * 21, ey = -180;
      if (celebrate || blink) {
        ctx.beginPath(); ctx.arc(ex, ey + 3, 9.5, Math.PI * 1.08, Math.PI * 1.92);
        ctx.strokeStyle = '#26222e'; ctx.lineWidth = 5.5; ctx.lineCap = 'round'; ctx.stroke();
      } else {
        circ(ex, ey, 11, '#fff'); circ(ex + 3, ey + 1, 6.2, '#26222e'); circ(ex + 5, ey - 2, 2.3, '#fff');
        line(ex - s * 13, ey - 18, ex + s * 10, ey - 12, dark, 6);
      }
    });
    if (celebrate) {
      ctx.beginPath(); ctx.arc(0, -144, 14, .12 * Math.PI, .88 * Math.PI); ctx.closePath();
      ctx.fillStyle = '#8a3b3b'; ctx.fill(); ell(0, -136, 7.5, 4.5, '#ff8fab');
    } else {
      ctx.fillStyle = '#fff'; rr(-13, -146, 26, 11, 4); ctx.fill();
      ctx.strokeStyle = '#7c3f2c'; ctx.lineWidth = 3; rr(-13, -146, 26, 11, 4); ctx.stroke();
      line(-4.5, -146, -4.5, -135, '#c9a68a', 2.4); line(4.5, -146, 4.5, -135, '#c9a68a', 2.4);
    }
    // cap + headlamp
    ctx.fillStyle = '#166534';
    ctx.beginPath(); ctx.ellipse(0, -212, 52, 26, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#14532d'; rr(18, -218, 58, 13, 7); ctx.fill(); // brim
    circ(0, -224, 15, '#ffd700');
    ctx.fillStyle = '#5a3d00'; ctx.font = '900 19px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, -223);
    circ(40, -206, 10, '#39466a'); circ(40, -206, 6, '#fff3cf');
    ctx.restore();
    // headlamp beam toward pile
    if (!S.paused) {
      var p = pileGeom();
      var beam = ctx.createLinearGradient(x + 40, GROUND - 206 - jump, p.cx, p.base - p.h * .6);
      beam.addColorStop(0, 'rgba(255,243,207,.16)'); beam.addColorStop(1, 'rgba(255,243,207,0)');
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(x + 44, GROUND - 214 - jump); ctx.lineTo(x + 44, GROUND - 196 - jump);
      ctx.lineTo(p.cx + 60, p.base - p.h * .35); ctx.lineTo(p.cx - 90, p.base - p.h * .95);
      ctx.closePath(); ctx.fill();
    }
  }

  function hoseTip(now) {
    var nz = nozzlePos();
    return { tipX: nz.x + 52, tipY: nz.y + (now < celebrateUntil ? -66 : 8), nz: nz };
  }
  function drawHose(t, now) {
    var tip = hoseTip(now), nz = tip.nz, idx = S.machineIndex;
    var tipY = tip.tipY;
    var hx = idx >= 5 ? 428 : 316, hy = GROUND - 138 - idx * 17;
    var wig = reduced || S.paused ? 0 : Math.sin(t / 180) * 4;
    // hose (ribbed curve machine -> nozzle)
    ctx.strokeStyle = '#39466a'; ctx.lineWidth = 30; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(hx + 90, hy + 96 + wig, nz.x - 26, tipY + 6); ctx.stroke();
    ctx.strokeStyle = '#5d6d8c'; ctx.lineWidth = 21;
    ctx.beginPath(); ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(hx + 90, hy + 96 + wig, nz.x - 26, tipY + 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 6;
    ctx.setLineDash([7, 15]);
    ctx.beginPath(); ctx.moveTo(hx, hy - 6);
    ctx.quadraticCurveTo(hx + 90, hy + 90 + wig, nz.x - 26, tipY); ctx.stroke();
    ctx.setLineDash([]);
  }
  function drawNozzle(t, now) {
    var tip = hoseTip(now), nz = tip.nz, col = MACHINE_COLS[S.machineIndex];
    var celebrate = now < celebrateUntil;
    var tipY = tip.tipY;
    var wig = reduced || S.paused ? 0 : Math.sin(t / 180) * 4;
    // nozzle body
    ctx.save(); ctx.translate(nz.x, tipY - 8); ctx.rotate(celebrate ? -.5 : .16 + wig * .004);
    var ng = ctx.createLinearGradient(0, -30, 0, 30);
    ng.addColorStop(0, '#e8f2ff'); ng.addColorStop(.45, col); ng.addColorStop(1, shade(col, .55));
    ctx.fillStyle = ng;
    ctx.beginPath(); ctx.moveTo(-46, -24); ctx.lineTo(34, -34); ctx.lineTo(56, 0);
    ctx.lineTo(34, 34); ctx.lineTo(-46, 24); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(10,16,30,.5)'; ctx.lineWidth = 3.5; ctx.stroke();
    ell(52, 0, 11, 33, '#131a30');
    ell(52, 0, 6, 24, now < boostUntil ? '#a5f3fc' : '#2b3a55');
    ctx.fillStyle = 'rgba(255,255,255,.5)'; rr(-38, -20, 52, 9, 5); ctx.fill();
    circ(-16, 12, 8, '#ffd700');
    ctx.fillStyle = '#5a3d00'; ctx.font = '900 12px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', -16, 13);
    ctx.restore();
    return tip;
  }

  /* ---------------- suction stream + flying cash ---------------- */
  function drawSuction(t, now, dt, tip) {
    var p = pileGeom();
    var tx = p.cx - p.w * .16, ty = p.base - p.h * .62;
    var suction = currentSuction();
    if (!S.paused && !reduced) {
      // cone
      var cone = ctx.createLinearGradient(tip.tipX, tip.tipY, tx, ty);
      cone.addColorStop(0, 'rgba(165,243,252,.44)'); cone.addColorStop(1, 'rgba(165,243,252,.02)');
      ctx.fillStyle = cone;
      ctx.beginPath(); ctx.moveTo(tip.tipX, tip.tipY - 22); ctx.lineTo(tip.tipX, tip.tipY + 22);
      ctx.lineTo(tx + 46, ty + 74); ctx.lineTo(tx - 30, ty - 66); ctx.closePath(); ctx.fill();
      // swirl arcs travelling into the nozzle
      ctx.strokeStyle = 'rgba(220,250,255,.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var i = 0; i < 4; i++) {
        var k = ((t / 620) + i / 4) % 1;
        var sx = tx + (tip.tipX - tx) * k, sy = ty + (tip.tipY - ty) * k;
        var sr = 44 * (1 - k) + 10;
        ctx.globalAlpha = .25 + k * .6;
        ctx.beginPath(); ctx.ellipse(sx, sy, sr * .42, sr, .5, t / 160 + i, t / 160 + i + 3.6); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (now < boostUntil) { // speed streaks
        ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 4;
        for (var s = 0; s < 7; s++) {
          var sy2 = tip.tipY - 70 + s * 24 + Math.sin(t / 90 + s) * 5;
          var sx2 = tip.tipX + 60 + ((t / 3 + s * 130) % 300);
          line(sx2, sy2, sx2 - 54, sy2 + 8, 'rgba(255,255,255,.75)', 4);
        }
      }
      // spawn flying cash
      var rate = Math.min(26, 3 + suction / 5.5);
      if (now - lastSpawn > 1000 / rate && flyers.length < 30) {
        lastSpawn = now;
        var kinds = ['bill', 'bill', 'coin', 'coin', 'gem'];
        flyers.push({ t: 0, dur: Math.max(340, 820 - suction * 2.2),
          kind: kinds[Math.floor(Math.random() * kinds.length)],
          x0: p.cx + (Math.random() - .5) * p.w * .62,
          y0: p.base - p.h * (.35 + Math.random() * .55),
          lift: 70 + Math.random() * 90, rot: Math.random() * TAU,
          vr: (Math.random() - .5) * .3, col: ['#38bdf8', '#f472b6', '#a78bfa', '#4ade80'][Math.floor(Math.random() * 4)] });
      }
    }
    for (var i = flyers.length - 1; i >= 0; i--) {
      var f = flyers[i];
      if (!S.paused) f.t += dt;
      var k = Math.min(1, f.t / f.dur), e = k * k * (3 - 2 * k);
      var mx = (f.x0 + tip.tipX) / 2, my = Math.min(f.y0, tip.tipY) - f.lift;
      var x = (1 - e) * (1 - e) * f.x0 + 2 * (1 - e) * e * mx + e * e * tip.tipX;
      var y = (1 - e) * (1 - e) * f.y0 + 2 * (1 - e) * e * my + e * e * tip.tipY;
      var sc = 1 - e * .72;
      ctx.save(); ctx.translate(x, y); ctx.rotate(f.rot + f.vr * f.t / 16); ctx.scale(sc, sc);
      if (f.kind === 'bill') {
        ctx.fillStyle = '#57c873'; rr(-30, -15, 60, 30, 5); ctx.fill();
        ctx.strokeStyle = '#1d5c33'; ctx.lineWidth = 2.5; rr(-30, -15, 60, 30, 5); ctx.stroke();
        ell(0, 0, 11, 9, '#eaffea');
        ctx.fillStyle = '#14532d'; ctx.font = '900 17px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, 1);
      } else if (f.kind === 'coin') {
        circ(0, 0, 15, '#ffd700');
        ctx.strokeStyle = '#b47a19'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#8a5a06'; ctx.font = '900 17px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, 1);
      } else gem(0, 0, 15, f.col);
      ctx.restore();
      if (k >= 1) {
        flyers.splice(i, 1);
        if (Math.random() < .4) burst(tip.tipX, tip.tipY, ['#a5f3fc', '#ffffff'], 3, 2.6, 24, 4.5);
      }
    }
  }

  /* ---------------- helper mini-bots + bundles ---------------- */
  var HELPER_COLS = ['#f472b6', '#38bdf8', '#a78bfa', '#4ade80', '#fb923c'];
  function drawHelpers(t) {
    var helpers = S.helpers.slice(0, 5);
    helpers.forEach(function (h, i) {
      var ph = (hash(h.name) % 628) / 100;
      var baseX = [132, 338, 548, 752, 918][i];
      var x = baseX + (reduced || S.paused ? 0 : Math.sin(t / 1500 + ph) * 38);
      var y = GROUND + 16;
      var col = HELPER_COLS[hash(h.name) % HELPER_COLS.length];
      ell(x, y + 4, 46, 10, 'rgba(4,8,18,.45)');
      // spinning brush
      ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var b = 0; b < 3; b++) {
        var a = (reduced ? b : t / 90 + b * TAU / 3);
        line(x, y - 2, x + Math.cos(a) * 40, y - 2 + Math.sin(a) * 7, 'rgba(255,255,255,.55)', 4);
      }
      var dg = ctx.createLinearGradient(0, y - 58, 0, y);
      dg.addColorStop(0, shade(col, 1.25)); dg.addColorStop(1, shade(col, .7));
      ctx.fillStyle = dg;
      ctx.beginPath(); ctx.ellipse(x, y - 6, 46, 40, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(col, .6); rr(x - 46, y - 12, 92, 12, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.45)'; ell(x - 16, y - 38, 15, 8, 'rgba(255,255,255,.45)');
      // face
      circ(x - 14, y - 30, 8.5, '#fff'); circ(x + 14, y - 30, 8.5, '#fff');
      circ(x - 12, y - 29, 4.4, '#26222e'); circ(x + 16, y - 29, 4.4, '#26222e');
      ctx.beginPath(); ctx.arc(x, y - 20, 9, .15 * Math.PI, .85 * Math.PI);
      ctx.strokeStyle = '#26222e'; ctx.lineWidth = 3.5; ctx.stroke();
      ell(x - 27, y - 20, 6.5, 4, 'rgba(255,120,150,.6)'); ell(x + 27, y - 20, 6.5, 4, 'rgba(255,120,150,.6)');
      circ(x, y - 52, 7, '#ffd700');
      // mini suction swirl + name
      if (!reduced && !S.paused && Math.random() < .24) particles.push({
        x: x + 52, y: y - 8, vx: -2.6, vy: -.5, life: 0, max: 26,
        size: 5, color: '#ffd700', grav: 0, shape: 'coin', rot: 0, vr: .2 });
      var label = h.name.length > 11 ? h.name.slice(0, 10) + '…' : h.name;
      ctx.font = '800 22px system-ui, sans-serif';
      var w = Math.max(64, ctx.measureText(label).width + 26);
      ctx.fillStyle = 'rgba(8,14,28,.85)'; rr(x - w / 2, y - 102, w, 32, 16); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; rr(x - w / 2, y - 102, w, 32, 16); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y - 85);
    });
  }

  function drawBundles(dt, t) {
    var p = pileGeom();
    for (var i = bundles.length - 1; i >= 0; i--) {
      var b = bundles[i];
      if (!S.paused) { b.vy = Math.min(3.4, b.vy + .05); b.y += b.vy * (dt / 16.7); }
      var x = b.x + Math.sin(t / 420 + b.sway) * 22;
      var landY = p.base - p.h - 8;
      // parachute
      ctx.fillStyle = '#ff6b81';
      ctx.beginPath(); ctx.ellipse(x, b.y - 66, 56, 30, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(x, b.y - 66, 30, 30, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff6b81';
      ctx.beginPath(); ctx.ellipse(x, b.y - 66, 13, 30, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
      line(x - 52, b.y - 64, x - 12, b.y - 34, 'rgba(255,255,255,.85)', 2.6);
      line(x + 52, b.y - 64, x + 12, b.y - 34, 'rgba(255,255,255,.85)', 2.6);
      line(x, b.y - 94, x, b.y - 36, 'rgba(255,255,255,.6)', 2.6);
      moneyBag(x, b.y + 26, 1, true);
      var label = b.name.length > 11 ? b.name.slice(0, 10) + '…' : b.name;
      ctx.font = '800 23px system-ui, sans-serif';
      var w = Math.max(70, ctx.measureText(label).width + 28);
      ctx.fillStyle = 'rgba(8,14,28,.88)'; rr(x - w / 2, b.y + 34, w, 34, 17); ctx.fill();
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2.5; rr(x - w / 2, b.y + 34, w, 34, 17); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x, b.y + 52);
      if (b.y >= landY) {
        bundles.splice(i, 1);
        burst(x, landY + 16, ['#7CFC00', '#ffd700', '#ffffff'], 24, 6, 52, 7.5);
        popup(x, landY - 44, '+$' + SETTINGS.bundleCashValue, '#7CFC00', 42);
      }
    }
  }

  function drawParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life += dt / 16.7;
      if (p.life > p.max) { particles.splice(i, 1); continue; }
      p.vy += p.grav * (dt / 16.7);
      p.x += p.vx * (dt / 16.7); p.y += p.vy * (dt / 16.7);
      if (p.shape === 'coin') p.rot += p.vr || 0;
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      if (p.shape === 'coin') {
        ctx.save(); ctx.translate(p.x, p.y);
        ctx.scale(Math.max(.18, Math.abs(Math.cos(p.rot))), 1);
        circ(0, 0, p.size, '#ffd700');
        ctx.strokeStyle = '#b47a19'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(0, 0, p.size, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#8a5a06'; ctx.font = '900 ' + Math.round(p.size * 1.15) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, 1);
        ctx.restore();
      } else if (p.shape === 'heart') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.scale(p.size / 10, p.size / 10);
        ctx.beginPath(); ctx.moveTo(0, 8);
        ctx.bezierCurveTo(-13, -3, -7, -13, 0, -6);
        ctx.bezierCurveTo(7, -13, 13, -3, 0, 8);
        ctx.fillStyle = p.color; ctx.fill(); ctx.restore();
      } else circ(p.x, p.y, p.size * (1 - p.life / p.max * .55), p.color);
    }
    ctx.globalAlpha = 1;
    for (var k = popups.length - 1; k >= 0; k--) {
      var u = popups[k]; u.life += dt / 16.7;
      if (u.life > 66) { popups.splice(k, 1); continue; }
      var scale = u.life < 8 ? .6 + u.life / 8 * .55 : 1.15 - Math.min(.15, (u.life - 8) / 220);
      ctx.globalAlpha = u.life > 48 ? Math.max(0, 1 - (u.life - 48) / 18) : 1;
      ctx.save(); ctx.translate(u.x, u.y - u.life * 1.35); ctx.scale(scale, scale);
      ctx.font = '900 ' + u.size + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(8,14,28,.9)';
      ctx.strokeText(u.text, 0, 0);
      ctx.fillStyle = u.color; ctx.fillText(u.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  var lastT = performance.now(), lastBankPopup = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(50, now - lastT); lastT = now;
    var t = reduced ? 0 : now;
    drawBackdrop(t);
    drawPile(t);
    drawMachine(t);
    drawHose(t, now);
    drawCat(t, now);
    var tip = drawNozzle(t, now);
    drawSuction(t, now, dt, tip);
    drawHelpers(t);
    drawBundles(dt, t);
    drawParticles(dt);
    if (S.paused) {
      ctx.fillStyle = 'rgba(8,12,24,.45)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff'; ctx.font = '900 54px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('⏸ PAUSED', W / 2, H / 2);
    }
    if (!S.paused && now - lastBankPopup > 2600 && currentSuction() >= 12) {
      lastBankPopup = now;
      popup(228, GROUND - 250 - S.machineIndex * 22, '+$' + Math.round(currentSuction() * 2.6), '#a3e635', 34);
    }
  }
  requestAnimationFrame(frame);
})();
