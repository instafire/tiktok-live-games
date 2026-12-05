/* Chest Cove — find-the-token game. Chests fall onto a beach; the hero opens
   them one by one. One chest secretly holds the Golden Token; whoever added
   that chest is the Token Finder and the round ends. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '045-chest-cove',
    smallGiftChests: 1,       // small gift = 1 chest
    mediumGiftChests: 3,      // medium gift = 3 chests
    largeGiftChests: 5,       // large gift = 5 chests + a golden chest
    largeGiftGoldenChest: true,
    goldenChestCoinBonus: 50, // coins paid when a golden chest is opened
    likesPerChest: 25,        // likes per added chest
    likeChestMinGapMs: 5000,  // like-chests are capped at 1 per 5s
    removalCoinThreshold: 2000, // gifts of >= this many coins REMOVE the oldest
                              // chest instead of adding (0 = removal disabled).
                              // The token chest can NEVER be removed, only opened.
    shareChests: 1,           // share = +1 chest
    followChests: 1,          // follow = +1 chest with the follower's name
    openOrder: 'vote',        // 'vote' = most-voted chest opens first (OPEN + name),
                              // 'spawn' = oldest chest first
    openIntervalMs: 1200,     // hero opens one chest this often (real stream: 4000)
    rapidOpenIntervalMs: 400, // at the round cap the hero opens this fast
    roundCapChests: 8,        // round cap; at the cap the hero opens rapidly
                              // until the token is found (real stream: 30)
    ambientIntervalMs: 3000,  // ambient chest spawn interval (real stream: 20000)
    celebrationMs: 8000,      // celebration before the next round (real: 15000)
    visibleChestCap: 24,      // visible chests on the beach; excess queue
    tokenSpawnNumber: 3,      // the 3rd viewer-added chest of the round hides
                              // the token (0 = random 1-5 each round)
    leaderboardRows: 5
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'playing',         // 'playing' | 'celebration'
    round: 1,
    chests: [],               // {id, owner, gold, token, votes, x, y, el}
    pendingSpawns: [],        // queued chest specs past the visible cap
    viewerSpawnCount: 0,      // viewer-added chests this round (token counting)
    totalSpawnedThisRound: 0,
    tokenSpawned: false,
    tokenFound: false,
    needTokenNextSpawn: false,
    tokenNumber: SETTINGS.tokenSpawnNumber,
    openedThisRound: 0,
    roundsCompleted: 0,
    tokenFinder: null,
    lastTokenFinder: null,
    finders: {},              // name -> rounds won
    coinsEarned: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    likeAcc: 0,
    lastLikeChestAt: 0,
    lastLiker: null,
    nextOpenAt: Date.now() + SETTINGS.openIntervalMs,
    lastAmbientAt: 0,
    celebrationEndsAt: 0,
    votedThisRound: {},       // viewer name -> true (one OPEN vote per round)
    capNoted: false,
    opening: false            // an open animation is in flight
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeAcc += batch;
    while (state.likeAcc >= SETTINGS.likesPerChest) {
      var now = Date.now();
      if (now - state.lastLikeChestAt < SETTINGS.likeChestMinGapMs) break;
      state.likeAcc -= SETTINGS.likesPerChest;
      state.lastLikeChestAt = now;
      spawnChest({ viewer: state.lastLiker || TikLive.viewerFrom('Likes'), source: 'likes' });
      feed.push({ viewer: null, text: '❤️ ' + SETTINGS.likesPerChest + ' likes — a chest washes ashore!' });
    }
  });

  var beachEl = document.getElementById('cc-beach');
  var heroEl = document.getElementById('cc-hero');
  var fxEl = document.getElementById('cc-fx');
  var celebrateEl = document.getElementById('cc-celebrate');
  document.getElementById('cc-feed').appendChild(feed.root);
  document.getElementById('cc-top').appendChild(board.root);

  var chestSeq = 0;
  var npcIdx = 0;
  var npcNames = ['Cove', 'Sandy', 'Shell', 'Coral'];

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function resolveTokenNumber() {
    if (SETTINGS.tokenSpawnNumber > 0) return SETTINGS.tokenSpawnNumber;
    return 1 + Math.floor(Math.random() * 5);
  }
  function renderHud() {
    document.getElementById('cc-count').textContent = String(state.chests.length + state.pendingSpawns.length);
    document.getElementById('cc-opened').textContent = String(state.openedThisRound);
    document.getElementById('cc-rounds').textContent = String(state.roundsCompleted);
    document.getElementById('cc-finder').textContent = state.lastTokenFinder || '—';
    document.getElementById('cc-status').textContent =
      state.phase === 'celebration'
        ? '👑 ' + (state.lastTokenFinder || 'Someone') + ' found the Golden Token! Next round starts soon…'
        : '🔍 Token hidden in one of ' + (state.chests.length + state.pendingSpawns.length) + ' chests — round #' + state.round;
    var rows = Object.keys(state.finders)
      .sort(function (a, b) { return state.finders[b] - state.finders[a]; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) { return { name: n, photoUrl: '', value: state.finders[n], color: TikLive.colorFor(n) }; });
    board.render(rows);
  }
  function save() {
    store.save({
      round: state.round, roundsCompleted: state.roundsCompleted,
      openedThisRound: state.openedThisRound,
      lastTokenFinder: state.lastTokenFinder,
      finders: state.finders, coinsEarned: state.coinsEarned
    });
  }
  function sparkle(xPct, yPct, n, emoji) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'cc-spark';
          s.textContent = emoji || '✨';
          s.style.left = (xPct + (Math.random() - 0.5) * 14) + '%';
          s.style.top = (yPct + (Math.random() - 0.5) * 10) + '%';
          s.style.fontSize = (30 + Math.random() * 30) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1800);
        }, i * 80);
      })(i);
    }
  }

  // ------------------------------------------------------------ chests
  function spawnChest(spec) {
    if (state.phase !== 'playing') return false;
    if (state.totalSpawnedThisRound >= SETTINGS.roundCapChests) {
      // Round cap: no new chests; the hero opens rapidly until the token is found.
      if (!state.capNoted) {
        state.capNoted = true;
        feed.push({ viewer: null, text: '⛔ Round cap of ' + SETTINGS.roundCapChests + ' chests — the hero is opening rapidly to find the token!' });
      }
      return false;
    }
    if (state.chests.length >= SETTINGS.visibleChestCap) {
      state.pendingSpawns.push(spec);
      renderHud();
      return true;
    }
    var id = ++chestSeq;
    var isToken = false;
    if (spec.countsForToken !== false && !spec.gold) {
      state.viewerSpawnCount++;
      if (!state.tokenSpawned && state.viewerSpawnCount >= state.tokenNumber) isToken = true;
    }
    if (!isToken && state.needTokenNextSpawn) {
      // All chests were opened without finding the token: it re-hides here.
      isToken = true;
      state.needTokenNextSpawn = false;
    }
    if (isToken) state.tokenSpawned = true;
    var x = 6 + ((id * 53) % 78);
    var y = 8 + ((id * 29) % 58);
    var el = document.createElement('div');
    el.className = 'cc-chest' + (spec.gold ? ' gold' : '');
    el.style.left = x + '%';
    el.style.top = y + '%';
    el.innerHTML = '<span class="cc-chest-av">' + TikLive.avatarHTML(spec.viewer, 34) + '</span>' +
      '<span class="cc-chest-body">🧰</span>' +
      '<span class="cc-chest-name">' + TikLive.escapeHtml(spec.viewer.name) + '</span>';
    beachEl.appendChild(el);
    state.chests.push({ id: id, owner: spec.viewer, gold: !!spec.gold, token: isToken, votes: 0, x: x, y: y, el: el });
    state.totalSpawnedThisRound++;
    TikLive.audio.thud();
    renderHud();
    return true;
  }
  function spawnChests(viewer, count, opts) {
    opts = opts || {};
    for (var i = 0; i < count; i++) {
      spawnChest({ viewer: viewer, countsForToken: opts.countsForToken !== false });
    }
  }
  function drainPending() {
    while (state.pendingSpawns.length && state.chests.length < SETTINGS.visibleChestCap) {
      spawnChest(state.pendingSpawns.shift());
    }
  }
  function removeOldestChest() {
    // The token chest can NEVER be removed, only opened (always on).
    for (var i = 0; i < state.chests.length; i++) {
      if (!state.chests[i].token) {
        var removed = state.chests.splice(i, 1)[0];
        if (removed.el.parentNode) removed.el.parentNode.removeChild(removed.el);
        sparkle(removed.x, removed.y, 4, '💨');
        feed.push({ viewer: null, text: '🌊 A wave sweeps away ' + removed.owner.name + '\'s oldest chest!' });
        drainPending();
        renderHud();
        return true;
      }
    }
    feed.push({ viewer: null, text: '🛡️ Only the Golden Token chest remains — it can only be OPENED, never removed!' });
    return false;
  }
  function pickNextChest() {
    if (!state.chests.length) return null;
    if (SETTINGS.openOrder === 'vote') {
      var best = state.chests[0];
      for (var i = 1; i < state.chests.length; i++) {
        if (state.chests[i].votes > best.votes) best = state.chests[i];
      }
      return best;
    }
    return state.chests[0]; // spawn order: oldest first
  }
  function openNextChest() {
    if (state.opening || state.phase !== 'playing') return;
    var chest = pickNextChest();
    if (!chest) return;
    state.opening = true;
    state.nextOpenAt = Date.now() + (state.totalSpawnedThisRound >= SETTINGS.roundCapChests ? SETTINGS.rapidOpenIntervalMs : SETTINGS.openIntervalMs);
    // Hero walks to the chest.
    heroEl.style.left = Math.min(88, chest.x + 2) + '%';
    heroEl.style.top = Math.min(80, chest.y + 16) + '%';
    heroEl.classList.add('walking');
    setTimeout(function () {
      heroEl.classList.remove('walking');
      chest.el.classList.add('opening');
      TikLive.audio.pop();
      setTimeout(function () { revealChest(chest); }, 600);
    }, 450);
  }
  function revealChest(chest) {
    var idx = state.chests.indexOf(chest);
    if (idx !== -1) state.chests.splice(idx, 1);
    if (chest.el.parentNode) chest.el.parentNode.removeChild(chest.el);
    state.openedThisRound++;
    state.opening = false;
    drainPending();
    if (chest.token) {
      state.tokenFound = true;
      state.roundsCompleted++;
      state.tokenFinder = chest.owner.name;
      state.lastTokenFinder = chest.owner.name;
      state.finders[chest.owner.name] = (state.finders[chest.owner.name] || 0) + 1;
      state.phase = 'celebration';
      state.celebrationEndsAt = Date.now() + SETTINGS.celebrationMs;
      document.getElementById('cc-celebrate-sub').textContent =
        chest.owner.name + ' added the chest that hid the Golden Token — round #' + state.round + ' is theirs! 👑';
      celebrateEl.classList.remove('hidden');
      sparkle(chest.x, chest.y, 16, '👑');
      sparkle(chest.x, chest.y, 12, '🪙');
      TikLive.audio.fanfare();
      feed.push({ viewer: chest.owner, text: '👑 FOUND THE GOLDEN TOKEN! Round #' + state.round + ' winner!' });
    } else if (chest.gold) {
      state.coinsEarned += SETTINGS.goldenChestCoinBonus;
      sparkle(chest.x, chest.y, 8, '🪙');
      TikLive.audio.chaChing();
      feed.push({ viewer: chest.owner, text: '🌟 GOLDEN chest! +' + SETTINGS.goldenChestCoinBonus + ' coin bonus (it never holds the token)!' });
    } else {
      sparkle(chest.x, chest.y, 4, '💨');
      TikLive.audio.beep(330, 120);
      feed.push({ viewer: chest.owner, text: 'opened an empty chest… just a puff of coins. The token is still out there!' });
    }
    // If every chest is opened and the token was never found, it re-hides in
    // the next spawned chest.
    if (!state.tokenFound && !state.tokenSpawned && state.chests.length === 0 && state.pendingSpawns.length === 0) {
      state.needTokenNextSpawn = true;
    }
    renderHud(); save();
  }
  function startRound() {
    state.chests.forEach(function (c) { if (c.el.parentNode) c.el.parentNode.removeChild(c.el); });
    state.chests = [];
    state.pendingSpawns = [];
    state.viewerSpawnCount = 0;
    state.totalSpawnedThisRound = 0;
    state.tokenSpawned = false;
    state.tokenFound = false;
    state.needTokenNextSpawn = false;
    state.tokenNumber = resolveTokenNumber();
    state.openedThisRound = 0;
    state.votedThisRound = {};
    state.capNoted = false;
    state.opening = false;
    state.round++;
    state.phase = 'playing';
    state.nextOpenAt = Date.now() + SETTINGS.openIntervalMs;
    celebrateEl.classList.add('hidden');
    feed.push({ viewer: null, text: '🏝️ Round #' + state.round + ' — a fresh token hides in one of the new chests!' });
    renderHud(); save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    if (!ev.text || !ev.text.trim()) return;
    state.totalComments++;
    var m = String(ev.text).trim().match(/^open\s+(.+)$/i);
    if (m) {
      var target = m[1].trim().toLowerCase();
      var name = ev.viewer.name;
      if (state.votedThisRound[name]) {
        feed.push({ viewer: ev.viewer, text: '💬 already voted this round — one OPEN vote per viewer per round.' });
        return;
      }
      var found = null;
      for (var i = 0; i < state.chests.length; i++) {
        if (state.chests[i].owner.name.toLowerCase().indexOf(target) !== -1) { found = state.chests[i]; break; }
      }
      if (found) {
        found.votes++;
        state.votedThisRound[name] = true;
        feed.push({ viewer: ev.viewer, text: '💬 voted to OPEN ' + found.owner.name + '\'s chest! (' + found.votes + ' votes)' });
        if (SETTINGS.openOrder !== 'vote') {
          feed.push({ viewer: null, text: '🗳️ Votes are recorded, but open order is set to spawn order this stream.' });
        }
      } else {
        feed.push({ viewer: ev.viewer, text: '💬 no chest on the beach matches "' + m[1].trim() + '" yet.' });
      }
      return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.lastLiker = viewerObj(ev);
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var viewer = viewerObj(ev);
    queueFx.push({
      run: function () {
        // Removal gift: a gift at/above the threshold removes the oldest chest.
        if (SETTINGS.removalCoinThreshold > 0 && ev.coins >= SETTINGS.removalCoinThreshold) {
          removeOldestChest();
          feed.push({ viewer: viewer, text: '🌊 BIG gift! A wave removes the OLDEST chest! (Token chest is protected.)' });
          TikLive.audio.thud();
          renderHud(); save();
          return;
        }
        if (ev.tier === 'small') {
          spawnChests(viewer, SETTINGS.smallGiftChests);
          feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.smallGiftChests + ' chest on the beach!' });
        } else if (ev.tier === 'medium') {
          spawnChests(viewer, SETTINGS.mediumGiftChests);
          feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.mediumGiftChests + ' chests on the beach!' });
        } else {
          spawnChests(viewer, SETTINGS.largeGiftChests);
          if (SETTINGS.largeGiftGoldenChest) {
            spawnChest({ viewer: viewer, gold: true, countsForToken: false });
            feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.largeGiftChests + ' chests + a GOLDEN chest! (Never holds the token, pays a coin bonus.)' });
          } else {
            feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.largeGiftChests + ' chests on the beach!' });
          }
        }
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    spawnChests(viewerObj(ev), SETTINGS.shareChests);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + SETTINGS.shareChests + ' chest!' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    spawnChests(viewerObj(ev), SETTINGS.followChests);
    feed.push({ viewer: ev.viewer, text: '➕ followed! +' + SETTINGS.followChests + ' chest with your name on it!' });
    save();
  });
  TikLive.on('join', function (ev) {
    // Join has no effect on chests.
    feed.push({ viewer: ev.viewer, text: 'joined the cove! 👋 (gifts and likes add chests)' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze the hero, queue holds
    var now = Date.now();
    if (state.phase === 'celebration') {
      if (now >= state.celebrationEndsAt) startRound();
      return;
    }
    // Ambient spawns keep the beach populated even without gifts.
    if (now - state.lastAmbientAt >= SETTINGS.ambientIntervalMs) {
      state.lastAmbientAt = now;
      var npc = TikLive.viewerFrom(npcNames[npcIdx % npcNames.length] + ' 🏝️');
      npcIdx++;
      spawnChest({ viewer: npc, countsForToken: false });
    }
    if (now >= state.nextOpenAt) openNextChest();
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  (function restore() {
    var saved = store.load(60 * 60 * 1000);
    if (!saved) return;
    state.round = Number(saved.round) || 1;
    state.roundsCompleted = Number(saved.roundsCompleted) || 0;
    state.openedThisRound = Number(saved.openedThisRound) || 0;
    state.lastTokenFinder = saved.lastTokenFinder || null;
    state.finders = saved.finders || {};
    state.coinsEarned = Number(saved.coinsEarned) || 0;
  })();
  state.lastAmbientAt = Date.now();
  state.tokenNumber = resolveTokenNumber();
  renderHud();
  feed.push({ viewer: null, text: '🏝️ Round #' + state.round + ' — gifts and likes add chests, one hides the Golden Token!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'let us find the token!' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 50 }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'OPEN Ruby' }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'OPEN Zoe' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 30 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        chests: state.chests.length, pendingSpawns: state.pendingSpawns.length,
        openedThisRound: state.openedThisRound,
        roundsCompleted: state.roundsCompleted,
        tokenFinder: state.tokenFinder, lastTokenFinder: state.lastTokenFinder,
        tokenSpawned: state.tokenSpawned, tokenFound: state.tokenFound,
        coinsEarned: state.coinsEarned,
        finders: Object.keys(state.finders).map(function (n) { return { name: n, wins: state.finders[n] }; }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.chests.forEach(function (c) { if (c.el.parentNode) c.el.parentNode.removeChild(c.el); });
      state.chests = [];
      state.pendingSpawns = [];
      state.viewerSpawnCount = 0;
      state.totalSpawnedThisRound = 0;
      state.tokenSpawned = false;
      state.tokenFound = false;
      state.needTokenNextSpawn = false;
      state.tokenNumber = resolveTokenNumber();
      state.openedThisRound = 0;
      state.roundsCompleted = 0;
      state.round = 1;
      state.tokenFinder = null;
      state.lastTokenFinder = null;
      state.finders = {};
      state.coinsEarned = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.likeAcc = 0;
      state.votedThisRound = {};
      state.capNoted = false;
      state.opening = false;
      state.phase = 'playing';
      state.nextOpenAt = Date.now() + SETTINGS.openIntervalMs;
      celebrateEl.classList.add('hidden');
      store.clear();
      renderHud();
    }
  });
})();
