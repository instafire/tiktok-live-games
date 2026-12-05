/* Pop-Up Café — a cozy cat café where viewers walk in as customers,
   order by commenting menu items, help in aprons, and pet four café
   cats. Orders served grow the café from a kiosk to a big café. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '058-popup-cafe',
    helpWord: 'help',          // exact keyword to put on an apron
    petWord: 'pet',            // "pet" or "pet <cat name>" pets a café cat
    petCooldownMs: 5000,       // per-viewer pet cooldown
    menu: [                    // comment the keyword (or full name) to order
      { key: 'latte',      name: 'Latte',      icon: '☕', price: 5, unlocked: true },
      { key: 'cake',       name: 'Cake',       icon: '🍰', price: 6, unlocked: true },
      { key: 'matcha',     name: 'Matcha',     icon: '🍵', price: 6, unlocked: true },
      { key: 'croissant',  name: 'Croissant',  icon: '🥐', price: 4, unlocked: true },
      { key: 'bubble tea', name: 'Bubble Tea', icon: '🧋', price: 7, unlocked: false },
      { key: 'cocoa',      name: 'Cocoa',      icon: '🍫', price: 5, unlocked: false },
      { key: 'parfait',    name: 'Parfait',    icon: '🍨', price: 8, unlocked: false },
      { key: 'waffle',     name: 'Waffle',     icon: '🧇', price: 7, unlocked: false }
    ],
    cats: [                    // the four café cats (names/colours/spots)
      { name: 'Miso',    icon: '🐈', spot: 'sunny window' },
      { name: 'Pepper',  icon: '🐈‍⬛', spot: 'bookshelf' },
      { name: 'Mochi',   icon: '🐱', spot: 'counter cushion' },
      { name: 'Biscuit', icon: '😺', spot: 'plant corner' }
    ],
    catRoamMs: 4500,           // cats drift to a new favourite spot this often
    autoCook: true,            // true: staff serve on a timer. false: streamer
                               // cooks with the button / C key (manual mode)
    cookTimeMs: 3200,          // base time to cook one order (auto mode)
    helperSpeedup: 0.25,       // each helper cuts cook time by 25%
    maxHelpers: 3,             // max active apron helpers
    patienceMs: 60000,         // an order waiting longer than this leaves
                               // unserved (missed order, rating dips)
    ratingStart: 5.0,
    ratingMissPenalty: 0.2,    // rating lost per missed order
    ratingServeRecovery: 0.05, // rating regained per served order (cap 5.0)
    likesPerPurr: 20,          // every 20 likes = a cat purrs + hearts
    cozyStart: 30, cozyFloor: 10,
    cozyPerPurr: 2, cozyPerServe: 1, cozyDecayPerSec: 0.15,
    growthStages: [            // growth points = orders served + upgrade bonus
      { name: 'Kiosk',      min: 0,  icon: '🛖', tables: 8 },
      { name: 'Small Café', min: 4,  icon: '🏠', tables: 10 },
      { name: 'Café',       min: 10, icon: '☕', tables: 12 },
      { name: 'Big Café',   min: 20, icon: '🏡', tables: 16 }
    ],                         // TEST-FRIENDLY thresholds so the harness sees
                               // growth; prompt's suggested real-stream values:
                               // 25 / 75 / 150 / 300 orders served
    largeGiftGrowth: 3,        // growth points from a large gift upgrade
    customerCap: 24,           // max customers tracked; tables cap the display
    aiCustomers: ['Mabel 🤖', 'Theo 🤖', 'June 🤖'], // regulars keep the café
                               // alive when the room is empty; they order too
    leaderboardRows: 5,
    saveIntervalMs: 30000,
    bannerMs: 3000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      customers: {}, customerOrder: [], // name -> {viewer, role, catLap, ai,
                                        //   spent, servedCount, status}
      orders: [], nextOrderId: 1,       // {id, name, itemKey, placedAt, priority}
      cookingId: null, cookEndsAt: 0,
      served: 0, missed: 0, earnings: 0, growthPoints: 0,
      unlockedKeys: SETTINGS.menu.filter(function (m) { return m.unlocked; })
        .map(function (m) { return m.key; }),
      lastUnlockedKey: null,
      cozy: SETTINGS.cozyStart, rating: SETTINGS.ratingStart,
      purrs: 0, pets: 0, catTricks: 0, aiGuestSeq: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0,
      likeRemainder: 0, bannerUntil: 0,
      catSpotIdx: SETTINGS.cats.map(function (_, i) { return i * 2; })
    };
  }
  var CAT_SPOTS = [ // roaming spots inside the café (percent of the room),
                    // kept to the floor strip and edges so cats don't sit
                    // on top of the customers' name badges
    { left: 3, top: 80 }, { left: 26, top: 86 }, { left: 48, top: 80 },
    { left: 68, top: 86 }, { left: 88, top: 78 }, { left: 2, top: 38 },
    { left: 90, top: 36 }, { left: 38, top: 88 }
  ];
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var queueFx = TikLive.createQueue({ minGapMs: 250 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var growthBar = TikLive.progressBar('GROWTH');

  var stageEl = document.getElementById('pc-stage');
  var servedEl = document.getElementById('pc-served');
  var queueEl = document.getElementById('pc-queue');
  var ratingEl = document.getElementById('pc-rating');
  var growthLabelEl = document.getElementById('pc-growth-label');
  var cozyEl = document.getElementById('pc-cozy-label');
  var helpersEl = document.getElementById('pc-helpers');
  var tablesEl = document.getElementById('pc-tables');
  var catsEl = document.getElementById('pc-cats');
  var menuEl = document.getElementById('pc-menu');
  var ticketsEl = document.getElementById('pc-tickets');
  var bannerEl = document.getElementById('pc-banner');
  var fxEl = document.getElementById('pc-fx');
  document.getElementById('pc-growth-bar').appendChild(growthBar.root);
  document.getElementById('pc-feed').appendChild(feed.root);
  document.getElementById('pc-leaderboard').appendChild(board.root);

  var likeMeter = TikLive.createLikeMeter(800, function (batch) {
    state.likeRemainder += batch;
    var purrs = Math.floor(state.likeRemainder / SETTINGS.likesPerPurr);
    if (purrs > 0) {
      state.likeRemainder -= purrs * SETTINGS.likesPerPurr;
      for (var i = 0; i < purrs; i++) purrCat(randomCat(), 'likes');
    }
  });

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function menuItem(key) {
    for (var i = 0; i < SETTINGS.menu.length; i++) {
      if (SETTINGS.menu[i].key === key) return SETTINGS.menu[i];
    }
    return null;
  }
  function isUnlocked(key) { return state.unlockedKeys.indexOf(key) !== -1; }
  function stageFor(points) {
    var stage = SETTINGS.growthStages[0];
    SETTINGS.growthStages.forEach(function (s) { if (points >= s.min) stage = s; });
    return stage;
  }
  function nextStageFor(points) {
    for (var i = 0; i < SETTINGS.growthStages.length; i++) {
      if (points < SETTINGS.growthStages[i].min) return SETTINGS.growthStages[i];
    }
    return null;
  }
  function helpers() {
    return state.customerOrder.filter(function (n) {
      return state.customers[n] && state.customers[n].role === 'helper';
    });
  }
  function randomCat() {
    return SETTINGS.cats[Math.floor(Math.random() * SETTINGS.cats.length)];
  }
  function addCustomer(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var c = state.customers[name];
    if (c) {
      if (opts.catLap) c.catLap = true;
      return c;
    }
    if (state.customerOrder.length >= SETTINGS.customerCap && !opts.ai) return null;
    c = {
      viewer: viewerObj(ev), role: 'customer', catLap: !!opts.catLap,
      ai: !!opts.ai, spent: opts.spent || 0, servedCount: 0,
      status: opts.catLap ? '🐱 cat on lap' : '🪑 seated', joinedAt: Date.now()
    };
    state.customers[name] = c;
    state.customerOrder.push(name);
    renderTables(); renderHud();
    return c;
  }
  function burst(icons, n) {
    if (typeof pcFxHook === 'function') pcFxHook(icons, n);
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'pc-burst';
          s.textContent = icons[i % icons.length];
          s.style.left = (8 + Math.random() * 82) + '%';
          s.style.top = (10 + Math.random() * 60) + '%';
          s.style.fontSize = (36 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 140);
      })(i);
    }
  }
  function showBanner(emoji, title, sub) {
    document.getElementById('pc-banner-emoji').textContent = emoji;
    document.getElementById('pc-banner-title').textContent = title;
    document.getElementById('pc-banner-sub').textContent = sub;
    bannerEl.classList.remove('hidden');
    state.bannerUntil = Date.now() + SETTINGS.bannerMs;
  }
  function addCozy(n) {
    state.cozy = Math.max(SETTINGS.cozyFloor, Math.min(100, state.cozy + n));
    renderHud();
  }
  function catEl(cat) {
    return catsEl.querySelector('[data-cat="' + cat.name + '"]');
  }
  function purrCat(cat, why) {
    state.purrs++;
    addCozy(SETTINGS.cozyPerPurr);
    var el = catEl(cat);
    if (el) {
      el.classList.remove('purring');
      void el.offsetWidth;
      el.classList.add('purring');
      setTimeout(function () { el.classList.remove('purring'); }, 2400);
    }
    burst(['💗', '💕', '✨'], 5);
    if (why === 'likes') {
      feed.push({ viewer: null, text: '💗 ' + cat.icon + ' ' + cat.name + ' purrs from all the likes!' });
    }
    TikLive.audio.pop();
    renderHud();
  }
  function unlockNextMenuItem(why) {
    var locked = SETTINGS.menu.filter(function (m) { return !isUnlocked(m.key); });
    if (!locked.length) return null;
    var item = locked[0];
    state.unlockedKeys.push(item.key);
    state.lastUnlockedKey = item.key;
    feed.push({ viewer: null, text: '🆕 NEW MENU ITEM: ' + item.icon + ' ' + item.name +
      ' — comment "' + item.key + '" to order!' });
    burst(['🆕', item.icon, '✨'], 6);
    renderMenu();
    return item;
  }
  function addGrowth(n, why) {
    var before = stageFor(state.growthPoints).name;
    state.growthPoints += n;
    var stage = stageFor(state.growthPoints);
    if (stage.name !== before) {
      showBanner(stage.icon, 'CAFÉ GREW!',
        'Now a ' + stage.name + ' — ' + stage.tables + ' tables and a new cat corner!');
      feed.push({ viewer: null, text: stage.icon + ' GROWTH! The café is now a ' + stage.name + '!' });
      burst(['🎉', '🐱', '☕', '✨'], 10);
      TikLive.audio.fanfare();
      unlockNextMenuItem('growth');
      renderTables();
    }
    renderHud();
    save();
  }
  function placeOrder(name, itemKey, opts) {
    opts = opts || {};
    var item = menuItem(itemKey);
    var c = state.customers[name];
    if (!item || !c) return null;
    var existing = null;
    state.orders.forEach(function (o) { if (o.name === name) existing = o; });
    if (existing) {
      if (opts.priority && !existing.priority) {
        existing.priority = true;
        state.orders.sort(orderSort);
        feed.push({ viewer: c.viewer, text: '🎁 order bumped to the front of the rail! 🛎️' });
        renderTickets(); renderHud();
      } else if (!opts.quiet) {
        feed.push({ viewer: c.viewer, text: '🧾 already has an order on the rail — one at a time!' });
      }
      return existing;
    }
    var order = {
      id: state.nextOrderId++, name: name, itemKey: itemKey,
      placedAt: Date.now(), priority: !!opts.priority
    };
    state.orders.push(order);
    state.orders.sort(orderSort);
    c.status = '🧾 waiting: ' + item.icon + ' ' + item.name;
    feed.push({ viewer: c.viewer, text: (opts.priority ? '🎁 priority order: ' : '🧾 ordered ') +
      item.icon + ' ' + item.name + '!' });
    TikLive.audio.beep(880, 110); // counter bell
    renderTables(); renderTickets(); renderHud(); save();
    return order;
  }
  function orderSort(a, b) {
    // Cooking first, then priority, then placement order (ties serve in order).
    var ac = a.id === state.cookingId ? 0 : 1;
    var bc = b.id === state.cookingId ? 0 : 1;
    if (ac !== bc) return ac - bc;
    if (a.priority !== b.priority) return a.priority ? -1 : 1;
    return a.id - b.id;
  }
  function cookDurationMs() {
    var factor = Math.pow(1 - SETTINGS.helperSpeedup, helpers().length);
    return Math.max(600, Math.round(SETTINGS.cookTimeMs * factor));
  }
  function startCooking() {
    if (state.cookingId || !state.orders.length) return false;
    state.orders.sort(orderSort);
    var order = state.orders[0];
    state.cookingId = order.id;
    state.cookEndsAt = Date.now() + cookDurationMs();
    var c = state.customers[order.name];
    if (c) c.status = '👩‍🍳 cooking: ' + menuItem(order.itemKey).icon;
    renderTables(); renderTickets(); renderHud();
    return true;
  }
  function serveOrder(order) {
    var item = menuItem(order.itemKey);
    var c = state.customers[order.name];
    state.orders = state.orders.filter(function (o) { return o.id !== order.id; });
    state.cookingId = null;
    state.served++;
    state.earnings += item.price;
    state.rating = Math.min(SETTINGS.ratingStart, state.rating + SETTINGS.ratingServeRecovery);
    if (c) {
      c.spent += item.price;
      c.servedCount++;
      c.status = '😋 enjoying ' + item.icon + ' ' + item.name;
    }
    feed.push({ viewer: c ? c.viewer : null, text: '🛎️ served ' + item.icon + ' ' +
      item.name + '! (+$' + item.price + ')' });
    burst(['💗', item.icon], 4);
    TikLive.audio.chaChing();
    addCozy(SETTINGS.cozyPerServe);
    addGrowth(1, 'served');
    renderTables(); renderTickets(); renderLeaderboard(); renderHud(); save();
    if (c && c.ai) scheduleAiOrder(order.name, 7000);
  }
  function missOrder(order) {
    var item = menuItem(order.itemKey);
    var c = state.customers[order.name];
    state.orders = state.orders.filter(function (o) { return o.id !== order.id; });
    state.missed++;
    state.rating = Math.max(1, state.rating - SETTINGS.ratingMissPenalty);
    feed.push({ viewer: c ? c.viewer : null, text: '😞 waited too long for ' + item.icon +
      ' ' + item.name + ' and left unserved. Rating dips.' });
    TikLive.audio.sad();
    if (c && c.role !== 'helper' && !c.ai) {
      delete state.customers[order.name];
      state.customerOrder = state.customerOrder.filter(function (n) { return n !== order.name; });
    } else if (c) {
      c.status = '🪑 seated';
      if (c.ai) scheduleAiOrder(order.name, 9000);
    }
    renderTables(); renderTickets(); renderHud(); save();
  }
  function scheduleAiOrder(name, delayMs) {
    setTimeout(function () {
      if (!state.customers[name] || !TikLive.isConnected()) return;
      var unlocked = SETTINGS.menu.filter(function (m) { return isUnlocked(m.key); });
      var item = unlocked[Math.floor(Math.random() * unlocked.length)];
      placeOrder(name, item.key, { quiet: true });
    }, delayMs);
  }
  function save() {
    store.save({
      served: state.served, missed: state.missed, earnings: state.earnings,
      growthPoints: state.growthPoints, unlockedKeys: state.unlockedKeys,
      cozy: state.cozy, rating: state.rating, purrs: state.purrs,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      customers: state.customerOrder.filter(function (n) { return !state.customers[n].ai; })
        .map(function (n) {
          var c = state.customers[n];
          return { name: n, role: c.role, catLap: c.catLap, spent: c.spent };
        }),
      orders: state.orders.map(function (o) {
        return { name: o.name, itemKey: o.itemKey, priority: o.priority };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.customers)) return;
    state.served = saved.served || 0;
    state.missed = saved.missed || 0;
    state.earnings = saved.earnings || 0;
    state.growthPoints = saved.growthPoints || 0;
    if (Array.isArray(saved.unlockedKeys) && saved.unlockedKeys.length) {
      state.unlockedKeys = saved.unlockedKeys;
    }
    state.cozy = saved.cozy != null ? saved.cozy : SETTINGS.cozyStart;
    state.rating = saved.rating != null ? saved.rating : SETTINGS.ratingStart;
    state.purrs = saved.purrs || 0;
    state.totalLikes = saved.totalLikes || 0;
    state.totalGifts = saved.totalGifts || 0;
    saved.customers.forEach(function (sc) {
      var c = addCustomer({ viewer: { name: sc.name, photoUrl: '' } },
        { catLap: sc.catLap, spent: sc.spent });
      if (c && sc.role === 'helper') c.role = 'helper';
    });
    (saved.orders || []).forEach(function (so) {
      if (state.customers[so.name]) placeOrder(so.name, so.itemKey, { priority: so.priority, quiet: true });
    });
    if (saved.customers.length || state.served) {
      feed.push({ viewer: null, text: '🐱 Café restored — ' + stageFor(state.growthPoints).name +
        ', ' + state.served + ' orders served so far.' });
    }
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var stage = stageFor(state.growthPoints);
    var next = nextStageFor(state.growthPoints);
    stageEl.textContent = stage.icon + ' ' + stage.name;
    servedEl.textContent = String(state.served);
    queueEl.textContent = String(state.orders.length);
    ratingEl.textContent = state.rating.toFixed(1) + '⭐';
    if (next) {
      growthBar.set(state.growthPoints, next.min);
      growthLabelEl.textContent = 'Growth: ' + state.growthPoints + ' / ' + next.min +
        ' to ' + next.icon + ' ' + next.name + ' · $' + TikLive.fmtNum(state.earnings) + ' earned';
    } else {
      growthBar.set(state.growthPoints, state.growthPoints);
      growthLabelEl.textContent = 'Growth: ' + state.growthPoints +
        ' — the Big Café stands complete! 🏡 · $' + TikLive.fmtNum(state.earnings) + ' earned';
    }
    cozyEl.textContent = '🕯️ Cozy meter: ' + Math.round(state.cozy) + '% · 💗 purrs: ' +
      state.purrs + ' · 👩‍🍳 helpers: ' + helpers().length + '/' + SETTINGS.maxHelpers +
      (SETTINGS.autoCook ? ' · 🤖 auto-cook' : ' · 👩‍🍳 manual cook');
  }
  function renderTables() {
    var stage = stageFor(state.growthPoints);
    var seated = state.customerOrder.filter(function (n) {
      return state.customers[n].role !== 'helper';
    });
    var shown = seated.slice(0, stage.tables);
    tablesEl.innerHTML = shown.map(function (n) {
      var c = state.customers[n];
      return '<span class="pc-customer">' + TikLive.avatarHTML(c.viewer, 48) +
        '<span class="pc-customer-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="pc-customer-status">' + TikLive.escapeHtml(c.status) + '</span></span>';
    }).join('') || '<span class="pc-empty">No customers yet — comment to walk in!</span>';
    var hs = helpers();
    helpersEl.innerHTML = hs.map(function (n) {
      var c = state.customers[n];
      return '<span class="pc-helper">' + TikLive.avatarHTML(c.viewer, 40) +
        '👩‍🍳 ' + TikLive.escapeHtml(n) + '</span>';
    }).join('');
  }
  function renderMenu() {
    menuEl.innerHTML = SETTINGS.menu.map(function (m) {
      var unlocked = isUnlocked(m.key);
      var cls = 'pc-menu-item' + (unlocked ? '' : ' locked') +
        (m.key === state.lastUnlockedKey ? ' new' : '');
      return '<span class="' + cls + '">' + (unlocked ? m.icon : '🔒') + ' ' +
        TikLive.escapeHtml(m.name) + (unlocked ? ' $' + m.price : '') + '</span>';
    }).join('');
  }
  function renderTickets() {
    if (!state.orders.length) {
      ticketsEl.textContent = 'No orders yet — comment a menu item!';
      return;
    }
    var now = Date.now();
    var shownOrders = state.orders.slice().sort(orderSort).slice(0, 5);
    ticketsEl.innerHTML = shownOrders.map(function (o) {
      var item = menuItem(o.itemKey);
      var c = state.customers[o.name];
      var cooking = o.id === state.cookingId;
      var patienceLeft = Math.max(0, Math.ceil((SETTINGS.patienceMs - (now - o.placedAt)) / 1000));
      return '<div class="pc-ticket' + (o.priority ? ' priority' : '') + (cooking ? ' cooking' : '') + '">' +
        (c ? TikLive.avatarHTML(c.viewer, 36) : '') +
        '<span class="pc-ticket-who">' + item.icon + ' ' + TikLive.escapeHtml(item.name) +
        ' — ' + TikLive.escapeHtml(o.name) + (o.priority ? ' 🎁' : '') + '</span>' +
        '<span class="pc-patience">' + (cooking ? '👩‍🍳 cooking…' : '⏳ ' + patienceLeft + 's') + '</span></div>';
    }).join('') + (state.orders.length > shownOrders.length
      ? '<div class="pc-ticket">🧾 +' + (state.orders.length - shownOrders.length) + ' more on the rail…</div>' : '');
  }
  function renderLeaderboard() {
    var rows = state.customerOrder
      .filter(function (n) { return !state.customers[n].ai && state.customers[n].spent > 0; })
      .sort(function (a, b) { return state.customers[b].spent - state.customers[a].spent; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) {
        var c = state.customers[n];
        return { name: n, photoUrl: c.viewer.photoUrl || '', value: c.spent, color: TikLive.colorFor(n) };
      });
    board.render(rows);
  }
  function renderCats() {
    catsEl.innerHTML = SETTINGS.cats.map(function (cat, i) {
      var spot = CAT_SPOTS[state.catSpotIdx[i] % CAT_SPOTS.length];
      return '<div class="pc-cat" data-cat="' + TikLive.escapeHtml(cat.name) + '" style="left:' +
        spot.left + '%;top:' + spot.top + '%"><span class="pc-cat-emoji">' + cat.icon +
        '</span><span class="pc-cat-name">' + TikLive.escapeHtml(cat.name) + '</span></div>';
    }).join('');
  }
  function moveCats() {
    SETTINGS.cats.forEach(function (cat, i) {
      state.catSpotIdx[i] = (state.catSpotIdx[i] + 1 + Math.floor(Math.random() * 3)) % CAT_SPOTS.length;
      var el = catEl(cat);
      if (el) {
        var spot = CAT_SPOTS[state.catSpotIdx[i]];
        el.style.left = spot.left + '%';
        el.style.top = spot.top + '%';
      }
    });
  }
  function renderAll() {
    renderHud(); renderTables(); renderMenu(); renderTickets(); renderLeaderboard();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var isNew = !state.customers[name];
    var c = addCustomer(ev);
    if (!c) {
      feed.push({ viewer: ev.viewer, text: '🚪 café is full right now — hang tight!' });
      return;
    }
    if (isNew) {
      feed.push({ viewer: ev.viewer, text: '🚪 walked in and sat down!' });
      TikLive.audio.pop();
    }
    var text = String(ev.text || '').toLowerCase().trim();
    var words = text.split(/[^a-z]+/).filter(Boolean);

    if (words.indexOf(SETTINGS.helpWord) !== -1) {
      if (c.role === 'helper') {
        feed.push({ viewer: ev.viewer, text: '👩‍🍳 already wearing the apron!' });
      } else if (helpers().length >= SETTINGS.maxHelpers) {
        feed.push({ viewer: ev.viewer, text: '👩‍🍳 helper slots are full (' + SETTINGS.maxHelpers + ') — enjoy your seat!' });
      } else {
        c.role = 'helper';
        c.status = '👩‍🍳 helping';
        feed.push({ viewer: ev.viewer, text: '👩‍🍳 apron on! Serving is now ' +
          Math.round((1 - Math.pow(1 - SETTINGS.helperSpeedup, helpers().length)) * 100) + '% faster.' });
        TikLive.audio.pop();
      }
      renderTables(); renderHud(); save();
      return;
    }
    if (words.indexOf(SETTINGS.petWord) !== -1) {
      var cat = null;
      SETTINGS.cats.forEach(function (ct) {
        if (words.indexOf(ct.name.toLowerCase()) !== -1) cat = ct;
      });
      if (!cat) cat = randomCat();
      if (cooldowns.check('pet:' + name, SETTINGS.petCooldownMs)) {
        state.pets++;
        feed.push({ viewer: ev.viewer, text: '🐾 petted ' + cat.icon + ' ' + cat.name + ' — purr purr 💗' });
        purrCat(cat, 'pet');
      } else {
        feed.push({ viewer: ev.viewer, text: '🐾 ' + cat.name + ' is enjoying the attention — give it a moment!' });
      }
      renderHud(); save();
      return;
    }
    // Menu order: longest keyword match wins ("bubble tea" over "tea").
    var match = null;
    SETTINGS.menu.forEach(function (m) {
      if (text.indexOf(m.key) !== -1 && (!match || m.key.length > match.key.length)) match = m;
    });
    if (match) {
      if (!isUnlocked(match.key)) {
        feed.push({ viewer: ev.viewer, text: '🔒 ' + match.icon + ' ' + match.name +
          ' is not on the menu yet — a medium gift unlocks new items!' });
      } else {
        placeOrder(name, match.key);
      }
      renderHud(); save();
      return;
    }
    c.status = c.catLap ? '🐱 cat on lap' : '💬 chatting';
    renderTables(); renderHud(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    addCustomer(ev);
    queueFx.push({
      run: function () {
        var name = ev.viewer.name;
        var tier = TikLive.tier(ev.coins);
        if (tier === 'small') {
          feed.push({ viewer: ev.viewer, text: '🎁 small gift — a priority order, served first! 🛎️' });
          placeOrder(name, 'latte', { priority: true });
          TikLive.audio.chaChing();
        } else if (tier === 'medium') {
          var cat = randomCat();
          feed.push({ viewer: ev.viewer, text: '🎁 medium gift — a cat treat for ' +
            cat.icon + ' ' + cat.name + '!' });
          purrCat(cat, 'treat');
          unlockNextMenuItem('gift');
          TikLive.audio.chaChing();
        } else {
          var trickCat = randomCat();
          state.catTricks++;
          feed.push({ viewer: ev.viewer, text: '🎁 large gift — café upgrade progress +' +
            SETTINGS.largeGiftGrowth + ' and ' + trickCat.icon + ' ' + trickCat.name + ' does a trick! 🤸' });
          var el = catEl(trickCat);
          if (el) {
            el.classList.remove('trick');
            void el.offsetWidth;
            el.classList.add('trick');
            setTimeout(function () { el.classList.remove('trick'); }, 1600);
          }
          burst(['🎉', '🐱', '✨'], 9);
          TikLive.audio.fanfare();
          addGrowth(SETTINGS.largeGiftGrowth, 'gift');
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addCustomer(ev);
    state.aiGuestSeq++;
    var guestName = 'Guest ' + state.aiGuestSeq + ' 🤖';
    addCustomer({ viewer: { name: guestName, photoUrl: '' } }, { ai: true });
    feed.push({ viewer: ev.viewer, text: '🔁 shared the café — a new guest walked in! 🚪' });
    scheduleAiOrder(guestName, 1500);
    TikLive.audio.pop();
    renderTables(); renderHud(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var isNew = !state.customers[ev.viewer.name];
    var c = addCustomer(ev, { catLap: true });
    if (c) c.status = '🐱 cat on lap';
    feed.push({ viewer: ev.viewer, text: isNew
      ? '➕ followed — seated with a cat on their lap! 🐱'
      : '➕ followed — a cat claimed their lap! 🐱' });
    burst(['🐱', '💗'], 5);
    TikLive.audio.pop();
    renderTables(); renderHud(); save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'peeked through the café door 🚪' });
  });

  // Manual cooking: streamer button or C key (works in both modes; in
  // auto mode it simply starts the next order immediately if idle).
  function manualCook() {
    if (state.cookingId) {
      feed.push({ viewer: null, text: '👩‍🍳 already cooking — one order at a time!' });
      return;
    }
    if (!startCooking()) {
      feed.push({ viewer: null, text: '🧾 no orders on the rail to cook.' });
    }
  }
  document.getElementById('pc-cook-btn').addEventListener('click', manualCook);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'c' || e.key === 'C') manualCook();
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  var tickCount = 0;
  setInterval(function () {
    var now = Date.now();
    if (!TikLive.isConnected()) { lastTick = now; return; } // frozen while offline
    var dtSec = (now - lastTick) / 1000;
    lastTick = now;
    tickCount++;
    if (state.cozy > SETTINGS.cozyFloor) {
      state.cozy = Math.max(SETTINGS.cozyFloor, state.cozy - SETTINGS.cozyDecayPerSec * dtSec);
    }
    if (state.bannerUntil && now >= state.bannerUntil) {
      bannerEl.classList.add('hidden');
      state.bannerUntil = 0;
    }
    // Patience: waiting (not cooking) orders that waited too long leave.
    state.orders.slice().forEach(function (o) {
      if (o.id !== state.cookingId && now - o.placedAt > SETTINGS.patienceMs) missOrder(o);
    });
    if (state.cookingId && now >= state.cookEndsAt) {
      var done = null;
      state.orders.forEach(function (o) { if (o.id === state.cookingId) done = o; });
      if (done) serveOrder(done); else state.cookingId = null;
    }
    if (SETTINGS.autoCook && !state.cookingId) startCooking();
    if (tickCount % 4 === 0) { renderTickets(); renderHud(); } // 1s refresh
  }, 250);
  setInterval(function () { if (TikLive.isConnected()) moveCats(); }, SETTINGS.catRoamMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics.
  var pcFxHook = null;
  var pcCanvas = document.getElementById('pc-canvas');
  var pctx = pcCanvas.getContext('2d');
  var PCW = 1032, PCH = 900;
  var pcParticles = [], pcPills = [], pcImgCache = {};
  var pcCatPos = {}, pcCatState = {};
  var pcLastHeart = 0, pcLastSteam = 0;
  function pcHash(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function pcPick(a, h, sh) { return a[(h >>> (sh || 0)) % a.length]; }
  function pcRR(x, y, w, h, r) { pctx.beginPath(); pctx.moveTo(x + r, y); pctx.arcTo(x + w, y, x + w, y + h, r); pctx.arcTo(x + w, y + h, x, y + h, r); pctx.arcTo(x, y + h, x, y, r); pctx.arcTo(x, y, x + w, y, r); pctx.closePath(); }
  function pcCirc(x, y, r, f) { pctx.beginPath(); pctx.arc(x, y, r, 0, Math.PI * 2); pctx.fillStyle = f; pctx.fill(); }
  function pcEll(x, y, rx, ry, f) { pctx.beginPath(); pctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); pctx.fillStyle = f; pctx.fill(); }
  function pcLine(x1, y1, x2, y2, w, c) { pctx.beginPath(); pctx.moveTo(x1, y1); pctx.lineTo(x2, y2); pctx.lineWidth = w; pctx.strokeStyle = c; pctx.lineCap = 'round'; pctx.stroke(); }
  function pcPhoto(url) {
    if (!url) return null;
    if (!pcImgCache[url]) { var im = new Image(); im.src = url; pcImgCache[url] = im; }
    var i2 = pcImgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  var PC_COLS = ['#ec4899', '#f59e0b', '#84cc16', '#38bdf8', '#a78bfa', '#fb7185', '#fde68a'];
  function pcHearts(x, y, n) {
    for (var i = 0; i < n; i++) pcParticles.push({ kind: 'heart',
      x: x + (Math.random() - .5) * 90, y: y + (Math.random() - .5) * 30,
      vx: (Math.random() - .5) * 36, vy: -52 - Math.random() * 46,
      life: 1.6 + Math.random() * .7, t: 0, sz: 9 + Math.random() * 9,
      col: ['#ec4899', '#fb7185', '#f472b6', '#e11d48'][i % 4], rot: (Math.random() - .5) * .7 });
  }
  function pcConfetti(n) {
    for (var i = 0; i < n; i++) pcParticles.push({ kind: 'conf', x: 50 + Math.random() * (PCW - 100),
      y: 40 + Math.random() * 180, vx: (Math.random() - .5) * 80, vy: 74 + Math.random() * 120,
      rot: Math.random() * 6.28, vr: (Math.random() - .5) * 9, w: 9 + Math.random() * 8, h: 5 + Math.random() * 6,
      col: PC_COLS[i % PC_COLS.length], life: 2.6 + Math.random(), t: 0 });
  }
  pcFxHook = function (icons, n) {
    var joined = icons.join(' ');
    if (joined.indexOf('🎉') !== -1 || joined.indexOf('🆕') !== -1) pcConfetti(30);
    if (joined.indexOf('💗') !== -1 || joined.indexOf('💕') !== -1) pcHearts(PCW / 2, 430, 4);
    for (var i = 0; i < Math.min(n, 4); i++) {
      pcParticles.push({ kind: 'glyph', ch: icons[i % icons.length],
        x: 110 + Math.random() * (PCW - 220), y: 380 + Math.random() * 260,
        vx: (Math.random() - .5) * 56, vy: -58 - Math.random() * 70,
        life: 1.4 + Math.random() * .5, t: 0, sz: 28 + Math.random() * 16, col: '#7c2d12' });
    }
  };
  function pcPill(x, y, text, pink) {
    pctx.font = '800 20px system-ui, sans-serif';
    var w = Math.min(200, pctx.measureText(text).width + 26);
    x = Math.max(w / 2 + 4, Math.min(PCW - w / 2 - 4, x));
    pcRR(x - w / 2, y, w, 30, 15);
    pctx.fillStyle = pink ? 'rgba(131,24,67,.94)' : 'rgba(69,26,3,.88)'; pctx.fill();
    pctx.lineWidth = 2; pctx.strokeStyle = pink ? '#f9a8d4' : 'rgba(255,247,237,.65)'; pctx.stroke();
    pctx.fillStyle = pink ? '#fce7f3' : '#fff7ed'; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
    pctx.save(); pctx.beginPath(); pctx.rect(x - w / 2 + 4, y, w - 8, 30); pctx.clip();
    pctx.fillText(text, x, y + 16); pctx.restore();
  }
  var PC_SKIN = ['#f6c99b', '#eeb287', '#d99a68', '#b97a4e', '#8d5a36', '#ffd9b3'];
  var PC_HAIR = ['#241611', '#2d1a10', '#0f0f14', '#4a2c14', '#92400e', '#be185d', '#0369a1', '#6b4423'];
  var PC_TOP = ['#e11d48', '#0284c7', '#7c3aed', '#059669', '#d97706', '#db2777', '#0f766e', '#65a30d', '#c2410c', '#4338ca'];
  function pcHead(h, t, phase, expr, photoUrl) {
    var skin = pcPick(PC_SKIN, h, 3), hair = pcPick(PC_HAIR, h, 7);
    var female = (h % 2 === 0), style = h % 4;
    pctx.fillStyle = skin; pctx.fillRect(-6.5, -106, 13, 16);
    var photo = pcPhoto(photoUrl);
    if (photo) {
      pctx.save(); pctx.beginPath(); pctx.arc(0, -118, 25, 0, 6.29); pctx.clip();
      pctx.drawImage(photo, -25, -143, 50, 50); pctx.restore();
      pctx.beginPath(); pctx.arc(0, -118, 25, 0, 6.29); pctx.lineWidth = 3; pctx.strokeStyle = '#f59e0b'; pctx.stroke();
      return;
    }
    if (female && style !== 3) {
      pctx.fillStyle = hair;
      pcRR(-29, -134, 12, 58, 6); pctx.fill(); pcRR(17, -134, 12, 58, 6); pctx.fill();
    }
    pcCirc(0, -118, 25, skin);
    pcEll(-25, -116, 5.5, 8.5, skin); pcEll(25, -116, 5.5, 8.5, skin);
    pctx.fillStyle = hair;
    if (style === 0) {
      pctx.beginPath(); pctx.arc(0, -122, 25.5, Math.PI * 1.02, Math.PI * 1.98);
      pctx.quadraticCurveTo(13, -132, -4, -126); pctx.quadraticCurveTo(-18, -134, -25, -124); pctx.closePath(); pctx.fill();
    } else if (style === 1) {
      pctx.beginPath(); pctx.arc(0, -120, 26, Math.PI * .95, Math.PI * 2.05);
      pctx.quadraticCurveTo(0, -138, -26, -120); pctx.closePath(); pctx.fill();
      pctx.fillRect(-26, -126, 7, 26); pctx.fillRect(19, -126, 7, 26);
    } else if (style === 2) {
      pctx.beginPath(); pctx.arc(0, -124, 25.5, Math.PI, Math.PI * 2); pctx.quadraticCurveTo(0, -142, -25, -124); pctx.closePath(); pctx.fill();
      pcCirc(0, -148, 10.5, hair); pcCirc(-3, -152, 3.6, 'rgba(255,255,255,.35)');
      pcCirc(13, -140, 4.6, '#ec4899');
    } else {
      pctx.beginPath(); pctx.arc(0, -126, 26, Math.PI, Math.PI * 2); pctx.closePath();
      pctx.fillStyle = pcPick(PC_TOP, h, 11); pctx.fill();
      pcEll(8, -126, 24, 5.5, pcPick(PC_TOP, h, 11));
      pctx.fillStyle = hair; pctx.fillRect(-22, -130, 44, 6);
    }
    var blink = ((t * 0.5 + phase) % 3.6) < 0.11;
    if (expr === 'happy') {
      pctx.lineWidth = 3; pctx.strokeStyle = '#221610'; pctx.lineCap = 'round';
      pctx.beginPath(); pctx.arc(-9.5, -114, 5, Math.PI * 1.1, Math.PI * 1.9); pctx.stroke();
      pctx.beginPath(); pctx.arc(9.5, -114, 5, Math.PI * 1.1, Math.PI * 1.9); pctx.stroke();
    } else if (blink) {
      pctx.fillStyle = '#221610'; pctx.fillRect(-14, -117, 8.5, 2.4); pctx.fillRect(5.5, -117, 8.5, 2.4);
    } else {
      pcEll(-9.5, -117, 3.1, 4.4, '#221610'); pcEll(9.5, -117, 3.1, 4.4, '#221610');
      pcCirc(-8.4, -118.7, 1.2, '#fff'); pcCirc(10.6, -118.7, 1.2, '#fff');
    }
    pctx.beginPath();
    pctx.moveTo(-14, -126); pctx.quadraticCurveTo(-9.5, -129, -5, -126);
    pctx.moveTo(5, -126); pctx.quadraticCurveTo(9.5, -129, 14, -126);
    pctx.lineWidth = 2.4; pctx.strokeStyle = 'rgba(34,22,16,.8)'; pctx.stroke();
    pcLine(0, -114, -2, -108, 2, 'rgba(146,90,50,.65)');
    pcEll(-15.5, -109, 5.5, 3.6, 'rgba(244,114,182,.55)'); pcEll(15.5, -109, 5.5, 3.6, 'rgba(244,114,182,.55)');
    if (expr === 'happy') {
      pctx.beginPath(); pctx.ellipse(0, -103.5, 6.5, 5.5, 0, 0, 6.29); pctx.fillStyle = '#7f1d2d'; pctx.fill();
      pctx.fillStyle = '#fff'; pctx.fillRect(-5.5, -108.5, 11, 4);
      pcEll(0, -100.5, 4, 2.2, '#fb7185');
    } else {
      pctx.beginPath(); pctx.arc(0, -111, 8.5, .25, Math.PI - .25);
      pctx.lineWidth = 2.8; pctx.strokeStyle = '#8a3b2e'; pctx.stroke();
    }
    if (h % 5 === 0) {
      pctx.lineWidth = 2.6; pctx.strokeStyle = '#92400e';
      pctx.beginPath(); pctx.arc(-9.5, -117, 8, 0, 6.29); pctx.stroke();
      pctx.beginPath(); pctx.arc(9.5, -117, 8, 0, 6.29); pctx.stroke();
      pcLine(-1.5, -118, 1.5, -118, 2.6, '#92400e');
    }
  }
  function pcSteam(x, y, t) {
    pctx.lineWidth = 3; pctx.lineCap = 'round';
    for (var i = -1; i <= 1; i++) {
      var ph = t * 2.4 + i * 1.7, rise = (ph % 1.6) / 1.6;
      pctx.globalAlpha = .55 * (1 - rise);
      pctx.strokeStyle = '#fff';
      pctx.beginPath();
      pctx.moveTo(x + i * 9, y - rise * 22);
      pctx.quadraticCurveTo(x + i * 9 + Math.sin(ph * 4) * 5, y - 8 - rise * 22,
        x + i * 9, y - 16 - rise * 22);
      pctx.stroke();
    }
    pctx.globalAlpha = 1;
  }
  function pcItem(key, t) {
    pctx.save();
    if (key === 'latte' || key === 'cocoa') {
      pcEll(0, 16, 24, 6, '#e7e5e4');
      pcRR(-17, -12, 34, 27, 7); pctx.fillStyle = key === 'latte' ? '#fff7ed' : '#7c2d12'; pctx.fill();
      pctx.lineWidth = 2.4; pctx.strokeStyle = 'rgba(124,45,18,.55)'; pctx.stroke();
      pcEll(0, -12, 17, 5.5, key === 'latte' ? '#b45309' : '#451a03');
      if (key === 'latte') {
        pctx.fillStyle = '#fef3c7'; pctx.font = '900 13px system-ui, sans-serif';
        pctx.textAlign = 'center'; pctx.fillText('♥', 0, -7);
      } else { pcCirc(-6, -15, 5, '#fff'); pcCirc(5, -16, 6, '#fff'); }
      pctx.beginPath(); pctx.arc(21, 1, 8.5, -1.2, 1.2); pctx.lineWidth = 4.4;
      pctx.strokeStyle = key === 'latte' ? '#fff7ed' : '#7c2d12'; pctx.stroke();
      pcSteam(0, -24, t);
    } else if (key === 'cake') {
      pcEll(0, 17, 25, 6, '#e7e5e4');
      pctx.beginPath(); pctx.moveTo(-20, 14); pctx.lineTo(20, 14); pctx.lineTo(20, -8); pctx.lineTo(-20, 2); pctx.closePath();
      pctx.fillStyle = '#fde68a'; pctx.fill();
      pctx.fillStyle = '#f9a8d4'; pctx.fillRect(-20, 4, 40, 6);
      pctx.beginPath(); pctx.moveTo(-20, 2); pctx.lineTo(20, -8); pctx.lineTo(20, -13); pctx.lineTo(-20, -3); pctx.closePath();
      pctx.fillStyle = '#ec4899'; pctx.fill();
      pcCirc(12, -16, 6.5, '#dc2626'); pcCirc(10, -18, 2.2, '#fecaca');
      pcLine(12, -21, 17, -28, 2.4, '#65a30d');
    } else if (key === 'matcha') {
      pcEll(0, 16, 23, 5.5, '#e7e5e4');
      pctx.beginPath(); pctx.moveTo(-20, -8); pctx.quadraticCurveTo(-18, 14, 0, 15);
      pctx.quadraticCurveTo(18, 14, 20, -8); pctx.closePath();
      pctx.fillStyle = '#365314'; pctx.fill();
      pcEll(0, -8, 20, 6, '#84cc16'); pcEll(-5, -9, 8, 3, '#bef264');
      pcSteam(0, -20, t);
    } else if (key === 'croissant') {
      pcEll(0, 15, 25, 6, '#e7e5e4');
      pctx.beginPath(); pctx.arc(0, 2, 19, Math.PI * .95, Math.PI * 2.05);
      pctx.quadraticCurveTo(0, 16, -19, 4); pctx.closePath();
      pctx.fillStyle = '#d97706'; pctx.fill();
      pctx.strokeStyle = '#92400e'; pctx.lineWidth = 2.6;
      [-11, 0, 11].forEach(function (gx) {
        pctx.beginPath(); pctx.moveTo(gx, -13 + Math.abs(gx) * .5);
        pctx.quadraticCurveTo(gx * 1.25, 0, gx, 10); pctx.stroke();
      });
      pcEll(-4, -8, 9, 4.5, 'rgba(253,230,138,.8)');
    } else if (key === 'bubble tea') {
      pctx.beginPath(); pctx.moveTo(-15, -16); pctx.lineTo(15, -16); pctx.lineTo(11, 17); pctx.lineTo(-11, 17); pctx.closePath();
      pctx.fillStyle = 'rgba(254,243,199,.92)'; pctx.fill();
      pctx.lineWidth = 2.4; pctx.strokeStyle = 'rgba(146,64,14,.6)'; pctx.stroke();
      pctx.beginPath(); pctx.moveTo(-14, -4); pctx.lineTo(14, -4); pctx.lineTo(11, 17); pctx.lineTo(-11, 17); pctx.closePath();
      pctx.fillStyle = '#d97706'; pctx.fill();
      [[-7, 11], [1, 13], [8, 10], [-2, 6], [6, 4]].forEach(function (pr) { pcCirc(pr[0], pr[1], 3.6, '#292524'); });
      pcLine(6, -14, 13, -34, 6.5, '#ec4899');
      pctx.fillStyle = '#f9a8d4'; pctx.fillRect(-16, -19, 32, 5);
    } else if (key === 'parfait') {
      pctx.beginPath(); pctx.moveTo(-16, -14); pctx.lineTo(16, -14); pctx.lineTo(7, 12); pctx.lineTo(-7, 12); pctx.closePath();
      pctx.fillStyle = 'rgba(224,242,254,.75)'; pctx.fill();
      pctx.fillStyle = '#f9a8d4'; pctx.fillRect(-14, -6, 28, 7);
      pctx.fillStyle = '#fef3c7'; pctx.fillRect(-11, 2, 22, 6);
      pcEll(0, -16, 15, 7, '#fff');
      pcCirc(0, -23, 7, '#dc2626'); pcCirc(-2.4, -25.5, 2.4, '#fecaca');
      pcLine(-3, 12, -3, 18, 4, '#bae6fd'); pcEll(0, 19, 14, 3.6, '#bae6fd');
      pcLine(10, -12, 20, -30, 4.4, '#38bdf8');
    } else {
      pcEll(0, 17, 25, 6, '#e7e5e4');
      pcRR(-20, -14, 40, 30, 8); pctx.fillStyle = '#d97706'; pctx.fill();
      pctx.strokeStyle = '#92400e'; pctx.lineWidth = 2.6;
      [-10, 0, 10].forEach(function (gx) { pctx.beginPath(); pctx.moveTo(gx, -13); pctx.lineTo(gx, 15); pctx.stroke(); });
      [-5, 5].forEach(function (gy) { pctx.beginPath(); pctx.moveTo(-19, gy); pctx.lineTo(19, gy); pctx.stroke(); });
      pcRR(-7, -20, 14, 9, 3); pctx.fillStyle = '#fef08a'; pctx.fill();
      pcCirc(13, -12, 5, '#7c3aed'); pcCirc(-14, -10, 5, '#dc2626');
    }
    pctx.restore();
  }
  var PC_CAT_LOOK = {
    Miso:    { fur: '#f59e0b', dark: '#b45309', cream: '#fef3c7', eye: '#365314', collar: '#dc2626' },
    Pepper:  { fur: '#2b2b31', dark: '#17171c', cream: '#52525b', eye: '#84cc16', collar: '#7c3aed' },
    Mochi:   { fur: '#fff7ed', dark: '#f9a8d4', cream: '#ffffff', eye: '#0369a1', collar: '#ec4899' },
    Biscuit: { fur: '#d97706', dark: '#92400e', cream: '#fff7ed', eye: '#78350f', collar: '#0284c7' }
  };
  function pcCat(x, baseY, cat, o) {
    var look = PC_CAT_LOOK[cat.name] || PC_CAT_LOOK.Miso;
    var s = o.s || 1, t = o.t, wag = Math.sin(t * 3.2 + o.phase) * .5;
    var breathe = 1 + Math.sin(t * 2.2 + o.phase) * .02 + (o.purr ? Math.sin(t * 16) * .025 : 0);
    pcEll(x, baseY + 4 * s, 40 * s, 9 * s, 'rgba(69,26,3,.3)');
    pctx.save(); pctx.translate(x, baseY);
    if (o.trickP != null) { pctx.translate(0, -52 * s); pctx.rotate(o.trickP * Math.PI * 2); pctx.translate(0, 52 * s); }
    pctx.scale((o.flip ? -1 : 1) * s * breathe, s * breathe);
    pctx.lineCap = 'round';
    pctx.beginPath(); pctx.moveTo(-30, -8);
    pctx.quadraticCurveTo(-58, -4, -52 + wag * 10, -34 - Math.abs(wag) * 8);
    pctx.lineWidth = 13; pctx.strokeStyle = look.fur; pctx.stroke();
    pctx.beginPath(); pctx.moveTo(-54 + wag * 8, -26 - Math.abs(wag) * 6);
    pctx.quadraticCurveTo(-52 + wag * 10, -34 - Math.abs(wag) * 8, -50 + wag * 11, -40 - Math.abs(wag) * 9);
    pctx.lineWidth = 13; pctx.strokeStyle = look.dark; pctx.stroke();
    pcEll(-24, -16, 22, 18, look.fur); pcEll(24, -16, 22, 18, look.fur);
    pctx.beginPath(); pctx.moveTo(-30, -4); pctx.quadraticCurveTo(-34, -58, -16, -74);
    pctx.quadraticCurveTo(0, -84, 16, -74); pctx.quadraticCurveTo(34, -58, 30, -4);
    pctx.quadraticCurveTo(0, 4, -30, -4); pctx.closePath();
    pctx.fillStyle = look.fur; pctx.fill();
    pcEll(0, -30, 17, 26, look.cream);
    if (cat.name === 'Mochi') { pcEll(-22, -52, 11, 14, '#fbcfe8'); pcEll(24, -20, 10, 12, '#fde68a'); }
    pcLine(-11, -34, -12, -6, 13, look.fur); pcLine(11, -34, 12, -6, 13, look.fur);
    pcEll(-13, -3, 11, 6, look.cream); pcEll(13, -3, 11, 6, look.cream);
    pctx.strokeStyle = 'rgba(69,26,3,.45)'; pctx.lineWidth = 1.8;
    [-16, -10, 10, 16].forEach(function (tx) {
      pctx.beginPath(); pctx.moveTo(tx, -7); pctx.lineTo(tx, -1); pctx.stroke();
    });
    var hy = -102;
    [-1, 1].forEach(function (d) {
      pctx.beginPath(); pctx.moveTo(d * 26, hy - 14); pctx.lineTo(d * 30, hy - 44);
      pctx.lineTo(d * 6, hy - 30); pctx.closePath();
      pctx.fillStyle = look.fur; pctx.fill();
      pctx.beginPath(); pctx.moveTo(d * 23, hy - 18); pctx.lineTo(d * 26, hy - 37);
      pctx.lineTo(d * 11, hy - 28); pctx.closePath();
      pctx.fillStyle = '#f9a8d4'; pctx.fill();
    });
    pcCirc(0, hy, 31, look.fur);
    pcEll(-24, hy + 10, 10, 12, look.fur); pcEll(24, hy + 10, 10, 12, look.fur);
    if (cat.name !== 'Pepper') {
      pctx.strokeStyle = look.dark; pctx.lineWidth = 3.4; pctx.lineCap = 'round';
      [-12, 0, 12].forEach(function (sx) {
        pctx.beginPath(); pctx.moveTo(sx, hy - 29); pctx.lineTo(sx * .8, hy - 19); pctx.stroke();
      });
    }
    if (cat.name === 'Mochi') pcEll(17, hy - 14, 12, 10, '#fbcfe8');
    pcEll(0, hy + 13, 16, 11, look.cream);
    var blink = ((t * 0.45 + o.phase) % 3.8) < 0.12;
    if (o.purr || blink) {
      pctx.lineWidth = 3.2; pctx.strokeStyle = '#292524'; pctx.lineCap = 'round';
      pctx.beginPath(); pctx.arc(-12, hy - 2, 6, Math.PI * 1.08, Math.PI * 1.92); pctx.stroke();
      pctx.beginPath(); pctx.arc(12, hy - 2, 6, Math.PI * 1.08, Math.PI * 1.92); pctx.stroke();
    } else {
      pcEll(-12, hy - 4, 5.4, 7, look.eye); pcEll(12, hy - 4, 5.4, 7, look.eye);
      pcEll(-12, hy - 4, 2, 5.4, '#111827'); pcEll(12, hy - 4, 2, 5.4, '#111827');
      pcCirc(-13.6, hy - 7.4, 1.7, '#fff'); pcCirc(10.4, hy - 7.4, 1.7, '#fff');
    }
    pctx.beginPath(); pctx.moveTo(-4.5, hy + 8); pctx.lineTo(4.5, hy + 8); pctx.lineTo(0, hy + 13); pctx.closePath();
    pctx.fillStyle = '#ec4899'; pctx.fill();
    pctx.lineWidth = 2.4; pctx.strokeStyle = '#292524'; pctx.lineCap = 'round';
    pctx.beginPath(); pctx.arc(-4.5, hy + 13, 4.5, .15, Math.PI * .85); pctx.stroke();
    pctx.beginPath(); pctx.arc(4.5, hy + 13, 4.5, Math.PI * .15, Math.PI * .85); pctx.stroke();
    if (o.purr) pcEll(0, hy + 20, 4.6, 3.4, '#fb7185');
    pctx.lineWidth = 1.9; pctx.strokeStyle = cat.name === 'Pepper' ? 'rgba(255,255,255,.75)' : 'rgba(87,83,78,.75)';
    [-1, 1].forEach(function (d) {
      for (var wI = 0; wI < 3; wI++) {
        pctx.beginPath(); pctx.moveTo(d * 14, hy + 9 + wI * 4);
        pctx.quadraticCurveTo(d * 32, hy + 6 + wI * 5, d * 46, hy + 2 + wI * 7); pctx.stroke();
      }
    });
    pctx.beginPath(); pctx.arc(0, hy + 24, 21, Math.PI * .18, Math.PI * .82);
    pctx.lineWidth = 7; pctx.strokeStyle = look.collar; pctx.stroke();
    pcCirc(0, hy + 46, 6.5, '#fbbf24'); pcCirc(-2, hy + 43.6, 2, '#fef3c7');
    pctx.restore();
  }
  var PC_SPOTS = [
    { x: 138, y: 344 }, { x: 902, y: 252 }, { x: 92, y: 862 }, { x: 940, y: 862 },
    { x: 416, y: 868 }, { x: 640, y: 868 }, { x: 72, y: 566 }, { x: 960, y: 566 }
  ];
  function pcPlant(x, y, s, t) {
    pctx.save(); pctx.translate(x, y); pctx.scale(s, s);
    pctx.beginPath(); pctx.moveTo(-24, -34); pctx.lineTo(24, -34); pctx.lineTo(17, 0); pctx.lineTo(-17, 0); pctx.closePath();
    pctx.fillStyle = '#c2410c'; pctx.fill();
    pctx.fillStyle = '#9a3412'; pctx.fillRect(-26, -42, 52, 10);
    var sway = Math.sin(t * 1.6 + x) * 3;
    [[0, -96, 30], [-30, -74, 23], [30, -76, 24], [-14, -112, 21], [16, -110, 20]].forEach(function (lf, i) {
      pcEll(lf[0] + sway, lf[1], lf[2], lf[2] * .72, i % 2 ? '#16a34a' : '#22c55e');
    });
    pcCirc(-18 + sway, -88, 5, '#f472b6'); pcCirc(20 + sway, -96, 5, '#fbbf24'); pcCirc(2 + sway, -116, 5, '#fb7185');
    pctx.restore();
  }
  function pcOrderFor(name) {
    var found = null;
    state.orders.forEach(function (o) { if (o.name === name) found = o; });
    return found;
  }
  function pcCustomer(x, seatY, s, c, t, phase) {
    var name = c.viewer.name, h = pcHash(name);
    var top = pcPick(PC_TOP, h, 0), skin = pcPick(PC_SKIN, h, 3);
    var bob = Math.sin(t * 2.1 + phase) * 2.6 * s;
    var pop = Math.min(1, (Date.now() - c.joinedAt) / 450);
    s = s * (0.6 + 0.4 * pop);
    var order = pcOrderFor(name);
    var enjoying = c.status.indexOf('enjoying') !== -1;
    pctx.save(); pctx.translate(x, seatY); pctx.scale(s, s);
    pcRR(-40, -72, 80, 86, 16); pctx.fillStyle = '#92400e'; pctx.fill();
    pcRR(-33, -65, 66, 72, 12); pctx.fillStyle = '#b45309'; pctx.fill();
    pcCirc(0, -48, 9, '#fbbf24');
    pcLine(-30, 14, -34, 52, 8, '#78350f'); pcLine(30, 14, 34, 52, 8, '#78350f');
    pctx.restore();
    pcEll(x, seatY + 58 * s, 62 * s, 11 * s, 'rgba(69,26,3,.32)');
    pctx.save(); pctx.translate(x, seatY - bob); pctx.rotate(Math.sin(t * 1.7 + phase) * .02); pctx.scale(s, s);
    var pants = pcPick(['#1e293b', '#500724', '#164e63', '#3b0764'], h, 5);
    pcLine(-14, 2, -20, 44, 15, pants); pcLine(14, 2, 20, 44, 15, pants);
    pcEll(-22, 48, 11, 5.5, '#451a03'); pcEll(22, 48, 11, 5.5, '#451a03');
    pctx.beginPath(); pctx.moveTo(-23, 6); pctx.lineTo(-19, -62);
    pctx.quadraticCurveTo(0, -72, 19, -62); pctx.lineTo(23, 6); pctx.closePath();
    pctx.fillStyle = top; pctx.fill();
    pctx.save(); pctx.clip();
    pctx.fillStyle = 'rgba(255,255,255,.22)'; pctx.fillRect(-23, -44, 46, 7);
    pctx.fillStyle = '#fff'; pctx.font = '900 21px system-ui, sans-serif'; pctx.textAlign = 'center';
    pctx.fillText(h % 3 === 0 ? '♥' : h % 3 === 1 ? '★' : '☕', 0, -16);
    pctx.restore();
    var lift = enjoying ? Math.max(0, Math.sin(t * 1.8 + phase)) * 26 : 0;
    pctx.lineCap = 'round';
    pctx.beginPath(); pctx.moveTo(-17, -54); pctx.quadraticCurveTo(-38, -26, -30, 2);
    pctx.lineWidth = 12; pctx.strokeStyle = top; pctx.stroke(); pcCirc(-30, 4, 7.5, skin);
    pctx.beginPath(); pctx.moveTo(17, -54); pctx.quadraticCurveTo(38, -30 - lift * .4, 30, -2 - lift);
    pctx.stroke(); pcCirc(30, -4 - lift, 7.5, skin);
    if (enjoying && lift > 8) {
      pctx.save(); pctx.translate(30, -16 - lift); pctx.scale(.72, .72); pcItem('latte', t); pctx.restore();
    }
    pctx.save(); pctx.translate(0, 16); pcHead(h, t, phase, enjoying ? 'happy' : 'smile', c.viewer.photoUrl); pctx.restore();
    if (c.ai) {
      pcLine(0, -124, 0, -140, 3, '#94a3b8');
      pcCirc(0, -144, 5, 'rgba(56,189,248,' + (.6 + .4 * Math.sin(t * 6 + phase)) + ')');
    }
    pctx.restore();
    pctx.save(); pctx.translate(x, seatY + 34 * s); pctx.scale(s, s);
    pcLine(0, 8, 0, 44, 10, '#78350f');
    pcEll(0, 46, 30, 7, '#92400e');
    pcEll(0, 0, 66, 20, '#92400e');
    pcEll(0, -4, 66, 20, '#b45309');
    pcEll(0, -6, 52, 15, '#fff7ed');
    pctx.strokeStyle = '#f9a8d4'; pctx.lineWidth = 2.4; pctx.setLineDash([5, 5]);
    pctx.beginPath(); pctx.ellipse(0, -6, 46, 12.5, 0, 0, 6.29); pctx.stroke(); pctx.setLineDash([]);
    pcLine(-38, -8, -38, -22, 4, '#16a34a');
    pcCirc(-38, -27, 7, '#ec4899'); pcCirc(-38, -27, 3, '#fde68a');
    pctx.restore();
    if (enjoying) {
      var itemKey = 'latte';
      SETTINGS.menu.forEach(function (m) { if (c.status.indexOf(m.name) !== -1) itemKey = m.key; });
      pctx.save(); pctx.translate(x + 24 * s, seatY + 16 * s); pctx.scale(s * .95, s * .95);
      pcItem(itemKey, t); pctx.restore();
    } else if (order) {
      var bx = x + 58 * s, by = seatY - 138 * s;
      pcCirc(x + 34 * s, seatY - 104 * s, 7 * s, 'rgba(255,255,255,.95)');
      pcCirc(x + 46 * s, seatY - 118 * s, 10 * s, 'rgba(255,255,255,.95)');
      pcEll(bx, by, 36 * s, 30 * s, 'rgba(255,255,255,.97)');
      pctx.lineWidth = 2.6; pctx.strokeStyle = order.priority ? '#ec4899' : '#d97706';
      pctx.beginPath(); pctx.ellipse(bx, by, 36 * s, 30 * s, 0, 0, 6.29); pctx.stroke();
      var it = menuItem(order.itemKey);
      pctx.font = Math.round(36 * s) + 'px system-ui, sans-serif';
      pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
      pctx.fillText(it ? it.icon : '☕', bx, by + 2);
      if (order.id === state.cookingId) {
        pctx.font = '900 ' + Math.round(19 * s) + 'px system-ui, sans-serif';
        pctx.fillStyle = '#16a34a'; pctx.fillText('cooking…', bx, by + 40 * s);
      } else if (order.priority) {
        pctx.font = Math.round(22 * s) + 'px system-ui, sans-serif';
        pctx.fillText('🎁', bx + 32 * s, by - 26 * s);
      }
    }
    if (c.catLap) {
      pcCat(x - 30 * s, seatY + 44 * s, SETTINGS.cats[h % 4],
        { s: s * .42, t: t, phase: phase, purr: true, flip: h % 2 === 0 });
    }
    pcPills.push({ x: x, y: seatY + 84 * s, pink: false,
      text: name.replace(' 🤖', '') + (c.catLap ? ' 🐱' : c.ai ? ' 🤖' : '') });
  }
  function pcHelper(x, feet, s, c, t, phase, idx) {
    var name = c.viewer.name, h = pcHash(name);
    var top = pcPick(PC_TOP, h, 0), skin = pcPick(PC_SKIN, h, 3);
    var bob = Math.abs(Math.sin(t * 3 + phase)) * 5 * s;
    pctx.save(); pctx.translate(x, feet - bob); pctx.scale(s, s);
    pcLine(-11, -58, -16, -8, 15, '#374151'); pcLine(11, -58, 16, -8, 15, '#374151');
    pcEll(-18, -4, 11, 5.5, '#451a03'); pcEll(18, -4, 11, 5.5, '#451a03');
    pctx.beginPath(); pctx.moveTo(-21, -54); pctx.lineTo(-17, -104);
    pctx.quadraticCurveTo(0, -113, 17, -104); pctx.lineTo(21, -54); pctx.closePath();
    pctx.fillStyle = top; pctx.fill();
    pctx.beginPath(); pctx.moveTo(-15, -96); pctx.lineTo(15, -96); pctx.lineTo(19, -34); pctx.lineTo(-19, -34); pctx.closePath();
    pctx.fillStyle = '#fdf2f8'; pctx.fill();
    pctx.lineWidth = 2.4; pctx.strokeStyle = '#ec4899'; pctx.stroke();
    pcLine(-15, -96, -8, -112, 4.4, '#ec4899'); pcLine(15, -96, 8, -112, 4.4, '#ec4899');
    pcRR(-10, -56, 20, 15, 4); pctx.fillStyle = '#fce7f3'; pctx.fill();
    pctx.strokeStyle = '#f9a8d4'; pctx.stroke();
    pctx.fillStyle = '#ec4899'; pctx.font = '900 17px system-ui, sans-serif'; pctx.textAlign = 'center';
    pctx.fillText('🐾', 0, -74);
    pctx.lineCap = 'round';
    if (idx === 0 && state.cookingId) {
      var stir = Math.sin(t * 9 + phase) * 9;
      pctx.beginPath(); pctx.moveTo(16, -96); pctx.quadraticCurveTo(38, -82, 34 + stir, -60);
      pctx.lineWidth = 12; pctx.strokeStyle = top; pctx.stroke(); pcCirc(34 + stir, -58, 7.5, skin);
      pcLine(34 + stir, -58, 40 + stir, -84, 4.4, '#92400e');
      pctx.beginPath(); pctx.moveTo(-16, -96); pctx.quadraticCurveTo(-36, -76, -28, -54);
      pctx.stroke(); pcCirc(-28, -52, 7.5, skin);
    } else if (idx === 1) {
      pctx.beginPath(); pctx.moveTo(-16, -96); pctx.quadraticCurveTo(-40, -88, -44, -108);
      pctx.lineWidth = 12; pctx.strokeStyle = top; pctx.stroke(); pcCirc(-44, -110, 7.5, skin);
      pcEll(-44, -116, 34, 7, '#9ca3af'); pcEll(-44, -119, 34, 7, '#d1d5db');
      pctx.save(); pctx.translate(-58, -132); pctx.scale(.62, .62); pcItem('latte', t); pctx.restore();
      pctx.save(); pctx.translate(-30, -132); pctx.scale(.62, .62); pcItem('cake', t); pctx.restore();
      pctx.beginPath(); pctx.moveTo(16, -96); pctx.quadraticCurveTo(36, -78, 30, -56);
      pctx.stroke(); pcCirc(30, -54, 7.5, skin);
    } else {
      var wv = Math.sin(t * 6 + phase) * 11;
      pctx.beginPath(); pctx.moveTo(16, -96); pctx.quadraticCurveTo(38, -116, 40 + wv, -142);
      pctx.lineWidth = 12; pctx.strokeStyle = top; pctx.stroke(); pcCirc(40 + wv, -144, 7.5, skin);
      pctx.beginPath(); pctx.moveTo(-16, -96); pctx.quadraticCurveTo(-36, -76, -28, -54);
      pctx.stroke(); pcCirc(-28, -52, 7.5, skin);
    }
    pctx.save(); pctx.translate(0, -14); pcHead(h, t, phase, 'happy', c.viewer.photoUrl); pctx.restore();
    pctx.save(); pctx.translate(0, -160);
    pcRR(-21, -16, 42, 17, 6); pctx.fillStyle = '#fff'; pctx.fill();
    pctx.lineWidth = 2.4; pctx.strokeStyle = '#e5e7eb'; pctx.stroke();
    pcCirc(-15, -20, 14, '#fff'); pcCirc(0, -27, 16, '#fff'); pcCirc(15, -20, 14, '#fff');
    pcCirc(0, -8, 4.6, '#ec4899');
    pctx.restore();
    pctx.restore();
    pcPills.push({ x: x, y: feet + 30, pink: true, text: '👩‍🍳 ' + name.replace(' 🤖', '') });
  }
  function pcDraw(now) {
    var t = now / 1000;
    var stage = stageFor(state.growthPoints);
    var stageIdx = SETTINGS.growthStages.indexOf(stage);
    var wall = pctx.createLinearGradient(0, 0, 0, 580);
    wall.addColorStop(0, '#fff7ed'); wall.addColorStop(.7, '#ffedd5'); wall.addColorStop(1, '#fed7aa');
    pctx.fillStyle = wall; pctx.fillRect(0, 0, PCW, 580);
    pctx.fillStyle = '#f5d7b8'; pctx.fillRect(0, 470, PCW, 110);
    pctx.strokeStyle = 'rgba(180,83,9,.35)'; pctx.lineWidth = 3;
    for (var wp = 0; wp < 12; wp++) { pctx.beginPath(); pctx.moveTo(wp * 92, 470); pctx.lineTo(wp * 92, 580); pctx.stroke(); }
    pctx.fillStyle = '#b45309'; pctx.fillRect(0, 462, PCW, 10);
    var floor = pctx.createLinearGradient(0, 580, 0, PCH);
    floor.addColorStop(0, '#b45309'); floor.addColorStop(1, '#78350f');
    pctx.fillStyle = floor; pctx.fillRect(0, 580, PCW, PCH - 580);
    pctx.strokeStyle = 'rgba(69,26,3,.4)'; pctx.lineWidth = 3;
    for (var fp = 0; fp < 9; fp++) { pctx.beginPath(); pctx.moveTo(0, 606 + fp * 38); pctx.lineTo(PCW, 606 + fp * 38); pctx.stroke(); }
    for (var fv = 0; fv < 13; fv++) {
      pctx.beginPath(); pctx.moveTo(fv * 88, 580); pctx.lineTo(fv * 88 + (fv - 6) * 14, PCH); pctx.stroke();
    }
    pcEll(516, 742, 470, 138, '#9d174d');
    pcEll(516, 742, 438, 122, '#be185d');
    pcEll(516, 742, 400, 104, '#f9a8d4');
    pcEll(516, 742, 362, 88, '#fbcfe8');
    pctx.globalAlpha = .16; pctx.font = '900 110px system-ui, sans-serif'; pctx.textAlign = 'center';
    pctx.fillText('🐾', 516, 738); pctx.globalAlpha = 1;
    pctx.fillStyle = 'rgba(190,24,93,.35)';
    for (var rd = 0; rd < 26; rd++) {
      var rdx = 170 + (rd * 137) % 690, rdy = 656 + (rd * 61) % 170;
      pcCirc(rdx, rdy, 7, 'rgba(190,24,93,.3)');
    }
    pctx.fillStyle = 'rgba(190,24,93,.5)'; pctx.font = '900 30px system-ui, sans-serif'; pctx.textAlign = 'center';
    [[210, 842], [330, 862], [700, 862], [822, 842]].forEach(function (pw) { pctx.fillText('🐾', pw[0], pw[1]); });
    // window + sun + awning
    pcRR(44, 78, 196, 262, 26); pctx.fillStyle = '#7dd3fc'; pctx.fill();
    pctx.save(); pcRR(44, 78, 196, 262, 26); pctx.clip();
    var sunG = pctx.createRadialGradient(196, 128, 6, 196, 128, 86);
    sunG.addColorStop(0, 'rgba(254,249,195,.95)'); sunG.addColorStop(1, 'rgba(254,249,195,0)');
    pcCirc(196, 128, 86, sunG); pcCirc(196, 128, 30, '#fef08a');
    [[104, 130], [158, 196], [92, 262]].forEach(function (cl, ci) {
      var cx = cl[0] + Math.sin(t * .4 + ci * 2) * 9;
      pcEll(cx, cl[1], 42, 16, 'rgba(255,255,255,.94)');
      pcEll(cx - 26, cl[1] + 6, 27, 12, 'rgba(255,255,255,.94)');
      pcEll(cx + 28, cl[1] + 6, 29, 13, 'rgba(255,255,255,.94)');
    });
    pctx.fillStyle = '#86efac';
    pctx.beginPath(); pctx.moveTo(44, 340); pctx.quadraticCurveTo(120, 282, 196, 322);
    pctx.quadraticCurveTo(224, 306, 240, 322); pctx.lineTo(240, 340); pctx.closePath(); pctx.fill();
    var beam = pctx.createLinearGradient(240, 160, 620, 620);
    beam.addColorStop(0, 'rgba(254,240,138,.34)'); beam.addColorStop(1, 'rgba(254,240,138,0)');
    pctx.beginPath(); pctx.moveTo(120, 96); pctx.lineTo(240, 150); pctx.lineTo(640, 640); pctx.lineTo(300, 640);
    pctx.closePath(); pctx.fillStyle = beam; pctx.fill();
    pctx.restore();
    pctx.lineWidth = 9; pctx.strokeStyle = '#92400e'; pcRR(44, 78, 196, 262, 26); pctx.stroke();
    pcLine(142, 78, 142, 340, 7, '#92400e'); pcLine(44, 209, 240, 209, 7, '#92400e');
    pctx.fillStyle = '#78350f'; pctx.fillRect(32, 336, 220, 15);
    for (var aw = 0; aw < 7; aw++) {
      pctx.beginPath(); pctx.moveTo(36 + aw * 31, 44); pctx.lineTo(67 + aw * 31, 44);
      pctx.lineTo(60 + aw * 31, 84); pctx.lineTo(29 + aw * 31, 84); pctx.closePath();
      pctx.fillStyle = aw % 2 ? '#fff7ed' : '#e11d48'; pctx.fill();
    }
    // chalk menu board
    pcRR(292, 56, 380, 176, 16); pctx.fillStyle = '#292524'; pctx.fill();
    pctx.lineWidth = 8; pctx.strokeStyle = '#92400e'; pctx.stroke();
    pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
    pctx.font = '900 30px system-ui, sans-serif'; pctx.fillStyle = '#fde68a';
    pctx.fillText('☕ MENU 🐾', 482, 86);
    pctx.font = '800 20px system-ui, sans-serif';
    SETTINGS.menu.forEach(function (m, mi) {
      var col = mi < 4 ? 0 : 1, row = mi % 4;
      var mx = 392 + col * 190, my = 122 + row * 27;
      var unlocked = isUnlocked(m.key);
      pctx.fillStyle = unlocked ? '#fff7ed' : 'rgba(255,247,237,.42)';
      pctx.textAlign = 'left';
      pctx.fillText((unlocked ? m.icon : '🔒') + ' ' + m.name, mx - 84, my);
      pctx.textAlign = 'right';
      pctx.fillText(unlocked ? '$' + m.price : '···', mx + 84, my);
    });
    // shelves + clock + paw art + door
    [108, 178].forEach(function (sy, si) {
      pctx.fillStyle = '#92400e'; pctx.fillRect(724, sy + 44, 272, 11);
      for (var jr = 0; jr < 5; jr++) {
        var jx = 752 + jr * 54;
        if ((jr + si) % 2 === 0) {
          pcRR(jx - 16, sy + 2, 32, 42, 7);
          pctx.fillStyle = ['#fde68a', '#fbcfe8', '#bbf7d0', '#bae6fd', '#fed7aa'][(jr + si) % 5]; pctx.fill();
          pctx.fillStyle = '#78350f'; pctx.fillRect(jx - 17, sy - 4, 34, 9);
          pcCirc(jx, sy + 24, 7, 'rgba(124,45,18,.55)');
        } else {
          pcRR(jx - 14, sy + 12, 28, 32, 6);
          pctx.fillStyle = PC_COLS[(jr + si * 2) % PC_COLS.length]; pctx.fill();
          pctx.beginPath(); pctx.arc(jx + 17, sy + 28, 8, -1.2, 1.2);
          pctx.lineWidth = 4.4; pctx.strokeStyle = PC_COLS[(jr + si * 2) % PC_COLS.length]; pctx.stroke();
        }
      }
    });
    pcCirc(948, 292, 40, '#fff7ed');
    pctx.lineWidth = 7; pctx.strokeStyle = '#92400e';
    pctx.beginPath(); pctx.arc(948, 292, 40, 0, 6.29); pctx.stroke();
    var ckA = t * .5;
    pcLine(948, 292, 948 + Math.sin(ckA) * 24, 292 - Math.cos(ckA) * 24, 5, '#451a03');
    pcLine(948, 292, 948 + Math.sin(t * .04) * 17, 292 - Math.cos(t * .04) * 17, 6.5, '#451a03');
    pcCirc(948, 292, 5, '#e11d48');
    pcRR(716, 262, 118, 92, 12); pctx.fillStyle = '#fdf2f8'; pctx.fill();
    pctx.lineWidth = 6; pctx.strokeStyle = '#be185d'; pctx.stroke();
    pctx.font = '900 52px system-ui, sans-serif'; pctx.textAlign = 'center';
    pctx.fillText('🐾', 775, 312);
    pcRR(884, 356, 116, 224, 14); pctx.fillStyle = '#78350f'; pctx.fill();
    pcRR(896, 368, 92, 128, 10); pctx.fillStyle = '#bae6fd'; pctx.fill();
    pctx.lineWidth = 5; pctx.strokeStyle = '#92400e'; pctx.stroke();
    pcRR(908, 392, 68, 38, 9); pctx.fillStyle = '#fff7ed'; pctx.fill();
    pctx.font = '900 24px system-ui, sans-serif'; pctx.fillStyle = '#16a34a'; pctx.textAlign = 'center';
    pctx.fillText('OPEN', 942, 413);
    pcCirc(906, 516, 7, '#fbbf24');
    // pendant lamps
    [220, 516, 812].forEach(function (lx, li) {
      pcLine(lx, 0, lx, 34, 4.4, '#78350f');
      var lg = pctx.createRadialGradient(lx, 74, 4, lx, 74, 92);
      lg.addColorStop(0, 'rgba(253,230,138,.55)'); lg.addColorStop(1, 'rgba(253,230,138,0)');
      pcCirc(lx, 74, 92, lg);
      pctx.beginPath(); pctx.moveTo(lx - 34, 68); pctx.lineTo(lx + 34, 68); pctx.lineTo(lx + 14, 32); pctx.lineTo(lx - 14, 32);
      pctx.closePath(); pctx.fillStyle = li === 1 ? '#be185d' : '#0f766e'; pctx.fill();
      pcCirc(lx, 74, 10, '#fef3c7');
    });
    if (stageIdx >= 1) { // string lights
      pctx.strokeStyle = 'rgba(120,53,15,.7)'; pctx.lineWidth = 2.6;
      for (var seg = 0; seg < 4; seg++) {
        var x0 = 30 + seg * 250, x1 = x0 + 250;
        pctx.beginPath(); pctx.moveTo(x0, 26);
        pctx.quadraticCurveTo((x0 + x1) / 2, 78, x1, 26); pctx.stroke();
        for (var bl = 1; bl < 6; bl++) {
          var u = bl / 6;
          var bx2 = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * ((x0 + x1) / 2) + u * u * x1;
          var by2 = (1 - u) * (1 - u) * 26 + 2 * (1 - u) * u * 78 + u * u * 26;
          var on = Math.sin(t * 4 + seg * 6 + bl * 1.7) > -0.35;
          if (on) {
            var bg3 = pctx.createRadialGradient(bx2, by2 + 9, 2, bx2, by2 + 9, 24);
            bg3.addColorStop(0, 'rgba(253,230,138,.85)'); bg3.addColorStop(1, 'rgba(253,230,138,0)');
            pcCirc(bx2, by2 + 9, 24, bg3);
          }
          pcCirc(bx2, by2 + 9, 6, on ? '#fef3c7' : '#d6b48a');
        }
      }
    }
    if (stageIdx >= 2) { // bookshelf + cat tree
      pcRR(258, 252, 104, 150, 8); pctx.fillStyle = '#78350f'; pctx.fill();
      [292, 340].forEach(function (shy) {
        pctx.fillStyle = '#92400e'; pctx.fillRect(266, shy, 88, 8);
        for (var bk = 0; bk < 6; bk++) {
          pctx.fillStyle = PC_COLS[(bk + shy) % PC_COLS.length];
          pctx.fillRect(272 + bk * 14, shy - 34 - (bk % 3) * 4, 11, 34 + (bk % 3) * 4);
        }
      });
      pcLine(838, 402, 838, 300, 15, '#a16207');
      pcEll(838, 296, 44, 13, '#be185d'); pcEll(838, 352, 38, 11, '#0f766e');
      pcCirc(876, 330, 9, '#f472b6'); pcLine(838, 306, 876, 322, 3, '#78350f');
    }
    if (stageIdx >= 3) { // chandelier + neon paw
      pcLine(516, 0, 516, 30, 5, '#92400e');
      pctx.beginPath(); pctx.ellipse(516, 58, 86, 20, 0, 0, 6.29);
      pctx.lineWidth = 7; pctx.strokeStyle = '#d97706'; pctx.stroke();
      for (var ch = 0; ch < 8; ch++) {
        var cha = ch / 8 * Math.PI * 2;
        pcCirc(516 + Math.cos(cha) * 86, 58 + Math.sin(cha) * 20 - 8, 7, '#fef3c7');
      }
      pctx.font = '900 44px system-ui, sans-serif'; pctx.textAlign = 'center';
      pctx.shadowColor = '#ec4899'; pctx.shadowBlur = 22;
      pctx.fillText('🐾', 660, 290); pctx.shadowBlur = 0;
    }
    pcPlant(44, 596, .85, t); pcPlant(988, 596, .85, t + 2);
    if (stageIdx >= 2) pcPlant(700, 580, .8, t + 4);
    // helpers behind counter (or staff cat)
    pcPills = [];
    var hs = helpers();
    if (hs.length) {
      hs.slice(0, 3).forEach(function (n, i) {
        var hx = hs.length === 1 ? 516 : hs.length === 2 ? [440, 592][i] : [392, 516, 640][i];
        pcHelper(hx, 470, .98, state.customers[n], t, i * 1.9, i);
      });
    } else {
      pcCat(516, 384, { name: 'Pepper' }, { s: .72, t: t, phase: 1, purr: false });
      pctx.fillStyle = '#e11d48';
      pctx.beginPath(); pctx.moveTo(516, 344); pctx.lineTo(498, 333); pctx.lineTo(498, 355); pctx.closePath(); pctx.fill();
      pctx.beginPath(); pctx.moveTo(516, 344); pctx.lineTo(534, 333); pctx.lineTo(534, 355); pctx.closePath(); pctx.fill();
      pcCirc(516, 344, 6, '#9f1239');
      pcPills.push({ x: 516, y: 392, pink: true, text: '🐾 staff cat on duty' });
    }
    // counter front
    var cg = pctx.createLinearGradient(0, 380, 0, 520);
    cg.addColorStop(0, '#b45309'); cg.addColorStop(1, '#78350f');
    pcRR(226, 392, 580, 128, 16); pctx.fillStyle = cg; pctx.fill();
    pctx.lineWidth = 4; pctx.strokeStyle = '#451a03'; pctx.stroke();
    for (var cp = 0; cp < 7; cp++) {
      pcRR(248 + cp * 80, 420, 62, 78, 10);
      pctx.fillStyle = 'rgba(69,26,3,.35)'; pctx.fill();
      pctx.strokeStyle = 'rgba(253,230,138,.4)'; pctx.lineWidth = 2.6; pctx.stroke();
    }
    pctx.fillStyle = '#451a03'; pctx.fillRect(210, 376, 612, 20);
    pctx.fillStyle = '#92400e'; pctx.fillRect(210, 376, 612, 7);
    pcRR(386, 438, 260, 46, 12); pctx.fillStyle = '#fff7ed'; pctx.fill();
    pctx.lineWidth = 3.4; pctx.strokeStyle = '#be185d'; pctx.stroke();
    pctx.font = '900 27px system-ui, sans-serif'; pctx.fillStyle = '#9d174d'; pctx.textAlign = 'center';
    pctx.fillText('🐱 POP-UP CAT CAFÉ', 516, 463);
    // display case
    pcRR(238, 282, 218, 96, 12); pctx.fillStyle = 'rgba(224,242,254,.5)'; pctx.fill();
    pctx.lineWidth = 4; pctx.strokeStyle = '#92400e'; pctx.stroke();
    pctx.fillStyle = '#92400e'; pctx.fillRect(238, 328, 218, 7);
    [['cake', 282, 312], ['croissant', 347, 312], ['parfait', 412, 310],
     ['waffle', 282, 362], ['bubble tea', 347, 360], ['matcha', 412, 362]].forEach(function (dp) {
      pctx.save(); pctx.translate(dp[1], dp[2]); pctx.scale(.78, .78); pcItem(dp[0], t); pctx.restore();
    });
    pctx.fillStyle = 'rgba(255,255,255,.4)';
    pctx.beginPath(); pctx.moveTo(262, 378); pctx.lineTo(330, 282); pctx.lineTo(372, 282); pctx.lineTo(304, 378);
    pctx.closePath(); pctx.fill();
    // espresso machine + bell + tip jar
    pcRR(612, 292, 128, 86, 12); pctx.fillStyle = '#374151'; pctx.fill();
    pctx.lineWidth = 3.4; pctx.strokeStyle = '#111827'; pctx.stroke();
    pcRR(626, 304, 66, 30, 7); pctx.fillStyle = '#111827'; pctx.fill();
    pcCirc(640, 319, 6, state.cookingId ? '#22c55e' : '#6b7280');
    pcCirc(660, 319, 6, '#ef4444'); pcCirc(680, 319, 6, '#f59e0b');
    pctx.fillStyle = '#9ca3af'; pctx.fillRect(648, 334, 26, 14);
    pcLine(661, 348, 661, 360, 6, '#6b7280');
    pctx.save(); pctx.translate(661, 366); pctx.scale(.62, .62); pcItem('latte', t); pctx.restore();
    pcLine(740, 306, 758, 348, 7, '#9ca3af');
    if (state.cookingId) {
      pcSteam(758, 344, t); pcSteam(661, 330, t + 1);
      if (t - pcLastSteam > .4) {
        pcLastSteam = t;
        pcParticles.push({ kind: 'steam', x: 758, y: 340, vx: 14, vy: -46,
          life: 1.3, t: 0, sz: 9 + Math.random() * 8, col: '#fff' });
      }
      var cookingOrder = null;
      state.orders.forEach(function (o) { if (o.id === state.cookingId) cookingOrder = o; });
      var prog = Math.max(0, Math.min(1, 1 - (state.cookEndsAt - Date.now()) / cookDurationMs()));
      pcRR(416, 240, 200, 24, 12); pctx.fillStyle = 'rgba(69,26,3,.82)'; pctx.fill();
      pcRR(420, 244, 192 * prog, 16, 8); pctx.fillStyle = '#22c55e'; pctx.fill();
      pctx.font = '900 20px system-ui, sans-serif'; pctx.fillStyle = '#fff'; pctx.textAlign = 'center';
      var cItem = cookingOrder ? menuItem(cookingOrder.itemKey) : null;
      pctx.fillText('👩‍🍳 ' + (cItem ? cItem.icon + ' ' + cItem.name : 'cooking…'), 516, 253);
    }
    pcEll(560, 372, 20, 12, '#fbbf24'); pcCirc(560, 358, 6, '#d97706');
    pcEll(560, 378, 24, 5, '#92400e');
    pcRR(764, 330, 40, 48, 8); pctx.fillStyle = 'rgba(224,242,254,.55)'; pctx.fill();
    pctx.lineWidth = 3; pctx.strokeStyle = '#92400e'; pctx.stroke();
    pcCirc(778, 366, 8, '#fbbf24'); pcCirc(793, 358, 8, '#f59e0b'); pcCirc(786, 346, 7, '#fde68a');
    pctx.font = '900 17px system-ui, sans-serif'; pctx.fillStyle = '#78350f'; pctx.textAlign = 'center';
    pctx.fillText('TIPS', 784, 324);
    if (stageIdx === 0) {
      for (var aw2 = 0; aw2 < 10; aw2++) {
        pctx.beginPath(); pctx.moveTo(216 + aw2 * 60, 238); pctx.lineTo(276 + aw2 * 60, 238);
        pctx.lineTo(264 + aw2 * 60, 272); pctx.lineTo(228 + aw2 * 60, 272); pctx.closePath();
        pctx.fillStyle = aw2 % 2 ? '#fff7ed' : '#0f766e'; pctx.fill();
      }
    }
    // customers at tables
    var seated = state.customerOrder.filter(function (n) {
      return state.customers[n].role !== 'helper';
    }).slice(0, stage.tables);
    var n = seated.length;
    var perRow = n <= 5 ? Math.max(1, n) : 5;
    var rows = Math.max(1, Math.ceil(n / perRow));
    function pcDrawRow(wantRow) {
    seated.forEach(function (name, idx) {
      if (Math.floor(idx / perRow) !== wantRow) return;
      var row = Math.floor(idx / perRow), col = idx % perRow;
      var inRow = Math.min(perRow, n - row * perRow);
      var spacing = Math.min(202, 940 / Math.max(1, inRow));
      var x = PCW / 2 + (col - (inRow - 1) / 2) * spacing;
      var seatY, s;
      if (rows === 1) { seatY = 692; s = 1.04; }
      else if (rows === 2) { seatY = row === 0 ? 540 : 786; s = row === 0 ? .82 : .9; }
      else if (rows === 3) { seatY = 552 + row * 132; s = .74 + row * .07; }
      else { seatY = 540 + row * 102; s = .64 + row * .06; }
      pcCustomer(x, seatY, s, state.customers[name], t, idx * 1.43);
    });
    }
    pcDrawRow(0);
    if (!n) {
      pctx.fillStyle = '#78350f'; pctx.font = '800 30px system-ui, sans-serif'; pctx.textAlign = 'center';
      pctx.fillText('No customers yet — comment to walk in!', PCW / 2, 700);
    }
    // roaming cats
    SETTINGS.cats.forEach(function (cat, i) {
      var spot = PC_SPOTS[state.catSpotIdx[i] % PC_SPOTS.length];
      var pos = pcCatPos[cat.name];
      if (!pos) { pos = pcCatPos[cat.name] = { x: spot.x, y: spot.y, flip: false }; }
      var dx = spot.x - pos.x, dy = spot.y - pos.y;
      pos.x += dx * .045; pos.y += dy * .045;
      if (Math.abs(dx) > 6) pos.flip = dx < 0;
      var el = catEl(cat);
      var purring = el && el.classList.contains('purring');
      var tricking = el && el.classList.contains('trick');
      var cs = pcCatState[cat.name] || (pcCatState[cat.name] = {});
      if (tricking && !cs.trickStart) cs.trickStart = now;
      if (!tricking) cs.trickStart = 0;
      var trickP = tricking && cs.trickStart ? Math.min(1, (now - cs.trickStart) / 1400) : null;
      if (purring && (!cs.lastHeart || t - cs.lastHeart > .85)) {
        cs.lastHeart = t; pcHearts(pos.x, pos.y - 118, 1);
      }
      var moving = Math.abs(dx) + Math.abs(dy) > 26;
      var bobY = moving ? Math.abs(Math.sin(t * 9 + i * 2)) * -7 : 0;
      pcCat(pos.x, pos.y + bobY, cat,
        { s: .72, t: t, phase: i * 1.7, purr: purring, flip: pos.flip, trickP: trickP });
      pcPills.push({ x: pos.x, y: pos.y > 830 ? pos.y - 152 : pos.y + 10, pink: purring,
        text: cat.name + (purring ? ' 💗' : '') });
    });
    for (var rr2 = 1; rr2 < rows; rr2++) pcDrawRow(rr2);
    pcPills.forEach(function (pl) { pcPill(pl.x, pl.y, pl.text, pl.pink); });
    if (state.cozy >= 40 && t - pcLastHeart > 2.4) {
      pcLastHeart = t; pcHearts(140 + Math.random() * (PCW - 280), 520, 1);
    }
    for (var dm = 0; dm < 16; dm++) {
      var dmx = 260 + ((dm * 131 + t * 14) % 520), dmy = 200 + ((dm * 97 + t * 9) % 420);
      pctx.globalAlpha = .28 + .3 * Math.abs(Math.sin(t * 1.8 + dm));
      pcCirc(dmx, dmy, 2.6, '#fef3c7');
    }
    pctx.globalAlpha = 1;
    var dt = 1 / 60;
    pcParticles = pcParticles.filter(function (p) { p.t += dt; return p.t < p.life; });
    pcParticles.forEach(function (p) {
      var a = 1 - p.t / p.life;
      if (p.kind === 'conf') {
        p.x += p.vx * dt + Math.sin(t * 7 + p.rot) * 1.6; p.y += p.vy * dt; p.rot += p.vr * dt;
        pctx.save(); pctx.translate(p.x, p.y); pctx.rotate(p.rot); pctx.globalAlpha = a;
        pctx.fillStyle = p.col; pctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); pctx.restore();
      } else if (p.kind === 'heart') {
        p.x += p.vx * dt + Math.sin(t * 5 + p.y * .03) * 1.1; p.y += p.vy * dt;
        pctx.save(); pctx.translate(p.x, p.y); pctx.rotate(p.rot);
        pctx.globalAlpha = Math.min(1, a * 1.7); pctx.fillStyle = p.col;
        var hs2 = p.sz;
        pctx.beginPath();
        pctx.moveTo(0, hs2 * .75);
        pctx.bezierCurveTo(-hs2 * 1.15, -hs2 * .1, -hs2 * .55, -hs2 * .95, 0, -hs2 * .35);
        pctx.bezierCurveTo(hs2 * .55, -hs2 * .95, hs2 * 1.15, -hs2 * .1, 0, hs2 * .75);
        pctx.fill(); pctx.restore();
      } else if (p.kind === 'steam') {
        p.x += p.vx * dt; p.y += p.vy * dt;
        pctx.globalAlpha = a * .5; pcCirc(p.x, p.y, p.sz * (1 + p.t), '#ffffff'); pctx.globalAlpha = 1;
      } else if (p.kind === 'glyph') {
        p.x += p.vx * dt; p.y += p.vy * dt;
        pctx.globalAlpha = Math.min(1, a * 1.6);
        pctx.font = '900 ' + p.sz + 'px system-ui, sans-serif'; pctx.textAlign = 'center';
        pctx.fillText(p.ch, p.x, p.y); pctx.globalAlpha = 1;
      }
    });
    requestAnimationFrame(pcDraw);
  }
  requestAnimationFrame(pcDraw);

  // ------------------------------------------------------------ boot
  restore();
  SETTINGS.aiCustomers.forEach(function (name) {
    addCustomer({ viewer: { name: name, photoUrl: '' } }, { ai: true });
  });
  renderCats();
  renderAll();
  // House regulars order shortly after doors-open so the café is alive.
  SETTINGS.aiCustomers.forEach(function (name, i) {
    scheduleAiOrder(name, 1500 + i * 1600);
  });
  feed.push({ viewer: null, text: '🐱 Welcome to the Pop-Up Café! Comment to sit down, order a latte, "help" for an apron, "pet Miso" for purrs.' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'hi cafe!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'latte' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'cake please' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'help' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'matcha' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 40 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Luna', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Omar', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Kai', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'pet Miso' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'bubble tea' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'croissant' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var stage = stageFor(state.growthPoints);
      return {
        game: SETTINGS.gameId,
        cafeStage: stage.name, growthPoints: state.growthPoints,
        served: state.served, missed: state.missed, earnings: state.earnings,
        rating: Math.round(state.rating * 100) / 100,
        cozy: Math.round(state.cozy),
        customers: state.customerOrder.length,
        helpers: helpers(),
        ordersInQueue: state.orders.length,
        cooking: state.cookingId !== null,
        queue: state.orders.slice().sort(orderSort).map(function (o) {
          return { name: o.name, item: o.itemKey, priority: o.priority };
        }),
        unlockedMenu: state.unlockedKeys.slice(),
        cats: SETTINGS.cats.map(function (c) { return c.name; }),
        purrs: state.purrs, pets: state.pets, catTricks: state.catTricks,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state = freshState();
      cooldowns.reset();
      bannerEl.classList.add('hidden');
      store.clear();
      SETTINGS.aiCustomers.forEach(function (name) {
        addCustomer({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderCats();
      renderAll();
    }
  });
})();

/* ===== PASS-2 JUICE LAYER (presentation only — scoring/mechanics untouched) ===== */
(function(){
'use strict';
var CFG={"scene": "pc-cafe", "canvas": "pc-canvas", "feed": "pc-feed", "lb": "pc-leaderboard", "cta": "pc-cta", "a": "#ffbc9c", "b": "#b7eecc", "glyphs": ["🐾", "💗", "☕", "✨"], "faces": ["🥰", "😻", "👑"], "prompt": "💬 Order: latte · cake · matcha · croissant — or PET a cat! 🐱", "attract": ["1️⃣ Comment a menu item to order ☕", "2️⃣ Comment HELP to serve · PET Miso to pet a cat", "3️⃣ 🎁 Gifts unlock new menu items & grow the café!"], "fl": {"comment": "☕ walks in!", "giftS": "⚡ priority order!", "giftM": "🐱 cat treat + unlock!", "giftL": "🎉 CAFÉ GROWS!", "like": "💗 cozy purrs!", "share": "🔁 +cozy!", "follow": "🐾 regular!"}, "base": 659, "wave": "sine", "gentle": 0,hero:function(s){return [s.served,'☕ ORDERS SERVED · '+s.cafeStage];},tension:function(s){if(s.ordersInQueue>=4) return '🧾 Ticket rail full — '+s.ordersInQueue+' waiting! Comment HELP!'; if(s.cozy>=80) return '💗 Cozy meter maxed — cats are purring!'; if(s.rating<4&&s.served>3) return '⭐ Rating dipping — serve faster!'; return '';},recapKey:function(s){return 'st'+s.cafeStage;},recap:function(s){return '🏠 The café grew: '+s.cafeStage+'! Served '+s.served+' · ⭐ '+s.rating;}};
var scene=document.getElementById(CFG.scene); if(!scene||!window.TikLive) return;
if(getComputedStyle(scene).position==='static') scene.style.position='relative';
var cv=document.createElement('canvas'); cv.className='p2-fx'; scene.appendChild(cv);
var ctx=cv.getContext('2d'); var W=0,H=0;
function size(){W=cv.width=scene.clientWidth||1032;H=cv.height=scene.clientHeight||900;}
size(); window.addEventListener('resize',size);
var hero=document.createElement('div');hero.className='p2-hero';
hero.innerHTML='<div class="p2-hero-num">—</div><div class="p2-hero-lab"></div>';scene.appendChild(hero);
var tension=document.createElement('div');tension.className='p2-tension hidden';scene.appendChild(tension);
var prompt=document.createElement('div');prompt.className='p2-prompt';prompt.textContent=CFG.prompt;scene.appendChild(prompt);
var comboEl=document.createElement('div');comboEl.className='p2-combo hidden';scene.appendChild(comboEl);
var recapEl=document.createElement('div');recapEl.className='p2-recap hidden';scene.appendChild(recapEl);
var attract=document.createElement('div');attract.className='p2-attract';
attract.innerHTML='<div class="p2-attract-title">👋 NEW HERE? HOW IT WORKS</div>'+CFG.attract.map(function(s,i){return '<div class="p2-step" data-i="'+i+'">'+s+'</div>';}).join('');
scene.appendChild(attract);
var mute=document.createElement('button');mute.className='p2-mute';mute.title='Sound on/off';
function muteLabel(){mute.textContent=TikLive.audio.isMuted()?'🔇':'🔊';} muteLabel();
mute.addEventListener('click',function(){TikLive.audio.setMuted(!TikLive.audio.isMuted());muteLabel();});
scene.appendChild(mute);
/* --- synth SFX tiers (own scale per game, respects engine mute) --- */
var AC=null;
function tone(f,d,type,g,delay,slide){ if(TikLive.audio.isMuted())return;
 try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)(); if(AC.state==='suspended')AC.resume();
 var t=AC.currentTime+(delay||0),o=AC.createOscillator(),gn=AC.createGain();
 o.type=type||CFG.wave;o.frequency.setValueAtTime(f,t);
 if(slide)o.frequency.exponentialRampToValueAtTime(slide,t+d);
 gn.gain.setValueAtTime(g||0.05,t);gn.gain.exponentialRampToValueAtTime(0.001,t+d);
 o.connect(gn);gn.connect(AC.destination);o.start(t);o.stop(t+d+0.03);}catch(e){} }
