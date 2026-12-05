/* Counter Rush — cartoon food-shop counter. Viewers queue, gifts become
   food orders, cooks make each order live. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '033-counter-rush',
    theme: 'chippy',            // shop theme: 'chippy' | 'tea' | 'doner'
    autoRotateThemes: false,    // rotate theme each shift when true
    shiftLengthMs: 60000,       // shift timer. 60s is the TEST-FRIENDLY default so a
                                // scripted sequence can reach a shift end; set to
                                // 5*60*1000 (5 minutes) for a real live stream.
    resultsMs: 6000,            // results screen between shifts. Real stream: 20000.
    cookTimeSimpleMs: 4000,     // cook time, small (simple) order. Real stream: 8000.
    cookTimeComboMs: 7000,      // cook time, medium (combo) order. Real stream: 14000.
    cookTimeFeastMs: 11000,     // cook time, large (feast) order. Real stream: 22000.
    coinsSimple: 10,            // coins per completed order
    coinsCombo: 25,
    coinsFeast: 75,             // feast pays triple the combo
    rushEnergyPerLike: 1,       // rush energy per batched like
    rushThreshold: 100,         // energy needed to trigger rush mode
    rushLengthMs: 10000,        // rush mode duration (cooks 2x faster)
    rushSpeedMultiplier: 2,
    orderRailCap: 12,           // max tickets on the rail; extra gifts wait
    overwhelmedThreshold: 10,   // waiting unserved customers that end the shift early
    npcCustomerEveryMs: 15000,  // an NPC customer arrives this often when the queue is short
    maxNpcQueue: 4,             // NPCs never push the queue past this on their own
    followJumpOncePerShift: true,
    orderCommentCooldownMs: 10000, // duplicate 'order' comments ignored within this
    starWaitSeconds: [10, 20, 35, 60], // wait-time cutoffs for 5/4/3/2 stars (else 1)
    themes: {
      chippy: {
        name: 'BRITISH CHIPPY', emoji: '🐟', color: '#2563eb', apron: '#dbeafe',
        menu: {
          small: { label: 'Chips', items: ['🍟 Chips'], coins: 10 },
          medium: { label: 'Fish + Chips', items: ['🐟 Fish', '🍟 Chips'], coins: 25 },
          large: { label: 'Fish + Chips + Peas & Curry', items: ['🐟 Fish', '🍟 Chips', '🫛 Peas & Curry Sauce'], coins: 75 }
        },
        props: ['🍟 fryer', '🐟 fish grill', '🧂 salt & vinegar'],
        cookEmoji: '👨‍🍳'
      },
      tea: {
        name: 'THAI TEA BAR', emoji: '🧋', color: '#16a34a', apron: '#dcfce7',
        menu: {
          small: { label: 'Milk Tea', items: ['🧋 Milk Tea'], coins: 10 },
          medium: { label: 'Tea + Toast', items: ['🧋 Milk Tea', '🍞 Toast'], coins: 25 },
          large: { label: 'Tea + Toast + Egg Tart', items: ['🧋 Milk Tea', '🍞 Toast', '🥧 Egg Tart'], coins: 75 }
        },
        props: ['🧋 tea station', '🍞 toaster', '🥛 condensed milk'],
        cookEmoji: '🧑‍🍳'
      },
      doner: {
        name: 'DÖNER & PIDE HOUSE', emoji: '🥙', color: '#dc2626', apron: '#fee2e2',
        menu: {
          small: { label: 'Döner Wrap', items: ['🥙 Döner Wrap'], coins: 10 },
          medium: { label: 'Döner + Ayran', items: ['🥙 Döner', '🥛 Ayran'], coins: 25 },
          large: { label: 'Döner + Pide + Baklava', items: ['🥙 Döner', '🫓 Pide', '🍯 Baklava'], coins: 75 }
        },
        props: ['🥙 döner spit', '🫓 pide oven', '🌶️ chilli sauce'],
        cookEmoji: '👨‍🍳'
      }
    }
  };
  var THEME_ORDER = ['chippy', 'tea', 'doner'];

  // ------------------------------------------------------------ state
  var state = {
    shift: 1,
    shiftEndsAt: Date.now() + SETTINGS.shiftLengthMs,
    shiftActive: true,
    rushUntil: 0,
    rushEnergy: 0,
    coins: 0,
    stars: 0,
    ordersCompleted: 0,
    topCustomer: null,          // {name, coins}
    topCustomerCoins: {},       // viewer name -> coins ordered
    fastestOrderMs: null,
    fastestOrderBy: null,
    queue: [],                  // viewer names in queue order
    customers: {},              // viewer name -> {name, photoUrl, color, npc, joinedAt, served, frontJumpUsed}
    orders: [],                 // tickets on the rail {id, viewer, tier, items, label, coins, state, progress, placedAt, cook}
    waitingOrders: [],          // gifts beyond the rail cap, promoted as space frees
    cooks: [
      { id: 0, x: 300, y: 430, tx: null, ty: null, state: 'idle', orderId: null, progress: 0 },
      { id: 1, x: 780, y: 430, tx: null, ty: null, state: 'idle', orderId: null, progress: 0 }
    ],
    nextOrderId: 1,
    overwhelmed: false,
    totalComments: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalShares: 0,
    totalFollows: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);

  var canvas = document.getElementById('cr-canvas');
  var ctx = canvas.getContext('2d');
  var countdownEl = document.getElementById('cr-countdown');
  var coinsEl = document.getElementById('cr-coins');
  var starsEl = document.getElementById('cr-stars');
  var servedEl = document.getElementById('cr-served');
  var queueEl = document.getElementById('cr-queue');
  var themeNameEl = document.getElementById('cr-theme-name');
  var rushFillEl = document.getElementById('cr-rush-fill');
  var rushValEl = document.getElementById('cr-rush-val');
  var shiftFillEl = document.getElementById('cr-shift-fill');
  var railEl = document.getElementById('cr-rail');
  var railCountEl = document.getElementById('cr-rail-count');
  var resultOverlayEl = document.getElementById('cr-result-overlay');
  var statusEl = document.getElementById('cr-status');
  document.getElementById('cr-feed').appendChild(feed.root);

  var lastTick = Date.now();
  var lastNpcCustomer = Date.now();
  var npcCounter = 0;

  // ------------------------------------------------------------ helpers
  function theme() { return SETTINGS.themes[SETTINGS.theme]; }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function shiftProgress() {
    return state.shiftActive ? 1 - Math.max(0, state.shiftEndsAt - Date.now()) / SETTINGS.shiftLengthMs : 1;
  }
  function rushActive() { return Date.now() < state.rushUntil; }
  function cookSpeed() { return rushActive() ? SETTINGS.rushSpeedMultiplier : 1; }
  function cookTimeFor(tier) {
    return tier === 'large' ? SETTINGS.cookTimeFeastMs
      : tier === 'medium' ? SETTINGS.cookTimeComboMs : SETTINGS.cookTimeSimpleMs;
  }
  function starsForWait(waitMs) {
    var s = waitMs / 1000;
    if (s <= SETTINGS.starWaitSeconds[0]) return 5;
    if (s <= SETTINGS.starWaitSeconds[1]) return 4;
    if (s <= SETTINGS.starWaitSeconds[2]) return 3;
    if (s <= SETTINGS.starWaitSeconds[3]) return 2;
    return 1;
  }
  function joinQueue(viewer, npc) {
    if (state.customers[viewer.name]) return state.customers[viewer.name];
    var c = {
      name: viewer.name, photoUrl: viewer.photoUrl || '',
      color: TikLive.colorFor(viewer.name),
      npc: !!npc, joinedAt: Date.now(), served: false, frontJumpUsed: false
    };
    state.customers[viewer.name] = c;
    state.queue.push(viewer.name);
    var qp = queuePos(Math.min(11, state.queue.length - 1));
    fxBurst(qp.x, qp.feet - 150 * qp.s, 10, [c.color, '#fde68a', '#fff'], 'star', 110);
    return c;
  }
  function waitingUnserved() {
    // Customers in the queue with no order currently being cooked for them
    // and no completed order this shift.
    return state.queue.filter(function (n) {
      var c = state.customers[n];
      if (!c || c.served) return false;
      return !state.orders.some(function (o) { return o.viewer === n && (o.state === 'cooking' || o.state === 'waiting'); });
    }).length;
  }
  function placeOrder(viewer, tier, coins, gifterName) {
    var menu = theme().menu[tier];
    var ticket = {
      id: state.nextOrderId++,
      viewer: viewer.name, photoUrl: viewer.photoUrl || '',
      tier: tier, items: menu.items.slice(), label: menu.label,
      coins: menu.coins, state: 'waiting', progress: 0,
      placedAt: Date.now(), cookTimeMs: cookTimeFor(tier),
      gifter: gifterName || viewer.name
    };
    // Top-customer credit goes to whoever paid for the order.
    state.topCustomerCoins[ticket.gifter] = (state.topCustomerCoins[ticket.gifter] || 0) + menu.coins;
    if (state.orders.length < SETTINGS.orderRailCap) {
      state.orders.push(ticket);
      feed.push({ viewer: viewer, text: '🎫 Order #' + ticket.id + ' on the rail: ' + ticket.label + ' (' + tier + ') — ' + ticket.items.join(' + ') });
    } else {
      state.waitingOrders.push(ticket);
      feed.push({ viewer: viewer, text: '🎫 Order #' + ticket.id + ' is WAITING — the rail is full (' + SETTINGS.orderRailCap + ')! It joins as space frees.' });
    }
    TikLive.audio.beep(880, 120);
    fxBurst(540, 350, 14, ['#fde68a', '#fff', theme().color], 'star', 150);
    fxText(540, 300, '🎫 #' + ticket.id + ' ' + ticket.label, '#fde68a', 32);
    renderHud(); renderRail(); save();
    return ticket;
  }
  function promoteWaitingOrders() {
    while (state.orders.length < SETTINGS.orderRailCap && state.waitingOrders.length) {
      var t = state.waitingOrders.shift();
      state.orders.push(t);
      feed.push({ viewer: { name: t.viewer, photoUrl: t.photoUrl }, text: '🎫 Order #' + t.id + ' (' + t.label + ') joins the rail from the waiting list!' });
    }
  }
  function serveOrder(cook, order) {
    var waitMs = Date.now() - order.placedAt;
    var stars = starsForWait(waitMs);
    state.coins += order.coins;
    state.stars += stars;
    state.ordersCompleted++;
    if (state.fastestOrderMs == null || waitMs < state.fastestOrderMs) {
      state.fastestOrderMs = waitMs;
      state.fastestOrderBy = order.viewer;
    }
    var cust = state.customers[order.viewer];
    if (cust) { cust.served = true; }
    // Customer eats and leaves happy.
    var qi = state.queue.indexOf(order.viewer);
    if (qi !== -1) state.queue.splice(qi, 1);
    state.orders.splice(state.orders.indexOf(order), 1);
    feed.push({ viewer: { name: order.viewer, photoUrl: order.photoUrl }, text: '🍽️ Order #' + order.id + ' served! ' + order.label + ' +' + order.coins + ' coins, ' + stars + '⭐ (' + Math.round(waitMs / 1000) + 's wait)' });
    TikLive.audio.chaChing();
    var sp2 = queuePos(Math.max(0, Math.min(11, qi)));
    fxBurst(sp2.x, sp2.feet - 170 * sp2.s, 16, ['#f472b6', '#ef4444', '#fda4af'], 'heart', 150);
    fxBurst(540, 500, 14, ['#facc15'], 'coin', 170);
    fxText(sp2.x, sp2.feet - 250 * sp2.s, '+' + order.coins + ' 🪙  ' + stars + '⭐', '#fde68a', 38);
    promoteWaitingOrders();
    renderHud(); renderRail(); save();
  }
  function triggerRush() {
    state.rushEnergy = 0;
    state.rushUntil = Date.now() + SETTINGS.rushLengthMs;
    feed.push({ viewer: null, text: '⚡ RUSH MODE! 100 likes — cooks are 2× faster for ' + Math.round(SETTINGS.rushLengthMs / 1000) + 's!' });
    TikLive.audio.fanfare();
    fxBurst(270, 420, 26, ['#facc15', '#f97316', '#fff'], 'star', 230);
    fxBurst(810, 420, 26, ['#facc15', '#f97316', '#fff'], 'star', 230);
    fxText(540, 250, '⚡ RUSH MODE! ⚡', '#facc15', 46);
    renderHud(); save();
  }
  function save() {
    store.save({
      shift: state.shift, shiftActive: state.shiftActive,
      coins: state.coins, stars: state.stars,
      ordersCompleted: state.ordersCompleted,
      queue: state.queue.length, rail: state.orders.length,
      waitingOrders: state.waitingOrders.length,
      rushEnergy: Math.round(state.rushEnergy), rushActive: rushActive(),
      topCustomer: state.topCustomer,
      totalComments: state.totalComments, totalLikes: state.totalLikes,
      totalGifts: state.totalGifts, totalShares: state.totalShares,
      totalFollows: state.totalFollows
    });
  }

  // ------------------------------------------------------------ shift flow
  function endShift(reason) {
    if (!state.shiftActive) return;
    state.shiftActive = false;
    state.overwhelmed = reason === 'overwhelmed';
    var topName = null, topCoins = 0;
    Object.keys(state.topCustomerCoins).forEach(function (n) {
      if (state.topCustomerCoins[n] > topCoins) { topCoins = state.topCustomerCoins[n]; topName = n; }
    });
    state.topCustomer = topName;
    var sub = document.getElementById('cr-result-sub');
    document.getElementById('cr-result-title').textContent = state.overwhelmed ? '😰 OVERWHELMED!' : '🏁 SHIFT ' + state.shift + ' OVER!';
    sub.textContent = (state.overwhelmed
      ? '10 customers waited unserved — the shop was overwhelmed and the shift ended early. '
      : 'The lunch rush is done. ') +
      'Coins: ' + state.coins + ' • Stars: ' + state.stars + ' • Orders served: ' + state.ordersCompleted +
      (topName ? ' • Top Customer: ' + topName + ' ($' + topCoins + ' ordered)' : '') +
      (state.fastestOrderBy ? ' • Fastest order: ' + state.fastestOrderBy + ' in ' + Math.round(state.fastestOrderMs / 1000) + 's' : '') +
      '. Next shift starts shortly!';
    resultOverlayEl.classList.remove('hidden');
    if (state.overwhelmed) TikLive.audio.sad(); else TikLive.audio.fanfare();
    fxBurst(540, 480, 40, state.overwhelmed ? ['#38bdf8', '#94a3b8'] : ['#facc15', '#22c55e', '#ec4899', '#3b82f6'], state.overwhelmed ? 'dot' : 'star', 280);
    feed.push({ viewer: null, text: '🏁 Shift ' + state.shift + ' ends (' + reason + ') — ' + state.coins + ' coins, ' + state.stars + ' stars, ' + state.ordersCompleted + ' orders served.' });
    renderHud(); renderRail(); save();
    setTimeout(function () {
      resultOverlayEl.classList.add('hidden');
      startShift();
    }, SETTINGS.resultsMs);
  }
  function startShift() {
    state.shift++;
    if (SETTINGS.autoRotateThemes) {
      var idx = THEME_ORDER.indexOf(SETTINGS.theme);
      SETTINGS.theme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    }
    state.shiftEndsAt = Date.now() + SETTINGS.shiftLengthMs;
    state.shiftActive = true;
    state.rushUntil = 0;
    state.rushEnergy = 0;
    state.coins = 0;
    state.stars = 0;
    state.ordersCompleted = 0;
    state.topCustomer = null;
    state.topCustomerCoins = {};
    state.fastestOrderMs = null;
    state.fastestOrderBy = null;
    state.queue = [];
    state.customers = {};
    state.orders = [];
    state.waitingOrders = [];
    state.overwhelmed = false;
    state.cooks.forEach(function (c) { c.state = 'idle'; c.orderId = null; c.progress = 0; c.tx = null; c.ty = null; });
    themeNameEl.textContent = theme().emoji + ' ' + theme().name;
    feed.push({ viewer: null, text: '🌅 Shift ' + state.shift + ' starts at the ' + theme().name + '! Comment anything to join the queue.' });
    renderHud(); renderRail(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var remaining = state.shiftActive ? Math.max(0, state.shiftEndsAt - Date.now()) : 0;
    countdownEl.textContent = fmtTime(remaining);
    coinsEl.textContent = String(state.coins);
    starsEl.textContent = String(state.stars);
    servedEl.textContent = String(state.ordersCompleted);
    queueEl.textContent = String(state.queue.length);
    themeNameEl.textContent = theme().emoji + ' ' + theme().name + (rushActive() ? ' — ⚡ RUSH MODE!' : '');
    rushFillEl.style.width = Math.min(100, state.rushEnergy) + '%';
    rushValEl.textContent = Math.round(state.rushEnergy) + ' / ' + SETTINGS.rushThreshold;
    shiftFillEl.style.width = Math.round(shiftProgress() * 100) + '%';
  }
  function renderRail() {
    railCountEl.textContent = '(' + state.orders.length + '/' + SETTINGS.orderRailCap + ' on rail' +
      (state.waitingOrders.length ? ', ' + state.waitingOrders.length + ' waiting' : '') + ')';
    railEl.innerHTML = '';
    if (!state.orders.length && !state.waitingOrders.length) {
      railEl.innerHTML = '<div class="cr-rail-empty">No orders yet — send a gift to place one!</div>';
      return;
    }
    state.orders.forEach(function (o) {
      var row = document.createElement('div');
      row.className = 'cr-ticket cr-ticket-' + o.state;
      row.innerHTML = TikLive.avatarHTML({ name: o.viewer, photoUrl: o.photoUrl, color: TikLive.colorFor(o.viewer) }, 40) +
        '<span class="cr-ticket-body"><span class="cr-ticket-id">#' + o.id + ' ' + TikLive.escapeHtml(o.viewer) + '</span>' +
        '<span class="cr-ticket-items">' + TikLive.escapeHtml(o.items.join(' + ')) + '</span></span>' +
        '<span class="cr-ticket-coins">🪙' + o.coins + '</span>' +
        '<span class="cr-ticket-state">' + (o.state === 'cooking' ? '🍳 ' + Math.round(o.progress * 100) + '%' : o.state === 'waiting' ? '⏳ waiting' : o.state) + '</span>';
      railEl.appendChild(row);
    });
    state.waitingOrders.forEach(function (o) {
      var row = document.createElement('div');
      row.className = 'cr-ticket cr-ticket-queued';
      row.innerHTML = TikLive.avatarHTML({ name: o.viewer, photoUrl: o.photoUrl, color: TikLive.colorFor(o.viewer) }, 40) +
        '<span class="cr-ticket-body"><span class="cr-ticket-id">#' + o.id + ' ' + TikLive.escapeHtml(o.viewer) + '</span>' +
        '<span class="cr-ticket-items">' + TikLive.escapeHtml(o.items.join(' + ')) + '</span></span>' +
        '<span class="cr-ticket-coins">🪙' + o.coins + '</span>' +
        '<span class="cr-ticket-state">📥 queued</span>';
      railEl.appendChild(row);
    });
  }
  // ------------------------------------------------------------ presentation fx
  // Particles / floating text only — no game state lives here.
  var fx = [];
  var avatarImgs = {};
  function fxBurst(x, y, n, colors, kind, power) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.4 + Math.random()) * (power || 130);
      fx.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 130,
        born: Date.now(), life: 750 + Math.random() * 650, size: 5 + Math.random() * 8,
        color: colors[i % colors.length], kind: kind || 'dot', rot: Math.random() * 6.3 });
    }
    if (fx.length > 260) fx.splice(0, fx.length - 260);
  }
  function fxText(x, y, text, color, size) {
    fx.push({ x: x, y: y, vx: 0, vy: -62, born: Date.now(), life: 1500, size: size || 34,
      color: color || '#fff', kind: 'text', text: text, rot: 0 });
  }
  function hashOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function queuePos(i) {
    if (i < 6) return { x: 104 + i * 174, feet: 1014, s: 1.06 };
    return { x: 128 + (i - 6) * 166, feet: 852, s: 0.86 };
  }
  function avatarImg(c) {
    if (!c || !c.photoUrl) return null;
    if (avatarImgs[c.name] === undefined) {
      var img = new Image();
      img.onerror = function () { avatarImgs[c.name] = null; };
      img.onload = function () { avatarImgs[c.name] = img; };
      img.src = c.photoUrl;
      avatarImgs[c.name] = img;
    }
    var got = avatarImgs[c.name];
    return got && got.complete && got.naturalWidth > 0 ? got : null;
  }

  // ------------------------------------------------------------ drawing helpers
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }
  function ell(x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }
  function limb(x1, y1, x2, y2, w, color) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function txt(s, x, y, size, color, weight) {
    ctx.fillStyle = color; ctx.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y);
  }
  function pill(s, x, y, size, bg, fg) {
    ctx.font = '900 ' + size + 'px system-ui, sans-serif';
    var w = ctx.measureText(s).width + 26;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    rr(x - w / 2, y - size * 0.78, w, size * 1.56, size * 0.78); ctx.fillStyle = bg; ctx.fill(); ctx.restore();
    txt(s, x, y + 1, size, fg);
    return w;
  }
  function starPath(x, y, r, rot) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var rad = i % 2 ? r * 0.45 : r, a = rot + i * Math.PI / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      else ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.closePath();
  }
  function heartPath(x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.9);
    ctx.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.7, y - s * 1.3, x, y - s * 0.45);
    ctx.bezierCurveTo(x + s * 0.7, y - s * 1.3, x + s * 1.5, y - s * 0.1, x, y + s * 0.9);
    ctx.closePath();
  }

  // A drawn dish for the current theme + tier (plate of food, no emoji).
  function drawDish(x, y, s, tier) {
    var t = SETTINGS.theme;
    ell(x, y + 10 * s, 52 * s, 13 * s, '#e7e5e4'); ell(x, y + 8 * s, 44 * s, 10 * s, '#fff');
    if (t === 'tea') {
      // Bubble-tea cup with straw and pearls.
      ctx.fillStyle = '#f59e0b'; ctx.beginPath();
      ctx.moveTo(x - 20 * s, y - 38 * s); ctx.lineTo(x + 20 * s, y - 38 * s);
      ctx.lineTo(x + 14 * s, y + 8 * s); ctx.lineTo(x - 14 * s, y + 8 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fde68a'; ctx.fillRect(x - 20 * s, y - 38 * s, 40 * s, 9 * s);
      limb(x + 8 * s, y - 58 * s, x + 2 * s, y - 30 * s, 8 * s, '#ec4899');
      for (var i = 0; i < 5; i++) circ(x - 11 * s + i * 6 * s, y + 2 * s - (i % 2) * 5 * s, 3.4 * s, '#451a03');
      if (tier !== 'small') { // toast
        ctx.fillStyle = '#d97706'; rr(x + 26 * s, y - 26 * s, 34 * s, 32 * s, 10 * s); ctx.fill();
        ctx.fillStyle = '#fde68a'; rr(x + 31 * s, y - 21 * s, 24 * s, 22 * s, 7 * s); ctx.fill();
      }
      if (tier === 'large') { circ(x - 40 * s, y - 4 * s, 14 * s, '#b45309'); circ(x - 40 * s, y - 6 * s, 10 * s, '#fbbf24'); }
    } else if (t === 'doner') {
      // Wrap with filling spilling out.
      ctx.save(); ctx.translate(x, y - 6 * s); ctx.rotate(-0.5);
      ctx.fillStyle = '#f5d0a9'; rr(-42 * s, -15 * s, 84 * s, 30 * s, 15 * s); ctx.fill();
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3 * s;
      for (var j = -1; j < 2; j++) { ctx.beginPath(); ctx.moveTo(j * 22 * s - 8 * s, -14 * s); ctx.lineTo(j * 22 * s + 8 * s, 14 * s); ctx.stroke(); }
      ctx.restore();
      circ(x + 34 * s, y - 22 * s, 9 * s, '#22c55e'); circ(x + 42 * s, y - 14 * s, 8 * s, '#ef4444'); circ(x + 28 * s, y - 12 * s, 7 * s, '#92400e');
      if (tier !== 'small') { ctx.fillStyle = '#fff'; rr(x - 58 * s, y - 34 * s, 24 * s, 40 * s, 5 * s); ctx.fill();
        ctx.fillStyle = '#38bdf8'; ctx.fillRect(x - 58 * s, y - 34 * s, 24 * s, 10 * s); }
      if (tier === 'large') { ctx.fillStyle = '#b45309'; rr(x + 22 * s, y - 2 * s, 30 * s, 16 * s, 4 * s); ctx.fill();
        circ(x + 37 * s, y - 4 * s, 5 * s, '#65a30d'); }
    } else {
      // Chips in a cone + battered fish.
      ctx.fillStyle = '#fff'; ctx.beginPath();
      ctx.moveTo(x - 30 * s, y - 30 * s); ctx.lineTo(x + 6 * s, y - 30 * s); ctx.lineTo(x - 12 * s, y + 10 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2563eb'; ctx.beginPath();
      ctx.moveTo(x - 26 * s, y - 16 * s); ctx.lineTo(x + 2 * s, y - 16 * s); ctx.lineTo(x - 12 * s, y + 10 * s); ctx.closePath(); ctx.fill();
      for (var k = 0; k < 6; k++) {
        ctx.save(); ctx.translate(x - 26 * s + k * 6 * s, y - 38 * s); ctx.rotate((k - 2.5) * 0.16);
        ctx.fillStyle = k % 2 ? '#fbbf24' : '#f59e0b'; rr(-3.5 * s, -16 * s, 7 * s, 30 * s, 3 * s); ctx.fill(); ctx.restore();
      }
      if (tier !== 'small') {
        ell(x + 30 * s, y - 12 * s, 30 * s, 13 * s, '#d97706');
        ctx.fillStyle = '#b45309'; ctx.beginPath();
        ctx.moveTo(x + 54 * s, y - 12 * s); ctx.lineTo(x + 72 * s, y - 24 * s); ctx.lineTo(x + 72 * s, y); ctx.closePath(); ctx.fill();
        circ(x + 14 * s, y - 16 * s, 3.5 * s, '#451a03');
        ctx.strokeStyle = '#92400e'; ctx.lineWidth = 2.5 * s;
        ctx.beginPath(); ctx.arc(x + 26 * s, y - 12 * s, 9 * s, -0.9, 0.9); ctx.stroke();
      }
      if (tier === 'large') {
        circ(x - 46 * s, y - 2 * s, 15 * s, '#e7e5e4');
        for (var m = 0; m < 7; m++) circ(x - 53 * s + (m % 3) * 8 * s, y - 8 * s + Math.floor(m / 3) * 7 * s, 3.6 * s, '#65a30d');
      }
    }
  }

  // Face: skin disc, eyes (blink), brows by mood, nose, mouth, cheeks.
  function drawFace(x, y, r, skin, mood, now, seed, glasses) {
    circ(x, y, r, skin);
    ell(x - r * 0.55, y + r * 0.32, r * 0.24, r * 0.15, 'rgba(244,114,182,.5)');
    ell(x + r * 0.55, y + r * 0.32, r * 0.24, r * 0.15, 'rgba(244,114,182,.5)');
    var blink = ((now / 1000 + seed) % 3.7) < 0.12;
    var ex = r * 0.36, ey = y - r * 0.08;
    [-1, 1].forEach(function (d) {
      if (blink || mood === 'happy-closed') {
        ctx.strokeStyle = '#292524'; ctx.lineWidth = Math.max(2.5, r * 0.09); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(x + d * ex, ey + r * 0.05, r * 0.16, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      } else {
        ell(x + d * ex, ey, r * 0.17, r * 0.21, '#fff');
        var p2lx = window.__p2look ? window.__p2look.x * r * 0.06 : 0; // pass-2 look-at the counter/orders
        circ(x + d * ex + p2lx, ey + r * 0.03, r * 0.10, '#292524');
        circ(x + d * ex + p2lx + r * 0.035, ey - r * 0.03, r * 0.035, '#fff');
      }
      // Brow: raised = happy, slanted = focused / impatient.
      var lift = mood === 'happy' ? -r * 0.10 : mood === 'neutral' ? 0 : r * 0.06;
      var slant = (mood === 'focus' || mood === 'impatient') ? d * r * 0.12 : 0;
      limb(x + d * ex - r * 0.18, ey - r * 0.34 + lift - slant, x + d * ex + r * 0.18, ey - r * 0.34 + lift + slant,
        Math.max(2.5, r * 0.09), '#44403c');
      if (glasses) {
        ctx.strokeStyle = '#1c1917'; ctx.lineWidth = Math.max(2, r * 0.06);
        ctx.beginPath(); ctx.arc(x + d * ex, ey, r * 0.27, 0, Math.PI * 2); ctx.stroke();
      }
    });
    if (glasses) limb(x - ex + r * 0.27, ey, x + ex - r * 0.27, ey, Math.max(2, r * 0.06), '#1c1917');
    ell(x, y + r * 0.18, r * 0.09, r * 0.13, 'rgba(0,0,0,.14)'); // nose
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = Math.max(2.5, r * 0.09); ctx.lineCap = 'round';
    if (mood === 'happy' || mood === 'happy-closed') {
      ctx.beginPath(); ctx.arc(x, y + r * 0.30, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.fillStyle = '#fff'; rr(x - r * 0.2, y + r * 0.42, r * 0.4, r * 0.14, r * 0.05); ctx.fill();
    } else if (mood === 'focus') {
      circ(x, y + r * 0.48, r * 0.13, '#7c2d12'); ell(x, y + r * 0.52, r * 0.08, r * 0.05, '#f472b6');
    } else if (mood === 'impatient') {
      ctx.beginPath(); ctx.arc(x, y + r * 0.72, r * 0.26, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(x, y + r * 0.34, r * 0.26, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    }
  }
  var SKINS = ['#ffd9b3', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  var HAIRS = ['#1c1917', '#44403c', '#92400e', '#d97706', '#facc15', '#dc2626', '#7c3aed', '#0ea5e9'];
  function drawHair(x, y, r, style, color) {
    ctx.fillStyle = color;
    if (style === 0) { ctx.beginPath(); ctx.arc(x, y - r * 0.18, r * 1.02, Math.PI, Math.PI * 2); ctx.fill(); }
    else if (style === 1) { // spiky
      for (var i = -2; i <= 2; i++) {
        ctx.beginPath(); ctx.moveTo(x + i * r * 0.36 - r * 0.2, y - r * 0.62);
        ctx.lineTo(x + i * r * 0.36, y - r * 1.28); ctx.lineTo(x + i * r * 0.36 + r * 0.2, y - r * 0.62); ctx.closePath(); ctx.fill();
      }
      ctx.beginPath(); ctx.arc(x, y - r * 0.3, r * 0.98, Math.PI, Math.PI * 2); ctx.fill();
    } else if (style === 2) { // long sides
      rr(x - r * 1.08, y - r * 0.9, r * 0.42, r * 1.9, r * 0.2); ctx.fill();
      rr(x + r * 0.66, y - r * 0.9, r * 0.42, r * 1.9, r * 0.2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y - r * 0.22, r * 1.04, Math.PI, Math.PI * 2); ctx.fill();
    } else if (style === 3) { // bun
      circ(x, y - r * 1.12, r * 0.42, color);
      ctx.beginPath(); ctx.arc(x, y - r * 0.2, r, Math.PI, Math.PI * 2); ctx.fill();
    } else if (style === 4) { // cap
      ctx.beginPath(); ctx.arc(x, y - r * 0.28, r * 1.04, Math.PI, Math.PI * 2); ctx.fill();
      ell(x, y - r * 0.3, r * 1.22, r * 0.2, color);
    } // style 5 = bald / buzz: nothing
  }

  // Full customer body. feet = ground line, s = scale (~200px tall at s=1).
  function drawCustomer(c, x, feet, s, now, idx, mood) {
    var h = hashOf(c.name);
    var skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var hairStyle = (h >> 5) % 6, glasses = (h >> 8) % 4 === 0;
    var pants = ['#334155', '#7c2d12', '#365314', '#581c87', '#0f766e'][(h >> 10) % 5];
    var bob = Math.abs(Math.sin(now / 420 + idx * 1.3)) * (5 + (window.__p2look ? window.__p2look.excite * 9 : 0)) * s; // pass-2 idle bounce grows with excitement
    var tap = mood === 'impatient' ? Math.abs(Math.sin(now / 130 + idx)) * 7 * s : 0;
    ell(x, feet + 4 * s, 46 * s, 10 * s, 'rgba(0,0,0,.28)');
    var hipY = feet - 78 * s - bob * 0.4, shY = feet - 138 * s - bob;
    // Legs + shoes (one foot taps when impatient).
    limb(x - 14 * s, hipY, x - 16 * s, feet - 10 * s, 17 * s, pants);
    limb(x + 14 * s, hipY, x + 17 * s, feet - 10 * s - tap, 17 * s, pants);
    ell(x - 18 * s, feet - 5 * s, 16 * s, 8 * s, '#1c1917');
    ell(x + 19 * s, feet - 5 * s - tap, 16 * s, 8 * s, '#1c1917');
    ell(x - 18 * s, feet - 8 * s, 16 * s, 5 * s, '#fff'); ell(x + 19 * s, feet - 8 * s - tap, 16 * s, 5 * s, '#fff');
    // Torso: outfit colour with pattern.
    ctx.fillStyle = c.color; rr(x - 34 * s, shY, 68 * s, 68 * s, 20 * s); ctx.fill();
    ctx.save(); rr(x - 34 * s, shY, 68 * s, 68 * s, 20 * s); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    if (h % 3 === 0) { for (var i = 0; i < 3; i++) ctx.fillRect(x - 34 * s, shY + (12 + i * 20) * s, 68 * s, 8 * s); }
    else if (h % 3 === 1) { for (var j = 0; j < 6; j++) circ(x - 20 * s + (j % 3) * 20 * s, shY + 16 * s + Math.floor(j / 3) * 30 * s, 5 * s, 'rgba(255,255,255,.5)'); }
    else { ctx.beginPath(); ctx.moveTo(x, shY + 8 * s); ctx.lineTo(x + 16 * s, shY + 34 * s); ctx.lineTo(x, shY + 60 * s); ctx.lineTo(x - 16 * s, shY + 34 * s); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(x - 34 * s, shY + 54 * s, 68 * s, 14 * s);
    ctx.restore();
    // Arms: front customer waves, others hold phone / menu / cup.
    var wave = idx === 0 ? Math.sin(now / 180) * 14 * s : 0;
    limb(x - 30 * s, shY + 14 * s, x - 48 * s, shY + 52 * s, 15 * s, c.color);
    circ(x - 49 * s, shY + 56 * s, 9 * s, skin);
    if (idx === 0) {
      limb(x + 30 * s, shY + 14 * s, x + 52 * s, shY - 26 * s + wave, 15 * s, c.color);
      circ(x + 53 * s, shY - 30 * s + wave, 10 * s, skin);
    } else {
      limb(x + 30 * s, shY + 14 * s, x + 44 * s, shY + 48 * s, 15 * s, c.color);
      circ(x + 45 * s, shY + 52 * s, 9 * s, skin);
      if (h % 3 === 0) { ctx.fillStyle = '#1c1917'; rr(x + 36 * s, shY + 30 * s, 18 * s, 30 * s, 4 * s); ctx.fill();
        ctx.fillStyle = '#7dd3fc'; rr(x + 39 * s, shY + 34 * s, 12 * s, 20 * s, 2 * s); ctx.fill(); }
      else if (h % 3 === 1) { ctx.fillStyle = '#fffbeb'; rr(x + 34 * s, shY + 28 * s, 24 * s, 32 * s, 3 * s); ctx.fill();
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(x + 38 * s, shY + 34 * s, 16 * s, 4 * s); ctx.fillRect(x + 38 * s, shY + 43 * s, 16 * s, 4 * s); }
      else drawDish(x + 46 * s, shY + 40 * s, 0.42 * s, 'small');
    }
    // Head (photo face when available, else drawn face + hair).
    var headY = shY - 34 * s, headR = 30 * s;
    ell(x - headR, headY, 7 * s, 10 * s, skin); ell(x + headR, headY, 7 * s, 10 * s, skin);
    var img = avatarImg(c);
    if (img) {
      ctx.save(); ctx.beginPath(); ctx.arc(x, headY, headR, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, x - headR, headY - headR, headR * 2, headR * 2); ctx.restore();
      ctx.strokeStyle = c.color; ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.arc(x, headY, headR, 0, Math.PI * 2); ctx.stroke();
    } else {
      drawFace(x, headY, headR, skin, mood, now, (h % 40) / 10, glasses);
      drawHair(x, headY, headR, hairStyle, hair);
    }
    if (mood === 'impatient' && idx % 2 === 0) { // sweat drop
      var dy = ((now / 9 + idx * 37) % 26) * s;
      ctx.fillStyle = '#38bdf8'; ctx.beginPath();
      ctx.moveTo(x + headR + 8 * s, headY - 18 * s + dy);
      ctx.quadraticCurveTo(x + headR + 16 * s, headY - 4 * s + dy, x + headR + 8 * s, headY + dy);
      ctx.quadraticCurveTo(x + headR, headY - 4 * s + dy, x + headR + 8 * s, headY - 18 * s + dy); ctx.fill();
    }
    var label = c.name.length > 11 ? c.name.slice(0, 11) + '…' : c.name;
    pill(label, x, feet + 26 * s, 21 * s, 'rgba(28,10,2,.78)', '#fff');
  }

  // Cook: waist-up behind the counter. who 0 = bun + earrings, 1 = beard + glasses.
  function drawCook(cook, now) {
    var who = cook.id, x = cook.x, baseY = 545; // counter top hides below this
    var cooking = cook.state === 'cooking', walking = cook.state === 'walking';
    var rush = rushActive();
    var bob = walking ? Math.abs(Math.sin(now / 130 + who)) * 7 : Math.sin(now / 600 + who * 2) * 3;
    var shY = 448 - bob, headY = 386 - bob, headR = 40;
    var skin = who === 0 ? '#f1c27d' : '#c68642';
    var shirt = who === 0 ? theme().color : '#334155';
    // Torso + apron with straps, pocket, neckerchief.
    ctx.fillStyle = shirt; rr(x - 52, shY, 104, 112, 30); ctx.fill();
    ctx.fillStyle = theme().apron; rr(x - 38, shY + 26, 76, 92, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3;
    rr(x - 38, shY + 26, 76, 92, 14); ctx.stroke();
    limb(x - 30, shY + 28, x - 14, shY - 6, 8, theme().apron); limb(x + 30, shY + 28, x + 14, shY - 6, 8, theme().apron);
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; rr(x - 18, shY + 72, 36, 30, 6); ctx.stroke();
    ctx.fillStyle = who === 0 ? '#ef4444' : '#f59e0b';
    ctx.beginPath(); ctx.moveTo(x - 20, shY + 2); ctx.lineTo(x + 20, shY + 2); ctx.lineTo(x, shY + 30); ctx.closePath(); ctx.fill();
    // Arms. Cooking: stir/flip over the pan. Idle cook 0 waves, cook 1 holds a tray.
    var panX = x + (who === 0 ? 58 : -58), panY = 528;
    if (cooking || walking) {
      var stir = cooking ? Math.sin(now / (rush ? 90 : 170) + who) * 16 : Math.sin(now / 150) * 12;
      limb(x - 46, shY + 22, x - 66, shY + 74 + stir * 0.4, 22, shirt);
      circ(x - 67, shY + 78 + stir * 0.4, 12, skin);
      limb(x + 46, shY + 22, panX - 6, panY - 16 + stir * 0.5, 22, shirt);
      circ(panX - 4, panY - 14 + stir * 0.5, 12, skin);
      limb(panX - 4, panY - 14 + stir * 0.5, panX + 22, panY - 4 + stir, 7, '#78716c'); // spatula
      ctx.fillStyle = '#a8a29e'; rr(panX + 18, panY - 12 + stir, 26, 14, 4); ctx.fill();
    } else if (who === 0) {
      limb(x - 46, shY + 22, x - 64, shY + 76, 22, shirt); circ(x - 65, shY + 80, 12, skin);
      var wv = Math.sin(now / 190) * 13;
      limb(x + 46, shY + 22, x + 74, shY - 34 + wv, 22, shirt); circ(x + 76, shY - 40 + wv, 13, skin);
    } else {
      limb(x - 46, shY + 22, x - 70, shY + 58, 22, shirt); circ(x - 72, shY + 62, 12, skin);
      ell(x - 78, shY + 52, 44, 9, '#d6d3d1'); drawDish(x - 78, shY + 38, 0.62, 'medium');
      limb(x + 46, shY + 22, x + 64, shY + 76, 22, shirt); circ(x + 65, shY + 80, 12, skin);
    }
    // Head, ears, hair/beard, puffy chef hat.
    ell(x - headR, headY + 4, 9, 13, skin); ell(x + headR, headY + 4, 9, 13, skin);
    if (who === 0) { circ(x - headR - 2, headY + 20, 5, '#facc15'); circ(x + headR + 2, headY + 20, 5, '#facc15'); }
    var mood = cooking ? 'focus' : 'happy';
    drawFace(x, headY, headR, skin, mood, now, who * 1.7, who === 1);
    if (who === 1) { // beard
      ctx.fillStyle = '#292524';
      ctx.beginPath(); ctx.arc(x, headY + 16, headR * 0.92, Math.PI * 0.15, Math.PI * 0.85);
      ctx.quadraticCurveTo(x, headY + headR * 1.45, x - headR * 0.85, headY + 12); ctx.closePath(); ctx.fill();
      ell(x, headY + 26, 15, 8, skin);
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, headY + 20, 13, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    } else {
      ctx.fillStyle = '#1c1917';
      rr(x - headR - 6, headY - 30, 16, 62, 8); ctx.fill(); rr(x + headR - 10, headY - 30, 16, 62, 8); ctx.fill();
    }
    // Chef hat: band + three puffs (tilts in rush mode).
    ctx.save(); ctx.translate(x, headY - headR + 6); ctx.rotate(rush ? Math.sin(now / 160 + who) * 0.07 : Math.sin(now / 700 + who) * 0.02);
    ctx.fillStyle = '#fff';
    circ(-26, -22, 24, '#fff'); circ(0, -34, 29, '#fff'); circ(26, -22, 24, '#fff');
    ctx.fillStyle = 'rgba(0,0,0,.08)'; ell(0, -12, 44, 12, 'rgba(0,0,0,.08)');
    rr(-42, -16, 84, 24, 8); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.fillStyle = theme().color; ctx.fillRect(-42, 2, 84, 6);
    ctx.restore();
    if (rush) { // sweat + speed lines
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var i = 0; i < 3; i++) {
        var ly = shY + 6 + i * 30, off = (now / 4 + i * 40) % 60;
        ctx.beginPath(); ctx.moveTo(x - 92 - off, ly); ctx.lineTo(x - 58 - off, ly); ctx.stroke();
      }
    }
    // Pan with the dish being cooked + progress ring.
    if (cooking) {
      var order = state.orders.find(function (o) { return o.id === cook.orderId; });
      ell(panX + 16, panY + 8, 56, 15, '#1c1917'); ell(panX + 16, panY + 4, 50, 12, '#44403c');
      if (order) drawDish(panX + 16, panY - 8, 0.78, order.tier);
      // Steam wisps.
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var st = 0; st < 3; st++) {
        var ph = (now / 900 + st / 3) % 1, sx = panX - 6 + st * 22 + Math.sin(now / 300 + st) * 5;
        ctx.globalAlpha = 0.75 * (1 - ph);
        ctx.beginPath(); ctx.moveTo(sx, panY - 34 - ph * 46);
        ctx.quadraticCurveTo(sx + 10, panY - 52 - ph * 46, sx, panY - 70 - ph * 46); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // Progress ring above the hat.
      var rx = x, ry = headY - 108;
      circ(rx, ry, 34, 'rgba(28,10,2,.72)');
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(rx, ry, 27, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = rush ? '#facc15' : '#4ade80';
      ctx.beginPath(); ctx.arc(rx, ry, 27, -Math.PI / 2, -Math.PI / 2 + cook.progress * Math.PI * 2); ctx.stroke();
      txt(Math.round(cook.progress * 100) + '%', rx, ry + 1, 23, '#fff');
    }
  }

  function drawShopBack(now) {
    var W = 1080, th = theme();
    // Wall: warm tiles with a coloured top band.
    var wall = ctx.createLinearGradient(0, 0, 0, 660);
    wall.addColorStop(0, '#fef9c3'); wall.addColorStop(0.55, '#fde68a'); wall.addColorStop(1, '#fcd34d');
    ctx.fillStyle = wall; ctx.fillRect(0, 0, W, 660);
    ctx.fillStyle = th.color; ctx.fillRect(0, 0, W, 26);
    ctx.strokeStyle = 'rgba(180,83,9,.20)'; ctx.lineWidth = 2;
    for (var tx = 0; tx <= W; tx += 90) { ctx.beginPath(); ctx.moveTo(tx, 26); ctx.lineTo(tx, 660); ctx.stroke(); }
    for (var ty = 116; ty < 660; ty += 90) { ctx.beginPath(); ctx.moveTo(0, ty); ctx.lineTo(W, ty); ctx.stroke(); }
    // Bunting.
    var bunt = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'];
    for (var b = 0; b < 18; b++) {
      var bx = 20 + b * 60, by = 34 + Math.sin(b / 17 * Math.PI) * 26 + Math.sin(now / 500 + b) * 2;
      ctx.fillStyle = bunt[b % bunt.length];
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 44, by + 4); ctx.lineTo(bx + 22, by + 40); ctx.closePath(); ctx.fill();
    }
    // Window (left): street, buildings, sun, OPEN sign.
    ctx.save();
    rr(34, 120, 196, 240, 16); ctx.clip();
    var sky = ctx.createLinearGradient(0, 120, 0, 360);
    sky.addColorStop(0, '#7dd3fc'); sky.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = sky; ctx.fillRect(34, 120, 196, 240);
    circ(196, 162, 24, '#fde047'); circ(196, 162, 34, 'rgba(253,224,71,.35)');
    ell(90, 168, 34, 13, '#fff'); ell(120, 160, 26, 11, '#fff');
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(44, 232, 52, 128);
    ctx.fillStyle = '#64748b'; ctx.fillRect(104, 204, 58, 156);
    ctx.fillStyle = '#a8a29e'; ctx.fillRect(168, 246, 54, 114);
    ctx.fillStyle = '#fef9c3';
    for (var wy = 0; wy < 4; wy++) for (var wx = 0; wx < 3; wx++)
      if ((wx + wy) % 2 === 0) ctx.fillRect(112 + wx * 16, 218 + wy * 30, 10, 14);
    ctx.fillStyle = '#475569'; ctx.fillRect(34, 330, 196, 30);
    ctx.restore();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 10; rr(34, 120, 196, 240, 16); ctx.stroke();
    limb(132, 120, 132, 360, 7, '#92400e'); limb(34, 240, 230, 240, 7, '#92400e');
    ctx.save(); ctx.translate(132, 292); ctx.rotate(Math.sin(now / 800) * 0.06);
    rr(-52, -20, 104, 40, 10); ctx.fillStyle = '#166534'; ctx.fill();
    txt('OPEN', 0, 1, 26, '#bbf7d0'); ctx.restore();
    // Shelf (right): jars, bottles, plant.
    ctx.fillStyle = '#92400e'; rr(846, 252, 202, 14, 6); ctx.fill(); rr(846, 352, 202, 14, 6); ctx.fill();
    var jarCols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899', '#a855f7'];
    for (var ji = 0; ji < 4; ji++) {
      var jx = 872 + ji * 48;
      ctx.fillStyle = 'rgba(255,255,255,.75)'; rr(jx - 17, 196, 34, 56, 8); ctx.fill();
      ctx.fillStyle = jarCols[ji]; rr(jx - 14, 216, 28, 33, 6); ctx.fill();
      ctx.fillStyle = '#78350f'; rr(jx - 15, 188, 30, 11, 4); ctx.fill();
    }
    for (var bi = 0; bi < 3; bi++) {
      var bx2 = 884 + bi * 54;
      ctx.fillStyle = jarCols[bi + 2]; rr(bx2 - 14, 296, 28, 56, 9); ctx.fill();
      ctx.fillRect(bx2 - 6, 282, 12, 16); ctx.fillStyle = '#fff'; rr(bx2 - 10, 316, 20, 18, 3); ctx.fill();
    }
    circ(1016, 330, 15, '#b45309'); ctx.fillStyle = '#16a34a';
    for (var lf = 0; lf < 5; lf++) ell(1016 + Math.cos(lf * 1.26) * 15, 306 + Math.sin(lf * 1.26) * 9, 13, 6, '#16a34a');
    // Wall clock showing shift progress.
    circ(947, 150, 52, '#fffbeb'); ctx.strokeStyle = '#92400e'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(947, 150, 52, 0, Math.PI * 2); ctx.stroke();
    for (var ck = 0; ck < 12; ck++) {
      var ca = ck * Math.PI / 6;
      limb(947 + Math.cos(ca) * 42, 150 + Math.sin(ca) * 42, 947 + Math.cos(ca) * 48, 150 + Math.sin(ca) * 48, 4, '#92400e');
    }
    var prog = shiftProgress() * Math.PI * 2 - Math.PI / 2;
    limb(947, 150, 947 + Math.cos(prog) * 36, 150 + Math.sin(prog) * 36, 7, '#dc2626');
    limb(947, 150, 947 + Math.cos(prog * 0.2 - 2) * 26, 150 + Math.sin(prog * 0.2 - 2) * 26, 9, '#451a03');
    circ(947, 150, 6, '#451a03');
    // Menu chalkboard (centre).
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 8;
    rr(262, 84, 556, 196, 18); ctx.fillStyle = '#78350f'; ctx.fill(); ctx.restore();
    rr(278, 100, 524, 164, 12); ctx.fillStyle = '#1c2b26'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2; rr(288, 110, 504, 144, 9); ctx.stroke();
    txt(th.emoji + ' ' + th.name + ' — MENU', 540, 134, 35, '#fef9c3');
    var tiers = ['small', 'medium', 'large'], tierCols = ['#7dd3fc', '#fbbf24', '#f472b6'];
    tiers.forEach(function (tier, i) {
      var my = 178 + i * 36;
      drawDish(348, my + 4, 0.42, tier);
      ctx.fillStyle = '#fff'; ctx.font = '800 25px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(th.menu[tier].label, 398, my);
      pill('🪙 ' + th.menu[tier].coins, 724, my, 22, tierCols[i], '#451a03');
    });
    // Hanging lamps with warm glow.
    [150, 540, 930].forEach(function (lx, i) {
      var sway = Math.sin(now / 1100 + i * 2) * 5;
      limb(lx, 26, lx + sway, 74, 5, '#451a03');
      var glow = ctx.createRadialGradient(lx + sway, 108, 6, lx + sway, 108, 130);
      glow.addColorStop(0, 'rgba(253,224,71,.5)'); glow.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = glow; ctx.fillRect(lx + sway - 130, 0, 260, 240);
      ctx.fillStyle = th.color; ctx.beginPath();
      ctx.moveTo(lx + sway - 40, 104); ctx.quadraticCurveTo(lx + sway, 58, lx + sway + 40, 104); ctx.closePath(); ctx.fill();
      circ(lx + sway, 108, 13, '#fef08a');
    });
    // Ticket rail with hanging order tickets.
    limb(330, 316, 750, 316, 7, '#78716c');
    circ(330, 316, 9, '#57534e'); circ(750, 316, 9, '#57534e');
    if (!state.orders.length) {
      pill('🎫 ORDER RAIL — gifts place tickets here!', 540, 352, 24, 'rgba(28,10,2,.72)', '#fde68a');
    } else {
      state.orders.slice(0, 8).forEach(function (o, i) {
        var ox = 368 + i * 50, sway2 = Math.sin(now / 600 + i * 1.4) * 3;
        ctx.save(); ctx.translate(ox, 316); ctx.rotate(sway2 * 0.01);
        ctx.fillStyle = o.state === 'cooking' ? '#bbf7d0' : '#fffbeb';
        rr(-21, 4, 42, 58, 5); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2; rr(-21, 4, 42, 58, 5); ctx.stroke();
        circ(0, 2, 5, '#dc2626');
        txt('#' + o.id, 0, 24, 19, '#451a03');
        txt(o.tier === 'large' ? '🎉' : o.tier === 'medium' ? '🍽️' : '🍟', 0, 47, 19, '#451a03');
        ctx.restore();
      });
      if (state.orders.length > 8) pill('+' + (state.orders.length - 8) + ' tickets', 540, 402, 22, 'rgba(28,10,2,.72)', '#fff');
    }
    // Station equipment behind each cook (theme props, drawn).
    [200, 880].forEach(function (sx, si) {
      ctx.fillStyle = '#d6d3d1'; rr(sx - 158, 452, 316, 96, 12); ctx.fill();
      ctx.fillStyle = '#a8a29e'; rr(sx - 158, 452, 316, 18, 9); ctx.fill();
      if (SETTINGS.theme === 'chippy') {
        // Fryer basket with bubbling oil (left), fish grill (right).
        if (si === 0) {
          ctx.fillStyle = '#f59e0b'; rr(sx - 140, 486, 104, 34, 8); ctx.fill();
          for (var bb = 0; bb < 9; bb++) {
            var bph = (now / 700 + bb / 9) % 1;
            circ(sx - 128 + (bb % 5) * 22, 512 - bph * 22, 4 + bph * 5, 'rgba(255,255,255,.75)');
          }
          ctx.strokeStyle = '#57534e'; ctx.lineWidth = 5; rr(sx - 140, 478, 104, 44, 8); ctx.stroke();
          limb(sx - 88, 478, sx - 70, 448, 7, '#57534e');
        } else {
          ctx.fillStyle = '#292524'; rr(sx + 36, 488, 108, 32, 8); ctx.fill();
          for (var gr = 0; gr < 5; gr++) limb(sx + 48 + gr * 22, 490, sx + 48 + gr * 22, 518, 4, '#78716c');
          drawDish(sx + 90, 496, 0.55, 'medium');
        }
      } else if (SETTINGS.theme === 'tea') {
        if (si === 0) { // tea urn
          ctx.fillStyle = '#0ea5e9'; rr(sx - 138, 462, 76, 82, 14); ctx.fill();
          ell(sx - 100, 464, 38, 12, '#38bdf8'); circ(sx - 100, 452, 9, '#0369a1');
          ctx.fillStyle = '#0369a1'; rr(sx - 112, 516, 24, 16, 4); ctx.fill();
          drawDish(sx - 96, 548, 0.5, 'small');
        } else { // toaster with toast popping
          ctx.fillStyle = '#e7e5e4'; rr(sx + 52, 492, 92, 52, 14); ctx.fill();
          var pop = Math.abs(Math.sin(now / 1400)) * 12;
          ctx.fillStyle = '#d97706'; rr(sx + 72, 458 - pop, 52, 42, 12); ctx.fill();
          ctx.fillStyle = '#fde68a'; rr(sx + 79, 465 - pop, 38, 30, 8); ctx.fill();
          circ(sx + 128, 518, 8, '#dc2626');
        }
      } else {
        if (si === 0) { // döner spit
          limb(sx - 104, 440, sx - 104, 548, 8, '#57534e');
          var spin = Math.sin(now / 500) * 4;
          ctx.fillStyle = '#92400e'; ell(sx - 104 + spin, 494, 34, 52, '#92400e');
          ctx.fillStyle = '#b45309'; ell(sx - 112 + spin, 494, 20, 46, '#b45309');
          ctx.fillStyle = '#f59e0b'; ell(sx - 104, 440, 26, 10, '#f59e0b');
        } else { // pide oven with flame
          ctx.fillStyle = '#7c2d12'; rr(sx + 40, 458, 112, 86, 16); ctx.fill();
          ctx.fillStyle = '#1c0a02'; ctx.beginPath(); ctx.arc(sx + 96, 530, 40, Math.PI, 0); ctx.fill();
          var fl = Math.sin(now / 120) * 5;
          ctx.fillStyle = '#f97316'; ctx.beginPath();
          ctx.moveTo(sx + 74, 530); ctx.quadraticCurveTo(sx + 96, 478 + fl, sx + 118, 530); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#facc15'; ctx.beginPath();
          ctx.moveTo(sx + 84, 530); ctx.quadraticCurveTo(sx + 96, 498 - fl, sx + 108, 530); ctx.closePath(); ctx.fill();
        }
      }
      // Burners with flames under the pans.
      [-70, 70].forEach(function (off) {
        ell(sx + off, 540, 40, 10, '#292524');
        var fh = (rushActive() ? 26 : 15) + Math.sin(now / 90 + sx + off) * 4;
        ctx.fillStyle = 'rgba(249,115,22,.9)';
        for (var f = -2; f <= 2; f++) {
          ctx.beginPath(); ctx.moveTo(sx + off + f * 15 - 7, 540);
          ctx.quadraticCurveTo(sx + off + f * 15, 540 - fh, sx + off + f * 15 + 7, 540); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = 'rgba(56,189,248,.85)';
        ctx.beginPath(); ctx.moveTo(sx + off - 10, 540);
        ctx.quadraticCurveTo(sx + off, 540 - fh * 0.55, sx + off + 10, 540); ctx.closePath(); ctx.fill();
      });
      pill(si === 0 ? '🍳 STATION 1' : '🍳 STATION 2', sx, 430, 22, 'rgba(28,10,2,.78)', '#fde68a');
    });
  }

  function drawCounterFront(now) {
    // Long wooden counter with paneling, display case and till in the middle.
    ctx.fillStyle = '#b45309'; ctx.fillRect(0, 545, 1080, 118);
    ctx.fillStyle = '#92400e';
    for (var px = 26; px < 1080; px += 118) { rr(px, 578, 92, 66, 10); ctx.fill(); }
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 3;
    for (var px2 = 26; px2 < 1080; px2 += 118) { rr(px2, 578, 92, 66, 10); ctx.stroke(); }
    var top = ctx.createLinearGradient(0, 528, 0, 562);
    top.addColorStop(0, '#fbbf24'); top.addColorStop(1, '#d97706');
    ctx.fillStyle = top; rr(-6, 528, 1092, 34, 12); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(0, 532, 1080, 6);
    // Glass display case with food (centre).
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
    rr(408, 452, 264, 82, 14); ctx.fillStyle = 'rgba(186,230,253,.55)'; ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#78716c'; ctx.lineWidth = 6; rr(408, 452, 264, 82, 14); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath(); ctx.moveTo(440, 534); ctx.lineTo(520, 452); ctx.lineTo(566, 452); ctx.lineTo(486, 534); ctx.closePath(); ctx.fill();
    drawDish(478, 512, 0.72, 'small'); drawDish(560, 512, 0.72, 'medium'); drawDish(632, 512, 0.72, 'large');
    pill('FRESH TODAY!', 540, 438, 21, '#dc2626', '#fff');
    // Till + service bell + napkin holder.
    ctx.fillStyle = '#334155'; rr(700, 478, 86, 56, 10); ctx.fill();
    ctx.fillStyle = '#0f172a'; rr(712, 452, 62, 36, 8); ctx.fill();
    txt('🪙' + state.coins, 743, 471, 21, '#4ade80');
    for (var kr = 0; kr < 2; kr++) for (var kc = 0; kc < 4; kc++) circ(718 + kc * 17, 496 + kr * 18, 6, '#e2e8f0');
    var bellRing = Math.max(0, Math.sin(now / 300)) * (state.orders.length ? 1 : 0.25);
    ell(330, 526, 26, 8, '#78716c');
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(330, 526, 20, Math.PI, 0); ctx.fill();
    circ(330, 502 - bellRing * 3, 6, '#a16207');
    ctx.fillStyle = '#e7e5e4'; rr(352, 492, 34, 42, 5); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(358, 494); ctx.lineTo(369, 466); ctx.lineTo(380, 494); ctx.closePath(); ctx.fill();
    txt('— COUNTER —', 540, 612, 27, 'rgba(255,251,235,.92)');
    // Floor: checker tiles in perspective + red queue carpet.
    var floor = ctx.createLinearGradient(0, 663, 0, 1080);
    floor.addColorStop(0, '#d6d3d1'); floor.addColorStop(1, '#a8a29e');
    ctx.fillStyle = floor; ctx.fillRect(0, 663, 1080, 417);
    var rows = [663, 716, 782, 864, 966, 1080];
    for (var r = 0; r < rows.length - 1; r++) {
      var cols = 8, cw = 1080 / cols;
      for (var cix = 0; cix < cols; cix++) {
        if ((r + cix) % 2 === 0) { ctx.fillStyle = 'rgba(69,26,3,.20)'; ctx.fillRect(cix * cw, rows[r], cw, rows[r + 1] - rows[r]); }
      }
      ctx.strokeStyle = 'rgba(69,26,3,.3)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, rows[r]); ctx.lineTo(1080, rows[r]); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(185,28,28,.88)';
    ctx.beginPath(); ctx.moveTo(240, 663); ctx.lineTo(840, 663); ctx.lineTo(1020, 1080); ctx.lineTo(60, 1080); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(262, 663); ctx.lineTo(92, 1080); ctx.moveTo(818, 663); ctx.lineTo(988, 1080); ctx.stroke();
    // Rope stanchions flanking the queue.
    [70, 1010].forEach(function (sx) {
      ell(sx, 1006, 34, 10, '#57534e'); limb(sx, 1004, sx, 884, 11, '#a8a29e'); circ(sx, 878, 15, '#facc15');
      ell(sx, 716, 26, 8, '#57534e'); limb(sx, 714, sx, 626, 9, '#a8a29e'); circ(sx, 621, 12, '#facc15');
    });
    ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(70, 884); ctx.quadraticCurveTo(70, 950, 70, 1000); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1010, 884); ctx.quadraticCurveTo(1010, 950, 1010, 1000); ctx.stroke();
  }

  function draw(now) {
    var W = canvas.width, H = canvas.height;
    ctx.setTransform(W / 1080, 0, 0, H / 1080, 0, 0);
    drawShopBack(now);
    state.cooks.forEach(function (c) { drawCook(c, now); });
    drawCounterFront(now);
    // Queue: back row first, then the front row (depth).
    var names = state.queue.slice(0, 12);
    var impatient = state.queue.length >= 8;
    function drawOne(i) {
      var c = state.customers[names[i]];
      if (!c) return;
      var p = queuePos(i);
      var waited = (Date.now() - c.joinedAt) / 1000;
      var mood = i === 0 ? 'happy' : (impatient || waited > 25) ? 'impatient' : 'neutral';
      drawCustomer(c, p.x, p.feet, p.s, now, i, mood);
      if (i === 0) {
        var bounce = Math.abs(Math.sin(now / 260)) * 10;
        pill('NEXT ➜', p.x + 92, p.feet - 238 * p.s - bounce, 24, '#16a34a', '#fff');
      }
    }
    for (var i = 6; i < names.length; i++) drawOne(i);
    for (var j = 0; j < Math.min(6, names.length); j++) drawOne(j);
    if (state.queue.length > 12) pill('+' + (state.queue.length - 12) + ' more in line!', 540, 690, 25, 'rgba(28,10,2,.82)', '#fde68a');
    if (!state.queue.length) {
      pill('No customers in line — comment anything to join the queue!', 540, 800, 30, 'rgba(28,10,2,.78)', '#fff');
      drawDish(540, 920, 1.5, 'large');
    }
    // Rush banner + frame glow.
    if (rushActive()) {
      var pulse = 0.65 + 0.35 * Math.sin(now / 160);
      ctx.strokeStyle = 'rgba(250,204,21,' + pulse.toFixed(2) + ')'; ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, 1066, 1066);
      pill('⚡ RUSH MODE — 2× COOK SPEED ⚡', 540, 300, 32, '#facc15', '#451a03');
    }
    // Ambient sparkles in the lamplight.
    for (var sp = 0; sp < 22; sp++) {
      var sx2 = (sp * 173 + now / 38) % 1080, sy2 = 90 + ((sp * 211 + now / 55) % 560);
      ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(now / 700 + sp));
      starPath(sx2, sy2, 6, now / 900 + sp); ctx.fillStyle = '#fef08a'; ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Particles + floating text.
    var tNow = Date.now();
    fx = fx.filter(function (p) { return tNow - p.born < p.life; });
    fx.forEach(function (p) {
      var age = (tNow - p.born) / 1000, k = 1 - (tNow - p.born) / p.life;
      var px = p.x + p.vx * age, py = p.y + p.vy * age + (p.kind === 'text' ? 0 : 190 * age * age);
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.6));
      if (p.kind === 'text') {
        ctx.font = '900 ' + p.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(28,10,2,.85)'; ctx.strokeText(p.text, px, py);
        ctx.fillStyle = p.color; ctx.fillText(p.text, px, py);
      } else if (p.kind === 'heart') { heartPath(px, py, p.size); ctx.fillStyle = p.color; ctx.fill(); }
      else if (p.kind === 'star') { starPath(px, py, p.size * 1.5, p.rot + age * 4); ctx.fillStyle = p.color; ctx.fill(); }
      else if (p.kind === 'coin') {
        ell(px, py, p.size * Math.abs(Math.cos(age * 9 + p.rot)), p.size, '#facc15');
        ctx.strokeStyle = '#a16207'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(px, py, p.size * Math.abs(Math.cos(age * 9 + p.rot)), p.size, 0, 0, Math.PI * 2); ctx.stroke();
      } else circ(px, py, p.size * k + 1, p.color);
    });
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    if (!state.shiftActive) return;
    state.rushEnergy += batch * SETTINGS.rushEnergyPerLike;
    if (state.rushEnergy >= SETTINGS.rushThreshold) triggerRush();
    renderHud(); save();
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var isOrderWord = /\border\b/i.test(ev.text || '');
    var c = state.customers[ev.viewer.name];
    if (!c) {
      joinQueue(ev.viewer, false);
      feed.push({ viewer: ev.viewer, text: '👋 joined the queue! Send a gift to place an order.' });
      TikLive.audio.pop();
      renderHud(); renderRail(); save();
      return;
    }
    if (isOrderWord) {
      if (!cooldowns.check('order:' + ev.viewer.name, SETTINGS.orderCommentCooldownMs)) {
        feed.push({ viewer: ev.viewer, text: '⏳ ' + ev.viewer.name + ' already re-joined recently — one "order" per 10 s.' });
        return;
      }
      feed.push({ viewer: ev.viewer, text: '🎫 ' + ev.viewer.name + ' is back in the queue — send a gift to order!' });
      renderHud(); save();
      return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 "' + (ev.text.length > 40 ? ev.text.slice(0, 40) + '…' : ev.text) + '" — already in the queue, send a gift to order!' });
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        if (!state.shiftActive) {
          feed.push({ viewer: ev.viewer, text: '🎁 gift arrived between shifts — it will be an order next shift!' });
          return;
        }
        var tier = ev.tier;
        // Gifter not queued + queue non-empty: the order goes to the next
        // customer in line (they eat, the gifter gets top-customer credit).
        var target = state.customers[ev.viewer.name];
        var orderFor = ev.viewer;
        if (!target && state.queue.length) {
          orderFor = { name: state.queue[0], photoUrl: state.customers[state.queue[0]].photoUrl || '' };
          feed.push({ viewer: ev.viewer, text: '🎁 ' + ev.viewer.name + ' ordered for ' + orderFor.name + ' — the next customer in line!' });
        } else if (!target) {
          joinQueue(ev.viewer, false);
        }
        placeOrder(orderFor, tier, ev.coins, ev.viewer.name);
        renderHud(); renderRail(); save();
      }
    });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
    renderHud();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    npcCounter++;
    var npcName = 'NPC Guest ' + npcCounter;
    joinQueue({ name: npcName, photoUrl: '' }, true);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — a new NPC customer (' + npcName + ') joined the queue!' });
    renderHud(); renderRail(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var c = state.customers[ev.viewer.name];
    if (!c) {
      c = joinQueue(ev.viewer, false);
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed and joined the queue!' });
      renderHud(); renderRail(); save();
      return;
    }
    if (SETTINGS.followJumpOncePerShift && !c.frontJumpUsed && state.queue.length > 1) {
      c.frontJumpUsed = true;
      var qi = state.queue.indexOf(ev.viewer.name);
      if (qi > 0) state.queue.splice(qi, 1);
      state.queue.unshift(ev.viewer.name);
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — jumped to the FRONT of the queue! (once per shift)' });
      TikLive.audio.pop();
    } else if (c.frontJumpUsed) {
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — front-jump already used this shift.' });
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — already at the front!' });
    }
    renderHud(); renderRail(); save();
  });
  TikLive.on('join', function (ev) {
    joinQueue(ev.viewer, false);
    feed.push({ viewer: ev.viewer, text: '👋 joined the back of the queue!' });
    renderHud(); renderRail(); save();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses the shift timer + cooks
    var now = Date.now();
    var dt = Math.min(1, (now - lastTick) / 1000);
    lastTick = now;
    if (!state.shiftActive) { renderHud(); return; }
    // Cooks: take the next waiting ticket, walk to a station, cook, serve.
    state.cooks.forEach(function (cook, ci) {
      var stationX = ci === 0 ? 200 : 880;
      if (cook.state === 'idle') {
        var next = state.orders.find(function (o) { return o.state === 'waiting'; });
        if (next) {
          next.state = 'cooking';
          next.cook = cook.id;
          cook.orderId = next.id;
          cook.progress = 0;
          cook.state = 'walking';
          cook.tx = stationX; cook.ty = 430;
        }
      } else if (cook.state === 'walking') {
        var dx = cook.tx - cook.x, dy = cook.ty - cook.y;
        var d = Math.hypot(dx, dy);
        var step = 220 * dt;
        if (d <= step) { cook.x = cook.tx; cook.y = cook.ty; cook.state = 'cooking'; }
        else { cook.x += dx / d * step; cook.y += dy / d * step; }
      } else if (cook.state === 'cooking') {
        var order = state.orders.find(function (o) { return o.id === cook.orderId; });
        if (!order) { cook.state = 'idle'; cook.orderId = null; cook.progress = 0; return; }
        cook.progress += (dt * 1000 * cookSpeed()) / order.cookTimeMs;
        order.progress = Math.min(1, cook.progress);
        if (cook.progress >= 1) {
          cook.state = 'idle'; cook.orderId = null; cook.progress = 0;
          serveOrder(cook, order);
        }
      }
    });
    // NPC customers drift in when the queue is short.
    if (now - lastNpcCustomer >= SETTINGS.npcCustomerEveryMs && state.queue.length < SETTINGS.maxNpcQueue) {
      lastNpcCustomer = now;
      npcCounter++;
      var npcName = 'NPC Guest ' + npcCounter;
      joinQueue({ name: npcName, photoUrl: '' }, true);
      feed.push({ viewer: null, text: '🚶 ' + npcName + ' wandered in and joined the queue.' });
      renderHud(); renderRail();
    }
    // Overwhelmed fail state: too many waiting unserved customers.
    if (waitingUnserved() >= SETTINGS.overwhelmedThreshold) {
      endShift('overwhelmed');
      return;
    }
    if (now >= state.shiftEndsAt) { endShift('timer'); return; }
    renderHud();
    if (state.orders.some(function (o) { return o.state === 'cooking'; })) renderRail();
  }, 250);

  // ------------------------------------------------------------ boot
  themeNameEl.textContent = theme().emoji + ' ' + theme().name;
  renderHud();
  renderRail();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'hello!' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'I am hungry' }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'order please' }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 60 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: 'order' }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, shift: state.shift,
        shiftActive: state.shiftActive,
        remainingMs: state.shiftActive ? Math.max(0, state.shiftEndsAt - Date.now()) : 0,
        theme: SETTINGS.theme,
        coins: state.coins, stars: state.stars,
        ordersCompleted: state.ordersCompleted,
        queue: state.queue.length,
        rail: state.orders.length,
        waitingOrders: state.waitingOrders.length,
        rushEnergy: Math.round(state.rushEnergy),
        rushActive: rushActive(),
        overwhelmed: state.overwhelmed,
        topCustomer: state.topCustomer,
        fastestOrderBy: state.fastestOrderBy,
        totalComments: state.totalComments, totalLikes: state.totalLikes,
        totalGifts: state.totalGifts, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.shift = 1;
      state.shiftEndsAt = Date.now() + SETTINGS.shiftLengthMs;
      state.shiftActive = true;
      state.rushUntil = 0;
      state.rushEnergy = 0;
      state.coins = 0;
      state.stars = 0;
      state.ordersCompleted = 0;
      state.topCustomer = null;
      state.topCustomerCoins = {};
      state.fastestOrderMs = null;
      state.fastestOrderBy = null;
      state.queue = [];
      state.customers = {};
      state.orders = [];
      state.waitingOrders = [];
      state.overwhelmed = false;
      state.totalComments = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.cooks.forEach(function (c) { c.state = 'idle'; c.orderId = null; c.progress = 0; c.tx = null; c.ty = null; });
      resultOverlayEl.classList.add('hidden');
      store.clear();
      renderHud(); renderRail();
    }
  });
})();

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#cr-canvas-wrap', cta: '#cr-cta', accent: '#f97316', accent2: '#fbbf24',
  shape: 'star', colors: ['#fbbf24','#fb923c','#fde68a','#4ade80','#ffffff'],
  grav: 0.13, drift: 0.5, rise: 1.2, heroLabel: '🪙 COINS THIS SHIFT', prefix: '', suffix: '',
  combo: '🍟 ORDER RUSH', scale: [587,659,740,880,988,1175,1319,1568], leaderVerb: 'is top customer',
  labels: { like: 'RUSH ENERGY', share: '🔁 NEW CUSTOMER', follow: '➕ FRONT OF QUEUE',
    giftSmall: '🧾 ORDER IN!', giftMedium: '🍔 COMBO ORDER!', giftLarge: '🍽️ FEAST — TRIPLE PAY!' },
  prompts: ['💬 Comment to join the queue!', '🎁 Gift = place an order on the rail!',
    '❤️ 100 likes = RUSH MODE, cooks 2x faster!', '🔁 Share brings a new customer in'],
  attract: ['💬 Comment anything to join the queue', '🎁 Gifts become orders the cooks make live',
    '❤️ Likes charge RUSH MODE — 2x cooking speed', '⭐ Fast service earns stars before the shift ends'],
  focal: function (ev) { return ev.type === 'gift' ? [0.5, 0.4] : [0.5, 0.68]; },
  commentLabel: function (ev) { return '🧍 IN THE QUEUE'; },
  hero: function (s) { return { v: s.coins, danger: s.queue >= 9,
    sub: s.rushActive ? '🔥 RUSH MODE — cooks at 2x!' :
      '⭐ ' + s.stars + ' stars · ' + s.ordersCompleted + ' served · ' + s.queue + ' in queue' }; },
  leader: function (s) { return s.topCustomer ? '@' + s.topCustomer : null; },
  tension: function (s) {
    if (s.rushActive) return '🔥 RUSH MODE — orders flying!';
    if (s.queue >= 9) return '😱 Queue at ' + s.queue + ' — overwhelmed soon!';
    if (s.shiftActive && s.remainingMs < 15000 && s.remainingMs > 0) return '⏰ Shift ending — clear the rail!';
    if (s.rushEnergy >= 80 && !s.rushActive) return '❤️ Almost RUSH — keep tapping!';
    return null; },
  ended: function (p, s) { return p.shiftActive && !s.shiftActive; },
  recap: function (s) { return { title: s.overwhelmed ? '😵 OVERWHELMED!' : '🎉 SHIFT COMPLETE!',
    lines: ['🪙 ' + s.coins + ' coins · ⭐ ' + s.stars + ' stars',
      '🍽️ Orders served: ' + s.ordersCompleted,
      s.topCustomer ? '👑 Top customer: @' + s.topCustomer : 'No top customer yet'] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

