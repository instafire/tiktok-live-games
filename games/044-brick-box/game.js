/* Brick Box — cooperative block-stacking. Every comment drops a block with
   the commenter's photo; fill the glass box to the TOP line (100%). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '044-brick-box',
    fillPerComment: 1,        // % fill per normal block (configurable)
    bigWord: 'BIG',           // comment word for a double-size block
    bigBlockFill: 2,          // % fill of a BIG block (2x the normal block)
    bigCooldownMs: 60000,     // BIG once per minute per viewer
    likesPerGolden: 20,       // likes per golden bonus block
    goldenBlockFill: 2,       // % fill of a golden block
    smallGiftBlocks: 3,       // small gift = 3 blocks at once
    mediumGiftBlocks: 5,      // medium gift = crane drop of 5 blocks in a row
    largeGiftBoost: 10,       // large gift = builder boost, +% fill instantly
    shareBlocks: 1,           // share = +1 block
    followBlocks: 2,          // follow = +2 blocks, gold
    maxDropsPerSec: 5,        // global drop cap; excess drops queue
    celebrationMs: 20000,     // celebration before auto-reset (real stream: 20s)
    wobbleEnabled: false,     // wobble hazard: OFF by default
    wobbleTopplePercent: 5,   // fill lost when a wobble topples the top of the pile
    ambientIntervalMs: 15000, // ambient NPC block interval when the room is idle
    ambientWhenIdleMs: 15000, // no human event for this long = idle room
    maxLiveBlocks: 60,        // simulated falling blocks cap; the settled pile
                              // below is frozen as static bands, not simulated
    boxInnerHeightPx: 860,    // must match #bb-box height in style.css
    topLineYPx: 70,           // TOP line offset from the top of the box
    leaderboardRows: 5
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'building',        // 'building' | 'celebrating'
    fill: 0,                  // 0-100
    blocks: 0,                // blocks settled this box
    boxNumber: 1,
    boxesCompleted: 0,
    contributors: {},         // name -> {viewer, blocks, gold}
    contribOrder: [],
    bands: [],                // settled pile bands, bottom-up: {color, owner}
    celebrationStartedAt: 0,
    celebrationEndsAt: 0,
    coCompleters: [],
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    likeAcc: 0,
    lastLiker: null,
    lastHumanAt: Date.now(),
    lastAmbientAt: 0,
    lastWobbleBand: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var bigCooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeAcc += batch;
    while (state.likeAcc >= SETTINGS.likesPerGolden) {
      state.likeAcc -= SETTINGS.likesPerGolden;
      dropBlock({ viewer: state.lastLiker || TikLive.viewerFrom('Likes'), gold: true, fill: SETTINGS.goldenBlockFill, source: 'golden like block' });
    }
  });

  var falling = [];           // live falling blocks {spec, x, y, vy, rot, vr, el, w, h}
  var pendingDrops = [];      // queued block specs waiting on the 5/sec cap
  var dropsThisSecond = 0;
  var dropWindowStart = Date.now();
  var lastThunkAt = 0;
  var npcIdx = 0;
  var npcNames = ['Bobo', 'Pip', 'Momo', 'Ziggy'];

  var boxEl = document.getElementById('bb-box');
  var pileEl = document.getElementById('bb-pile');
  var fallingEl = document.getElementById('bb-falling');
  var heroEl = document.getElementById('bb-hero');
  var fxEl = document.getElementById('bb-fx');
  var celebrateEl = document.getElementById('bb-celebrate');
  document.getElementById('bb-feed').appendChild(feed.root);
  document.getElementById('bb-top').appendChild(board.root);

  var PILE_MAX_H = SETTINGS.boxInnerHeightPx - SETTINGS.topLineYPx; // 950
  var BAND_H = Math.floor(PILE_MAX_H / 20); // one band per 5% fill

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function markHuman() { state.lastHumanAt = Date.now(); }
  function creditContributor(viewer, gold) {
    var name = viewer.name;
    if (!state.contributors[name]) {
      state.contributors[name] = { viewer: viewer, blocks: 0, gold: 0 };
      state.contribOrder.push(name);
    }
    state.contributors[name].blocks++;
    if (gold) state.contributors[name].gold++;
  }
  function pileHeightPx() { return (state.fill / 100) * PILE_MAX_H; }
  function pileTopY() { return SETTINGS.boxInnerHeightPx - pileHeightPx(); }

  function renderPile() {
    // Static bands: one per 5% of fill, bottom-up, coloured by the dropper.
    var html = '';
    for (var i = 0; i < state.bands.length; i++) {
      var b = state.bands[i];
      html += '<div class="bb-band" style="height:' + BAND_H + 'px;background:' + b.color +
        '"><span>' + TikLive.escapeHtml((b.owner || '?').charAt(0).toUpperCase()) + '</span></div>';
    }
    pileEl.innerHTML = html;
    pileEl.style.height = (state.bands.length * BAND_H) + 'px';
  }
  function renderHud() {
    document.getElementById('bb-boxnum').textContent = '#' + state.boxNumber;
    document.getElementById('bb-blocks').textContent = String(state.blocks);
    document.getElementById('bb-completed').textContent = String(state.boxesCompleted);
    document.getElementById('bb-fill-num').textContent = Math.round(state.fill) + '%';
    document.getElementById('bb-fill-fill').style.width = Math.round(state.fill) + '%';
    var rows = state.contribOrder
      .map(function (n) { return state.contributors[n]; })
      .sort(function (a, b) { return b.blocks - a.blocks; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (c) { return { name: c.viewer.name, photoUrl: c.viewer.photoUrl || '', value: c.blocks, color: c.viewer.color }; });
    board.render(rows);
  }
  function heroTap() {
    heroEl.classList.remove('tap');
    void heroEl.offsetWidth;
    heroEl.classList.add('tap');
    setTimeout(function () { heroEl.classList.remove('tap'); }, 450);
  }
  function heroCheer() {
    heroEl.classList.add('cheer');
    setTimeout(function () { heroEl.classList.remove('cheer'); }, 2500);
  }
  function confetti(n) {
    var colors = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'bb-confetti';
          s.style.left = (5 + Math.random() * 90) + '%';
          s.style.background = colors[i % colors.length];
          s.style.animationDelay = (Math.random() * 0.4) + 's';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 3200);
        }, i * 40);
      })(i);
    }
  }
  function save() {
    store.save({
      fill: Math.round(state.fill), boxNumber: state.boxNumber,
      boxesCompleted: state.boxesCompleted, blocks: state.blocks,
      contributors: state.contribOrder.slice(0, 20).map(function (n) {
        return { name: n, blocks: state.contributors[n].blocks };
      })
    });
  }
  function restore() {
    var saved = store.load(60 * 60 * 1000);
    if (!saved) return;
    state.fill = Math.max(0, Math.min(100, Number(saved.fill) || 0));
    state.boxNumber = Number(saved.boxNumber) || 1;
    state.boxesCompleted = Number(saved.boxesCompleted) || 0;
    state.blocks = Number(saved.blocks) || 0;
    (saved.contributors || []).forEach(function (c) {
      var v = TikLive.viewerFrom(c.name);
      state.contributors[c.name] = { viewer: v, blocks: c.blocks || 0, gold: 0 };
      state.contribOrder.push(c.name);
    });
    // Rebuild pile bands from the restored fill (band owners unknown after a
    // reload, so bands render in a neutral toy-block palette).
    var palette = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'];
    var bandCount = Math.floor(state.fill / 5);
    for (var i = 0; i < bandCount; i++) {
      state.bands.push({ color: palette[i % palette.length], owner: '?' });
    }
  }

  // ------------------------------------------------------------ drops
  function dropBlock(spec) {
    // Global cap: 5 drops/sec; excess queue in arrival order.
    var now = Date.now();
    if (now - dropWindowStart >= 1000) { dropWindowStart = now; dropsThisSecond = 0; }
    if (dropsThisSecond >= SETTINGS.maxDropsPerSec || falling.length >= SETTINGS.maxLiveBlocks) {
      pendingDrops.push(spec);
      return;
    }
    dropsThisSecond++;
    spawnFalling(spec);
  }
  function spawnFalling(spec) {
    var big = !!spec.big;
    var w = big ? 150 : 104;
    var h = big ? 96 : 68;
    var maxX = boxEl.clientWidth - w - 8;
    var el = document.createElement('div');
    el.className = 'bb-block' + (spec.gold ? ' gold' : '') + (big ? ' big' : '');
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.innerHTML = '<span class="bb-block-av">' + TikLive.avatarHTML(spec.viewer, big ? 44 : 36) + '</span>' +
      '<span class="bb-block-name">' + TikLive.escapeHtml(spec.viewer.name) + '</span>';
    fallingEl.appendChild(el);
    falling.push({
      spec: spec, el: el, w: w, h: h,
      x: 8 + Math.random() * Math.max(1, maxX),
      y: -h - 10, vy: 1.05 + Math.random() * 0.4,
      rot: (Math.random() - 0.5) * 40, vr: (Math.random() - 0.5) * 0.12
    });
    TikLive.audio.pop();
  }
  function settleBlock(f) {
    if (f.el.parentNode) f.el.parentNode.removeChild(f.el);
    state.blocks++;
    creditContributor(f.spec.viewer, f.spec.gold);
    heroTap();
    var now = Date.now();
    if (now - lastThunkAt >= 200) { lastThunkAt = now; TikLive.audio.thud(); }
    applyFill(f.spec.fill, f.spec.viewer);
    renderHud(); save();
  }
  function applyFill(n, viewer) {
    if (state.phase === 'celebrating') {
      // A block already in flight when the box completed: credit a co-completer.
      if (Date.now() - state.celebrationStartedAt < 1000 && state.coCompleters.indexOf(viewer.name) === -1) {
        state.coCompleters.push(viewer.name);
        document.getElementById('bb-celebrate-sub').textContent =
          'Completed by ' + state.coCompleters.join(' + ') + ' — box #' + state.boxNumber + ' filled to the TOP line!';
      }
      return;
    }
    var before = state.fill;
    state.fill = Math.min(100, state.fill + n);
    // Add a pile band each time fill crosses a 5% boundary.
    var bandsBefore = Math.floor(before / 5);
    var bandsAfter = Math.floor(state.fill / 5);
    for (var i = bandsBefore; i < bandsAfter; i++) {
      state.bands.push({ color: viewer.color || TikLive.colorFor(viewer.name), owner: viewer.name });
    }
    renderPile();
    // Rising chime as the pile nears the TOP line.
    if (before < 90 && state.fill >= 90) TikLive.audio.beep(1047, 200);
    // Wobble hazard (off by default): crossing a 25% line shakes the pile and
    // the top 5% can topple off.
    if (SETTINGS.wobbleEnabled) {
      var band25 = Math.floor(state.fill / 25);
      if (band25 > state.lastWobbleBand) {
        state.lastWobbleBand = band25;
        state.fill = Math.max(0, state.fill - SETTINGS.wobbleTopplePercent);
        var dropBands = Math.floor(SETTINGS.wobbleTopplePercent / 5);
        state.bands.splice(Math.max(0, state.bands.length - dropBands), dropBands);
        boxEl.classList.remove('wobble');
        void boxEl.offsetWidth;
        boxEl.classList.add('wobble');
        feed.push({ viewer: null, text: '😬 WOBBLE! The pile shakes and the top ' + SETTINGS.wobbleTopplePercent + '% topples off!' });
        renderPile();
      }
    }
    if (state.fill >= 100) celebrate(viewer);
  }
  function celebrate(viewer) {
    state.phase = 'celebrating';
    state.fill = 100;
    state.boxesCompleted++;
    state.coCompleters = [viewer.name];
    state.celebrationStartedAt = Date.now();
    state.celebrationEndsAt = state.celebrationStartedAt + SETTINGS.celebrationMs;
    pendingDrops = [];
    document.getElementById('bb-celebrate-sub').textContent =
      'Completed by ' + viewer.name + ' — box #' + state.boxNumber + ' filled to the TOP line!';
    celebrateEl.classList.remove('hidden');
    document.getElementById('bb-status').textContent = '🎉 BOX #' + state.boxNumber + ' COMPLETE! New box in a moment…';
    confetti(48);
    heroCheer();
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎉 BOX #' + state.boxNumber + ' COMPLETE! ' + viewer.name + ' placed the final block!' });
    renderPile(); renderHud(); save();
  }
  function resetBox() {
    state.phase = 'building';
    state.fill = 0;
    state.blocks = 0;
    state.boxNumber++;
    state.bands = [];
    state.coCompleters = [];
    state.lastWobbleBand = 0;
    celebrateEl.classList.add('hidden');
    document.getElementById('bb-status').textContent = '💬 Box #' + state.boxNumber + ' — comment anything to drop a block!';
    renderPile(); renderHud(); save();
  }
  function builderBoost(viewer, pct) {
    // Large gift: the hero builds % of the box instantly, fast-forward style.
    heroEl.classList.add('build');
    setTimeout(function () { heroEl.classList.remove('build'); }, 1200);
    applyFill(pct, viewer);
    feed.push({ viewer: viewer, text: '🎁 BUILDER BOOST! The hero builds +' + pct + '% instantly! 🔨' });
    TikLive.audio.chaChing();
    renderHud(); save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    if (!ev.text || !ev.text.trim()) return; // empty comments are ignored
    state.totalComments++;
    markHuman();
    var viewer = viewerObj(ev);
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (SETTINGS.bigWord && words.indexOf(SETTINGS.bigWord) !== -1) {
      if (bigCooldowns.check('big:' + viewer.name, SETTINGS.bigCooldownMs)) {
        dropBlock({ viewer: viewer, big: true, fill: SETTINGS.bigBlockFill, source: 'BIG' });
        feed.push({ viewer: viewer, text: '💬 BIG block! Double-size, +' + SETTINGS.bigBlockFill + '%!' });
      } else {
        dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'comment' });
        feed.push({ viewer: viewer, text: '💬 BIG is on cooldown (1/min) — normal block dropped.' });
      }
    } else {
      dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'comment' });
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.lastLiker = viewerObj(ev);
    markHuman();
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    markHuman();
    var viewer = viewerObj(ev);
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          for (var i = 0; i < SETTINGS.smallGiftBlocks; i++) {
            dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'small gift' });
          }
          feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.smallGiftBlocks + ' blocks!' });
        } else if (ev.tier === 'medium') {
          // Crane drop: 5 blocks in a neat row, staggered.
          for (var j = 0; j < SETTINGS.mediumGiftBlocks; j++) {
            (function (j) {
              setTimeout(function () {
                dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'crane' });
              }, j * 120);
            })(j);
          }
          feed.push({ viewer: viewer, text: '🎁 CRANE DROP! ' + SETTINGS.mediumGiftBlocks + ' blocks in a row! 🏗️' });
        } else {
          builderBoost(viewer, SETTINGS.largeGiftBoost);
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    markHuman();
    var viewer = viewerObj(ev);
    for (var i = 0; i < SETTINGS.shareBlocks; i++) {
      dropBlock({ viewer: viewer, fill: SETTINGS.fillPerComment, source: 'share' });
    }
    feed.push({ viewer: viewer, text: '🔁 shared the LIVE! +' + SETTINGS.shareBlocks + ' block!' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    markHuman();
    var viewer = viewerObj(ev);
    for (var i = 0; i < SETTINGS.followBlocks; i++) {
      dropBlock({ viewer: viewer, gold: true, fill: SETTINGS.fillPerComment, source: 'follow' });
    }
    feed.push({ viewer: viewer, text: '➕ followed! +' + SETTINGS.followBlocks + ' GOLD blocks! ⭐' });
    save();
  });
  TikLive.on('join', function (ev) {
    // Join drops no block (only comments drop blocks, per the source).
    feed.push({ viewer: ev.viewer, text: 'joined the build site! 👋 (comment to drop a block)' });
  });

  // ------------------------------------------------------------ loops
  // Falling-block physics (fixed visual step via rAF).
  var lastFrameAt = 0;
  function frame(now) {
    if (!lastFrameAt) lastFrameAt = now;
    var dt = Math.min(50, now - lastFrameAt);
    lastFrameAt = now;
    if (TikLive.isConnected() && state.phase !== 'celebrating') {
      for (var i = falling.length - 1; i >= 0; i--) {
        var f = falling[i];
        f.y += f.vy * dt;
        f.rot += f.vr * dt;
        if (f.y + f.h >= pileTopY()) {
          falling.splice(i, 1);
          settleBlock(f);
        } else {
          f.el.style.transform = 'translate(' + f.x + 'px,' + f.y + 'px) rotate(' + f.rot + 'deg)';
        }
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Queue drain, ambient NPC blocks, celebration reset.
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze physics, queue holds
    var now = Date.now();
    // Drain the drop queue under the 5/sec cap.
    if (now - dropWindowStart >= 1000) { dropWindowStart = now; dropsThisSecond = 0; }
    while (pendingDrops.length && dropsThisSecond < SETTINGS.maxDropsPerSec && falling.length < SETTINGS.maxLiveBlocks) {
      dropsThisSecond++;
      spawnFalling(pendingDrops.shift());
    }
    // Ambient mode: one NPC block per interval while the room is idle.
    if (state.phase === 'building' && now - state.lastHumanAt >= SETTINGS.ambientWhenIdleMs &&
        now - state.lastAmbientAt >= SETTINGS.ambientIntervalMs) {
      state.lastAmbientAt = now;
      var npc = TikLive.viewerFrom(npcNames[npcIdx % npcNames.length] + ' 🤖');
      npcIdx++;
      dropBlock({ viewer: npc, fill: SETTINGS.fillPerComment, source: 'ambient' });
      feed.push({ viewer: null, text: '🤖 ' + npc.name + ' drops a block while the room is quiet…' });
    }
    // Celebration auto-reset.
    if (state.phase === 'celebrating' && now >= state.celebrationEndsAt) resetBox();
    renderHud();
  }, 200);

  // ------------------------------------------------------------ boot
  restore();
  renderPile(); renderHud();
  document.getElementById('bb-status').textContent =
    state.fill > 0 ? '💬 Box #' + state.boxNumber + ' resumed at ' + Math.round(state.fill) + '% — comment anything to drop a block!'
    : '💬 Comment anything to drop a block — fill the box to the TOP line!';

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'first block!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BIG' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 20 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'stack it up!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 40 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, fill: Math.round(state.fill),
        blocks: state.blocks, boxNumber: state.boxNumber,
        boxesCompleted: state.boxesCompleted,
        coCompleters: state.coCompleters.slice(),
        contributors: state.contribOrder.slice(0, SETTINGS.leaderboardRows).map(function (n) {
          return { name: n, blocks: state.contributors[n].blocks, gold: state.contributors[n].gold };
        }),
        falling: falling.length, queued: pendingDrops.length,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      falling.forEach(function (f) { if (f.el.parentNode) f.el.parentNode.removeChild(f.el); });
      falling = [];
      pendingDrops = [];
      state.phase = 'building';
      state.fill = 0;
      state.blocks = 0;
      state.boxNumber = 1;
      state.boxesCompleted = 0;
      state.contributors = {};
      state.contribOrder = [];
      state.bands = [];
      state.coCompleters = [];
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.likeAcc = 0;
      state.lastWobbleBand = 0;
      celebrateEl.classList.add('hidden');
      store.clear();
      renderPile(); renderHud();
    }
  });
})();
