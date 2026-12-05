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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics.
  var pwCanvas = document.getElementById('pw-canvas');
  var pctx = pwCanvas.getContext('2d');
  var PWW = 1032, PWH = 1008;
  var pwParts = [], pwSeenAt = {}, pwSeen = { pieces: 0, splat: 0, showcase: false, wall: 1 };
  var PW_SLOTS = [
    [205, 296], [516, 296], [827, 296],
    [205, 432], [827, 432],
    [205, 568], [827, 568],
    [205, 700], [516, 700], [827, 700],
    [205, 296], [516, 432], [827, 568], [516, 568]
  ];
  function pwHash(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function pwPick(a, h, sh) { return a[(h >>> (sh || 0)) % a.length]; }
  function pwRR(x, y, w, h, r) { pctx.beginPath(); pctx.moveTo(x + r, y); pctx.arcTo(x + w, y, x + w, y + h, r); pctx.arcTo(x + w, y + h, x, y + h, r); pctx.arcTo(x, y + h, x, y, r); pctx.arcTo(x, y, x + w, y, r); pctx.closePath(); }
  function pwCirc(x, y, r, f) { pctx.beginPath(); pctx.arc(x, y, r, 0, 6.29); pctx.fillStyle = f; pctx.fill(); }
  function pwEll(x, y, rx, ry, f) { pctx.beginPath(); pctx.ellipse(x, y, rx, ry, 0, 0, 6.29); pctx.fillStyle = f; pctx.fill(); }
  function pwLine(x1, y1, x2, y2, w, c) { pctx.beginPath(); pctx.moveTo(x1, y1); pctx.lineTo(x2, y2); pctx.lineWidth = w; pctx.strokeStyle = c; pctx.lineCap = 'round'; pctx.stroke(); }
  function pwQuad(x1, y1, cx, cy, x2, y2, w, c) { pctx.beginPath(); pctx.moveTo(x1, y1); pctx.quadraticCurveTo(cx, cy, x2, y2); pctx.lineWidth = w; pctx.strokeStyle = c; pctx.lineCap = 'round'; pctx.stroke(); }
  var pwImg = {};
  function pwPhoto(url) { if (!url) return null; if (!pwImg[url]) { var im = new Image(); im.src = url; pwImg[url] = im; } var i2 = pwImg[url]; return (i2.complete && i2.naturalWidth > 0) ? i2 : null; }
  var PW_SKIN = ['#f6c99b', '#eeb287', '#d99a68', '#b97a4e', '#8d5a36', '#ffd9b3'];
  var PW_HAIR = ['#1c110a', '#2d1a10', '#0f0f14', '#4a2c14', '#7c3aed', '#0d9488'];
  var PW_OUT = [
    ['#db2777', '#fbbf24', '#1f2937'], ['#0d9488', '#fef3c7', '#134e4a'], ['#f97316', '#fff7ed', '#431407'],
    ['#2563eb', '#fde68a', '#172554'], ['#65a30d', '#fef9c3', '#1a2e05'], ['#c026d3', '#67e8f9', '#4a044e'],
    ['#dc2626', '#fff7ed', '#450a0a'], ['#facc15', '#db2777', '#422006']
  ];
  function pwPill(x, y, text, gold) {
    pctx.font = '800 20px system-ui, sans-serif';
    var w = Math.min(200, pctx.measureText(text).width + 26);
    pwRR(x - w / 2, y, w, 29, 14);
    pctx.fillStyle = gold ? 'rgba(146,64,14,.94)' : 'rgba(16,10,30,.85)'; pctx.fill();
    pctx.lineWidth = 2; pctx.strokeStyle = gold ? '#fbbf24' : 'rgba(253,224,71,.6)'; pctx.stroke();
    pctx.fillStyle = gold ? '#fde68a' : '#fff'; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
    pctx.save(); pctx.beginPath(); pctx.rect(x - w / 2 + 4, y, w - 8, 29); pctx.clip(); pctx.fillText(text, x, y + 15); pctx.restore();
  }
  function pwStar(x, y, r, col) {
    pctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) pctx.moveTo(px, py); else pctx.lineTo(px, py);
    }
    pctx.closePath(); pctx.fillStyle = col; pctx.fill();
  }
  function pwSplat(x, y, r, col, seed) {
    pctx.fillStyle = col;
    pctx.beginPath();
    for (var i = 0; i < 9; i++) {
      var a = i / 9 * 6.29, rr = r * (0.55 + ((seed >> (i % 8)) % 5) / 7);
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.8;
      if (i === 0) pctx.moveTo(px, py); else pctx.quadraticCurveTo(x + Math.cos(a - .35) * r * .4, y + Math.sin(a - .35) * r * .32, px, py);
    }
    pctx.closePath(); pctx.fill();
    for (var d = 0; d < 7; d++) {
      var da = (seed * (d + 3)) % 628 / 100, dr = r * (1.25 + (d % 3) * .35);
      pwCirc(x + Math.cos(da) * dr, y + Math.sin(da) * dr * .8, 2.5 + (d % 3), col);
    }
    pwLine(x + r * .3, y + r * .5, x + r * .3, y + r * 1.5, 4, col);
  }
  function pwConfetti(n, cx, cy) {
    var cols = ['#f472b6', '#fbbf24', '#2dd4bf', '#fb923c', '#38bdf8', '#a3e635'];
    for (var i = 0; i < n; i++) pwParts.push({ k: 'conf', x: cx + (Math.random() - .5) * 620, y: cy + (Math.random() - .5) * 120, vx: (Math.random() - .5) * 120, vy: 50 + Math.random() * 160, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 10, w: 9 + Math.random() * 9, h: 5 + Math.random() * 6, col: cols[i % cols.length], life: 2.6 + Math.random(), t: 0 });
  }
  // Detailed street person: artist (backwards cap, splattered hoodie,
  // mask at neck, spray can) or queue viewer (phone / wave / foot-tap).
  function pwPerson(x, feetY, s, name, t, phase, role, aim) {
    var h = pwHash(name);
    var skin = pwPick(PW_SKIN, h, 3), hair = pwPick(PW_HAIR, h, 7);
    var out = role === 'artist' ? ['#334155', '#f472b6', '#1e3a5f'] : PW_OUT[h % PW_OUT.length];
    var female = role === 'artist' ? false : (h % 2 === 0);
    var bob = role === 'artist' ? Math.abs(Math.sin(t * 2.6 + phase)) * 4 : Math.abs(Math.sin(t * 2 + phase)) * 3;
    var tap = role === 'queue' ? Math.max(0, Math.sin(t * 6 + phase)) * 7 : 0;
    var bow = aim && aim.bow ? Math.sin(Math.min(1, aim.bow) * Math.PI) * 0.34 : 0;
    pwEll(x, feetY + 6 * s, 44 * s, 10 * s, 'rgba(0,0,0,.45)');
    pctx.save(); pctx.translate(x, feetY - bob * s); pctx.rotate(bow); pctx.scale(s, s);
    var hipY = -74, shY = -120, headY = -150;
    // legs: jeans with paint splats
    pwLine(-11, hipY, -17, -8, 18, out[2]); pwLine(11, hipY, 17, -8 - tap, 18, out[2]);
    if (role === 'artist') for (var sp = 0; sp < 8; sp++) pwCirc(-20 + ((sp * 31 + h) % 42), hipY + 12 + ((sp * 19) % 48), 2.6, ['#f472b6', '#fbbf24', '#2dd4bf', '#fff'][sp % 4]);
    pwEll(-19, -4, 14, 6, '#fff7ed'); pwEll(19, -4 - tap, 14, 6, '#fff7ed');
    pctx.fillStyle = out[1]; pctx.fillRect(-30, -11, 20, 5); pctx.fillRect(9, -11 - tap, 20, 5);
    // torso: hoodie / tee
    pctx.beginPath(); pctx.moveTo(-21, hipY + 5); pctx.lineTo(-17, shY); pctx.quadraticCurveTo(0, shY - 9, 17, shY); pctx.lineTo(21, hipY + 5); pctx.closePath();
    pctx.fillStyle = out[0]; pctx.fill();
    pctx.save(); pctx.clip();
    if (role === 'artist') {
      for (var sp2 = 0; sp2 < 14; sp2++) pwCirc(-19 + ((sp2 * 23 + h) % 40), shY + 6 + ((sp2 * 29) % 46), 2.8, ['#f472b6', '#fbbf24', '#2dd4bf', '#a3e635', '#fff'][sp2 % 5]);
      pctx.strokeStyle = 'rgba(255,255,255,.35)'; pctx.lineWidth = 3; pctx.strokeRect(-14, hipY - 22, 28, 18);
      pwLine(-8, shY + 2, -11, shY + 24, 4, '#f8fafc'); pwLine(8, shY + 2, 11, shY + 24, 4, '#f8fafc');
      pwCirc(-11, shY + 26, 3.4, '#fbbf24'); pwCirc(11, shY + 26, 3.4, '#fbbf24');
    } else {
      pctx.beginPath(); pctx.moveTo(-21, shY + 26); pctx.lineTo(21, shY + 12); pctx.lineTo(21, shY + 30); pctx.lineTo(-21, shY + 44); pctx.closePath();
      pctx.fillStyle = out[1]; pctx.fill();
      pwStar(0, shY + 38, 10, 'rgba(255,255,255,.85)');
    }
    pctx.restore();
    pctx.fillStyle = 'rgba(0,0,0,.25)'; pctx.fillRect(-21, hipY - 2, 42, 7);
    // arms
    var sway = Math.sin(t * 2.2 + phase);
    var canTip = null;
    if (role === 'artist') {
      var ang = aim ? aim.angle : -2.4;
      var hx = Math.cos(ang) * 58, hy = shY + 14 + Math.sin(ang) * 58;
      pwQuad(-15, shY + 8, -34, shY + 34, -30, hipY + 12 + sway * 5, 13, out[0]);
      pwCirc(-30, hipY + 13 + sway * 5, 8, skin);
      pwQuad(-15, shY + 8, -30, shY + 22, -26, shY + 38, 15, out[0]); // sleeve hint
      pwQuad(15, shY + 8, 15 + Math.cos(ang) * 34, shY + 12 + Math.sin(ang) * 34, hx, hy, 13, skin);
      pwCirc(hx, hy, 9, skin);
      // spray can in hand
      pctx.save(); pctx.translate(hx, hy); pctx.rotate(ang + Math.PI / 2);
      pwRR(-9, -30, 18, 34, 4); pctx.fillStyle = aim ? aim.col : '#ec4899'; pctx.fill();
      pctx.fillStyle = 'rgba(255,255,255,.85)'; pctx.fillRect(-9, -18, 18, 9);
      pctx.fillStyle = '#d1d5db'; pctx.fillRect(-7, -38, 14, 9);
      pwCirc(0, -40, 4, '#374151');
      pctx.restore();
      canTip = { x: x + (hx + Math.cos(ang) * 42) * s, y: feetY - bob * s + (hy + Math.sin(ang) * 42) * s };
    } else if (h % 3 === 0) { // phone
      pwQuad(-15, shY + 8, -34, shY + 32, -14, hipY + 6, 12, skin);
      pwQuad(15, shY + 8, 36, shY + 26, 22, shY + 44, 12, skin);
      pwCirc(-14, hipY + 7, 8, skin); pwCirc(22, shY + 45, 8, skin);
      pctx.save(); pctx.translate(24, shY + 34); pctx.rotate(-0.18);
      pwRR(-11, -20, 22, 40, 5); pctx.fillStyle = '#111827'; pctx.fill();
      pwRR(-8, -16, 16, 30, 3); pctx.fillStyle = '#67e8f9'; pctx.fill();
      pwCirc(0, 17, 2.6, '#9ca3af'); pctx.restore();
    } else if (h % 3 === 1) { // wave
      pwQuad(-15, shY + 8, -36, shY + 30, -30, hipY + 10, 12, skin);
      pwQuad(15, shY + 8, 42, shY - 14, 46 + sway * 9, shY - 46, 12, skin);
      pwCirc(-30, hipY + 11, 8, skin); pwCirc(46 + sway * 9, shY - 48, 8.5, skin);
    } else { // arms crossed-ish, waiting
      pwQuad(-15, shY + 8, -34, shY + 34, 8, shY + 40, 12, skin);
      pwQuad(15, shY + 8, 34, shY + 34, -8, shY + 48, 12, skin);
      pwCirc(9, shY + 40, 8, skin); pwCirc(-9, shY + 48, 8, skin);
    }
    // neck + head
    pctx.fillStyle = skin; pctx.fillRect(-7, shY - 16, 14, 16);
    if (female) {
      pctx.beginPath(); pctx.moveTo(-27, headY - 14); pctx.quadraticCurveTo(-35, headY + 32, -23, shY + 22);
      pctx.quadraticCurveTo(-12, shY + 10, -13, headY + 8); pctx.lineTo(13, headY + 8);
      pctx.quadraticCurveTo(12, shY + 10, 23, shY + 22); pctx.quadraticCurveTo(35, headY + 32, 27, headY - 14);
      pctx.quadraticCurveTo(0, headY - 36, -27, headY - 14); pctx.closePath(); pctx.fillStyle = hair; pctx.fill();
    }
    pwCirc(0, headY, 27, skin);
    pwEll(-27, headY + 2, 6, 9, skin); pwEll(27, headY + 2, 6, 9, skin);
    pctx.beginPath(); pctx.arc(0, headY - 3, 27.5, Math.PI * 1.02, Math.PI * 1.98); pctx.quadraticCurveTo(0, headY - 35, -27, headY - 4); pctx.closePath(); pctx.fillStyle = hair; pctx.fill();
    if (role === 'artist') { // backwards cap + mask at neck
      pctx.beginPath(); pctx.arc(0, headY - 8, 28, Math.PI * 1.02, Math.PI * 1.98); pctx.quadraticCurveTo(0, headY - 42, -28, headY - 8); pctx.closePath();
      pctx.fillStyle = '#db2777'; pctx.fill();
      pwEll(34, headY - 16, 17, 6, '#be123c');
      pwCirc(0, headY - 36, 5, '#fbbf24');
      pctx.beginPath(); pctx.moveTo(-15, shY - 12); pctx.quadraticCurveTo(0, shY + 8, 15, shY - 12); pctx.quadraticCurveTo(0, shY - 2, -15, shY - 12); pctx.closePath();
      pctx.fillStyle = '#e0f2fe'; pctx.fill(); pctx.lineWidth = 2; pctx.strokeStyle = '#7dd3fc'; pctx.stroke();
    } else if (female && h % 3 === 0) {
      pwCirc(20, headY - 26, 10, hair); pwCirc(28, headY - 32, 5.5, out[1]);
    }
    var blink = ((t * 0.55 + phase) % 3.4) < 0.11;
    if (blink) { pctx.fillStyle = '#221610'; pctx.fillRect(-15, headY + 1, 9, 2.6); pctx.fillRect(6, headY + 1, 9, 2.6); }
    else {
      pwEll(-10.5, headY + 1, 3.4, 4.8, '#221610'); pwEll(10.5, headY + 1, 3.4, 4.8, '#221610');
      pwCirc(-9.4, headY - .8, 1.3, '#fff'); pwCirc(11.6, headY - .8, 1.3, '#fff');
    }
    pctx.beginPath(); pctx.moveTo(-15, headY - 8); pctx.quadraticCurveTo(-10, headY - 11.5, -5, headY - 8);
    pctx.moveTo(5, headY - 8); pctx.quadraticCurveTo(10, headY - 11.5, 15, headY - 8);
    pctx.lineWidth = 2.6; pctx.strokeStyle = 'rgba(34,22,16,.85)'; pctx.stroke();
    pwEll(-17, headY + 10, 6, 4, 'rgba(244,114,182,.5)'); pwEll(17, headY + 10, 6, 4, 'rgba(244,114,182,.5)');
    var excited = role === 'artist' || state.showcasing;
    if (excited) {
      pctx.beginPath(); pctx.ellipse(0, headY + 14, 7.5, 6.5, 0, 0, 6.29); pctx.fillStyle = '#7f1d2d'; pctx.fill();
      pctx.fillStyle = '#fff'; pctx.fillRect(-6, headY + 8.5, 12, 4);
    } else {
      pctx.beginPath(); pctx.arc(0, headY + 8, 9, .25, Math.PI - .25); pctx.lineWidth = 3.2; pctx.strokeStyle = '#8a3b2e'; pctx.stroke();
    }
    pctx.restore();
    return canTip;
  }
  function pwPiece(p, idx, t, nowMs) {
    var slot = PW_SLOTS[Math.min(idx, PW_SLOTS.length - 1)];
    var key = state.wallNumber + ':' + idx + ':' + p.name;
    if (!pwSeenAt[key]) pwSeenAt[key] = nowMs;
    var pop = Math.min(1, (nowMs - pwSeenAt[key]) / 420);
    var ease = 1 - Math.pow(1 - pop, 3);
    var hue = hueFor(p.name);
    var rot = ((hue % 9) - 4) * Math.PI / 180;
    var sizes = { tag: 52, queue: 54, bubble: 62, gold: 70, neon: 76, highlight: 58, star: 60 };
    var fs = sizes[p.style] || 54;
    var label = p.name;
    pctx.save(); pctx.translate(slot[0], slot[1]); pctx.rotate(rot); pctx.scale(0.6 + 0.4 * ease, 0.6 + 0.4 * ease);
    pctx.globalAlpha = 0.25 + 0.75 * ease;
    pctx.font = '900 italic ' + fs + 'px "Arial Black", system-ui, sans-serif';
    var tw = pctx.measureText(label).width;
    var stickerW = p.coins >= SETTINGS.photoStickerMinCoins ? 76 : 0;
    var maxW = 292 - stickerW;
    if (tw > maxW) { fs = Math.floor(fs * maxW / tw); pctx.font = '900 italic ' + fs + 'px "Arial Black", system-ui, sans-serif'; tw = pctx.measureText(label).width; }
    var tx = stickerW / 2;
    // paint halo + drips behind
    pctx.globalAlpha *= 0.5;
    pwSplat(tx - tw / 2 + 16, fs * 0.42, 15, 'hsl(' + hue + ',90%,60%)', hue);
    pwSplat(tx + tw / 2 - 10, -fs * 0.4, 11, 'hsl(' + ((hue + 60) % 360) + ',90%,65%)', hue + 7);
    pctx.globalAlpha = 0.25 + 0.75 * ease;
    pctx.textAlign = 'center'; pctx.textBaseline = 'middle'; pctx.lineJoin = 'round';
    if (p.style === 'highlight') {
      var hg = pctx.createLinearGradient(-tw / 2, 0, tw / 2, 0);
      hg.addColorStop(0, '#fde047'); hg.addColorStop(1, '#4ade80');
      pwRR(tx - tw / 2 - 20, -fs * 0.62, tw + 40, fs * 1.24, 16); pctx.fillStyle = hg; pctx.fill();
      pctx.fillStyle = '#111827'; pctx.fillText(label, tx, 2);
      pwStar(tx + tw / 2 + 8, -fs * 0.55, 13, '#fff7ed');
    } else if (p.style === 'bubble') {
      pctx.fillStyle = 'hsl(' + hue + ',90%,38%)'; pctx.fillText(label, tx + 6, 7);
      pctx.lineWidth = fs * 0.22; pctx.strokeStyle = 'hsl(' + hue + ',90%,45%)'; pctx.strokeText(label, tx, 0);
      pctx.fillStyle = '#ffffff'; pctx.fillText(label, tx, 0);
      pctx.fillStyle = 'rgba(255,255,255,.9)';
      pwCirc(tx - tw / 2 + 18, -fs * 0.3, 5, 'rgba(255,255,255,.95)');
      pwCirc(tx + tw / 4, -fs * 0.34, 4, 'rgba(255,255,255,.8)');
    } else if (p.style === 'gold') {
      for (var e = 6; e >= 1; e--) { pctx.fillStyle = e % 2 ? '#92400e' : '#78350f'; pctx.fillText(label, tx + e, e + 2); }
      var gg = pctx.createLinearGradient(0, -fs / 2, 0, fs / 2);
      gg.addColorStop(0, '#fff7cc'); gg.addColorStop(.45, '#fbbf24'); gg.addColorStop(.8, '#b45309'); gg.addColorStop(1, '#fde68a');
      pctx.fillStyle = gg; pctx.fillText(label, tx, 0);
      pctx.lineWidth = 2; pctx.strokeStyle = 'rgba(120,53,15,.8)'; pctx.strokeText(label, tx, 0);
      pwStar(tx - tw / 2 - 4, -fs * 0.45, 12 + Math.sin(t * 4 + idx) * 2.5, '#fef08a');
      pwStar(tx + tw / 2 + 6, fs * 0.3, 9, '#fde68a');
    } else if (p.style === 'neon') {
      var flick = (Math.sin(t * 22 + idx * 3) > 0.96) ? 0.45 : 1;
      pctx.save(); pctx.globalAlpha *= flick;
      pctx.shadowColor = 'hsl(' + hue + ',100%,60%)'; pctx.shadowBlur = 34;
      pctx.lineWidth = 5; pctx.strokeStyle = 'hsl(' + hue + ',100%,72%)'; pctx.strokeText(label, tx, 0);
      pctx.shadowBlur = 18; pctx.fillStyle = '#ffffff'; pctx.fillText(label, tx, 0);
      pctx.restore();
      var ng = pctx.createRadialGradient(tx, 0, 8, tx, 0, 190);
      ng.addColorStop(0, 'hsla(' + hue + ',100%,60%,.20)'); ng.addColorStop(1, 'hsla(' + hue + ',100%,60%,0)');
      pctx.fillStyle = ng; pctx.fillRect(tx - 200, -95, 400, 190);
    } else if (p.style === 'star') {
      pctx.shadowColor = 'rgba(250,204,21,.9)'; pctx.shadowBlur = 20;
      pctx.fillStyle = '#451a03'; pctx.fillText(label, tx + 4, 5);
      pctx.fillStyle = '#fef08a'; pctx.fillText(label, tx, 0);
      pctx.shadowBlur = 0;
      pwStar(tx - tw / 2 - 16, -fs * 0.3, 17, '#facc15');
    } else { // tag / queue
      pctx.fillStyle = 'rgba(0,0,0,.65)'; pctx.fillText(label, tx + 4, 5);
      pctx.fillStyle = 'hsl(' + hue + ',95%,72%)'; pctx.fillText(label, tx, 0);
      pctx.beginPath(); pctx.moveTo(tx - tw / 2, fs * 0.52);
      pctx.quadraticCurveTo(tx, fs * 0.78, tx + tw / 2 + 14, fs * 0.4);
      pctx.lineWidth = 6; pctx.strokeStyle = 'hsl(' + hue + ',95%,65%)'; pctx.lineCap = 'round'; pctx.stroke();
      pwLine(tx - tw / 4, fs * 0.55, tx - tw / 4, fs * 0.95, 4.5, 'hsl(' + hue + ',95%,65%)');
    }
    // photo sticker
    if (stickerW) {
      var sx = -tw / 2 - 42;
      pctx.save(); pctx.translate(sx, 0); pctx.rotate(-0.1);
      pwCirc(0, 0, 34, '#ffffff');
      var photo = pwPhoto(p.photoUrl);
      if (photo) {
        pctx.save(); pctx.beginPath(); pctx.arc(0, 0, 29, 0, 6.29); pctx.clip(); pctx.drawImage(photo, -29, -29, 58, 58); pctx.restore();
      } else {
        pwCirc(0, 0, 29, 'hsl(' + hue + ',75%,55%)');
        pctx.font = '900 30px system-ui, sans-serif'; pctx.fillStyle = '#fff'; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
        pctx.fillText(p.name.charAt(0).toUpperCase(), 0, 2);
      }
      pwStar(24, -26, 11, '#fbbf24');
      pctx.restore();
    }
    pctx.restore();
    return slot;
  }
  function pwMural(t) {
    var cx = 516, cy = 500;
    var g = pctx.createRadialGradient(cx - 30, cy - 40, 12, cx, cy, 118);
    g.addColorStop(0, '#f0abfc'); g.addColorStop(.55, '#c026d3'); g.addColorStop(1, '#6d28d9');
    pwCirc(cx, cy, 112, g);
    pctx.save(); pctx.beginPath(); pctx.arc(cx, cy, 112, 0, 6.29); pctx.clip();
    for (var ray = 0; ray < 12; ray++) {
      var a = ray / 12 * 6.29 + t * 0.06;
      pctx.beginPath(); pctx.moveTo(cx, cy);
      pctx.lineTo(cx + Math.cos(a) * 130, cy + Math.sin(a) * 130);
      pctx.lineTo(cx + Math.cos(a + .26) * 130, cy + Math.sin(a + .26) * 130);
      pctx.closePath(); pctx.fillStyle = ray % 2 ? 'rgba(251,191,36,.34)' : 'rgba(255,255,255,.10)'; pctx.fill();
    }
    pctx.restore();
    pctx.beginPath(); pctx.arc(cx, cy, 112, 0, 6.29); pctx.lineWidth = 5; pctx.setLineDash([14, 10]);
    pctx.strokeStyle = '#fde68a'; pctx.stroke(); pctx.setLineDash([]);
    // sun face
    var sg = pctx.createRadialGradient(cx - 16, cy - 34, 8, cx, cy - 12, 66);
    sg.addColorStop(0, '#fef9c3'); sg.addColorStop(1, '#f59e0b');
    pwCirc(cx, cy - 14, 58, sg);
    for (var r2 = 0; r2 < 12; r2++) {
      var a2 = r2 / 12 * 6.29 + Math.sin(t * 1.4) * .05;
      pwLine(cx + Math.cos(a2) * 62, cy - 14 + Math.sin(a2) * 62, cx + Math.cos(a2) * 80, cy - 14 + Math.sin(a2) * 80, 7, '#fbbf24');
    }
    var blink = (t % 3.6) < 0.12;
    if (blink) { pctx.fillStyle = '#451a03'; pctx.fillRect(cx - 30, cy - 24, 16, 4); pctx.fillRect(cx + 14, cy - 24, 16, 4); }
    else { pwEll(cx - 22, cy - 22, 6, 8, '#451a03'); pwEll(cx + 22, cy - 22, 6, 8, '#451a03'); pwCirc(cx - 20, cy - 25, 2.2, '#fff'); pwCirc(cx + 24, cy - 25, 2.2, '#fff'); }
    pwEll(cx - 36, cy - 2, 11, 7, 'rgba(244,114,182,.75)'); pwEll(cx + 36, cy - 2, 11, 7, 'rgba(244,114,182,.75)');
    pctx.beginPath(); pctx.arc(cx, cy - 8, 22, .2, Math.PI - .2); pctx.lineWidth = 6; pctx.strokeStyle = '#92400e'; pctx.lineCap = 'round'; pctx.stroke();
    pwCirc(cx, cy - 46, 6, '#e11d48');
    pctx.font = '900 34px system-ui, sans-serif'; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
    pctx.fillStyle = 'rgba(0,0,0,.45)'; pctx.fillText('★ MURAL ★', cx + 3, cy + 82);
    pctx.fillStyle = '#ffffff'; pctx.fillText('★ MURAL ★', cx, cy + 79);
    // little birds
    [[cx - 88, cy - 74], [cx + 84, cy - 88]].forEach(function (bp, bi) {
      var flap = Math.sin(t * 6 + bi * 2) * 6;
      pctx.beginPath(); pctx.moveTo(bp[0] - 16, bp[1] + flap); pctx.quadraticCurveTo(bp[0] - 5, bp[1] - 8, bp[0], bp[1]);
      pctx.quadraticCurveTo(bp[0] + 5, bp[1] - 8, bp[0] + 16, bp[1] + flap);
      pctx.lineWidth = 4; pctx.strokeStyle = '#fff7ed'; pctx.stroke();
    });
  }
  function pwDraw(nowMs) {
    var t = nowMs / 1000;
    // event reactions (presentation only)
    if (state.wallNumber !== pwSeen.wall) { pwSeenAt = {}; pwSeen.wall = state.wallNumber; pwSeen.pieces = 0; }
    if (state.pieces.length > pwSeen.pieces) {
      var lp = state.pieces[state.pieces.length - 1];
      var lslot = PW_SLOTS[Math.min(state.pieces.length - 1, PW_SLOTS.length - 1)];
      for (var i = 0; i < 16; i++) pwParts.push({ k: 'mist', x: lslot[0] + (Math.random() - .5) * 190, y: lslot[1] + (Math.random() - .5) * 80, vx: (Math.random() - .5) * 46, vy: -14 - Math.random() * 34, life: .9, t: 0, r: 3 + Math.random() * 6, col: 'hsl(' + hueFor(lp.name) + ',95%,70%)' });
      if (lp.style === 'neon' || lp.style === 'gold') pwConfetti(36, lslot[0], lslot[1] - 40);
      pwSeen.pieces = state.pieces.length;
    }
    if (state.splatters > pwSeen.splat) { pwConfetti(14, NLW_X(), 430); pwSeen.splat = state.splatters; }
    function NLW_X() { return 200 + Math.random() * 630; }
    if (state.showcasing && !pwSeen.showcase) pwConfetti(90, PWW / 2, 300);
    pwSeen.showcase = state.showcasing;
    if (state.showcasing && Math.random() < 0.16) pwParts.push({ k: 'flash', x: 90 + Math.random() * (PWW - 180), y: 260 + Math.random() * 480, life: .32, t: 0, r: 60 + Math.random() * 80 });

    // ---- dusk sky + skyline
    var g = pctx.createLinearGradient(0, 0, 0, 240);
    g.addColorStop(0, '#1e1b4b'); g.addColorStop(.55, '#6d28d9'); g.addColorStop(.85, '#c2410c'); g.addColorStop(1, '#f59e0b');
    pctx.fillStyle = g; pctx.fillRect(0, 0, PWW, 248);
    for (var st = 0; st < 46; st++) {
      var sx2 = (st * 173) % PWW, sy2 = (st * 61) % 130;
      pctx.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * 1.6 + st));
      pwCirc(sx2, sy2 + 8, st % 5 === 0 ? 2.6 : 1.6, '#fff'); pctx.globalAlpha = 1;
    }
    // moon
    pwCirc(936, 66, 34, '#fef9c3'); pwCirc(920, 56, 30, '#2a2160');
    pwCirc(946, 78, 5, 'rgba(217,180,90,.6)'); pwCirc(928, 88, 4, 'rgba(217,180,90,.5)');
    // skyline silhouette
    var buildings = [[-10, 92, 120], [104, 64, 150], [184, 96, 104], [286, 58, 168], [356, 88, 122], [452, 66, 146], [528, 100, 96], [636, 60, 158], [708, 90, 112], [806, 70, 138], [886, 96, 108], [978, 66, 128]];
    buildings.forEach(function (b, bi) {
      pctx.fillStyle = bi % 2 ? '#241445' : '#1b0f38';
      pctx.fillRect(b[0], 248 - b[2], b[1], b[2]);
      pctx.fillRect(b[0] + b[1] * .3, 248 - b[2] - 14, b[1] * .4, 14);
      for (var wy = 0; wy < Math.floor(b[2] / 26); wy++) for (var wx = 0; wx < Math.floor(b[1] / 24); wx++) {
        var lit = ((bi * 31 + wy * 7 + wx * 13) % 5) < 2;
        pctx.fillStyle = lit ? 'rgba(253,224,71,.92)' : 'rgba(255,255,255,.13)';
        pctx.fillRect(b[0] + 9 + wx * 24, 248 - b[2] + 14 + wy * 26, 12, 15);
      }
    });
    // water tower + antenna
    pctx.fillStyle = '#1b0f38';
    pctx.beginPath(); pctx.moveTo(596, 66); pctx.lineTo(652, 66); pctx.lineTo(642, 116); pctx.lineTo(606, 116); pctx.closePath(); pctx.fill();
    pctx.beginPath(); pctx.moveTo(592, 66); pctx.lineTo(624, 40); pctx.lineTo(656, 66); pctx.closePath(); pctx.fill();
    pwLine(610, 116, 602, 150, 6, '#1b0f38'); pwLine(638, 116, 646, 150, 6, '#1b0f38');
    pwLine(322, 80, 322, 34, 5, '#1b0f38');
    if (Math.sin(t * 2.4) > 0.2) pwCirc(322, 30, 6, '#ef4444');
    // power lines
    for (var pl = 0; pl < 2; pl++) {
      pctx.beginPath(); pctx.moveTo(-10, 96 + pl * 26);
      pctx.quadraticCurveTo(260, 150 + pl * 26, 520, 104 + pl * 26);
      pctx.quadraticCurveTo(780, 156 + pl * 26, 1042, 100 + pl * 26);
      pctx.lineWidth = 3; pctx.strokeStyle = 'rgba(10,6,26,.75)'; pctx.stroke();
    }
    [[196, 128], [238, 136], [742, 132]].forEach(function (bp) {
      pctx.beginPath(); pctx.ellipse(bp[0], bp[1], 13, 9, 0, 0, 6.29); pctx.fillStyle = '#140b2e'; pctx.fill();
      pwCirc(bp[0] + 12, bp[1] - 7, 6.5, '#140b2e');
      pctx.beginPath(); pctx.moveTo(bp[0] + 17, bp[1] - 7); pctx.lineTo(bp[0] + 26, bp[1] - 4); pctx.lineTo(bp[0] + 17, bp[1] - 2); pctx.closePath(); pctx.fill();
      pwLine(bp[0] - 10, bp[1] + 2, bp[0] - 24, bp[1] + 10, 5, '#140b2e');
    });
    // ---- brick wall
    var wallX = 52, wallY = 208, wallW = 928, wallH = 592;
    pctx.fillStyle = 'rgba(0,0,0,.4)'; pwRR(wallX + 10, wallY + 16, wallW, wallH, 18); pctx.fill();
    pctx.save(); pwRR(wallX, wallY, wallW, wallH, 16); pctx.clip();
    pctx.fillStyle = '#5b2320'; pctx.fillRect(wallX, wallY, wallW, wallH);
    var brickCols = ['#8a3324', '#7f2d22', '#93392a', '#84352a', '#77291f', '#8f3a2b'];
    for (var row = 0; row < 17; row++) {
      var by = wallY + row * 36, off = row % 2 ? -58 : 0;
      for (var col = 0; col < 9; col++) {
        var bx3 = wallX + off + col * 116;
        pctx.fillStyle = brickCols[(row * 7 + col * 3) % brickCols.length];
        pwRR(bx3 + 3, by + 3, 110, 30, 5); pctx.fill();
        pctx.fillStyle = 'rgba(255,220,190,.10)'; pctx.fillRect(bx3 + 3, by + 3, 110, 7);
        pctx.fillStyle = 'rgba(0,0,0,.16)'; pctx.fillRect(bx3 + 3, by + 26, 110, 7);
        if ((row * 11 + col * 5) % 9 === 0) { pctx.fillStyle = 'rgba(0,0,0,.2)'; pctx.fillRect(bx3 + 18, by + 10, 34, 12); }
      }
    }
    // grime, cracks, faded ghost graffiti
    var wg = pctx.createLinearGradient(0, wallY, 0, wallY + wallH);
    wg.addColorStop(0, 'rgba(255,170,90,.14)'); wg.addColorStop(.5, 'rgba(0,0,0,0)'); wg.addColorStop(1, 'rgba(0,0,0,.42)');
    pctx.fillStyle = wg; pctx.fillRect(wallX, wallY, wallW, wallH);
    pctx.strokeStyle = 'rgba(30,10,8,.55)'; pctx.lineWidth = 2.5;
    [[150, 250, 178, 330, 162, 410], [880, 300, 852, 392, 876, 470], [470, 720, 500, 660, 486, 600]].forEach(function (ck) {
      pctx.beginPath(); pctx.moveTo(ck[0], ck[1]); pctx.lineTo(ck[2], ck[3]); pctx.lineTo(ck[4], ck[5]); pctx.stroke();
    });
    pctx.globalAlpha = 0.16; pctx.lineWidth = 9; pctx.strokeStyle = '#67e8f9';
    pctx.beginPath(); pctx.arc(150, 640, 56, .4, 5.4); pctx.stroke();
    pctx.strokeStyle = '#f9a8d4'; pctx.beginPath(); pctx.arc(892, 640, 48, 2.6, 8.2); pctx.stroke();
    pwStar(516, 252, 26, 'rgba(253,224,71,.5)');
    pctx.globalAlpha = 1;
    // ivy corners
    [[wallX + 6, wallY + 4, 1], [wallX + wallW - 6, wallY + 4, -1]].forEach(function (iv) {
      for (var lf = 0; lf < 30; lf++) {
        var lx = iv[0] + iv[2] * ((lf * 47) % 120), ly = iv[1] + ((lf * 61) % 190);
        pctx.save(); pctx.translate(lx, ly); pctx.rotate(lf * 1.3);
        pctx.beginPath(); pctx.ellipse(0, 0, 13, 7, 0, 0, 6.29);
        pctx.fillStyle = lf % 3 ? 'rgba(22,101,52,.92)' : 'rgba(34,139,74,.92)'; pctx.fill(); pctx.restore();
      }
    });
    // house doodles along the base
    pctx.font = 'italic 800 25px system-ui, sans-serif'; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
    pctx.fillStyle = 'rgba(255,255,255,.55)';
    pctx.fillText('✦ house doodle 🤖', 205, 772);
    pctx.fillText('♡ street crew 🤖', 516, 772);
    pctx.fillText('★ dusk crew 🤖', 827, 772);
    // like splatters (deterministic)
    for (var s2 = 0; s2 < state.splatters; s2++) {
      var sh2 = pwHash('splat' + s2 + ':' + state.wallNumber);
      pwSplat(110 + sh2 % 810, 262 + (sh2 >> 4) % 480, 17 + sh2 % 13, 'hsl(' + ((s2 * 67) % 360) + ',90%,62%)', sh2);
    }
    // mural centrepiece + pieces
    if (state.centrepieces > 0 && state.pieces.length >= SETTINGS.milestoneEvery) pwMural(t);
    if (!state.pieces.length) {
      pctx.font = '900 italic 40px system-ui, sans-serif'; pctx.textAlign = 'center';
      pctx.fillStyle = 'rgba(255,255,255,.72)';
      pctx.fillText('Blank brick…', PWW / 2, 452);
      pctx.font = '800 30px system-ui, sans-serif'; pctx.fillStyle = 'rgba(253,224,71,.85)';
      pctx.fillText('first gift paints the first name! 🎨', PWW / 2, 502);
    }
    state.pieces.forEach(function (p, idx) { pwPiece(p, idx, t, nowMs); });
    pctx.restore();
    // coping stones + wall frame
    for (var cp = 0; cp < 12; cp++) {
      pwRR(wallX - 6 + cp * 79, wallY - 22, 74, 28, 7);
      pctx.fillStyle = cp % 2 ? '#6b4a3f' : '#7a5546'; pctx.fill();
      pctx.fillStyle = 'rgba(255,220,190,.16)'; pctx.fillRect(wallX - 6 + cp * 79, wallY - 22, 74, 7);
    }
    pwRR(wallX, wallY, wallW, wallH, 16); pctx.lineWidth = 4; pctx.strokeStyle = 'rgba(0,0,0,.55)'; pctx.stroke();
    // streetlights washing the wall
    [[34, 1], [998, -1]].forEach(function (lamp) {
      pwLine(lamp[0], 800, lamp[0], 300, 11, '#1f2937');
      pwQuad(lamp[0], 300, lamp[0] + lamp[1] * 40, 266, lamp[0] + lamp[1] * 66, 284, 10, '#1f2937');
      var lx2 = lamp[0] + lamp[1] * 70;
      var lg = pctx.createRadialGradient(lx2, 300, 6, lx2, 300, 230);
      lg.addColorStop(0, 'rgba(253,224,71,.5)'); lg.addColorStop(1, 'rgba(253,224,71,0)');
      pctx.fillStyle = lg; pctx.fillRect(lx2 - 230, 70, 460, 460);
      pwEll(lx2, 292, 24, 13, '#374151'); pwCirc(lx2, 300, 11, '#fde68a');
    });
    // ---- street foreground
    var sg2 = pctx.createLinearGradient(0, 800, 0, PWH);
    sg2.addColorStop(0, '#44403c'); sg2.addColorStop(1, '#1c1917');
    pctx.fillStyle = sg2; pctx.fillRect(0, 800, PWW, PWH - 800);
    pctx.fillStyle = '#57534e'; pctx.fillRect(0, 800, PWW, 16);
    for (var slab = 0; slab < 7; slab++) pwLine(slab * 160 - 30, 816, slab * 190 - 90, PWH, 4, 'rgba(0,0,0,.4)');
    pwLine(0, 884, PWW, 884, 4, 'rgba(0,0,0,.35)'); pwLine(0, 952, PWW, 952, 4, 'rgba(0,0,0,.3)');
    // puddle with neon reflection
    pwEll(560, 962, 150, 24, 'rgba(56,89,199,.4)');
    pwEll(520, 958, 70, 9, 'rgba(244,114,182,.4)'); pwEll(612, 968, 52, 7, 'rgba(45,212,191,.4)');
    pwEll(560, 962, 120, 16, 'rgba(253,224,71,.14)');
    // paint cans along the base (join cosmetics) + palette cans
    var canCols = ['#ec4899', '#f59e0b', '#22d3ee', '#a3e635', '#a78bfa', '#f87171', '#facc15', '#2dd4bf'];
    var nCans = 5 + Math.min(state.paintCans, 9);
    for (var cn = 0; cn < nCans; cn++) {
      var cx2 = 430 + cn * 34, cy2 = 856 - (cn % 2) * 5;
      pwEll(cx2, cy2 + 4, 15, 4.5, 'rgba(0,0,0,.45)');
      pwRR(cx2 - 12, cy2 - 34, 24, 36, 4); pctx.fillStyle = canCols[cn % canCols.length]; pctx.fill();
      pctx.fillStyle = 'rgba(255,255,255,.88)'; pctx.fillRect(cx2 - 12, cy2 - 22, 24, 10);
      pctx.fillStyle = '#d1d5db'; pctx.fillRect(cx2 - 9, cy2 - 41, 18, 8);
      pwCirc(cx2, cy2 - 43, 3.6, '#374151');
    }
    // boombox
    pwRR(648, 896, 118, 66, 12); pctx.fillStyle = '#1f2937'; pctx.fill();
    pctx.lineWidth = 3; pctx.strokeStyle = 'rgba(253,224,71,.6)'; pctx.stroke();
    pwCirc(680, 932, 21, '#0d0a1a'); pwCirc(680, 932, 9, '#4b5563');
    pwCirc(734, 932, 21, '#0d0a1a'); pwCirc(734, 932, 9, '#4b5563');
    pwRR(694, 906, 26, 16, 3); pctx.fillStyle = '#67e8f9'; pctx.fill();
    pwQuad(664, 896, 707, 862, 750, 896, 7, '#374151');
    pwLine(758, 900, 812, 836, 4, '#9ca3af'); pwCirc(814, 834, 5, '#f472b6');
    for (var nt = 0; nt < 3; nt++) {
      pctx.font = '900 ' + (24 + nt * 5) + 'px system-ui, sans-serif'; pctx.textAlign = 'center';
      pctx.fillStyle = ['#f9a8d4', '#fde68a', '#67e8f9'][nt];
      pctx.globalAlpha = 0.55 + 0.4 * Math.sin(t * 3 + nt * 2);
      pctx.fillText('♪', 684 + nt * 34 + Math.sin(t * 2 + nt) * 7, 868 - nt * 24 - (t * 14 + nt * 30) % 36);
      pctx.globalAlpha = 1;
    }
    // crate + traffic cone props
    pwEll(392, 968, 62, 12, 'rgba(0,0,0,.4)');
    pwRR(344, 896, 96, 70, 8); pctx.fillStyle = '#92600f'; pctx.fill();
    pctx.lineWidth = 4; pctx.strokeStyle = '#6b4508'; pctx.stroke();
    pwLine(344, 896, 440, 966, 6, '#6b4508'); pwLine(440, 896, 344, 966, 6, '#6b4508');
    pwSplat(392, 930, 15, 'rgba(236,72,153,.85)', 41);
    pwEll(512, 972, 44, 10, 'rgba(0,0,0,.4)');
    pctx.beginPath(); pctx.moveTo(512, 884); pctx.lineTo(540, 968); pctx.lineTo(484, 968); pctx.closePath();
    pctx.fillStyle = '#ea580c'; pctx.fill();
    pctx.fillStyle = '#fff7ed'; pctx.fillRect(497, 924, 30, 15);
    pwRR(476, 962, 72, 12, 5); pctx.fillStyle = '#c2410c'; pctx.fill();
    // queue viewers waiting (foreground left)
    var queueShown = state.queue.slice(0, 3);
    queueShown.forEach(function (q, qi) {
      var qx = 118 + qi * 128, qy = 966;
      pwPerson(qx, qy, 0.94, q.name, t, qi * 1.9, 'queue', null);
      pwPill(qx, qy + 2, (qi + 1) + '. ' + q.name, qi === 0);
    });
    if (!queueShown.length) {
      // house crew kid watching with a can
      pwPerson(150, 966, 0.94, 'Street Crew', t, 0.7, 'queue', null);
      pwPill(150, 970, 'street crew 🤖', false);
    }
    // ---- scaffold + artist (foreground right)
    var scX = 902, plankY = 884;
    pctx.strokeStyle = '#78716c'; pctx.lineWidth = 9; pctx.lineCap = 'round';
    [[scX - 74, plankY, scX - 84, 972], [scX + 74, plankY, scX + 84, 972],
     [scX - 84, 972, scX + 74, plankY], [scX + 84, 972, scX - 74, plankY]].forEach(function (ln) {
      pctx.beginPath(); pctx.moveTo(ln[0], ln[1]); pctx.lineTo(ln[2], ln[3]); pctx.stroke();
    });
    pwRR(scX - 96, plankY - 14, 192, 18, 6); pctx.fillStyle = '#a16207'; pctx.fill();
    pctx.fillStyle = 'rgba(0,0,0,.25)';
    for (var wd = 0; wd < 5; wd++) pctx.fillRect(scX - 96 + wd * 40, plankY - 14, 4, 18);
    [[scX - 84], [scX + 84]].forEach(function (wh) {
      pwCirc(wh[0], 984, 17, '#1f2937'); pwCirc(wh[0], 984, 7, '#9ca3af');
    });
    // ladder rungs on scaffold side
    for (var rg = 0; rg < 3; rg++) pwLine(scX - 88, 918 + rg * 26, scX - 58, 918 + rg * 26, 7, '#a8a29e');
    // aim the spray at the latest piece (or idle at the doodles)
    var lastPiece = state.pieces[state.pieces.length - 1];
    var lastKey = lastPiece ? state.wallNumber + ':' + (state.pieces.length - 1) + ':' + lastPiece.name : null;
    var sincePaint = lastKey && pwSeenAt[lastKey] ? nowMs - pwSeenAt[lastKey] : 99999;
    var target = lastPiece ? PW_SLOTS[Math.min(state.pieces.length - 1, PW_SLOTS.length - 1)] : [700, 760];
    var artistX = scX, artistFeet = plankY - 14, artistS = 1.28;
    var shoulderX = artistX + 15 * artistS, shoulderY = artistFeet - 106 * artistS;
    var aimAngle = Math.atan2(target[1] - shoulderY, target[0] - shoulderX) + Math.sin(t * 7) * 0.05;
    var spraying = sincePaint < 2400 || (!lastPiece && (t % 5) < 1.6);
    var bowK = (lastPiece && lastPiece.style === 'neon' && sincePaint < 2600) ? sincePaint / 2600 : 0;
    var canTip = pwPerson(artistX, artistFeet, artistS, 'The Artist', t, 2.6, 'artist', {
      angle: spraying ? aimAngle : -0.7 + Math.sin(t * 2.2) * 0.24,
      col: lastPiece ? 'hsl(' + hueFor(lastPiece.name) + ',90%,58%)' : '#ec4899',
      bow: bowK
    });
    pwPill(artistX, plankY + 16, '🧑‍🎨 the artist', state.showcasing);
    if (spraying && canTip) {
      for (var mi = 0; mi < 2; mi++) {
        var spread = (Math.random() - .5) * 0.22;
        var sp = 330 + Math.random() * 190;
        pwParts.push({ k: 'mist', x: canTip.x, y: canTip.y, vx: Math.cos(aimAngle + spread) * sp, vy: Math.sin(aimAngle + spread) * sp, life: .42, t: 0, r: 3 + Math.random() * 5, col: lastPiece ? 'hsl(' + hueFor(lastPiece.name) + ',95%,72%)' : 'rgba(244,114,182,.8)' });
      }
      pctx.save(); pctx.globalAlpha = 0.16;
      pctx.beginPath(); pctx.moveTo(canTip.x, canTip.y);
      pctx.lineTo(target[0] - 60, target[1] - 44); pctx.lineTo(target[0] + 60, target[1] + 44); pctx.closePath();
      pctx.fillStyle = lastPiece ? 'hsl(' + hueFor(lastPiece.name) + ',95%,72%)' : '#f472b6'; pctx.fill(); pctx.restore();
    }
    // ---- particles
    var dt = 1 / 60;
    pwParts = pwParts.filter(function (p) { return p.t < p.life; });
    pwParts.forEach(function (p) {
      p.t += dt;
      var alpha = Math.max(0, 1 - p.t / p.life);
      pctx.save(); pctx.globalAlpha = alpha;
      if (p.k === 'conf') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 140 * dt; p.rot += p.vr * dt;
        pctx.translate(p.x, p.y); pctx.rotate(p.rot); pctx.fillStyle = p.col; pctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      } else if (p.k === 'mist') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94;
        pctx.globalAlpha = alpha * 0.32;
        pwCirc(p.x, p.y, p.r * (1 + p.t * 1.8), p.col);
      } else if (p.k === 'flash') {
        var fg2 = pctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r);
        fg2.addColorStop(0, 'rgba(255,255,255,.95)'); fg2.addColorStop(1, 'rgba(255,255,255,0)');
        pctx.fillStyle = fg2; pctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        pwStar(p.x, p.y, p.r * .5, 'rgba(255,255,255,.9)');
      }
      pctx.restore();
    });
    if (pwParts.length > 460) pwParts.splice(0, pwParts.length - 460);
    requestAnimationFrame(pwDraw);
  }
  requestAnimationFrame(pwDraw);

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