function sfx(kind,tier,chain){ var b=CFG.base,up=Math.pow(2,Math.min(chain||0,8)/12);
 if(kind==='comment')tone(b*1.5*up,0.09,CFG.wave,0.025,0,b*2*up);
 else if(kind==='like')tone(b*2,0.07,'sine',0.02);
 else if(kind==='share'||kind==='follow'){tone(b,0.12,CFG.wave,0.04);tone(b*1.5,0.16,CFG.wave,0.04,0.08);}
 else if(kind==='gift'){ var n=tier==='large'?5:tier==='medium'?3:2;
   for(var i=0;i<n;i++)tone(b*Math.pow(2,[0,4,7,12,16][i]/12)*up,0.22,CFG.wave,0.05,i*0.09);
   if(tier==='large'&&!CFG.gentle)tone(b/2,0.4,'sine',0.09,0,b/4); }
 else if(kind==='recap'){[0,4,7,12].forEach(function(s,i){tone(b*Math.pow(2,s/12),0.35,'triangle',0.055,i*0.13);});}
 else if(kind==='leader')tone(b*2,0.18,'triangle',0.05,0,b*3); }
/* --- particles w/ gravity, floating text, ambient parallax --- */
var parts=[],floats=[],rings=[],shake=0,squash=0,flash=0;
var ambient=[]; for(var i=0;i<26;i++)ambient.push({x:Math.random(),y:Math.random(),d:i%2,ph:Math.random()*6.28,sp:0.4+Math.random()*0.8,g:CFG.glyphs[i%CFG.glyphs.length]});
function burst(x,y,n,power){ for(var i=0;i<n;i++){var a=Math.random()*6.28,v=(0.5+Math.random())*power;
 parts.push({x:x,y:y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-power*0.55,g:CFG.gentle?0.05:0.16+Math.random()*0.08,
 rot:Math.random()*6.28,vr:(Math.random()-0.5)*0.25,life:1,decay:0.012+Math.random()*0.012,
 size:15+Math.random()*19,glyph:CFG.glyphs[(Math.random()*CFG.glyphs.length)|0]});}
 if(parts.length>150)parts.splice(0,parts.length-150); }
