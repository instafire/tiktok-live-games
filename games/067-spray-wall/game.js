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
    var kind = emoji === '👑' || emoji === '✨' ? 'star' : 'confetti';
    swSpawn(kind, 500, 300, (n || 8) * 3);
    swSpawn('confetti', 500, 360, (n || 8) * 2);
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
  var swTarget = { x: 760, y: 470 };
  function movePainter() {
    var slot = currentSlot();
    var cur = state.current;
    if (!slot || !cur || !cur.dots || !cur.order) { swTarget = { x: 800, y: 500 }; return; }
    var idx = cur.order[Math.min(cur.order.length - 1, Math.floor(cur.revealed))];
    var g = SETTINGS.gridSize;
    var size = SETTINGS.portraitPx[cur.size];
    var px = slot.x + 13 + ((idx % g) + 0.5) * (size / g);
    var py = slot.y + 8 + (Math.floor(idx / g) + 0.5) * (size / g);
    swTarget = {
      x: Math.max(120, Math.min(WALL_W - 180, px - 150)),
      y: Math.max(96, Math.min(WALL_H - 300, py - 10))
    };
  }

  // ------------------------------------------------------------ drawing
  function drawBricks() { swSceneBack(); }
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
    // masking-tape corners + paint drips under the frame
    ctx.fillStyle = 'rgba(254,243,199,.85)';
    [[x0 - 16, y0 - 18, -0.7], [x0 + size - 14, y0 - 18, 0.7]].forEach(function (tp) {
      ctx.save(); ctx.translate(tp[0] + 15, tp[1] + 8); ctx.rotate(tp[2]);
      ctx.fillRect(-19, -6, 38, 12); ctx.restore();
    });
    for (var dr = 0; dr < 4; dr++) {
      var dxp = x0 + 24 + ((hueOf(entry.viewer.name) * (dr + 3)) % Math.max(40, size - 48));
      var dlen = 16 + ((hueOf(entry.viewer.name) >> dr) % 26);
      ctx.strokeStyle = 'hsl(' + ((hueOf(entry.viewer.name) + dr * 47) % 360) + ',88%,60%)';
      ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(dxp, y0 + size + 10); ctx.lineTo(dxp, y0 + size + 10 + dlen); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(dxp, y0 + size + 14 + dlen, 4.5, 0, 7); ctx.fill();
    }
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
      var nw = Math.min(size + 34, ctx.measureText(shownName).width + 44);
      ctx.fillStyle = 'rgba(15,10,35,.82)';
      roundRect(x0 + size / 2 - nw / 2, y0 + size + 12, nw, 42, 21); ctx.fill();
      ctx.strokeStyle = entry.gold ? '#fbbf24' : 'hsl(' + hueOf(entry.viewer.name) + ',85%,68%)';
      ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = entry.gold ? '#fde68a' : '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,.65)';
      ctx.shadowBlur = 6;
      ctx.fillText(shownName, x0 + size / 2, y0 + size + 44, size + 30);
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
  var swBg = null;
  function drawWall() {
    if (!swBg) { // cache static alley backdrop (perf: ticks are fixed-dt)
      swBg = document.createElement('canvas'); swBg.width = 750; swBg.height = 600;
      var mainCtx = ctx; ctx = swBg.getContext('2d');
      ctx.setTransform(0.75, 0, 0, 0.75, 0, 0);
      swSceneBack();
      ctx = mainCtx;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(swBg, 0, 0);
    ctx.setTransform(0.75, 0, 0, 0.75, 0, 0);
    swGhostSlots();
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
      ctx.globalAlpha = Math.max(0, Math.min(0.26, p.life * 0.55));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    // waiting queue crowd on the pavement (foreground)
    var crowd = state.queue.slice(0, 5);
    crowd.forEach(function (e, i) {
      var cx = crowd.length === 1 ? 500 : 130 + i * (740 / Math.max(1, crowd.length - 1));
      swViewer(cx, WALL_H - 66, 0.98, e.viewer.name, i);
    });
    // painter on scaffold, gliding toward the active dot
    if (!swPainterPos) swPainterPos = { x: swTarget.x, y: swTarget.y };
    swPainterPos.x += (swTarget.x - swPainterPos.x) * 0.14;
    swPainterPos.y += (swTarget.y - swPainterPos.y) * 0.14;
    ctx.save();
    ctx.translate(swPainterPos.x, swPainterPos.y + 178);
    ctx.scale(1.28, 1.28);
    ctx.translate(-swPainterPos.x, -(swPainterPos.y + 178));
    swPainter(swPainterPos.x, swPainterPos.y);
    ctx.restore();
    swLights();
    swDrawParticles();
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


  // ------------------------------------------------------------ canvas art v2
  // Detailed street scene: night alley, string lights, scaffold painter
  // character tracking the active dot, waiting queue crowd, particles.
  var swT = 0, swParts = [], swPainterPos = null, swPrevDone = -1, swPrevBoost = 0, swCelebrate = 0;
  var SWSKIN = ['#f6c89f', '#e8a97e', '#c97e52', '#9c5a34', '#f2d0b0', '#7c4a2d'];
  var SWHAIR = ['#1c1917', '#3b2314', '#111827', '#7c2d12', '#0f766e', '#be185d'];
  function swEll(x, y, rx, ry, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill(); }
  function swRR(x, y, w, h, r) { roundRect(x, y, w, h, r); }
  function swSpawn(kind, x, y, n, col) {
    for (var i = 0; i < n; i++) swParts.push({ kind: kind, x: x + (Math.random() - .5) * 160, y: y + (Math.random() - .5) * 60,
      vx: (Math.random() - .5) * 3.4, vy: -(1 + Math.random() * 2.6), life: 1, size: 7 + Math.random() * 12,
      rot: Math.random() * 6, col: col || ['#f472b6', '#fbbf24', '#38bdf8', '#4ade80', '#a78bfa'][i % 5] });
  }
  function swFace(x, y, r, seed, mood) {
    var skin = SWSKIN[seed % SWSKIN.length];
    swEll(x - r, y + r * .12, r * .2, r * .27, skin);
    swEll(x + r, y + r * .12, r * .2, r * .27, skin);
    swEll(x, y, r, r * 1.07, skin);
    var blink = ((swT / 1000 + seed * .7) % 3.7) < .12;
    ctx.strokeStyle = '#292524'; ctx.lineWidth = Math.max(2, r * .09); ctx.lineCap = 'round';
    [-0.37, 0.37].forEach(function (dx) {
      if (blink || mood === 'joy') {
        ctx.beginPath(); ctx.arc(x + dx * r, y, r * .17, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      } else {
        swEll(x + dx * r + r * .07, y - r * .03, r * .11, r * .16, '#1c1917');
        swEll(x + dx * r + r * .11, y - r * .1, r * .04, r * .05, '#fff');
      }
      ctx.beginPath();
      if (mood === 'focus') { ctx.moveTo(x + dx * r - r * .18, y - r * .34); ctx.lineTo(x + dx * r + r * .18, y - r * .26); }
      else ctx.arc(x + dx * r, y - r * .3, r * .2, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    });
    ctx.strokeStyle = 'rgba(120,60,20,.55)'; ctx.lineWidth = Math.max(1.6, r * .06);
    ctx.beginPath(); ctx.moveTo(x, y + r * .08); ctx.quadraticCurveTo(x + r * .1, y + r * .26, x - r * .02, y + r * .32); ctx.stroke();
    swEll(x - r * .63, y + r * .38, r * .2, r * .12, 'rgba(244,114,182,.55)');
    swEll(x + r * .63, y + r * .38, r * .2, r * .12, 'rgba(244,114,182,.55)');
    ctx.strokeStyle = '#9a3412'; ctx.lineWidth = Math.max(2, r * .1);
    ctx.beginPath();
    if (mood === 'joy') { ctx.arc(x, y + r * .3, r * .36, Math.PI * .08, Math.PI * .92); ctx.stroke();
      ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.arc(x, y + r * .34, r * .3, Math.PI * .12, Math.PI * .88); ctx.closePath(); ctx.fill();
      swEll(x, y + r * .52, r * .16, r * .08, '#f472b6');
    } else if (mood === 'focus') { ctx.moveTo(x - r * .16, y + r * .52); ctx.quadraticCurveTo(x, y + r * .44, x + r * .2, y + r * .52); ctx.stroke(); }
    else { ctx.arc(x, y + r * .3, r * .34, Math.PI * .15, Math.PI * .85); ctx.stroke(); }
  }
  // Small waiting viewer character (queue crowd on the pavement).
  function swViewer(x, y, s, name, idx) {
    var seed = hueOf(name), hue = seed;
    var bob = Math.sin(swT / 480 + idx * 1.7) * 3 * s;
    var wave = Math.sin(swT / 240 + idx * 2.3) * 12 * s;
    swEll(x, y + 5 * s, 34 * s, 8 * s, 'rgba(0,0,0,.4)');
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 14 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 10 * s, y - 46 * s + bob); ctx.lineTo(x - 14 * s, y - 6 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 10 * s, y - 46 * s + bob); ctx.lineTo(x + 14 * s, y - 6 * s); ctx.stroke();
    swEll(x - 16 * s, y - 3 * s, 12 * s, 5.5 * s, '#f8fafc');
    swEll(x + 16 * s, y - 3 * s, 12 * s, 5.5 * s, '#f8fafc');
    var ty = y - 44 * s + bob;
    ctx.fillStyle = 'hsl(' + hue + ',72%,52%)';
    ctx.beginPath(); ctx.moveTo(x - 25 * s, ty); ctx.lineTo(x - 20 * s, ty - 46 * s);
    ctx.lineTo(x + 20 * s, ty - 46 * s); ctx.lineTo(x + 25 * s, ty); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    swEll(x, ty - 26 * s, 9 * s, 9 * s, 'rgba(255,255,255,.9)');
    ctx.fillStyle = 'hsl(' + hue + ',80%,38%)'; ctx.font = '900 ' + Math.round(13 * s) + 'px system-ui';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((name.charAt(0) || '?').toUpperCase(), x, ty - 25 * s);
    ctx.strokeStyle = 'hsl(' + hue + ',72%,46%)'; ctx.lineWidth = 12 * s;
    ctx.beginPath(); ctx.moveTo(x - 20 * s, ty - 40 * s); ctx.lineTo(x - 34 * s, ty - 16 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 20 * s, ty - 40 * s); ctx.lineTo(x + 38 * s, ty - 66 * s + wave); ctx.stroke();
    var skin = SWSKIN[seed % SWSKIN.length];
    swEll(x - 35 * s, ty - 14 * s, 7 * s, 7 * s, skin);
    swEll(x + 39 * s, ty - 68 * s + wave, 7 * s, 7 * s, skin);
    var hy = ty - 68 * s;
    // hair cap / bun by seed
    swFace(x, hy, 21 * s, seed, 'smile');
    ctx.fillStyle = SWHAIR[(seed >> 3) % SWHAIR.length];
    ctx.beginPath(); ctx.arc(x, hy - 5 * s, 22 * s, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    if (seed % 2) swEll(x, hy - 27 * s, 9 * s, 8 * s, SWHAIR[(seed >> 3) % SWHAIR.length]);
    // name pill
    ctx.font = '800 ' + Math.round(17 * s) + 'px system-ui';
    var w = ctx.measureText(name).width + 22 * s;
    ctx.fillStyle = 'rgba(15,10,35,.88)'; swRR(x - w / 2, y + 8 * s, w, 24 * s, 12 * s); ctx.fill();
    ctx.strokeStyle = 'hsl(' + hue + ',85%,68%)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillText(name, x, y + 20 * s);
  }
  // The painter: hoodie, backwards cap, mask round neck, spray can aimed
  // at the active dot, standing on a rolling scaffold.
  function swPainter(px, py) {
    var t = swT;
    var spraying = state.phase === 'spraying' || (state.current && state.current.decorative && state.current.revealed < (state.current.dots || []).length);
    var celebrate = t < swCelebrate;
    var bob = celebrate ? Math.abs(Math.sin(t / 200)) * -14 : Math.sin(t / 520) * 2.5;
    var feetY = py + 178, x = px;
    // scaffold tower
    ctx.strokeStyle = 'rgba(148,163,184,.9)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    var topY = feetY + 8, botY = Math.min(WALL_H - 46, feetY + 300);
    if (botY > topY + 60) {
      [-58, 58].forEach(function (dx) {
        ctx.beginPath(); ctx.moveTo(x + dx, topY); ctx.lineTo(x + dx * 1.25, botY); ctx.stroke();
      });
      ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(100,116,139,.85)';
      for (var ry = topY + 54; ry < botY - 10; ry += 58) {
        ctx.beginPath(); ctx.moveTo(x - 62, ry); ctx.lineTo(x + 62, ry); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - 62, ry); ctx.lineTo(x + 62, ry + 52); ctx.stroke();
      }
      [-72, 72].forEach(function (dx) {
        swEll(x + dx, botY + 12, 15, 15, '#1e293b');
        swEll(x + dx, botY + 12, 6, 6, '#94a3b8');
      });
    }
    // platform planks + paint cans
    ctx.fillStyle = '#92400e'; swRR(x - 86, feetY, 172, 15, 5); ctx.fill();
    ctx.fillStyle = '#b45309'; swRR(x - 86, feetY, 172, 6, 3); ctx.fill();
    ['#f472b6', '#38bdf8', '#fbbf24'].forEach(function (c, i) {
      var cx = x - 72 + i * 26;
      ctx.fillStyle = '#e2e8f0'; swRR(cx, feetY - 30, 19, 30, 3); ctx.fill();
      ctx.fillStyle = c; swRR(cx, feetY - 22, 19, 13, 2); ctx.fill();
      swEll(cx + 9.5, feetY - 30, 9.5, 3.5, '#94a3b8');
    });
    swEll(x + 8, feetY + 3, 52, 9, 'rgba(0,0,0,.35)');
    // legs: baggy jeans + sneakers, one foot up on a crate when celebrating
    ctx.strokeStyle = '#2b3a67'; ctx.lineWidth = 21; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 13, feetY - 74 + bob); ctx.lineTo(x - 24, feetY - 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 14, feetY - 74 + bob);
    ctx.lineTo(x + 34, celebrate ? feetY - 44 : feetY - 12); ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    swRR(x - 44, feetY - 15, 38, 14, 7); ctx.fill();
    swRR(x + 16, (celebrate ? feetY - 50 : feetY - 15), 38, 14, 7); ctx.fill();
    ctx.fillStyle = '#e11d48';
    swRR(x - 44, feetY - 6, 38, 5, 2); ctx.fill();
    swRR(x + 16, (celebrate ? feetY - 41 : feetY - 6), 38, 5, 2); ctx.fill();
    // hoodie torso with paint splats + pocket
    var ty = feetY - 72 + bob;
    var hg = ctx.createLinearGradient(x, ty - 92, x, ty);
    hg.addColorStop(0, '#7c3aed'); hg.addColorStop(1, '#4c1d95');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.moveTo(x - 36, ty); ctx.lineTo(x - 30, ty - 88);
    ctx.quadraticCurveTo(x, ty - 102, x + 30, ty - 88); ctx.lineTo(x + 36, ty);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.28)'; swRR(x - 24, ty - 34, 48, 26, 8); ctx.fill();
    [['#f472b6', -18, -70, 6], ['#38bdf8', 16, -52, 5], ['#fbbf24', -8, -40, 4], ['#4ade80', 22, -78, 4]].forEach(function (s) {
      swEll(x + s[1], ty + s[2], s[3], s[3] * .8, s[0]);
      swEll(x + s[1] + s[3], ty + s[2] + 4, 2.4, 2.4, s[0]);
    });
    ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x - 7, ty - 88); ctx.lineTo(x - 10, ty - 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 7, ty - 88); ctx.lineTo(x + 10, ty - 64); ctx.stroke();
    // back arm: holding spare can / raised when celebrating
    var skin = SWSKIN[2];
    ctx.strokeStyle = '#6d28d9'; ctx.lineWidth = 17;
    if (celebrate) {
      var wv = Math.sin(t / 170) * 12;
      ctx.beginPath(); ctx.moveTo(x - 28, ty - 78); ctx.lineTo(x - 62, ty - 128 + wv); ctx.stroke();
      swEll(x - 64, ty - 132 + wv, 10, 10, skin);
    } else {
      ctx.beginPath(); ctx.moveTo(x - 28, ty - 78); ctx.quadraticCurveTo(x - 52, ty - 48, x - 44, ty - 22); ctx.stroke();
      swEll(x - 43, ty - 19, 10, 10, skin);
      ctx.save(); ctx.translate(x - 43, ty - 8); ctx.rotate(.25);
      ctx.fillStyle = '#e2e8f0'; swRR(-9, -16, 18, 30, 3); ctx.fill();
      ctx.fillStyle = '#38bdf8'; swRR(-9, -8, 18, 12, 2); ctx.fill(); ctx.restore();
    }
    // head
    var hy = ty - 122;
    swFace(x, hy, 31, 5, celebrate ? 'joy' : spraying ? 'focus' : 'smile');
    // hair + backwards cap
    ctx.fillStyle = '#1c1917';
    ctx.beginPath(); ctx.arc(x, hy - 8, 32, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    swEll(x - 30, hy + 6, 7, 15, '#1c1917');
    var cg = ctx.createLinearGradient(x, hy - 46, x, hy - 14);
    cg.addColorStop(0, '#f43f5e'); cg.addColorStop(1, '#be123c');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(x, hy - 13, 33, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
    swEll(x - 44, hy - 16, 20, 6, '#9f1239'); // brim pointing back
    swEll(x, hy - 45, 7, 5, '#fbbf24');
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, hy - 13, 24, Math.PI * 1.25, Math.PI * 1.6); ctx.stroke();
    // respirator mask hanging round neck
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(x - 24, hy + 22); ctx.quadraticCurveTo(x, hy + 52, x + 24, hy + 22); ctx.stroke();
    swEll(x, hy + 50, 15, 11, '#e2e8f0');
    swEll(x - 13, hy + 50, 6, 6, '#f472b6'); swEll(x + 13, hy + 50, 6, 6, '#38bdf8');
    // spraying arm aimed at target dot (px,py is hand anchor; dot is up-right)
    var shX = x + 28, shY = ty - 78;
    var handX = px + 96, handY = py + 26 + Math.sin(t / 90) * (spraying ? 5 : 1.5);
    if (celebrate) { handX = x + 64; handY = ty - 132 - Math.sin(t / 170) * 12; }
    ctx.strokeStyle = '#6d28d9'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(shX, shY);
    ctx.quadraticCurveTo((shX + handX) / 2 + 8, (shY + handY) / 2 + 26, handX, handY); ctx.stroke();
    swEll(handX, handY, 11, 11, skin);
    // spray can in hand, tilted toward wall
    ctx.save(); ctx.translate(handX + 8, handY - 6); ctx.rotate(celebrate ? -.4 : -.95);
    ctx.fillStyle = '#f1f5f9'; swRR(-11, -26, 22, 44, 4); ctx.fill();
    var cur = state.current;
    var canCol = cur ? 'hsl(' + hueOf(cur.viewer.name) + ',88%,60%)' : '#f472b6';
    ctx.fillStyle = canCol; swRR(-11, -14, 22, 20, 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('SW', 0, 0);
    swEll(0, -27, 11, 4, '#94a3b8');
    ctx.fillStyle = '#475569'; swRR(-4, -36, 8, 9, 2); ctx.fill();
    ctx.restore();
    // spray cone + droplets toward the dot
    if (spraying && !celebrate) {
      var dotX = handX + 52, dotY = handY - 44;
      var cone = ctx.createRadialGradient(handX + 16, handY - 22, 4, dotX, dotY, 62);
      cone.addColorStop(0, 'rgba(255,255,255,.5)');
      cone.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cone;
      ctx.beginPath(); ctx.moveTo(handX + 14, handY - 24);
      ctx.lineTo(dotX + 30, dotY - 34); ctx.lineTo(dotX + 38, dotY + 30); ctx.closePath(); ctx.fill();
      for (var i = 0; i < 9; i++) {
        var f = ((t / 130 + i / 9) % 1);
        swEll(handX + 16 + f * 66 + Math.sin(i * 7 + t / 60) * 9 * f,
          handY - 24 - f * 26 + Math.cos(i * 5 + t / 70) * 13 * f,
          2 + f * 4.5, 2 + f * 4.5, canCol);
      }
    }
  }
  function swSceneBack() {
    // night sky band + rooftops above the wall
    var sky = ctx.createLinearGradient(0, 0, 0, 120);
    sky.addColorStop(0, '#141033'); sky.addColorStop(1, '#3b1d63');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, WALL_W, 70);
    for (var i = 0; i < 46; i++) {
      var sx = (i * 173) % WALL_W, sy = (i * 37) % 74 + 6;
      ctx.globalAlpha = .35 + .6 * Math.abs(Math.sin(swT / 700 + i));
      swEll(sx, sy, 2, 2, '#fef9c3');
    }
    ctx.globalAlpha = 1;
    swEll(918, 42, 27, 27, '#fef3c7'); swEll(906, 34, 23, 23, '#1d1445');
    ctx.fillStyle = '#241247';
    [[0, 58, 150], [170, 44, 120], [330, 62, 170], [540, 40, 130], [700, 58, 160], [880, 48, 130]].forEach(function (b) {
      ctx.fillRect(b[0], b[1], b[2], 70 - b[1]);
    });
    ctx.fillStyle = 'rgba(253,224,71,.85)';
    for (var wi = 0; wi < 26; wi++) {
      if ((wi * 7) % 3) ctx.fillRect(18 + (wi * 149) % 950, 58 + (wi * 23) % 30, 9, 11);
    }
    // brick wall body
    ctx.fillStyle = '#5b1830'; ctx.fillRect(0, 64, WALL_W, WALL_H - 64);
    var bh = 42, bw = 116;
    for (var row = 0; row * bh < WALL_H - 64; row++) {
      var off = (row % 2) * (bw / 2);
      for (var col = -1; col * bw < WALL_W + bw; col++) {
        var x = col * bw + off, y = 64 + row * bh;
        var v = ((row * 31 + col * 17) % 23 + 23) % 23;
        ctx.fillStyle = 'rgb(' + (128 + v * 2) + ',' + (52 + v) + ',' + (64 + v) + ')';
        swRR(x + 3, y + 3, bw - 6, bh - 6, 5); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(x + 6, y + 5, bw - 12, 5);
        if ((row * 13 + col * 7) % 29 === 0) { // chipped brick
          ctx.fillStyle = 'rgba(0,0,0,.22)';
          ctx.beginPath(); ctx.moveTo(x + 20, y + 30); ctx.lineTo(x + 44, y + 18); ctx.lineTo(x + 58, y + 32); ctx.closePath(); ctx.fill();
        }
      }
    }
    // old faded graffiti tags + arrows + stars (original squiggles)
    ctx.lineCap = 'round';
    [['rgba(56,189,248,.30)', 70, 640], ['rgba(74,222,128,.26)', 820, 300], ['rgba(251,191,36,.24)', 640, 660]].forEach(function (g, gi) {
      ctx.strokeStyle = g[0]; ctx.lineWidth = 13;
      ctx.beginPath();
      for (var s = 0; s <= 20; s++) {
        var gx = g[1] + s * 7, gy = g[2] + Math.sin(s / 2.4 + gi) * 20 - s * 1.2;
        if (s === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
      }
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(g[1] + 140, g[2] - 24); ctx.lineTo(g[1] + 168, g[2] - 30);
      ctx.lineTo(g[1] + 146, g[2] - 4); ctx.closePath(); ctx.fillStyle = g[0]; ctx.fill();
    });
    for (var st = 0; st < 7; st++) {
      var stx = 60 + (st * 151) % 900, sty = 150 + (st * 197) % 520;
      ctx.fillStyle = 'rgba(255,255,255,.13)';
      ctx.beginPath();
      for (var p = 0; p < 10; p++) {
        var a = p / 10 * Math.PI * 2 - Math.PI / 2, rr = p % 2 ? 7 : 16;
        var vx = stx + Math.cos(a) * rr, vy = sty + Math.sin(a) * rr;
        if (p === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
      }
      ctx.closePath(); ctx.fill();
    }
    // torn posters
    [[36, 470, '#fde68a', -0.06], [898, 520, '#bae6fd', 0.05]].forEach(function (po) {
      ctx.save(); ctx.translate(po[0], po[1]); ctx.rotate(po[3]);
      ctx.fillStyle = po[2]; swRR(-34, -46, 68, 92, 4); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.font = '900 17px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('LIVE', 0, -18); ctx.fillText('ART', 0, 2);
      swEll(0, 26, 13, 13, '#e11d48');
      ctx.fillStyle = 'rgba(255,255,255,.75)'; swRR(-16, -52, 32, 12, 3); ctx.fill();
      ctx.restore();
    });
    // pavement + puddle + scattered cans at the base
    var pav = ctx.createLinearGradient(0, WALL_H - 86, 0, WALL_H);
    pav.addColorStop(0, '#3f3358'); pav.addColorStop(1, '#1d1733');
    ctx.fillStyle = pav; ctx.fillRect(0, WALL_H - 86, WALL_W, 86);
    ctx.strokeStyle = 'rgba(255,255,255,.13)'; ctx.lineWidth = 3;
    for (var pv = 0; pv < 8; pv++) {
      ctx.beginPath(); ctx.moveTo(pv * 150 - 40, WALL_H); ctx.lineTo(pv * 128 + 30, WALL_H - 86); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, WALL_H - 86); ctx.lineTo(WALL_W, WALL_H - 86); ctx.stroke();
    swEll(770, WALL_H - 34, 118, 17, 'rgba(56,189,248,.28)');
    swEll(740, WALL_H - 38, 52, 8, 'rgba(244,114,182,.30)');
    swEll(806, WALL_H - 30, 40, 6, 'rgba(251,191,36,.30)');
    [['#f472b6', 52], ['#4ade80', 84], ['#fbbf24', 940]].forEach(function (c) {
      ctx.fillStyle = '#e2e8f0'; swRR(c[1], WALL_H - 52, 20, 32, 3); ctx.fill();
      ctx.fillStyle = c[0]; swRR(c[1], WALL_H - 43, 20, 14, 2); ctx.fill();
      swEll(c[1] + 10, WALL_H - 52, 10, 3.5, '#94a3b8');
    });
    var vg = ctx.createLinearGradient(0, 64, 0, WALL_H);
    vg.addColorStop(0, 'rgba(255,190,120,.10)'); vg.addColorStop(1, 'rgba(5,2,20,.34)');
    ctx.fillStyle = vg; ctx.fillRect(0, 64, WALL_W, WALL_H - 64);
  }
  function swLights() {
    for (var strand = 0; strand < 2; strand++) {
      var y0 = 14 + strand * 30;
      ctx.strokeStyle = 'rgba(15,10,35,.8)'; ctx.lineWidth = 3;
      ctx.beginPath();
      for (var fx = 0; fx <= WALL_W; fx += 40) {
        var fy = y0 + Math.sin(fx / WALL_W * Math.PI * (2 + strand)) * 17;
        if (fx === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
      for (var b = 0; b < 15; b++) {
        var bx = 34 + b * 66 + strand * 30;
        var by = y0 + Math.sin(bx / WALL_W * Math.PI * (2 + strand)) * 17;
        var col = ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80'][b % 4];
        var glow = .55 + .45 * Math.sin(swT / 420 + b * 1.3 + strand * 2);
        ctx.globalAlpha = .22 * glow + .1; swEll(bx, by + 13, 17, 17, col); ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(15,10,35,.8)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by + 7); ctx.stroke();
        swEll(bx, by + 14, 7.5, 9.5, col);
        swEll(bx - 2.5, by + 11, 2.4, 3.2, 'rgba(255,255,255,.9)');
      }
    }
  }
  function swGhostSlots() {
    // Faint "your face here" frames in the unused wall space.
    var lay = layoutWall(state.current && !state.current.decorative ? state.current : null);
    var startY = Math.max(150, lay.bottom + 26);
    if (startY > WALL_H - 300) return;
    ctx.save();
    ctx.setLineDash([12, 10]); ctx.lineWidth = 3.5;
    for (var i = 0; i < 3; i++) {
      var gx = 70 + i * 320, gy = startY;
      if (gy + 210 > WALL_H - 96) break;
      ctx.strokeStyle = 'rgba(255,255,255,.34)';
      swRR(gx, gy, 210, 210, 18); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = .3;
      swEll(gx + 105, gy + 108, 34, 38, '#f5d0fe');
      ctx.fillStyle = '#f5d0fe';
      ctx.beginPath(); ctx.moveTo(gx + 52, gy + 200); ctx.quadraticCurveTo(gx + 105, gy + 138, gx + 158, gy + 200);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.font = '900 27px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(i === 1 ? 'COMMENT ME!' : 'YOUR FACE HERE', gx + 105, gy + 38);
      ctx.setLineDash([12, 10]);
    }
    ctx.restore();
  }
  function swDrawParticles() {
    swParts = swParts.filter(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.kind === 'confetti' ? .07 : -.012;
      p.life -= .016; p.rot += .08;
      if (p.life <= 0) return false;
      ctx.save(); ctx.globalAlpha = Math.min(1, p.life * 1.6);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.kind === 'heart') {
        ctx.fillStyle = '#fb7185'; ctx.font = p.size * 2 + 'px system-ui';
        ctx.textAlign = 'center'; ctx.fillText('♥', 0, 0);
      } else if (p.kind === 'star') {
        ctx.fillStyle = p.col; ctx.font = p.size * 2 + 'px system-ui';
        ctx.textAlign = 'center'; ctx.fillText('★', 0, 0);
      } else {
        ctx.fillStyle = p.col; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      ctx.restore();
      return true;
    });
  }
  var swLastFrame = 0;
  function swArtFrame(t) {
    t = t || performance.now();
    if (t - swLastFrame < 33) { requestAnimationFrame(swArtFrame); return; }
    swLastFrame = t;
    swT = t;
    if (swPrevDone >= 0 && state.completedCount > swPrevDone) {
      swCelebrate = swT + 1700;
      var slot = currentSlot();
      swSpawn('confetti', slot ? slot.x + slot.w / 2 : 500, slot ? slot.y + 90 : 300, 42);
      swSpawn('star', 500, 240, 12);
    }
    swPrevDone = state.completedCount;
    if (state.boost > swPrevBoost + .25) swSpawn('heart', 860, 640, 7);
    swPrevBoost = state.boost;
    drawWall();
    requestAnimationFrame(swArtFrame);
  }


  // ------------------------------------------------------------ boot
  restore();
  startNext();
  renderAll();
  feed.push({ viewer: null, text: '🎨 Spray Wall open — comment ME to get on the mural!' });
  setInterval(tick, 50);
  requestAnimationFrame(swArtFrame);
  setInterval(save, SETTINGS.saveIntervalMs);


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "sw-wall-wrap", "glyphs": ["🎨", "✨", "💦", "⭐", "🫧"], "idle": ["👀", "🎨", "😎", "✨"], "comboName": "🎨 SPRAY COMBO", "rankLabel": "🧑‍🎨 NOW SPRAYING!", "gift": {"small": "🎨 COLOUR PORTRAIT", "medium": "💦 LARGE + SPLASH", "large": "👑 XL GOLD PORTRAIT!"}, "endPhases": ["sealing"], "attractPhases": ["idle"], "teach": ["💬 Comment ME to get sprayed on the mural!", "❤️ Likes = faster spraying", "🎁 Gifts = bigger portrait, queue-jump"], "baseFreq": 740, "decimals": 0};
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    if (getComputedStyle(scene).position === 'static') scene.style.position = 'relative';
    function mk(cls, parent, text) { var d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; (parent || scene).appendChild(d); return d; }
    ['p2-amb-far', 'p2-amb-near'].forEach(function (cls, layer) {
      var amb = mk('p2-amb ' + cls);
      for (var i = 0; i < 9; i++) {
        var s = document.createElement('span');
        s.textContent = CFG.glyphs[i % CFG.glyphs.length];
        s.style.left = ((i * 73 + layer * 31) % 100) + '%';
        s.style.top = ((i * 37 + layer * 53) % 92) + '%';
        s.style.fontSize = (layer ? 30 + (i % 3) * 12 : 20 + (i % 3) * 8) + 'px';
        s.style.animationDelay = (-i * 1.7) + 's';
        amb.appendChild(s);
      }
    });
    var root = mk('p2-root');
    var hero = mk('p2-hero', root);
    var heroMain = mk('p2-hero-main', hero), heroNum = mk('p2-hero-num', hero), heroSub = mk('p2-hero-sub', hero);
    var comboEl = mk('p2-combo', root), attractEl = mk('p2-attract', root);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute'; muteBtn.type = 'button';
    function muteLabel() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; muteBtn.title = TikLive.audio.isMuted() ? 'Unmute SFX' : 'Mute SFX'; }
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); muteLabel(); if (!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    muteLabel(); root.appendChild(muteBtn);
    var lastEventAt = Date.now(), combo = 0, comboTimer = 0, bestCombo = 0;
    var shownNum = null, targetNum = 0, lastKey = null, lastRankFx = 0, lastPhase = state.phase, teachIdx = 0, lastTeachAt = 0, lastLikeFx = 0;
    function sfx(tier) {
      var f = CFG.baseFreq, steps = tier === 'large' ? [1, 1.25, 1.5, 2, 2.5] : tier === 'medium' ? [1, 1.5, 2] : [1.5];
      steps.forEach(function (m, i) { setTimeout(function () { TikLive.audio.beep(Math.round(f * m), tier === 'large' ? 240 : 150); }, i * 85); });
      if (tier === 'large') setTimeout(function () { TikLive.audio.thud(); }, 60);
    }
    function burst(n, xPct, yPct, power) {
      for (var i = 0; i < n && root.childElementCount < 55; i++) {
        var p = mk('p2-part', root, CFG.glyphs[Math.floor(Math.random() * CFG.glyphs.length)]);
        var ang = Math.random() * Math.PI * 2, dist = (60 + Math.random() * 190) * power;
        var dx = Math.cos(ang) * dist, up = -Math.abs(Math.sin(ang)) * dist - 70 * power, fall = 260 + Math.random() * 320;
        p.style.left = xPct + '%'; p.style.top = yPct + '%';
        p.style.fontSize = (22 + Math.random() * 30 * power) + 'px';
        var anim = p.animate([
          { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'translate(calc(-50% + ' + dx * .7 + 'px), calc(-50% + ' + up + 'px)) scale(1.15) rotate(' + (Math.random() * 220 - 110) + 'deg)', opacity: 1, offset: .38 },
          { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + (up + fall) + 'px)) scale(.8) rotate(' + (Math.random() * 420 - 210) + 'deg)', opacity: 0 }
        ], { duration: 950 + Math.random() * 750, easing: 'cubic-bezier(.17,.67,.35,1)' });
        anim.onfinish = (function (el) { return function () { el.remove(); }; })(p);
      }
    }
    function floatText(text, xPct, yPct, big) {
      var el = mk('p2-float' + (big ? ' p2-float-big' : ''), root, text);
      el.style.left = xPct + '%'; el.style.top = yPct + '%';
      var anim = el.animate([
        { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 },
        { transform: 'translate(-50%,-90%) scale(1.12)', opacity: 1, offset: .22 },
        { transform: 'translate(-50%,-190%) scale(1)', opacity: 1, offset: .7 },
        { transform: 'translate(-50%,-260%) scale(.96)', opacity: 0 }
      ], { duration: big ? 2100 : 1600, easing: 'ease-out' });
      anim.onfinish = function () { el.remove(); };
    }
    function shake(power) {
      scene.animate([
        { transform: 'translate(0,0)' }, { transform: 'translate(' + -9 * power + 'px,' + 5 * power + 'px)' },
        { transform: 'translate(' + 8 * power + 'px,' + -6 * power + 'px)' }, { transform: 'translate(' + -5 * power + 'px,' + -3 * power + 'px)' },
        { transform: 'translate(0,0)' }
      ], { duration: 420, easing: 'ease-out' });
    }
    function squash(el, amt) {
      if (!el) return;
      var pre = el === hero ? 'translateX(-50%) ' : '';
      el.animate([
        { transform: pre + 'scale(1,1)' },
        { transform: pre + 'scale(' + (1 + amt) + ',' + (1 - amt) + ')' },
        { transform: pre + 'scale(' + (1 - amt * .6) + ',' + (1 + amt * .8) + ')' },
        { transform: pre + 'scale(1,1)' }
      ], { duration: 460, easing: 'ease-out' });
    }
    function bumpCombo() {
      combo++; bestCombo = Math.max(bestCombo, combo);
      clearTimeout(comboTimer);
      comboTimer = setTimeout(function () { combo = 0; comboEl.classList.remove('p2-show'); }, 4500);
      if (combo >= 3) {
        comboEl.textContent = CFG.comboName + ' ×' + combo;
        comboEl.classList.add('p2-show'); squash(comboEl, .16);
        if (combo === 5 || combo === 10 || combo === 20) { floatText(CFG.comboName + ' ×' + combo + '!', 50, 38, true); burst(16, 50, 40, 1.1); sfx('medium'); }
      }
    }
    TikLive.on('*', function (ev) {
      lastEventAt = Date.now();
      var x = 22 + Math.random() * 56;
      if (ev.type === 'gift') {
        var tier = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(); sfx(tier); squash(hero, tier === 'large' ? .14 : .08);
        var label = CFG.gift[tier] + ' ' + ev.viewer.name;
        setTimeout(function () {
          floatText(label, x, 46, tier !== 'small');
          burst(tier === 'large' ? 34 : tier === 'medium' ? 20 : 10, x, 48, tier === 'large' ? 1.5 : tier === 'medium' ? 1.1 : .75);
          if (tier === 'large') shake(1.4); else if (tier === 'medium') shake(.6);
        }, tier === 'small' ? 60 : 190);
      } else if (ev.type === 'like') {
        bumpCombo();
        if (Date.now() - lastLikeFx > 1100) { lastLikeFx = Date.now(); floatText('❤️ +' + (ev.count || 1), x, 62, false); burst(5, x, 64, .55); TikLive.audio.beep(CFG.baseFreq * 2, 70); }
      } else if (ev.type === 'comment') {
        bumpCombo(); floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], x, 58, false);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(); floatText((ev.type === 'share' ? '🔁 ' : ev.type === 'follow' ? '➕ ' : '👋 ') + ev.viewer.name, x, 54, false);
        burst(8, x, 56, .7); sfx('small');
      }
    });
    function heroInfo() { var e=state.current;
    if(!e)return{main:'🎨 WALL #'+state.wallNumber,num:state.completed.length,unit:' portraits',sub:state.queue.length+' waiting · comment ME to join',key:'none'};
    var pct=e.dots&&e.dots.length?Math.min(100,Math.round(e.revealed/e.dots.length*100)):0;
    var sub=state.queue.length+' waiting · speed ×'+(1+state.boost).toFixed(1);
    if(pct>=85)sub='✨ Final touches — almost on the wall!';
    if(state.phase==='sealing')sub='💎 Sealing the shine…';
    return{main:'🧑‍🎨 '+e.viewer.name,num:pct,unit:'% sprayed',sub:sub,key:e.viewer.name,hot:pct>=85}; }
    setInterval(function () {
      var info; try { info = heroInfo(); } catch (e) { info = null; }
      if (info) {
        heroMain.textContent = info.main;
        heroSub.textContent = info.sub || '';
        hero.classList.toggle('p2-hot', !!info.hot);
        targetNum = Number(info.num) || 0;
        if (shownNum === null || info.key === 'none') shownNum = targetNum;
        shownNum += (targetNum - shownNum) * .55;
        if (Math.abs(targetNum - shownNum) < .05) shownNum = targetNum;
        heroNum.textContent = shownNum.toFixed(CFG.decimals) + (info.unit || '');
        if (info.key && lastKey && info.key !== lastKey && Date.now() - lastRankFx > 4000 && CFG.endPhases.indexOf(state.phase) === -1) { lastRankFx = Date.now();
          floatText(CFG.rankLabel + ' ' + info.main, 50, 30, true); burst(18, 50, 34, 1.15); sfx('medium'); squash(hero, .12);
        }
        if (info.key) lastKey = info.key;
      }
      if (state.phase !== lastPhase) {
        if (CFG.endPhases.indexOf(state.phase) !== -1) {
          burst(42, 50, 30, 1.6); setTimeout(function () { burst(30, 26, 42, 1.25); burst(30, 74, 42, 1.25); }, 320);
          if (bestCombo >= 5) floatText('Best ' + CFG.comboName + ' ×' + bestCombo, 50, 66, true);
          squash(hero, .15);
        }
        lastPhase = state.phase;
      }
      var idleMs = Date.now() - lastEventAt;
      var attract = idleMs > 9000 || CFG.attractPhases.indexOf(state.phase) !== -1;
      if (attract) {
        if (Date.now() - lastTeachAt > 3400) { lastTeachAt = Date.now(); attractEl.textContent = CFG.teach[teachIdx++ % CFG.teach.length]; }
        attractEl.classList.add('p2-show');
      } else attractEl.classList.remove('p2-show');
      if (idleMs > 7000 && Math.random() < .16) floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], 15 + Math.random() * 70, 66, false);
    }, 150);
  })();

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
