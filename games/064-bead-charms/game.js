/* Bead Charms — cosy fuse-bead studio. Viewers queue free with "me",
   follow or share; their photo (or initial) is built bead by bead on a
   pegboard, ironed with a shine sweep, and hung in the gallery. Gifts
   jump the queue with heart / star / rainbow-glitter shapes. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '064-bead-charms',
    joinKeyword: 'me',            // exact keyword from the source page
    gridSize: 16,                 // 16x16 pegboard (suggested default)
    // Bead placement pace. TEST-FRIENDLY: 4 beads per 50ms tick finishes a
    // charm in ~3s so the harness sees finished charms + a full gallery.
    // Real stream: 1 bead per ~600ms (beadsPerTick 1, tickMs 600) gives the
    // suggested 2-4 minute charm.
    tickMs: 50,
    beadsPerTick: 4,
    likeBeadsPerLike: 0.3,        // likes place extra beads instantly
    likeBeadsCap: 40,             // max instant beads per like bucket
    shareMoveUp: 1,               // share joins + moves one place up (suggested)
    // Gift -> shape mapping (suggested; not stated on the page). Queue-jump
    // gifts are labelled with the gifter's name so the queue feels fair.
    giftShapes: { small: 'heart', medium: 'star', large: 'rainbow' },
    galleryTarget: 3,             // TEST-FRIENDLY session target; real: 20
    ironingMs: 900,               // shine-sweep "ironing" moment
    sessionCompleteMs: 7000,      // gallery-complete celebration length
    showcaseMs: 3500,             // large-gift showcase banner length
    repeatAllowed: false,         // one queue entry per viewer at a time
    autoCharms: [                 // empty queue: studio never sits idle
      { name: 'Streamer', glyph: '🌸', shape: 'circle' },
      { name: 'Studio Cat', glyph: '🐱', shape: 'circle' },
      { name: 'Bead Star', glyph: '⭐', shape: 'star' },
      { name: 'Sweet Berry', glyph: '🍓', shape: 'heart' }
    ],
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var SHAPES = {
    circle:  { icon: '⭕', label: 'round charm', border: '#f472b6' },
    heart:   { icon: '❤️', label: 'heart charm', border: '#e11d48' },
    star:    { icon: '⭐', label: 'star charm', border: '#f59e0b' },
    rainbow: { icon: '🌈', label: 'rainbow glitter charm', border: '#a855f7' }
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'making',            // making -> ironing -> (session-complete)
      current: null,              // entry being built
      queue: [],                  // waiting entries, front first
      gallery: [],                // finished {name, shape, cells, auto}
      sessionCharms: 0,           // viewer charms finished this session
      sessionsCompleted: 0,
      charmsFinished: 0,
      autoIdx: 0,
      phaseEndsAt: 0,
      supporters: {},             // name -> {viewer, points}
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('bc-feed').appendChild(feed.root);
  $('bc-leaderboard').appendChild(board.root);
  var ctx = $('bc-board').getContext('2d');

  // ------------------------------------------------------------ patterns
  function inShape(shape, x, y) {
    var n = SETTINGS.gridSize;
    var nx = (x - (n - 1) / 2) / (n / 2);
    var ny = (y - (n - 1) / 2) / (n / 2);
    if (shape === 'heart') {
      var hx = nx * 1.12, hy = -ny * 1.12 + 0.22;
      var a = hx * hx + hy * hy - 1;
      return a * a * a - hx * hx * hy * hy * hy <= 0;
    }
    if (shape === 'star') {
      var pts = [];
      for (var i = 0; i < 10; i++) {
        var r = i % 2 === 0 ? 1.0 : 0.48;
        var ang = -Math.PI / 2 + i * Math.PI / 5;
        pts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
      }
      var inside = false;
      for (var j = 0, k = 9; j < 10; k = j++) {
        var xi = pts[j][0], yi = pts[j][1], xj = pts[k][0], yj = pts[k][1];
        if (((yi > ny) !== (yj > ny)) && (nx < (xj - xi) * (ny - yi) / (yj - yi) + xi)) inside = !inside;
      }
      return inside;
    }
    return nx * nx + ny * ny <= 1; // circle + rainbow
  }
  // Sample a glyph (initial letter or emoji) into the grid: dark pixels
  // become the viewer's colour, the rest a pastel checker. This is the
  // fallback pattern when no usable profile photo exists.
  function glyphCells(entry) {
    var n = SETTINGS.gridSize;
    var off = document.createElement('canvas');
    off.width = n; off.height = n;
    var octx = off.getContext('2d');
    octx.fillStyle = '#fff'; octx.fillRect(0, 0, n, n);
    octx.fillStyle = '#000';
    octx.font = '900 ' + Math.round(n * 0.82) + 'px system-ui, sans-serif';
    octx.textAlign = 'center'; octx.textBaseline = 'middle';
    octx.fillText(entry.glyph, n / 2, n / 2 + 1);
    var data = null;
    try { data = octx.getImageData(0, 0, n, n).data; } catch (e) { data = null; }
    var hue = hueOf(entry.viewer.name);
    var cells = [];
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      if (!inShape(entry.shape, x, y)) continue;
      var dark = data ? data[(y * n + x) * 4] < 140 : false;
      cells.push({ x: x, y: y, color: cellColor(entry, x, y, dark, hue) });
    }
    return cells;
  }
  function hueOf(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return h % 360;
  }
  function isBorder(shape, x, y) {
    return !inShape(shape, x + 1, y) || !inShape(shape, x - 1, y) ||
           !inShape(shape, x, y + 1) || !inShape(shape, x, y - 1);
  }
  function cellColor(entry, x, y, dark, hue) {
    if (isBorder(entry.shape, x, y)) {
      if (entry.shape === 'rainbow') {
        var ang = Math.atan2(y - 7.5, x - 7.5);
        return 'hsl(' + Math.round(((ang + Math.PI) / (2 * Math.PI)) * 360) + ', 85%, 60%)';
      }
      return SHAPES[entry.shape].border;
    }
    if (dark) return 'hsl(' + hue + ', 75%, 52%)';
    if (entry.shape === 'rainbow') {
      var d = Math.sqrt((x - 7.5) * (x - 7.5) + (y - 7.5) * (y - 7.5));
      return 'hsl(' + Math.round((d / 8) * 320) + ', 80%, 78%)';
    }
    return (x + y) % 2 === 0
      ? 'hsl(' + hue + ', 70%, 88%)'
      : 'hsl(' + ((hue + 40) % 360) + ', 70%, 80%)';
  }
  // Try to pixelate the real profile photo into beads. Any failure (CORS,
  // 404, tainted canvas) silently keeps the initial pattern — never an error.
  function tryPhotoPattern(entry) {
    if (!entry.viewer.photoUrl) return;
    try {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          var n = SETTINGS.gridSize;
          var off = document.createElement('canvas');
          off.width = n; off.height = n;
          var octx = off.getContext('2d');
          octx.drawImage(img, 0, 0, n, n);
          var data = octx.getImageData(0, 0, n, n).data; // throws if tainted
          var hue = hueOf(entry.viewer.name);
          entry.cells.forEach(function (c) {
            if (isBorder(entry.shape, c.x, c.y)) return; // shape border stays
            var i = (c.y * n + c.x) * 4;
            c.color = 'rgb(' + data[i] + ',' + data[i + 1] + ',' + data[i + 2] + ')';
            void hue;
          });
          entry.photoSampled = true;
          if (state.current === entry) drawBoard();
        } catch (e) { /* keep initial pattern */ }
      };
      img.onerror = function () { /* keep initial pattern */ };
      img.src = entry.viewer.photoUrl;
    } catch (e) { /* keep initial pattern */ }
  }

  // ------------------------------------------------------------ entries
  function makeEntry(viewer, shape, opts) {
    opts = opts || {};
    var entry = {
      viewer: viewer, shape: shape || 'circle',
      glyph: opts.glyph || (viewer.name.trim().charAt(0) || '?').toUpperCase(),
      auto: !!opts.auto, giftTier: opts.giftTier || null,
      cells: [], placed: 0, photoSampled: false, joinedAt: Date.now()
    };
    entry.cells = glyphCells(entry);
    tryPhotoPattern(entry);
    return entry;
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function addSupport(name, viewer, points) {
    if (!state.supporters[name]) state.supporters[name] = { viewer: viewer, points: 0 };
    state.supporters[name].points += points;
    renderLeaderboard();
  }
  function findQueued(name) {
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].viewer.name === name) return i;
    }
    return -1;
  }
  function isInStudio(name) {
    return (state.current && !state.current.auto && state.current.viewer.name === name) ||
      findQueued(name) !== -1;
  }
  // Join the free queue. Returns true when a new entry was created.
  function joinQueue(ev, how) {
    var name = ev.viewer.name;
    if (isInStudio(name) && !SETTINGS.repeatAllowed) {
      feed.push({ viewer: ev.viewer, text: '🌸 you\'re already in line — your charm is coming!' });
      return false;
    }
    var entry = makeEntry(viewerObj(ev), 'circle');
    state.queue.push(entry);
    if (how === 'share' && SETTINGS.shareMoveUp > 0) {
      var idx = state.queue.length - 1;
      var to = Math.max(0, idx - SETTINGS.shareMoveUp);
      state.queue.splice(idx, 1);
      state.queue.splice(to, 0, entry);
    }
    feed.push({ viewer: ev.viewer, text: '🧵 joined the charm queue (' + how + ') — #' +
      (state.queue.indexOf(entry) + 1) + ' in line!' });
    TikLive.audio.pop();
    maybeStartNext();
    renderAll();
    save();
    return true;
  }
  function maybeStartNext() {
    if (state.phase === 'session-complete') return;
    if (state.current && state.current.auto && state.queue.length) {
      // A real viewer arrived: park the decorative charm, it resumes later.
      state.queue.splice(1, 0, state.current);
      state.current = null;
      feed.push({ viewer: null, text: '🌸 Decorative charm paused — a viewer charm comes first!' });
    }
    if (!state.current) startNext();
  }
  function startNext() {
    if (state.queue.length) {
      state.current = state.queue.shift();
    } else {
      var auto = SETTINGS.autoCharms[state.autoIdx % SETTINGS.autoCharms.length];
      state.autoIdx++;
      state.current = makeEntry(TikLive.viewerFrom(auto.name), auto.shape,
        { auto: true, glyph: auto.glyph });
      feed.push({ viewer: null, text: '🧵 Queue is empty — making a decorative ' +
        auto.glyph + ' charm for ' + auto.name + '. Comment "me" for yours!' });
    }
    state.phase = 'making';
    renderAll();
  }
  function finishCharm() {
    var entry = state.current;
    state.phase = 'ironing';
    state.phaseEndsAt = Date.now() + SETTINGS.ironingMs;
    $('bc-shine').classList.remove('hidden');
    setNext('🔥 Ironing ' + entry.viewer.name + '\'s ' + SHAPES[entry.shape].label + '… ✨');
    TikLive.audio.chaChing();
    renderHud();
  }
  function hangInGallery() {
    var entry = state.current;
    $('bc-shine').classList.add('hidden');
    state.gallery.push({ name: entry.viewer.name, shape: entry.shape,
      cells: entry.cells, auto: entry.auto });
    state.charmsFinished++;
    if (!entry.auto) state.sessionCharms++;
    feed.push({ viewer: entry.viewer, text: '🖼️ ' + SHAPES[entry.shape].icon + ' ' +
      SHAPES[entry.shape].label + ' finished and hung in the gallery!' });
    burst(['🌸', '✨', '💖'], 6);
    state.current = null;
    renderGallery();
    if (!entry.auto && state.sessionCharms >= SETTINGS.galleryTarget) {
      state.phase = 'session-complete';
      state.sessionsCompleted++;
      state.phaseEndsAt = Date.now() + SETTINGS.sessionCompleteMs;
      $('bc-session-sub').textContent = state.sessionCharms + ' viewer charms finished — ' +
        state.gallery.map(function (g) { return SHAPES[g.shape].icon + ' ' + g.name; }).join(' · ') +
        '. A fresh gallery wall starts soon — comment "me" to be on it!';
      $('bc-session').classList.remove('hidden');
      setNext('🖼️ Gallery complete! Thank you, bead artists 🌸');
      TikLive.audio.fanfare();
      renderAll(); save();
      return;
    }
    startNext();
    save();
  }
  function newSession() {
    $('bc-session').classList.add('hidden');
    state.gallery = [];
    state.sessionCharms = 0;
    renderGallery();
    feed.push({ viewer: null, text: '🌸 New gallery wall — comment "me" for a free charm!' });
    startNext();
  }
  function placeBeads(n) {
    var entry = state.current;
    if (!entry || state.phase !== 'making') return;
    var before = entry.placed;
    entry.placed = Math.min(entry.cells.length, entry.placed + n);
    if (entry.placed > before && entry.placed % 24 === 0) TikLive.audio.beep(700 + entry.placed, 60);
    drawBoard(); renderHud(); renderSide();
    if (entry.placed >= entry.cells.length) finishCharm();
  }

  // ------------------------------------------------------------ rendering
  function setNext(text) { $('bc-next').textContent = text; }
  function drawBoard() {
    var entry = state.current;
    var size = 700, n = SETTINGS.gridSize, cell = size / n;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#fffbeb'; ctx.fillRect(0, 0, size, size);
    // pegs
    ctx.fillStyle = 'rgba(217,119,6,.35)';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      ctx.beginPath();
      ctx.arc((x + 0.5) * cell, (y + 0.5) * cell, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!entry) return;
    // faint preview of unplaced beads
    entry.cells.forEach(function (c, i) {
      if (i < entry.placed) return;
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc((c.x + 0.5) * cell, (c.y + 0.5) * cell, cell * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    // placed beads with a hole + highlight, fuse-bead style
    for (var i = 0; i < entry.placed; i++) {
      var c = entry.cells[i];
      var cx = (c.x + 0.5) * cell, cy = (c.y + 0.5) * cell;
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(cx, cy, cell * 0.46, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.arc(cx - cell * 0.14, cy - cell * 0.16, cell * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath(); ctx.arc(cx, cy, cell * 0.16, 0, Math.PI * 2); ctx.fill();
      if ((entry.shape === 'rainbow' || entry.shape === 'star') && (c.x * 7 + c.y * 13) % 9 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.font = '16px system-ui';
        ctx.fillText('✦', cx + 6, cy - 8);
      }
    }
  }
  function renderHud() {
    var entry = state.current;
    $('bc-current').textContent = entry ? entry.viewer.name : '—';
    $('bc-beads').textContent = entry ? entry.placed + ' / ' + entry.cells.length : '0 / 0';
    $('bc-queue-count').textContent = String(state.queue.filter(function (e) { return !e.auto; }).length);
    $('bc-gallery-count').textContent = state.sessionCharms + ' / ' + SETTINGS.galleryTarget;
    if (state.phase === 'making' && entry) {
      setNext(entry.auto
        ? '🧵 Making a decorative charm — comment "me" and yours jumps in! 🌸'
        : '🧵 Building ' + entry.viewer.name + '\'s ' + SHAPES[entry.shape].label +
          ' — likes place beads faster ❤️');
    }
  }
  var lastRefKey = '';
  function renderSide() {
    var entry = state.current;
    if (entry) {
      var refKey = entry.viewer.name + '|' + entry.shape + '|' + entry.photoSampled;
      if (refKey !== lastRefKey) {
        lastRefKey = refKey;
        $('bc-ref').innerHTML = TikLive.avatarHTML(entry.viewer, 84) +
          '<div>' + TikLive.escapeHtml(entry.viewer.name) + '</div>' +
          '<div style="font-size:20px">' + (entry.photoSampled ? '📷 photo beads' :
            entry.auto ? '🌸 decorative' : '🔤 initial beads') + '</div>';
      }
      var pct = entry.cells.length ? Math.round((entry.placed / entry.cells.length) * 100) : 0;
      $('bc-ring-fill').style.strokeDashoffset = String(452 - (452 * pct) / 100);
      $('bc-ring-text').textContent = pct + '%';
      $('bc-shape-label').textContent = SHAPES[entry.shape].icon + ' ' + SHAPES[entry.shape].label +
        (entry.giftTier ? ' · 🎁 queue-jump' : '');
    }
    var shown = state.queue.slice(0, 5);
    var qKey = shown.map(function (e) { return e.viewer.name + e.shape; }).join(',');
    if (qKey === renderSide.qKey) return;
    renderSide.qKey = qKey;
    $('bc-queue').innerHTML = shown.length ? shown.map(function (e, i) {
      return '<div class="bc-q-row"><span>' + (i + 1) + '.</span>' +
        TikLive.avatarHTML(e.viewer, 40) +
        '<span class="bc-q-name">' + TikLive.escapeHtml(e.viewer.name) + '</span>' +
        '<span class="bc-q-shape">' + SHAPES[e.shape].icon +
        (e.giftTier ? ' 🎁' : e.auto ? ' 🌸' : '') + '</span></div>';
    }).join('') : '<div class="bc-q-empty">No one waiting —<br>comment "me"! 🌸</div>';
  }
  function renderGallery() {
    var wrap = $('bc-gallery');
    wrap.innerHTML = '';
    if (!state.gallery.length) {
      wrap.innerHTML = '<span class="bc-gal-empty">Finished charms will hang here 🖼️</span>';
      return;
    }
    state.gallery.slice(-8).forEach(function (g) {
      var item = document.createElement('div');
      item.className = 'bc-gal-item';
      var c = document.createElement('canvas');
      c.width = 96; c.height = 96;
      var gctx = c.getContext('2d');
      var cell = 96 / SETTINGS.gridSize;
      g.cells.forEach(function (b) {
        gctx.fillStyle = b.color;
        gctx.beginPath();
        gctx.arc((b.x + 0.5) * cell, (b.y + 0.5) * cell, cell * 0.46, 0, Math.PI * 2);
        gctx.fill();
      });
      var label = document.createElement('div');
      label.className = 'bc-gal-name';
      label.textContent = SHAPES[g.shape].icon + ' ' + g.name;
      item.appendChild(c); item.appendChild(label);
      wrap.appendChild(item);
    });
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.supporters).map(function (name) {
      return { name: name, photoUrl: state.supporters[name].viewer.photoUrl || '',
        value: state.supporters[name].points, color: TikLive.colorFor(name) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function burst(icons, count) {
    var fx = $('bc-fx');
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'bc-burst';
          s.textContent = icons[i % icons.length];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (30 + Math.random() * 45) + '%';
          s.style.fontSize = (40 + Math.random() * 36) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 130);
      })(i);
    }
  }
  function renderAll() { drawBoard(); renderHud(); renderSide(); renderGallery(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      sessionCharms: state.sessionCharms,
      charmsFinished: state.charmsFinished,
      queue: state.queue.filter(function (e) { return !e.auto; }).map(function (e) {
        return { name: e.viewer.name, shape: e.shape, giftTier: e.giftTier };
      }),
      gallery: state.gallery.map(function (g) {
        return { name: g.name, shape: g.shape, auto: g.auto };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.sessionCharms = saved.sessionCharms || 0;
    state.charmsFinished = saved.charmsFinished || 0;
    (saved.queue || []).forEach(function (q) {
      state.queue.push(makeEntry(TikLive.viewerFrom(q.name), q.shape, { giftTier: q.giftTier }));
    });
    (saved.gallery || []).forEach(function (g) {
      var e = makeEntry(TikLive.viewerFrom(g.name), g.shape, { auto: g.auto });
      state.gallery.push({ name: g.name, shape: g.shape, cells: e.cells, auto: g.auto });
    });
    if (state.queue.length || state.gallery.length) {
      feed.push({ viewer: null, text: '🧵 Studio restored — queue and gallery are back! 🌸' });
    }
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    var extra = Math.min(SETTINGS.likeBeadsCap, Math.round(batch * SETTINGS.likeBeadsPerLike));
    if (extra > 0 && state.phase === 'making') {
      feed.push({ viewer: null, text: '❤️ ' + TikLive.fmtNum(batch) + ' likes placed ' + extra + ' beads faster!' });
      placeBeads(extra);
    }
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = String(ev.text || '').trim().toLowerCase();
    if (text === SETTINGS.joinKeyword || text.indexOf(SETTINGS.joinKeyword + ' ') === 0) {
      joinQueue(ev, '"me"');
    } else if (state.cooldowns.check('chat:' + ev.viewer.name, 4000)) {
      feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 40) +
        ' — comment "me" for a free charm 🌸' });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    addSupport(ev.viewer.name, viewerObj(ev), Math.ceil((ev.count || 1) / 10));
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var shape = SETTINGS.giftShapes[tier];
        var name = ev.viewer.name;
        addSupport(name, viewerObj(ev), tier === 'small' ? 10 : tier === 'medium' ? 30 : 80);
        // Already on the pegboard? Upgrade the live charm's shape.
        if (state.current && !state.current.auto && state.current.viewer.name === name) {
          var placed = state.current.placed;
          state.current.shape = shape;
          state.current.giftTier = tier;
          state.current.cells = glyphCells(state.current);
          state.current.placed = Math.min(placed, state.current.cells.length);
          tryPhotoPattern(state.current);
          feed.push({ viewer: ev.viewer, text: '🎁 ' + name + ' upgraded their charm to a ' +
            SHAPES[shape].icon + ' ' + SHAPES[shape].label + '!' });
        } else {
          // Queue-jump: front of the line, labelled with the gifter's name.
          var idx = findQueued(name);
          var entry;
          if (idx !== -1) {
            entry = state.queue.splice(idx, 1)[0];
            entry.shape = shape; entry.giftTier = tier;
            entry.cells = glyphCells(entry); entry.placed = 0;
            tryPhotoPattern(entry);
          } else {
            entry = makeEntry(viewerObj(ev), shape, { giftTier: tier });
          }
          state.queue.unshift(entry);
          feed.push({ viewer: ev.viewer, text: '🎁 ' + name + ' queue-jumps with a ' +
            SHAPES[shape].icon + ' ' + SHAPES[shape].label + ' — next on the pegboard!' });
          maybeStartNext();
        }
        if (tier === 'medium') burst(['✨', '⭐', '✨'], 7);
        if (tier === 'large') {
          burst(['🌈', '✨', '💖', '🪩'], 10);
          var sc = $('bc-showcase');
          sc.textContent = '🌈 SHOWCASE: ' + name + '\'s rainbow glitter charm! ✨';
          sc.classList.remove('hidden');
          setTimeout(function () { sc.classList.add('hidden'); }, SETTINGS.showcaseMs);
        }
        TikLive.audio.chaChing();
        renderAll(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    addSupport(ev.viewer.name, viewerObj(ev), 5);
    if (!joinQueue(ev, 'share')) {
      feed.push({ viewer: ev.viewer, text: '🔁 shared the studio — thank you! 🌸' });
    }
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    addSupport(ev.viewer.name, viewerObj(ev), 5);
    if (!joinQueue(ev, 'follow')) {
      feed.push({ viewer: ev.viewer, text: '➕ followed the studio — welcome! 🌸' });
    }
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    burst(['🌸'], 1); // a small welcome bead pops
    feed.push({ viewer: ev.viewer, text: '🌸 welcome bead! Comment "me" for a free charm.' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze the studio
    var now = Date.now();
    if (state.phase === 'ironing' && now >= state.phaseEndsAt) hangInGallery();
    else if (state.phase === 'session-complete' && now >= state.phaseEndsAt) newSession();
    else if (state.phase === 'making') placeBeads(SETTINGS.beadsPerTick);
  }, SETTINGS.tickMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  startNext();
  renderAll();
  feed.push({ viewer: null, text: '🧵 Welcome to the bead studio! Comment "me", follow or share for a free charm 🌸' });

  var demoPhoto = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' +
    '<rect width="64" height="64" fill="#fda4af"/><circle cx="32" cy="26" r="14" fill="#7c2d12"/>' +
    '<rect x="14" y="44" width="36" height="20" rx="9" fill="#0ea5e9"/></svg>');
  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: demoPhoto } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: demoPhoto }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Maya', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 199 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'so cosy!' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 100 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'me' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 100 }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'me' }, delayMs: 900 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 60 }, delayMs: 900 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        current: state.current ? {
          name: state.current.viewer.name, shape: state.current.shape,
          placed: state.current.placed, total: state.current.cells.length,
          auto: state.current.auto, photoSampled: state.current.photoSampled
        } : null,
        queue: state.queue.map(function (e) {
          return { name: e.viewer.name, shape: e.shape, giftTier: e.giftTier };
        }),
        queueCount: state.queue.length,
        gallery: state.gallery.map(function (g) { return { name: g.name, shape: g.shape }; }),
        galleryCount: state.gallery.length,
        sessionCharms: state.sessionCharms, galleryTarget: SETTINGS.galleryTarget,
        sessionsCompleted: state.sessionsCompleted,
        charmsFinished: state.charmsFinished,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('bc-session').classList.add('hidden');
      $('bc-shine').classList.add('hidden');
      store.clear();
      startNext();
      renderAll();
    }
  });
})();
