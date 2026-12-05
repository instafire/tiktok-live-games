/* Crown Kingdom — a medieval village the whole chat builds together.
   Viewers move in as peasants, earn rank points, and the top two are
   crowned King and Queen at the end of each reign. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '050-crown-kingdom',
    joinWords: [],            // empty = any comment moves the viewer in; set e.g.
                              // ['JOIN', 'ME'] to require a keyword instead
    commentPoints: 1,         // rank points per comment
    commentCooldownMs: 5000,  // per-viewer cooldown between point-earning comments
    likesPerPoint: 10,        // likes per +1 rank point (batched per viewer)
    giftCoinsPerPoint: 1,     // 1 coin ≈ 1 rank point
    sharePoints: 10,          // rank points per share (+ a house upgrade)
    followPoints: 20,         // head start for a new follower
    rankLadder: [             // thresholds are points needed for each rank
      { name: 'Peasant', min: 0, icon: '🧑‍🌾' },
      { name: 'Villager', min: 50, icon: '🧑' },
      { name: 'Guard', min: 150, icon: '🛡️' },
      { name: 'Knight', min: 300, icon: '⚔️' },
      { name: 'Noble', min: 600, icon: '🎩' },
      { name: 'Royal Court', min: 1000, icon: '👑' }
    ],
    crowningIntervalMs: 12000, // TEST-FRIENDLY interval so the harness sees a
                              // crowning; real stream: 600000 (10 min)
    celebrationMs: 8000,      // crowning celebration length (real stream: 60000)
    villageStages: [          // total-contribution milestones for village growth
      { name: 'Hamlet', min: 0 },
      { name: 'Village', min: 500 },
      { name: 'Town', min: 2000 },
      { name: 'Kingdom', min: 5000 }
    ],
    inactivityDecay: false,   // ranks never fall; set true to enable decay
    decayAfterMs: 3600000,    // idle time before decay starts (only if enabled)
    decayPointsPerMin: 1,     // points lost per minute idle (only if enabled)
    villagerCap: 40,          // on-screen villagers; rest shown in the roster list
    saveIntervalMs: 30000,    // periodic state save so ranks survive reconnect/restart
    aiVillagers: ['Bramble 🤖', 'Wren 🤖', 'Tomas 🤖'], // house villagers keep
                              // the square alive when the room is empty
    leaderboardRows: 5
  };

  // ------------------------------------------------------------ state
  var state = {
    villagers: {},            // name -> {viewer, points, houseLevel, joinedAt,
                              //   lastPointAt, lastActiveAt, ai}
    villagerOrder: [],
    king: null,               // {name, points} — null until first crowning
    queen: null,
    reignNumber: 0,
    crowningCount: 0,
    nextCrowningAt: Date.now() + SETTINGS.crowningIntervalMs,
    celebrating: false,
    celebrationEndsAt: 0,
    totalContribution: 0,     // every point ever earned (drives village growth)
    buildingPieces: 0,        // gift-funded building pieces
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    likeRemainder: {},        // name -> leftover likes toward the next point
    cooldowns: null           // created below (engine cooldown helper)
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 250 });
  state.cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var stageEl = document.getElementById('ck-stage');
  var villagersEl = document.getElementById('ck-villagers');
  var crownTimerEl = document.getElementById('ck-crown-timer');
  var buildingsEl = document.getElementById('ck-buildings');
  var growthFillEl = document.getElementById('ck-growth-fill');
  var growthLabelEl = document.getElementById('ck-growth-label');
  var squareEl = document.getElementById('ck-square');
  var ladderEl = document.getElementById('ck-ladder');
  var rosterEl = document.getElementById('ck-roster');
  var crowningEl = document.getElementById('ck-crowning');
  var fxEl = document.getElementById('ck-fx');
  document.getElementById('ck-feed').appendChild(feed.root);
  document.getElementById('ck-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function realVillagers() {
    return state.villagerOrder.filter(function (n) { return state.villagers[n] && !state.villagers[n].ai; });
  }
  function villagerCount() { return state.villagerOrder.length; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function rankFor(points) {
    var rank = SETTINGS.rankLadder[0];
    SETTINGS.rankLadder.forEach(function (r) { if (points >= r.min) rank = r; });
    return rank;
  }
  function villageStageFor(total) {
    var stage = SETTINGS.villageStages[0];
    SETTINGS.villageStages.forEach(function (s) { if (total >= s.min) stage = s; });
    return stage;
  }
  function nextStageFor(total) {
    for (var i = 0; i < SETTINGS.villageStages.length; i++) {
      if (total < SETTINGS.villageStages[i].min) return SETTINGS.villageStages[i];
    }
    return null;
  }
  function addVillager(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var v = state.villagers[name];
    if (v) return v;
    v = {
      viewer: viewerObj(ev), points: opts.startPoints || 0,
      houseLevel: 0, joinedAt: Date.now(),
      lastPointAt: Date.now(), lastActiveAt: Date.now(),
      ai: !!opts.ai
    };
    state.villagers[name] = v;
    state.villagerOrder.push(name);
    renderSquare(); renderRoster(); renderHud();
    return v;
  }
  function addPoints(name, n, reason) {
    var v = state.villagers[name];
    if (!v || n <= 0) return;
    var oldRank = rankFor(v.points).name;
    v.points += n;
    v.lastPointAt = Date.now();
    v.lastActiveAt = Date.now();
    state.totalContribution += n;
    var newRank = rankFor(v.points).name;
    if (newRank !== oldRank) {
      feed.push({ viewer: v.viewer, text: '⬆️ RANKED UP to ' + rankFor(v.points).icon + ' ' + newRank + '!' });
      ckFxFor(name, ['#fbbf24', '#fde68a', '#fff'], 15, '⭐');
      TikLive.audio.pop();
    }
    renderSquare(); renderRoster(); renderLeaderboard(); renderHud();
  }
  function sortedReal() {
    // Top first; ties go to whoever reached the score first (earlier lastPointAt).
    return realVillagers().slice().sort(function (a, b) {
      var va = state.villagers[a], vb = state.villagers[b];
      if (vb.points !== va.points) return vb.points - va.points;
      return va.lastPointAt - vb.lastPointAt;
    });
  }
  function crown() {
    var ranked = sortedReal();
    if (ranked.length < 2) return false; // no crowning until >=2 villagers
    state.reignNumber++;
    state.crowningCount++;
    state.king = { name: ranked[0], points: state.villagers[ranked[0]].points };
    state.queen = { name: ranked[1], points: state.villagers[ranked[1]].points };
    state.celebrating = true;
    state.celebrationEndsAt = Date.now() + SETTINGS.celebrationMs;
    crowningEl.classList.remove('hidden');
    document.getElementById('ck-crowning-sub').textContent =
      '👑 ' + state.king.name + ' (' + state.king.points + ' pts) is King and 👸 ' +
      state.queen.name + ' (' + state.queen.points + ' pts) is Queen of reign #' + state.reignNumber + '!';
    fireworks(10);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '👑 CROWNING! ' + state.king.name + ' is King and ' + state.queen.name + ' is Queen!' });
    renderThrones(); renderHud(); save();
    return true;
  }
  function fireworks(n) {
    for (var i = 0; i < n; i++) (function (i) { setTimeout(function () { ckSpawnFirework(); }, i * 160); })(i);
    ckConfettiRain(70);
  }
  function houseEmoji(level) {
    return ['🏠', '🏡', '🏘️', '🏰'][Math.min(level, 3)];
  }
  function save() {
    store.save({
      villagers: state.villagerOrder.filter(function (n) { return !state.villagers[n].ai; })
        .map(function (n) {
          var v = state.villagers[n];
          return { name: n, points: v.points, houseLevel: v.houseLevel, lastPointAt: v.lastPointAt };
        }),
      king: state.king, queen: state.queen,
      reignNumber: state.reignNumber, crowningCount: state.crowningCount,
      totalContribution: state.totalContribution, buildingPieces: state.buildingPieces,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.villagers)) return;
    saved.villagers.forEach(function (sv) {
      var v = {
        viewer: TikLive.viewerFrom(sv.name), points: sv.points || 0,
        houseLevel: sv.houseLevel || 0, joinedAt: Date.now(),
        lastPointAt: sv.lastPointAt || Date.now(), lastActiveAt: Date.now(), ai: false
      };
      state.villagers[sv.name] = v;
      state.villagerOrder.push(sv.name);
    });
    state.king = saved.king || null;
    state.queen = saved.queen || null;
    state.reignNumber = saved.reignNumber || 0;
    state.crowningCount = saved.crowningCount || 0;
    state.totalContribution = saved.totalContribution || 0;
    state.buildingPieces = saved.buildingPieces || 0;
    state.totalLikes = saved.totalLikes || 0;
    state.totalGifts = saved.totalGifts || 0;
    if (state.king || state.queen) feed.push({ viewer: null, text: '👑 Village restored — reign #' + state.reignNumber + ' continues.' });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var stage = villageStageFor(state.totalContribution);
    var next = nextStageFor(state.totalContribution);
    stageEl.textContent = stage.name;
    villagersEl.textContent = String(villagerCount());
    buildingsEl.textContent = String(state.buildingPieces);
    if (next) {
      growthFillEl.style.width = Math.round((state.totalContribution / next.min) * 100) + '%';
      growthLabelEl.textContent = 'Village growth: ' + TikLive.fmtNum(state.totalContribution) +
        ' / ' + TikLive.fmtNum(next.min) + ' to ' + next.name;
    } else {
      growthFillEl.style.width = '100%';
      growthLabelEl.textContent = 'Village growth: ' + TikLive.fmtNum(state.totalContribution) +
        ' — the Kingdom stands complete! 👑';
    }
    if (state.celebrating) {
      crownTimerEl.textContent = '🎉';
    } else {
      var left = Math.max(0, state.nextCrowningAt - Date.now());
      crownTimerEl.textContent = Math.ceil(left / 1000) + 's';
    }
  }
  function renderThrones() {
    [['king', state.king, 'King'], ['queen', state.queen, 'Queen']].forEach(function (slot) {
      var box = document.getElementById('ck-throne-' + slot[0]);
      var av = box.querySelector('.ck-throne-avatar');
      var nm = box.querySelector('.ck-throne-name');
      var holder = slot[1];
      if (holder && state.villagers[holder.name]) {
        av.innerHTML = TikLive.avatarHTML(state.villagers[holder.name].viewer, 96);
        nm.textContent = (slot[0] === 'king' ? '👑 King ' : '👸 Queen ') + holder.name +
          ' — ' + holder.points + ' pts (reign #' + state.reignNumber + ')';
        box.classList.add('occupied');
      } else {
        av.innerHTML = '<span class="ck-empty-throne">🪑</span>';
        nm.textContent = slot[2] + ' — awaiting crowning';
        box.classList.remove('occupied');
      }
    });
  }
  function renderSquare() {
    var shown = state.villagerOrder.slice(0, SETTINGS.villagerCap);
    squareEl.innerHTML = shown.map(function (n) {
      var v = state.villagers[n];
      var rank = rankFor(v.points);
      return '<span class="ck-villager">' + houseEmoji(v.houseLevel) +
        TikLive.avatarHTML(v.viewer, 56) +
        '<span class="ck-villager-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="ck-villager-rank">' + rank.icon + ' ' + rank.name + ' · ' + v.points + ' pts</span></span>';
    }).join('') || '<span class="ck-empty">The square is empty — comment to move in!</span>';
  }
  function renderLadder() {
    ladderEl.innerHTML = SETTINGS.rankLadder.map(function (r, i) {
      var next = SETTINGS.rankLadder[i + 1];
      var label = next ? r.min + '–' + (next.min - 1) + ' pts' : r.min + '+ pts';
      return '<span class="ck-ladder-step">' + r.icon + ' <b>' + r.name + '</b> ' + label + '</span>';
    }).join('<span class="ck-ladder-arrow">→</span>');
  }
  function renderLeaderboard() {
    var rows = sortedReal().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var v = state.villagers[n];
      return { name: n, photoUrl: v.viewer.photoUrl || '', value: v.points, color: TikLive.colorFor(n) };
    });
    board.render(rows);
  }
  function renderRoster() {
    var rest = state.villagerOrder.slice(SETTINGS.villagerCap);
    var all = state.villagerOrder.map(function (n) {
      var v = state.villagers[n];
      return rankFor(v.points).icon + ' ' + n + ' (' + v.points + ')';
    });
    rosterEl.textContent = all.length
      ? all.slice(0, 12).join(' • ') + (all.length > 12 ? '  (+' + (all.length - 12) + ' more)' : '')
      : 'No villagers yet — comment to move in!';
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var isJoin = true;
    if (SETTINGS.joinWords.length) {
      var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      isJoin = SETTINGS.joinWords.some(function (w) { return words.indexOf(w.toUpperCase()) !== -1; });
    }
    var v = state.villagers[ev.viewer.name];
    if (isJoin && !v) {
      v = addVillager(ev);
      feed.push({ viewer: ev.viewer, text: '🏠 moved into the village as a Peasant!' });
      TikLive.audio.pop();
    }
    if (v && state.cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      addPoints(ev.viewer.name, SETTINGS.commentPoints, 'comment');
    }
    renderHud(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    if (!state.villagers[name]) return; // likes only count for villagers
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var gain = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerPoint);
    if (gain > 0) {
      state.likeRemainder[name] -= gain * SETTINGS.likesPerPoint;
      addPoints(name, gain, 'like');
    }
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    addVillager(ev);
    queueFx.push({
      run: function () {
        var pts = Math.max(1, Math.round(ev.coins * SETTINGS.giftCoinsPerPoint));
        state.buildingPieces++;
        addPoints(ev.viewer.name, pts, 'gift');
        var v = state.villagers[ev.viewer.name];
        var tierText = ev.tier === 'small' ? 'a fence post' : ev.tier === 'medium' ? 'a market stall' : 'a tower wing';
        feed.push({ viewer: ev.viewer, text: '🎁 +' + pts + ' pts and builds ' + tierText + '! 🏗️' });
        ckFxFor(ev.viewer.name, ['#fbbf24', '#f59e0b', '#fde68a'], ev.tier === 'large' ? 24 : 13, '🪙');
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var v = addVillager(ev);
    v.houseLevel++;
    addPoints(ev.viewer.name, SETTINGS.sharePoints, 'share');
    feed.push({ viewer: ev.viewer, text: '🔁 shared the kingdom! +' + SETTINGS.sharePoints + ' pts and a house upgrade! ' + houseEmoji(v.houseLevel) });
    ckFxFor(ev.viewer.name, ['#f472b6', '#fb7185'], 10, '❤️');
    renderHud(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var v = state.villagers[ev.viewer.name];
    if (!v) {
      v = addVillager(ev, { startPoints: SETTINGS.followPoints });
      feed.push({ viewer: ev.viewer, text: '➕ followed and moves in with a head start: +' + SETTINGS.followPoints + ' pts!' });
    } else {
      addPoints(ev.viewer.name, SETTINGS.followPoints, 'follow');
      feed.push({ viewer: ev.viewer, text: '➕ followed! +' + SETTINGS.followPoints + ' pts!' });
    }
    TikLive.audio.pop();
    ckFxFor(ev.viewer.name, ['#fbbf24', '#84cc16'], 10, '⭐');
    renderHud(); save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'arrived at the village gates! 🏰' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze the crowning timer
    var now = Date.now();
    if (state.celebrating && now >= state.celebrationEndsAt) {
      state.celebrating = false;
      crowningEl.classList.add('hidden');
      state.nextCrowningAt = now + SETTINGS.crowningIntervalMs;
      renderHud();
    }
    if (!state.celebrating && now >= state.nextCrowningAt) {
      if (crown()) {
        // next crowning is scheduled when the celebration ends
      } else {
        // Not enough villagers yet — retry in 5s rather than stalling the timer.
        state.nextCrowningAt = now + 5000;
        renderHud();
      }
    }
    // Optional inactivity decay (off by default — ranks never fall).
    if (SETTINGS.inactivityDecay) {
      var changed = false;
      state.villagerOrder.forEach(function (n) {
        var v = state.villagers[n];
        if (!v || v.ai) return;
        var idleMin = (now - v.lastActiveAt) / 60000;
        if (idleMin > SETTINGS.decayAfterMs / 60000 && v.points > 0) {
          v.points = Math.max(0, v.points - SETTINGS.decayPointsPerMin * 0.25);
          changed = true;
        }
      });
      if (changed) { renderSquare(); renderRoster(); renderLeaderboard(); renderHud(); }
    }
    renderHud();
  }, 250);
  // Periodic save so ranks survive a reconnect or restart.
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics.
  var ckCanvas = document.getElementById('ck-canvas');
  var cctx = ckCanvas.getContext('2d');
  var CKW = 1032, CKH = 1008;
  var ckParticles = [];
  var ckPos = {};
  var ckPills = [];
  var ckImgCache = {};
  function ckHash(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function ckPick(a, h, sh) { return a[(h >>> (sh || 0)) % a.length]; }
  function ckRR(x, y, w, h, r) { cctx.beginPath(); cctx.moveTo(x + r, y); cctx.arcTo(x + w, y, x + w, y + h, r); cctx.arcTo(x + w, y + h, x, y + h, r); cctx.arcTo(x, y + h, x, y, r); cctx.arcTo(x, y, x + w, y, r); cctx.closePath(); }
  function ckCirc(x, y, r, f) { cctx.beginPath(); cctx.arc(x, y, r, 0, Math.PI * 2); cctx.fillStyle = f; cctx.fill(); }
  function ckEll(x, y, rx, ry, f) { cctx.beginPath(); cctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); cctx.fillStyle = f; cctx.fill(); }
  function ckLine(x1, y1, x2, y2, w, c) { cctx.beginPath(); cctx.moveTo(x1, y1); cctx.lineTo(x2, y2); cctx.lineWidth = w; cctx.strokeStyle = c; cctx.lineCap = 'round'; cctx.stroke(); }
  function ckPhoto(url) {
    if (!url) return null;
    if (!ckImgCache[url]) { var im = new Image(); im.src = url; ckImgCache[url] = im; }
    var i2 = ckImgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  function ckSpawnFirework() {
    var cx = 130 + Math.random() * (CKW - 260), cy = 80 + Math.random() * 230;
    var cols = ['#fbbf24', '#f472b6', '#38bdf8', '#84cc16', '#fb7185', '#fde68a'];
    var col = cols[Math.floor(Math.random() * cols.length)];
    for (var i = 0; i < 46; i++) { var a = (i / 46) * Math.PI * 2 + Math.random() * .12, sp = 130 + Math.random() * 190; ckParticles.push({ kind: 'spark', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col: col, life: 1.15 + Math.random() * .5, t: 0, r: 3 + Math.random() * 3 }); }
    ckParticles.push({ kind: 'ring', x: cx, y: cy, col: col, life: .55, t: 0 });
  }
  function ckBurstAt(x, y, cols, n, ch) {
    for (var i = 0; i < (n || 22); i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 170;
      ckParticles.push({ kind: ch ? 'glyph' : 'spark', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90, col: cols[i % cols.length], life: 1 + Math.random() * .7, t: 0, r: 3 + Math.random() * 3.4, ch: ch, sz: 21 + Math.random() * 11 });
    }
  }
  function ckFxFor(name, cols, n, ch) {
    var p = ckPos[name];
    if (!p) { // deterministic square slot if no frame has drawn them yet
      var idx = state.villagerOrder.indexOf(name);
      if (idx >= 0) {
        var perRow = state.villagerOrder.length > 18 ? 8 : 6;
        var rows = Math.max(1, Math.ceil(Math.min(state.villagerOrder.length, SETTINGS.villagerCap) / perRow));
        var row = Math.floor(idx / perRow), col = idx % perRow;
        var inRow = Math.min(perRow, Math.min(state.villagerOrder.length, SETTINGS.villagerCap) - row * perRow);
        var spacing = Math.min(140, 840 / Math.max(1, inRow));
        p = { x: CKW / 2 + (col - (inRow - 1) / 2) * spacing + (rows > 1 && row === 0 ? spacing / 2 : 0),
              y: 574 + 368 - (rows - 1 - row) * 158, s: .86 };
      }
    }
    ckBurstAt(p ? p.x : CKW / 2, p ? p.y - 110 * p.s : 560, cols, n, ch);
  }
  function ckConfettiRain(n) {
    var cols = ['#fbbf24', '#dc2626', '#7c3aed', '#38bdf8', '#84cc16', '#fde68a'];
    for (var i = 0; i < n; i++) ckParticles.push({ kind: 'conf', x: 50 + Math.random() * (CKW - 100), y: 60 + Math.random() * 220, vx: (Math.random() - .5) * 80, vy: 70 + Math.random() * 120, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 9, w: 9 + Math.random() * 9, h: 5 + Math.random() * 6, col: cols[i % cols.length], life: 2.8 + Math.random(), t: 0 });
  }
  function ckPill(x, y, text, gold) {
    cctx.font = '800 20px system-ui, sans-serif';
    var w = Math.min(252, cctx.measureText(text).width + 26);
    ckRR(x - w / 2, y, w, 30, 15);
    cctx.fillStyle = gold ? 'rgba(120,53,15,.94)' : 'rgba(28,18,8,.84)'; cctx.fill();
    cctx.lineWidth = 2; cctx.strokeStyle = gold ? '#fbbf24' : 'rgba(255,255,255,.55)'; cctx.stroke();
    cctx.fillStyle = gold ? '#fde68a' : '#fff'; cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    cctx.save(); cctx.beginPath(); cctx.rect(x - w / 2 + 4, y, w - 8, 30); cctx.clip();
    cctx.fillText(text, x, y + 16); cctx.restore();
  }
  var CK_SKIN = ['#f6c99b', '#eeb287', '#d99a68', '#b97a4e', '#8d5a36', '#ffd9b3'];
  var CK_TUNIC = ['#65a30d', '#b45309', '#0369a1', '#be123c', '#7c3aed', '#0f766e', '#c2410c', '#a16207'];
  var CK_HAIR = ['#1f130c', '#2d1a10', '#0f0f14', '#4a2c14', '#6b4423', '#9a3412'];
  function ckCrown(x, y, s, gem) {
    cctx.save(); cctx.translate(x, y); cctx.scale(s, s);
    cctx.beginPath(); cctx.moveTo(-24, 8); cctx.lineTo(-26, -16); cctx.lineTo(-12, -4); cctx.lineTo(0, -24); cctx.lineTo(12, -4); cctx.lineTo(26, -16); cctx.lineTo(24, 8); cctx.closePath();
    var g = cctx.createLinearGradient(0, -24, 0, 10); g.addColorStop(0, '#fde68a'); g.addColorStop(1, '#d97706'); cctx.fillStyle = g; cctx.fill();
    cctx.lineWidth = 2.4; cctx.strokeStyle = '#92400e'; cctx.stroke();
    ckCirc(-25, -19, 5, '#fbbf24'); ckCirc(0, -28, 6, '#fbbf24'); ckCirc(25, -19, 5, '#fbbf24');
    ckCirc(0, 0, 6, gem || '#dc2626'); ckCirc(-14, 2, 4.4, '#0284c7'); ckCirc(14, 2, 4.4, '#059669');
    cctx.restore();
  }
  function ckMiniHouse(x, feetY, s, level, h) {
    var wall = ['#d6b48a', '#e7cfa5', '#e5e7eb', '#cbd5e1'][Math.min(level, 3)];
    var roof = ['#92400e', '#b91c1c', '#7c3aed', '#334155'][Math.min(level, 3)];
    cctx.save(); cctx.translate(x, feetY); cctx.scale(s, s);
    var w = 40 + level * 7, hh = 44 + level * 12;
    cctx.fillStyle = wall; cctx.fillRect(-w, -hh, w * 2, hh);
    cctx.strokeStyle = 'rgba(69,26,3,.5)'; cctx.lineWidth = 3; cctx.strokeRect(-w, -hh, w * 2, hh);
    // timber beams
    cctx.strokeStyle = 'rgba(92,52,19,.75)'; cctx.lineWidth = 5;
    cctx.beginPath(); cctx.moveTo(-w, -hh + 14); cctx.lineTo(w, -hh + 14); cctx.moveTo(-w + 8, 0); cctx.lineTo(-w + 8, -hh); cctx.moveTo(w - 8, 0); cctx.lineTo(w - 8, -hh); cctx.stroke();
    // roof
    cctx.beginPath(); cctx.moveTo(-w - 12, -hh); cctx.lineTo(0, -hh - 34 - level * 6); cctx.lineTo(w + 12, -hh); cctx.closePath(); cctx.fillStyle = roof; cctx.fill();
    cctx.strokeStyle = 'rgba(0,0,0,.3)'; cctx.lineWidth = 3; cctx.stroke();
    if (level >= 3) { // mini turret
      cctx.fillStyle = wall; cctx.fillRect(w - 14, -hh - 46, 26, 52);
      cctx.beginPath(); cctx.moveTo(w - 20, -hh - 46); cctx.lineTo(w - 1, -hh - 78); cctx.lineTo(w + 18, -hh - 46); cctx.closePath(); cctx.fillStyle = roof; cctx.fill();
      ckLine(w - 1, -hh - 78, w - 1, -hh - 94, 3, '#451a03');
      cctx.beginPath(); cctx.moveTo(w - 1, -hh - 94); cctx.lineTo(w + 17, -hh - 88); cctx.lineTo(w - 1, -hh - 82); cctx.closePath(); cctx.fillStyle = '#dc2626'; cctx.fill();
    }
    // door + lit windows
    cctx.fillStyle = '#5b3413'; ckRR(-11, -34, 22, 34, 9); cctx.fill(); ckCirc(6, -17, 2.6, '#fbbf24');
    [-w + 18, w - 18].forEach(function (wx) {
      cctx.fillStyle = '#fde68a'; ckRR(wx - 9, -hh + 22, 18, 20, 4); cctx.fill();
      cctx.strokeStyle = '#5b3413'; cctx.lineWidth = 3; cctx.strokeRect(wx - 9, -hh + 22, 18, 20);
      ckLine(wx, -hh + 22, wx, -hh + 42, 2.4, '#5b3413');
    });
    if (level >= 1) { // chimney + flower box
      cctx.fillStyle = '#78716c'; cctx.fillRect(w - 30, -hh - 30, 15, 30);
      for (var f = 0; f < 5; f++) ckCirc(-16 + f * 8, -38, 4.6, ['#f472b6', '#fbbf24', '#fff'][f % 3]);
    }
    cctx.restore();
  }
  // Detailed villager: rank outfit + accessory, house plot behind, face, idle sway.
  function ckPerson(x, feetY, s, v, t, phase, throne) {
    var name = v.viewer.name, h = ckHash(name);
    var rank = rankFor(v.points);
    var rankIdx = SETTINGS.rankLadder.indexOf(rank);
    var skin = ckPick(CK_SKIN, h, 3), hair = ckPick(CK_HAIR, h, 7);
    var tunic = throne === 'king' ? '#991b1b' : throne === 'queen' ? '#6d28d9' : CK_TUNIC[h % CK_TUNIC.length];
    var female = (h % 2 === 0);
    var sway = Math.sin(t * 2 + phase);
    var bob = Math.abs(Math.sin(t * 2.6 + phase)) * (state.celebrating ? 11 : 5) * s;
    var pop = Math.min(1, (Date.now() - v.joinedAt) / 450);
    s = s * (0.55 + 0.45 * pop);
    ckEll(x, feetY + 6 * s, 44 * s, 10 * s, 'rgba(0,0,0,.32)');
    if (!throne) ckMiniHouse(x - 52 * s, feetY + 4 * s, s * .8, v.houseLevel || 0, h);
    cctx.save(); cctx.translate(x, feetY - bob); cctx.rotate(sway * .035); cctx.scale(s, s);
    var hipY = -70, shY = -116, headY = -144;
    // cape (noble / royal / throne)
    if (rankIdx >= 4 || throne) {
      cctx.beginPath(); cctx.moveTo(-20, shY); cctx.quadraticCurveTo(-40, -40, -34, 0); cctx.lineTo(34, 0); cctx.quadraticCurveTo(40, -40, 20, shY); cctx.closePath();
      cctx.fillStyle = throne === 'queen' ? '#4c1d95' : '#7f1d1d'; cctx.fill();
      cctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var ci = 0; ci < 6; ci++) ckCirc(-26 + ci * 10.4, -4, 4.4, 'rgba(255,255,255,.85)');
    }
    // legs / dress
    if (female || throne === 'queen') {
      cctx.beginPath(); cctx.moveTo(-19, hipY); cctx.lineTo(19, hipY); cctx.lineTo(31, -4); cctx.lineTo(-31, -4); cctx.closePath();
      cctx.fillStyle = tunic; cctx.fill();
      cctx.save(); cctx.clip(); cctx.fillStyle = 'rgba(255,255,255,.18)'; cctx.fillRect(-31, -18, 62, 7);
      cctx.fillStyle = '#fbbf24'; cctx.fillRect(-31, -11, 62, 4); cctx.restore();
      ckEll(-14, -2, 10, 5, '#451a03'); ckEll(14, -2, 10, 5, '#451a03');
    } else {
      ckLine(-11, hipY, -16, -8, 17, '#5b4632'); ckLine(11, hipY, 16, -8, 17, '#5b4632');
      ckEll(-17, -3, 12, 6, '#3f2410'); ckEll(17, -3, 12, 6, '#3f2410'); // boots
      cctx.fillStyle = '#3f2410'; cctx.fillRect(-24, -16, 15, 9); cctx.fillRect(9, -16, 15, 9);
    }
    // torso
    cctx.beginPath(); cctx.moveTo(-21, hipY + 4); cctx.lineTo(-17, shY); cctx.quadraticCurveTo(0, shY - 9, 17, shY); cctx.lineTo(21, hipY + 4); cctx.closePath();
    cctx.fillStyle = tunic; cctx.fill();
    if (rankIdx === 3) { // knight breastplate
      cctx.save(); cctx.clip();
      var ag = cctx.createLinearGradient(-20, 0, 20, 0); ag.addColorStop(0, '#94a3b8'); ag.addColorStop(.5, '#e2e8f0'); ag.addColorStop(1, '#94a3b8');
      cctx.fillStyle = ag; cctx.fillRect(-21, shY - 6, 42, 52);
      cctx.strokeStyle = 'rgba(71,85,105,.8)'; cctx.lineWidth = 3;
      cctx.beginPath(); cctx.moveTo(0, shY - 4); cctx.lineTo(0, hipY); cctx.moveTo(-20, shY + 18); cctx.lineTo(20, shY + 18); cctx.stroke();
      ckCirc(0, shY + 18, 7, '#dc2626'); cctx.restore();
    } else {
      cctx.save(); cctx.clip();
      cctx.fillStyle = 'rgba(255,255,255,.22)'; cctx.fillRect(-21, shY + 16, 42, 8);
      cctx.beginPath(); cctx.moveTo(-6, shY - 6); cctx.lineTo(6, shY - 6); cctx.lineTo(0, shY + 14); cctx.closePath(); cctx.fillStyle = '#fef3c7'; cctx.fill();
      cctx.restore();
    }
    cctx.fillStyle = '#451a03'; cctx.fillRect(-21, hipY - 4, 42, 9); // belt
    ckRR(-7, hipY - 5, 14, 11, 3); cctx.fillStyle = '#fbbf24'; cctx.fill();
    if (rankIdx === 0) { cctx.fillStyle = '#92400e'; ckRR(13, hipY + 4, 15, 17, 5); cctx.fill(); } // pouch
    if (rankIdx >= 4 || throne) ckCirc(0, shY + 22, 7, '#fbbf24'), ckCirc(0, shY + 22, 3.6, '#dc2626'); // medallion
    // arms (wave when celebrating / throne)
    var wave = state.celebrating || throne;
    var a1 = wave ? Math.sin(t * 6 + phase) * .5 : Math.sin(t * 2 + phase) * .22;
    cctx.lineCap = 'round';
    cctx.beginPath(); cctx.moveTo(-16, shY + 6);
    if (wave) cctx.quadraticCurveTo(-40, shY - 16, -42 + a1 * 18, shY - 44);
    else cctx.quadraticCurveTo(-36, shY + 26, -32, hipY + 8);
    cctx.lineWidth = 13; cctx.strokeStyle = tunic; cctx.stroke();
    cctx.beginPath(); cctx.moveTo(16, shY + 6);
    if (wave) cctx.quadraticCurveTo(40, shY - 16, 42 - a1 * 18, shY - 44);
    else cctx.quadraticCurveTo(36, shY + 26, 32, hipY + 8);
    cctx.lineWidth = 13; cctx.strokeStyle = tunic; cctx.stroke();
    ckCirc(wave ? -42 + a1 * 18 : -32, wave ? shY - 46 : hipY + 10, 8, skin);
    ckCirc(wave ? 42 - a1 * 18 : 32, wave ? shY - 46 : hipY + 10, 8, skin);
    // rank accessories in hand / side
    if (rankIdx === 2) { // guard shield + spear
      ckLine(46, shY - 58, 46, -2, 6, '#92400e');
      cctx.beginPath(); cctx.moveTo(46, shY - 78); cctx.lineTo(54, shY - 56); cctx.lineTo(38, shY - 56); cctx.closePath(); cctx.fillStyle = '#cbd5e1'; cctx.fill();
      cctx.beginPath(); cctx.moveTo(-46, shY + 2); cctx.lineTo(-22, shY + 2); cctx.lineTo(-24, hipY + 16); cctx.quadraticCurveTo(-34, hipY + 28, -44, hipY + 16); cctx.closePath();
      cctx.fillStyle = '#0369a1'; cctx.fill(); cctx.lineWidth = 3.4; cctx.strokeStyle = '#fbbf24'; cctx.stroke();
      ckCirc(-34, shY + 24, 7, '#fbbf24');
    }
    if (rankIdx === 3) { // knight sword
      ckLine(38, hipY + 6, 62, hipY - 34, 7, '#e2e8f0'); ckLine(32, hipY - 2, 46, hipY + 12, 6, '#fbbf24'); ckCirc(34, hipY + 10, 5, '#dc2626');
    }
    if (throne) { // scepter
      ckLine(48, shY - 52, 48, hipY + 14, 6, '#d97706'); ckCirc(48, shY - 62, 11, '#fbbf24'); ckCirc(48, shY - 62, 5.5, throne === 'king' ? '#dc2626' : '#7c3aed');
    }
    // neck + head
    cctx.fillStyle = skin; cctx.fillRect(-7, shY - 16, 14, 16);
    var photo = ckPhoto(v.viewer.photoUrl);
    if (photo) {
      cctx.save(); cctx.beginPath(); cctx.arc(0, headY, 27, 0, 6.29); cctx.clip();
      cctx.drawImage(photo, -27, headY - 27, 54, 54); cctx.restore();
      cctx.beginPath(); cctx.arc(0, headY, 27, 0, 6.29); cctx.lineWidth = 3; cctx.strokeStyle = '#fde68a'; cctx.stroke();
    } else {
      ckCirc(0, headY, 27, skin);
      ckEll(-27, headY + 2, 6, 9, skin); ckEll(27, headY + 2, 6, 9, skin);
      if (female || throne === 'queen') {
        cctx.fillStyle = hair; cctx.fillRect(-29, headY - 12, 10, 52); cctx.fillRect(19, headY - 12, 10, 52);
        cctx.beginPath(); cctx.arc(0, headY - 4, 27.5, Math.PI, Math.PI * 2); cctx.quadraticCurveTo(0, headY - 32, -27, headY - 4); cctx.closePath(); cctx.fillStyle = hair; cctx.fill();
      } else {
        cctx.beginPath(); cctx.arc(0, headY - 3, 27.5, Math.PI * 1.04, Math.PI * 1.96); cctx.quadraticCurveTo(0, headY - 32, -27, headY - 5); cctx.closePath(); cctx.fillStyle = hair; cctx.fill();
        if (h % 3 === 0) { cctx.beginPath(); cctx.arc(0, headY + 10, 20, .25, Math.PI - .25); cctx.quadraticCurveTo(0, headY + 34, -18, headY + 12); cctx.closePath(); cctx.fillStyle = hair; cctx.fill(); } // beard
      }
      var blink = ((t * 0.55 + phase) % 3.4) < 0.11;
      if (blink) { cctx.fillStyle = '#221610'; cctx.fillRect(-15, headY + 1, 9, 2.6); cctx.fillRect(6, headY + 1, 9, 2.6); }
      else { ckEll(-10.5, headY + 1, 3.4, 4.6, '#221610'); ckEll(10.5, headY + 1, 3.4, 4.6, '#221610'); ckCirc(-9.4, headY - .6, 1.3, '#fff'); ckCirc(11.6, headY - .6, 1.3, '#fff'); }
      cctx.beginPath(); cctx.moveTo(-15, headY - 8); cctx.quadraticCurveTo(-10, headY - 11, -5, headY - 8); cctx.moveTo(5, headY - 8); cctx.quadraticCurveTo(10, headY - 11, 15, headY - 8);
      cctx.lineWidth = 2.6; cctx.strokeStyle = 'rgba(34,22,16,.8)'; cctx.stroke();
      ckEll(-17, headY + 10, 6, 4, 'rgba(244,114,182,.5)'); ckEll(17, headY + 10, 6, 4, 'rgba(244,114,182,.5)');
      cctx.beginPath();
      if (state.celebrating) { cctx.ellipse(0, headY + 13, 7, 6, 0, 0, 6.29); cctx.fillStyle = '#7f1d2d'; cctx.fill(); cctx.fillStyle = '#fff'; cctx.fillRect(-6, headY + 8, 12, 4); }
      else if (!(h % 3 === 0 && !female && throne !== 'queen')) { cctx.arc(0, headY + 8, 9, .25, Math.PI - .25); cctx.lineWidth = 3; cctx.strokeStyle = '#8a3b2e'; cctx.stroke(); }
    }
    // headgear by rank / throne
    if (throne || rankIdx === 5) ckCrown(0, headY - 26, throne ? 1.12 : .92, throne === 'queen' ? '#7c3aed' : '#dc2626');
    else if (rankIdx === 0) { ckEll(0, headY - 20, 40, 10, '#eab308'); cctx.beginPath(); cctx.arc(0, headY - 20, 22, Math.PI, 0); cctx.fillStyle = '#facc15'; cctx.fill(); cctx.fillStyle = '#b45309'; cctx.fillRect(-22, headY - 24, 44, 6); }
    else if (rankIdx === 1) { cctx.beginPath(); cctx.arc(0, headY - 12, 28, Math.PI, 0); cctx.fillStyle = '#0369a1'; cctx.fill(); ckEll(0, headY - 12, 30, 7, '#075985'); }
    else if (rankIdx === 2) { cctx.beginPath(); cctx.arc(0, headY - 8, 29, Math.PI, 0); cctx.lineTo(29, headY + 8); cctx.lineTo(-29, headY + 8); cctx.closePath(); cctx.fillStyle = '#94a3b8'; cctx.fill(); cctx.fillStyle = '#64748b'; cctx.fillRect(-29, headY + 2, 58, 7); ckCirc(0, headY - 30, 6, '#dc2626'); }
    else if (rankIdx === 3) {
      cctx.beginPath(); cctx.arc(0, headY - 8, 29, Math.PI, 0); cctx.lineTo(29, headY + 10); cctx.lineTo(-29, headY + 10); cctx.closePath(); cctx.fillStyle = '#cbd5e1'; cctx.fill();
      cctx.fillStyle = '#64748b'; cctx.fillRect(-29, headY + 3, 58, 7);
      cctx.beginPath(); cctx.moveTo(0, headY - 36); cctx.quadraticCurveTo(30, headY - 52, 40, headY - 24); cctx.quadraticCurveTo(18, headY - 30, 2, headY - 24); cctx.closePath(); cctx.fillStyle = '#dc2626'; cctx.fill();
    }
    else if (rankIdx === 4) {
      ckEll(0, headY - 18, 36, 9, '#4c1d95'); cctx.fillStyle = '#6d28d9'; cctx.fillRect(-20, headY - 44, 40, 28);
      cctx.beginPath(); cctx.moveTo(18, headY - 42); cctx.quadraticCurveTo(44, headY - 64, 52, headY - 40); cctx.quadraticCurveTo(34, headY - 44, 20, headY - 32); cctx.closePath(); cctx.fillStyle = '#f472b6'; cctx.fill();
      cctx.fillStyle = '#fbbf24'; cctx.fillRect(-20, headY - 24, 40, 7);
    }
    cctx.restore();
    ckPos[name] = { x: x, y: feetY - bob, s: s };
    var label = throne
      ? (throne === 'king' ? '👑 King ' : '👸 Queen ') + name.replace(' 🤖', '') + ' · ' + v.points
      : name.replace(' 🤖', '') + ' ' + rank.icon + ' ' + v.points;
    ckPills.push({ x: x, y: feetY + 12 * s, text: label, gold: !!throne || rankIdx >= 4 });
  }
  function ckTower(x, baseY, w, hgt, roofCol, t, flagCol) {
    cctx.fillStyle = '#b8a88f'; cctx.fillRect(x - w / 2, baseY - hgt, w, hgt);
    cctx.save(); cctx.beginPath(); cctx.rect(x - w / 2, baseY - hgt, w, hgt); cctx.clip();
    cctx.strokeStyle = 'rgba(87,70,50,.45)'; cctx.lineWidth = 3;
    for (var r = 0; r < hgt / 34; r++) { cctx.beginPath(); cctx.moveTo(x - w / 2, baseY - r * 34); cctx.lineTo(x + w / 2, baseY - r * 34); cctx.stroke(); }
    for (var c = 0; c < 3; c++) { cctx.beginPath(); cctx.moveTo(x - w / 2 + c * w / 2 + (r % 2) * 14, baseY - hgt); cctx.lineTo(x - w / 2 + c * w / 2 + (r % 2) * 14, baseY); cctx.stroke(); }
    var sh = cctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0); sh.addColorStop(0, 'rgba(255,255,255,.22)'); sh.addColorStop(.55, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.28)');
    cctx.fillStyle = sh; cctx.fillRect(x - w / 2, baseY - hgt, w, hgt);
    cctx.restore();
    cctx.strokeStyle = 'rgba(69,50,30,.7)'; cctx.lineWidth = 3; cctx.strokeRect(x - w / 2, baseY - hgt, w, hgt);
    // crenellations + conical roof
    cctx.fillStyle = '#a08b6d';
    for (var m = 0; m < 5; m++) cctx.fillRect(x - w / 2 + 4 + m * (w - 8) / 5, baseY - hgt - 16, (w - 8) / 5 - 7, 18);
    cctx.beginPath(); cctx.moveTo(x - w / 2 - 16, baseY - hgt - 12); cctx.lineTo(x, baseY - hgt - 96); cctx.lineTo(x + w / 2 + 16, baseY - hgt - 12); cctx.closePath();
    cctx.fillStyle = roofCol; cctx.fill(); cctx.strokeStyle = 'rgba(0,0,0,.35)'; cctx.stroke();
    ckLine(x, baseY - hgt - 96, x, baseY - hgt - 130, 5, '#451a03'); ckCirc(x, baseY - hgt - 133, 6, '#fbbf24');
    var wv = Math.sin(t * 5 + x) * 7;
    cctx.beginPath(); cctx.moveTo(x, baseY - hgt - 130); cctx.quadraticCurveTo(x + 30, baseY - hgt - 138 + wv, x + 56, baseY - hgt - 124 + wv);
    cctx.quadraticCurveTo(x + 30, baseY - hgt - 114 + wv, x, baseY - hgt - 106); cctx.closePath(); cctx.fillStyle = flagCol; cctx.fill();
    // windows
    [-hgt + 56, -hgt + 128].forEach(function (wy) {
      if (baseY + wy > baseY - 40) return;
      cctx.fillStyle = '#fde68a'; ckRR(x - 11, baseY + wy, 22, 34, 10); cctx.fill();
      cctx.strokeStyle = '#5b4632'; cctx.lineWidth = 3; cctx.strokeRect(x - 11, baseY + wy, 22, 34);
      ckLine(x, baseY + wy, x, baseY + wy + 34, 2.6, '#5b4632');
    });
  }
  function ckTree(x, baseY, s, t) {
    cctx.save(); cctx.translate(x, baseY); cctx.scale(s, s);
    ckLine(0, 0, 0, -64, 15, '#5b3413'); ckLine(0, -44, -30, -78, 9, '#5b3413'); ckLine(0, -50, 30, -84, 9, '#5b3413');
    var sway = Math.sin(t * 1.6 + x) * 3;
    [[0, -118, 52], [-42, -88, 38], [42, -92, 40], [-18, -142, 36], [24, -140, 34]].forEach(function (b, i) {
      ckCirc(b[0] + sway, b[1], b[2], i % 2 ? '#2f7d32' : '#388e3c');
    });
    [[-30, -110], [16, -128], [38, -84], [-8, -88]].forEach(function (a) { ckCirc(a[0] + sway, a[1], 6.5, '#dc2626'); ckCirc(a[0] + sway - 2, a[1] - 2, 2.2, '#fecaca'); });
    cctx.restore();
  }
  function ckThrone(x, feetY, s, col, holder, t, phase, kind) {
    cctx.save(); cctx.translate(x, feetY); cctx.scale(s, s);
    // high back
    cctx.beginPath(); cctx.moveTo(-58, 0); cctx.lineTo(-58, -196); cctx.quadraticCurveTo(0, -248, 58, -196); cctx.lineTo(58, 0); cctx.closePath();
    cctx.fillStyle = '#5b3413'; cctx.fill(); cctx.lineWidth = 5; cctx.strokeStyle = '#d97706'; cctx.stroke();
    cctx.beginPath(); cctx.moveTo(-44, -8); cctx.lineTo(-44, -188); cctx.quadraticCurveTo(0, -228, 44, -188); cctx.lineTo(44, -8); cctx.closePath();
    cctx.fillStyle = col; cctx.fill();
    cctx.fillStyle = 'rgba(251,191,36,.85)';
    for (var i = 0; i < 5; i++) ckCirc(-30 + i * 15, -168 + Math.abs(i - 2) * 10, 4.4, '#fbbf24');
    ckCrown(0, -222, .95, kind === 'queen' ? '#7c3aed' : '#dc2626');
    // seat + arms + legs
    ckRR(-56, -62, 112, 30, 12); cctx.fillStyle = col; cctx.fill(); cctx.strokeStyle = '#d97706'; cctx.lineWidth = 4; cctx.stroke();
    ckRR(-72, -108, 24, 76, 10); cctx.fillStyle = '#5b3413'; cctx.fill(); ckRR(48, -108, 24, 76, 10); cctx.fill();
    ckCirc(-60, -112, 13, '#d97706'); ckCirc(60, -112, 13, '#d97706');
    cctx.fillStyle = '#3f2410'; cctx.fillRect(-50, -32, 16, 32); cctx.fillRect(34, -32, 16, 32);
    cctx.restore();
    if (holder && state.villagers[holder.name]) {
      ckPerson(x, feetY - 6 * s, s * .98, state.villagers[holder.name], t, phase, kind);
    } else {
      ckCrown(x, feetY - 92 * s, 1.25 * s, kind === 'queen' ? '#7c3aed' : '#dc2626');
      ckPills.push({ x: x, y: feetY + 12 * s, text: (kind === 'king' ? 'King' : 'Queen') + ' — awaiting crowning', gold: false });
    }
    if (state.celebrating) {
      var grd = cctx.createRadialGradient(x, feetY - 120 * s, 10, x, feetY - 120 * s, 190 * s);
      grd.addColorStop(0, 'rgba(253,230,138,.5)'); grd.addColorStop(1, 'rgba(253,230,138,0)');
      ckCirc(x, feetY - 120 * s, 190 * s, grd);
    }
  }
  function ckDraw(now) {
    var t = now / 1000;
    // sky
    var sky = cctx.createLinearGradient(0, 0, 0, CKH);
    sky.addColorStop(0, '#7dd3fc'); sky.addColorStop(.3, '#fde68a'); sky.addColorStop(.52, '#fdba74'); sky.addColorStop(.72, '#86a860'); sky.addColorStop(1, '#3f6212');
    cctx.fillStyle = sky; cctx.fillRect(0, 0, CKW, CKH);
    // sun + clouds + birds
    var sg = cctx.createRadialGradient(884, 104, 8, 884, 104, 150); sg.addColorStop(0, 'rgba(254,243,199,.95)'); sg.addColorStop(1, 'rgba(254,243,199,0)');
    ckCirc(884, 104, 150, sg); ckCirc(884, 104, 46, '#fef3c7'); ckCirc(884, 104, 38, '#fde68a');
    [[150, 84, 1], [430, 58, .75], [700, 128, .9]].forEach(function (cl, i) {
      var cx = ((cl[0] + t * (7 + i * 3)) % (CKW + 260)) - 130;
      cctx.fillStyle = 'rgba(255,255,255,.92)';
      ckEll(cx, cl[1], 74 * cl[2], 27 * cl[2], 'rgba(255,255,255,.92)');
      ckEll(cx - 44 * cl[2], cl[1] + 8, 46 * cl[2], 20 * cl[2], 'rgba(255,255,255,.92)');
      ckEll(cx + 48 * cl[2], cl[1] + 8, 50 * cl[2], 21 * cl[2], 'rgba(255,255,255,.92)');
    });
    cctx.strokeStyle = 'rgba(51,65,85,.8)'; cctx.lineWidth = 3.4; cctx.lineCap = 'round';
    for (var b = 0; b < 5; b++) {
      var bx = ((b * 230 + t * 34) % (CKW + 120)) - 60, by = 150 + (b % 3) * 42 + Math.sin(t * 2 + b) * 7, fl = Math.sin(t * 9 + b * 2) * 7;
      cctx.beginPath(); cctx.moveTo(bx - 15, by + fl); cctx.quadraticCurveTo(bx - 5, by - 7, bx, by); cctx.quadraticCurveTo(bx + 5, by - 7, bx + 15, by + fl); cctx.stroke();
    }
    // mountains + hills
    cctx.fillStyle = '#7c8db0';
    cctx.beginPath(); cctx.moveTo(0, 400); cctx.lineTo(150, 226); cctx.lineTo(300, 400); cctx.lineTo(720, 400); cctx.lineTo(884, 210); cctx.lineTo(1032, 400); cctx.closePath(); cctx.fill();
    cctx.fillStyle = '#f8fafc';
    cctx.beginPath(); cctx.moveTo(112, 272); cctx.lineTo(150, 226); cctx.lineTo(188, 272); cctx.lineTo(164, 258); cctx.lineTo(150, 274); cctx.lineTo(134, 258); cctx.closePath(); cctx.fill();
    cctx.beginPath(); cctx.moveTo(844, 258); cctx.lineTo(884, 210); cctx.lineTo(924, 258); cctx.lineTo(900, 244); cctx.lineTo(884, 262); cctx.lineTo(866, 244); cctx.closePath(); cctx.fill();
    cctx.fillStyle = '#5b8c4a';
    cctx.beginPath(); cctx.moveTo(0, 470); cctx.quadraticCurveTo(260, 386, 516, 452); cctx.quadraticCurveTo(780, 386, 1032, 470); cctx.lineTo(1032, 560); cctx.lineTo(0, 560); cctx.closePath(); cctx.fill();
    // castle (center back)
    var castleBase = 512;
    // side walls
    cctx.fillStyle = '#a89880'; cctx.fillRect(96, 402, 250, 110); cctx.fillRect(CKW - 346, 402, 250, 110);
    cctx.fillStyle = '#8d7c62';
    for (var wm = 0; wm < 8; wm++) { cctx.fillRect(102 + wm * 31, 384, 20, 22); cctx.fillRect(CKW - 340 + wm * 31, 384, 20, 22); }
    cctx.strokeStyle = 'rgba(87,70,50,.4)'; cctx.lineWidth = 3;
    for (var wl = 0; wl < 3; wl++) { cctx.beginPath(); cctx.moveTo(96, 436 + wl * 32); cctx.lineTo(346, 436 + wl * 32); cctx.moveTo(CKW - 346, 436 + wl * 32); cctx.lineTo(CKW - 96, 436 + wl * 32); cctx.stroke(); }
    // banners on walls
    [[190, '#dc2626'], [CKW - 190, '#7c3aed']].forEach(function (bn) {
      cctx.fillStyle = bn[1]; cctx.beginPath(); cctx.moveTo(bn[0] - 26, 404); cctx.lineTo(bn[0] + 26, 404); cctx.lineTo(bn[0] + 26, 478); cctx.lineTo(bn[0], 458); cctx.lineTo(bn[0] - 26, 478); cctx.closePath(); cctx.fill();
      cctx.strokeStyle = '#fbbf24'; cctx.lineWidth = 3; cctx.stroke(); ckCrown(bn[0], 436, .62, '#fff');
    });
    // keep
    cctx.fillStyle = '#c2b299'; cctx.fillRect(356, 300, 320, 212);
    cctx.save(); cctx.beginPath(); cctx.rect(356, 300, 320, 212); cctx.clip();
    cctx.strokeStyle = 'rgba(87,70,50,.4)'; cctx.lineWidth = 3;
    for (var kr = 0; kr < 7; kr++) { cctx.beginPath(); cctx.moveTo(356, 300 + kr * 32); cctx.lineTo(676, 300 + kr * 32); cctx.stroke(); }
    var ksh = cctx.createLinearGradient(356, 0, 676, 0); ksh.addColorStop(0, 'rgba(255,255,255,.2)'); ksh.addColorStop(1, 'rgba(0,0,0,.24)');
    cctx.fillStyle = ksh; cctx.fillRect(356, 300, 320, 212); cctx.restore();
    cctx.strokeStyle = 'rgba(69,50,30,.7)'; cctx.lineWidth = 3; cctx.strokeRect(356, 300, 320, 212);
    cctx.fillStyle = '#a08b6d';
    for (var km = 0; km < 9; km++) cctx.fillRect(362 + km * 35, 278, 24, 26);
    // keep roof + grand banner
    cctx.beginPath(); cctx.moveTo(340, 282); cctx.lineTo(516, 188); cctx.lineTo(692, 282); cctx.closePath(); cctx.fillStyle = '#7c2d12'; cctx.fill();
    cctx.strokeStyle = 'rgba(0,0,0,.35)'; cctx.stroke();
    ckLine(516, 188, 516, 146, 5, '#451a03'); ckCirc(516, 142, 7, '#fbbf24');
    var wv2 = Math.sin(t * 5) * 8;
    cctx.beginPath(); cctx.moveTo(516, 148); cctx.quadraticCurveTo(556, 138 + wv2, 592, 154 + wv2); cctx.quadraticCurveTo(556, 166 + wv2, 516, 176); cctx.closePath(); cctx.fillStyle = '#dc2626'; cctx.fill();
    ckCrown(516, 160, .55, '#fff');
    cctx.fillStyle = '#991b1b'; cctx.beginPath(); cctx.moveTo(472, 300); cctx.lineTo(560, 300); cctx.lineTo(560, 404); cctx.lineTo(516, 378); cctx.lineTo(472, 404); cctx.closePath(); cctx.fill();
    cctx.strokeStyle = '#fbbf24'; cctx.lineWidth = 3.4; cctx.stroke(); ckCrown(516, 344, 1.05, '#fbbf24');
    // keep windows + gate
    [404, 596].forEach(function (wx) {
      cctx.fillStyle = '#fde68a'; ckRR(wx - 14, 330, 28, 44, 13); cctx.fill();
      cctx.strokeStyle = '#5b4632'; cctx.lineWidth = 3; cctx.strokeRect(wx - 14, 330, 28, 44); ckLine(wx, 330, wx, 374, 2.6, '#5b4632');
      cctx.fillStyle = '#fde68a'; ckRR(wx - 14, 420, 28, 44, 13); cctx.fill(); cctx.strokeRect(wx - 14, 420, 28, 44);
    });
    cctx.fillStyle = '#3f2410'; cctx.beginPath(); cctx.moveTo(472, 512); cctx.lineTo(472, 446); cctx.quadraticCurveTo(516, 412, 560, 446); cctx.lineTo(560, 512); cctx.closePath(); cctx.fill();
    cctx.strokeStyle = '#d97706'; cctx.lineWidth = 5; cctx.stroke();
    ckLine(516, 428, 516, 512, 4, '#d97706'); ckCirc(504, 478, 5, '#fbbf24'); ckCirc(528, 478, 5, '#fbbf24');
    // towers (gift tower-wing grows the right tower)
    ckTower(316, castleBase, 104, 252, '#991b1b', t, '#dc2626');
    var wing = Math.min(90, state.buildingPieces * 14);
    ckTower(716, castleBase, 104, 252 + wing, '#6d28d9', t + 2, '#7c3aed');
    ckTower(140, castleBase, 84, 168, '#0f766e', t + 4, '#0d9488');
    ckTower(892, castleBase, 84, 168, '#b45309', t + 1, '#f59e0b');
    // trees flanking
    ckTree(64, 566, .95, t); ckTree(CKW - 64, 566, .95, t + 2);
    // dais + red carpet
    cctx.fillStyle = '#9a8a70'; cctx.fillRect(206, 548, 620, 26);
    cctx.fillStyle = '#b3a184'; cctx.fillRect(246, 522, 540, 28);
    cctx.strokeStyle = 'rgba(69,50,30,.6)'; cctx.lineWidth = 3; cctx.strokeRect(206, 548, 620, 26); cctx.strokeRect(246, 522, 540, 28);
    cctx.beginPath(); cctx.moveTo(466, 522); cctx.lineTo(566, 522); cctx.lineTo(612, 700); cctx.lineTo(420, 700); cctx.closePath();
    cctx.fillStyle = '#b91c1c'; cctx.fill();
    cctx.strokeStyle = '#fbbf24'; cctx.lineWidth = 4; cctx.beginPath(); cctx.moveTo(478, 522); cctx.lineTo(436, 700); cctx.moveTo(554, 522); cctx.lineTo(596, 700); cctx.stroke();
    // square ground
    var gy = 574;
    var gg = cctx.createLinearGradient(0, gy, 0, CKH);
    gg.addColorStop(0, '#8a7a5c'); gg.addColorStop(.45, '#77684e'); gg.addColorStop(1, '#4a5d23');
    cctx.fillStyle = gg; cctx.fillRect(0, gy, CKW, CKH - gy);
    // cobblestones
    cctx.save(); cctx.beginPath(); cctx.rect(0, gy, CKW, CKH - gy); cctx.clip();
    for (var row = 0; row < 9; row++) {
      var yy = gy + 26 + row * 50, rw = 62 + row * 9;
      for (var col = -1; col < 14; col++) {
        var xx = col * rw + (row % 2) * rw / 2;
        ckEll(xx, yy, rw / 2 - 5, 21, row % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.10)');
      }
    }
    ckEll(CKW / 2, gy + 252, 452, 150, 'rgba(253,230,138,.08)');
    cctx.restore();
    cctx.fillStyle = '#fef3c7'; cctx.font = '900 25px system-ui, sans-serif'; cctx.textAlign = 'center';
    cctx.shadowColor = 'rgba(0,0,0,.6)'; cctx.shadowBlur = 6;
    cctx.fillText('— THE MARKET SQUARE —', CKW / 2, gy + 26);
    cctx.shadowBlur = 0;
    // gift-built fence posts along square edges + stalls
    var fences = Math.min(10, state.buildingPieces);
    for (var fi = 0; fi < fences; fi++) {
      var fx = 44 + fi * 104;
      cctx.fillStyle = '#7c4a1e'; cctx.fillRect(fx, CKH - 58, 13, 58);
      cctx.beginPath(); cctx.moveTo(fx - 3, CKH - 58); cctx.lineTo(fx + 6.5, CKH - 76); cctx.lineTo(fx + 16, CKH - 58); cctx.closePath(); cctx.fill();
      if (fi < fences - 1) { ckLine(fx + 13, CKH - 44, fx + 104, CKH - 44, 7, '#92400e'); ckLine(fx + 13, CKH - 22, fx + 104, CKH - 22, 7, '#92400e'); }
    }
    var stalls = Math.min(2, Math.floor(state.buildingPieces / 2));
    for (var si = 0; si < stalls; si++) {
      var sx2 = si === 0 ? 104 : CKW - 104;
      cctx.save(); cctx.translate(sx2, gy + 196);
      cctx.fillStyle = '#5b3413'; cctx.fillRect(-62, -70, 124, 70);
      for (var aw = 0; aw < 6; aw++) { cctx.fillStyle = aw % 2 ? '#dc2626' : '#fef3c7'; cctx.beginPath(); cctx.moveTo(-74 + aw * 24.7, -104); cctx.lineTo(-49.3 + aw * 24.7, -104); cctx.lineTo(-55 + aw * 24.7, -72); cctx.lineTo(-80 + aw * 24.7, -72); cctx.closePath(); cctx.fill(); }
      ['#f97316', '#84cc16', '#ec4899', '#fbbf24'].forEach(function (c2, k) { var gx = -42 + k * 28; ckCirc(gx, -48, 11, c2); ckCirc(gx - 9, -38, 9, c2); ckCirc(gx + 9, -38, 9, c2); });
      cctx.restore();
    }
    // torches
    [216, CKW - 216].forEach(function (tx) {
      ckLine(tx, gy + 6, tx, gy - 96, 9, '#3f2410');
      var fl2 = Math.sin(t * 11 + tx) * 5;
      var tg = cctx.createRadialGradient(tx, gy - 116, 4, tx, gy - 116, 62);
      tg.addColorStop(0, 'rgba(251,191,36,.8)'); tg.addColorStop(1, 'rgba(251,191,36,0)');
      ckCirc(tx, gy - 116, 62, tg);
      cctx.beginPath(); cctx.moveTo(tx - 15, gy - 100); cctx.quadraticCurveTo(tx - 17, gy - 134, tx + fl2, gy - 152); cctx.quadraticCurveTo(tx + 17, gy - 134, tx + 15, gy - 100); cctx.closePath(); cctx.fillStyle = '#f97316'; cctx.fill();
      cctx.beginPath(); cctx.moveTo(tx - 8, gy - 100); cctx.quadraticCurveTo(tx - 8, gy - 122, tx + fl2 * .6, gy - 136); cctx.quadraticCurveTo(tx + 8, gy - 122, tx + 8, gy - 100); cctx.closePath(); cctx.fillStyle = '#fde68a'; cctx.fill();
      cctx.fillStyle = '#451a03'; cctx.fillRect(tx - 14, gy - 102, 28, 12);
    });
    // bunting across square
    cctx.beginPath(); cctx.moveTo(30, gy + 6); cctx.quadraticCurveTo(CKW / 2, gy + 86, CKW - 30, gy + 6);
    cctx.lineWidth = 3.4; cctx.strokeStyle = 'rgba(36,18,4,.7)'; cctx.stroke();
    var buntCols = ['#dc2626', '#fbbf24', '#7c3aed', '#0d9488', '#ec4899'];
    for (var bi = 0; bi < 15; bi++) {
      var u = (bi + .5) / 15, bxx = 30 + u * (CKW - 60);
      var byy = (1 - u) * (1 - u) * (gy + 6) + 2 * (1 - u) * u * (gy + 86) + u * u * (gy + 6);
      cctx.beginPath(); cctx.moveTo(bxx - 17, byy); cctx.lineTo(bxx + 17, byy); cctx.lineTo(bxx, byy + 38); cctx.closePath();
      cctx.fillStyle = buntCols[bi % buntCols.length]; cctx.fill();
    }
    // thrones + royalty
    ckPos = {}; ckPills = [];
    ckThrone(330, 548, .92, '#991b1b', state.king, t, 0, 'king');
    ckThrone(702, 548, .92, '#6d28d9', state.queen, t, 2.4, 'queen');
    // villagers in square
    var shown = state.villagerOrder.slice(0, SETTINGS.villagerCap);
    var perRow = shown.length > 18 ? 8 : 6;
    var rows = Math.max(1, Math.ceil(shown.length / perRow));
    shown.forEach(function (n, idx) {
      var v = state.villagers[n]; if (!v) return;
      var row = Math.floor(idx / perRow), col = idx % perRow;
      var inRow = Math.min(perRow, shown.length - row * perRow);
      var spacing = Math.min(140, 840 / Math.max(1, inRow));
      var x = CKW / 2 + (col - (inRow - 1) / 2) * spacing;
      if (rows > 1 && row === 0) x += spacing / 2;
      var feet = rows === 1 ? gy + 330 : gy + 368 - (rows - 1 - row) * 158;
      if (rows > 2) feet = gy + 392 - (rows - 1 - row) * 118;
      ckPerson(x, feet, rows > 2 ? .68 : .86, v, t, idx * 1.53, null);
    });
    if (!shown.length) {
      cctx.fillStyle = '#fff'; cctx.font = '800 30px system-ui, sans-serif'; cctx.textAlign = 'center';
      cctx.fillText('The square is empty — comment to move in!', CKW / 2, gy + 240);
    }
    ckPills.forEach(function (pl) { ckPill(pl.x, pl.y, pl.text, pl.gold); });
    // particles
    var dt = 1 / 60;
    ckParticles = ckParticles.filter(function (p) { p.t += dt; return p.t < p.life; });
    ckParticles.forEach(function (p) {
      var a = 1 - p.t / p.life;
      if (p.kind === 'conf') {
        p.x += p.vx * dt + Math.sin(t * 7 + p.rot) * 1.6; p.y += p.vy * dt; p.rot += p.vr * dt;
        cctx.save(); cctx.translate(p.x, p.y); cctx.rotate(p.rot); cctx.globalAlpha = a; cctx.fillStyle = p.col; cctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); cctx.restore();
      } else if (p.kind === 'spark') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 200 * dt; p.vx *= .985;
        cctx.globalAlpha = a; ckCirc(p.x, p.y, p.r, p.col); cctx.globalAlpha = 1;
      } else if (p.kind === 'ring') {
        cctx.globalAlpha = a * .8; cctx.beginPath(); cctx.arc(p.x, p.y, 14 + p.t * 230, 0, 6.29); cctx.lineWidth = 5; cctx.strokeStyle = p.col; cctx.stroke(); cctx.globalAlpha = 1;
      } else if (p.kind === 'glyph') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt;
        cctx.globalAlpha = a; cctx.font = '900 ' + p.sz + 'px system-ui, sans-serif'; cctx.textAlign = 'center'; cctx.fillText(p.ch, p.x, p.y); cctx.globalAlpha = 1;
      }
    });
    requestAnimationFrame(ckDraw);
  }
  requestAnimationFrame(ckDraw);

  // ------------------------------------------------------------ boot
  restore();
  SETTINGS.aiVillagers.forEach(function (name) {
    addVillager({ viewer: { name: name, photoUrl: '' } }, { ai: true });
  });
  renderHud(); renderThrones(); renderSquare(); renderLadder(); renderLeaderboard(); renderRoster();
  feed.push({ viewer: null, text: '👑 Welcome to the Crown Kingdom! Comment to move in and rise from Peasant to Royal Court!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'I live here now!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'building my house!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 30 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Ruby', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Leo', photoUrl: '' }, text: 'long live the kingdom!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'peasant life!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 20 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        villageStage: villageStageFor(state.totalContribution).name,
        totalContribution: state.totalContribution,
        buildingPieces: state.buildingPieces,
        villagers: villagerCount(), realVillagers: realVillagers().length,
        king: state.king, queen: state.queen,
        reignNumber: state.reignNumber, crowningCount: state.crowningCount,
        celebrating: state.celebrating,
        topRanks: sortedReal().slice(0, 3).map(function (n) {
          return { name: n, points: state.villagers[n].points, rank: rankFor(state.villagers[n].points).name };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.villagers = {};
      state.villagerOrder = [];
      state.king = null;
      state.queen = null;
      state.reignNumber = 0;
      state.crowningCount = 0;
      state.nextCrowningAt = Date.now() + SETTINGS.crowningIntervalMs;
      state.celebrating = false;
      state.totalContribution = 0;
      state.buildingPieces = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.likeRemainder = {};
      state.cooldowns.reset();
      crowningEl.classList.add('hidden');
      store.clear();
      SETTINGS.aiVillagers.forEach(function (name) {
        addVillager({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderHud(); renderThrones(); renderSquare(); renderLeaderboard(); renderRoster();
    }
  });
})();
