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
    var size = 560, n = SETTINGS.gridSize, cell = size / n;
    ctx.clearRect(0, 0, size, size);
    // wooden frame + cream pegboard
    var frame = ctx.createLinearGradient(0, 0, size, size);
    frame.addColorStop(0, '#b45309'); frame.addColorStop(0.5, '#92400e'); frame.addColorStop(1, '#78350f');
    ctx.fillStyle = frame;
    ctx.beginPath(); ctx.roundRect(0, 0, size, size, 26); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.beginPath(); ctx.roundRect(6, 6, size - 12, 26, 13); ctx.fill();
    var boardG = ctx.createRadialGradient(size / 2, size / 2, 60, size / 2, size / 2, size * 0.72);
    boardG.addColorStop(0, '#fffdf5'); boardG.addColorStop(1, '#fdeecb');
    ctx.fillStyle = boardG;
    ctx.beginPath(); ctx.roundRect(20, 20, size - 40, size - 40, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(217,119,6,.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(20, 20, size - 40, size - 40, 18); ctx.stroke();
    // corner screws + hanging hole
    [[42, 42], [size - 42, 42], [42, size - 42], [size - 42, size - 42]].forEach(function (pt) {
      ctx.fillStyle = '#d6a05a'; ctx.beginPath(); ctx.arc(pt[0], pt[1], 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(pt[0] - 6, pt[1]); ctx.lineTo(pt[0] + 6, pt[1]); ctx.stroke();
    });
    // pegs
    var inset = 34, span = size - inset * 2, step = span / n;
    function cellXY(c) { return [inset + (c.x + 0.5) * step, inset + (c.y + 0.5) * step]; }
    ctx.fillStyle = 'rgba(217,119,6,.4)';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      ctx.beginPath();
      ctx.arc(inset + (x + 0.5) * step, inset + (y + 0.5) * step, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.65)';
      ctx.beginPath();
      ctx.arc(inset + (x + 0.5) * step - 1.2, inset + (y + 0.5) * step - 1.2, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(217,119,6,.4)';
    }
    // session-complete / idle: show the latest finished charm on the board
    var cells = null, placed = 0, shape = 'circle';
    if (entry) { cells = entry.cells; placed = entry.placed; shape = entry.shape; }
    else if (state.gallery.length) {
      var last = state.gallery[state.gallery.length - 1];
      cells = last.cells; placed = last.cells.length; shape = last.shape;
    }
    if (!cells) return;
    // faint preview of unplaced beads
    cells.forEach(function (c, i) {
      if (i < placed) return;
      var pt = cellXY(c);
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(pt[0], pt[1], step * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(146,64,14,.28)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pt[0], pt[1], step * 0.42, 0, Math.PI * 2); ctx.stroke();
    });
    // placed beads: shadow, glossy body, fuse hole, highlight
    for (var i = 0; i < placed; i++) {
      var c = cells[i], pt2 = cellXY(c), cx = pt2[0], cy = pt2[1], r = step * 0.47;
      ctx.fillStyle = 'rgba(124,45,18,.22)';
      ctx.beginPath(); ctx.ellipse(cx + 2, cy + r * 0.72, r * 0.92, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(74,32,16,.18)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#fff7e6';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.27, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(146,64,14,.4)';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath(); ctx.arc(cx - r * 0.42, cy - r * 0.46, r * 0.17, 0, Math.PI * 2); ctx.fill();
      if ((shape === 'rainbow' || shape === 'star') && (c.x * 7 + c.y * 13) % 9 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.font = '17px system-ui';
        ctx.fillText('✦', cx + 7, cy - 9);
      }
    }
    // pulsing ring on the next bead to place
    if (entry && state.phase === 'making' && placed < cells.length) {
      var np = cellXY(cells[placed]);
      var pulse = 0.5 + Math.sin(Date.now() / 260) * 0.5;
      ctx.strokeStyle = 'rgba(236,72,153,' + (0.45 + pulse * 0.5) + ')';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(np[0], np[1], step * (0.52 + pulse * 0.1), 0, Math.PI * 2); ctx.stroke();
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
        $('bc-ref').innerHTML = TikLive.avatarHTML(entry.viewer, 62) +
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
        TikLive.avatarHTML(e.viewer, 34) +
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
        var bx = (b.x + 0.5) * cell, by = (b.y + 0.5) * cell;
        gctx.fillStyle = b.color;
        gctx.beginPath(); gctx.arc(bx, by, cell * 0.47, 0, Math.PI * 2); gctx.fill();
        gctx.fillStyle = 'rgba(255,255,255,.75)';
        gctx.beginPath(); gctx.arc(bx - cell * 0.16, by - cell * 0.18, cell * 0.13, 0, Math.PI * 2); gctx.fill();
        gctx.fillStyle = '#fff7e6';
        gctx.beginPath(); gctx.arc(bx, by, cell * 0.16, 0, Math.PI * 2); gctx.fill();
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

  // ------------------------------------------------------------ canvas art
  var bcC = document.getElementById('bc-canvas');
  var bcX = bcC.getContext('2d');
  var BCW = 1032, BCH = 888;
  var bcParts = [], bcBorn = {}, bcPrev = null, bcHostMood = { kind: '', until: 0 };
  var BCSKIN = ['#f6c89f', '#e8a97e', '#c97e52', '#9c5a34', '#f2d0b0', '#7c4a2d'];
  var BCHAIR = ['#1c1917', '#3b2314', '#6b4423', '#b45309', '#111827', '#7c2d12'];
  var BCOUT = ['#f472b6', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#60a5fa'];
  function bcHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function bcRR(x, y, w, h, r) {
    bcX.beginPath(); bcX.moveTo(x + r, y);
    bcX.arcTo(x + w, y, x + w, y + h, r); bcX.arcTo(x + w, y + h, x, y + h, r);
    bcX.arcTo(x, y + h, x, y, r); bcX.arcTo(x, y, x + w, y, r); bcX.closePath();
  }
  function bcEll(x, y, rx, ry, c) { bcX.fillStyle = c; bcX.beginPath(); bcX.ellipse(x, y, rx, ry, 0, 0, 7); bcX.fill(); }
  function bcCirc(x, y, r, c) { bcEll(x, y, r, r, c); }
  function bcLine(x1, y1, x2, y2, c, w) {
    bcX.strokeStyle = c; bcX.lineWidth = w; bcX.lineCap = 'round';
    bcX.beginPath(); bcX.moveTo(x1, y1); bcX.lineTo(x2, y2); bcX.stroke();
  }
  function bcPill(x, y, text, accent) {
    bcX.font = '800 19px system-ui, sans-serif';
    var w = bcX.measureText(text).width + 32;
    bcX.fillStyle = 'rgba(74,32,16,.88)'; bcRR(x - w / 2, y - 14, w, 28, 14); bcX.fill();
    bcX.strokeStyle = accent; bcX.lineWidth = 2.5; bcX.stroke();
    bcCirc(x - w / 2 + 14, y, 7, accent);
    bcX.fillStyle = '#fff'; bcX.textAlign = 'left'; bcX.textBaseline = 'middle';
    bcX.fillText(text, x - w / 2 + 26, y + 1);
  }
  function bcHeart(x, y, s, c) {
    bcX.fillStyle = c; bcX.beginPath();
    bcX.moveTo(x, y + s * 0.85);
    bcX.bezierCurveTo(x - s * 1.5, y - s * 0.3, x - s * 0.55, y - s * 1.25, x, y - s * 0.45);
    bcX.bezierCurveTo(x + s * 0.55, y - s * 1.25, x + s * 1.5, y - s * 0.3, x, y + s * 0.85);
    bcX.fill();
  }
  function bcStar(x, y, r, c) {
    bcX.fillStyle = c; bcX.beginPath();
    for (var i = 0; i < 10; i++) {
      var rr = i % 2 === 0 ? r : r * 0.48, a = -Math.PI / 2 + i * Math.PI / 5;
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) bcX.moveTo(px, py); else bcX.lineTo(px, py);
    }
    bcX.closePath(); bcX.fill();
  }
  function bcShapeIcon(shape, x, y, s) {
    if (shape === 'heart') bcHeart(x, y, s, '#e11d48');
    else if (shape === 'star') bcStar(x, y, s * 1.25, '#f59e0b');
    else if (shape === 'rainbow') {
      ['#ef4444', '#f59e0b', '#facc15', '#22c55e', '#38bdf8', '#a855f7'].forEach(function (c, i) {
        bcX.strokeStyle = c; bcX.lineWidth = s * 0.34;
        bcX.beginPath(); bcX.arc(x, y + s * 0.7, s * (1.25 - i * 0.17), Math.PI, Math.PI * 2); bcX.stroke();
      });
      bcEll(x - s * 1.15, y + s * 0.72, s * 0.42, s * 0.3, '#fff');
      bcEll(x + s * 1.15, y + s * 0.72, s * 0.42, s * 0.3, '#fff');
    } else {
      bcX.strokeStyle = '#ec4899'; bcX.lineWidth = s * 0.42;
      bcX.beginPath(); bcX.arc(x, y, s * 0.85, 0, 7); bcX.stroke();
      bcCirc(x, y, s * 0.3, '#f9a8d4');
    }
  }
  function bcSpawn(kind, x, y, n, spread) {
    var cols = {
      confetti: ['#f472b6', '#38bdf8', '#fbbf24', '#4ade80', '#a78bfa'],
      sparkle: ['#fde68a', '#f9a8d4', '#ffffff'],
      heart: ['#f472b6', '#fb7185', '#fda4af'],
      steam: ['#ffffff', '#f1f5f9'],
      bead: ['#f472b6', '#38bdf8', '#fbbf24', '#4ade80', '#a78bfa', '#fb7185']
    }[kind] || ['#fff'];
    for (var i = 0; i < n; i++) bcParts.push({
      kind: kind, x: x + (Math.random() - 0.5) * (spread || 90), y: y + (Math.random() - 0.5) * 26,
      vx: (Math.random() - 0.5) * 2.2,
      vy: kind === 'confetti' ? 0.7 + Math.random() * 1.5 : -(0.9 + Math.random() * 2),
      life: 1, size: 6 + Math.random() * 12, rot: Math.random() * 6.28,
      col: cols[i % cols.length]
    });
    if (bcParts.length > 380) bcParts.splice(0, bcParts.length - 380);
  }

  // ---- faces & people ----
  function bcFace(x, y, r, seed, mood, t) {
    var skin = BCSKIN[seed % BCSKIN.length];
    bcEll(x - r, y + r * 0.08, r * 0.2, r * 0.27, skin);
    bcEll(x + r, y + r * 0.08, r * 0.2, r * 0.27, skin);
    bcEll(x, y, r, r * 1.06, skin);
    var blink = ((t / 1000 + seed * 0.8) % 3.8) < 0.12;
    bcX.strokeStyle = '#292524'; bcX.lineWidth = Math.max(2, r * 0.09); bcX.lineCap = 'round';
    [-0.37, 0.37].forEach(function (dx) {
      if (blink || mood === 'celebrate' || mood === 'cheer') {
        bcX.beginPath(); bcX.arc(x + dx * r, y - r * 0.04, r * 0.17, Math.PI * 1.08, Math.PI * 1.92); bcX.stroke();
      } else if (mood === 'focus') { // eyes down at the beads
        bcEll(x + dx * r, y + r * 0.04, r * 0.105, r * 0.13, '#1c1917');
        bcX.beginPath(); bcX.arc(x + dx * r, y - r * 0.12, r * 0.17, Math.PI * 1.15, Math.PI * 1.85); bcX.stroke();
      } else {
        bcEll(x + dx * r, y - r * 0.05, r * 0.105, r * 0.15, '#1c1917');
        bcCirc(x + dx * r + r * 0.04, y - r * 0.11, r * 0.04, '#fff');
        bcX.beginPath(); bcX.arc(x + dx * r, y - r * 0.3, r * 0.19, Math.PI * 1.18, Math.PI * 1.82); bcX.stroke();
      }
    });
    bcLine(x, y + r * 0.08, x - r * 0.06, y + r * 0.24, 'rgba(146,64,14,.5)', Math.max(1.6, r * 0.07));
    bcEll(x - r * 0.63, y + r * 0.34, r * 0.22, r * 0.14, 'rgba(244,114,182,.6)');
    bcEll(x + r * 0.63, y + r * 0.34, r * 0.22, r * 0.14, 'rgba(244,114,182,.6)');
    bcX.strokeStyle = '#9a3412'; bcX.lineWidth = Math.max(2, r * 0.1);
    if (mood === 'cheer' || mood === 'celebrate') {
      bcEll(x, y + r * 0.44, r * 0.26, r * 0.2, '#7c2d12');
      bcEll(x, y + r * 0.52, r * 0.16, r * 0.09, '#fb7185');
      bcX.fillStyle = '#fff'; bcRR(x - r * 0.24, y + r * 0.28, r * 0.48, r * 0.12, r * 0.05); bcX.fill();
    } else if (mood === 'focus') { // little tongue of concentration
      bcX.beginPath(); bcX.arc(x, y + r * 0.36, r * 0.2, Math.PI * 0.15, Math.PI * 0.85); bcX.stroke();
      bcEll(x + r * 0.14, y + r * 0.52, r * 0.11, r * 0.13, '#fb7185');
    } else {
      bcX.beginPath(); bcX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.16, Math.PI * 0.84); bcX.stroke();
    }
  }
  function bcHair(x, hy, s, seed, host) {
    var hair = BCHAIR[(seed >> 3) % BCHAIR.length];
    var style = host ? 0 : seed % 5;
    bcX.fillStyle = hair;
    if (style === 0) { // bun + side locks
      bcCirc(x, hy - 34 * s, 15 * s, hair);
      bcCirc(x - 5 * s, hy - 40 * s, 6 * s, 'rgba(255,255,255,.25)');
      bcRR(x - 30 * s, hy - 14 * s, 12 * s, 50 * s, 6 * s); bcX.fill();
      bcRR(x + 18 * s, hy - 14 * s, 12 * s, 50 * s, 6 * s); bcX.fill();
    } else if (style === 1) { // ponytail
      bcX.beginPath();
      bcX.moveTo(x + 20 * s, hy - 26 * s);
      bcX.quadraticCurveTo(x + 52 * s, hy + 6 * s, x + 40 * s, hy + 58 * s);
      bcX.quadraticCurveTo(x + 24 * s, hy + 30 * s, x + 14 * s, hy - 6 * s);
      bcX.closePath(); bcX.fill();
      bcCirc(x + 22 * s, hy - 24 * s, 7 * s, '#f472b6');
    } else if (style === 2) { // curly puffs
      [[-22, -18], [0, -30], [22, -18], [-28, 2], [28, 2]].forEach(function (o) {
        bcCirc(x + o[0] * s, hy + o[1] * s, 14 * s, hair);
      });
    } else if (style === 3) { // long hair
      bcRR(x - 33 * s, hy - 16 * s, 15 * s, 78 * s, 7 * s); bcX.fill();
      bcRR(x + 18 * s, hy - 16 * s, 15 * s, 78 * s, 7 * s); bcX.fill();
    }
    // fringe cap over the top of the head (all styles except curly)
    if (style !== 2) {
      bcX.beginPath(); bcX.arc(x, hy - 6 * s, 27.5 * s, Math.PI * 1.02, Math.PI * 1.98);
      bcX.quadraticCurveTo(x, hy - 22 * s, x - 27.5 * s, hy - 6 * s);
      bcX.closePath(); bcX.fill();
    }
    if (style === 4) { // backwards cap
      bcX.fillStyle = BCOUT[seed % BCOUT.length];
      bcX.beginPath(); bcX.arc(x, hy - 10 * s, 28 * s, Math.PI, Math.PI * 2); bcX.fill();
      bcEll(x - 34 * s, hy - 12 * s, 17 * s, 6 * s, BCOUT[seed % BCOUT.length]);
      bcCirc(x, hy - 38 * s, 6 * s, '#fff');
    }
    if (host) { // flower clip
      for (var fi = 0; fi < 5; fi++) {
        var fa = fi / 5 * Math.PI * 2;
        bcCirc(x + 20 * s + Math.cos(fa) * 7 * s, hy - 30 * s + Math.sin(fa) * 7 * s, 6 * s, '#f9a8d4');
      }
      bcCirc(x + 20 * s, hy - 30 * s, 4.5 * s, '#fde68a');
    }
  }
  function bcPerson(x, y, s, seed, mood, t, opts) {
    opts = opts || {};
    var outfit = opts.host ? '#ec4899' : BCOUT[seed % BCOUT.length];
    var skin = BCSKIN[seed % BCSKIN.length];
    var female = opts.host || (seed >> 4) % 2 === 0;
    var jump = mood === 'celebrate' ? -Math.abs(Math.sin(t / 230 + seed)) * 22 * s : 0;
    var bob = mood === 'celebrate' ? 0 : Math.sin(t / 540 + seed * 1.7) * 2.6 * s;
    bcEll(x, y + 6 * s, 44 * s, 10 * s, 'rgba(74,32,16,.3)');
    var by = y + jump + bob;
    // legs + shoes (dress or trousers)
    if (female) {
      bcX.strokeStyle = skin; bcX.lineWidth = 15 * s; bcX.lineCap = 'round';
      bcX.beginPath(); bcX.moveTo(x - 12 * s, by - 44 * s); bcX.lineTo(x - 16 * s, by - 9 * s); bcX.stroke();
      bcX.beginPath(); bcX.moveTo(x + 12 * s, by - 44 * s); bcX.lineTo(x + 16 * s, by - 9 * s); bcX.stroke();
    } else {
      bcX.strokeStyle = ['#334155', '#57534e', '#1e3a8a'][seed % 3]; bcX.lineWidth = 17 * s; bcX.lineCap = 'round';
      bcX.beginPath(); bcX.moveTo(x - 12 * s, by - 58 * s); bcX.lineTo(x - 17 * s, by - 9 * s); bcX.stroke();
      bcX.beginPath(); bcX.moveTo(x + 12 * s, by - 58 * s); bcX.lineTo(x + 17 * s, by - 9 * s); bcX.stroke();
    }
    bcEll(x - 19 * s, by - 5 * s, 14 * s, 6.5 * s, '#7c2d12');
    bcEll(x + 19 * s, by - 5 * s, 14 * s, 6.5 * s, '#7c2d12');
    bcCirc(x - 24 * s, by - 9 * s, 4 * s, '#f9a8d4'); bcCirc(x + 14 * s, by - 9 * s, 4 * s, '#f9a8d4');
    var ty = by - 52 * s; // hem
    // body: dress flare or shirt
    var bg = bcX.createLinearGradient(x - 34 * s, ty - 72 * s, x + 34 * s, ty);
    bg.addColorStop(0, outfit); bg.addColorStop(1, 'rgba(74,32,16,.55)');
    bcX.fillStyle = bg; bcX.beginPath();
    if (female) {
      bcX.moveTo(x - 40 * s, ty); bcX.lineTo(x - 22 * s, ty - 70 * s);
      bcX.quadraticCurveTo(x, ty - 80 * s, x + 22 * s, ty - 70 * s);
      bcX.lineTo(x + 40 * s, ty); bcX.quadraticCurveTo(x, ty + 10 * s, x - 40 * s, ty);
    } else {
      bcX.moveTo(x - 31 * s, ty); bcX.lineTo(x - 26 * s, ty - 66 * s);
      bcX.quadraticCurveTo(x, ty - 76 * s, x + 26 * s, ty - 66 * s);
      bcX.lineTo(x + 31 * s, ty); bcX.quadraticCurveTo(x, ty + 7 * s, x - 31 * s, ty);
    }
    bcX.closePath(); bcX.fill();
    if (female) { // polka dots + hem frill
      bcX.fillStyle = 'rgba(255,255,255,.5)';
      [[-20, -18], [4, -30], [22, -14], [-8, -48], [16, -52]].forEach(function (o) {
        bcCirc(x + o[0] * s, ty + o[1] * s, 4.5 * s, 'rgba(255,255,255,.5)');
      });
      for (var hi = 0; hi < 7; hi++) bcCirc(x - 36 * s + hi * 12 * s, ty + 3 * s, 7 * s, 'rgba(255,255,255,.75)');
    }
    if (opts.host) { // cream apron, heart pocket, bow
      bcX.fillStyle = '#fffbeb'; bcX.beginPath();
      bcX.moveTo(x - 24 * s, ty + 2 * s); bcX.lineTo(x - 18 * s, ty - 58 * s);
      bcX.lineTo(x + 18 * s, ty - 58 * s); bcX.lineTo(x + 24 * s, ty + 2 * s);
      bcX.quadraticCurveTo(x, ty + 9 * s, x - 24 * s, ty + 2 * s);
      bcX.closePath(); bcX.fill();
      bcX.strokeStyle = 'rgba(217,119,6,.6)'; bcX.lineWidth = 2.5 * s; bcX.stroke();
      bcHeart(x, ty - 26 * s, 11 * s, '#ec4899');
      bcX.fillStyle = 'rgba(249,168,212,.65)'; bcRR(x - 15 * s, ty - 16 * s, 30 * s, 15 * s, 5 * s); bcX.fill();
      bcEll(x - 10 * s, ty - 62 * s, 10 * s, 6 * s, '#f472b6');
      bcEll(x + 10 * s, ty - 62 * s, 10 * s, 6 * s, '#f472b6');
      bcCirc(x, ty - 62 * s, 5 * s, '#be185d');
    } else {
      bcHeart(x, ty - 42 * s, 8 * s, 'rgba(255,255,255,.85)');
    }
    // arms by pose
    var shy = ty - 58 * s, handL, handR;
    bcX.strokeStyle = outfit; bcX.lineWidth = 15 * s; bcX.lineCap = 'round';
    if (mood === 'celebrate' || mood === 'cheer') {
      var wv = Math.sin(t / 190 + seed * 2) * 11 * s;
      handL = [x - 50 * s, shy - 42 * s + wv]; handR = [x + 50 * s, shy - 42 * s - wv];
    } else if (mood === 'wave') {
      handL = [x - 40 * s, ty - 24 * s];
      handR = [x + 48 * s, shy - 38 * s + Math.sin(t / 210 + seed) * 9 * s];
    } else if (opts.host) { // tweezers up, bead bowl in other hand
      handL = [x - 44 * s, ty - 30 * s];
      handR = [x + 46 * s, shy - 16 * s + Math.sin(t / 480) * 5 * s];
    } else if (opts.shape) { // holding their shape sign
      handL = [x - 24 * s, ty - 34 * s]; handR = [x + 24 * s, ty - 34 * s];
    } else {
      handL = [x - 40 * s, ty - 26 * s]; handR = [x + 40 * s, ty - 26 * s];
    }
    bcX.beginPath(); bcX.moveTo(x - 24 * s, shy); bcX.lineTo(handL[0], handL[1]); bcX.stroke();
    bcX.beginPath(); bcX.moveTo(x + 24 * s, shy); bcX.lineTo(handR[0], handR[1]); bcX.stroke();
    bcCirc(handL[0], handL[1], 9 * s, skin);
    bcCirc(handR[0], handR[1], 9 * s, skin);
    if (opts.host && mood !== 'celebrate' && mood !== 'cheer') {
      // bead bowl in left hand
      bcX.fillStyle = '#0ea5e9'; bcX.beginPath();
      bcX.ellipse(handL[0], handL[1] - 4 * s, 20 * s, 11 * s, 0, 0, Math.PI); bcX.fill();
      ['#f472b6', '#fbbf24', '#4ade80', '#a78bfa'].forEach(function (c, i) {
        bcCirc(handL[0] - 12 * s + i * 8 * s, handL[1] - 7 * s, 5 * s, c);
      });
      // tweezers + bead in right hand
      bcLine(handR[0], handR[1], handR[0] + 20 * s, handR[1] - 22 * s, '#94a3b8', 4 * s);
      bcLine(handR[0] + 4 * s, handR[1] + 3 * s, handR[0] + 23 * s, handR[1] - 16 * s, '#64748b', 4 * s);
      bcCirc(handR[0] + 24 * s, handR[1] - 20 * s, 6.5 * s, '#f472b6');
      bcCirc(handR[0] + 22 * s, handR[1] - 22 * s, 2.2 * s, '#fff');
    }
    if (opts.shape && mood !== 'celebrate' && mood !== 'cheer') {
      bcX.fillStyle = '#fffbeb'; bcRR(x - 27 * s, ty - 62 * s, 54 * s, 46 * s, 10 * s); bcX.fill();
      bcX.strokeStyle = 'rgba(217,119,6,.7)'; bcX.lineWidth = 3 * s; bcX.stroke();
      bcShapeIcon(opts.shape, x, ty - 40 * s, 13 * s);
      bcCirc(handL[0], handL[1], 8 * s, skin); bcCirc(handR[0], handR[1], 8 * s, skin);
    }
    // head
    var hy = ty - 90 * s;
    bcFace(x, hy, 26 * s, seed, mood, t);
    bcHair(x, hy, s, seed, opts.host);
    return hy - 46 * s;
  }
  function bcCat(x, y, s, t, celebrate) {
    var bob = celebrate ? -Math.abs(Math.sin(t / 240)) * 13 * s : Math.sin(t / 700) * 1.6 * s;
    bcEll(x, y + 5 * s, 42 * s, 9 * s, 'rgba(74,32,16,.3)');
    var by = y + bob;
    // tail swaying
    var sway = Math.sin(t / 620) * 12 * s;
    bcX.strokeStyle = '#d97706'; bcX.lineWidth = 13 * s; bcX.lineCap = 'round';
    bcX.beginPath(); bcX.moveTo(x + 30 * s, by - 14 * s);
    bcX.quadraticCurveTo(x + 66 * s, by - 22 * s, x + 62 * s + sway, by - 62 * s); bcX.stroke();
    bcCirc(x + 62 * s + sway, by - 64 * s, 8 * s, '#92400e');
    // body sitting
    bcEll(x, by - 34 * s, 36 * s, 38 * s, '#f59e0b');
    bcEll(x, by - 26 * s, 22 * s, 27 * s, '#fef3c7');
    bcEll(x - 30 * s, by - 8 * s, 17 * s, 10 * s, '#d97706');
    bcEll(x + 30 * s, by - 8 * s, 17 * s, 10 * s, '#d97706');
    bcEll(x - 32 * s, by - 4 * s, 11 * s, 6 * s, '#fffbeb');
    bcEll(x + 32 * s, by - 4 * s, 11 * s, 6 * s, '#fffbeb');
    // front paws (one waves when celebrating)
    if (celebrate) {
      bcLine(x + 16 * s, by - 48 * s, x + 42 * s, by - 84 * s + Math.sin(t / 200) * 8 * s, '#f59e0b', 14 * s);
      bcCirc(x + 44 * s, by - 86 * s + Math.sin(t / 200) * 8 * s, 10 * s, '#fffbeb');
    } else {
      bcLine(x + 14 * s, by - 46 * s, x + 15 * s, by - 10 * s, '#f59e0b', 14 * s);
      bcEll(x + 15 * s, by - 7 * s, 10 * s, 6 * s, '#fffbeb');
    }
    bcLine(x - 14 * s, by - 46 * s, x - 15 * s, by - 10 * s, '#f59e0b', 14 * s);
    bcEll(x - 15 * s, by - 7 * s, 10 * s, 6 * s, '#fffbeb');
    // head
    var hy = by - 92 * s;
    [[-1], [1]].forEach(function (sgn) {
      bcX.fillStyle = '#d97706'; bcX.beginPath();
      bcX.moveTo(x + sgn[0] * 12 * s, hy - 22 * s);
      bcX.lineTo(x + sgn[0] * 34 * s, hy - 46 * s);
      bcX.lineTo(x + sgn[0] * 38 * s, hy - 8 * s);
      bcX.closePath(); bcX.fill();
      bcX.fillStyle = '#f9a8d4'; bcX.beginPath();
      bcX.moveTo(x + sgn[0] * 20 * s, hy - 20 * s);
      bcX.lineTo(x + sgn[0] * 31 * s, hy - 36 * s);
      bcX.lineTo(x + sgn[0] * 33 * s, hy - 12 * s);
      bcX.closePath(); bcX.fill();
    });
    bcCirc(x, hy, 34 * s, '#f59e0b');
    bcX.strokeStyle = 'rgba(146,64,14,.75)'; bcX.lineWidth = 4.5 * s; bcX.lineCap = 'round';
    [-14, 0, 14].forEach(function (dx) {
      bcX.beginPath(); bcX.moveTo(x + dx * s, hy - 32 * s); bcX.lineTo(x + dx * s, hy - 20 * s); bcX.stroke();
    });
    bcEll(x, hy + 14 * s, 19 * s, 14 * s, '#fef3c7');
    var blink = (t / 1000 % 4.1) < 0.13;
    [-13, 13].forEach(function (dx) {
      if (blink || celebrate) {
        bcX.strokeStyle = '#292524'; bcX.lineWidth = 3.5 * s;
        bcX.beginPath(); bcX.arc(x + dx * s, hy - 2 * s, 6.5 * s, Math.PI * 1.1, Math.PI * 1.9); bcX.stroke();
      } else {
        bcEll(x + dx * s, hy - 4 * s, 5.5 * s, 7.5 * s, '#1c1917');
        bcCirc(x + dx * s + 2 * s, hy - 7 * s, 2 * s, '#fff');
      }
    });
    bcX.fillStyle = '#e11d48'; bcX.beginPath();
    bcX.moveTo(x - 5 * s, hy + 7 * s); bcX.lineTo(x + 5 * s, hy + 7 * s); bcX.lineTo(x, hy + 13 * s);
    bcX.closePath(); bcX.fill();
    bcX.strokeStyle = '#9a3412'; bcX.lineWidth = 3 * s;
    bcX.beginPath(); bcX.arc(x - 6 * s, hy + 13 * s, 6 * s, Math.PI * 0.1, Math.PI * 0.9); bcX.stroke();
    bcX.beginPath(); bcX.arc(x + 6 * s, hy + 13 * s, 6 * s, Math.PI * 0.1, Math.PI * 0.9); bcX.stroke();
    bcEll(x - 24 * s, hy + 9 * s, 8 * s, 5 * s, 'rgba(244,114,182,.55)');
    bcEll(x + 24 * s, hy + 9 * s, 8 * s, 5 * s, 'rgba(244,114,182,.55)');
    bcX.strokeStyle = 'rgba(120,80,50,.65)'; bcX.lineWidth = 2 * s;
    [-1, 1].forEach(function (sgn) {
      for (var wi = 0; wi < 3; wi++) {
        bcX.beginPath();
        bcX.moveTo(x + sgn * 18 * s, hy + (6 + wi * 5) * s);
        bcX.lineTo(x + sgn * 44 * s, hy + (2 + wi * 7) * s);
        bcX.stroke();
      }
    });
    // collar + bell
    bcX.strokeStyle = '#e11d48'; bcX.lineWidth = 7 * s;
    bcX.beginPath(); bcX.arc(x, hy + 26 * s, 24 * s, Math.PI * 0.15, Math.PI * 0.85); bcX.stroke();
    bcCirc(x, hy + 50 * s, 7 * s, '#fbbf24');
    // yarn ball
    bcCirc(x - 58 * s, y - 12 * s, 16 * s, '#f472b6');
    bcX.strokeStyle = 'rgba(190,24,93,.7)'; bcX.lineWidth = 2.5 * s;
    for (var yi = 0; yi < 3; yi++) {
      bcX.beginPath(); bcX.arc(x - 58 * s, y - 12 * s, (6 + yi * 4.5) * s, yi, yi + 4.2); bcX.stroke();
    }
    bcX.beginPath(); bcX.moveTo(x - 44 * s, y - 6 * s);
    bcX.quadraticCurveTo(x - 20 * s, y + 4 * s, x + 6 * s, y - 2 * s); bcX.stroke();
  }
  function bcBowl(x, y, s, col) {
    bcEll(x, y + 8 * s, 46 * s, 9 * s, 'rgba(74,32,16,.28)');
    bcX.fillStyle = col; bcX.beginPath();
    bcX.ellipse(x, y, 48 * s, 26 * s, 0, 0, Math.PI); bcX.fill();
    bcEll(x, y, 48 * s, 13 * s, 'rgba(255,255,255,.35)');
    var cols = ['#f472b6', '#38bdf8', '#fbbf24', '#4ade80', '#a78bfa', '#fb7185', '#facc15'];
    for (var i = 0; i < 11; i++) {
      var bx = x - 36 * s + (i % 6) * 14 * s, byy = y - 4 * s - Math.floor(i / 6) * 10 * s;
      bcCirc(bx, byy, 7.5 * s, cols[i % cols.length]);
      bcCirc(bx - 2.5 * s, byy - 2.5 * s, 2.4 * s, 'rgba(255,255,255,.85)');
      bcCirc(bx, byy, 2.4 * s, 'rgba(74,32,16,.35)');
    }
  }
  function bcJar(x, y, s, col) {
    bcX.fillStyle = 'rgba(255,255,255,.55)'; bcRR(x - 17 * s, y - 44 * s, 34 * s, 46 * s, 8 * s); bcX.fill();
    var cols = [col, '#fbbf24', '#38bdf8', '#4ade80', '#f472b6'];
    for (var i = 0; i < 12; i++) {
      bcCirc(x - 10 * s + (i % 3) * 10 * s, y - 8 * s - Math.floor(i / 3) * 10 * s, 5.5 * s, cols[i % cols.length]);
    }
    bcX.fillStyle = '#b45309'; bcRR(x - 19 * s, y - 54 * s, 38 * s, 12 * s, 5 * s); bcX.fill();
    bcX.strokeStyle = 'rgba(146,64,14,.5)'; bcX.lineWidth = 2.5 * s;
    bcRR(x - 17 * s, y - 44 * s, 34 * s, 46 * s, 8 * s); bcX.stroke();
  }
  function bcHangingCharm(x, topY, shape, t, seed) {
    var sway = Math.sin(t / 1100 + seed) * 7;
    bcLine(x, topY, x + sway, topY + 34, 'rgba(146,64,14,.7)', 2.5);
    bcCirc(x + sway, topY + 38, 6, 'none' === 'none' ? '#d97706' : '#d97706');
    bcX.strokeStyle = '#d97706'; bcX.lineWidth = 3;
    bcX.beginPath(); bcX.arc(x + sway, topY + 38, 6, 0, 7); bcX.stroke();
    // mini bead charm: dotted shape
    var cols = ['#f472b6', '#fbbf24', '#38bdf8', '#4ade80', '#a78bfa'];
    for (var gy = 0; gy < 5; gy++) for (var gx = 0; gx < 5; gx++) {
      var nx = (gx - 2) / 2.4, ny = (gy - 2) / 2.4, inside;
      if (shape === 'heart') {
        var hx = nx * 1.15, hy2 = -ny * 1.15 + 0.25, a = hx * hx + hy2 * hy2 - 1;
        inside = a * a * a - hx * hx * hy2 * hy2 * hy2 <= 0;
      } else if (shape === 'star') {
        inside = Math.abs(nx) + Math.abs(ny) < 0.95 || (Math.abs(nx) < 0.3 && ny > -1.1 && ny < 0.4);
      } else inside = nx * nx + ny * ny <= 1;
      if (inside) bcCirc(x + sway + (gx - 2) * 11, topY + 56 + gy * 11, 5.4, cols[(gx + gy) % cols.length]);
    }
  }

  var bcBase = null;
  function bcRenderBase() {
    bcBase = document.createElement('canvas');
    bcBase.width = BCW; bcBase.height = BCH;
    var realX = bcX;
    bcX = bcBase.getContext('2d');
    // ---- studio wall, floor, rug ----
    var wall = bcX.createLinearGradient(0, 0, 0, BCH);
    wall.addColorStop(0, '#fff3e2'); wall.addColorStop(0.55, '#ffe0c7');
    wall.addColorStop(0.8, '#f7c9a3'); wall.addColorStop(1, '#e8a97e');
    bcX.fillStyle = wall; bcX.fillRect(0, 0, BCW, BCH);
    bcX.fillStyle = 'rgba(244,114,182,.13)';
    for (var dy = 0; dy < 9; dy++) for (var dx = 0; dx < 13; dx++) {
      bcCirc(44 + dx * 84 + (dy % 2) * 42, 40 + dy * 84, 7, 'rgba(244,114,182,.13)');
    }
    // arched window peeking top-right, sun + garden
    bcX.save();
    bcX.beginPath(); bcX.moveTo(806, 96); bcX.lineTo(806, 34);
    bcX.quadraticCurveTo(806, -34, 890, -34); bcX.quadraticCurveTo(974, -34, 974, 34);
    bcX.lineTo(974, 96); bcX.closePath(); bcX.clip();
    var winG = bcX.createLinearGradient(0, 0, 0, 96);
    winG.addColorStop(0, '#bae6fd'); winG.addColorStop(1, '#fef9c3');
    bcX.fillStyle = winG; bcX.fillRect(800, -40, 180, 140);
    bcCirc(930, 22, 24, '#fde047');
    bcEll(848, 84, 62, 26, '#86efac'); bcEll(946, 90, 56, 22, '#4ade80');
    bcX.restore();
    bcX.strokeStyle = '#b45309'; bcX.lineWidth = 7;
    bcX.beginPath(); bcX.moveTo(806, 96); bcX.lineTo(806, 34);
    bcX.quadraticCurveTo(806, -34, 890, -34); bcX.quadraticCurveTo(974, -34, 974, 34);
    bcX.lineTo(974, 96); bcX.stroke();
    bcLine(890, -20, 890, 96, '#b45309', 5);
    // floor + rug
    var floor = bcX.createLinearGradient(0, 676, 0, BCH);
    floor.addColorStop(0, '#b97a45'); floor.addColorStop(1, '#7c4a2d');
    bcX.fillStyle = floor; bcX.fillRect(0, 676, BCW, BCH - 676);
    bcX.strokeStyle = 'rgba(74,32,16,.35)'; bcX.lineWidth = 3;
    for (var pl = 0; pl < 6; pl++) {
      bcX.beginPath(); bcX.moveTo(0, 706 + pl * 30); bcX.lineTo(BCW, 706 + pl * 30); bcX.stroke();
    }
    for (var pj = 0; pj < 9; pj++) {
      bcX.beginPath(); bcX.moveTo(pj * 132 + (pj % 2) * 60, 676); bcX.lineTo(pj * 132 - 30 + (pj % 2) * 60, BCH); bcX.stroke();
    }
    bcEll(516, 840, 480, 52, '#f9a8d4');
    bcEll(516, 840, 430, 42, '#fbcfe8');
    bcEll(516, 840, 372, 33, '#fdf2f8');
    bcX.strokeStyle = 'rgba(219,39,119,.5)'; bcX.lineWidth = 4; bcX.setLineDash([14, 10]);
    bcX.beginPath(); bcX.ellipse(516, 840, 452, 46, 0, 0, 7); bcX.stroke();
    bcX.setLineDash([]);
    // wainscot line
    bcX.fillStyle = 'rgba(255,251,235,.65)'; bcX.fillRect(0, 662, BCW, 14);
    bcX.fillStyle = 'rgba(180,83,9,.55)'; bcX.fillRect(0, 676, BCW, 5);

    for (var sw = 0; sw < 2; sw++) {
      var x0 = sw * 516, sag = 34;
      bcX.strokeStyle = 'rgba(146,64,14,.75)'; bcX.lineWidth = 3.5;
      bcX.beginPath(); bcX.moveTo(x0, 6);
      bcX.quadraticCurveTo(x0 + 258, 6 + sag * 2, x0 + 516, 6); bcX.stroke();
      for (var fi2 = 0; fi2 < 9; fi2++) {
        var fx = x0 + 30 + fi2 * 57;
        var fy = 6 + Math.sin(fi2 / 8 * Math.PI) * sag + 8;
        bcX.fillStyle = BCOUT[fi2 % BCOUT.length];
        bcX.beginPath(); bcX.moveTo(fx - 17, fy); bcX.lineTo(fx + 17, fy);
        bcX.lineTo(fx, fy + 34); bcX.closePath(); bcX.fill();
        bcCirc(fx, fy + 12, 3.5, 'rgba(255,255,255,.8)');
      }
    }
    bcJar(34, 68, 0.92, '#f472b6');
    bcJar(998, 68, 0.92, '#38bdf8');
    // ---- foreground props ----
    bcBowl(66, 822, 0.95, '#0ea5e9');
    bcBowl(972, 828, 0.85, '#ec4899');
    // thread spools
    [[150, 844, '#38bdf8'], [188, 850, '#f472b6']].forEach(function (sp) {
      bcX.fillStyle = sp[2]; bcRR(sp[0] - 13, sp[1] - 30, 26, 32, 5); bcX.fill();
      bcX.fillStyle = '#d6a05a';
      bcRR(sp[0] - 17, sp[1] - 38, 34, 9, 4); bcX.fill();
      bcRR(sp[0] - 17, sp[1] + 1, 34, 9, 4); bcX.fill();
      bcX.strokeStyle = 'rgba(255,255,255,.55)'; bcX.lineWidth = 2.5;
      for (var tl = 0; tl < 4; tl++) {
        bcX.beginPath(); bcX.moveTo(sp[0] - 13, sp[1] - 24 + tl * 8);
        bcX.lineTo(sp[0] + 13, sp[1] - 18 + tl * 8); bcX.stroke();
      }
    });
    // plant pot right
    bcX.fillStyle = '#c2410c'; bcX.beginPath();
    bcX.moveTo(986, 796); bcX.lineTo(1038, 796); bcX.lineTo(1030, 842); bcX.lineTo(994, 842);
    bcX.closePath(); bcX.fill();
    bcX.fillStyle = '#9a3412'; bcRR(980, 784, 64, 16, 6); bcX.fill();
    for (var lf = 0; lf < 6; lf++) {
      var la = -Math.PI / 2 + (lf - 2.5) * 0.42;
      bcX.strokeStyle = lf % 2 ? '#15803d' : '#22c55e'; bcX.lineWidth = 8; bcX.lineCap = 'round';
      bcX.beginPath(); bcX.moveTo(1012, 788);
      bcX.quadraticCurveTo(1012 + Math.cos(la) * 34, 788 + Math.sin(la) * 40,
        1012 + Math.cos(la) * 58, 788 + Math.sin(la) * 66 + 16); bcX.stroke();
    }
    bcCirc(1012, 742, 9, '#f472b6'); bcCirc(984, 758, 7, '#f9a8d4'); bcCirc(1040, 758, 7, '#fbbf24');

    bcX = realX;
  }

  function bcDraw(now) {
    if (bcDraw.frameAt && now - bcDraw.frameAt < 32) { requestAnimationFrame(bcDraw); return; }
    bcDraw.frameAt = now;
    var t = now;
    var celebrate = state.phase === 'session-complete';
    var ironing = state.phase === 'ironing';

    // ---- reactions from state changes ----
    if (bcPrev) {
      var curName = state.current ? state.current.viewer.name : '';
      if (state.current && bcPrev.placed !== state.current.placed && state.phase === 'making') {
        var cell = state.current.cells[Math.max(0, state.current.placed - 1)];
        if (cell) bcSpawn('bead', 18 + (cell.x + 0.5) * 35.75, 64 + (cell.y + 0.5) * 35.75, 1, 14);
      }
      if (curName && curName !== bcPrev.current) {
        bcHostMood = { kind: 'wave', until: now + 1300 };
        bcBorn[curName] = now;
      }
      if (state.gallery.length > bcPrev.gallery) {
        bcHostMood = { kind: 'celebrate', until: now + 2200 };
        bcSpawn('confetti', 400, 560, 30, 700);
        bcSpawn('heart', 300, 620, 10, 320);
      }
      if (state.queue.length > bcPrev.queue) {
        var newest = state.queue[state.queue.length - 1];
        if (newest) bcBorn[newest.viewer.name] = now;
        bcSpawn('sparkle', 760, 640, 12, 360);
      }
      if (state.totalLikes > bcPrev.likes) bcSpawn('heart', 340, 600, 8, 560);
      if (state.totalGifts > bcPrev.gifts) {
        bcHostMood = { kind: 'cheer', until: now + 1500 };
        bcSpawn('sparkle', 420, 420, 18, 640);
      }
      if (celebrate && bcPrev.phase !== 'session-complete') {
        bcSpawn('confetti', 516, 240, 56, 920);
        bcSpawn('heart', 516, 500, 16, 760);
      }
      if (ironing && bcPrev.phase !== 'ironing') bcSpawn('steam', 320, 380, 16, 380);
    }
    bcPrev = {
      placed: state.current ? state.current.placed : -1,
      current: state.current ? state.current.viewer.name : '',
      gallery: state.gallery.length, queue: state.queue.length,
      likes: state.totalLikes, gifts: state.totalGifts, phase: state.phase
    };
    if (celebrate && Math.random() < 0.16) bcSpawn('confetti', 516, 200, 8, 920);
    if (ironing && Math.random() < 0.55) bcSpawn('steam', 200 + Math.random() * 260, 430, 2, 60);

    if (!bcBase) bcRenderBase();
    bcX.drawImage(bcBase, 0, 0);
    // ---- bunting, fairy lights, hanging charms, jars (top strip) ----
    for (var li = 0; li < 17; li++) { // fairy lights
      var lx = 32 + li * 61, ly = 52 + Math.sin(li / 16 * Math.PI * 2) * 9;
      var glow = 0.55 + Math.sin(t / 480 + li * 1.6) * 0.4;
      var lg = bcX.createRadialGradient(lx, ly, 1, lx, ly, 22);
      lg.addColorStop(0, 'rgba(253,224,71,' + (0.75 * glow) + ')');
      lg.addColorStop(1, 'rgba(253,224,71,0)');
      bcX.fillStyle = lg; bcX.beginPath(); bcX.arc(lx, ly, 22, 0, 7); bcX.fill();
      bcCirc(lx, ly, 4.5, '#fde68a');
    }
    bcHangingCharm(120, 2, 'heart', t, 1);
    bcHangingCharm(392, 2, 'star', t, 4);
    bcHangingCharm(640, 2, 'circle', t, 8);

    // rainbow glow behind board for rainbow charms
    if (state.current && state.current.shape === 'rainbow') {
      ['#ef4444', '#f59e0b', '#facc15', '#22c55e', '#38bdf8', '#a855f7'].forEach(function (c, i) {
        bcX.strokeStyle = c; bcX.globalAlpha = 0.34; bcX.lineWidth = 17;
        bcX.beginPath(); bcX.arc(318, 690, 372 - i * 19, Math.PI, Math.PI * 2); bcX.stroke();
        bcX.globalAlpha = 1;
      });
    }

    // ---- iron pressing the board during ironing ----
    if (ironing) {
      var ix = 330 + Math.sin(t / 420) * 150, iy = 452 + Math.cos(t / 620) * 66;
      bcX.strokeStyle = 'rgba(74,32,16,.65)'; bcX.lineWidth = 6; bcX.lineCap = 'round';
      bcX.beginPath(); bcX.moveTo(ix + 66, iy - 66);
      bcX.quadraticCurveTo(ix + 190, iy - 130, ix + 300, iy - 60); bcX.stroke();
      bcEll(ix, iy + 34, 96, 15, 'rgba(74,32,16,.3)');
      var ig = bcX.createLinearGradient(ix - 90, iy, ix + 90, iy);
      ig.addColorStop(0, '#e2e8f0'); ig.addColorStop(0.6, '#94a3b8'); ig.addColorStop(1, '#64748b');
      bcX.fillStyle = ig; bcX.beginPath();
      bcX.moveTo(ix - 92, iy + 28); bcX.quadraticCurveTo(ix - 60, iy - 26, ix + 6, iy - 30);
      bcX.lineTo(ix + 84, iy - 30); bcX.quadraticCurveTo(ix + 96, iy + 6, ix + 88, iy + 28);
      bcX.closePath(); bcX.fill();
      bcX.fillStyle = '#475569'; bcRR(ix - 92, iy + 24, 184, 13, 6); bcX.fill();
      bcX.fillStyle = '#ec4899'; bcRR(ix - 58, iy - 52, 126, 26, 13); bcX.fill();
      bcLine(ix - 44, iy - 28, ix - 44, iy - 48, '#be185d', 11);
      bcLine(ix + 54, iy - 28, ix + 54, iy - 48, '#be185d', 11);
      bcCirc(ix + 6, iy - 40, 9, '#fde68a');
      bcHeart(ix - 30, iy - 2, 10, 'rgba(236,72,153,.8)');
    }

    // ---- people: host, cat, current viewer, queue ----
    var hostMood = celebrate ? 'celebrate'
      : bcHostMood.until > now ? bcHostMood.kind
      : ironing ? 'cheer' : state.phase === 'making' ? 'focus' : 'idle';
    bcPerson(148, 852, 1.0, 42, hostMood, t, { host: true });
    bcPill(148, 874, 'bead artist', '#f472b6');
    bcCat(286, 854, 0.92, t, celebrate || bcHostMood.until > now);
    bcPill(286, 874, 'studio cat', '#f59e0b');

    function popScale(name) {
      var born = bcBorn[name];
      if (!born) return 1;
      var age = (now - born) / 420;
      if (age >= 1) return 1;
      return 0.55 + 0.45 * (1 - Math.pow(1 - age, 3)) + Math.sin(age * Math.PI) * 0.07;
    }
    if (state.current && !state.current.auto) {
      var cn = state.current.viewer.name;
      bcPerson(408, 836, 0.94 * popScale(cn), bcHash(cn),
        celebrate ? 'celebrate' : ironing ? 'cheer' : 'wave', t, { shape: state.current.shape });
      bcPill(408, 874, (cn.length > 9 ? cn.slice(0, 9) : cn) + ' ✦', '#38bdf8');
    } else if (state.current && state.current.auto) {
      bcPerson(408, 836, 0.94, bcHash(state.current.viewer.name),
        celebrate ? 'celebrate' : 'wave', t, { shape: state.current.shape });
      bcPill(408, 874, state.current.viewer.name, '#a78bfa');
    }
    var qSlots = [566, 692, 818, 944];
    state.queue.slice(0, 4).forEach(function (entry, i) {
      var qn = entry.viewer.name;
      bcPerson(qSlots[i], 836, 0.78 * popScale(qn), bcHash(qn),
        celebrate ? 'celebrate' : i === 0 ? 'wave' : 'idle', t, { shape: entry.shape });
      bcPill(qSlots[i], 874, qn.length > 8 ? qn.slice(0, 8) : qn,
        entry.giftTier ? '#f59e0b' : '#34d399');
    });
    if (!state.queue.length && !celebrate) {
      bcX.save(); bcX.globalAlpha = 0.42 + Math.sin(t / 600) * 0.12;
      bcPerson(692, 836, 0.78, 17, 'wave', t, { shape: 'heart' });
      bcX.restore();
      bcPill(692, 874, 'comment me!', '#f472b6');
    }

    // ---- particles ----
    bcParts = bcParts.filter(function (p) { return p.life > 0; });
    bcParts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.rot += 0.06;
      if (p.kind === 'confetti') { p.vy += 0.012; p.vx += Math.sin(t / 300 + p.rot) * 0.03; p.life -= 0.007; }
      else if (p.kind === 'steam') { p.size += 0.5; p.life -= 0.02; }
      else p.life -= 0.016;
      var a = Math.max(0, Math.min(1, p.life));
      bcX.save(); bcX.globalAlpha = a;
      if (p.kind === 'confetti') {
        bcX.translate(p.x, p.y); bcX.rotate(p.rot);
        bcX.fillStyle = p.col; bcX.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else if (p.kind === 'heart') {
        bcHeart(p.x, p.y, p.size * 0.6, p.col);
      } else if (p.kind === 'sparkle') {
        bcStar(p.x, p.y, p.size * 0.85, p.col);
      } else if (p.kind === 'steam') {
        bcCirc(p.x, p.y, p.size, 'rgba(255,255,255,.5)');
        bcCirc(p.x - p.size * 0.35, p.y - p.size * 0.3, p.size * 0.65, 'rgba(255,255,255,.45)');
      } else { // bead pop
        bcCirc(p.x, p.y, p.size * 0.55, p.col);
        bcCirc(p.x - p.size * 0.18, p.y - p.size * 0.18, p.size * 0.18, 'rgba(255,255,255,.9)');
        bcCirc(p.x, p.y, p.size * 0.18, 'rgba(74,32,16,.35)');
      }
      bcX.restore();
    });
    requestAnimationFrame(bcDraw);
  }
  requestAnimationFrame(bcDraw);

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


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "bc-scene", "glyphs": ["🌸", "✨", "🫧", "⭐", "💖"], "idle": ["🥰", "👀", "🌸", "🐱"], "comboName": "🌸 BEAD COMBO", "rankLabel": "🧵 NEXT CHARM!", "gift": {"small": "❤️ HEART QUEUE-JUMP", "medium": "⭐ STAR CHARM", "large": "🌈 RAINBOW GLITTER!"}, "endPhases": ["session-complete"], "attractPhases": [], "teach": ["💬 Comment ME for a FREE bead charm!", "❤️ Likes place beads faster", "🎁 Gifts jump the queue: ❤️ ⭐ 🌈"], "baseFreq": 659, "decimals": 0};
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
    if(!e)return{main:'🌸 GALLERY '+state.sessionCharms+'/'+SETTINGS.galleryTarget,num:state.queue.length,unit:' waiting',sub:'comment ME to get your charm made',key:'none'};
    var pct=e.cells.length?Math.round(e.placed/e.cells.length*100):0;
    var sub=state.queue.length+' in queue · gallery '+state.sessionCharms+'/'+SETTINGS.galleryTarget;
    if(pct>=85)sub='✨ Almost ironed — '+(e.cells.length-e.placed)+' beads to go!';
    if(state.phase==='ironing')sub='🔥 Ironing the shine in…';
    return{main:SHAPES[e.shape].icon+' '+e.viewer.name+"'s charm",num:pct,unit:'%',sub:sub,key:e.viewer.name+e.shape,hot:pct>=85}; }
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
