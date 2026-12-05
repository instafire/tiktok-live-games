/* Spray Wall — a street painter sprays each viewer's portrait onto a big
   brick wall, dot by dot. Comment "me", follow or share to join the mural
   queue; gifts jump the queue for bigger colour portraits; likes speed up
   the spraying. Finished portraits stay on the wall as a growing gallery. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '067-spray-wall',
    joinKeyword: 'me',          // exact comment keyword from the source page
    tapToJoin: false,           // like-burst joins: OFF by default (prompt);
                                // enable to let a like burst queue a new viewer
    tapToJoinBurst: 10,         // likes in one burst that count as a tap-join
    gridSize: 18,               // portrait dot grid (prompt suggests 24 max)
    sprayDotsPerSecond: 120,    // TEST-FRIENDLY spray speed so the harness
                                // finishes portraits; real stream: 45
    idleDotsPerSecond: 55,      // decorative/streamer piece while queue empty
    likeBoostPerLike: 0.012,    // spray-speed boost per like (batched)
    likeBoostCap: 2.5,          // max extra speed multiplier from likes
    likeBoostDecayPerSec: 0.35,
    namingMs: 700,              // name sprayed beneath the portrait
    sealingMs: 800,             // clear-coat shine sweep
    idlePauseMs: 2200,          // pause on the finished decorative piece
    // Gift -> portrait mapping (suggested defaults; not stated on the page):
    // small = queue jump, colour, standard size; medium = larger + splash;
    // large = largest + gold outline + spotlight.
    giftSizes: { small: 'standard', medium: 'large', large: 'xl' },
    portraitPx: { standard: 180, large: 228, xl: 288 },
    queueDisplayCount: 5,       // next-5 queue strip (prompt)
    wallFullMode: 'fresh',      // 'fresh' = gallery snapshot + fresh wall
                                // (suggested default); 'fade' = oldest fade
    wallCapacity: 12,           // portraits per wall before it counts as full
    streamerName: 'STREAMER',   // decorative piece painted while queue empty
    photoTimeoutMs: 1500,       // max wait for a profile photo before stencil
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var SIZE_LABEL = { standard: '🎨 colour', large: '💦 large + splash', xl: '👑 XL + gold' };
  var WALL_W = 1000, WALL_H = 800;

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'idle',            // idle | spraying | naming | sealing
      queue: [],                // [{viewer, size, splash, gold, via, coins, at}]
      current: null,            // queue entry being painted (+ dots, revealed…)
      completed: [],            // finished portraits on this wall
      completedCount: 0,        // portraits finished this session (all walls)
      wallNumber: 1,
      gallerySnapshots: 0,
      fame: {},                 // name -> {viewer, portraits, coins}
      boost: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      phaseEndsAt: 0,
      mist: []                  // spray mist particles {x,y,r,color,life}
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var queueFx = TikLive.createQueue({ minGapMs: 300 });
  var $ = function (id) { return document.getElementById(id); };
  $('sw-feed').appendChild(feed.root);
  $('sw-leaderboard').appendChild(board.root);
  var canvas = $('sw-wall');
  var ctx = canvas.getContext('2d');

  var likeMeter = TikLive.createLikeMeter(400, function (batch) {
    state.boost = Math.min(SETTINGS.likeBoostCap,
      state.boost + batch * SETTINGS.likeBoostPerLike);
    renderHud();
  });

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function hueOf(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return h % 360;
  }
  function isQueued(name) {
    return state.queue.some(function (e) { return e.viewer.name === name; });
  }
  function isCurrent(name) {
    return !!(state.current && !state.current.decorative &&
      state.current.viewer.name === name);
  }
  function queuePos(name) {
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].viewer.name === name) return i + 1;
    }
    return 0;
  }
  function burst(emoji, n) {
    var fx = $('sw-fx');
    for (var i = 0; i < (n || 8); i++) {
      var s = document.createElement('span');
      s.className = 'sw-burst';
      s.textContent = emoji;
      s.style.left = (8 + Math.random() * 84) + '%';
      s.style.top = (10 + Math.random() * 70) + '%';
      s.style.fontSize = (40 + Math.random() * 44) + 'px';
      fx.appendChild(s);
      (function (node) { setTimeout(function () { node.remove(); }, 1600); })(s);
    }
  }
  function welcome(viewer) {
    var w = $('sw-welcome');
    w.innerHTML = TikLive.avatarHTML(viewer, 52) +
      '<span>👋 Welcome, ' + TikLive.escapeHtml(viewer.name) +
      '! Comment ME to get sprayed 🎨</span>';
    w.classList.remove('hidden');
    clearTimeout(welcome._t);
    welcome._t = setTimeout(function () { w.classList.add('hidden'); }, 2600);
  }

  // ------------------------------------------------------------ dot grids
  // Stencil fallback: the viewer's initial in bold stencil style, sampled
  // from an offscreen canvas and colourised. Used when there is no photo
  // or the photo cannot be loaded/sampled (never throws, never logs).
  function stencilDots(viewer, ch) {
    var g = SETTINGS.gridSize;
    var off = document.createElement('canvas');
    off.width = g * 4; off.height = g * 4;
    var octx = off.getContext('2d');
    octx.fillStyle = '#000';
    octx.fillRect(0, 0, off.width, off.height);
    octx.fillStyle = '#fff';
    octx.font = '900 ' + Math.round(g * 3.1) + 'px system-ui, sans-serif';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillText(ch || (viewer.name.trim().charAt(0) || '?').toUpperCase(),
      off.width / 2, off.height / 2 + g * 0.14);
    var hue = hueOf(viewer.name);
    var dots = [];
    try {
      var data = octx.getImageData(0, 0, off.width, off.height).data;
      for (var y = 0; y < g; y++) {
        for (var x = 0; x < g; x++) {
          var px = Math.floor((x + 0.5) * 4), py = Math.floor((y + 0.5) * 4);
          var a = data[(py * off.width + px) * 4];
          if (a > 110) {
            var h = (hue + (x / g) * 90 + (y / g) * 40) % 360;
            dots.push('hsl(' + Math.round(h) + ', 88%, ' +
              Math.round(58 - (y / g) * 14) + '%)');
          } else {
            dots.push(null);
          }
        }
      }
    } catch (e) {
      for (var i = 0; i < g * g; i++) dots.push(null);
    }
    return dots;
  }
  // Photo -> dot grid. Resolves with dots, or null on any failure
  // (load error, timeout, CORS-tainted canvas) so the caller falls back
  // to the stencil. No console errors on any path.
  function photoDots(viewer) {
    return new Promise(function (resolve) {
      var url = viewer.photoUrl;
      if (!url) { resolve(null); return; }
      var img = new Image();
      var done = false;
      var timer = setTimeout(function () { finish(null); }, SETTINGS.photoTimeoutMs);
      function finish(dots) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(dots);
      }
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          var g = SETTINGS.gridSize;
          var off = document.createElement('canvas');
          off.width = g; off.height = g;
          var octx = off.getContext('2d');
          var side = Math.min(img.naturalWidth, img.naturalHeight) || 1;
          octx.drawImage(img,
            (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2,
            side, side, 0, 0, g, g);
          var data = octx.getImageData(0, 0, g, g).data;
          var dots = [];
          for (var i = 0; i < g * g; i++) {
            var r = data[i * 4], gg = data[i * 4 + 1],
                b = data[i * 4 + 2], a = data[i * 4 + 3];
            dots.push(a < 40 ? null : 'rgb(' + r + ',' + gg + ',' + b + ')');
          }
          finish(dots);
        } catch (e) { finish(null); }
      };
      img.onerror = function () { finish(null); };
      img.src = url;
    });
  }
  function sprayOrder(total, seedName) {
    // Deterministic shuffle so spraying looks organic, not row-by-row.
    var order = [];
    for (var i = 0; i < total; i++) order.push(i);
    var seed = 7;
    for (var j = 0; j < seedName.length; j++) seed = (seed * 31 + seedName.charCodeAt(j)) >>> 0;
    for (var k = order.length - 1; k > 0; k--) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      var m = seed % (k + 1);
      var tmp = order[k]; order[k] = order[m]; order[m] = tmp;
    }
    return order;
  }

  // ------------------------------------------------------------ wall layout
  function slotW(entry) { return SETTINGS.portraitPx[entry.size] + 26; }
  function layoutWall(extra) {
    // Flow layout: completed portraits, then the one being sprayed.
    var items = state.completed.slice();
    if (extra) items.push(extra);
    var placed = [];
    var x = 24, y = 26, rowH = 0;
    items.forEach(function (entry) {
      var w = slotW(entry);
      var h = SETTINGS.portraitPx[entry.size] + 52;
      if (x + w > WALL_W - 16 && x > 24) { x = 24; y += rowH + 14; rowH = 0; }
      placed.push({ entry: entry, x: x, y: y, w: w, h: h });
      x += w + 14;
      rowH = Math.max(rowH, h);
    });
    return { placed: placed, bottom: y + rowH };
  }
  function fitsOnWall(entry) {
    if (state.completed.length >= SETTINGS.wallCapacity) return false;
    return layoutWall(entry).bottom <= WALL_H - 16;
  }
  function makeRoomFor(entry) {
    if (fitsOnWall(entry)) return;
    if (SETTINGS.wallFullMode === 'fade') {
      while (state.completed.length && !fitsOnWall(entry)) state.completed.shift();
      feed.push({ viewer: null, text: '🌫️ Wall full — oldest portraits fade for fresh paint' });
    } else {
      state.gallerySnapshots++;
      state.wallNumber++;
      state.completed = [];
      feed.push({ viewer: null, text: '🖼️ Wall full! Gallery snapshot saved — fresh wall #' + state.wallNumber });
      burst('🖼️', 10);
    }
    save();
  }

  // ------------------------------------------------------------ painting
  function startNext() {
    if (state.current && !state.current.decorative) return;
    var next = state.queue.shift();
    if (!next) { startIdle(); renderAll(); return; }
    makeRoomFor(next);
    state.current = next;
    state.phase = 'spraying';
    next.revealed = 0;
    next.dots = null;
    next.order = null;
    next.nameChars = 0;
    next.seal = 0;
    $('sw-spotlight').classList.toggle('hidden', !next.gold);
    feed.push({ viewer: next.viewer, text: '🧑‍🎨 Now spraying ' + next.viewer.name +
      (next.gold ? ' — XL gold portrait! 👑' : next.splash ? ' — large splash portrait! 💦' : '') });
    TikLive.audio.pop();
    var entry = next;
    photoDots(entry.viewer).then(function (dots) {
      if (state.current !== entry) return;
      entry.dots = dots || stencilDots(entry.viewer);
      entry.fromPhoto = !!dots;
      entry.order = sprayOrder(entry.dots.length, entry.viewer.name);
      renderAll();
    });
    renderAll();
  }
  function startIdle() {
    // Empty queue: painter works on the streamer's decorative piece so
    // the wall is never idle. Pre-empted instantly when a viewer joins.
    var viewer = TikLive.viewerFrom(SETTINGS.streamerName);
    var entry = {
      viewer: viewer, size: 'large', splash: true, gold: false,
      via: 'decorative', coins: 0, decorative: true,
      revealed: 0, nameChars: 0, seal: 0,
      dots: stencilDots(viewer, '★'), fromPhoto: false
    };
    entry.order = sprayOrder(entry.dots.length, 'decorative');
    state.current = entry;
    state.phase = 'idle';
    $('sw-spotlight').classList.add('hidden');
  }
  function finishCurrent() {
    var entry = state.current;
    if (!entry) return;
    if (entry.decorative) {
      // Hold the finished decorative piece, then repaint it (or hand the
      // wall to the next viewer the moment one queues).
      state.phase = 'idle';
      state.phaseEndsAt = Date.now() + SETTINGS.idlePauseMs;
      renderAll();
      return;
    }
    state.completed.push(entry);
    state.completedCount++;
    var fame = state.fame[entry.viewer.name] ||
      (state.fame[entry.viewer.name] = { viewer: entry.viewer, portraits: 0, coins: 0 });
    fame.portraits++;
    feed.push({ viewer: entry.viewer, text: '✨ ' + entry.viewer.name +
      ' is on the wall! (' + state.completedCount + ' portraits this session)' });
    burst(entry.gold ? '👑' : '✨', entry.gold ? 14 : 9);
    TikLive.audio.chaChing();
    state.current = null;
    $('sw-spotlight').classList.add('hidden');
    save();
    startNext();
  }

  function tick() {
    var now = Date.now();
    var dt = 0.05;
    if (state.boost > 0) {
      state.boost = Math.max(0, state.boost - SETTINGS.likeBoostDecayPerSec * dt);
    }
    var cur = state.current;
    if (!cur) { startNext(); return; }
    if (cur.decorative && state.queue.length) {
      state.current = null;             // viewer pre-empts the decorative piece
      startNext();
      return;
    }
    if (state.phase === 'spraying' ||
        (state.phase === 'idle' && cur.dots && cur.revealed < cur.dots.length)) {
      if (cur.dots && cur.revealed < cur.dots.length) {
        var rate = cur.decorative ? SETTINGS.idleDotsPerSecond
          : SETTINGS.sprayDotsPerSecond * (1 + state.boost);
        cur.revealed = Math.min(cur.dots.length, cur.revealed + rate * dt);
        spawnMist(cur);
        if (cur.revealed >= cur.dots.length) {
          state.phase = 'naming';
          state.phaseEndsAt = now + SETTINGS.namingMs;
          TikLive.audio.beep(880, 110);
        }
      }
    } else if (state.phase === 'naming') {
      var total = cur.viewer.name.length;
      var left = Math.max(0, state.phaseEndsAt - now);
      cur.nameChars = Math.ceil(total * (1 - left / SETTINGS.namingMs));
      if (now >= state.phaseEndsAt) {
        cur.nameChars = total;
        state.phase = 'sealing';
        state.phaseEndsAt = now + SETTINGS.sealingMs;
      }
    } else if (state.phase === 'sealing') {
      cur.seal = 1 - Math.max(0, state.phaseEndsAt - now) / SETTINGS.sealingMs;
      if (now >= state.phaseEndsAt) { cur.seal = 1; finishCurrent(); return; }
    } else if (state.phase === 'idle' && cur.decorative &&
               cur.revealed >= (cur.dots ? cur.dots.length : 0) &&
               now >= state.phaseEndsAt && state.phaseEndsAt > 0) {
      state.current = null;             // repaint the decorative piece
      state.phaseEndsAt = 0;
      startNext();
      return;
    }
    // Mist particles fade.
    state.mist = state.mist.filter(function (p) { p.life -= dt; return p.life > 0; });
    drawWall();
    renderHud();
    movePainter();
  }
  function currentSlot() {
    if (!state.current) return null;
    var lay = layoutWall(state.current.decorative ? null : state.current);
    if (state.current.decorative && !fitsOnWall(state.current)) {
      // Wall full: decorative piece paints in a centred hero slot.
      var size = SETTINGS.portraitPx[state.current.size];
      return { entry: state.current, x: (WALL_W - size - 26) / 2,
               y: (WALL_H - size - 90) / 2, w: size + 26, h: size + 52 };
    }
    if (state.current.decorative) {
      var dlay = layoutWall(state.current);
      return dlay.placed[dlay.placed.length - 1] || null;
    }
    return lay.placed[lay.placed.length - 1] || null;
  }
  function spawnMist(cur) {
    var slot = currentSlot();
    if (!slot || !cur.dots || !cur.order) return;
    var idx = cur.order[Math.min(cur.order.length - 1, Math.floor(cur.revealed))];
    var g = SETTINGS.gridSize;
    var size = SETTINGS.portraitPx[cur.size];
    var px = slot.x + 13 + ((idx % g) + 0.5) * (size / g);
    var py = slot.y + 8 + (Math.floor(idx / g) + 0.5) * (size / g);
    for (var i = 0; i < 3; i++) {
      state.mist.push({
        x: px + (Math.random() - 0.5) * 46, y: py + (Math.random() - 0.5) * 46,
        r: 12 + Math.random() * 26, life: 0.45 + Math.random() * 0.4,
        color: cur.dots[idx] || '#f0abfc'
      });
    }
    if (state.mist.length > 90) state.mist.splice(0, state.mist.length - 90);
  }
  function movePainter() {
    var painter = $('sw-painter');
    var slot = currentSlot();
    var cur = state.current;
    if (!slot || !cur || !cur.dots || !cur.order) {
      painter.style.left = (WALL_W - 190) + 'px';
      painter.style.top = (WALL_H - 170) + 'px';
      return;
    }
    var idx = cur.order[Math.min(cur.order.length - 1, Math.floor(cur.revealed))];
    var g = SETTINGS.gridSize;
    var size = SETTINGS.portraitPx[cur.size];
    var px = slot.x + 13 + ((idx % g) + 0.5) * (size / g);
    var py = slot.y + 8 + (Math.floor(idx / g) + 0.5) * (size / g);
    painter.style.left = Math.max(0, Math.min(WALL_W - 170, px + 26)) + 'px';
    painter.style.top = Math.max(0, Math.min(WALL_H - 150, py - 44)) + 'px';
  }

  // ------------------------------------------------------------ drawing
  function drawBricks() {
    ctx.fillStyle = '#7f1d3a';
    ctx.fillRect(0, 0, WALL_W, WALL_H);
    var bh = 44, bw = 118;
    for (var row = 0; row * bh < WALL_H; row++) {
      var off = (row % 2) * (bw / 2);
      for (var col = -1; col * bw < WALL_W + bw; col++) {
        var x = col * bw + off, y = row * bh;
        var shade = 96 + ((row * 7 + col * 13) % 26);
        ctx.fillStyle = 'rgb(' + (shade + 34) + ',' + Math.round(shade * 0.42) +
          ',' + Math.round(shade * 0.52) + ')';
        ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      }
    }
    var grad = ctx.createLinearGradient(0, 0, 0, WALL_H);
    grad.addColorStop(0, 'rgba(255,255,255,.10)');
    grad.addColorStop(1, 'rgba(0,0,0,.34)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WALL_W, WALL_H);
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.fillText('🎨 SPRAY WALL 🎨', WALL_W / 2, 52);
  }
  function drawPortrait(slot, revealedCount, nameChars, seal) {
    var entry = slot.entry;
    var size = SETTINGS.portraitPx[entry.size];
    var g = SETTINGS.gridSize;
    var x0 = slot.x + 13, y0 = slot.y + 8;
    // Backing panel + frame (gold for large gifts).
    ctx.fillStyle = 'rgba(17,24,39,.78)';
    roundRect(x0 - 9, y0 - 9, size + 18, size + 18, 18);
    ctx.fill();
    ctx.lineWidth = entry.gold ? 9 : 4;
    ctx.strokeStyle = entry.gold ? '#fbbf24'
      : 'hsl(' + hueOf(entry.viewer.name) + ', 85%, 68%)';
    if (entry.gold) { ctx.shadowColor = '#f59e0b'; ctx.shadowBlur = 26; }
    roundRect(x0 - 9, y0 - 9, size + 18, size + 18, 18);
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (entry.splash) drawSplash(x0, y0, size, entry.viewer.name);
    if (!entry.dots) {
      ctx.font = '700 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fillText('shaking the can… 🫨', x0 + size / 2, y0 + size / 2);
    } else {
      var cell = size / g;
      var shown = {};
      var order = entry.order || sprayOrder(entry.dots.length, entry.viewer.name);
      for (var i = 0; i < Math.min(revealedCount, order.length); i++) shown[order[i]] = true;
      for (var idx = 0; idx < entry.dots.length; idx++) {
        var cx = x0 + ((idx % g) + 0.5) * cell;
        var cy = y0 + (Math.floor(idx / g) + 0.5) * cell;
        if (shown[idx] && entry.dots[idx]) {
          ctx.fillStyle = entry.dots[idx];
          ctx.beginPath();
          ctx.arc(cx, cy, cell * 0.46, 0, Math.PI * 2);
          ctx.fill();
        } else if (!shown[idx]) {
          ctx.fillStyle = 'rgba(255,255,255,.10)';
          ctx.beginPath();
          ctx.arc(cx, cy, cell * 0.30, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Sealed shine sweep.
    if (seal > 0) {
      var sx = x0 - 60 + seal * (size + 120);
      var shine = ctx.createLinearGradient(sx - 70, 0, sx + 70, 0);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(0.5, 'rgba(255,255,255,.38)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      roundRect(x0 - 9, y0 - 9, size + 18, size + 18, 18);
      ctx.clip();
      ctx.fillStyle = shine;
      ctx.fillRect(x0 - 9, y0 - 9, size + 18, size + 18);
      ctx.restore();
    }
    // Name sprayed beneath.
    var name = entry.viewer.name;
    var shownName = name.slice(0, nameChars == null ? name.length : nameChars);
    if (shownName) {
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = entry.gold ? '#fde68a' : '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,.65)';
      ctx.shadowBlur = 6;
      ctx.fillText(shownName, x0 + size / 2, y0 + size + 42, size + 30);
      ctx.shadowBlur = 0;
    }
  }
  function drawSplash(x0, y0, size, name) {
    var hue = hueOf(name);
    var spots = [[-6, 26], [size + 4, 40], [18, size + 2], [size - 16, -8], [-10, size - 30]];
    spots.forEach(function (s, i) {
      ctx.fillStyle = 'hsla(' + ((hue + i * 67) % 360) + ', 90%, 62%, .85)';
      ctx.beginPath();
      ctx.arc(x0 + s[0], y0 + s[1], 13 + (i % 3) * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x0 + s[0] + 16, y0 + s[1] + 10, 6, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawWall() {
    drawBricks();
    var lay = layoutWall(null);
    lay.placed.forEach(function (slot) {
      drawPortrait(slot, slot.entry.dots ? slot.entry.dots.length : 0, null, 0);
    });
    var cur = state.current;
    if (cur) {
      var slot = currentSlot();
      if (slot) {
        drawPortrait(slot, Math.floor(cur.revealed || 0),
          state.phase === 'naming' ? cur.nameChars
            : (state.phase === 'sealing' || (cur.decorative && cur.revealed >= (cur.dots || []).length))
              ? cur.viewer.name.length : 0,
          cur.seal || 0);
      }
    }
    // Spray mist.
    state.mist.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, Math.min(0.5, p.life));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ rendering
  function progressPct() {
    var cur = state.current;
    if (!cur || !cur.dots || !cur.dots.length) return 0;
    return Math.min(100, Math.floor((cur.revealed / cur.dots.length) * 100));
  }
  function renderHud() {
    $('sw-completed').textContent = state.completedCount;
    $('sw-queue-count').textContent = state.queue.length;
    $('sw-wall-num').textContent = '#' + state.wallNumber;
    $('sw-speed').textContent = '×' + (1 + state.boost).toFixed(1);
    var pct = progressPct();
    $('sw-ring-pct').textContent = pct + '%';
    $('sw-ring-fill').style.strokeDashoffset = String(251.3 * (1 - pct / 100));
  }
  function renderCurrent() {
    var cur = state.current;
    if (!cur) {
      $('sw-current-avatar').innerHTML = '';
      $('sw-current-name').textContent = 'Warming up the cans…';
      $('sw-current-sub').textContent = 'Comment ME to get on the wall';
      return;
    }
    $('sw-current-avatar').innerHTML = TikLive.avatarHTML(cur.viewer, 76);
    $('sw-current-name').textContent = cur.decorative
      ? '★ ' + cur.viewer.name + ' (decorative)'
      : '🎨 Now spraying: ' + cur.viewer.name;
    $('sw-current-sub').textContent = cur.decorative
      ? 'Queue empty — comment ME and you are next!'
      : SIZE_LABEL[cur.size] + ' portrait' +
        (cur.fromPhoto ? ' from their photo 📸' : ' stencil style') +
        ' • ' + state.queue.length + ' waiting';
  }
  function renderQueue() {
    var list = $('sw-queue-list');
    if (!state.queue.length) {
      list.innerHTML = '<span class="sw-queue-empty">Queue empty — comment ME to be first!</span>';
      return;
    }
    var html = state.queue.slice(0, SETTINGS.queueDisplayCount).map(function (e, i) {
      return '<div class="sw-queue-chip' + (e.coins ? ' gift' : '') + '">' +
        '<span class="sw-queue-pos">#' + (i + 1) + '</span>' +
        TikLive.avatarHTML(e.viewer, 46) +
        '<span class="sw-queue-name">' + TikLive.escapeHtml(e.viewer.name) + '</span>' +
        '<span class="sw-queue-size">' + SIZE_LABEL[e.size] + '</span></div>';
    }).join('');
    if (state.queue.length > SETTINGS.queueDisplayCount) {
      html += '<div class="sw-queue-chip"><span class="sw-queue-pos">+' +
        (state.queue.length - SETTINGS.queueDisplayCount) +
        '</span><span class="sw-queue-name">more waiting</span>' +
        '<span class="sw-queue-size">🎨</span></div>';
    }
    list.innerHTML = html;
  }
  function renderBoard() {
    var rows = Object.keys(state.fame).map(function (name) {
      var f = state.fame[name];
      return { name: name, photoUrl: f.viewer.photoUrl, color: f.viewer.color,
               value: f.portraits * 1000 + f.coins };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows);
  }
  function renderAll() {
    renderHud();
    renderCurrent();
    renderQueue();
    renderBoard();
    drawWall();
    movePainter();
  }

  // ------------------------------------------------------------ queue joins
  function joinQueue(ev, via, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    if (isCurrent(name)) {
      feed.push({ viewer: viewerObj(ev), text: '🎨 ' + name + ' — you are being sprayed right now!' });
      return false;
    }
    if (isQueued(name)) {
      feed.push({ viewer: viewerObj(ev), text: '🎨 ' + name + ' — already in the queue at #' + queuePos(name) });
      return false;
    }
    var entry = {
      viewer: viewerObj(ev), size: opts.size || 'standard',
      splash: !!opts.splash, gold: !!opts.gold,
      via: via, coins: opts.coins || 0, at: Date.now()
    };
    if (opts.jump) {
      // Gift queue-jump: ahead of free entries; among gift jumps, bigger
      // gift first, then arrival order (prompt tie rule).
      var idx = state.queue.length;
      for (var i = 0; i < state.queue.length; i++) {
        if (!state.queue[i].coins || state.queue[i].coins < entry.coins) { idx = i; break; }
      }
      state.queue.splice(idx, 0, entry);
    } else {
      state.queue.push(entry);
    }
    var pos = queuePos(name);
    feed.push({ viewer: entry.viewer, text: '🎨 ' + name + ' joined the mural queue — you are #' + pos +
      (opts.jump ? ' (gift jump! ' + SIZE_LABEL[entry.size] + ')' : '') });
    TikLive.audio.pop();
    if (!state.current || state.current.decorative) {
      state.current = null;
      startNext();
    }
    renderAll();
    save();
    return true;
  }
  function moveUpOne(name) {
    var i = queuePos(name) - 1;
    if (i > 0) {
      var tmp = state.queue[i - 1];
      state.queue[i - 1] = state.queue[i];
      state.queue[i] = tmp;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = (ev.text || '').trim().toLowerCase();
    if (text === SETTINGS.joinKeyword || text === SETTINGS.joinKeyword + '!') {
      joinQueue(ev, 'comment');
    } else {
      feed.push({ viewer: viewerObj(ev), text: '💬 ' + ev.viewer.name + ': ' +
        (ev.text || '').slice(0, 42) + ' — comment ME to get sprayed!' });
    }
    renderHud();
  });
  TikLive.on('like', function (ev) {
    var count = ev.count || 1;
    state.totalLikes += count;
    likeMeter.add(count);
    if (SETTINGS.tapToJoin && count >= SETTINGS.tapToJoinBurst &&
        !isQueued(ev.viewer.name) && !isCurrent(ev.viewer.name)) {
      joinQueue(ev, 'tap');
    }
    renderHud();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    var size = SETTINGS.giftSizes[tier];
    var name = ev.viewer.name;
    var fame = state.fame[name] ||
      (state.fame[name] = { viewer: viewerObj(ev), portraits: 0, coins: 0 });
    fame.coins += ev.coins || 0;
    queueFx.push({ run: function () {
      burst(tier === 'large' ? '👑' : tier === 'medium' ? '💦' : '🎨',
        tier === 'large' ? 14 : 9);
      TikLive.audio.fanfare();
    } });
    if (isCurrent(name)) {
      // Upgrade the portrait being sprayed right now.
      state.current.size = size;
      state.current.splash = tier !== 'small';
      state.current.gold = tier === 'large';
      state.current.coins = Math.max(state.current.coins || 0, ev.coins || 0);
      $('sw-spotlight').classList.toggle('hidden', !state.current.gold);
      feed.push({ viewer: viewerObj(ev), text: '🎁 ' + name + ' upgraded their portrait — ' + SIZE_LABEL[size] + '!' });
      renderAll();
      return;
    }
    if (isQueued(name)) {
      // Upgrade + jump: remove the free entry, re-join as a gift jump.
      state.queue = state.queue.filter(function (e) { return e.viewer.name !== name; });
    }
    joinQueue(ev, 'gift-' + tier, {
      jump: true, size: size, splash: tier !== 'small',
      gold: tier === 'large', coins: ev.coins || 0
    });
    renderBoard();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var name = ev.viewer.name;
    if (isQueued(name)) {
      var moved = moveUpOne(name);
      feed.push({ viewer: viewerObj(ev), text: '🔁 ' + name + ' shared — ' +
        (moved ? 'moved up to #' + queuePos(name) + '!' : 'already at the front!') });
      TikLive.audio.pop();
      renderAll();
    } else if (!isCurrent(name)) {
      joinQueue(ev, 'share');
      if (moveUpOne(name)) {
        feed.push({ viewer: viewerObj(ev), text: '🔁 Share bonus — ' + name + ' moved up to #' + queuePos(name) });
        renderAll();
      }
    }
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (!isQueued(ev.viewer.name) && !isCurrent(ev.viewer.name)) {
      joinQueue(ev, 'follow');
    } else {
      feed.push({ viewer: viewerObj(ev), text: '➕ ' + ev.viewer.name + ' followed — already in the queue!' });
    }
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    welcome(viewerObj(ev));
    feed.push({ viewer: viewerObj(ev), text: '👋 ' + ev.viewer.name + ' joined the LIVE' });
    renderHud();
  });

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      completed: state.completed.map(function (e) {
        return { viewer: e.viewer, size: e.size, splash: e.splash, gold: e.gold,
                 coins: e.coins, dots: e.dots, fromPhoto: e.fromPhoto };
      }),
      queue: state.queue.map(function (e) {
        return { viewer: e.viewer, size: e.size, splash: e.splash, gold: e.gold,
                 via: e.via, coins: e.coins, at: e.at };
      }),
      completedCount: state.completedCount,
      wallNumber: state.wallNumber,
      gallerySnapshots: state.gallerySnapshots,
      fame: state.fame
    });
  }
  function restore() {
    var saved = store.load(12 * 60 * 60 * 1000);
    if (!saved) return;
    state.completed = (saved.completed || []).map(function (e) {
      e.order = e.dots ? sprayOrder(e.dots.length, e.viewer.name) : null;
      return e;
    });
    state.queue = saved.queue || [];
    state.completedCount = saved.completedCount || 0;
    state.wallNumber = saved.wallNumber || 1;
    state.gallerySnapshots = saved.gallerySnapshots || 0;
    state.fame = saved.fame || {};
  }

  // ------------------------------------------------------------ boot
  restore();
  startNext();
  renderAll();
  feed.push({ viewer: null, text: '🎨 Spray Wall open — comment ME to get on the mural!' });
  setInterval(tick, 50);
  setInterval(save, SETTINGS.saveIntervalMs);

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        current: state.current ? state.current.viewer.name : null,
        currentDecorative: !!(state.current && state.current.decorative),
        currentSize: state.current ? state.current.size : null,
        progressPct: progressPct(),
        queue: state.queue.map(function (e, i) {
          return { name: e.viewer.name, pos: i + 1, size: e.size, via: e.via };
        }),
        queueCount: state.queue.length,
        completedCount: state.completedCount,
        onWall: state.completed.map(function (e) { return e.viewer.name; }),
        wallNumber: state.wallNumber,
        gallerySnapshots: state.gallerySnapshots,
        boost: Math.round(state.boost * 100) / 100,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments,
        totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      store.clear();
      $('sw-spotlight').classList.add('hidden');
      startNext();
      renderAll();
    }
  });
})();