/* ===== PASS-2 JUICE LAYER (presentation only — scoring/mechanics untouched) ===== */
(function(){
'use strict';
var CFG={"scene": "pw-scene", "canvas": "pw-canvas", "feed": "pw-feed", "lb": "pw-leaderboard", "cta": "pw-cta", "a": "#fe90b8", "b": "#8aeeff", "glyphs": ["🎨", "💦", "⭐", "✨"], "faces": ["😮", "🤩", "👑"], "prompt": "💬 Comment to queue · 🎁 gift = your name sprayed NOW!", "attract": ["1️⃣ Comment to join the paint queue", "2️⃣ 🎁 Gift jumps the queue — bigger gift, fancier letters", "3️⃣ Fill the wall for the photo showcase!"], "fl": {"comment": "🖌️ joins the queue!", "giftS": "🏷️ tag sprayed!", "giftM": "🫧 bubble letters!", "giftL": "👑 3D GOLD / NEON!", "like": "💦 splatter!", "share": "✨ highlight next!", "follow": "⭐ star badge!"}, "base": 440, "wave": "triangle", "gentle": 0,hero:function(s){return [s.painted+' / '+s.capacity,'🎨 NAMES ON THE WALL'];},tension:function(s){if(s.capacity-s.painted<=2&&!s.showcasing) return '📸 '+(s.capacity-s.painted)+' spots left — showcase incoming!'; if(s.queue.length>=4) return '⏳ Queue of '+s.queue.length+' — gift to jump it!'; return '';},recapKey:function(s){return 'w'+s.wallsCompleted+(s.showcasing?'s':'');},recap:function(s){return '📸 WALL COMPLETE! Top gifter crowned · wall #'+s.wallNumber;}};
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
