/* Deep Sea Monster Fishing — the whole chat reels a giant sea monster up
   from the deep before the fishing line snaps. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '017-deep-sea-monster-fishing',
    startDepth: 100,           // starting depth in metres, round 1
    depthIncreasePerCatch: 25, // each catch: next dive starts this much deeper
    snapShallowerStep: 25,     // snap: next round starts one level shallower
    likePull: 0.15,            // each like = this many metres of pull (batched into a reel rate)
    likeReelSeconds: 2,        // a like batch keeps the reel turning for this long
    commentPull: 2,            // each comment = a stronger pull than a like, in metres
    commentCooldownMs: 3000,   // per-viewer comment cooldown
    shareCool: 15,             // each share reduces line heat by this much (0-100 scale)
    shareCooldownMs: 10000,    // per-viewer share cooldown
    followPull: 5,             // follow: one-off pull burst, in metres
    bombStunSeconds: 5,        // small gift: depth bomb stuns monster, pauses heat gain
    bombCool: 0,               // small gift: no line cooling (bomb only)
    mediumBombCool: 30,        // medium gift: bigger bomb + partial line cooling
    subHaul: 30,               // large gift: rescue sub hauls monster up this many metres
    subCool: 100,              // large gift: rescue sub fully cools the line
    baseHeatRate: 1.2,         // line heat gained per second (0-100 scale)
    heatPerDepth: 0.02,        // extra heat per second per metre of depth
    sinkRate: 0.4,             // monster slowly sinks back, metres per second
    sinkPerDepth: 0.002,       // extra sink per second per metre of depth
    roundEndSeconds: 8,        // catch/snap overlay length before the next round
    maxLeaderboard: 5
  };

  // ------------------------------------------------------------ state
  var state = {
    round: 1,
    depthLevel: 0,       // 0 = start depth; +1 per catch, -1 per snap (min 0)
    depth: SETTINGS.startDepth,
    heat: 0,             // 0-100; 100 = line snaps
    phase: 'fishing',    // fishing | caught | snapped
    stunUntil: 0,
    pullBoostUntil: 0,   // reel keeps turning until this time (from like batches)
    pullRate: 0,         // current reel rate in m/s (display + physics)
    pullers: {},         // name -> {viewer, total, firstAt} (firstAt = when they first reached their current total)
    totalPulls: 0,       // total metres pulled this round
    totalLikes: 0,
    totalComments: 0,
    totalGifts: 0,
    totalShares: 0,
    totalFollows: 0,
    bombs: 0,
    subs: 0,
    catches: 0,
    snaps: 0,
    lastCatchTop: null,
    lastSnapTop: null,
    roundEndsAt: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.maxLeaderboard);
  var pendingReels = new Map();
  var activeReels = [];
  var boardSignature = '';
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    if (state.phase === 'fishing' && pendingReels.size) {
      var count = 0;
      pendingReels.forEach(function (entry) {
        count += entry.count;
        var total = entry.count * SETTINGS.likePull;
        activeReels.push({ viewer: entry.viewer, remaining: total, rate: total / SETTINGS.likeReelSeconds });
      });
      feed.push({ text: TikLive.fmtNum(count) + ' likes · crew reeling!' });
    }
    pendingReels.clear();
  }, 1000);

  var roundEl = document.getElementById('ds-round');
  var topPullerEl = document.getElementById('ds-top-puller');
  var depthEl = document.getElementById('ds-depth');
  var statusEl = document.getElementById('ds-status');
  var pullEl = document.getElementById('ds-pull');
  var catchesEl = document.getElementById('ds-catches');
  var snapsEl = document.getElementById('ds-snaps');
  var monsterEl = document.getElementById('ds-monster');
  var monsterLabelEl = document.getElementById('ds-monster-label');
  var lineEl = document.getElementById('ds-line');
  var gaugeFillEl = document.getElementById('ds-gauge-fill');
  var bubblesEl = document.getElementById('ds-bubbles');
  var subEl = document.getElementById('ds-sub');
  var bombEl = document.getElementById('ds-bomb');
  var overlayEl = document.getElementById('ds-overlay');
  document.getElementById('ds-feed').appendChild(feed.root);
  document.getElementById('ds-leaderboard').appendChild(board.root);
  var heatBar = TikLive.progressBar('LINE HEAT — 100 = snap!');
  document.getElementById('ds-heat').appendChild(heatBar.root);

  function roundStartDepth() {
    return SETTINGS.startDepth + state.depthLevel * SETTINGS.depthIncreasePerCatch;
  }
  function heatRate() {
    return SETTINGS.baseHeatRate + state.depth * SETTINGS.heatPerDepth;
  }
  function sinkRate() {
    return SETTINGS.sinkRate + state.depth * SETTINGS.sinkPerDepth;
  }
  function topPuller() {
    var best = null;
    Object.keys(state.pullers).forEach(function (name) {
      var p = state.pullers[name];
      if (!best) { best = p; return; }
      if (p.total > best.total) best = p;
      // ties: earliest to reach the tied total wins
      else if (p.total === best.total && p.firstAt < best.firstAt) best = p;
    });
    return best;
  }
  function creditPull(viewer, metres) {
    if (!viewer || metres <= 0) return;
    var p = state.pullers[viewer.name];
    var now = Date.now();
    if (!p) {
      state.pullers[viewer.name] = { viewer: viewer, total: metres, firstAt: now, name: viewer.name };
    } else {
      p.total += metres;
      p.firstAt = now; // reached the new (higher) total just now
    }
    state.totalPulls += metres;
  }
  function coolLine(amount, viewer, label) {
    var before = state.heat;
    state.heat = Math.max(0, state.heat - amount);
    if (state.heat < before) {
      feed.push({ viewer: viewer, text: label + ' — line cooled ' + Math.round(before) + ' → ' + Math.round(state.heat) });
    }
  }
  function save() {
    store.save({
      round: state.round, depth: state.depth, heat: state.heat,
      catches: state.catches, snaps: state.snaps, totalPulls: state.totalPulls
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHUD() {
    roundEl.textContent = 'ROUND ' + state.round;
    var top = topPuller();
    topPullerEl.textContent = 'Top puller: ' + (top ? top.viewer.name + ' (' + Math.round(top.total) + ' m)' : '—');
    depthEl.textContent = 'Depth: ' + Math.round(state.depth) + ' m';
    heatBar.set(state.heat, 100);
    heatBar.setLabel(state.phase === 'fishing'
      ? (Date.now() < state.stunUntil ? 'LINE HEAT — monster stunned!' : 'LINE HEAT — 100 = snap!')
      : 'LINE HEAT');
    pullEl.textContent = 'Pull power: ' + state.pullRate.toFixed(1) + ' m/s';
    catchesEl.textContent = 'Catches: ' + state.catches;
    snapsEl.textContent = 'Snaps: ' + state.snaps;
    if (state.phase === 'fishing') {
      statusEl.textContent = state.depth > roundStartDepth() * 0.75 ? 'Chat, reel it in!' :
        state.depth > roundStartDepth() * 0.5 ? 'Halfway up!' :
        state.depth > 20 ? 'Almost there — keep pulling!' : 'SO CLOSE — pull!';
    }
    // monster position: depth maps to the scene (surface top, monster bottom)
    var maxD = Math.max(roundStartDepth(), state.depth);
    var frac = maxD > 0 ? state.depth / maxD : 0;
    var y = 180 + frac * 560;
    monsterEl.style.top = y + 'px';
    monsterLabelEl.style.top = (y + 150) + 'px';
    var stunned = Date.now() < state.stunUntil;
    monsterEl.classList.toggle('stunned', stunned);
    lineEl.style.setProperty('--heat', Math.min(100, state.heat) + '%');
    lineEl.classList.toggle('strained', state.heat >= 72);
    // fishing line runs from the boat down to the monster
    lineEl.style.top = '120px';
    lineEl.style.height = Math.max(60, y - 110) + 'px';
    gaugeFillEl.style.height = (100 - frac * 100) + '%';
    // puller leaderboard
    var rows = Object.keys(state.pullers).map(function (n) {
      return { name: state.pullers[n].viewer.name, photoUrl: state.pullers[n].viewer.photoUrl || '', value: Math.round(state.pullers[n].total) };
    }).sort(function (a, b) { return b.value - a.value; });
    var signature = JSON.stringify(rows.slice(0, SETTINGS.maxLeaderboard));
    if (signature !== boardSignature) {
      boardSignature = signature;
      board.render(rows);
    }
  }
  function spawnBubbles(n) {
    for (var i = 0; i < n; i++) {
      if (bubblesEl.children.length >= 24) bubblesEl.removeChild(bubblesEl.firstChild);
      var b = document.createElement('div');
      b.className = 'ds-bubble';
      b.style.left = (10 + Math.random() * 80) + '%';
      b.style.bottom = (10 + Math.random() * 40) + '%';
      b.style.width = b.style.height = (10 + Math.random() * 26) + 'px';
      bubblesEl.appendChild(b);
      setTimeout(function (el) { return function () { if (el.parentNode) el.parentNode.removeChild(el); }; }(b), 4000);
    }
  }
  function showOverlay(emoji, title, sub, top, note) {
    document.getElementById('ds-overlay-emoji').textContent = emoji;
    document.getElementById('ds-overlay-title').textContent = title;
    document.getElementById('ds-overlay-sub').textContent = sub;
    document.getElementById('ds-overlay-top').innerHTML = top;
    document.getElementById('ds-overlay-note').textContent = note;
    overlayEl.classList.remove('hidden');
  }
  function topPullerHTML() {
    var top = topPuller();
    return top
      ? '<div class="ds-ov-head">TOP PULLER</div><div class="ds-ov-row">' + TikLive.avatarHTML(top.viewer, 40) + ' ' +
        TikLive.escapeHtml(top.viewer.name) + ' — ' + Math.round(top.total) + ' m pulled</div>'
      : '<div class="ds-ov-row">No pulls this round — the chat was quiet</div>';
  }

  // ------------------------------------------------------------ round flow
  function startRound() {
    pendingReels.clear(); activeReels = [];
    state.depth = roundStartDepth();
    state.heat = 0;
    state.phase = 'fishing';
    state.stunUntil = 0;
    state.pullBoostUntil = 0;
    state.pullRate = 0;
    state.pullers = {};
    state.totalPulls = 0;
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Chat, reel it in!';
    feed.push({ viewer: null, text: '🌊 Round ' + state.round + ' — monster at ' + Math.round(state.depth) + ' m. Reel it up before the line snaps!' });
    renderHUD();
    save();
  }
  function endRoundCaught() {
    state.phase = 'caught';
    state.catches++;
    var top = topPuller();
    state.lastCatchTop = top ? top.viewer.name : null;
    showOverlay('🎉', 'CAUGHT IT!', 'The monster is on the boat! Round ' + state.round + ' complete.',
      topPullerHTML(), 'Next dive is deeper — round ' + (state.round + 1) + ' starts in ' + SETTINGS.roundEndSeconds + 's…');
    statusEl.textContent = 'CAUGHT! 🎉';
    TikLive.audio.fanfare();
    spawnBubbles(20);
    state.roundEndsAt = Date.now() + SETTINGS.roundEndSeconds * 1000;
    state.depthLevel++;
    state.round++;
    save();
  }
  function endRoundSnapped() {
    state.phase = 'snapped';
    state.snaps++;
    var top = topPuller();
    state.lastSnapTop = top ? top.viewer.name : null;
    showOverlay('💥', 'LINE SNAPPED!', 'The monster escaped into the deep…',
      topPullerHTML(), 'Next round starts one level shallower — round ' + (state.round + 1) + ' in ' + SETTINGS.roundEndSeconds + 's…');
    statusEl.textContent = 'LINE SNAPPED 💥';
    TikLive.audio.sad();
    state.roundEndsAt = Date.now() + SETTINGS.roundEndSeconds * 1000;
    state.depthLevel = Math.max(0, state.depthLevel - 1);
    state.round++;
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the crew! Everyone pulls together — like, comment, share 🎣' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (state.phase !== 'fishing') return;
    var prior = pendingReels.get(ev.viewer.name);
    pendingReels.set(ev.viewer.name, { viewer: ev.viewer, count: n + (prior ? prior.count : 0) });
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    // first like/comment of the round marks a viewer as a puller
    if (!cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      feed.push({ viewer: ev.viewer, text: ev.text + ' (pull on cooldown — 3s)' });
      return;
    }
    if (state.phase === 'fishing') {
      var pulled = Math.min(state.depth, SETTINGS.commentPull);
      state.depth -= pulled;
      creditPull(ev.viewer, pulled);
      feed.push({ viewer: ev.viewer, text: '💪 strong pull! −' + SETTINGS.commentPull + ' m' });
      TikLive.audio.pop();
      if (state.depth <= 0) endRoundCaught();
    }
    renderHUD();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    if (!cooldowns.check('share:' + ev.viewer.name, SETTINGS.shareCooldownMs)) return;
    if (state.phase === 'fishing') coolLine(SETTINGS.shareCool, ev.viewer, '🔁 share cooled the line');
    renderHUD();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (state.phase === 'fishing') {
      var pulled = Math.min(state.depth, SETTINGS.followPull);
      state.depth -= pulled;
      creditPull(ev.viewer, pulled);
      feed.push({ viewer: ev.viewer, text: 'followed — pull burst! −' + SETTINGS.followPull + ' m' });
      if (state.depth <= 0) endRoundCaught();
    }
    renderHUD();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    queue.push({
      run: function () {
        if (state.phase !== 'fishing') { feed.push({ viewer: ev.viewer, text: 'gift landed between rounds — saved for the next dive 🎁' }); return; }
        if (tier === 'small') {
          state.bombs++;
          state.stunUntil = Date.now() + SETTINGS.bombStunSeconds * 1000;
          bombEl.classList.remove('hidden');
          setTimeout(function () { bombEl.classList.add('hidden'); }, 1500);
          feed.push({ viewer: ev.viewer, text: '💣 DEPTH BOMB! Monster stunned — heat paused ' + SETTINGS.bombStunSeconds + 's' });
          TikLive.audio.thud();
        } else if (tier === 'medium') {
          state.bombs++;
          state.stunUntil = Date.now() + SETTINGS.bombStunSeconds * 1000;
          coolLine(SETTINGS.mediumBombCool, ev.viewer, '💣💣 BIGGER BOMB! Monster stunned + line cooled');
          bombEl.classList.remove('hidden');
          setTimeout(function () { bombEl.classList.add('hidden'); }, 1500);
          TikLive.audio.thud();
        } else {
          state.subs++;
          subEl.classList.remove('hidden');
          setTimeout(function () { subEl.classList.add('hidden'); }, 2000);
          var before = state.depth;
          state.depth = Math.max(0, state.depth - SETTINGS.subHaul);
          creditPull(ev.viewer, before - state.depth);
          state.heat = Math.max(0, state.heat - SETTINGS.subCool);
          feed.push({ viewer: ev.viewer, text: '🚢 RESCUE SUB! Hauled the monster up ' + Math.round(before - state.depth) + ' m and cooled the line fully!' });
          TikLive.audio.fanfare();
          spawnBubbles(12);
          if (state.depth <= 0) endRoundCaught();
        }
        renderHUD();
        save();
      }
    });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes depth and heat
    var now = Date.now();
    if (state.phase !== 'fishing') {
      if (now >= state.roundEndsAt) startRound();
      return;
    }
    var dt = 0.1;
    // line heat rises constantly, faster at greater depth — unless stunned
    if (now >= state.stunUntil) {
      state.heat = Math.min(100, state.heat + heatRate() * dt);
    }
    // reel rate from batched likes
    state.pullRate = 0;
    activeReels = activeReels.filter(function (reel) {
      if (state.depth <= 0) return false;
      var pulled = Math.min(reel.remaining, reel.rate * dt, state.depth);
      state.depth -= pulled;
      reel.remaining -= pulled;
      state.pullRate += reel.rate;
      creditPull(reel.viewer, pulled);
      return reel.remaining > .00001;
    });
    if (state.depth <= 0) { endRoundCaught(); return; }
    // empty room: the monster slowly sinks back, so the round stalls, not auto-wins
    state.depth = Math.min(roundStartDepth() * 2, state.depth + sinkRate() * dt);
    if (state.depth <= 0) { endRoundCaught(); return; }
    if (state.heat >= 100) { endRoundSnapped(); return; }
    // ambient bubbles
    if (Math.random() < 0.06) spawnBubbles(1);
    renderHUD();
  }, 100);

  // ------------------------------------------------------------ boot
  renderHUD();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'REEL!' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'Pull harder!' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 30 }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = topPuller();
      return {
        game: SETTINGS.gameId,
        round: state.round, depthLevel: state.depthLevel,
        depth: Math.round(state.depth * 10) / 10,
        heat: Math.round(state.heat * 10) / 10,
        phase: state.phase,
        heatRate: Math.round(heatRate() * 100) / 100,
        topPuller: top ? top.viewer.name : null,
        topPullerTotal: top ? Math.round(top.total * 10) / 10 : 0,
        pullers: Object.keys(state.pullers).length,
        totalPulls: Math.round(state.totalPulls * 10) / 10,
        totalLikes: state.totalLikes, totalComments: state.totalComments,
        totalGifts: state.totalGifts, totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        bombs: state.bombs, subs: state.subs,
        catches: state.catches, snaps: state.snaps,
        lastCatchTop: state.lastCatchTop, lastSnapTop: state.lastSnapTop
      };
    },
    reset: function () {
      activeReels = []; pendingReels.clear();
      state.round = 1; state.depthLevel = 0;
      state.depth = SETTINGS.startDepth; state.heat = 0;
      state.phase = 'fishing'; state.stunUntil = 0;
      state.pullBoostUntil = 0; state.pullRate = 0;
      state.pullers = {}; state.totalPulls = 0;
      state.totalLikes = 0; state.totalComments = 0; state.totalGifts = 0;
      state.totalShares = 0; state.totalFollows = 0;
      state.bombs = 0; state.subs = 0; state.catches = 0; state.snaps = 0;
      state.lastCatchTop = null; state.lastSnapTop = null;
      overlayEl.classList.add('hidden');
      store.clear();
      renderHUD();
    }
  });
})();
