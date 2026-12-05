/* Dog Chef — a cute dog chef grills an order for every gift and
   serves it to the viewer by name; likes make him wag. Each service
   is a timed round: stars for fast serves, results screen at the
   timer, then the next service. No fail state — late orders earn
   fewer stars, and gift orders are never dropped or cancelled. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '105-dog-chef',
    // Service structure (suggested defaults — not stated on the page).
    serviceMs: 7000,              // TEST-SHORTENED (real: 300000 = 5 min)
    introAutoStartMs: 1600,       // unattended fallback: service auto-starts
    resultsMs: 3600,              // TEST-SHORTENED (real: 15000 results)
    tickMs: 100,
    // Menu by gift tier (suggested defaults). Cook times test-scaled;
    // real-stream default is a 20 s cook timer per dish.
    menu: {
      small:  { dish: 'Burger', emoji: '🍔', cookMs: 1500 },  // real: 20000
      medium: { dish: 'Steak',  emoji: '🥩', cookMs: 2200 },  // real: 20000
      large:  { dish: 'Feast',  emoji: '🍱', cookMs: 3000 }   // real: 20000
    },
    freeDish: { dish: 'Pancakes', emoji: '🥞', cookMs: 1500 },
    treatDish: { dish: 'Treat', emoji: '🦴', cookMs: 1200 },
    // Stars: served within starWindowMs of ordering = 3 stars, late = 1.
    starWindowMs: 6000,           // TEST-SHORTENED (real: cook timer + queue)
    lateStars: 1, fastStars: 3,
    // Queue: rail shows queueCap tickets; extra orders wait and are
    // added as space frees — never dropped. Free/treat orders that
    // wait past cancelMs leave grumpy; GIFT orders never cancel
    // (paid gifts never drop), they just serve late for 1 star.
    queueCap: 6,
    cancelMs: 8000,               // TEST-SHORTENED (real: 60000)
    // Free orders.
    freeOrderEnabled: true,       // comment ORDER, one per viewer/service
    freeOrderKeyword: 'order',
    shareTreatEnabled: true,      // once per viewer per service
    followTreatEnabled: true,     // welcome treat, once per viewer/service
    // Likes: wag + happy meter. Full meter = cooking speed boost.
    likesPerWag: 50,
    happyPerWag: 34, happyMax: 100,
    happyBoostPct: 0.35,          // cook 35% faster while meter is full-ish
    happyDecayPerSec: 4,
    // Empty-room fallback: bot customers order so the kitchen keeps
    // cooking. Streamer buttons pre-empt; gifts never trigger bots.
    botCustomers: true,           // setting to disable the fallback
    botEveryMs: 4200,             // TEST-SHORTENED (real: 20000)
    botNames: ['Biscuit', 'Pepper', 'Mochi', 'Waffles', 'Pickle'],
    chaosEnabled: true,           // flour-poof showpiece on feast serves
    leaderboardRows: 4,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'intro',             // intro -> service -> results -> …
      serviceNumber: 1,
      serviceEndsAt: 0, resultsEndsAt: 0,
      introStartedAt: Date.now(),
      orders: [],                 // {id,viewer,dish,emoji,cookMs,kind,at,coins}
      cooking: null,              // {order, startedAt, doneAt}
      nextOrderId: 1,
      stars: 0, served: 0, cancelled: 0, wags: 0,
      happy: 0, likeBank: 0,
      freeUsed: {}, shareUsed: {}, followUsed: {},
      tippers: {},                // name -> coins this service
      starCustomers: {},          // name -> stars earned for them
      viewers: {},
      tables: [],                 // recently served {viewer,emoji,stars}
      bestStars: 0, servicesDone: 0, totalServedAllTime: 0, // persisted
      lastBotAt: Date.now(), botIdx: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var tippersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var starBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var happyBar = TikLive.progressBar('🐾 HAPPY METER (likes = wag + faster cooking)');
  var $ = function (id) { return document.getElementById(id); };
  $('dc-feed').appendChild(feed.root);
  $('dc-tippers').appendChild(tippersBoard.root);
  $('dc-starboard').appendChild(starBoard.root);
  $('dc-happy-bar').appendChild(happyBar.root);

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function setMoment(t) { $('dc-moment').textContent = t; }
  function setStatus(t) { $('dc-status').textContent = t; }
  function setLast(t) { $('dc-last').textContent = t; }
  function burst(emoji) {
    var fx = $('dc-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'dc-burst';
          s.textContent = [emoji, '✨', '❤️'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (10 + Math.random() * 34) + '%';
          s.style.fontSize = (40 + Math.random() * 36) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1400);
        }, i * 110);
      })(i);
    }
  }
  function wag() {
    state.wags++;
    var chef = $('dc-chef');
    chef.className = 'wagging';
    setTimeout(function () { chef.className = ''; }, 1600);
    TikLive.audio.beep(880, 90);
    setTimeout(function () { TikLive.audio.beep(1175, 110); }, 120);
  }
  function topOf(map) {
    var best = null;
    Object.keys(map).forEach(function (n) {
      if (!best || map[n] > map[best]) best = n;
    });
    return best;
  }

  // ------------------------------------------------------------ orders
  function placeOrder(viewer, spec, kind, coins) {
    var order = {
      id: state.nextOrderId++, viewer: viewer,
      dish: spec.dish, emoji: spec.emoji, cookMs: spec.cookMs,
      kind: kind, coins: coins || 0, at: now()
    };
    state.orders.push(order);
    TikLive.audio.beep(1568, 120); // ticket-print ding
    var railPos = state.orders.length + (state.cooking ? 1 : 0);
    setMoment('🧾 Ticket #' + order.id + ': ' + spec.emoji + ' ' + spec.dish +
      ' for ' + viewer.name + (railPos > SETTINGS.queueCap
        ? ' (waiting — rail full, added as space frees)' : '') + '!');
    feed.push({ viewer: viewer, text: '🧾 ' + viewer.name + ' ordered ' +
      spec.emoji + ' ' + spec.dish + '.' });
    maybeStartCooking();
    render();
    return order;
  }
  function maybeStartCooking() {
    if (state.cooking || !state.orders.length) return;
    if (state.phase !== 'service' && state.phase !== 'intro') return;
    var order = state.orders.shift();
    var speed = state.happy >= 60 ? 1 + SETTINGS.happyBoostPct : 1;
    state.cooking = {
      order: order, startedAt: now(),
      doneAt: now() + order.cookMs / speed
    };
    setStatus('🍳 Grilling ' + order.emoji + ' ' + order.dish + ' for ' +
      order.viewer.name + '…');
  }
  function serveCurrent() {
    if (!state.cooking) return;
    var order = state.cooking.order;
    state.cooking = null;
    var waited = now() - order.at;
    var stars = waited <= SETTINGS.starWindowMs
      ? SETTINGS.fastStars : SETTINGS.lateStars;
    state.stars += stars;
    state.served++;
    state.starCustomers[order.viewer.name] =
      (state.starCustomers[order.viewer.name] || 0) + stars;
    state.tables.unshift({ viewer: order.viewer, emoji: order.emoji,
      stars: stars });
    state.tables = state.tables.slice(0, 4);
    TikLive.audio.chaChing(); // service bell
    burst(order.emoji);
    if (order.kind === 'large' && SETTINGS.chaosEnabled) {
      burst('💨');
      setMoment('🎉 SHOWPIECE SERVE! ' + order.emoji + ' Feast for ' +
        order.viewer.name + ' — flour poof, slide whistle, ' +
        '⭐'.repeat(stars) + '!');
      TikLive.audio.fanfare();
    } else {
      setMoment('🔔 Served! ' + order.emoji + ' ' + order.dish + ' for ' +
        order.viewer.name + ' — ' + '⭐'.repeat(stars) +
        (stars === SETTINGS.lateStars ? ' (late, but served!)' : ''));
    }
    feed.push({ viewer: order.viewer, text: '🍽️ ' + order.viewer.name +
      ' got their ' + order.dish + ' ' + '⭐'.repeat(stars) });
    wag();
    maybeStartCooking();
    render();
  }

  // ------------------------------------------------------------ service flow
  function startService() {
    state.phase = 'service';
    state.serviceEndsAt = now() + SETTINGS.serviceMs;
    state.stars = 0; state.served = 0; state.cancelled = 0;
    state.freeUsed = {}; state.shareUsed = {}; state.followUsed = {};
    state.tippers = {}; state.starCustomers = {};
    state.lastBotAt = now();
    $('dc-ceremony').classList.add('hidden');
    $('dc-banner').textContent = '🍽️ SERVICE #' + state.serviceNumber +
      ' — gift to order, type ORDER for a free dish!';
    $('dc-banner').className = '';
    setStatus('🐶 Service #' + state.serviceNumber +
      ' is open — the dog chef is at the stove!');
    feed.push({ viewer: null, text: '🍽️ Service #' + state.serviceNumber +
      ' started.' });
    maybeStartCooking(); // queued orders carry over, never dropped
    render();
  }
  function endService() {
    state.phase = 'results';
    state.resultsEndsAt = now() + SETTINGS.resultsMs;
    state.servicesDone++;
    state.totalServedAllTime += state.served;
    if (state.stars > state.bestStars) state.bestStars = state.stars;
    $('dc-banner').textContent = '⭐ SERVICE #' + state.serviceNumber +
      ' COMPLETE — ' + state.stars + ' STARS!';
    $('dc-banner').className = 'results';
    $('dc-ceremony').classList.remove('hidden');
    $('dc-ceremony-emoji').textContent = state.stars >= 9 ? '🏆🐶⭐'
      : '⭐🐶🍽️';
    $('dc-ceremony-title').textContent = 'SERVICE COMPLETE!';
    var topTipper = topOf(state.tippers);
    $('dc-ceremony-face').innerHTML = topTipper
      ? TikLive.avatarHTML(state.viewers[topTipper] ||
          { name: topTipper }, 130)
      : '<span style="font-size:110px">🐶</span>';
    $('dc-ceremony-sub').innerHTML =
      (topTipper ? '💰 Top tipper: <b>' +
        TikLive.escapeHtml(topTipper) + '</b> (' +
        state.tippers[topTipper] + ' coins)<br>' : '') +
      '⭐ ' + state.stars + ' stars · 🍽️ ' + state.served +
      ' dishes served · 🐾 ' + state.wags + ' wags' +
      (state.cancelled ? ' · 😾 ' + state.cancelled + ' grumpy walkouts' : '') +
      '<br>🏆 Best service: ' + state.bestStars + ' stars · ' +
      state.totalServedAllTime + ' dishes all-time<br>' +
      (state.orders.length || state.cooking
        ? '🧾 ' + (state.orders.length + (state.cooking ? 1 : 0)) +
          ' orders carry into the next service…' : 'Next service soon…');
    renderStandings();
    TikLive.audio.fanfare();
    burst('⭐');
    save();
    render();
  }
  function renderStandings() {
    var rows = [];
    [['💰', topOf(state.tippers), state.tippers],
     ['⭐', topOf(state.starCustomers), state.starCustomers]].forEach(
      function (r) {
        if (!r[1]) return;
        rows.push('<div class="dc-stand"><span class="dc-stand-medal">' +
          r[0] + '</span>' + TikLive.avatarHTML(state.viewers[r[1]] ||
            { name: r[1] }, 72) +
          '<span class="dc-stand-name">' + TikLive.escapeHtml(r[1]) +
          '</span><span class="dc-stand-val">' + r[2][r[1]] +
          '</span></div>');
      });
    $('dc-ceremony-stand').innerHTML = rows.join('');
  }

  // ------------------------------------------------------------ tick
  function tick() {
    var t = now();
    if (state.phase === 'intro' &&
        t - state.introStartedAt >= SETTINGS.introAutoStartMs) startService();
    if (state.phase === 'results' && t >= state.resultsEndsAt) {
      state.serviceNumber++;
      startService();
    }
    // Happy meter decays; cooking finishes on its timer.
    state.happy = Math.max(0,
      state.happy - SETTINGS.happyDecayPerSec * (SETTINGS.tickMs / 1000));
    if (state.cooking && t >= state.cooking.doneAt &&
        state.phase === 'service') serveCurrent();
    // Free/treat orders that wait too long leave grumpy; gift orders
    // never cancel. (Prompt's 60 s cancel, applied to unpaid orders.)
    if (state.phase === 'service') {
      var kept = [];
      state.orders.forEach(function (o) {
        if (o.kind !== 'gift' && o.kind !== 'large' &&
            t - o.at > SETTINGS.cancelMs) {
          state.cancelled++;
          feed.push({ viewer: o.viewer, text: '😾 ' + o.viewer.name +
            ' left grumpy — order waited too long.' });
        } else kept.push(o);
      });
      state.orders = kept;
      // Bot customers keep an empty kitchen cooking (fallback only:
      // fires on a timer when idle, never from a gift).
      if (SETTINGS.botCustomers && !state.cooking && !state.orders.length &&
          t - state.lastBotAt >= SETTINGS.botEveryMs) {
        state.lastBotAt = t;
        var name = SETTINGS.botNames[state.botIdx % SETTINGS.botNames.length];
        state.botIdx++;
        var bot = rememberViewer({ name: name + ' (bot)', photoUrl: '' });
        placeOrder(bot, SETTINGS.menu.small, 'bot', 0);
      }
      maybeStartCooking();
      if (t >= state.serviceEndsAt) endService();
    }
    render();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(700, function (batch) {
    state.likeBank += batch;
    while (state.likeBank >= SETTINGS.likesPerWag) {
      state.likeBank -= SETTINGS.likesPerWag;
      state.happy = Math.min(SETTINGS.happyMax,
        state.happy + SETTINGS.happyPerWag);
      wag();
      burst('❤️');
      setMoment('🐾 WAG! ' + SETTINGS.likesPerWag +
        ' likes — happy meter ' + Math.round(state.happy) + '%' +
        (state.happy >= 60 ? ', cooking faster!' : ''));
    }
    render();
  });

  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var viewer = rememberViewer(ev.viewer);
    if (state.phase === 'intro') startService();
    state.tippers[viewer.name] =
      (state.tippers[viewer.name] || 0) + ev.coins;
    // One ticket per gift, cooked in gift-arrival order. During
    // results the ticket queues and carries into the next service.
    placeOrder(viewer, SETTINGS.menu[ev.tier],
      ev.tier === 'large' ? 'large' : 'gift', ev.coins);
  });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var viewer = rememberViewer(ev.viewer);
    var text = (ev.text || '').trim().toLowerCase();
    if (SETTINGS.freeOrderEnabled && text === SETTINGS.freeOrderKeyword) {
      if (state.phase === 'intro') startService();
      if (state.freeUsed[viewer.name]) {
        setLast('🥞 ' + viewer.name +
          ', your free order this service is used — a gift orders instantly!');
        render();
        return;
      }
      state.freeUsed[viewer.name] = true;
      placeOrder(viewer, SETTINGS.freeDish, 'free', 0);
    } else {
      burst('❤️');
      setLast('💬 ' + viewer.name + ': "' + ev.text +
        '" — type ORDER for a free dish!');
      render();
    }
  });

  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count;
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count);
  });

  TikLive.on('share', function (ev) {
    state.totalShares++;
    var viewer = rememberViewer(ev.viewer);
    if (!SETTINGS.shareTreatEnabled || state.shareUsed[viewer.name]) {
      setLast('🔁 ' + viewer.name + ' shared the kitchen — thank you!');
      render();
      return;
    }
    state.shareUsed[viewer.name] = true;
    if (state.phase === 'intro') startService();
    placeOrder(viewer, SETTINGS.treatDish, 'treat', 0);
  });

  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var viewer = rememberViewer(ev.viewer);
    if (!SETTINGS.followTreatEnabled || state.followUsed[viewer.name]) {
      setLast('➕ ' + viewer.name + ' followed the dog chef!');
      render();
      return;
    }
    state.followUsed[viewer.name] = true;
    if (state.phase === 'intro') startService();
    placeOrder(viewer, SETTINGS.treatDish, 'treat', 0);
  });

  TikLive.on('join', function (ev) {
    state.totalJoins++;
    var viewer = rememberViewer(ev.viewer);
    setLast('👋 ' + viewer.name +
      ' sat down — send a gift and the dog chef grills your order!');
    render();
  });

  // ------------------------------------------------------------ streamer
  $('dc-btn-serve').addEventListener('click', function () {
    if (state.phase === 'service') serveCurrent();
  });
  $('dc-btn-end').addEventListener('click', function () {
    if (state.phase === 'service') endService();
  });
  $('dc-btn-bot').addEventListener('click', function () {
    var name = SETTINGS.botNames[state.botIdx % SETTINGS.botNames.length];
    state.botIdx++;
    placeOrder(rememberViewer({ name: name + ' (bot)', photoUrl: '' }),
      SETTINGS.menu.small, 'bot', 0);
  });

  // ------------------------------------------------------------ render
  function boardRows(map) {
    return Object.keys(map).map(function (n) {
      var v = state.viewers[n] || { name: n };
      return { name: n, photoUrl: v.photoUrl, color: v.color, value: map[n] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function render() {
    var t = now();
    $('dc-timer').textContent = state.phase === 'service'
      ? Math.max(0, Math.ceil((state.serviceEndsAt - t) / 1000)) + 's'
      : state.phase === 'results' ? '⭐' : '–';
    $('dc-stars').textContent = state.stars;
    $('dc-served').textContent = state.served;
    $('dc-queue').textContent = state.orders.length +
      (state.cooking ? 1 : 0);
    happyBar.set(Math.round(state.happy), SETTINGS.happyMax);
    happyBar.setValueText(Math.round(state.happy) + '% · 🐾 ' +
      state.wags + ' wags' + (state.happy >= 60 ? ' · ⚡ fast cooking' : ''));

    // Order rail: cooking ticket first, then up to queueCap waiting.
    var rail = '';
    if (state.cooking) {
      var o = state.cooking.order;
      var pct = Math.min(100, Math.round(100 *
        (t - state.cooking.startedAt) /
        Math.max(1, state.cooking.doneAt - state.cooking.startedAt)));
      rail += '<div class="dc-ticket cooking">' +
        TikLive.avatarHTML(o.viewer, 52) +
        '<span class="dc-ticket-dish">' + o.emoji + '</span>' +
        '<span class="dc-ticket-name">' + TikLive.escapeHtml(o.viewer.name) +
        '</span><span class="dc-ticket-bar"><span style="width:' + pct +
        '%"></span></span></div>';
      $('dc-dish').textContent = o.emoji;
      $('dc-cooking').textContent = '🍳 Now grilling: ' + o.emoji + ' ' +
        o.dish + ' for ' + o.viewer.name + ' (' + pct + '%)';
    } else {
      $('dc-dish').textContent = '🔥';
      $('dc-cooking').textContent = state.phase === 'service'
        ? '🍳 Stove idle — gift to order, or type ORDER!'
        : '🍳 The stove is hot — service starting…';
    }
    state.orders.slice(0, SETTINGS.queueCap).forEach(function (o) {
      rail += '<div class="dc-ticket">' + TikLive.avatarHTML(o.viewer, 52) +
        '<span class="dc-ticket-dish">' + o.emoji + '</span>' +
        '<span class="dc-ticket-name">' + TikLive.escapeHtml(o.viewer.name) +
        '</span><span class="dc-ticket-kind">' + o.kind + '</span></div>';
    });
    if (state.orders.length > SETTINGS.queueCap) {
      rail += '<div class="dc-ticket more">+' +
        (state.orders.length - SETTINGS.queueCap) + ' waiting</div>';
    }
    $('dc-rail').innerHTML = rail ||
      '<div class="dc-rail-empty">🧾 Order rail empty — your ticket could be first!</div>';

    // Dining tables: recently served customers with their dish.
    $('dc-tables').innerHTML = state.tables.map(function (tb) {
      return '<div class="dc-table">' + TikLive.avatarHTML(tb.viewer, 56) +
        '<span class="dc-table-dish">' + tb.emoji + '</span>' +
        '<span class="dc-table-name">' +
        TikLive.escapeHtml(tb.viewer.name) + '</span>' +
        '<span class="dc-table-stars">' + '⭐'.repeat(tb.stars) +
        '</span></div>';
    }).join('') || '<div class="dc-tables-empty">🪑 Tables waiting for happy customers…</div>';

    // Top tipper badge on the chef.
    var top = topOf(state.tippers);
    $('dc-chef-badge').innerHTML = top
      ? TikLive.avatarHTML(state.viewers[top] || { name: top }, 56) : '';
    tippersBoard.render(boardRows(state.tippers));
    starBoard.render(boardRows(state.starCustomers));
  }

  // ------------------------------------------------------------ persist
  function save() {
    store.save({ bestStars: state.bestStars,
      servicesDone: state.servicesDone,
      totalServedAllTime: state.totalServedAllTime });
  }
  (function restore() {
    var saved = store.load(7 * 24 * 3600 * 1000);
    if (saved) {
      state.bestStars = saved.bestStars || 0;
      state.servicesDone = saved.servicesDone || 0;
      state.totalServedAllTime = saved.totalServedAllTime || 0;
    }
  })();
  setInterval(save, SETTINGS.saveIntervalMs);
  setInterval(tick, SETTINGS.tickMs);

  window.__tikliveDemoSequence = [
    { event: { type: 'gift', viewer: { name: 'Maya' }, coins: 10 }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava' }, text: 'ORDER' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Ava' }, count: 100 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah' }, coins: 199 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ethan' }, coins: 999 }, delayMs: 500 },
    { event: { type: 'share', viewer: { name: 'Zoe' } }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Luna' } }, delayMs: 400 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        serviceNumber: state.serviceNumber,
        stars: state.stars, served: state.served,
        cancelled: state.cancelled, wags: state.wags,
        happy: Math.round(state.happy),
        queued: state.orders.length, cooking: !!state.cooking,
        tippers: state.tippers, starCustomers: state.starCustomers,
        bestStars: state.bestStars, servicesDone: state.servicesDone,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var keep = { bestStars: state.bestStars,
        servicesDone: state.servicesDone,
        totalServedAllTime: state.totalServedAllTime };
      state = freshState();
      state.bestStars = keep.bestStars;
      state.servicesDone = keep.servicesDone;
      state.totalServedAllTime = keep.totalServedAllTime;
      $('dc-ceremony').classList.add('hidden');
      render();
    }
  });
  render();
})();