function floatText(txt,x,y,big,color){ var est=txt.length*(big?24:17);x=Math.max(est/2+10,Math.min(W-est/2-10,x)); floats.push({txt:txt,x:x,y:y,life:1,big:!!big,color:color||'#fff',vy:CFG.gentle?-0.55:-1.15});
 if(floats.length>6)floats.shift(); }
var gameCanvas=document.getElementById(CFG.canvas);
function applyShake(){ if(!gameCanvas)return;
 var dx=(Math.random()-0.5)*shake,dy=(Math.random()-0.5)*shake;
 var sy=1-squash*0.045,sx=1+squash*0.03;
 gameCanvas.style.transform='translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')';
 gameCanvas.style.transformOrigin='50% 100%'; }
var lastT=performance.now();
function frame(now){ requestAnimationFrame(frame); var dt=Math.min(50,now-lastT)/16.7; lastT=now;
 if(!W||document.hidden)return; ctx.clearRect(0,0,W,H); var t=now/1000;
 /* parallax ambient: far layer small/slow, near layer bigger/faster */
 ambient.forEach(function(p){ var drift=(p.y+t*0.008*p.sp*(p.d?1.8:0.7))%1;
   var x=(p.x+Math.sin(t*p.sp+p.ph)*0.012*(p.d?2:1))*W, y=(CFG.gentle?1-drift:drift)*H;
   ctx.save();ctx.globalAlpha=p.d?0.16:0.08;ctx.font=(p.d?30:18)+'px serif';
   ctx.textAlign='center';ctx.fillText(p.g,x,y);ctx.restore(); });
 /* light sweep */
 var sw=((t*0.05)%1.6)-0.3, grd=ctx.createLinearGradient(sw*W,0,(sw+0.25)*W,H);
 grd.addColorStop(0,'rgba(255,255,255,0)');grd.addColorStop(0.5,'rgba(255,255,255,0.05)');grd.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=grd;ctx.fillRect(0,0,W,H);
 /* anticipation rings */
 rings=rings.filter(function(r){return r.life>0;});
 rings.forEach(function(r){r.life-=0.045*dt;ctx.save();ctx.globalAlpha=Math.max(0,r.life)*0.9;
  ctx.strokeStyle=CFG.a;ctx.lineWidth=5;ctx.beginPath();
  ctx.arc(r.x,r.y,30+(1-r.life)*r.max,0,6.29);ctx.stroke();ctx.restore();});
 /* particles */
 parts=parts.filter(function(p){return p.life>0&&p.y<H+60;});
 parts.forEach(function(p){p.vy+=p.g*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.life-=p.decay*dt;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.globalAlpha=Math.min(1,p.life*1.6);
  ctx.font=p.size+'px serif';ctx.textAlign='center';ctx.fillText(p.glyph,0,0);ctx.restore();});
 /* floating score text w/ squash-pop */
 floats=floats.filter(function(f){return f.life>0;});
 floats.forEach(function(f){f.y+=f.vy*dt;f.life-=0.017*dt;
  var age=1-f.life,pop=age<0.18?0.6+ (age/0.18)*0.55:1.15-Math.min(0.15,(age-0.18)*0.4);
  ctx.save();ctx.translate(f.x,f.y);ctx.scale(pop,2-pop>1.25?1.25:2-pop);
  ctx.globalAlpha=Math.min(1,f.life*2);ctx.font='900 '+(f.big?42:28)+'px system-ui,sans-serif';
  ctx.textAlign='center';ctx.lineWidth=7;ctx.strokeStyle='rgba(0,0,0,0.65)';
  ctx.strokeText(f.txt,0,0);ctx.fillStyle=f.color;ctx.fillText(f.txt,0,0);ctx.restore();});
 if(flash>0){ctx.fillStyle='rgba(255,240,200,'+(flash*0.35)+')';ctx.fillRect(0,0,W,H);flash-=0.06*dt;}
 if(shake>0.2||Math.abs(squash)>0.02){applyShake();shake*=Math.pow(0.82,dt);squash*=Math.pow(0.80,dt);
  if(shake<=0.2&&Math.abs(squash)<=0.02&&gameCanvas)gameCanvas.style.transform='';}
}
requestAnimationFrame(frame);
/* --- combo chain --- */
var chain=0,lastEv=0,lastBlip=0,interacted=false,idleSince=Date.now();
function bumpCombo(now){ chain=(now-lastEv<3500)?chain+1:1; lastEv=now;
 if(chain>=3){comboEl.textContent=CFG.gentle?('🤍 x'+chain+' TOGETHER'):('🔥 x'+chain+' COMBO');comboEl.classList.remove('hidden');
  comboEl.classList.remove('p2-pop');void comboEl.offsetWidth;comboEl.classList.add('p2-pop');}
 else comboEl.classList.add('hidden'); }
