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
})();
