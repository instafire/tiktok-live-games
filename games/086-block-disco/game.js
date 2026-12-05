/* Block Disco — two modes in one. Mode A (voxel party): glowing
   cube dance floor, voxel dancers with photo faces, disco ball,
   lasers, party-energy meter that triggers THE DROP at 100%.
   Mode B (nightclub): CSS/emoji people stand-ins at a bar and VIP
   tables, waiters with flaming orders, and the King's throne.
   The seat ladder + throne work in both modes; the streamer
   switches live with the M key or the on-screen button. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '086-block-disco',
    // Join words (suggested defaults — no keyword stated on the page).
    // Pin "TYPE DANCE TO JOIN THE FLOOR". Any comment also joins.
    joinKeywords: ['dance', 'me'],
    danceWords: ['dance', 'disco', 'party', 'groove'],
    anyCommentJoins: true,
    defaultMode: 'voxel',         // 'voxel' | 'club' — streamer setting
    dancerCap: 40,                // shown dancers (overflow waits in feed)
    // Party energy: fills to energyTarget, then THE DROP fires.
    energyTarget: 100,
    energyComment: 4,
    energyDanceWord: 6,
    energyLikeBatch: 10,          // per 20 likes
    likesPerBatch: 20,
    energyShare: 8,
    energyFollow: 8,
    energySmallGift: 12,
    energyMediumGift: 20,
    energyLargeGift: 30,
    dropMs: 3500,                 // drop celebration length
    danceMs: 10000,               // dance-word comment: dance this long
    moveCooldownMs: 900,          // per-viewer dance-move rate limit
    // Seat ladder by gift tier: stool -> VIP table -> King's throne.
    throneCooldownMs: 2500,       // TEST-SHORTENED (real stream: 10000)
    waiterMs: 12000,              // flaming order stays on the VIP table
    botsEnabled: true,            // empty floor: AI dancers fill in
    botNames: ['Disco Deb 🤖', 'Groove Gus 🤖', 'Funky Fay 🤖', 'Boogie Ben 🤖',
      'Mirror Mia 🤖', 'Laser Lou 🤖'],
    botJoinDelayMs: 2500,         // bots start filling if floor is sparse
    botEnergyEveryMs: 4000,       // idle energy drift so party never dies
    botEnergyAmount: 2,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var MOVES = ['🌀 spin', '🤖 robot', '🌊 wave', '🦵 kick-step', '🙌 hands-up', '🕺 shuffle'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      mode: SETTINGS.defaultMode, // 'voxel' | 'club'
      phase: 'party',             // party -> drop -> party …
      energy: 0,
      drops: 0,
      dancers: {},                // name -> dancer
      dancerOrder: [],
      king: null,                 // {name, photoUrl, coins, since}
      challengers: [],            // [{name, photoUrl, coins, at}] queue
      lastThroneChangeAt: 0,
      throneChanges: 0,
      waiters: [],                // [{forName, until}]
      phaseEndsAt: 0,
      lastDropAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('⚡ PARTY ENERGY');
  var $ = function (id) { return document.getElementById(id); };
  $('bd-feed').appendChild(feed.root);
  $('bd-leaderboard').appendChild(board.root);
  $('bd-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('bd-moment').textContent = t; }
  function now() { return Date.now(); }
  function burst(emoji, count) {
    var fx = $('bd-fx');
    var n = count || 8;
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'bd-burst';
          s.textContent = [emoji, '🎉', '✨', '🪩'][i % 4];
          s.style.left = (6 + Math.random() * 86) + '%';
          s.style.top = (6 + Math.random() * 30) + '%';
          s.style.fontSize = (42 + Math.random() * 44) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 90);
      })(i);
    }
  }
  function seatLabel(seat) {
    return seat === 'throne' ? '👑 THRONE'
      : seat === 'vip' ? '🛋️ VIP table'
      : seat === 'stool' ? '🪑 bar stool'
      : seat === 'front' ? '⭐ front row' : '🕺 dance floor';
  }
  function seatRank(seat) {
    return { floor: 0, front: 1, stool: 2, vip: 3, throne: 4 }[seat] || 0;
  }

  // ------------------------------------------------------------ dancers
  function slotFor(index) {
    // Deterministic floor slots: rows of 6, front row lower/bigger.
    var col = index % 6, row = Math.floor(index / 6) % 4;
    return { x: 11 + col * 15.6, y: 20 + row * 24, row: row };
  }
  function joinFloor(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var existing = state.dancers[name];
    if (existing) {
      if (opts.glow) existing.glow = true;
      if (opts.front && seatRank(existing.seat) < seatRank('front')) existing.seat = 'front';
      renderAll();
      return existing;
    }
    if (state.dancerOrder.length >= SETTINGS.dancerCap) {
      feed.push({ viewer: ev.viewer, text: '🪩 floor is packed — dancing in the queue!' });
      return null;
    }
    var slot = slotFor(state.dancerOrder.length);
    var d = {
      name: name, photoUrl: ev.viewer.photoUrl || '',
      seat: opts.front ? 'front' : 'floor',
      glow: !!opts.glow, bot: !!opts.bot,
      x: slot.x, y: opts.front ? 88 : slot.y,
      danceUntil: 0, move: '', points: 0, giftCoins: 0,
      joinedAt: now()
    };
    state.dancers[name] = d;
    state.dancerOrder.push(name);
    feed.push({ viewer: ev.viewer, text: '🪩 joins the ' +
      (state.mode === 'voxel' ? 'voxel dance floor' : 'club') + '!' +
      (d.glow ? ' ✨ glowing!' : '') + (opts.front ? ' ⭐ front row!' : '') });
    setMoment('🪩 ' + name + ' hits the floor — ' + state.dancerOrder.length + ' dancers!');
    TikLive.audio.pop();
    renderAll();
    return d;
  }
  function ensureDancer(ev) { return state.dancers[ev.viewer.name] || joinFloor(ev); }
  function danceMove(d, ev, longDance) {
    if (!d) return;
    d.move = MOVES[Math.floor(Math.random() * MOVES.length)];
    d.danceUntil = now() + (longDance ? SETTINGS.danceMs : 2600);
    d.points += 1;
    feed.push({ viewer: ev.viewer, text: '🕺 busts a ' + d.move + '!' });
    setMoment('🕺 ' + d.name + ' — ' + d.move + '!');
    TikLive.audio.beep(440 + Math.random() * 220, 80);
  }

  // ------------------------------------------------------------ energy + drop
  function addEnergy(amount, why) {
    if (state.phase === 'drop') { state.energy += amount; return; }
    state.energy += amount;
    if (state.energy >= SETTINGS.energyTarget) fireDrop(why);
  }
  function fireDrop(why) {
    state.phase = 'drop';
    state.drops++;
    state.lastDropAt = now();
    state.energy = Math.max(0, state.energy - SETTINGS.energyTarget);
    state.phaseEndsAt = now() + SETTINGS.dropMs;
    $('bd-drop-sub').textContent = '⚡ Energy maxed (' + why + ') — lights, lasers ' +
      'and confetti! ' + state.dancerOrder.length + ' dancers going wild. Drop #' +
      state.drops + '!';
    $('bd-drop').classList.remove('hidden');
    $('bd-last').innerHTML = '<span>💥 THE DROP #' + state.drops +
      ' — the whole floor erupted! Energy refills for the next one!</span>';
    setMoment('💥 THE DROP!! Everybody dance!!');
    feed.push({ viewer: null, text: '💥 THE DROP #' + state.drops + '!! 🪩🎉' });
    state.dancerOrder.forEach(function (n) {
      state.dancers[n].danceUntil = now() + SETTINGS.dropMs + 2000;
    });
    TikLive.audio.fanfare();
    TikLive.audio.thud();
    burst('🎉', 18);
    renderAll(); save();
  }
  function endDrop() {
    state.phase = 'party';
    state.phaseEndsAt = 0;
    $('bd-drop').classList.add('hidden');
    setMoment('🪩 Energy refilling — likes, comments and gifts push it to the next DROP!');
    renderAll();
    if (state.energy >= SETTINGS.energyTarget) fireDrop('overflow energy');
  }

  // ------------------------------------------------------------ throne
  // Larger gift dethrones; equal value goes to the earlier holder.
  // Changes are rate-limited: challengers queue (largest first,
  // then earliest) and resolve when the cooldown expires.
  function crownKing(challenger, dethroned) {
    state.king = { name: challenger.name, photoUrl: challenger.photoUrl,
      coins: challenger.coins, since: now() };
    state.lastThroneChangeAt = now();
    state.throneChanges++;
    var d = ensureDancer({ viewer: challenger });
    if (d) d.seat = 'throne';
    if (dethroned && state.dancers[dethroned.name] &&
        state.dancers[dethroned.name].seat === 'throne') {
      state.dancers[dethroned.name].seat = 'vip';
    }
    $('bd-last').innerHTML = TikLive.avatarHTML(challenger, 52) +
      '<span>👑 <b>' + TikLive.escapeHtml(challenger.name) + '</b> takes the ' +
      "KING'S THRONE with a " + TikLive.fmtNum(challenger.coins) + '-coin gift' +
      (dethroned ? ' — ' + TikLive.escapeHtml(dethroned.name) + ' is dethroned!' : '!') +
      '</span>';
    setMoment('👑 ' + challenger.name + ' IS THE NEW KING!!');
    feed.push({ viewer: challenger, text: '👑 takes the THRONE (' +
      TikLive.fmtNum(challenger.coins) + ' coins)' +
      (dethroned ? ' — dethrones ' + dethroned.name + '!' : '!') });
    TikLive.audio.fanfare();
    burst('👑', 10);
    renderAll(); save();
  }
  function challengeThrone(ev, coins) {
    var challenger = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '',
      coins: coins, at: now() };
    if (state.king && state.king.name === challenger.name) {
      state.king.coins = Math.max(state.king.coins, coins);
      feed.push({ viewer: ev.viewer, text: '👑 the King tops up the throne (' +
        TikLive.fmtNum(state.king.coins) + ' coins)!' });
      setMoment('👑 ' + challenger.name + ' fortifies the throne!');
      renderAll(); save();
      return;
    }
    if (state.king && coins <= state.king.coins) {
      // Tie rule: larger value wins; equal value, earlier holder keeps it.
      feed.push({ viewer: ev.viewer, text: '👑 throne challenge (' +
        TikLive.fmtNum(coins) + ') falls short of ' + state.king.name +
        "'s " + TikLive.fmtNum(state.king.coins) + ' — VIP table instead! 🛋️' });
      setMoment('👑 ' + challenger.name + "'s challenge falls short — the King holds!");
      seatDancer(ev, 'vip');
      renderAll();
      return;
    }
    if (now() - state.lastThroneChangeAt < SETTINGS.throneCooldownMs && state.king) {
      state.challengers.push(challenger);
      state.challengers.sort(function (a, b) {
        if (b.coins !== a.coins) return b.coins - a.coins;
        return a.at - b.at;
      });
      feed.push({ viewer: ev.viewer, text: '👑⏳ throne challenger queued (' +
        TikLive.fmtNum(coins) + ' coins) — cooldown running!' });
      setMoment('⏳ ' + challenger.name + ' queues to challenge the throne!');
      renderAll();
      return;
    }
    crownKing(challenger, state.king);
  }
  function resolveChallengers() {
    if (!state.challengers.length) return;
    if (now() - state.lastThroneChangeAt < SETTINGS.throneCooldownMs) return;
    var best = state.challengers[0];
    state.challengers = [];
    if (!state.king || best.coins > state.king.coins) {
      crownKing(best, state.king);
    } else {
      feed.push({ viewer: { name: best.name, photoUrl: best.photoUrl },
        text: '👑 queued challenge falls short — the King holds the throne!' });
      renderAll();
    }
  }
  function seatDancer(ev, seat) {
    var d = ensureDancer(ev);
    if (!d) return null;
    if (seatRank(seat) > seatRank(d.seat)) d.seat = seat;
    if (seat === 'vip') {
      state.waiters.push({ forName: d.name, until: now() + SETTINGS.waiterMs });
      feed.push({ viewer: ev.viewer, text: '🛋️ VIP table — waiter brings a ' +
        '🔥🍾 flaming order!' });
      setMoment('🔥🍾 Flaming order for ' + d.name + ' at the VIP table!');
      TikLive.audio.chaChing();
      burst('🔥', 6);
    }
    return d;
  }

  // ------------------------------------------------------------ mode switch
  function setMode(mode, byStreamer) {
    if (mode !== 'voxel' && mode !== 'club') return;
    state.mode = mode;
    $('bd-scene').className = 'mode-' + mode;
    feed.push({ viewer: null, text: mode === 'voxel'
      ? '🪩 VOXEL PARTY mode — glowing cubes and photo-face dancers!'
      : '🍸 NIGHTCLUB mode — bar, VIP tables and flaming orders!' });
    setMoment(mode === 'voxel'
      ? '🪩 Voxel party! Type DANCE to join the glowing floor!'
      : '🍸 Nightclub! Gifts buy stools, VIP tables and the throne!');
    if (byStreamer) TikLive.audio.pop();
    renderAll(); save();
  }
  document.addEventListener('keydown', function (e) {
    if (String(e.key || '').toLowerCase() === 'm') {
      setMode(state.mode === 'voxel' ? 'club' : 'voxel', true);
    }
  });
  $('bd-mode-btn').addEventListener('click', function () {
    setMode(state.mode === 'voxel' ? 'club' : 'voxel', true);
  });

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('bd-mode').textContent = state.mode === 'voxel' ? '🪩 VOXEL' : '🍸 CLUB';
    $('bd-energy').textContent = Math.min(100,
      Math.round(state.energy / SETTINGS.energyTarget * 100)) + '%';
    $('bd-dancers').textContent = state.dancerOrder.length;
    $('bd-king').textContent = state.king ? state.king.name : '—';
    $('bd-drops').textContent = state.drops;
    progress.set(Math.min(state.energy, SETTINGS.energyTarget), SETTINGS.energyTarget);
    progress.setLabel('⚡ PARTY ENERGY — ' +
      Math.max(0, SETTINGS.energyTarget - state.energy) + ' to THE DROP');
    var banner = $('bd-banner');
    banner.className = state.phase === 'drop' ? 'drop' : '';
    banner.textContent = state.phase === 'drop'
      ? '💥 THE DROP!! EVERYBODY DANCE!! 🪩'
      : state.mode === 'voxel'
        ? '🪩 TYPE DANCE — fill the energy meter for the DROP!'
        : '🍸 NIGHTCLUB — gifts buy seats up to the THRONE!';
    // Throne card
    if (state.king) {
      $('bd-throne-face').innerHTML = TikLive.avatarHTML(state.king, 84);
      $('bd-throne-name').textContent = '👑 ' + state.king.name + ' — ' +
        TikLive.fmtNum(state.king.coins) + ' coins';
    } else {
      $('bd-throne-face').textContent = '🪑';
      $('bd-throne-name').textContent = 'Empty — large gift takes it!';
    }
    $('bd-throne-queue').textContent = state.challengers.length
      ? '⏳ Challengers: ' + state.challengers.map(function (c) {
          return c.name + ' (' + TikLive.fmtNum(c.coins) + ')';
        }).join(', ')
      : '';
  }
  function renderDancers() {
    var layer = $('bd-dancer-layer');
    if (!state.dancerOrder.length) {
      layer.innerHTML = '<div class="bd-empty">🪩 The floor is empty — type DANCE ' +
        'and your dancer drops in here!</div>';
      return;
    }
    var t = now();
    layer.innerHTML = state.dancerOrder.map(function (n) {
      var d = state.dancers[n];
      var dancing = t < d.danceUntil;
      var body = state.mode === 'voxel'
        ? '<span class="bd-cube-body" style="background:' + TikLive.colorFor(n) + '">' +
          (d.seat === 'throne' ? '👑' : '🕺') + '</span>'
        : '<span class="bd-person-body">' +
          (d.seat === 'throne' ? '🤴' : d.seat === 'vip' ? '🥂' : '🕺') + '</span>';
      return '<span class="bd-dancer' + (dancing ? ' dancing' : '') +
        (d.glow ? ' glow' : '') + (d.seat === 'front' ? ' front' : '') +
        (d.seat === 'throne' ? ' king' : '') +
        '" style="left:' + d.x + '%;top:' + d.y + '%">' +
        '<span class="bd-cube-head">' + TikLive.avatarHTML(d, 50) + '</span>' +
        body +
        '<span class="bd-dancer-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="bd-dancer-badge">' + seatLabel(d.seat) +
        (dancing && d.move ? ' · ' + d.move : '') + '</span></span>';
    }).join('');
    // Seat chips: stools, VIP tables (with waiter flaming orders), throne.
    var seated = state.dancerOrder.map(function (n) { return state.dancers[n]; })
      .filter(function (d) { return seatRank(d.seat) >= seatRank('stool'); })
      .sort(function (a, b) { return seatRank(b.seat) - seatRank(a.seat); })
      .slice(0, 6);
    $('bd-seats').innerHTML = seated.map(function (d) {
      var waiter = state.waiters.some(function (w) {
        return w.forName === d.name && t < w.until;
      });
      return '<span class="bd-seat' + (d.seat === 'vip' || d.seat === 'throne' ? ' vip' : '') +
        '">' + TikLive.avatarHTML(d, 36) + '<span>' + seatLabel(d.seat) + ' ' +
        TikLive.escapeHtml(d.name) + (waiter ? ' 🔥🍾' : '') + '</span></span>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = state.dancerOrder.map(function (n) {
      var d = state.dancers[n];
      return { name: n + ' ' + seatLabel(d.seat), photoUrl: d.photoUrl || '',
        value: d.giftCoins + d.points, color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() { renderHud(); renderDancers(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ mode: state.mode, drops: state.drops, king: state.king,
      throneChanges: state.throneChanges });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    if (saved.mode === 'voxel' || saved.mode === 'club') state.mode = saved.mode;
    state.drops = saved.drops || 0;
    state.king = saved.king || null;
    state.throneChanges = saved.throneChanges || 0;
    $('bd-scene').className = 'mode-' + state.mode;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var isJoin = SETTINGS.joinKeywords.some(function (k) { return words.indexOf(k) !== -1; });
    var isDanceWord = SETTINGS.danceWords.some(function (k) { return words.indexOf(k) !== -1; });
    var d = state.dancers[ev.viewer.name];
    if (!d) {
      if (isJoin || SETTINGS.anyCommentJoins) {
        d = joinFloor(ev);
        if (d) danceMove(d, ev, isDanceWord);
        addEnergy(isDanceWord ? SETTINGS.energyDanceWord : SETTINGS.energyComment, 'chat');
        renderAll();
        return;
      }
      feed.push({ viewer: ev.viewer, text: '💬 type DANCE to join the floor! 🪩' });
      return;
    }
    if (!state.cooldowns.check('move:' + ev.viewer.name, SETTINGS.moveCooldownMs)) return;
    danceMove(d, ev, isDanceWord);
    addEnergy(isDanceWord ? SETTINGS.energyDanceWord : SETTINGS.energyComment, 'chat');
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerBatch);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerBatch;
    var d = ensureDancer(ev);
    if (d) { d.danceUntil = now() + 2600; d.points += batches * 2; }
    feed.push({ viewer: ev.viewer, text: '❤️ ' + (batches * SETTINGS.likesPerBatch) +
      ' likes — the whole floor pulses! ⚡+' + (batches * SETTINGS.energyLikeBatch) });
    setMoment('❤️ Likes pulse the floor — energy rising!');
    TikLive.audio.beep(660, 90);
    addEnergy(batches * SETTINGS.energyLikeBatch, 'likes');
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var d = ensureDancer(ev);
    var tier = TikLive.tier(ev.coins);
    if (d) { d.giftCoins += ev.coins || 0; d.points += tier === 'small' ? 5 : tier === 'medium' ? 15 : 40; }
    TikLive.audio.chaChing();
    if (tier === 'small') {
      if (d && seatRank(d.seat) < seatRank('stool')) d.seat = 'stool';
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — 🪑 bar stool + spotlight!' });
      setMoment('🪑 ' + ev.viewer.name + ' takes a bar stool under the spotlight!');
      burst('✨', 5);
      addEnergy(SETTINGS.energySmallGift, 'gifts');
    } else if (tier === 'medium') {
      seatDancer(ev, 'vip');
      addEnergy(SETTINGS.energyMediumGift, 'gifts');
    } else {
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — throne challenge!! 👑' });
      challengeThrone(ev, ev.coins || 0);
      addEnergy(SETTINGS.energyLargeGift, 'gifts');
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var d = joinFloor(ev, { glow: true });
    if (d) { d.glow = true; d.points += 3; }
    feed.push({ viewer: ev.viewer, text: '🔁 shared — joins with a ✨ glow!' });
    setMoment('✨ ' + ev.viewer.name + ' shares and glows on the floor!');
    TikLive.audio.pop();
    addEnergy(SETTINGS.energyShare, 'shares');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var d = joinFloor(ev, { front: true });
    if (d) d.points += 5;
    feed.push({ viewer: ev.viewer, text: '➕ followed — ⭐ front-row spot!' });
    setMoment('⭐ ' + ev.viewer.name + ' follows — front row!');
    TikLive.audio.chaChing();
    addEnergy(SETTINGS.energyFollow, 'follows');
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE DANCE TO JOIN THE FLOOR! 🪩' });
    burst('✨', 4);
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  var lastBotEnergyAt = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze timers
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      state.lastThroneChangeAt += dt;
      return;
    }
    if (state.phase === 'drop' && t >= state.phaseEndsAt) { endDrop(); return; }
    resolveChallengers();
    // Empty/sparse floor: AI dancers fill in so the party never looks dead.
    var humans = state.dancerOrder.filter(function (n) {
      return !state.dancers[n].bot;
    }).length;
    if (SETTINGS.botsEnabled && humans < 3 && t - bootAt >= SETTINGS.botJoinDelayMs) {
      var botsIn = state.dancerOrder.filter(function (n) {
        return state.dancers[n].bot;
      }).length;
      if (botsIn < SETTINGS.botNames.length) {
        var bn = SETTINGS.botNames[botsIn];
        if (!state.dancers[bn]) {
          joinFloor({ viewer: { name: bn, photoUrl: '' } }, { bot: true });
          feed.push({ viewer: null, text: '🤖 AI dancers fill the floor — type DANCE to join!' });
        }
      }
      if (t - lastBotEnergyAt >= SETTINGS.botEnergyEveryMs) {
        lastBotEnergyAt = t;
        addEnergy(SETTINGS.botEnergyAmount, 'AI dancers');
      }
    }
    state.waiters = state.waiters.filter(function (w) { return t < w.until; });
    renderHud();
    renderDancers();
  }, 400);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🪩 Welcome to Block Disco! TYPE DANCE TO JOIN THE FLOOR!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'dance' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'dance party!' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'lets groove' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 900 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 20 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 1500 }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'dance dance dance' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'disco forever' }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, mode: state.mode, phase: state.phase,
        energy: state.energy, energyTarget: SETTINGS.energyTarget,
        drops: state.drops,
        dancers: state.dancerOrder.map(function (n) {
          var d = state.dancers[n];
          return { name: n, seat: d.seat, glow: d.glow, bot: d.bot,
            points: d.points, giftCoins: d.giftCoins };
        }),
        king: state.king,
        challengers: state.challengers.map(function (c) {
          return { name: c.name, coins: c.coins };
        }),
        throneChanges: state.throneChanges,
        waiters: state.waiters.map(function (w) { return w.forName; }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      $('bd-scene').className = 'mode-' + state.mode;
      $('bd-drop').classList.add('hidden');
      $('bd-last').textContent = '🪩 The floor is warming up — likes and gifts raise the energy!';
      store.clear();
      setMoment('🪩 Type DANCE and your voxel dancer hits the glowing floor!');
      renderAll();
    }
  });

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates game logic.
  var bdC = $('bd-canvas'), bdX = bdC.getContext('2d');
  var bdT0 = Date.now(), bdParts = [], bdPrevKing = '', bdPrevDrops = 0;
  var bdPrevDancers = 0, bdPrevEnergy = 0;
  function bdRR(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); bdX.beginPath(); bdX.moveTo(x + r, y); bdX.arcTo(x + w, y, x + w, y + h, r); bdX.arcTo(x + w, y + h, x, y + h, r); bdX.arcTo(x, y + h, x, y, r); bdX.arcTo(x, y, x + w, y, r); bdX.closePath(); }
  function bdCirc(x, y, r, c) { bdX.fillStyle = c; bdX.beginPath(); bdX.arc(x, y, r, 0, 7); bdX.fill(); }
  function bdEll(x, y, rx, ry, c, rot) { bdX.fillStyle = c; bdX.beginPath(); bdX.ellipse(x, y, rx, ry, rot || 0, 0, 7); bdX.fill(); }
  function bdLine(x1, y1, x2, y2, c, w) { bdX.strokeStyle = c; bdX.lineWidth = w; bdX.lineCap = 'round'; bdX.beginPath(); bdX.moveTo(x1, y1); bdX.lineTo(x2, y2); bdX.stroke(); }
  function bdHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function bdPill(x, y, text, bg, fg, size) {
    size = size || 22;
    bdX.font = '900 ' + size + 'px system-ui,sans-serif';
    var w = bdX.measureText(text).width + 28;
    bdX.fillStyle = 'rgba(0,0,0,.35)'; bdRR(x - w / 2, y - size * .78 + 4, w, size * 1.55, size * .77); bdX.fill();
    bdX.fillStyle = bg; bdRR(x - w / 2, y - size * .78, w, size * 1.55, size * .77); bdX.fill();
    bdX.fillStyle = fg; bdX.textAlign = 'center'; bdX.textBaseline = 'middle'; bdX.fillText(text, x, y + 1);
    return w;
  }
  function bdSpawn(x, y, n, colors, kinds, spd) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.35 + Math.random()) * (spd || 260);
      bdParts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 210,
        life: 0, max: 1 + Math.random() * 1.2, c: colors[i % colors.length],
        kind: kinds[i % kinds.length], s: 7 + Math.random() * 13, rot: Math.random() * 7, vr: (Math.random() - .5) * 12 });
    }
    if (bdParts.length > 460) bdParts.splice(0, bdParts.length - 460);
  }
  function bdDrawParts(dt) {
    bdParts = bdParts.filter(function (p) { return p.life < p.max; });
    bdParts.forEach(function (p) {
      p.life += dt; p.vy += (p.kind === 'note' || p.kind === 'heart' ? -60 : 520) * dt;
      p.x += p.vx * dt + Math.sin(p.life * 7 + p.rot) * 34 * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      bdX.save(); bdX.globalAlpha = Math.max(0, 1 - p.life / p.max);
      bdX.translate(p.x, p.y); bdX.rotate(p.kind === 'note' ? Math.sin(p.life * 5) * .3 : p.rot);
      if (p.kind === 'note') { bdX.fillStyle = p.c; bdX.font = '900 ' + (p.s * 2.1) + 'px system-ui,sans-serif'; bdX.textAlign = 'center'; bdX.fillText('♪', 0, 0); }
      else if (p.kind === 'heart') { bdX.fillStyle = p.c; bdX.font = '900 ' + (p.s * 1.9) + 'px system-ui,sans-serif'; bdX.textAlign = 'center'; bdX.fillText('♥', 0, 0); }
      else if (p.kind === 'star') { bdX.fillStyle = p.c; bdX.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? p.s * .38 : p.s, a = k * Math.PI / 4; bdX[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } bdX.closePath(); bdX.fill(); }
      else { bdX.fillStyle = p.c; bdX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      bdX.restore();
    });
  }
  var BD_SKINS = ['#ffd9b3', '#f1b27a', '#c68642', '#8d5524', '#ffcf9e', '#a9713f'];
  var BD_HAIRS = ['#1f2937', '#78350f', '#b45309', '#facc15', '#ec4899', '#3b82f6', '#a855f7', '#dc2626'];
  function bdFace(x, y, s, t, seed, excited) {
    var blink = ((t * .5 + seed) % 3.3) < .11;
    [-1, 1].forEach(function (d) {
      if (excited) { bdX.strokeStyle = '#1f2937'; bdX.lineWidth = 5 * s; bdX.lineCap = 'round'; bdX.beginPath(); bdX.arc(x + d * 17 * s, y - 2 * s, 10 * s, Math.PI * 1.1, Math.PI * 1.9); bdX.stroke(); }
      else if (blink) bdLine(x + d * 17 * s - 8 * s, y - 6 * s, x + d * 17 * s + 8 * s, y - 6 * s, '#1f2937', 5 * s);
      else { var gazeD = Math.sin(t * 2.6 + seed) * 3.4 * s; bdCirc(x + d * 17 * s, y - 6 * s, 8.5 * s, '#ffffff'); bdCirc(x + d * 17 * s + gazeD, y - 5 * s, 4.6 * s, '#1f2937'); bdCirc(x + d * 19 * s + gazeD, y - 9 * s, 1.8 * s, '#fff'); } /* pass2 eyes follow the beat */
      bdEll(x + d * 30 * s, y + 10 * s, 10 * s, 6 * s, 'rgba(244,114,182,.65)');
    });
    bdX.strokeStyle = '#7f1d1d'; bdX.lineCap = 'round';
    if (excited) {
      bdX.fillStyle = '#7f1d1d'; bdX.beginPath(); bdX.arc(x, y + 8 * s, 15 * s, .08 * Math.PI, .92 * Math.PI); bdX.closePath(); bdX.fill();
      bdEll(x, y + 19 * s, 8 * s, 4.5 * s, '#f472b6');
      bdX.fillStyle = '#fff'; bdRR(x - 11 * s, y + 8 * s, 22 * s, 5.5 * s, 2.5 * s); bdX.fill();
    } else { bdX.lineWidth = 5 * s; bdX.beginPath(); bdX.arc(x, y + 4 * s, 14 * s, .18 * Math.PI, .82 * Math.PI); bdX.stroke(); }
  }
  function bdHair(x, y, s, h, voxel) {
    var c = BD_HAIRS[h % BD_HAIRS.length], style = h % 5;
    bdX.fillStyle = c;
    if (style === 0) { // cap backwards
      bdX.fillStyle = ['#dc2626', '#2563eb', '#16a34a', '#9333ea'][h % 4];
      bdX.beginPath(); bdX.arc(x, y - 12 * s, 34 * s, Math.PI, 0); bdX.closePath(); bdX.fill();
      bdRR(x - 52 * s, y - 18 * s, 34 * s, 10 * s, 5 * s); bdX.fill();
      bdCirc(x, y - 46 * s, 7 * s, '#fde047');
    } else if (style === 1) { // mohawk / spikes
      for (var i = -2; i <= 2; i++) { bdX.beginPath(); bdX.moveTo(x + i * 14 * s - 9 * s, y - 26 * s); bdX.lineTo(x + i * 14 * s, y - (58 - Math.abs(i) * 8) * s); bdX.lineTo(x + i * 14 * s + 9 * s, y - 26 * s); bdX.closePath(); bdX.fill(); }
    } else if (style === 2) { // bob / long sides
      bdX.beginPath(); bdX.arc(x, y - 8 * s, 37 * s, Math.PI * .95, Math.PI * 2.05); bdX.lineTo(x + 37 * s, y + 34 * s); bdX.lineTo(x + 24 * s, y + 34 * s); bdX.lineTo(x + 24 * s, y - 14 * s); bdX.lineTo(x - 24 * s, y - 14 * s); bdX.lineTo(x - 24 * s, y + 34 * s); bdX.lineTo(x - 37 * s, y + 34 * s); bdX.closePath(); bdX.fill();
      bdCirc(x + 28 * s, y - 34 * s, 8 * s, '#fde047'); bdCirc(x + 28 * s, y - 34 * s, 3.5 * s, '#ec4899');
    } else if (style === 3) { // bun
      bdCirc(x, y - 50 * s, 16 * s, c);
      bdX.beginPath(); bdX.arc(x, y - 12 * s, 35 * s, Math.PI, 0); bdX.closePath(); bdX.fill();
      bdEll(x - 14 * s, y - 38 * s, 16 * s, 8 * s, 'rgba(255,255,255,.35)', -.5);
    } else { // flat top / fringe
      bdRR(x - 35 * s, y - 48 * s, 70 * s, 26 * s, voxel ? 4 * s : 12 * s); bdX.fill();
      bdEll(x - 12 * s, y - 40 * s, 18 * s, 6 * s, 'rgba(255,255,255,.3)', -.3);
    }
  }
  function bdDancer(d, x, y, s, t, opts) {
    opts = opts || {};
    var h = bdHash(d.name), voxel = state.mode === 'voxel';
    var dancing = Date.now() < d.danceUntil || opts.excited;
    var speed = dancing ? 8.5 : 3.2;
    var bounce = Math.abs(Math.sin(t * speed + h % 7)) * (dancing ? 24 : 8) * s;
    var tilt = Math.sin(t * speed * .5 + h % 5) * (dancing ? .13 : .05);
    var skin = BD_SKINS[h % BD_SKINS.length];
    var outfit = TikLive.colorFor(d.name);
    var pants = ['#1e3a8a', '#111827', '#7c2d12', '#581c87', '#065f46'][h % 5];
    bdEll(x, y + 6, 52 * s, 13 * s, 'rgba(0,0,0,.35)');
    if (d.glow) { bdX.strokeStyle = 'rgba(34,211,238,.9)'; bdX.lineWidth = 5; bdX.beginPath(); bdX.ellipse(x, y + 4, 58 * s, 16 * s, 0, 0, 7); bdX.stroke(); }
    if (d.seat === 'front') { bdX.fillStyle = '#fde047'; bdX.font = '900 ' + 30 * s + 'px system-ui'; bdX.textAlign = 'center'; bdX.fillText('★', x - 58 * s, y + 4); bdX.fillText('★', x + 58 * s, y + 4); }
    var by = y - bounce;
    bdX.save(); bdX.translate(x, by); bdX.rotate(tilt);
    // legs stepping
    var step = Math.sin(t * speed + h % 7) * (dancing ? 17 : 6) * s;
    bdLine(-14 * s, -52 * s, -20 * s + step, -8 * s, pants, 19 * s);
    bdLine(14 * s, -52 * s, 20 * s - step, -8 * s, pants, 19 * s);
    bdEll(-24 * s + step, -4 * s, 17 * s, 8 * s, '#f8fafc'); bdEll(24 * s - step, -4 * s, 17 * s, 8 * s, '#f8fafc');
    bdEll(-24 * s + step, -7 * s, 17 * s, 5 * s, outfit); bdEll(24 * s - step, -7 * s, 17 * s, 5 * s, outfit);
    // arms (pose by move hash, swinging)
    var swing = Math.sin(t * speed + h % 9) * (dancing ? .85 : .35);
    var aL = -2.35 + swing, aR = -0.8 - swing;
    if (h % 4 === 1) { aL = -0.7 + swing * .6; aR = -2.45 - swing * .6; }
    if (h % 4 === 2) { aL = -2.9 + swing * .5; aR = -0.25 - swing * .5; }
    var shY = -108 * s;
    var hxL = -30 * s + Math.cos(aL) * 52 * s, hyL = shY + Math.sin(aL) * 52 * s;
    var hxR = 30 * s + Math.cos(aR) * 52 * s, hyR = shY + Math.sin(aR) * 52 * s;
    bdLine(-30 * s, shY, hxL, hyL, voxel ? outfit : skin, 17 * s);
    bdLine(30 * s, shY, hxR, hyR, voxel ? outfit : skin, 17 * s);
    bdCirc(hxL, hyL, 11 * s, skin); bdCirc(hxR, hyR, 11 * s, skin);
    // torso outfit + pattern
    bdX.fillStyle = outfit; bdRR(-36 * s, -122 * s, 72 * s, 76 * s, voxel ? 7 * s : 20 * s); bdX.fill();
    bdX.save(); bdRR(-36 * s, -122 * s, 72 * s, 76 * s, voxel ? 7 * s : 20 * s); bdX.clip();
    bdX.fillStyle = 'rgba(0,0,0,.22)'; bdX.fillRect(12 * s, -122 * s, 24 * s, 76 * s);
    bdX.fillStyle = 'rgba(255,255,255,.28)'; bdX.fillRect(-36 * s, -122 * s, 13 * s, 76 * s);
    var pat = h % 4;
    bdX.fillStyle = 'rgba(255,255,255,.92)';
    if (pat === 0) { bdX.fillRect(-36 * s, -92 * s, 72 * s, 13 * s); bdX.fillStyle = '#fde047'; bdX.fillRect(-36 * s, -76 * s, 72 * s, 7 * s); }
    else if (pat === 1) { bdX.font = '900 ' + 40 * s + 'px system-ui'; bdX.textAlign = 'center'; bdX.fillText('★', 0, -72 * s); }
    else if (pat === 2) { bdX.beginPath(); for (var zi = 0; zi < 5; zi++) bdX[zi ? 'lineTo' : 'moveTo'](-32 * s + zi * 16 * s, -88 * s + (zi % 2 ? 13 : -4) * s); bdX.lineWidth = 8 * s; bdX.strokeStyle = '#fff'; bdX.stroke(); }
    else { bdCirc(-14 * s, -96 * s, 8 * s, '#fff'); bdCirc(14 * s, -80 * s, 8 * s, '#fde047'); bdCirc(-10 * s, -64 * s, 7 * s, '#fff'); }
    bdX.fillStyle = 'rgba(0,0,0,.3)'; bdX.fillRect(-36 * s, -54 * s, 72 * s, 8 * s);
    bdCirc(0, -50 * s, 7 * s, '#fde047');
    bdX.restore();
    if (opts.cape) { bdX.fillStyle = '#b91c1c'; bdX.beginPath(); bdX.moveTo(-34 * s, -118 * s); bdX.quadraticCurveTo(-86 * s, -60 * s, -70 * s, -2 * s); bdX.lineTo(-30 * s, -14 * s); bdX.closePath(); bdX.fill();
      bdX.beginPath(); bdX.moveTo(34 * s, -118 * s); bdX.quadraticCurveTo(86 * s, -60 * s, 70 * s, -2 * s); bdX.lineTo(30 * s, -14 * s); bdX.closePath(); bdX.fill(); }
    // head
    var hy = -158 * s;
    if (voxel) {
      bdX.fillStyle = 'rgba(0,0,0,.3)'; bdRR(-35 * s, hy - 32 * s, 76 * s, 76 * s, 10 * s); bdX.fill();
      bdX.fillStyle = skin; bdRR(-38 * s, hy - 38 * s, 76 * s, 76 * s, 10 * s); bdX.fill();
      bdX.fillStyle = 'rgba(255,255,255,.35)'; bdX.fillRect(-38 * s, hy - 38 * s, 16 * s, 76 * s);
      bdX.fillStyle = 'rgba(0,0,0,.16)'; bdX.fillRect(22 * s, hy - 38 * s, 16 * s, 76 * s);
      bdX.strokeStyle = 'rgba(0,0,0,.35)'; bdX.lineWidth = 3 * s; bdRR(-38 * s, hy - 38 * s, 76 * s, 76 * s, 10 * s); bdX.stroke();
    } else {
      bdCirc(0, hy, 38 * s, skin);
      bdEll(-14 * s, hy - 16 * s, 16 * s, 10 * s, 'rgba(255,255,255,.4)', -.6);
      bdCirc(-38 * s, hy + 2 * s, 8 * s, skin); bdCirc(38 * s, hy + 2 * s, 8 * s, skin);
    }
    bdHair(0, hy, s, h, voxel);
    if (opts.crown) {
      bdX.fillStyle = '#facc15'; bdX.strokeStyle = '#b45309'; bdX.lineWidth = 3 * s;
      bdX.beginPath();
      bdX.moveTo(-34 * s, hy - 40 * s); bdX.lineTo(-34 * s, hy - 74 * s); bdX.lineTo(-16 * s, hy - 52 * s);
      bdX.lineTo(0, hy - 84 * s); bdX.lineTo(16 * s, hy - 52 * s); bdX.lineTo(34 * s, hy - 74 * s);
      bdX.lineTo(34 * s, hy - 40 * s); bdX.closePath(); bdX.fill(); bdX.stroke();
      bdCirc(-18 * s, hy - 50 * s, 6 * s, '#ef4444'); bdCirc(0, hy - 56 * s, 7 * s, '#3b82f6'); bdCirc(18 * s, hy - 50 * s, 6 * s, '#22c55e');
      bdCirc(-34 * s, hy - 78 * s, 6 * s, '#fde047'); bdCirc(0, hy - 88 * s, 7 * s, '#fde047'); bdCirc(34 * s, hy - 78 * s, 6 * s, '#fde047');
    }
    if (d.bot) bdPill(0, hy - 58 * s, 'AI', '#e0e7ff', '#3730a3', 17 * s);
    bdFace(0, hy + 4 * s, s, t, h % 10 * .37, dancing);
    bdX.restore();
    // name + seat badge
    if (!opts.noName) bdPill(x, by - 218 * s, d.name.replace(' 🤖', ''), 'rgba(17,24,39,.88)', '#ffffff', Math.max(18, 22 * s));
    if (!opts.noName && d.seat && d.seat !== 'floor') {
      var lbl = d.seat === 'throne' ? '👑 THRONE' : d.seat === 'vip' ? '🛋 VIP' : d.seat === 'stool' ? '🪑 STOOL' : '★ FRONT';
      bdPill(x, y + 30 * s, lbl, d.seat === 'throne' ? '#facc15' : d.seat === 'vip' ? '#f59e0b' : '#4c1d95',
        d.seat === 'throne' || d.seat === 'vip' ? '#451a03' : '#f5d0fe', 19);
    } else if (!opts.noName && dancing && d.move) {
      bdPill(x, y + 30 * s, d.move, 'rgba(76,29,149,.88)', '#f5d0fe', 18);
    }
  }
  function bdSeatProp(d, x, y, s, t) {
    if (d.seat === 'stool') {
      bdEll(x, y - 34 * s, 46 * s, 15 * s, '#b91c1c'); bdEll(x, y - 40 * s, 46 * s, 15 * s, '#ef4444');
      bdLine(x, y - 34 * s, x, y + 2, '#94a3b8', 10 * s);
      bdEll(x, y + 4, 34 * s, 9 * s, '#64748b');
      // spotlight cone
      var g = bdX.createLinearGradient(0, y - 330 * s, 0, y);
      g.addColorStop(0, 'rgba(253,224,71,.34)'); g.addColorStop(1, 'rgba(253,224,71,0)');
      bdX.fillStyle = g; bdX.beginPath(); bdX.moveTo(x - 14, y - 330 * s); bdX.lineTo(x + 14, y - 330 * s);
      bdX.lineTo(x + 78 * s, y + 8); bdX.lineTo(x - 78 * s, y + 8); bdX.closePath(); bdX.fill();
    } else if (d.seat === 'vip') {
      var tx = x + 86 * s;
      bdEll(tx, y + 4, 52 * s, 12 * s, 'rgba(0,0,0,.35)');
      bdLine(tx, y - 52 * s, tx, y, '#78350f', 11 * s);
      bdEll(tx, y - 56 * s, 58 * s, 19 * s, '#451a03'); bdEll(tx, y - 62 * s, 58 * s, 19 * s, '#92400e');
      bdEll(tx, y - 64 * s, 44 * s, 13 * s, '#fff7ed');
      bdFlameBottle(tx - 14 * s, y - 66 * s, s, t);
      bdCirc(tx + 24 * s, y - 72 * s, 9 * s, '#fde047'); bdLine(tx + 24 * s, y - 64 * s, tx + 24 * s, y - 50 * s, '#e2e8f0', 4 * s);
    }
  }
  function bdFlameBottle(x, y, s, t) {
    bdX.fillStyle = '#14532d'; bdRR(x - 11 * s, y - 38 * s, 22 * s, 40 * s, 7 * s); bdX.fill();
    bdX.fillStyle = '#166534'; bdRR(x - 5 * s, y - 56 * s, 10 * s, 22 * s, 4 * s); bdX.fill();
    bdX.fillStyle = '#facc15'; bdRR(x - 12 * s, y - 24 * s, 24 * s, 16 * s, 4 * s); bdX.fill();
    var fl = 1 + Math.sin(t * 13 + x) * .22;
    bdEll(x, y - 70 * s * fl, 11 * s, 20 * s * fl, '#f97316');
    bdEll(x, y - 64 * s * fl, 6.5 * s, 13 * s * fl, '#fde047');
    bdEll(x, y - 58 * s, 3.5 * s, 7 * s, '#fff7ed');
  }
  function bdWaiter(x, y, s, t) {
    var bob = Math.abs(Math.sin(t * 6 + x)) * 9 * s; y -= bob;
    bdEll(x, y + 4, 40 * s, 10 * s, 'rgba(0,0,0,.35)');
    bdLine(-11 * s + x, y - 46 * s, x - 16 * s, y - 4, '#111827', 16 * s);
    bdLine(11 * s + x, y - 46 * s, x + 18 * s, y - 4, '#111827', 16 * s);
    bdEll(x - 20 * s, y, 14 * s, 7 * s, '#111827'); bdEll(x + 22 * s, y, 14 * s, 7 * s, '#111827');
    bdX.fillStyle = '#f8fafc'; bdRR(x - 30 * s, y - 108 * s, 60 * s, 66 * s, 16 * s); bdX.fill();
    bdX.fillStyle = '#111827'; bdX.beginPath(); bdX.moveTo(x - 30 * s, y - 108 * s); bdX.lineTo(x, y - 66 * s); bdX.lineTo(x + 30 * s, y - 108 * s); bdX.lineTo(x + 30 * s, y - 42 * s); bdX.lineTo(x - 30 * s, y - 42 * s); bdX.closePath(); bdX.fill();
    bdX.fillStyle = '#dc2626'; bdX.beginPath(); bdX.moveTo(x - 13 * s, y - 104 * s); bdX.lineTo(x, y - 96 * s); bdX.lineTo(x - 13 * s, y - 88 * s); bdX.closePath(); bdX.fill();
    bdX.beginPath(); bdX.moveTo(x + 13 * s, y - 104 * s); bdX.lineTo(x, y - 96 * s); bdX.lineTo(x + 13 * s, y - 88 * s); bdX.closePath(); bdX.fill();
    // tray arm up with flaming bottle
    bdLine(x + 26 * s, y - 92 * s, x + 58 * s, y - 122 * s, '#f1b27a', 14 * s);
    bdEll(x + 66 * s, y - 128 * s, 40 * s, 9 * s, '#cbd5e1'); bdEll(x + 66 * s, y - 131 * s, 40 * s, 9 * s, '#f1f5f9');
    bdFlameBottle(x + 66 * s, y - 132 * s, .82 * s, t);
    bdLine(x - 26 * s, y - 92 * s, x - 52 * s, y - 58 * s + Math.sin(t * 6) * 8 * s, '#f1b27a', 14 * s);
    bdCirc(x - 54 * s, y - 54 * s + Math.sin(t * 6) * 8 * s, 9 * s, '#f1b27a');
    bdCirc(x, y - 140 * s, 31 * s, '#f1b27a');
    bdHair(x, y - 140 * s, .82 * s, 3, false);
    bdFace(x, y - 136 * s, .82 * s, t, 2.2, true);
    bdPill(x, y - 196 * s, 'WAITER', 'rgba(17,24,39,.85)', '#fde68a', 16);
  }
  function bdSpeaker(x, y, t, club) {
    bdX.fillStyle = club ? '#451a03' : '#111827'; bdRR(x - 54, y - 150, 108, 300, 16); bdX.fill();
    bdX.strokeStyle = club ? '#b45309' : '#7c3aed'; bdX.lineWidth = 5; bdRR(x - 54, y - 150, 108, 300, 16); bdX.stroke();
    [[-88, 34], [6, 42], [102, 30]].forEach(function (sp, i) {
      var pulse = 1 + Math.sin(t * 7 + i * 1.4 + x) * .07 * (0.4 + state.energy / 100);
      bdCirc(x, y + sp[0], sp[1] * pulse, '#1f2937');
      bdCirc(x, y + sp[0], sp[1] * .72 * pulse, club ? '#78350f' : '#4c1d95');
      bdCirc(x, y + sp[0], sp[1] * .4 * pulse, club ? '#f59e0b' : '#d946ef');
      bdCirc(x - sp[1] * .2, y + sp[0] - sp[1] * .2, sp[1] * .14, 'rgba(255,255,255,.65)');
    });
    bdPill(x, y + 172, club ? 'CLUB' : 'BASS', club ? '#92400e' : '#4c1d95', '#ffffff', 17);
  }
  function bdDiscoBall(cx, cy, r, t, drop) {
    bdLine(cx, 62, cx, cy - r, 'rgba(226,232,240,.8)', 5);
    // light cones
    for (var i = 0; i < 5; i++) {
      var a = Math.sin(t * .9 + i * 1.26) * .75 + (i - 2) * .42;
      var cols = ['rgba(34,211,238,', 'rgba(217,70,239,', 'rgba(250,204,21,', 'rgba(74,222,128,', 'rgba(244,114,182,'];
      var g = bdX.createLinearGradient(cx, cy, cx + Math.sin(a) * 620, cy + 640);
      g.addColorStop(0, cols[i] + (drop ? .34 : .2) + ')'); g.addColorStop(1, cols[i] + '0)');
      bdX.fillStyle = g; bdX.beginPath(); bdX.moveTo(cx, cy);
      bdX.lineTo(cx + Math.sin(a) * 620 - 105, cy + 660); bdX.lineTo(cx + Math.sin(a) * 620 + 105, cy + 660);
      bdX.closePath(); bdX.fill();
    }
    var bg = bdX.createRadialGradient(cx - r * .4, cy - r * .45, 8, cx, cy, r * 1.2);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(.35, '#bae6fd'); bg.addColorStop(.75, '#818cf8'); bg.addColorStop(1, '#4c1d95');
    bdCirc(cx, cy, r, '#818cf8'); bdX.fillStyle = bg; bdX.beginPath(); bdX.arc(cx, cy, r, 0, 7); bdX.fill();
    bdX.save(); bdX.beginPath(); bdX.arc(cx, cy, r, 0, 7); bdX.clip();
    var facet = ['rgba(255,255,255,.85)', 'rgba(125,211,252,.8)', 'rgba(240,171,252,.8)', 'rgba(253,224,71,.75)', 'rgba(165,243,252,.8)'];
    for (var fy = -3; fy <= 3; fy++) for (var fx = -3; fx <= 3; fx++) {
      var px = cx + fx * r * .3 + Math.sin(t * 1.6 + fy) * 5, py = cy + fy * r * .3;
      if ((fx * fx + fy * fy) > 11) continue;
      bdX.fillStyle = facet[Math.abs(fx * 3 + fy * 7 + Math.floor(t * 2)) % facet.length];
      bdRR(px - r * .13, py - r * .13, r * .26, r * .26, 5); bdX.fill();
    }
    bdX.strokeStyle = 'rgba(76,29,149,.55)'; bdX.lineWidth = 3;
    for (var li = -2; li <= 2; li++) { bdX.beginPath(); bdX.ellipse(cx, cy, Math.abs(li) * r * .34 + 6, r, 0, 0, 7); bdX.stroke();
      bdX.beginPath(); bdX.ellipse(cx, cy, r, Math.abs(li) * r * .34 + 6, 0, 0, 7); bdX.stroke(); }
    bdX.restore();
    bdX.strokeStyle = '#e0e7ff'; bdX.lineWidth = 4; bdX.beginPath(); bdX.arc(cx, cy, r, 0, 7); bdX.stroke();
    for (var sp2 = 0; sp2 < 7; sp2++) {
      var sa = t * 2.2 + sp2 * .9, sr = r + 20 + Math.sin(t * 4 + sp2) * 12;
      bdX.fillStyle = '#fef9c3'; bdX.font = '900 26px system-ui'; bdX.textAlign = 'center';
      bdX.fillText('✦', cx + Math.cos(sa) * sr, cy + Math.sin(sa) * sr * .8);
    }
  }
  function bdThrone(t, club) {
    var cx = 516;
    // platform steps
    [[470, 452, 92], [420, 486, 112], [366, 520, 132]].forEach(function (st, i) {
      bdX.fillStyle = club ? ['#7c2d12', '#92400e', '#b45309'][i] : ['#312e81', '#4c1d95', '#701a75'][i];
      bdRR(cx - st[0] / 2, st[1], st[0], 38, 12); bdX.fill();
      bdX.fillStyle = 'rgba(250,204,21,.85)'; bdX.fillRect(cx - st[0] / 2, st[1], st[0], 6);
    });
    bdEll(cx, 528, 250, 26, 'rgba(0,0,0,.35)');
    // tall throne back
    var tg = bdX.createLinearGradient(0, 168, 0, 470);
    tg.addColorStop(0, club ? '#991b1b' : '#7e22ce'); tg.addColorStop(1, club ? '#450a0a' : '#3b0764');
    bdX.fillStyle = '#b45309'; bdRR(cx - 122, 158, 244, 318, 42); bdX.fill();
    bdX.fillStyle = tg; bdRR(cx - 106, 174, 212, 286, 34); bdX.fill();
    bdX.strokeStyle = 'rgba(250,204,21,.75)'; bdX.lineWidth = 4; bdRR(cx - 88, 192, 176, 250, 26); bdX.stroke();
    // tufting buttons
    for (var by2 = 0; by2 < 4; by2++) for (var bx2 = 0; bx2 < 3; bx2++)
      bdCirc(cx - 56 + bx2 * 56, 228 + by2 * 58, 7, 'rgba(250,204,21,.8)');
    // crown crest + finials
    bdCirc(cx - 122, 166, 20, '#facc15'); bdCirc(cx + 122, 166, 20, '#facc15');
    bdCirc(cx - 122, 166, 9, '#ef4444'); bdCirc(cx + 122, 166, 9, '#3b82f6');
    bdX.fillStyle = '#facc15'; bdX.strokeStyle = '#b45309'; bdX.lineWidth = 4;
    bdX.beginPath(); bdX.moveTo(cx - 52, 176); bdX.lineTo(cx - 52, 122); bdX.lineTo(cx - 24, 152);
    bdX.lineTo(cx, 106); bdX.lineTo(cx + 24, 152); bdX.lineTo(cx + 52, 122); bdX.lineTo(cx + 52, 176);
    bdX.closePath(); bdX.fill(); bdX.stroke();
    bdCirc(cx, 146, 10, '#ef4444'); bdCirc(cx - 30, 156, 7, '#22c55e'); bdCirc(cx + 30, 156, 7, '#3b82f6');
    // armrests + seat cushion
    [-1, 1].forEach(function (d) {
      bdX.fillStyle = '#92400e'; bdRR(cx + d * 128 - 26, 356, 52, 116, 18); bdX.fill();
      bdEll(cx + d * 128, 356, 34, 18, '#b45309'); bdCirc(cx + d * 128, 344, 17, '#facc15');
    });
    bdEll(cx, 462, 118, 30, club ? '#b91c1c' : '#9333ea');
    bdEll(cx, 454, 118, 28, club ? '#dc2626' : '#a855f7');
    if (state.king) {
      var kd = state.dancers[state.king.name] ||
        { name: state.king.name, photoUrl: state.king.photoUrl, seat: 'throne', danceUntil: 0, move: '', bot: false };
      bdDancer(kd, cx, 466, 1.02, t, { crown: true, cape: true, noName: true, excited: state.phase === 'drop' });
      // scepter
      bdLine(cx + 96, 352, cx + 128, 238, '#b45309', 11);
      bdCirc(cx + 132, 226, 20, '#facc15'); bdCirc(cx + 132, 226, 9, '#ef4444');
      bdPill(cx, 548, '👑 ' + state.king.name + ' · ' + TikLive.fmtNum(state.king.coins) + ' coins', '#facc15', '#451a03', 25);
    } else {
      bdPill(cx, 330, 'EMPTY THRONE', 'rgba(17,24,39,.85)', '#fde68a', 27);
      bdPill(cx, 376, 'large gift takes it!', 'rgba(17,24,39,.75)', '#ffffff', 21);
      bdPill(cx, 548, '👑 KING\'S THRONE', '#facc15', '#451a03', 25);
    }
    if (state.challengers.length) {
      bdPill(cx, 592, '⏳ challenger: ' + state.challengers.map(function (c) {
        return c.name + ' (' + TikLive.fmtNum(c.coins) + ')';
      }).join(', '), 'rgba(17,24,39,.88)', '#f5d0fe', 20);
    }
  }
  function bdDJ(x, y, t, club) {
    // booth
    bdX.fillStyle = club ? '#451a03' : '#1e1b4b'; bdRR(x - 104, y, 208, 104, 16); bdX.fill();
    bdX.strokeStyle = club ? '#f59e0b' : '#d946ef'; bdX.lineWidth = 5; bdRR(x - 104, y, 208, 104, 16); bdX.stroke();
    // equalizer on booth front
    for (var i = 0; i < 9; i++) {
      var bh = 16 + Math.abs(Math.sin(t * 6 + i * 1.3)) * 52 * (0.35 + state.energy / 130);
      bdX.fillStyle = ['#22d3ee', '#d946ef', '#facc15', '#4ade80'][i % 4];
      bdRR(x - 82 + i * 19, y + 88 - bh, 13, bh, 5); bdX.fill();
    }
    // turntables
    [-52, 52].forEach(function (o, i) {
      bdCirc(x + o, y + 4, 40, '#111827'); bdCirc(x + o, y + 4, 31, '#1f2937');
      bdCirc(x + o, y + 4, 12, i ? '#d946ef' : '#22d3ee');
      var a = t * (i ? -3.4 : 3.4);
      bdLine(x + o, y + 4, x + o + Math.cos(a) * 28, y + 4 + Math.sin(a) * 28, 'rgba(255,255,255,.75)', 5);
    });
    bdRR(x - 26, y - 14, 52, 30, 8); bdX.fillStyle = '#334155'; bdX.fill();
    for (var k2 = 0; k2 < 4; k2++) bdCirc(x - 16 + k2 * 11, y + 1, 4, ['#ef4444', '#facc15', '#22c55e', '#3b82f6'][k2]);
    // DJ character behind booth
    var bob = Math.abs(Math.sin(t * 5.2)) * 10;
    var dy = y - 58 - bob;
    bdX.fillStyle = '#111827'; bdRR(x - 44, dy + 30, 88, 62, 20); bdX.fill();
    bdX.fillStyle = '#facc15'; bdX.font = '900 30px system-ui'; bdX.textAlign = 'center'; bdX.fillText('♪', x, dy + 72);
    var scratch = Math.sin(t * 7) * 16;
    bdLine(x - 38, dy + 48, x - 58 + scratch, y - 2, '#c68642', 16);
    bdLine(x + 38, dy + 48, x + 62, dy - 6 + Math.sin(t * 5.2) * 14, '#c68642', 16);
    bdCirc(x - 58 + scratch, y - 2, 10, '#c68642'); bdCirc(x + 64, dy - 10 + Math.sin(t * 5.2) * 14, 10, '#c68642');
    bdCirc(x, dy, 40, '#c68642');
    bdHair(x, dy, 1, 1, false);
    // shades + headphones
    bdX.fillStyle = '#111827'; bdRR(x - 34, dy - 14, 30, 19, 7); bdX.fill(); bdRR(x + 4, dy - 14, 30, 19, 7); bdX.fill();
    bdLine(x - 4, dy - 6, x + 4, dy - 6, '#111827', 6);
    bdEll(x - 20, dy - 9, 9, 4, 'rgba(255,255,255,.55)', -.4); bdEll(x + 18, dy - 9, 9, 4, 'rgba(255,255,255,.55)', -.4);
    bdEll(x - 24, dy + 14, 10, 6, 'rgba(244,114,182,.6)'); bdEll(x + 24, dy + 14, 10, 6, 'rgba(244,114,182,.6)');
    bdX.strokeStyle = '#7f1d1d'; bdX.lineWidth = 5; bdX.lineCap = 'round';
    bdX.beginPath(); bdX.arc(x, dy + 12, 15, .15 * Math.PI, .85 * Math.PI); bdX.stroke();
    bdX.strokeStyle = '#d946ef'; bdX.lineWidth = 9;
    bdX.beginPath(); bdX.arc(x, dy - 4, 46, Math.PI * 1.05, Math.PI * 1.95); bdX.stroke();
    bdX.fillStyle = '#d946ef'; bdRR(x - 54, dy - 16, 17, 36, 8); bdX.fill(); bdRR(x + 37, dy - 16, 17, 36, 8); bdX.fill();
    bdCirc(x - 45, dy + 2, 6, '#fde047'); bdCirc(x + 45, dy + 2, 6, '#fde047');
    bdPill(x, dy - 78, 'DJ BLOCK', 'rgba(17,24,39,.88)', '#f0abfc', 19);
  }
  function bdBackground(t, club, drop) {
    var g = bdX.createLinearGradient(0, 0, 0, 1000);
    if (club) { g.addColorStop(0, '#2a1203'); g.addColorStop(.45, '#7c2d12'); g.addColorStop(1, '#1c0a00'); }
    else { g.addColorStop(0, '#0b0620'); g.addColorStop(.45, '#312e81'); g.addColorStop(1, '#4a044e'); }
    bdX.fillStyle = g; bdX.fillRect(0, 0, 1032, 1000);
    if (!club) {
      // pixel stars + floating voxel cubes
      for (var i = 0; i < 70; i++) {
        var sx = (i * 149) % 1032, sy = 76 + (i * 97) % 430;
        bdX.globalAlpha = .35 + Math.abs(Math.sin(t * 2 + i)) * .65;
        bdCirc(sx, sy, i % 5 === 0 ? 4 : 2.2, i % 3 ? '#e0e7ff' : '#f0abfc');
      }
      bdX.globalAlpha = 1;
      var cubeCols = ['#22d3ee', '#d946ef', '#facc15', '#4ade80', '#818cf8'];
      for (var ci = 0; ci < 14; ci++) {
        var cx2 = 40 + (ci * 173) % 950, cy2 = 110 + (ci * 131) % 380 + Math.sin(t * 1.4 + ci) * 12;
        var cs = 15 + (ci % 4) * 7;
        bdX.save(); bdX.translate(cx2, cy2); bdX.rotate(Math.sin(t + ci) * .35); bdX.globalAlpha = .5;
        bdX.fillStyle = cubeCols[ci % 5]; bdX.fillRect(-cs / 2, -cs / 2, cs, cs);
        bdX.fillStyle = 'rgba(255,255,255,.5)'; bdX.fillRect(-cs / 2, -cs / 2, cs, cs * .32);
        bdX.fillStyle = 'rgba(0,0,0,.3)'; bdX.fillRect(cs * .18, -cs / 2, cs * .32, cs);
        bdX.restore();
      }
      bdX.globalAlpha = 1;
      // neon wall panels
      bdX.strokeStyle = 'rgba(129,140,248,.35)'; bdX.lineWidth = 3;
      for (var px = 0; px <= 1032; px += 129) { bdX.beginPath(); bdX.moveTo(px, 64); bdX.lineTo(px, 540); bdX.stroke(); }
      for (var py = 64; py <= 540; py += 95) { bdX.beginPath(); bdX.moveTo(0, py); bdX.lineTo(1032, py); bdX.stroke(); }
      // lasers
      [[90, '#22d3ee', 1], [942, '#e879f9', -1], [250, '#4ade80', 1], [782, '#facc15', -1]].forEach(function (lz, li) {
        var sway = Math.sin(t * (drop ? 2.6 : 1.5) + li * 1.7) * 330;
        bdX.strokeStyle = lz[1]; bdX.globalAlpha = drop ? .85 : .55; bdX.lineWidth = drop ? 7 : 5;
        bdX.shadowColor = lz[1]; bdX.shadowBlur = 16;
        bdX.beginPath(); bdX.moveTo(lz[0], 84); bdX.lineTo(516 + sway * lz[2], 900); bdX.stroke();
        bdX.shadowBlur = 0; bdX.globalAlpha = 1;
        bdCirc(lz[0], 84, 11, '#111827'); bdCirc(lz[0], 84, 6, lz[1]);
      });
    } else {
      // club: brick wall, arches, bottle shelf, lamps
      bdX.strokeStyle = 'rgba(0,0,0,.28)'; bdX.lineWidth = 3;
      for (var by3 = 92; by3 < 540; by3 += 44) { bdX.beginPath(); bdX.moveTo(0, by3); bdX.lineTo(1032, by3); bdX.stroke();
        for (var bx3 = (by3 % 88 === 4 ? 0 : 56); bx3 < 1032; bx3 += 112) { bdX.beginPath(); bdX.moveTo(bx3, by3); bdX.lineTo(bx3, by3 + 44); bdX.stroke(); } }
      [176, 856].forEach(function (ax) {
        bdX.fillStyle = '#451a03'; bdX.beginPath(); bdX.moveTo(ax - 96, 470); bdX.lineTo(ax - 96, 250);
        bdX.arc(ax, 250, 96, Math.PI, 0); bdX.lineTo(ax + 96, 470); bdX.closePath(); bdX.fill();
        bdX.strokeStyle = '#f59e0b'; bdX.lineWidth = 6; bdX.stroke();
        // bottles in arch
        [330, 410].forEach(function (shelfY) {
          bdX.fillStyle = '#78350f'; bdX.fillRect(ax - 84, shelfY, 168, 12);
          for (var bi = 0; bi < 5; bi++) {
            var bc = ['#22c55e', '#ef4444', '#3b82f6', '#f59e0b', '#a855f7'][bi];
            bdX.fillStyle = bc; bdRR(ax - 72 + bi * 34, shelfY - 52, 22, 52, 6); bdX.fill();
            bdRR(ax - 66 + bi * 34, shelfY - 68, 10, 18, 4); bdX.fill();
            bdX.fillStyle = 'rgba(255,255,255,.55)'; bdX.fillRect(ax - 68 + bi * 34, shelfY - 46, 5, 36);
          }
        });
      });
      [300, 732].forEach(function (lx, i) {
        var sway = Math.sin(t * 1.2 + i * 2) * 7;
        bdLine(lx, 64, lx + sway, 150, '#1c0a00', 6);
        var lg = bdX.createRadialGradient(lx + sway, 196, 8, lx + sway, 196, 165);
        lg.addColorStop(0, 'rgba(253,186,116,.6)'); lg.addColorStop(1, 'rgba(253,186,116,0)');
        bdX.fillStyle = lg; bdX.fillRect(lx - 175, 60, 350, 320);
        bdX.fillStyle = '#991b1b'; bdX.beginPath(); bdX.moveTo(lx + sway - 56, 198); bdX.lineTo(lx + sway + 56, 198);
        bdX.lineTo(lx + sway + 24, 148); bdX.lineTo(lx + sway - 24, 148); bdX.closePath(); bdX.fill();
        bdCirc(lx + sway, 204, 17, '#fed7aa');
      });
    }
    // neon sign
    bdX.save(); bdX.translate(196, 116); bdX.rotate(-.03);
    bdX.shadowColor = club ? '#f59e0b' : '#d946ef'; bdX.shadowBlur = 24;
    bdX.fillStyle = 'rgba(17,24,39,.72)'; bdRR(-158, -40, 316, 80, 20); bdX.fill();
    bdX.strokeStyle = club ? '#fbbf24' : '#e879f9'; bdX.lineWidth = 4; bdRR(-158, -40, 316, 80, 20); bdX.stroke();
    bdX.fillStyle = '#fdf4ff'; bdX.font = '900 37px system-ui,sans-serif'; bdX.textAlign = 'center'; bdX.textBaseline = 'middle';
    bdX.fillText(club ? '★ CLUB BLOCK ★' : 'BLOCK DISCO', 0, 2);
    bdX.restore();
    // energy equalizer pillars (sides)
    [26, 1006].forEach(function (ex) {
      for (var ei = 0; ei < 12; ei++) {
        var on = ei / 12 <= Math.min(1, state.energy / SETTINGS.energyTarget);
        bdX.fillStyle = on ? ['#22d3ee', '#4ade80', '#facc15', '#f97316', '#ef4444'][Math.min(4, Math.floor(ei / 3))] : 'rgba(255,255,255,.14)';
        bdRR(ex - 11, 880 - ei * 34, 22, 24, 6); bdX.fill();
      }
    });
  }
  function bdFloor(t, club, drop) {
    // perspective dance floor
    bdX.save();
    bdX.beginPath(); bdX.moveTo(150, 528); bdX.lineTo(882, 528); bdX.lineTo(1010, 944); bdX.lineTo(22, 944); bdX.closePath(); bdX.clip();
    var rows = 7, cols = 8;
    for (var r = 0; r < rows; r++) {
      var y0 = 528 + Math.pow(r / rows, 1.35) * 416, y1 = 528 + Math.pow((r + 1) / rows, 1.35) * 416;
      var inset0 = 150 - (y0 - 528) / 416 * 128, inset1 = 150 - (y1 - 528) / 416 * 128;
      for (var c = 0; c < cols; c++) {
        var x0 = inset0 + c / cols * (1032 - inset0 * 2), x1 = inset0 + (c + 1) / cols * (1032 - inset0 * 2);
        var x2 = inset1 + (c + 1) / cols * (1032 - inset1 * 2), x3 = inset1 + c / cols * (1032 - inset1 * 2);
        if (club) {
          bdX.fillStyle = (r + c) % 2 ? '#7c2d12' : '#92400e';
          if ((r * cols + c + Math.floor(t * 2)) % 11 === 0) bdX.fillStyle = '#b45309';
        } else {
          var colsArr = ['#0891b2', '#a21caf', '#ca8a04', '#16a34a', '#2563eb', '#db2777'];
          var idx = (r * 3 + c + Math.floor(t * (drop ? 6 : 2.4))) % colsArr.length;
          bdX.fillStyle = colsArr[idx];
          bdX.globalAlpha = .55 + Math.abs(Math.sin(t * 3 + r + c)) * .45;
        }
        bdX.beginPath(); bdX.moveTo(x0, y0); bdX.lineTo(x1, y0); bdX.lineTo(x2, y1); bdX.lineTo(x3, y1); bdX.closePath(); bdX.fill();
        bdX.globalAlpha = 1;
        bdX.strokeStyle = club ? 'rgba(0,0,0,.4)' : 'rgba(255,255,255,.5)'; bdX.lineWidth = 3; bdX.stroke();
      }
    }
    if (club) { // red carpet center
      bdX.fillStyle = 'rgba(185,28,28,.82)';
      bdX.beginPath(); bdX.moveTo(430, 528); bdX.lineTo(602, 528); bdX.lineTo(680, 944); bdX.lineTo(352, 944); bdX.closePath(); bdX.fill();
      bdX.strokeStyle = '#facc15'; bdX.lineWidth = 5; bdX.stroke();
    }
    var fg = bdX.createLinearGradient(0, 528, 0, 944);
    fg.addColorStop(0, 'rgba(0,0,0,.28)'); fg.addColorStop(.4, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,.34)');
    bdX.fillStyle = fg; bdX.fillRect(0, 528, 1032, 416);
    bdX.restore();
    bdX.strokeStyle = club ? '#f59e0b' : '#e879f9'; bdX.lineWidth = 6;
    bdX.beginPath(); bdX.moveTo(150, 528); bdX.lineTo(882, 528); bdX.lineTo(1010, 944); bdX.lineTo(22, 944); bdX.closePath(); bdX.stroke();
  }
  function bdDraw(t, dt) {
    var club = state.mode === 'club', drop = state.phase === 'drop';
    // ---- event reactions (presentation only)
    var kingName = state.king ? state.king.name : '';
    if (kingName && kingName !== bdPrevKing)
      bdSpawn(516, 300, 44, ['#facc15', '#fde047', '#ffffff', '#e879f9'], ['star', 'confetti', 'note'], 380);
    bdPrevKing = kingName;
    if (state.drops > bdPrevDrops)
      bdSpawn(516, 220, 90, ['#22d3ee', '#d946ef', '#facc15', '#4ade80', '#ec4899', '#ffffff'],
        ['confetti', 'star', 'note', 'heart'], 560);
    bdPrevDrops = state.drops;
    if (state.dancerOrder.length > bdPrevDancers)
      bdSpawn(516, 700, 16, ['#22d3ee', '#ffffff', '#f0abfc'], ['star', 'note'], 280);
    bdPrevDancers = state.dancerOrder.length;
    if (state.energy > bdPrevEnergy + 4)
      bdSpawn(180 + Math.random() * 672, 760, 7, ['#f0abfc', '#22d3ee', '#fde047'], ['note', 'heart'], 150);
    bdPrevEnergy = state.energy;
    if (drop && Math.random() < .55)
      bdSpawn(80 + Math.random() * 872, 140 + Math.random() * 240, 4,
        ['#22d3ee', '#d946ef', '#facc15', '#4ade80', '#ec4899'], ['confetti', 'star', 'note'], 240);
    if (Math.random() < .1)
      bdSpawn(90 + Math.random() * 852, 820, 1, ['#f0abfc', '#bae6fd'], ['note'], 60);

    bdBackground(t, club, drop);
    bdSpeaker(76, 392, t, club);
    bdSpeaker(956, 392, t, club);
    bdDJ(228, 438, t, club);
    // VIP lounge sign right-back
    bdPill(806, 428, club ? '🍸 VIP LOUNGE' : '★ VIP ZONE ★', club ? '#92400e' : '#701a75', '#fef3c7', 22);
    bdFloor(t, club, drop);
    // energy pill
    bdPill(150, 196, '⚡ ' + Math.min(100, Math.round(state.energy / SETTINGS.energyTarget * 100)) + '% ENERGY',
      drop ? '#f59e0b' : 'rgba(17,24,39,.85)', drop ? '#451a03' : '#fde047', 22);
    bdPill(150, 242, '🕺 ' + state.dancerOrder.length + ' dancers · 💥 ' + state.drops + ' drops',
      'rgba(17,24,39,.75)', '#ffffff', 19);

    // dancers sorted back-to-front; king sits on throne instead
    var list = state.dancerOrder.map(function (n) { return state.dancers[n]; })
      .filter(function (d) { return !(state.king && d.name === state.king.name); })
      .sort(function (a, b) { return a.y - b.y; });
    if (!list.length && !state.king) {
      bdPill(516, 730, '🪩 TYPE DANCE — your dancer drops in here!', 'rgba(17,24,39,.88)', '#ffffff', 28);
    }
    list.forEach(function (d) {
      var x = 84 + d.x / 100 * 864;
      var y = 636 + d.y / 100 * 272;
      var s = .64 + d.y / 100 * .38;
      bdSeatProp(d, x, y, s, t);
      bdDancer(d, x, y, s, t, { excited: drop });
    });
    bdThrone(t, club);
    bdDiscoBall(516, 150, 58, t, drop);
    // waiters with flaming orders for VIPs
    var tNow = Date.now();
    state.waiters.filter(function (w) { return tNow < w.until; }).slice(0, 3).forEach(function (w, i) {
      var d = state.dancers[w.forName];
      if (!d) return;
      var x = 84 + d.x / 100 * 864, y = 636 + d.y / 100 * 272;
      bdWaiter(Math.max(120, x - 188), y + 26, .8, t + i * 1.7);
    });
    bdDrawParts(dt);
  }
  var bdLast = Date.now();
  function bdLoop() {
    var n = Date.now(), dt = Math.min(.05, (n - bdLast) / 1000); bdLast = n;
    bdDraw((n - bdT0) / 1000, dt);
    requestAnimationFrame(bdLoop);
  }
  requestAnimationFrame(bdLoop);

})();

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "bd-scene", "cta": "bd-cta", "board": "bd-leaderboard", "colors": ["#e879f9", "#22d3ee", "#fde047", "#f472b6", "#a3e635"], "shape": "note", "scale": 494, "combo": "🪩 DANCE STREAK", "prompt": "💬 Type <b>DANCE</b> to join the floor — comments bust a move!<small>🎁 gifts buy seats up to the 👑 THRONE · fill energy for 💥 THE DROP</small>", "teach": ["💬 Type <b>DANCE</b> — your dancer hits the floor", "🪩 Comments make your dancer bust a move", "🎁 Large gift takes the 👑 THRONE — fill energy for THE DROP!"], "giftText": {"small": "⭐ {name} moves up a seat!", "medium": "🛋️ {name} takes a VIP seat!", "large": "👑 {name} CLAIMS THE THRONE!!"}, "socialText": {"share": "🪩 {name} brought friends to the party!", "follow": "✨ {name} joins the floor glowing!"},hero:function(s){return ['⚡ ENERGY TO THE DROP',Math.max(0,s.energyTarget-s.energy),'','🪩 '+s.dancers.length+' dancers · drops so far: '+s.drops+(s.king?' · 👑 '+s.king.name:'')]},tension:function(s){var pct=s.energy/s.energyTarget;if(s.phase!=='drop'&&pct>=0.85)return '💥 THE DROP IS COMING — KEEP CHATTING!';if(s.challengers.length&&s.king)return '👑 THRONE CHALLENGE: '+s.challengers[0].name+' vs '+s.king.name+'!';return null},recap:function(p,s){if(p.drops<s.drops)return '💥 RECAP: THE DROP #'+s.drops+'! '+s.dancers.length+' dancers went wild'+(s.king?' · 👑 '+s.king.name+' holds the throne':'');if(p.king&&s.king&&p.king.name!==s.king.name)return '👑 RECAP: '+s.king.name+' dethroned '+p.king.name+'! Throne changes: '+s.throneChanges;return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

