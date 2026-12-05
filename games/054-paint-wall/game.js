/* Paint Wall — a graffiti wall where the street artist sprays every
   gifter's name: tag, bubble, 3D gold or neon, by gift value.
   Commenters wait in the paint queue; gifts jump it and paint now. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '054-paint-wall',
    // Gift style thresholds (coins). Engine tiers: small 1-99, medium
    // 100-499, large 500+. Neon is the "very large" band on top.
    tagMaxCoins: 99,          // <= this: quick tag
    bubbleMaxCoins: 499,      // <= this: bubble letters
    neonMinCoins: 2000,       // >= this: neon glow + photo sticker
    photoStickerMinCoins: 500,// >= this: profile-photo sticker beside the name
    wallCapacity: 10,         // TEST-FRIENDLY so the harness completes a wall;
                              // real stream: 40 names per wall
    milestoneEvery: 5,        // TEST-FRIENDLY centrepiece cadence;
                              // real stream: every 25 names
    showcaseMs: 6000,         // wall-complete showcase (real stream: 10000)
    queuePaintIntervalMs: 2500, // TEST-FRIENDLY comment-queue paint rate;
                              // real stream: 10000 (one queued name per 10 s)
    commentQueueEnabled: true,
    commentCooldownMs: 8000,  // per-viewer cooldown between queue entries
    likesPerSplatter: 100,    // every N likes = one decorative splatter
    giftPaintGapMs: 700,      // FIFO gap between gift paintings (flood-safe)
    wallTheme: 'dusk-brick',  // cosmetic label; themes: dusk-brick (only build)
    leaderboardRows: 4
  };

  // ------------------------------------------------------------ state
  var state = {
    wallNumber: 1,
    pieces: [],               // {name, style, coins, star, highlight, photoUrl}
    queue: [],                // {name, photoUrl, kind} waiting commenters
    gifters: {},              // name -> {viewer, coins} this wall
    topGifter: null,          // {name, coins} crowned at last completion
    showcasing: false,
    showcaseEndsAt: 0,
    wallsCompleted: 0,
    centrepieces: 0,
    splatters: 0,
    paintCans: 0,             // join cosmetics at the wall base
    currentPainter: null,     // name being sprayed right now
    totalPainted: 0,
    totalLikes: 0, likeRemainder: 0,
    totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0, totalJoins: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var giftQueue = TikLive.createQueue({ minGapMs: SETTINGS.giftPaintGapMs });
  var cooldowns = TikLive.createCooldowns();
  var likeMeter = TikLive.createLikeMeter(800, function (batch) {
    state.likeRemainder += batch;
    while (state.likeRemainder >= SETTINGS.likesPerSplatter) {
      state.likeRemainder -= SETTINGS.likesPerSplatter;
      addSplatter();
    }
    renderHud();
  });

  var paintedEl = document.getElementById('pw-painted');
  var wallNumEl = document.getElementById('pw-wall-num');
  var queueCountEl = document.getElementById('pw-queue-count');
  var topEl = document.getElementById('pw-top');
  var piecesEl = document.getElementById('pw-pieces');
  var splattersEl = document.getElementById('pw-splatters');
  var queueListEl = document.getElementById('pw-queue-list');
  var currentEl = document.getElementById('pw-current');
  var cansEl = document.getElementById('pw-cans');
  var showcaseEl = document.getElementById('pw-showcase');
  var fxEl = document.getElementById('pw-fx');
  var progress = TikLive.progressBar('🧱 Wall progress');
  document.getElementById('pw-progress').appendChild(progress.root);
  document.getElementById('pw-feed').appendChild(feed.root);
  document.getElementById('pw-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function styleForCoins(coins) {
    if (coins >= SETTINGS.neonMinCoins) return 'neon';
    if (coins > SETTINGS.bubbleMaxCoins) return 'gold';
    if (coins > SETTINGS.tagMaxCoins) return 'bubble';
    return 'tag';
  }
  function styleLabel(style) {
    return { tag: 'a quick tag ✍️', bubble: 'BUBBLE letters 🫧', gold: '3D GOLD 🥇', neon: 'NEON with glow 🌈', highlight: 'a HIGHLIGHT piece ✨', star: 'a ⭐ STAR tag', queue: 'their queued tag 🎨' }[style] || style;
  }
  function hueFor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return h % 360;
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function sortedGifters() {
    return Object.keys(state.gifters).sort(function (a, b) {
      return state.gifters[b].coins - state.gifters[a].coins;
    });
  }
  function burst(emoji, n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'pw-burst';
          s.textContent = emoji;
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (6 + Math.random() * 55) + '%';
          s.style.fontSize = (40 + Math.random() * 44) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 130);
      })(i);
    }
  }
  function addSplatter() {
    state.splatters++;
    var s = document.createElement('span');
    s.className = 'pw-splatter';
    s.textContent = ['💦', '🎨', '✦', '●'][state.splatters % 4];
    s.style.left = (5 + Math.random() * 88) + '%';
    s.style.top = (8 + Math.random() * 78) + '%';
    s.style.color = 'hsl(' + ((state.splatters * 67) % 360) + ', 90%, 65%)';
    splattersEl.appendChild(s);
    feed.push({ viewer: null, text: '❤️ ' + SETTINGS.likesPerSplatter + ' likes — decorative splatter on the wall!' });
    TikLive.audio.pop();
  }

  // ------------------------------------------------------------ painting
  function paint(piece) {
    if (state.showcasing) { // hold paintings until the fresh wall fades in,
      // ahead of queued commenters but in arrival order among themselves
      var held = state.queue.filter(function (q) { return q.kind === 'held'; }).length;
      state.queue.splice(held, 0, { name: piece.name, photoUrl: piece.photoUrl, kind: 'held', piece: piece });
      renderQueue(); renderHud();
      return;
    }
    state.currentPainter = piece.name;
    state.pieces.push(piece);
    state.totalPainted++;
    renderPieces(); renderHud(); renderCurrent(piece);
    if (piece.style === 'neon') { burst('🌈', 8); TikLive.audio.fanfare(); }
    else if (piece.style === 'gold') { burst('✨', 6); TikLive.audio.chaChing(); }
    else TikLive.audio.pop();
    if (state.pieces.length % SETTINGS.milestoneEvery === 0 &&
        state.pieces.length < SETTINGS.wallCapacity) {
      state.centrepieces++;
      feed.push({ viewer: null, text: '🖼️ Milestone! The artist adds a mural centrepiece 🎭' });
      burst('🎭', 5);
      renderPieces();
    }
    if (state.pieces.length >= SETTINGS.wallCapacity) completeWall();
    save();
  }
  function completeWall() {
    var ranked = sortedGifters();
    state.topGifter = ranked.length
      ? { name: ranked[0], coins: state.gifters[ranked[0]].coins } : null;
    state.wallsCompleted++;
    state.showcasing = true;
    state.showcaseEndsAt = Date.now() + SETTINGS.showcaseMs;
    document.getElementById('pw-show-sub').textContent = state.topGifter
      ? '📸 Photo moment! Top gifter 👑 ' + state.topGifter.name + ' (' +
        TikLive.fmtNum(state.topGifter.coins) + ' coins) gets the golden crown tag!'
      : '📸 Photo moment! The whole wall, finished together!';
    showcaseEl.classList.remove('hidden');
    burst('🎉', 10);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🧱 WALL #' + state.wallNumber + ' COMPLETE! ' +
      (state.topGifter ? '👑 ' + state.topGifter.name + ' crowned top gifter!' : '') });
    renderHud(); save();
  }
  function freshWall() {
    state.wallNumber++;
    state.pieces = [];
    state.gifters = {};
    state.splatters = 0;
    state.showcasing = false;
    state.currentPainter = null;
    splattersEl.innerHTML = '';
    showcaseEl.classList.add('hidden');
    feed.push({ viewer: null, text: '🧱 Fresh wall #' + state.wallNumber + ' — who paints first?' });
    renderPieces(); renderHud(); renderLeaderboard(); renderCurrent(null);
    save();
  }
  function enqueueCommenter(ev, kind) {
    var name = ev.viewer.name;
    var already = state.queue.some(function (q) { return q.name === name; }) ||
      state.pieces.some(function (p) { return p.name === name; });
    if (already) return false;
    state.queue.push({ name: name, photoUrl: ev.viewer.photoUrl || '', kind: kind || 'comment' });
    renderQueue(); renderHud();
    return true;
  }
  function paintNextQueued() {
    if (state.showcasing || !state.queue.length) return;
    var next = state.queue.shift();
    if (next.piece) { paint(next.piece); }
    else {
      paint({ name: next.name, style: 'queue', coins: 0, star: false,
              highlight: false, photoUrl: next.photoUrl });
      feed.push({ viewer: { name: next.name, photoUrl: next.photoUrl },
                  text: '🎨 reached the front of the queue — name painted!' });
    }
    renderQueue(); renderHud();
  }

  // ------------------------------------------------------------ rendering
  function renderPieces() {
    var html = state.pieces.map(function (p, i) {
      var hue = hueFor(p.name);
      var rot = ((hue % 9) - 4);
      var sticker = (p.coins >= SETTINGS.photoStickerMinCoins)
        ? TikLive.avatarHTML({ name: p.name, photoUrl: p.photoUrl }, 54) : '';
      var badge = p.star ? ' ⭐' : (p.highlight ? ' ✨' : '');
      return '<span class="pw-piece pw-' + p.style + '" style="transform:rotate(' + rot +
        'deg);--pw-hue:' + hue + '">' + sticker +
        '<span class="pw-piece-name">' + TikLive.escapeHtml(p.name) + badge + '</span></span>';
    }).join('');
    if (state.centrepieces > 0 && state.pieces.length >= SETTINGS.milestoneEvery) {
      html += '<span class="pw-piece pw-centre">🎭 MURAL</span>';
    }
    piecesEl.innerHTML = html ||
      '<span class="pw-empty-wall">Blank brick… first gift paints the first name! 🎨</span>';
  }
  function renderQueue() {
    queueListEl.innerHTML = state.queue.length
      ? state.queue.slice(0, 10).map(function (q, i) {
          return '<span class="pw-queue-chip">' + (i + 1) + '. ' +
            TikLive.avatarHTML({ name: q.name, photoUrl: q.photoUrl }, 34) + ' ' +
            TikLive.escapeHtml(q.name) + '</span>';
        }).join(' ') + (state.queue.length > 10 ? ' <span class="pw-dim">+' + (state.queue.length - 10) + ' more</span>' : '')
      : 'Nobody waiting — comment to get in line!';
  }
  function renderCurrent(piece) {
    currentEl.innerHTML = piece
      ? '🧑‍🎨 Now spraying: <b>' + TikLive.escapeHtml(piece.name) + '</b> — ' + styleLabel(piece.style)
      : '🎨 Artist is warming up the cans…';
  }
  function renderLeaderboard() {
    board.render(sortedGifters().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var g = state.gifters[n];
      return { name: n, photoUrl: g.viewer.photoUrl || '', value: g.coins, color: TikLive.colorFor(n) };
    }));
  }
  function renderHud() {
    paintedEl.textContent = state.pieces.length + ' / ' + SETTINGS.wallCapacity;
    wallNumEl.textContent = '#' + state.wallNumber;
    queueCountEl.textContent = String(state.queue.length);
    var ranked = sortedGifters();
    topEl.textContent = ranked.length
      ? '👑 ' + ranked[0] + ' (' + TikLive.fmtNum(state.gifters[ranked[0]].coins) + ')'
      : (state.topGifter ? '👑 ' + state.topGifter.name : '—');
    progress.set(state.pieces.length, SETTINGS.wallCapacity);
    progress.setValueText(state.pieces.length + ' / ' + SETTINGS.wallCapacity +
      ' names · ' + state.splatters + ' splatters · wall #' + state.wallNumber);
    cansEl.textContent = '🧴'.repeat(Math.min(state.paintCans, 14)) +
      (state.paintCans > 14 ? ' +' + (state.paintCans - 14) : '');
  }
  function save() {
    store.save({
      wallNumber: state.wallNumber, pieces: state.pieces, queue: state.queue,
      gifters: Object.keys(state.gifters).map(function (n) {
        return { name: n, coins: state.gifters[n].coins };
      }),
      topGifter: state.topGifter, wallsCompleted: state.wallsCompleted,
      centrepieces: state.centrepieces, splatters: state.splatters,
      totalPainted: state.totalPainted, totalGifts: state.totalGifts,
      totalLikes: state.totalLikes
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.pieces)) return;
    state.wallNumber = saved.wallNumber || 1;
    state.pieces = saved.pieces;
    state.queue = Array.isArray(saved.queue) ? saved.queue : [];
    (saved.gifters || []).forEach(function (g) {
      state.gifters[g.name] = { viewer: TikLive.viewerFrom(g.name), coins: g.coins };
    });
    state.topGifter = saved.topGifter || null;
    state.wallsCompleted = saved.wallsCompleted || 0;
    state.centrepieces = saved.centrepieces || 0;
    state.splatters = saved.splatters || 0;
    state.totalPainted = saved.totalPainted || 0;
    state.totalGifts = saved.totalGifts || 0;
    state.totalLikes = saved.totalLikes || 0;
    if (state.pieces.length) feed.push({ viewer: null, text: '🧱 Wall restored — ' + state.pieces.length + ' names already up!' });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (!SETTINGS.commentQueueEnabled) return;
    if (!cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
    if (enqueueCommenter(ev, 'comment')) {
      feed.push({ viewer: ev.viewer, text: '⏳ joined the paint queue at #' + state.queue.length + '!' });
      TikLive.audio.beep(660, 90);
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    // FIFO queue: gift floods paint in arrival order, jumping commenters.
    giftQueue.push({
      run: function () {
        var name = ev.viewer.name;
        if (!state.gifters[name]) state.gifters[name] = { viewer: viewerObj(ev), coins: 0 };
        state.gifters[name].coins += ev.coins;
        state.gifters[name].viewer = viewerObj(ev);
        // A gifter waiting in the comment queue leaves it — they paint now.
        state.queue = state.queue.filter(function (q) { return q.name !== name; });
        var style = styleForCoins(ev.coins);
        paint({ name: name, style: style, coins: ev.coins, star: false,
                highlight: false, photoUrl: ev.viewer.photoUrl || '' });
        feed.push({ viewer: ev.viewer, text: '🎁 ' + TikLive.fmtNum(ev.coins) +
          ' coins — sprayed in ' + styleLabel(style) + '!' });
        if (style === 'neon') feed.push({ viewer: null, text: '🧑‍🎨 The artist bows — NEON piece! 🙌 crowd cheers!' });
        renderQueue(); renderLeaderboard(); renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    giftQueue.push({
      run: function () {
        state.queue = state.queue.filter(function (q) { return q.name !== ev.viewer.name; });
        paint({ name: ev.viewer.name, style: 'highlight', coins: 0, star: false,
                highlight: true, photoUrl: ev.viewer.photoUrl || '' });
        feed.push({ viewer: ev.viewer, text: '🔁 shared — name painted next in a HIGHLIGHT colour! ✨' });
        renderQueue(); renderHud(); save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    giftQueue.push({
      run: function () {
        state.queue = state.queue.filter(function (q) { return q.name !== ev.viewer.name; });
        paint({ name: ev.viewer.name, style: 'star', coins: 0, star: true,
                highlight: false, photoUrl: ev.viewer.photoUrl || '' });
        feed.push({ viewer: ev.viewer, text: '➕ followed — name painted with a ⭐ star badge!' });
        renderQueue(); renderHud(); save();
      }
    });
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    state.paintCans++;
    feed.push({ viewer: ev.viewer, text: 'arrived — a paint can appears at the wall base 🧴' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze painting + showcase
    if (state.showcasing && Date.now() >= state.showcaseEndsAt) freshWall();
  }, 250);
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    paintNextQueued();
  }, SETTINGS.queuePaintIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderPieces(); renderQueue(); renderLeaderboard(); renderHud(); renderCurrent(null);
  feed.push({ viewer: null, text: '🎨 Welcome to the Paint Wall! Gift to get your name sprayed — bigger gift, bolder style!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'paint me!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me next!' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ethan', photoUrl: '' }, count: 120 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 2500 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'queue me!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'wall looks sick' }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        wallNumber: state.wallNumber,
        painted: state.pieces.length,
        capacity: SETTINGS.wallCapacity,
        pieces: state.pieces.map(function (p) { return { name: p.name, style: p.style, coins: p.coins }; }),
        queue: state.queue.map(function (q) { return q.name; }),
        currentPainter: state.currentPainter,
        showcasing: state.showcasing,
        wallsCompleted: state.wallsCompleted,
        centrepieces: state.centrepieces,
        splatters: state.splatters,
        paintCans: state.paintCans,
        topGifter: state.topGifter,
        topGifters: sortedGifters().slice(0, 3).map(function (n) {
          return { name: n, coins: state.gifters[n].coins };
        }),
        totalPainted: state.totalPainted,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state.wallNumber = 1; state.pieces = []; state.queue = []; state.gifters = {};
      state.topGifter = null; state.showcasing = false; state.wallsCompleted = 0;
      state.centrepieces = 0; state.splatters = 0; state.paintCans = 0;
      state.currentPainter = null; state.totalPainted = 0;
      state.totalLikes = 0; state.likeRemainder = 0; state.totalGifts = 0;
      state.totalComments = 0; state.totalShares = 0; state.totalFollows = 0;
      state.totalJoins = 0;
      splattersEl.innerHTML = '';
      showcaseEl.classList.add('hidden');
      cooldowns.reset();
      store.clear();
      renderPieces(); renderQueue(); renderLeaderboard(); renderHud(); renderCurrent(null);
    }
  });
})();
