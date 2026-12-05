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


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var dcC = $('dc-canvas'), dcX = dcC.getContext('2d');
  var DCW = 1032, DCH = 985, dcT0 = Date.now();
  var dcParts = [], dcFloats = [];
  var dcPrev = { served: 0, wags: 0, orders: 0, phase: '', gifts: 0 };
  var dcJumpT = -9, dcServeT = -9, dcShake = 0;
  function dcRR(x, y, w, h, r) { dcX.beginPath(); dcX.moveTo(x + r, y); dcX.arcTo(x + w, y, x + w, y + h, r); dcX.arcTo(x + w, y + h, x, y + h, r); dcX.arcTo(x, y + h, x, y, r); dcX.arcTo(x, y, x + w, y, r); dcX.closePath(); }
  function dcCirc(x, y, r, c) { dcX.fillStyle = c; dcX.beginPath(); dcX.arc(x, y, r, 0, 7); dcX.fill(); }
  function dcEll(x, y, rx, ry, c, rot) { dcX.fillStyle = c; dcX.beginPath(); dcX.ellipse(x, y, rx, ry, rot || 0, 0, 7); dcX.fill(); }
  function dcLine(x1, y1, x2, y2, c, w) { dcX.strokeStyle = c; dcX.lineWidth = w; dcX.lineCap = 'round'; dcX.beginPath(); dcX.moveTo(x1, y1); dcX.lineTo(x2, y2); dcX.stroke(); }
  function dcPoly(pts, c) { dcX.fillStyle = c; dcX.beginPath(); dcX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) dcX.lineTo(pts[i][0], pts[i][1]); dcX.closePath(); dcX.fill(); }
  function dcText(t, x, y, size, c, align) { dcX.font = '900 ' + size + 'px system-ui, sans-serif'; dcX.textAlign = align || 'center'; dcX.textBaseline = 'middle'; dcX.fillStyle = c; dcX.fillText(t, x, y); }
  function dcSpawn(x, y, n, colors, spread, up, size, grav, shape) {
    for (var i = 0; i < n; i++) dcParts.push({ x: x + (Math.random() - .5) * 60, y: y, vx: (Math.random() - .5) * spread, vy: -Math.random() * up - 20, life: 1, decay: .010 + Math.random() * .014, c: colors[i % colors.length], s: size * (.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - .5) * .3, shape: shape || 'rect' });
    if (dcParts.length > 520) dcParts.splice(0, dcParts.length - 520);
  }
  function dcHeart(x, y, s, c) { dcX.save(); dcX.translate(x, y); dcX.scale(s / 30, s / 30); dcX.fillStyle = c; dcX.beginPath(); dcX.moveTo(0, 12); dcX.bezierCurveTo(-26, -6, -14, -26, 0, -12); dcX.bezierCurveTo(14, -26, 26, -6, 0, 12); dcX.fill(); dcX.restore(); }
  function dcStar(x, y, s, c, rot) { dcX.save(); dcX.translate(x, y); dcX.rotate(rot || 0); dcX.fillStyle = c; dcX.beginPath(); for (var i = 0; i < 10; i++) { var r = i % 2 ? s * .45 : s, a = i * Math.PI / 5 - Math.PI / 2; dcX[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } dcX.closePath(); dcX.fill(); dcX.restore(); }
  function dcDrawParts() {
    for (var i = dcParts.length - 1; i >= 0; i--) { var p = dcParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { dcParts.splice(i, 1); continue; }
      dcX.save(); dcX.globalAlpha = Math.min(1, p.life * 1.7);
      if (p.shape === 'heart') dcHeart(p.x, p.y, p.s, p.c);
      else if (p.shape === 'star') dcStar(p.x, p.y, p.s * .7, p.c, p.rot);
      else if (p.shape === 'puff') { dcX.globalAlpha *= .34; dcCirc(p.x, p.y, p.s, p.c); }
      else { dcX.translate(p.x, p.y); dcX.rotate(p.rot); dcX.fillStyle = p.c; dcX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      dcX.restore(); }
    dcX.globalAlpha = 1;
  }
  function dcFloat(x, y, text, color, size) { dcFloats.length = 0; dcFloats.push({ x: x, y: y, text: text, color: color, size: size || 48, life: 1 }); }
  function dcDrawFloats() {
    for (var i = dcFloats.length - 1; i >= 0; i--) { var f = dcFloats[i];
      f.y -= 1.0; f.life -= .016;
      if (f.life <= 0) { dcFloats.splice(i, 1); continue; }
      dcX.save(); dcX.globalAlpha = Math.min(1, f.life * 1.8);
      dcX.font = '900 ' + f.size + 'px system-ui, sans-serif'; dcX.textAlign = 'center'; dcX.textBaseline = 'middle';
      dcX.lineWidth = 10; dcX.strokeStyle = 'rgba(67,20,7,.94)'; dcX.strokeText(f.text, f.x, f.y);
      dcX.fillStyle = f.color; dcX.fillText(f.text, f.x, f.y); dcX.restore(); }
    dcX.globalAlpha = 1;
  }
  function dcDish(emoji, x, y, s, t) {
    dcX.save(); dcX.translate(x, y); dcX.scale(s, s);
    if (emoji === '🍔') {
      dcEll(0, 16, 46, 14, '#d97706'); dcEll(0, 8, 48, 13, '#65a30d');
      dcRR(-48, -6, 96, 18, 9); dcX.fillStyle = '#7c2d12'; dcX.fill();
      dcPoly([[-44, -8], [44, -8], [30, 8], [8, -2], [-12, 9], [-30, -1]], '#fbbf24');
      dcEll(0, -18, 47, 24, '#f59e0b'); dcEll(-14, -30, 22, 10, 'rgba(255,255,255,.35)');
      [[-24, -24], [0, -32], [24, -22], [-8, -16], [16, -14]].forEach(function (p) { dcEll(p[0], p[1], 5, 3, '#fef3c7', .5); });
      dcEll(0, -2, 46, 9, '#dc2626');
    } else if (emoji === '🥩') {
      dcEll(0, 0, 54, 36, '#b91c1c', -.25); dcEll(-4, -3, 44, 27, '#dc2626', -.25);
      dcEll(8, 0, 17, 12, '#fecaca', -.25); dcEll(8, 0, 8, 6, '#fff1f2', -.25);
      dcLine(-34, -16, -16, 8, 'rgba(254,202,202,.8)', 6); dcLine(24, -20, 36, 2, 'rgba(254,202,202,.7)', 5);
      dcEll(-38, 24, 12, 7, '#65a30d', .6); dcEll(40, 22, 12, 7, '#84cc16', -.6);
    } else if (emoji === '🍱') {
      dcRR(-58, -34, 116, 72, 12); dcX.fillStyle = '#292524'; dcX.fill();
      dcRR(-50, -27, 46, 58, 8); dcX.fillStyle = '#fff7ed'; dcX.fill();
      dcRR(2, -27, 48, 27, 8); dcX.fillStyle = '#fee2e2'; dcX.fill();
      dcRR(2, 6, 48, 25, 8); dcX.fillStyle = '#dcfce7'; dcX.fill();
      [[-38, -12], [-18, -14], [-28, 4], [-40, 14], [-14, 16]].forEach(function (p) { dcCirc(p[0], p[1], 9, '#fff'); dcCirc(p[0], p[1], 4, '#f97316'); });
      dcEll(26, -13, 17, 9, '#f472b6', -.3); dcEll(26, 18, 16, 8, '#22c55e', .3);
      dcLine(30, -52, 58, -18, '#92400e', 6); dcLine(44, -54, 62, -16, '#b45309', 6);
    } else if (emoji === '🥞') {
      dcEll(0, 22, 50, 15, '#d97706'); dcEll(0, 8, 52, 16, '#f59e0b'); dcEll(0, -7, 48, 15, '#fbbf24');
      dcEll(0, -14, 34, 11, '#b45309'); dcPoly([[-30, -12], [28, -12], [18, 4], [4, -4], [-12, 6], [-22, -2]], '#92400e');
      dcRR(-13, -30, 26, 15, 4); dcX.fillStyle = '#fde68a'; dcX.fill();
      dcCirc(34, -18, 8, '#dc2626'); dcCirc(-36, -14, 7, '#7c3aed');
    } else if (emoji === '🦴') {
      dcX.rotate(-.5); dcRR(-42, -11, 84, 22, 11); dcX.fillStyle = '#fff7ed'; dcX.fill();
      [[-42, -13], [-42, 13], [42, -13], [42, 13]].forEach(function (p) { dcCirc(p[0], p[1], 15, '#fff7ed'); });
      dcEll(0, -3, 30, 6, 'rgba(217,119,6,.25)');
    } else { dcStar(0, 0, 34, '#fbbf24', t); }
    dcX.restore();
  }
  function dcDog(t, wagging) {
    var cooking = !!state.cooking;
    var jump = Math.max(0, 1 - (t - dcJumpT) / .7);
    var bob = Math.sin(t * (wagging ? 14 : 2.2)) * (wagging ? 7 : 3) - Math.sin(jump * Math.PI) * 46;
    var cx = 352, feet = 804 + bob, happy = state.happy >= 60 || wagging;
    // tail
    var wagA = Math.sin(t * (wagging ? 30 : happy ? 16 : 6)) * (wagging ? 34 : 16);
    dcX.strokeStyle = '#b45309'; dcX.lineWidth = 34; dcX.lineCap = 'round';
    dcX.beginPath(); dcX.moveTo(cx + 78, feet - 128);
    dcX.quadraticCurveTo(cx + 178, feet - 150 + wagA * .4, cx + 196 + wagA, feet - 262 + wagA * .3); dcX.stroke();
    dcCirc(cx + 196 + wagA, feet - 262 + wagA * .3, 21, '#fff7ed');
    dcEll(cx, 818, 150, 24, 'rgba(67,20,7,.28)');
    // legs + shoes
    dcLine(cx - 52, feet - 92, cx - 58, feet - 16, '#92400e', 42);
    dcLine(cx + 52, feet - 92, cx + 62, feet - 16, '#92400e', 42);
    dcEll(cx - 66, feet - 8, 44, 17, '#dc2626'); dcEll(cx + 72, feet - 8, 44, 17, '#dc2626');
    dcEll(cx - 66, feet - 15, 40, 9, '#fff'); dcEll(cx + 72, feet - 15, 40, 9, '#fff');
    // coat body
    var g = dcX.createLinearGradient(cx, feet - 360, cx, feet - 60);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#e7e5e4');
    dcPoly([[cx - 88, feet - 330], [cx + 88, feet - 330], [cx + 112, feet - 78], [cx - 112, feet - 78]], g);
    dcX.strokeStyle = 'rgba(120,53,15,.25)'; dcX.lineWidth = 4; dcX.stroke();
    // apron
    dcPoly([[cx - 64, feet - 252], [cx + 64, feet - 252], [cx + 80, feet - 84], [cx - 80, feet - 84]], '#fef3c7');
    dcLine(cx - 64, feet - 252, cx + 64, feet - 252, '#f59e0b', 8);
    dcRR(cx - 36, feet - 160, 72, 52, 10); dcX.strokeStyle = '#d97706'; dcX.lineWidth = 4; dcX.stroke();
    dcText('🐾', cx, feet - 133, 34, '#d97706');
    // buttons + collar + neckerchief
    [-300, -268].forEach(function (dy) { dcCirc(cx - 26, feet + dy, 7, '#292524'); dcCirc(cx + 26, feet + dy, 7, '#292524'); });
    dcPoly([[cx - 58, feet - 344], [cx, feet - 296], [cx + 58, feet - 344], [cx + 34, feet - 362], [cx - 34, feet - 362]], '#f5f5f4');
    dcPoly([[cx - 40, feet - 348], [cx + 40, feet - 348], [cx, feet - 282]], '#dc2626');
    dcCirc(cx, feet - 338, 15, '#b91c1c');
    // left arm holding plate
    dcLine(cx - 84, feet - 312, cx - 152, feet - 222 + Math.sin(t * 2.2) * 5, '#ffffff', 46);
    dcLine(cx - 84, feet - 312, cx - 152, feet - 222 + Math.sin(t * 2.2) * 5, 'rgba(120,53,15,.18)', 46);
    dcCirc(cx - 156, feet - 216 + Math.sin(t * 2.2) * 5, 25, '#d97706');
    dcEll(cx - 168, feet - 238 + Math.sin(t * 2.2) * 5, 62, 15, '#e7e5e4');
    dcEll(cx - 168, feet - 242 + Math.sin(t * 2.2) * 5, 50, 11, '#fff');
    if (state.tables.length) dcDish(state.tables[0].emoji, cx - 168, feet - 262 + Math.sin(t * 2.2) * 5, .62, t);
    // right arm + spatula toward stove
    var flip = cooking ? Math.sin(t * 7) : Math.sin(t * 2) * .4;
    var hx = cx + 196, hy = feet - 286 + flip * 20;
    dcLine(cx + 84, feet - 312, hx, hy, '#ffffff', 46);
    dcLine(cx + 84, feet - 312, hx, hy, 'rgba(120,53,15,.18)', 46);
    dcCirc(hx, hy, 26, '#d97706');
    dcLine(hx + 8, hy - 6, hx + 92, hy - 44 + flip * 26, '#78716c', 13);
    dcX.save(); dcX.translate(hx + 112, hy - 52 + flip * 30); dcX.rotate(-.5 + flip * .35);
    dcRR(-12, -30, 58, 60, 10); dcX.fillStyle = '#a8a29e'; dcX.fill();
    dcLine(8, -18, 8, 18, '#78716c', 6); dcLine(24, -18, 24, 18, '#78716c', 6); dcX.restore();
    // top-tipper badge
    var top = topOf(state.tippers);
    if (top) {
      dcCirc(cx + 74, feet - 292, 30, '#fbbf24'); dcCirc(cx + 74, feet - 292, 24, (state.viewers[top] || {}).color || '#7c3aed');
      dcText(top.charAt(0).toUpperCase(), cx + 74, feet - 291, 28, '#fff');
    }
    // head
    var hy2 = feet - 452 + Math.sin(t * (wagging ? 14 : 2.2)) * 3;
    var tilt = Math.sin(t * (cooking ? 3.5 : 1.6)) * .045;
    dcX.save(); dcX.translate(cx, hy2); dcX.rotate(tilt);
    // ears
    var earFlop = Math.sin(t * (wagging ? 14 : 2.2) + 1) * (wagging ? 12 : 4);
    dcEll(-112, -6 + earFlop, 44, 96, '#92400e', .28);
    dcEll(112, -6 - earFlop, 44, 96, '#92400e', -.28);
    dcEll(-112, 4 + earFlop, 26, 70, '#b45309', .28);
    dcEll(112, 4 - earFlop, 26, 70, '#b45309', -.28);
    // face
    var fg = dcX.createRadialGradient(-30, -50, 30, 0, 0, 150);
    fg.addColorStop(0, '#fde8c8'); fg.addColorStop(1, '#f2c184');
    dcEll(0, 0, 122, 112, fg);
    dcEll(58, -52, 42, 36, 'rgba(180,83,9,.55)', -.4); // eye patch
    dcEll(0, 52, 66, 48, '#fff7ed'); // muzzle
    dcEll(-74, 34, 24, 15, 'rgba(244,114,182,.5)'); dcEll(74, 34, 24, 15, 'rgba(244,114,182,.5)');
    // eyes (blink)
    var blink = (t % 3.4) < .12;
    [-46, 46].forEach(function (ex) {
      if (blink || happy && wagging) { dcX.strokeStyle = '#431407'; dcX.lineWidth = 8; dcX.lineCap = 'round'; dcX.beginPath(); dcX.arc(ex, -22, 17, .15 * Math.PI, .85 * Math.PI); dcX.stroke(); }
      else { dcEll(ex, -24, 17, 21, '#fff'); dcCirc(ex + (cooking ? 6 : 0), -20, 11, '#292524'); dcCirc(ex + 4 + (cooking ? 6 : 0), -26, 4, '#fff'); }
    });
    dcLine(-66, -58, -30, -64 - (jump > .2 ? 8 : 0), '#92400e', 9);
    dcLine(30, -64 - (jump > .2 ? 8 : 0), 66, -58, '#92400e', 9);
    // nose + mouth + tongue
    dcEll(0, 30, 24, 17, '#292524'); dcEll(-7, 24, 8, 5, 'rgba(255,255,255,.55)');
    dcLine(0, 46, 0, 58, '#92400e', 6);
    dcX.strokeStyle = '#92400e'; dcX.lineWidth = 7; dcX.lineCap = 'round';
    dcX.beginPath(); dcX.arc(-20, 56, 20, .1 * Math.PI, .75 * Math.PI); dcX.stroke();
    dcX.beginPath(); dcX.arc(20, 56, 20, .25 * Math.PI, .9 * Math.PI); dcX.stroke();
    if (happy) { dcEll(0, 82, 19, 26 + Math.sin(t * 10) * 4, '#f472b6'); dcLine(0, 64, 0, 96, '#db2777', 5); }
    // chef hat
    dcRR(-78, -148, 156, 58, 16); dcX.fillStyle = '#ffffff'; dcX.fill();
    dcX.strokeStyle = 'rgba(120,53,15,.2)'; dcX.lineWidth = 4; dcX.stroke();
    dcCirc(-58, -152, 52, '#ffffff'); dcCirc(0, -176, 62, '#ffffff'); dcCirc(58, -152, 52, '#ffffff');
    dcEll(-20, -196, 34, 16, 'rgba(231,229,228,.8)');
    [-44, 0, 44].forEach(function (lx) { dcLine(lx, -138, lx, -102, 'rgba(168,162,158,.55)', 6); });
    dcRR(-78, -104, 156, 16, 8); dcX.fillStyle = '#fde68a'; dcX.fill();
    dcX.restore();
  }
  function dcDraw(t) {
    dcX.clearRect(0, 0, DCW, DCH);
    var wagging = $('dc-chef').className.indexOf('wagging') !== -1;
    // reactions from state deltas (presentation only)
    if (state.served > dcPrev.served) {
      dcJumpT = t; dcServeT = t;
      dcSpawn(560, 430, 18, ['#fbbf24', '#f472b6', '#22c55e', '#fff'], 340, 260, 22, 260, 'star');
      dcSpawn(352, 330, 10, ['#f472b6', '#fb7185'], 200, 180, 30, -40, 'heart');
      var tb = state.tables[0];
      dcFloat(516, 250, 'SERVED! ' + (tb ? '⭐'.repeat(tb.stars) : ''), '#fde68a', 54);
    }
    if (state.wags > dcPrev.wags && state.served === dcPrev.served) dcSpawn(352, 360, 8, ['#f472b6', '#fb7185', '#fda4af'], 240, 200, 30, -30, 'heart');
    if (state.totalGifts > dcPrev.gifts) { dcSpawn(800, 300, 16, ['#fbbf24', '#f97316', '#fff'], 260, 220, 20, 240, 'rect'); dcFloat(700, 210, 'NEW ORDER! 🧾', '#fff', 44); }
    if (state.phase === 'results' && dcPrev.phase !== 'results') {
      dcSpawn(516, 300, 70, ['#fbbf24', '#f472b6', '#22c55e', '#38bdf8', '#fff'], 620, 380, 24, 300, 'rect');
      dcSpawn(516, 340, 24, ['#fde68a', '#fbbf24'], 520, 320, 30, 220, 'star');
    }
    dcPrev = { served: state.served, wags: state.wags, orders: state.orders.length, phase: state.phase, gifts: state.totalGifts };
    if (state.phase === 'results' && Math.random() < .25) dcSpawn(120 + Math.random() * 790, 180, 2, ['#fbbf24', '#f472b6', '#38bdf8'], 120, 60, 18, 200, 'rect');

    // ---- room
    var wg = dcX.createLinearGradient(0, 0, 0, 720);
    wg.addColorStop(0, '#fff6dd'); wg.addColorStop(.6, '#ffe3b3'); wg.addColorStop(1, '#fcd9a0');
    dcX.fillStyle = wg; dcX.fillRect(0, 0, DCW, 720);
    dcX.strokeStyle = 'rgba(217,119,6,.16)'; dcX.lineWidth = 3;
    for (var tx = 0; tx <= DCW; tx += 86) { dcX.beginPath(); dcX.moveTo(tx, 60); dcX.lineTo(tx, 720); dcX.stroke(); }
    for (var ty = 60; ty <= 720; ty += 86) { dcX.beginPath(); dcX.moveTo(0, ty); dcX.lineTo(DCW, ty); dcX.stroke(); }
    // floor
    var fl = dcX.createLinearGradient(0, 720, 0, DCH);
    fl.addColorStop(0, '#b45309'); fl.addColorStop(1, '#78350f');
    dcX.fillStyle = fl; dcX.fillRect(0, 720, DCW, DCH - 720);
    dcX.strokeStyle = 'rgba(67,20,7,.45)'; dcX.lineWidth = 4;
    for (var fx = -200; fx < DCW + 200; fx += 130) { dcX.beginPath(); dcX.moveTo(516 + (fx - 516) * .55, 720); dcX.lineTo(fx, DCH); dcX.stroke(); }
    [770, 830, 905].forEach(function (fy) { dcX.beginPath(); dcX.moveTo(0, fy); dcX.lineTo(DCW, fy); dcX.stroke(); });
    dcX.fillStyle = '#92400e'; dcX.fillRect(0, 706, DCW, 16);
    dcEll(430, 880, 330, 62, 'rgba(220,38,38,.32)'); dcEll(430, 880, 280, 48, 'rgba(254,243,199,.35)');
    // window with awning (left)
    dcX.save(); dcRR(48, 196, 236, 268, 26); dcX.clip();
    var sky = dcX.createLinearGradient(0, 196, 0, 464); sky.addColorStop(0, '#7dd3fc'); sky.addColorStop(1, '#fef9c3');
    dcX.fillStyle = sky; dcX.fillRect(48, 196, 236, 268);
    dcCirc(226, 252, 30, '#fde047'); dcCirc(226, 252, 42, 'rgba(253,224,71,.35)');
    dcEll(110, 258, 44, 18, '#fff'); dcEll(146, 246, 34, 15, '#fff');
    dcEll(90, 470, 150, 74, '#86efac'); dcEll(250, 478, 140, 80, '#4ade80');
    dcCirc(96, 398, 26, '#22c55e'); dcLine(96, 420, 96, 452, '#92400e', 10);
    dcX.restore();
    dcRR(48, 196, 236, 268, 26); dcX.strokeStyle = '#92400e'; dcX.lineWidth = 12; dcX.stroke();
    dcLine(166, 200, 166, 460, '#92400e', 8); dcLine(52, 330, 280, 330, '#92400e', 8);
    for (var aw = 0; aw < 6; aw++) dcPoly([[36 + aw * 44, 196], [80 + aw * 44, 196], [88 + aw * 44, 158], [28 + aw * 44, 158]], aw % 2 ? '#fff7ed' : '#dc2626');
    dcEll(166, 478, 86, 16, '#b45309');
    [[120, '#f472b6'], [166, '#fbbf24'], [212, '#fb7185']].forEach(function (p) { dcCirc(p[0], 462, 13, p[1]); dcCirc(p[0], 462, 5, '#fff'); dcEll(p[0] - 16, 472, 12, 6, '#22c55e', -.5); });
    // menu board (right top)
    dcRR(756, 168, 232, 168, 16); dcX.fillStyle = '#292524'; dcX.fill();
    dcRR(756, 168, 232, 168, 16); dcX.strokeStyle = '#b45309'; dcX.lineWidth = 8; dcX.stroke();
    dcText('★ MENU ★', 872, 198, 30, '#fde68a');
    dcText('🍔 Burger', 872, 240, 27, '#fff'); dcText('🥩 Steak', 872, 278, 27, '#fff'); dcText('🍱 Feast', 872, 316, 27, '#fff');
    // shelf with jars (center top)
    dcRR(356, 252, 330, 16, 8); dcX.fillStyle = '#92400e'; dcX.fill();
    var jars = [['#dc2626', 392], ['#f59e0b', 452], ['#65a30d', 512], ['#db2777', 572], ['#0284c7', 632]];
    jars.forEach(function (j, i) {
      var jh = 58 + (i % 3) * 14;
      dcRR(j[1] - 24, 252 - jh, 48, jh, 10); dcX.fillStyle = 'rgba(255,255,255,.55)'; dcX.fill();
      dcRR(j[1] - 20, 252 - jh + 16, 40, jh - 18, 8); dcX.fillStyle = j[0]; dcX.fill();
      dcRR(j[1] - 26, 252 - jh - 12, 52, 14, 6); dcX.fillStyle = '#78350f'; dcX.fill();
    });
    // hanging pans
    dcLine(380, 300, 700, 300, '#78716c', 7);
    [420, 520, 620].forEach(function (px, i) {
      dcLine(px, 300, px, 326, '#57534e', 6);
      dcCirc(px, 362, 36, '#44403c'); dcCirc(px, 362, 28, i === 1 ? '#b45309' : '#78716c');
      dcCirc(px - 10, 350, 8, 'rgba(255,255,255,.35)');
    });
    // bunting + pendant lamps
    dcX.strokeStyle = 'rgba(146,64,14,.6)'; dcX.lineWidth = 4;
    dcX.beginPath(); dcX.moveTo(0, 128); dcX.quadraticCurveTo(516, 196, DCW, 128); dcX.stroke();
    var bunt = ['#dc2626', '#f59e0b', '#22c55e', '#db2777', '#0284c7'];
    for (var bi = 0; bi < 13; bi++) {
      var bx = 40 + bi * 80, by = 132 + Math.sin(bi / 12 * Math.PI) * 34;
      dcPoly([[bx - 24, by], [bx + 24, by], [bx, by + 42]], bunt[bi % 5]);
    }
    [180, 516, 852].forEach(function (lx) {
      dcLine(lx, 62, lx, 118, '#44403c', 6);
      dcPoly([[lx - 46, 160], [lx + 46, 160], [lx + 20, 114], [lx - 20, 114]], '#b45309');
      dcCirc(lx, 166, 15, '#fde68a'); dcCirc(lx, 172, 52, 'rgba(253,224,71,.16)');
    });
    // clock
    dcCirc(700, 196, 34, '#fff7ed'); dcCirc(700, 196, 34, 'rgba(0,0,0,0)');
    dcX.strokeStyle = '#92400e'; dcX.lineWidth = 7; dcX.beginPath(); dcX.arc(700, 196, 34, 0, 7); dcX.stroke();
    dcLine(700, 196, 700 + Math.cos(t * .5) * 22, 196 + Math.sin(t * .5) * 22, '#292524', 6);
    dcLine(700, 196, 700 + Math.cos(t * .08) * 15, 196 + Math.sin(t * .08) * 15, '#dc2626', 5);

    // ---- stove / counter (right)
    dcX.save(); dcX.translate(0, -38);
    dcEll(800, 852, 220, 26, 'rgba(67,20,7,.3)');
    var sg = dcX.createLinearGradient(612, 540, 612, 850);
    sg.addColorStop(0, '#57534e'); sg.addColorStop(1, '#292524');
    dcRR(612, 548, 376, 302, 22); dcX.fillStyle = sg; dcX.fill();
    dcRR(612, 548, 376, 302, 22); dcX.strokeStyle = '#1c1917'; dcX.lineWidth = 6; dcX.stroke();
    dcRR(596, 522, 408, 40, 16); dcX.fillStyle = '#44403c'; dcX.fill();
    // back burners + pot
    dcEll(676, 540, 44, 13, '#1c1917'); dcEll(924, 540, 44, 13, '#1c1917');
    dcRR(640, 472, 74, 56, 12); dcX.fillStyle = '#a8a29e'; dcX.fill();
    dcEll(677, 472, 40, 12, '#d6d3d1'); dcCirc(677, 460, 10, '#44403c');
    dcLine(640, 492, 622, 492, '#78716c', 9); dcLine(714, 492, 732, 492, '#78716c', 9);
    // oven window + knobs + towel
    dcRR(656, 650, 288, 128, 18); dcX.fillStyle = state.cooking ? '#7c2d12' : '#1c1917'; dcX.fill();
    if (state.cooking) { var og = dcX.createRadialGradient(800, 714, 10, 800, 714, 150); og.addColorStop(0, 'rgba(251,191,36,.85)'); og.addColorStop(1, 'rgba(220,38,38,.15)'); dcX.fillStyle = og; dcRR(656, 650, 288, 128, 18); dcX.fill(); }
    dcRR(656, 650, 288, 128, 18); dcX.strokeStyle = '#78716c'; dcX.lineWidth = 6; dcX.stroke();
    dcLine(664, 622, 936, 622, '#a8a29e', 12);
    for (var ki = 0; ki < 5; ki++) { dcCirc(676 + ki * 62, 600, 17, '#1c1917'); dcLine(676 + ki * 62, 600, 676 + ki * 62 + Math.cos(ki + t * (state.cooking ? 0 : 0)) * 11, 600 + Math.sin(ki * 1.7) * 11, '#fbbf24', 5); }
    dcPoly([[884, 628], [936, 628], [930, 716], [890, 716]], '#fff7ed');
    dcLine(890, 652, 932, 652, '#dc2626', 7); dcLine(892, 676, 931, 676, '#dc2626', 7);
    // flames + pan + dish
    var panX = 800, panY = 512;
    if (state.cooking) {
      for (var fi = 0; fi < 7; fi++) {
        var fx2 = panX - 66 + fi * 22, fh = 34 + Math.sin(t * 16 + fi * 1.9) * 13;
        dcPoly([[fx2 - 13, 548], [fx2 + 13, 548], [fx2, 548 - fh]], fi % 2 ? '#f97316' : '#fbbf24');
        dcPoly([[fx2 - 6, 548], [fx2 + 6, 548], [fx2, 548 - fh * .55]], '#fef08a');
      }
      if (Math.random() < .3) dcSpawn(panX, panY - 82, 1, ['#ffffff', '#e7e5e4'], 30, 90, 17, -160, 'puff');
      if (Math.random() < .35) dcSpawn(panX, panY - 20, 2, ['#fbbf24', '#f97316'], 190, 150, 9, 300, 'rect');
    }
    dcLine(panX + 88, panY + 6, panX + 168, panY - 22, '#292524', 20);
    dcEll(panX, panY + 12, 104, 34, '#1c1917');
    dcEll(panX, panY, 104, 34, '#44403c');
    dcEll(panX, panY - 2, 88, 27, '#292524');
    if (state.cooking) {
      var sizzle = Math.sin(t * 18) * 2.5;
      dcDish(state.cooking.order.emoji, panX, panY - 30 + sizzle, 1.05, t);
      // progress arc
      var pct = Math.min(1, (Date.now() - state.cooking.startedAt) / Math.max(1, state.cooking.doneAt - state.cooking.startedAt));
      dcX.strokeStyle = 'rgba(67,20,7,.35)'; dcX.lineWidth = 13; dcX.beginPath(); dcX.arc(panX, panY - 118, 40, 0, 7); dcX.stroke();
      dcX.strokeStyle = '#22c55e'; dcX.beginPath(); dcX.arc(panX, panY - 118, 40, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2); dcX.stroke();
      dcText(Math.round(pct * 100) + '%', panX, panY - 117, 27, '#14532d');
    } else {
      dcEll(panX, panY - 4, 60, 17, 'rgba(251,191,36,.35)');
      if (Math.random() < .12) dcSpawn(panX, panY - 24, 1, ['#ffffff'], 24, 70, 20, -140, 'puff');
    }
    dcX.restore();
    // ingredients on counter left of stove
    dcEll(132, 700, 52, 17, '#dc2626'); dcEll(132, 692, 44, 13, '#fca5a5');
    [[110, '#f97316'], [132, '#fbbf24'], [154, '#22c55e']].forEach(function (p) { dcCirc(p[0], 680, 15, p[1]); dcEll(p[0] - 5, 674, 5, 3, 'rgba(255,255,255,.6)'); });
    // utensil crock + plant + stools foreground
    dcRR(56, 742, 76, 92, 14); dcX.fillStyle = '#0284c7'; dcX.fill();
    dcLine(76, 742, 62, 668, '#92400e', 10); dcEll(60, 656, 15, 22, '#d97706');
    dcLine(100, 742, 112, 664, '#78716c', 9); dcCirc(114, 650, 17, '#a8a29e');
    dcPoly([[918, 850], [992, 850], [978, 928], [932, 928]], '#b45309');
    dcEll(955, 850, 40, 13, '#92400e');
    [[955, 792], [922, 816], [988, 816], [938, 768], [974, 770]].forEach(function (p) { dcEll(p[0], p[1], 17, 34, '#22c55e', (p[0] - 955) / 60); });
    dcCirc(955, 742, 13, '#f472b6'); dcCirc(955, 742, 5, '#fff');
    [[150, '#dc2626'], [262, '#0284c7']].forEach(function (s) {
      dcEll(s[0], 916, 56, 18, s[1]); dcEll(s[0], 908, 56, 16, s[1]);
      dcLine(s[0] - 34, 926, s[0] - 42, 978, '#57534e', 10); dcLine(s[0] + 34, 926, s[0] + 42, 978, '#57534e', 10);
    });

    dcDog(t, wagging);
    // ambient sparkles when happy
    if (state.happy >= 60 && Math.random() < .2) dcSpawn(200 + Math.random() * 620, 620, 1, ['#fde68a', '#f472b6'], 40, 90, 16, -60, 'star');
    dcDrawParts(); dcDrawFloats();
    // vignette
    var vg = dcX.createRadialGradient(516, 470, 380, 516, 500, 780);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(67,20,7,.22)');
    dcX.fillStyle = vg; dcX.fillRect(0, 0, DCW, DCH);
  }
  function dcLoop() { dcDraw((Date.now() - dcT0) / 1000); requestAnimationFrame(dcLoop); }
  requestAnimationFrame(dcLoop);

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


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_105_dog_chef) return; window.__p2_105_dog_chef = true;
  var CFG = {"p": "dc", "react": "#dc-chef", "a": "#f97316", "a2": "#facc15", "side": "left", "promptStyle": "pill", "glyphs": ["🐾", "✨", "🍳"], "particle": "star", "pg": "🐾", "wave": "triangle", "scale": [392, 494, 587, 784, 988], "prompt": "🎁 Gift = order served by name · 💬 type ORDER = free dish", "nextPrompt": "🍽️ Next service — gift to place your order!", "teach": ["🎁 Every gift is an order, served to you by name", "⭐ Fast service earns up to 3 stars per dish", "❤️ Likes make him wag — and cook faster"], "gifts": ["🍳 ORDER IN!", "🥩 BIG ORDER!", "🍽️ FEAST TIME!"], "like": "🐾 wag wag!", "comment": "💬 kitchen chatter", "mood": {"idle": "🐶", "small": "😋", "medium": "🤩", "large": "🥳", "end": "⭐"}, "moodPos": "top:356px;right:26px", "end": ["results"], "combo": "KITCHEN RUSH",hero:function(s){return{k:'⭐ STARS',v:s.stars||0,suf:'',sub:(s.served||0)+' served · '+(s.queued||0)+' waiting',key:''};},tension:function(s){if(s.phase!=='service')return'';
 if((s.queued||0)>=4)return'🔥 TICKET RAIL FULL — '+(s.queued)+' orders waiting!';
 if((s.happy||0)>=90)return'🐾 MAXIMUM WAG — cooking at full speed!';
 if((s.stars||0)>=8)return'⭐ '+(s.stars)+' stars — a legendary service brewing!';
 return'';},recap:function(s){return '⭐ Service #'+(s.serviceNumber||1)+': '+(s.stars||0)+' stars · '+(s.served||0)+' dishes · best '+(s.bestStars||0)+' stars';}};
  var scene = document.getElementById(CFG.p + '-scene');
  if (!scene || !window.TikLive) return;
  var reactEl = document.querySelector(CFG.react) || scene;
  function mk(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var root = mk('p2-root p2-' + CFG.side + ' p2-prompt-' + CFG.promptStyle);
  root.style.setProperty('--p2a', CFG.a); root.style.setProperty('--p2a2', CFG.a2);
  // parallax ambient: 3 depth layers, far = small/blurred/slow, near = big/fast
  for (var L = 0; L < 3; L++) {
    var layer = mk('p2-ambient p2-amb-' + L);
    for (var i = 0; i < 7; i++) {
      var sp = document.createElement('span');
      sp.textContent = CFG.glyphs[(i + L) % CFG.glyphs.length];
      sp.style.left = ((i * 149 + L * 67) % 96) + '%';
      sp.style.top = ((i * 211 + L * 113) % 88) + '%';
      sp.style.animationDuration = (9 + L * -2.2 + (i % 4) * 1.7) + 's';
      sp.style.animationDelay = (-(i * 1.9 + L)) + 's';
      layer.appendChild(sp);
    }
    root.appendChild(layer);
  }
  var pcanvas = document.createElement('canvas'); pcanvas.className = 'p2-particles'; root.appendChild(pcanvas);
  var hero = mk('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v"><span class="p2-hero-num">0</span><span class="p2-hero-suf"></span></div><div class="p2-hero-sub"></div>');
  var prompt = mk('p2-prompt', CFG.prompt);
  var tension = mk('p2-tension'); tension.style.display = 'none';
  var combo = mk('p2-combo'); combo.style.display = 'none';
  var mood = mk('p2-mood', CFG.mood.idle); mood.style.cssText = CFG.moodPos;
  var teach = mk('p2-teach', '<div class="p2-teach-t">HOW TO PLAY</div><div class="p2-teach-line"></div><div class="p2-teach-dots"></div>');
  var recap = mk('p2-recap'); recap.style.display = 'none';
  var callout = mk('p2-callout'); callout.style.display = 'none';
  var mute = document.createElement('button'); mute.type = 'button'; mute.className = 'p2-mute';
  function muteLabel() { mute.textContent = (window.TikLive.audio.isMuted() ? '🔇 SFX off' : '🔊 SFX on'); }
  muteLabel();
  mute.addEventListener('click', function (e) { e.stopPropagation(); window.TikLive.audio.setMuted(!window.TikLive.audio.isMuted()); muteLabel(); });
  [hero, prompt, tension, combo, mood, teach, recap, callout, mute].forEach(function (el) { root.appendChild(el); });
  scene.appendChild(root);
  var heroK = hero.querySelector('.p2-hero-k'), heroNum = hero.querySelector('.p2-hero-num'),
      heroSuf = hero.querySelector('.p2-hero-suf'), heroSub = hero.querySelector('.p2-hero-sub');

  // ---- synth SFX tiers (own voice per game; respects engine mute) ----
  var actx = null, lastTick = 0;
  function note(freq, dur, delay, slide) {
    if (window.TikLive.audio.isMuted()) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = CFG.wave; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.055, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio never breaks the game */ }
  }
  function sfx(kind, tier, comboN) {
    var s = CFG.scale, lift = 1 + Math.min(comboN || 0, 10) * 0.03;
    if (kind === 'like') { var now = Date.now(); if (now - lastTick < 350) return; lastTick = now; note(s[2] * lift, 0.09, 0, s[3] * lift); }
    else if (kind === 'comment') note(s[1] * lift, 0.12, 0, s[2] * lift);
    else if (kind === 'gift' && tier === 'small') { note(s[2] * lift, 0.16, 0); note(s[3] * lift, 0.2, 0.09); }
    else if (kind === 'gift' && tier === 'medium') { [0, 2, 3].forEach(function (ix, i) { note(s[ix] * lift, 0.22, i * 0.09); }); }
    else if (kind === 'gift') { note(s[0], 0.5, 0, s[4] * lift); [2, 3, 4].forEach(function (ix, i) { note(s[ix] * lift, 0.4, 0.16 + i * 0.1); }); }
    else if (kind === 'end') { [0, 1, 2, 3, 4].forEach(function (ix, i) { note(s[ix], 0.42, i * 0.13); }); }
    else note(s[1], 0.14, 0, s[2]);
  }

  // ---- particles with gravity ----
  var parts = [], raf = null;
  function burst(xPct, yPct, n, power) {
    var w = scene.clientWidth || 1032, h = scene.clientHeight || 900;
    if (pcanvas.width !== w) { pcanvas.width = w; pcanvas.height = h; }
    var cols = [CFG.a, CFG.a2, '#ffffff', '#facc15'];
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 5) * (power || 1);
      parts.push({ x: w * xPct / 100, y: h * yPct / 100, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4.2 * (power || 1),
        r: 5 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        life: 1, decay: 0.008 + Math.random() * 0.012, c: cols[i % cols.length] });
    }
    if (!raf) raf = requestAnimationFrame(tickParts);
  }
  function tickParts() {
    var ctx = pcanvas.getContext('2d'); if (!ctx) { raf = null; return; }
    ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < pcanvas.height + 40; });
    parts.forEach(function (p) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      if (CFG.particle === 'rect') ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else if (CFG.particle === 'glyph') { ctx.font = (p.r * 2.4) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(CFG.pg, 0, 0); }
      else if (CFG.particle === 'star') { ctx.beginPath(); for (var k = 0; k < 5; k++) { var a1 = k * 1.2566 - 1.57, a2 = a1 + 0.628; ctx.lineTo(Math.cos(a1) * p.r, Math.sin(a1) * p.r); ctx.lineTo(Math.cos(a2) * p.r * 0.45, Math.sin(a2) * p.r * 0.45); } ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.62, 0, 6.29); ctx.fill(); ctx.globalAlpha *= 0.5; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.25, p.r * 0.22, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tickParts) : null;
    if (!raf) ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
  }

  // ---- floating score text / callouts / mood / shake ----
  function floater(text, tier) {
    var f = mk('p2-float p2-float-' + (tier || 'small'), text);
    var x = 20 + Math.random() * 60;
    f.style.left = x + '%'; f.style.top = (52 + Math.random() * 16) + '%';
    root.appendChild(f); setTimeout(function () { f.remove(); }, 1750);
    return x;
  }
  var callTimer = null;
  function showCallout(text) {
    callout.textContent = text; callout.style.display = 'block';
    callout.classList.remove('p2-pop'); void callout.offsetWidth; callout.classList.add('p2-pop');
    clearTimeout(callTimer); callTimer = setTimeout(function () { callout.style.display = 'none'; }, 2600);
  }
  var moodTimer = null;
  function setMood(face, holdMs) {
    mood.textContent = face; mood.classList.remove('p2-mood-pop'); void mood.offsetWidth; mood.classList.add('p2-mood-pop');
    clearTimeout(moodTimer);
    moodTimer = setTimeout(function () { mood.textContent = CFG.mood.idle; }, holdMs || 2400);
  }
  function shake(level) {
    scene.classList.remove('p2-shake-med', 'p2-shake-large'); void scene.offsetWidth;
    scene.classList.add('p2-shake-' + level);
    setTimeout(function () { scene.classList.remove('p2-shake-' + level); }, level === 'large' ? 620 : 420);
  }
  function react(tier, xPct) {
    // anticipation squash -> stretch overshoot -> settle; look-at tilts toward the event
    reactEl.style.setProperty('--p2tilt', ((xPct - 50) / 50 * 4).toFixed(1) + 'deg');
    reactEl.classList.remove('p2-react-small', 'p2-react-medium', 'p2-react-large');
    void reactEl.offsetWidth;
    reactEl.classList.add('p2-react-' + tier);
    setTimeout(function () { reactEl.classList.remove('p2-react-' + tier); }, tier === 'large' ? 950 : 700);
  }

  // ---- attract teaching: rotates until the first real event, then yields to the prompt ----
  var teachIx = 0, taught = false;
  var teachLine = teach.querySelector('.p2-teach-line'), teachDots = teach.querySelector('.p2-teach-dots');
  function renderTeach() {
    teachLine.textContent = CFG.teach[teachIx % CFG.teach.length];
    teachDots.textContent = CFG.teach.map(function (_, i) { return i === teachIx % CFG.teach.length ? '●' : '○'; }).join(' ');
  }
  renderTeach();
  var teachTimer = setInterval(function () { teachIx++; renderTeach(); }, 3400);
  function endTeach() { if (taught) return; taught = true; clearInterval(teachTimer); teach.classList.add('p2-teach-done'); setTimeout(function () { teach.remove(); }, 700); }
  setTimeout(endTeach, 45000);

  // ---- idle variety ----
  setInterval(function () {
    if (document.hidden) return;
    var cls = ['p2-idle-a', 'p2-idle-b', 'p2-idle-c'][Math.floor(Math.random() * 3)];
    reactEl.classList.add(cls); setTimeout(function () { reactEl.classList.remove(cls); }, 1400);
    if (Math.random() < 0.4) setMood([CFG.mood.idle, '👀', '✨'][Math.floor(Math.random() * 3)], 1600);
  }, 5200);

  // ---- combo chain ----
  var comboN = 0, lastEventAt = 0, comboTimer = null;
  function bumpCombo() {
    var now = Date.now();
    comboN = (now - lastEventAt < 3500) ? comboN + 1 : 1;
    lastEventAt = now;
    if (comboN >= 2) {
      combo.textContent = '🔥 ' + CFG.combo + ' ×' + comboN;
      combo.style.display = 'block';
      combo.classList.remove('p2-pop'); void combo.offsetWidth; combo.classList.add('p2-pop');
      if (comboN === 5 || comboN === 10 || comboN === 20) { showCallout('🔥 ×' + comboN + ' ' + CFG.combo + '!'); burst(50, 38, 34, 1.15); }
    }
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { comboN = 0; combo.style.display = 'none'; }, 3600);
    return comboN;
  }

  // ---- event juice (observe only) ----
  window.TikLive.on('*', function (ev) {
    try {
      endTeach();
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var n = bumpCombo();
      if (ev.type === 'gift') {
        var tier = ev.tier || window.TikLive.tier(ev.coins);
        var label = tier === 'large' ? CFG.gifts[2] : tier === 'medium' ? CFG.gifts[1] : CFG.gifts[0];
        var x = floater(label + ' ' + name + ' +' + (ev.coins || 0), tier);
        burst(x, 58, tier === 'large' ? 46 : tier === 'medium' ? 28 : 14, tier === 'large' ? 1.5 : tier === 'medium' ? 1.15 : 0.85);
        react(tier, x); setMood(CFG.mood[tier], tier === 'large' ? 3600 : 2400);
        if (tier === 'large') { shake('large'); showCallout(label + ' — ' + name + '!'); }
        else if (tier === 'medium') shake('med');
        sfx('gift', tier, n);
      } else if (ev.type === 'like') {
        var x2 = floater(CFG.like + ' +' + (ev.count || 1), 'small');
        burst(x2, 62, 12, 0.7); react('small', x2); sfx('like', null, n);
      } else if (ev.type === 'comment') {
        var x3 = floater(name + ' ' + CFG.comment, 'small');
        burst(x3, 60, 10, 0.65); react('small', x3); setMood(CFG.mood.small, 1600); sfx('comment', null, n);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        var x4 = floater((ev.type === 'follow' ? '➕ ' : ev.type === 'share' ? '🔁 ' : '👋 ') + name, 'medium');
        burst(x4, 58, 26, 1); react('medium', x4); setMood(CFG.mood.medium, 2000); sfx('other', null, n);
      }
    } catch (e) { /* juice must never break the game */ }
  });

  // ---- hero / tension / rank / end-state polling (read-only) ----
  var shownVal = 0, targetVal = 0, lastKey = null, lastPhase = null, lastTension = '';
  function tweenNum() {
    shownVal += (targetVal - shownVal) * 0.5;
    if (Math.abs(targetVal - shownVal) < 1.5) shownVal = targetVal;
    heroNum.textContent = Math.round(shownVal).toLocaleString('en-US');
    if (shownVal !== targetVal) requestAnimationFrame(tweenNum);
  }
  setInterval(function () {
    try {
      var s = window.__tiklive && window.__tiklive.state();
      if (!s) return;
      var h = CFG.hero(s);
      heroK.textContent = h.k; heroSuf.textContent = h.suf || ''; heroSub.textContent = h.sub || '';
      if (h.v !== targetVal) { targetVal = h.v; requestAnimationFrame(tweenNum); }
      if (CFG.rank && h.key && lastKey !== null && h.key !== lastKey && CFG.end.indexOf(s.phase) < 0) {
        showCallout('👑 NEW LEADER — ' + h.key + '!');
        hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
        burst(CFG.side === 'right' ? 78 : 22, 24, 36, 1.1); sfx('other', null, comboN);
      }
      if (h.key) lastKey = h.key;
      var t = CFG.tension(s) || '';
      if (t !== lastTension) {
        lastTension = t;
        tension.textContent = t; tension.style.display = t ? 'block' : 'none';
        if (t) { tension.classList.remove('p2-pop'); void tension.offsetWidth; tension.classList.add('p2-pop'); }
      }
      var ended = CFG.end.indexOf(s.phase) >= 0;
      root.classList.toggle('p2-ended', ended);
      prompt.textContent = ended ? CFG.nextPrompt : CFG.prompt;
      if (lastPhase !== null && ended && CFG.end.indexOf(lastPhase) < 0) {
        recap.textContent = CFG.recap(s); recap.style.display = 'block';
        recap.classList.remove('p2-pop'); void recap.offsetWidth; recap.classList.add('p2-pop');
        burst(28, 42, 36, 1.4); burst(72, 42, 36, 1.4); burst(50, 30, 30, 1.2);
        setMood(CFG.mood.end, 5000); shake('med'); sfx('end', null, 0);
        setTimeout(function () { recap.style.display = 'none'; }, 7000);
      }
      lastPhase = s.phase;
    } catch (e) { /* read-only poll */ }
  }, 380);
})();

