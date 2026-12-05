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
    promoteWaitingOrders();
    renderHud(); renderRail(); save();
  }
  function triggerRush() {
    state.rushEnergy = 0;
    state.rushUntil = Date.now() + SETTINGS.rushLengthMs;
    feed.push({ viewer: null, text: '⚡ RUSH MODE! 100 likes — cooks are 2× faster for ' + Math.round(SETTINGS.rushLengthMs / 1000) + 's!' });
    TikLive.audio.fanfare();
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
  function drawCook(x, y, cook, now) {
    ctx.save();
    ctx.translate(x, y);
    // Body + apron.
    ctx.fillStyle = theme().apron;
    ctx.beginPath(); ctx.arc(0, 14, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fca5a5';
    ctx.beginPath(); ctx.arc(0, -18, 17, 0, Math.PI * 2); ctx.fill(); // head
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(0, -32, 20, 8, 0, 0, Math.PI * 2); ctx.fill(); // hat
    ctx.font = '26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(theme().cookEmoji, 0, 44);
    // Progress ring while cooking.
    if (cook.state === 'cooking') {
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, -4, 38, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#4ade80';
      ctx.beginPath(); ctx.arc(0, -4, 38, -Math.PI / 2, -Math.PI / 2 + cook.progress * Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(Math.round(cook.progress * 100) + '%', 0, 2);
    }
    ctx.restore();
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Shop interior.
    var wall = ctx.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, theme().color); wall.addColorStop(0.5, '#fef3c7'); wall.addColorStop(1, '#92400e');
    ctx.fillStyle = wall; ctx.fillRect(0, 0, W, H);
    // Menu board.
    ctx.fillStyle = 'rgba(0,0,0,.75)';
    ctx.fillRect(40, 30, W - 80, 120);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(theme().emoji + ' ' + theme().name + ' — MENU', W / 2, 78);
    ctx.font = 'bold 24px system-ui, sans-serif'; ctx.fillStyle = '#fde68a';
    ctx.fillText('🍟 ' + theme().menu.small.label + '  •  🍽️ ' + theme().menu.medium.label + '  •  🎉 ' + theme().menu.large.label, W / 2, 122);
    // Props row.
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = 'bold 24px system-ui, sans-serif';
    theme().props.forEach(function (p, i) {
      ctx.fillText(p, 60 + i * 340, 190);
    });
    // Stations.
    [[200, 380], [880, 380]].forEach(function (p, i) {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(p[0] - 110, p[1] - 60, 220, 130);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(i === 0 ? '🍳 STATION 1' : '🍳 STATION 2', p[0], p[1] - 70);
    });
    // Counter.
    ctx.fillStyle = '#b45309'; ctx.fillRect(0, 520, W, 60);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 520, W, 10);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('— COUNTER —', W / 2, 558);
    // Cooks.
    state.cooks.forEach(function (c) { drawCook(c.x, c.y, c, now); });
    // Rush-mode glow.
    if (rushActive()) {
      ctx.strokeStyle = 'rgba(250,204,21,.9)'; ctx.lineWidth = 10;
      ctx.strokeRect(6, 6, W - 12, H - 12);
      ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚡ RUSH MODE — 2× COOK SPEED ⚡', W / 2, 240);
    }
    // Customer queue snaking to the right.
    var names = state.queue.slice(0, 12);
    names.forEach(function (name, i) {
      var c = state.customers[name];
      if (!c) return;
      var x = 90 + (i % 6) * 170;
      var y = 660 + Math.floor(i / 6) * 110;
      var bob = -Math.abs(Math.sin(now / 500 + i)) * 4;
      ctx.save();
      ctx.translate(x, y + bob);
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText((c.name.charAt(0) || '?').toUpperCase(), 0, 8);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(c.name.length > 12 ? c.name.slice(0, 12) + '…' : c.name, 0, 52);
      if (i === 0) {
        ctx.fillStyle = '#4ade80'; ctx.font = 'bold 20px system-ui, sans-serif';
        ctx.fillText('NEXT ➜', 0, -40);
      }
      ctx.restore();
    });
    if (state.queue.length > 12) {
      ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('+' + (state.queue.length - 12) + ' more in line', W / 2, 770);
    }
    if (!state.queue.length) {
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('No customers in line — comment anything to join the queue!', W / 2, 700);
    }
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
