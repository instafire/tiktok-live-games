/* Escort Caravan — guards protect 3 treasure carts on the road to the town
   gate; bandits ambush them. At least one cart through = guards win.
   All carts looted = bandits win. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '051-escort-caravan',
    guardWords: ['GUARD', '1'],      // comment to join the guards
    banditWords: ['BANDIT', '2'],    // comment to join the bandits
    cartsPerRun: 3,
    cartHp: 100,
    // TEST-FRIENDLY pace so the harness sees real progress; real stream:
    // 0.45 (%/s) ≈ a 3–5 minute run.
    caravanSpeedPctPerSec: 6,
    runCapMs: 60000,                 // soft cap; real stream: 300000 (5 min)
    resultsMs: 8000,                 // results screen before the next caravan
    autoStartNextRun: true,
    commentPoints: 1,                // side points per side comment
    joinPoints: 5,                   // side points for first picking a side
    commentCooldownMs: 2000,         // per-viewer cooldown (spam guard)
    likesPerTenPoints: 50,           // 50 likes = 10 side points
    sharePoints: 20,
    followDoubleFirstPick: true,     // follower's first side pick counts double
    followPointsIfJoined: 10,
    meterThreshold: 30,              // side points per shield/repair or ambush
    shieldRepair: 15,                // guard threshold: repair + a shield
    ambushDamage: 18,                // bandit threshold: ambush damage
    ambushDamagePerRun: 2,           // difficulty: later runs hit harder
    // Gift job depends on the gifter's side: guards repair, bandits damage.
    // Flip to 'opposite' to make gifts sabotage the other side instead.
    giftAppliesTo: 'own',            // 'own' | 'opposite'
    giftNoSideJoinsSmaller: true,    // a gift with no side joins the smaller side
    giftRepair: { small: 12, medium: 25, large: 20 },  // large repairs ALL carts
    giftDamage: { small: 12, medium: 22, large: 40 },
    roadblockSlowMs: 6000,           // medium bandit gift slows the caravan
    roadblockSlowFactor: 0.35,
    guardsWinTies: true,             // arrival + fatal ambush same tick = arrived
    fighterCapPerSide: 8,            // on-screen fighters per side
    aiGuards: ['Bramble 🤖', 'Wren 🤖'],   // house NPCs keep the road alive
    aiBandits: ['Thistle 🤖', 'Rook 🤖'],
    leaderboardRows: 4
  };

  // ------------------------------------------------------------ state
  var state;
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var queueFx = TikLive.createQueue({ minGapMs: 250 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var bannerTimer = null;

  var els = {};
  ['run', 'distance', 'carts-alive', 'phase', 'cart-bars', 'guards', 'bandits',
   'caravan', 'banner', 'results', 'results-emoji', 'results-title',
   'results-sub', 'fx', 'guard-fill', 'bandit-fill', 'guard-score',
   'bandit-score', 'top-guard', 'top-bandit', 'trees'].forEach(function (id) {
    els[id] = document.getElementById('ec-' + id);
  });
  document.getElementById('ec-feed').appendChild(feed.root);
  document.getElementById('ec-leaderboard').appendChild(board.root);

  function freshCarts() {
    var carts = [];
    for (var i = 0; i < SETTINGS.cartsPerRun; i++) {
      carts.push({ id: i + 1, hp: SETTINGS.cartHp, maxHp: SETTINGS.cartHp, status: 'rolling' });
    }
    return carts;
  }
  function freshState() {
    return {
      phase: 'waiting',            // waiting | rolling | results
      runNumber: 1,
      distancePct: 0,              // 0 = departed, 100 = at the gate
      carts: freshCarts(),
      shield: false,
      slowedUntil: 0,
      runStartedAt: 0,
      resultsEndsAt: 0,
      winner: null,                // 'guards' | 'bandits'
      cartsSaved: 0, cartsLost: 0,
      players: {},                 // name -> {viewer, side, points, lastPointAt, ai}
      playerOrder: [],
      sideScore: { guard: 0, bandit: 0 },     // lifetime-of-run side points
      sideMeter: { guard: 0, bandit: 0 },     // progress to next threshold
      thresholdsFired: { guard: 0, bandit: 0 },
      likeRemainder: { guard: 0, bandit: 0 },
      pendingDouble: {},           // followers whose first pick counts double
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, travellers: 0
    };
  }
  state = freshState();

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realPlayers() {
    return state.playerOrder.filter(function (n) { return state.players[n] && !state.players[n].ai; });
  }
  function sideCount(side) {
    return realPlayers().filter(function (n) { return state.players[n].side === side; }).length;
  }
  function aliveCarts() { return state.carts.filter(function (c) { return c.status === 'rolling'; }); }
  function weakestCart() {
    var alive = aliveCarts();
    if (!alive.length) return null;
    return alive.slice().sort(function (a, b) { return a.hp - b.hp; })[0];
  }
  function frontCart() { return aliveCarts()[0] || null; }
  function topOf(side) {
    var names = realPlayers().filter(function (n) { return state.players[n].side === side; });
    if (!names.length) return null;
    names.sort(function (a, b) {
      var pa = state.players[a], pb = state.players[b];
      if (pb.points !== pa.points) return pb.points - pa.points;
      return pa.lastPointAt - pb.lastPointAt;
    });
    return { name: names[0], points: state.players[names[0]].points };
  }
  function banner(text) {
    els.banner.textContent = text;
    els.banner.classList.remove('hidden');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { els.banner.classList.add('hidden'); }, 2600);
  }
  function burst(emoji, n) {
    for (var i = 0; i < (n || 5); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ec-burst';
          s.textContent = emoji;
          s.style.left = (18 + Math.random() * 64) + '%';
          s.style.top = (30 + Math.random() * 45) + '%';
          s.style.fontSize = (40 + Math.random() * 40) + 'px';
          els.fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 130);
      })(i);
    }
  }
  function save() {
    store.save({ runNumber: state.runNumber, sideScore: state.sideScore,
      winner: state.winner, cartsSaved: state.cartsSaved, cartsLost: state.cartsLost });
  }

  function ensurePlayer(ev, side, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var p = state.players[name];
    if (!p) {
      p = { viewer: viewerObj(ev), side: side, points: 0,
            lastPointAt: Date.now(), ai: !!opts.ai };
      state.players[name] = p;
      state.playerOrder.push(name);
      return { player: p, isNew: true, switched: false };
    }
    if (side && p.side !== side && !p.ai) {
      p.side = side;
      return { player: p, isNew: false, switched: true };
    }
    return { player: p, isNew: false, switched: false };
  }

  function maybeStartRun() {
    if (state.phase === 'waiting' && realPlayers().length >= 1) {
      state.phase = 'rolling';
      state.runStartedAt = Date.now();
      banner('🐴 The caravan rolls out! Guard it to the gate!');
      feed.push({ viewer: null, text: '🐴 Run #' + state.runNumber + ' departs — ' +
        SETTINGS.cartsPerRun + ' treasure carts on the road!' });
      TikLive.audio.beep(523, 160);
    }
  }

  function addSidePoints(name, side, n, reason) {
    if (n <= 0 || state.phase === 'results') return;
    var p = state.players[name];
    if (p && !p.ai) { p.points += n; p.lastPointAt = Date.now(); }
    state.sideScore[side] += n;
    state.sideMeter[side] += n;
    while (state.sideMeter[side] >= SETTINGS.meterThreshold) {
      state.sideMeter[side] -= SETTINGS.meterThreshold;
      state.thresholdsFired[side]++;
      if (side === 'guard') fireGuardThreshold(name);
      else fireBanditThreshold(name);
      if (state.phase === 'results') break;
    }
    renderAll();
  }
  function fireGuardThreshold(name) {
    state.shield = true;
    var cart = weakestCart();
    if (cart) cart.hp = Math.min(cart.maxHp, cart.hp + SETTINGS.shieldRepair);
    banner('🛡️ Guard shield up! Cart repaired +' + SETTINGS.shieldRepair);
    feed.push({ viewer: null, text: '🛡️ Guard meter full — shield raised, weakest cart repaired +' +
      SETTINGS.shieldRepair + ' HP!' });
    burst('🛡️', 4);
    TikLive.audio.pop();
  }
  function fireBanditThreshold(name) {
    var dmg = SETTINGS.ambushDamage + (state.runNumber - 1) * SETTINGS.ambushDamagePerRun;
    damageCart(frontCart(), dmg, '🏹 AMBUSH! Bandits strike for ' + dmg + '!');
  }
  function damageCart(cart, dmg, label) {
    if (!cart || state.phase === 'results') return;
    if (state.shield) {
      state.shield = false;
      banner('🛡️ Shield blocks the attack!');
      feed.push({ viewer: null, text: '🛡️ The guard shield absorbs the hit — no damage!' });
      burst('✨', 5);
      TikLive.audio.beep(880, 140);
      renderAll();
      return;
    }
    cart.hp = Math.max(0, cart.hp - dmg);
    banner(label);
    burst('💥', 5);
    TikLive.audio.thud();
    if (cart.hp <= 0) {
      cart.status = 'destroyed';
      state.cartsLost++;
      feed.push({ viewer: null, text: '🔥 Cart #' + cart.id + ' is looted and burning! ' +
        aliveCarts().length + ' cart(s) left!' });
      TikLive.audio.sad();
      if (!aliveCarts().length) endRun('bandits');
    } else {
      feed.push({ viewer: null, text: '💥 Cart #' + cart.id + ' takes ' + dmg +
        ' damage (' + cart.hp + '/' + cart.maxHp + ' HP)!' });
    }
    renderAll();
  }
  function repairCart(cart, amount, label) {
    if (!cart) return;
    cart.hp = Math.min(cart.maxHp, cart.hp + amount);
    banner(label);
    burst('🔨', 4);
    TikLive.audio.pop();
    renderAll();
  }

  function endRun(winner) {
    if (state.phase === 'results') return;
    state.phase = 'results';
    state.winner = winner;
    state.resultsEndsAt = Date.now() + SETTINGS.resultsMs;
    if (winner === 'guards') {
      state.cartsSaved = aliveCarts().length;
      state.carts.forEach(function (c) { if (c.status === 'rolling') c.status = 'arrived'; });
      els['results-emoji'].textContent = '🏰🎉';
      els['results-title'].textContent = 'GUARDS WIN!';
      TikLive.audio.fanfare();
      burst('🎉', 8);
    } else {
      els['results-emoji'].textContent = '🏹💰';
      els['results-title'].textContent = 'BANDITS WIN!';
      TikLive.audio.sad();
      burst('💰', 6);
    }
    var tg = topOf('guard'), tb = topOf('bandit');
    els['results-sub'].textContent =
      'Run #' + state.runNumber + ' — carts saved: ' + state.cartsSaved +
      ' · carts lost: ' + state.cartsLost +
      ' · 🛡️ Top guard: ' + (tg ? tg.name + ' (' + tg.points + ' pts)' : '—') +
      ' · 🏹 Top bandit: ' + (tb ? tb.name + ' (' + tb.points + ' pts)' : '—') +
      (SETTINGS.autoStartNextRun ? ' · Next caravan setting out…' : '');
    els.results.classList.remove('hidden');
    feed.push({ viewer: null, text: (winner === 'guards' ? '🏰 GUARDS WIN run #' : '🏹 BANDITS WIN run #') +
      state.runNumber + '! Saved ' + state.cartsSaved + ', lost ' + state.cartsLost + '.' });
    renderAll(); save();
  }
  function nextRun() {
    var keepPlayers = state.players, keepOrder = state.playerOrder;
    var run = state.runNumber + 1;
    var totals = { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, travellers: state.travellers };
    state = freshState();
    state.runNumber = run;
    state.players = keepPlayers;
    state.playerOrder = keepOrder;
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    els.results.classList.add('hidden');
    feed.push({ viewer: null, text: '🐴 A new caravan loads up for run #' + run +
      ' — ambushes hit harder now!' });
    maybeStartRun();
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    els.run.textContent = String(state.runNumber);
    els.distance.textContent = Math.max(0, Math.round(100 - state.distancePct)) + '%';
    els['carts-alive'].textContent = aliveCarts().length + ' / ' + SETTINGS.cartsPerRun;
    els.phase.textContent = state.phase === 'waiting' ? 'Waiting'
      : state.phase === 'rolling' ? (Date.now() < state.slowedUntil ? 'Roadblocked!' : 'Rolling')
      : 'Results';
    els['cart-bars'].innerHTML = state.carts.map(function (c) {
      var pct = Math.round((c.hp / c.maxHp) * 100);
      var cls = c.status === 'destroyed' ? 'dead' : (pct <= 40 ? 'hurt' : '');
      var icon = c.status === 'arrived' ? '🏰' : c.status === 'destroyed' ? '🔥' : '🛒';
      return '<div class="ec-cart-bar"><span class="ec-cart-bar-k">' + icon + ' Cart #' + c.id +
        ' · ' + c.hp + '/' + c.maxHp + ' HP</span><div class="ec-cart-track">' +
        '<div class="ec-cart-fill ' + cls + '" style="width:' + pct + '%"></div></div></div>';
    }).join('');
    els['guard-fill'].style.height = Math.min(100, (state.sideMeter.guard / SETTINGS.meterThreshold) * 100) + '%';
    els['bandit-fill'].style.height = Math.min(100, (state.sideMeter.bandit / SETTINGS.meterThreshold) * 100) + '%';
    els['guard-score'].textContent = TikLive.fmtNum(state.sideScore.guard);
    els['bandit-score'].textContent = TikLive.fmtNum(state.sideScore.bandit);
    var tg = topOf('guard'), tb = topOf('bandit');
    els['top-guard'].querySelector('.ec-top-v').textContent =
      tg ? tg.name + ' · ' + tg.points + ' pts' : 'comment GUARD!';
    els['top-bandit'].querySelector('.ec-top-v').textContent =
      tb ? tb.name + ' · ' + tb.points + ' pts' : 'comment BANDIT!';
  }
  function fighterHTML(name) {
    var p = state.players[name];
    var role = p.side === 'guard' ? '🛡️ Guard' : '🏹 Bandit';
    return '<span class="ec-fighter ' + p.side + '">' + TikLive.avatarHTML(p.viewer, 52) +
      '<span class="ec-fighter-name">' + TikLive.escapeHtml(name) + '</span>' +
      '<span class="ec-fighter-role">' + role + (p.ai ? '' : ' · ' + p.points) + '</span></span>';
  }
  function renderFlanks() {
    ['guard', 'bandit'].forEach(function (side) {
      var names = state.playerOrder.filter(function (n) {
        return state.players[n] && state.players[n].side === side;
      }).slice(0, SETTINGS.fighterCapPerSide);
      var el = side === 'guard' ? els.guards : els.bandits;
      el.innerHTML = names.length ? names.map(fighterHTML).join('')
        : '<span class="ec-flank-empty">' + (side === 'guard' ? '🛡️ No guards yet — comment GUARD!' : '🏹 No bandits yet — comment BANDIT!') + '</span>';
    });
  }
  function renderCaravan() {
    // Carts travel bottom (departure) to top (gate), staggered in a column.
    els.caravan.innerHTML = state.carts.map(function (c, i) {
      var pct = Math.max(4, Math.min(84, 6 + state.distancePct * 0.72 - i * 13));
      var emoji = c.status === 'destroyed' ? '🔥🛒' : c.status === 'arrived' ? '🏰💰' : '🐴🛒💰';
      return '<div class="ec-cart' + (c.status === 'destroyed' ? ' dead' : '') +
        '" style="bottom:' + pct + '%">' +
        (state.shield && i === 0 && c.status === 'rolling' ? '<div class="ec-shield">🛡️</div>' : '') +
        '<div class="ec-cart-emoji">' + emoji + '</div>' +
        '<span class="ec-cart-label">Cart #' + c.id + ' · ' + c.hp + ' HP</span></div>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = realPlayers().slice().sort(function (a, b) {
      return state.players[b].points - state.players[a].points;
    }).slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var p = state.players[n];
      return { name: (p.side === 'guard' ? '🛡️ ' : '🏹 ') + n,
               photoUrl: p.viewer.photoUrl || '', value: p.points, color: TikLive.colorFor(n) };
    });
    board.render(rows);
  }
  function renderAll() { renderHud(); renderFlanks(); renderCaravan(); renderLeaderboard(); }

  // ------------------------------------------------------------ events
  function sideFromText(text) {
    var words = String(text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (SETTINGS.guardWords.some(function (w) { return words.indexOf(w.toUpperCase()) !== -1; })) return 'guard';
    if (SETTINGS.banditWords.some(function (w) { return words.indexOf(w.toUpperCase()) !== -1; })) return 'bandit';
    return null;
  }
  function joinSide(ev, side, via) {
    var res = ensurePlayer(ev, side);
    var name = ev.viewer.name;
    if (res.isNew || res.switched) {
      var pts = SETTINGS.joinPoints;
      var doubled = false;
      if (SETTINGS.followDoubleFirstPick && state.pendingDouble[name]) {
        pts *= 2; doubled = true; delete state.pendingDouble[name];
      }
      feed.push({ viewer: ev.viewer, text: (side === 'guard' ? '🛡️ joins the GUARDS' : '🏹 joins the BANDITS') +
        (res.switched ? ' (switches sides!)' : '') + ' +' + pts + ' pts' + (doubled ? ' (follower double!)' : '') });
      TikLive.audio.pop();
      maybeStartRun();
      addSidePoints(name, side, pts, via || 'join');
    }
    return res.player;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var side = sideFromText(ev.text);
    if (side) {
      var wasNew = !state.players[ev.viewer.name] ||
        state.players[ev.viewer.name].side !== side;
      joinSide(ev, side, 'comment');
      if (!wasNew && cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
        addSidePoints(ev.viewer.name, side, SETTINGS.commentPoints, 'comment');
      }
    } else {
      var p = state.players[ev.viewer.name];
      if (p && !p.ai && cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
        addSidePoints(ev.viewer.name, p.side, SETTINGS.commentPoints, 'comment');
      } else if (!p) {
        feed.push({ viewer: ev.viewer, text: '👀 watches from the roadside — comment GUARD or BANDIT to pick a side!' });
      }
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var p = state.players[ev.viewer.name];
    if (!p || p.ai) { renderHud(); return; }
    state.likeRemainder[p.side] += n;
    var gain = Math.floor(state.likeRemainder[p.side] / SETTINGS.likesPerTenPoints) * 10;
    if (gain > 0) {
      state.likeRemainder[p.side] -= (gain / 10) * SETTINGS.likesPerTenPoints;
      feed.push({ viewer: ev.viewer, text: '❤️ likes feed the ' + p.side + 's +' + gain + ' pts!' });
      addSidePoints(ev.viewer.name, p.side, gain, 'like');
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({ run: function () {
      var name = ev.viewer.name;
      var p = state.players[name];
      if (!p && SETTINGS.giftNoSideJoinsSmaller) {
        var smaller = sideCount('guard') <= sideCount('bandit') ? 'guard' : 'bandit';
        p = joinSide(ev, smaller, 'gift');
      }
      if (!p) return;
      maybeStartRun();
      var actingSide = SETTINGS.giftAppliesTo === 'opposite'
        ? (p.side === 'guard' ? 'bandit' : 'guard') : p.side;
      var tier = TikLive.tier(ev.coins);
      TikLive.audio.chaChing();
      if (actingSide === 'guard') {
        if (tier === 'large') {
          state.carts.forEach(function (c) {
            if (c.status === 'rolling') c.hp = Math.min(c.maxHp, c.hp + SETTINGS.giftRepair.large);
          });
          state.shield = true;
          banner('🎁 ' + name + ' summons a guard patrol! All carts +' + SETTINGS.giftRepair.large);
          feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — guard patrol! Every cart repaired +' +
            SETTINGS.giftRepair.large + ' and shield raised! 🛡️' });
          burst('🛡️', 6);
        } else if (tier === 'medium') {
          state.shield = true;
          repairCart(weakestCart(), SETTINGS.giftRepair.medium,
            '🎁 ' + name + ' repairs a cart +' + SETTINGS.giftRepair.medium + ' + shield!');
          feed.push({ viewer: ev.viewer, text: '🎁 medium gift — repair +' + SETTINGS.giftRepair.medium + ' HP and a shield! 🔨' });
        } else {
          repairCart(weakestCart(), SETTINGS.giftRepair.small,
            '🎁 ' + name + ' patches a cart +' + SETTINGS.giftRepair.small);
          feed.push({ viewer: ev.viewer, text: '🎁 small gift — patches the weakest cart +' + SETTINGS.giftRepair.small + ' HP! 🔨' });
        }
        addSidePoints(name, 'guard', tier === 'large' ? 30 : tier === 'medium' ? 15 : 5, 'gift');
      } else {
        if (tier === 'medium') {
          state.slowedUntil = Date.now() + SETTINGS.roadblockSlowMs;
          feed.push({ viewer: ev.viewer, text: '🎁 medium gift — ROADBLOCK! The caravan crawls! 🪵' });
        }
        if (tier === 'large') feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — full ambush volley! 🏹🏹🏹' });
        else if (tier === 'small') feed.push({ viewer: ev.viewer, text: '🎁 small gift — arrow volley! 🏹' });
        damageCart(frontCart(), SETTINGS.giftDamage[tier],
          '🎁 ' + name + ' hits a cart for ' + SETTINGS.giftDamage[tier] + '!');
        addSidePoints(name, 'bandit', tier === 'large' ? 30 : tier === 'medium' ? 15 : 5, 'gift');
      }
      renderAll(); save();
    } });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var p = state.players[ev.viewer.name];
    if (!p) {
      var smaller = sideCount('guard') <= sideCount('bandit') ? 'guard' : 'bandit';
      p = joinSide(ev, smaller, 'share');
    }
    feed.push({ viewer: ev.viewer, text: '🔁 shared the escort! +' + SETTINGS.sharePoints +
      ' pts to the ' + p.side + 's!' });
    addSidePoints(ev.viewer.name, p.side, SETTINGS.sharePoints, 'share');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var p = state.players[ev.viewer.name];
    if (!p) {
      state.pendingDouble[ev.viewer.name] = true;
      feed.push({ viewer: ev.viewer, text: '➕ followed! Your first side pick counts DOUBLE — GUARD or BANDIT?' });
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ followed! +' + SETTINGS.followPointsIfJoined + ' pts to the ' + p.side + 's!' });
      addSidePoints(ev.viewer.name, p.side, SETTINGS.followPointsIfJoined, 'follow');
    }
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.travellers++;
    feed.push({ viewer: ev.viewer, text: '🚶 a traveller appears on the road — pick GUARD or BANDIT!' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(1000, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) return; // disconnect: freeze carts + HP
    if (state.phase === 'rolling') {
      var speed = SETTINGS.caravanSpeedPctPerSec * (now < state.slowedUntil ? SETTINGS.roadblockSlowFactor : 1);
      state.distancePct = Math.min(100, state.distancePct + speed * dt / 1000);
      if (state.distancePct >= 100 && aliveCarts().length) {
        // Guards win ties: arrival is checked before any same-tick damage.
        endRun('guards');
      } else if (now - state.runStartedAt >= SETTINGS.runCapMs) {
        var hpLeft = aliveCarts().reduce(function (s, c) { return s + c.hp; }, 0);
        var hpMax = SETTINGS.cartsPerRun * SETTINGS.cartHp;
        endRun(hpLeft > hpMax / 2 || (SETTINGS.guardsWinTies && hpLeft === hpMax / 2) ? 'guards' : 'bandits');
      }
      renderHud(); renderCaravan();
    } else if (state.phase === 'results' && SETTINGS.autoStartNextRun && now >= state.resultsEndsAt) {
      nextRun();
    }
  }, 250);

  // ------------------------------------------------------------ boot
  (function plantTrees() {
    var spots = [[4, 6], [88, 10], [8, 34], [90, 40], [3, 62], [89, 68], [10, 86], [86, 90]];
    var kinds = ['🌲', '🌳', '🌲', '🌳', '🌲', '🌳', '🌲', '🌳'];
    els.trees.innerHTML = spots.map(function (s, i) {
      return '<span class="ec-tree" style="left:' + s[0] + '%;top:' + s[1] + '%">' + kinds[i] + '</span>';
    }).join('');
  })();
  SETTINGS.aiGuards.forEach(function (name) {
    ensurePlayer({ viewer: { name: name, photoUrl: '' } }, 'guard', { ai: true });
  });
  SETTINGS.aiBandits.forEach(function (name) {
    ensurePlayer({ viewer: { name: name, photoUrl: '' } }, 'bandit', { ai: true });
  });
  renderAll();
  feed.push({ viewer: null, text: '🛡️ Comment GUARD (1) to protect the carts, BANDIT (2) to ambush them!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'GUARD' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BANDIT' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '1' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '2' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'GUARD for the win!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'protect the treasure!' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 50 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase, runNumber: state.runNumber,
        distancePct: Math.round(state.distancePct * 10) / 10,
        carts: state.carts.map(function (c) { return { id: c.id, hp: c.hp, status: c.status }; }),
        cartsAlive: aliveCarts().length, cartsSaved: state.cartsSaved, cartsLost: state.cartsLost,
        shield: state.shield, winner: state.winner,
        guards: sideCount('guard'), bandits: sideCount('bandit'),
        sideScore: { guard: state.sideScore.guard, bandit: state.sideScore.bandit },
        sideMeter: { guard: state.sideMeter.guard, bandit: state.sideMeter.bandit },
        thresholdsFired: { guard: state.thresholdsFired.guard, bandit: state.thresholdsFired.bandit },
        topGuard: topOf('guard'), topBandit: topOf('bandit'),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, travellers: state.travellers
      };
    },
    reset: function () {
      state = freshState();
      cooldowns.reset();
      els.results.classList.add('hidden');
      els.banner.classList.add('hidden');
      store.clear();
      SETTINGS.aiGuards.forEach(function (name) {
        ensurePlayer({ viewer: { name: name, photoUrl: '' } }, 'guard', { ai: true });
      });
      SETTINGS.aiBandits.forEach(function (name) {
        ensurePlayer({ viewer: { name: name, photoUrl: '' } }, 'bandit', { ai: true });
      });
      renderAll();
    }
  });
})();
