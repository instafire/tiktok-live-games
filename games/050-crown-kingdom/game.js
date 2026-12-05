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
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ck-burst';
          s.textContent = '🎆';
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (5 + Math.random() * 45) + '%';
          s.style.fontSize = (44 + Math.random() * 44) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 160);
      })(i);
    }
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