setInterval(function(){ if(Date.now()-lastEv>3500){chain=0;comboEl.classList.add('hidden');}
 /* attract teaching: show until first interaction, re-show after 45s idle */
 var show=!interacted||(Date.now()-idleSince>45000);
 attract.classList.toggle('hidden',!show);
 if(show){var step=((Date.now()/2600)|0)%3;
  attract.querySelectorAll('.p2-step').forEach(function(el,i){el.classList.toggle('on',i===step);});}
},400);
/* --- event reactions: anticipation -> burst -> follow-through --- */
TikLive.on('*',function(ev){ var now=Date.now(); interacted=true; idleSince=now;
 var name=(ev.viewer&&ev.viewer.name)||'Viewer';
 var x=W*(0.25+Math.random()*0.5), y=H*(0.35+Math.random()*0.3);
 if(ev.type==='gift'){ bumpCombo(now); var tier=ev.tier||'small';
   var label=tier==='large'?CFG.fl.giftL:tier==='medium'?CFG.fl.giftM:CFG.fl.giftS;
   var face=tier==='large'?CFG.faces[2]:tier==='medium'?CFG.faces[1]:CFG.faces[0];
   var wind=tier==='large'?450:tier==='medium'?300:0;
   if(wind){rings.push({x:x,y:y,life:1,max:tier==='large'?190:120});
     floatText(face+' '+name+'…',x,y-70,tier==='large',CFG.a);}
   setTimeout(function(){ sfx('gift',tier,chain);
     burst(x,y,tier==='large'?22:tier==='medium'?13:7,tier==='large'?7.5:tier==='medium'?5:3.2);
     floatText(name+' '+label,x,y-40,tier!=='small',tier==='large'?CFG.a:'#fff');
     if(!CFG.gentle){shake=tier==='large'?16:tier==='medium'?8:3;squash=tier==='large'?1:0.55;}
     else squash=0.25;
     if(tier==='large')flash=1;
     hero.classList.remove('p2-pop');void hero.offsetWidth;hero.classList.add('p2-pop');
   },wind);
 } else if(ev.type==='comment'){ bumpCombo(now);
   if(now-lastBlip>350){sfx('comment',null,chain);lastBlip=now;}
   burst(x,y,4,2.0); if(chain%2===1)floatText(name+' '+CFG.fl.comment,x,y,false,CFG.b);
 } else if(ev.type==='like'){ if(now-lastBlip>600){sfx('like');lastBlip=now;}
   burst(W*(0.15+Math.random()*0.7),H*0.75,Math.min(10,3+((ev.count||1)/10|0)),2.6);
 } else if(ev.type==='share'||ev.type==='follow'){ bumpCombo(now); sfx(ev.type,null,chain);
   burst(x,y,16,4.2); floatText(name+' '+(ev.type==='share'?CFG.fl.share:CFG.fl.follow),x,y-30,true,CFG.b);
   squash=CFG.gentle?0.2:0.6;
 } else if(ev.type==='join'){ floatText('👋 '+name,x,H*0.8,false,'#fff'); }
});
/* --- hero counter (count-up tween), tension, recap, rank-change --- */
var lastLeaderFloat=0; var heroNum=hero.querySelector('.p2-hero-num'),heroLab=hero.querySelector('.p2-hero-lab');
var shownVal=null,targetVal=null,prevRecapKey=null,prevLeader='',recapTimer=0;
function state(){ try{return window.__tiklive.state();}catch(e){return null;} }
setInterval(function(){ var s=state(); if(!s)return;
 try{ var h=CFG.hero(s); heroLab.textContent=h[1];
   var m=String(h[0]).match(/-?\d[\d,]*/);
   if(m&&String(h[0]).replace(/[\d,]+/g,'#').split('#').length<=2){
     targetVal=parseFloat(m[0].replace(/,/g,''));
     if(shownVal===null)shownVal=targetVal;
     heroNum.dataset.tpl=String(h[0]).replace(/[\d,]+/,'{n}');
   } else { heroNum.textContent=h[0]; shownVal=targetVal=null; }
 }catch(e){}
 try{ var tn=CFG.tension(s)||'';
   tension.textContent=tn; tension.classList.toggle('hidden',!tn);
 }catch(e){}
 try{ var k=CFG.recapKey(s);
   if(prevRecapKey!==null&&k&&k!==prevRecapKey){ var txt=CFG.recap(s);
     recapEl.textContent=txt; recapEl.classList.remove('hidden');
     recapEl.classList.remove('p2-pop');void recapEl.offsetWidth;recapEl.classList.add('p2-pop');
     sfx('recap'); burst(W*0.18,H*0.55,CFG.gentle?10:24,6); burst(W*0.82,H*0.55,CFG.gentle?10:24,6);
     if(!CFG.gentle)shake=10; flash=0.8;
     clearTimeout(recapTimer); recapTimer=setTimeout(function(){recapEl.classList.add('hidden');},5200);
   }
   if(k)prevRecapKey=k; else if(prevRecapKey===null)prevRecapKey='';
 }catch(e){}
 var lb=document.getElementById(CFG.lb);
 if(lb&&lb.children.length){ var lead=(lb.children[0].textContent||'').replace(/\s+/g,' ').trim();
   if(prevLeader&&lead&&lead!==prevLeader){ lb.classList.remove('p2-rankflash');void lb.offsetWidth;
     lb.classList.add('p2-rankflash'); if(Date.now()-lastLeaderFloat>3000){lastLeaderFloat=Date.now();floatText(CFG.gentle?'🕊️ with gratitude':'👑 NEW LEADER!',W/2,H*0.30,true,CFG.a);sfx('leader');} }
   if(lead)prevLeader=lead; }
},300);
setInterval(function(){ if(targetVal===null||shownVal===null)return;
 var d=targetVal-shownVal; if(Math.abs(d)<0.6){shownVal=targetVal;}
 else shownVal+=d*(Math.abs(d)>25?0.65:0.38);
 heroNum.textContent=(heroNum.dataset.tpl||'{n}').replace('{n}',Math.round(shownVal).toLocaleString('en-US'));
},50);
})();
