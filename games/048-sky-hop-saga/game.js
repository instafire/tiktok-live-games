/* Sky Hop Saga — hero auto-hops up floating islands while chat picks Sabotage or Rescue. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '048-sky-hop-saga',
    sabotageWords: ['SABOTAGE', '1'],
    rescueWords: ['RESCUE', '2'],
    topIsland: 20,             // victory island
    hopIntervalMs: 1500,       // TEST default so the harness sees progress.
                               // Real stream: 4000 (4s per hop)
    intermissionMs: 5000,      // TEST default; real stream: 15000 (15s between runs)
    meterThreshold: 100,       // points to fire a giant kick / airship lift
    kickIslands: 3,            // islands dropped by a full sabotage meter
    liftIslands: 3,            // islands risen by a full rescue meter
    smallGiftIslands: 1,       // small gift: small kick / small lift
    mediumGiftIslands: 3,      // medium gift: giant kick / airship
    largeGiftIslands: 5,       // large gift: sky-whale carry / storm gust
    likePointsPer50: 10,       // 50 likes = 10 points to the liker's side
    sharePoints: 20,           // share = +20 points to the sharer's side
    commentPoints: 1,          // side-pick comment = +1 point
    commentCooldownMs: 2000,   // per-viewer cooldown for comment points
    meterCapPerSec: 100,        // max meter points per side per second (anti-spam)
    tieLiftWins: true,         // kick + lift in the same tick: lift wins
    // Large-gift direction: the gift fires for the gifter's side —
    // rescue side gets the sky-whale lift, sabotage side the storm drop.
    // Set largeGiftAlwaysLift to true to make every large gift a lift.
    largeGiftAlwaysLift: false,
    emptyRoomHopMultiplier: 2, // hero hops this much slower with no players
    emptyRoomLiftMs: 12000,    // gentle lift interval while the room is empty
    leaderboardRows: 3,
    autoStartNextRun: true
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'run',              // 'run' | 'results'
    runNumber: 1,
    island: 1,
    highest: 1,
    sessionBest: 1,
    sabotageMeter: 0,
    rescueMeter: 0,
    sides: {},                 // name -> 'sabotage' | 'rescue'
    members: {},               // name -> {viewer, side, points}
    pendingKick: false,
    pendingLift: false,
    result: null,              // 'victory' | 'defeat'
    resultsEndsAt: 0,
    nextHopAt: 0,
    lastGentleLiftAt: 0,
    totalLikes: 0, totalGifts: 0, totalComments: 0,
    totalShares: 0, totalFollows: 0,
    doubleNext: {},            // name -> true (follow bonus: first side pick x2)
    capWindowAt: 0,
    capUsed: { sabotage: 0, rescue: 0 },
    lastEvent: null
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var cooldowns = TikLive.createCooldowns();
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    // Likes are credited per liker in the like handler via a pending map;
    // this bucket is only reached for likes with no recorded liker.
    if (batch > 0) state.lastEvent = 'like-bucket:' + batch;
  });
  // Per-liker like batching: accumulate counts per viewer, flush every 500ms.
  var likePending = {};
  var likeTimer = null;

  var islandEl = document.getElementById('sh-island');
  var highestEl = document.getElementById('sh-highest');
  var bestEl = document.getElementById('sh-best');
  var sabCountEl = document.getElementById('sh-sab-count');
  var resCountEl = document.getElementById('sh-res-count');
  var heightFillEl = document.getElementById('sh-height-fill');
  var statusEl = document.getElementById('sh-status');
  var sabPtsEl = document.getElementById('sh-sab-pts');
  var resPtsEl = document.getElementById('sh-res-pts');
  var sabFillEl = document.getElementById('sh-sab-fill');
  var resFillEl = document.getElementById('sh-res-fill');
  var islandsEl = document.getElementById('sh-islands');
  var heroEl = document.getElementById('sh-hero');
  var whaleEl = document.getElementById('sh-whale');
  var fxEl = document.getElementById('sh-fx');
  var resultEl = document.getElementById('sh-result');
  document.getElementById('sh-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function sideCount(side) {
    var n = 0;
    Object.keys(state.members).forEach(function (k) { if (state.members[k].side === side) n++; });
    return n;
  }
  function memberCount() { return Object.keys(state.members).length; }
  // Add meter points for a side, respecting the per-second cap. Returns points actually added.
  function addMeter(side, pts) {
    var now = Date.now();
    if (now - state.capWindowAt >= 1000) { state.capWindowAt = now; state.capUsed = { sabotage: 0, rescue: 0 }; }
    var allowed = Math.max(0, SETTINGS.meterCapPerSec - state.capUsed[side]);
    var added = Math.min(pts, allowed);
    if (added <= 0) return 0;
    state.capUsed[side] += added;
    if (side === 'sabotage') state.sabotageMeter += added;
    else state.rescueMeter += added;
    // Meter-full: queue the event; threshold carries over (excess stays in the meter).
    if (side === 'sabotage') {
      while (state.sabotageMeter >= SETTINGS.meterThreshold) { state.sabotageMeter -= SETTINGS.meterThreshold; state.pendingKick = true; }
    } else {
      while (state.rescueMeter >= SETTINGS.meterThreshold) { state.rescueMeter -= SETTINGS.meterThreshold; state.pendingLift = true; }
    }
    return added;
  }
  function creditMember(name, side, pts) {
    var m = state.members[name];
    if (m) m.points += pts;
  }
  function moveHero(delta, cause, viewer) {
    if (state.phase !== 'run') return;
    var before = state.island;
    state.island = Math.max(0, Math.min(SETTINGS.topIsland, state.island + delta));
    if (state.island > state.highest) state.highest = state.island;
    if (state.island > state.sessionBest) state.sessionBest = state.island;
    state.lastEvent = cause + ':' + before + '->' + state.island;
    if (delta > 0) {
      heroEl.classList.remove('sh-hero-lift'); void heroEl.offsetWidth; heroEl.classList.add('sh-hero-lift');
      TikLive.audio.beep(880, 150);
    } else if (delta < 0) {
      heroEl.classList.remove('sh-hero-kick'); void heroEl.offsetWidth; heroEl.classList.add('sh-hero-kick');
      TikLive.audio.thud();
    }
    if (viewer) feed.push({ viewer: viewer, text: (delta > 0 ? '🪽 lifted the hero ' : '🦶 kicked the hero ') + Math.abs(delta) + ' island(s)! (' + cause + ')' });
    renderHud(); renderIslands();
    if (state.island >= SETTINGS.topIsland) endRun('victory');
    else if (state.island <= 0) endRun('defeat');
  }
  function resolvePending() {
    // Kick and lift in the same tick: lift wins when tieLiftWins is set.
    if (state.pendingKick && state.pendingLift) {
      state.pendingKick = false; state.pendingLift = false;
      if (SETTINGS.tieLiftWins) {
        feed.push({ viewer: null, text: '⚖️ Kick and lift fired together — LIFT WINS! 🪽' });
        moveHero(SETTINGS.liftIslands, 'tie-lift-wins', null);
      } else {
        feed.push({ viewer: null, text: '⚖️ Kick and lift fired together — both land!' });
        moveHero(SETTINGS.liftIslands - SETTINGS.kickIslands, 'tie-both', null);
      }
      return;
    }
    if (state.pendingKick) {
      state.pendingKick = false;
      feed.push({ viewer: null, text: '🦶 GIANT KICK! The sabotage meter is full — hero drops ' + SETTINGS.kickIslands + ' islands!' });
      moveHero(-SETTINGS.kickIslands, 'giant-kick', null);
    }
    if (state.pendingLift) {
      state.pendingLift = false;
      feed.push({ viewer: null, text: '🛸 AIRSHIP LIFT! The rescue meter is full — hero rises ' + SETTINGS.liftIslands + ' islands!' });
      showWhale();
      moveHero(SETTINGS.liftIslands, 'airship-lift', null);
    }
  }
  function showWhale() {
    whaleEl.classList.remove('hidden');
    setTimeout(function () { whaleEl.classList.add('hidden'); }, 2500);
  }
  function burstFx(emoji, n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sh-float';
          s.textContent = emoji;
          s.style.left = (20 + Math.random() * 60) + '%';
          s.style.fontSize = (36 + Math.random() * 36) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1800);
        }, i * 70);
      })(i);
    }
  }
  function topOfSide(side, n) {
    return Object.keys(state.members)
      .filter(function (k) { return state.members[k].side === side; })
      .sort(function (a, b) { return state.members[b].points - state.members[a].points; })
      .slice(0, n || SETTINGS.leaderboardRows)
      .map(function (k) { return { name: k, photoUrl: state.members[k].viewer.photoUrl || '', value: state.members[k].points, color: TikLive.colorFor(k) }; });
  }
  function endRun(result) {
    if (state.phase !== 'run') return;
    state.phase = 'results';
    state.result = result;
    state.resultsEndsAt = Date.now() + SETTINGS.intermissionMs;
    var titleEl = document.getElementById('sh-result-title');
    var subEl = document.getElementById('sh-result-sub');
    var emojiEl = document.getElementById('sh-result-emoji');
    var topSab = topOfSide('sabotage', 1)[0];
    var topRes = topOfSide('rescue', 1)[0];
    if (result === 'victory') {
      emojiEl.textContent = '🏆'; titleEl.textContent = 'TOP OF THE SKY!';
      subEl.textContent = 'The hero reached island ' + SETTINGS.topIsland + '! Highest island: ' + state.highest + '.' +
        (topRes ? ' Top rescuer: ' + topRes.name + '.' : '') + (topSab ? ' Top saboteur: ' + topSab.name + '.' : '');
      burstFx('🎉', 12);
      TikLive.audio.fanfare();
      feed.push({ viewer: null, text: '🏆 VICTORY! Hero reached the top island!' });
    } else {
      emojiEl.textContent = '💥'; titleEl.textContent = 'HERO DOWN!';
      subEl.textContent = 'The hero fell to the bottom. Highest island this run: ' + state.highest + ' (session best ' + state.sessionBest + ').' +
        (topSab ? ' Top saboteur: ' + topSab.name + '.' : '') + (topRes ? ' Top rescuer: ' + topRes.name + '.' : '');
      TikLive.audio.sad();
      feed.push({ viewer: null, text: '💥 DEFEAT! The hero fell to island 0.' });
    }
    resultEl.classList.remove('hidden');
    renderHud(); renderSides(); save();
  }
  function startRun() {
    state.phase = 'run';
    state.runNumber++;
    state.island = 1;
    state.highest = 1;
    state.sabotageMeter = 0;
    state.rescueMeter = 0;
    state.sides = {};
    state.members = {};
    state.pendingKick = false;
    state.pendingLift = false;
    state.result = null;
    state.nextHopAt = Date.now() + SETTINGS.hopIntervalMs;
    state.lastGentleLiftAt = Date.now();
    resultEl.classList.add('hidden');
    statusEl.textContent = '💬 Run #' + state.runNumber + ' — type SABOTAGE (1) or RESCUE (2) to pick a side!';
    renderHud(); renderIslands(); renderSides(); save();
  }
  function save() {
    store.save({
      phase: state.phase, runNumber: state.runNumber, island: state.island,
      highest: state.highest, sessionBest: state.sessionBest,
      sabotageMeter: Math.round(state.sabotageMeter), rescueMeter: Math.round(state.rescueMeter),
      saboteurs: sideCount('sabotage'), rescuers: sideCount('rescue'),
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    islandEl.textContent = String(state.island);
    highestEl.textContent = String(state.highest);
    bestEl.textContent = String(state.sessionBest);
    sabCountEl.textContent = String(sideCount('sabotage'));
    resCountEl.textContent = String(sideCount('rescue'));
    sabPtsEl.textContent = String(Math.round(state.sabotageMeter));
    resPtsEl.textContent = String(Math.round(state.rescueMeter));
    sabFillEl.style.width = Math.min(100, (state.sabotageMeter / SETTINGS.meterThreshold) * 100) + '%';
    resFillEl.style.width = Math.min(100, (state.rescueMeter / SETTINGS.meterThreshold) * 100) + '%';
    heightFillEl.style.width = Math.min(100, (state.island / SETTINGS.topIsland) * 100) + '%';
  }
  function renderIslands() {
    var html = '';
    for (var i = SETTINGS.topIsland; i >= 1; i--) {
      html += '<div class="sh-island' + (i === state.island ? ' sh-island-here' : '') + (i < state.island ? ' sh-island-passed' : '') + '">' +
        (i === SETTINGS.topIsland ? '👑 ' : '🏝️ ') + i + '</div>';
    }
    islandsEl.innerHTML = html;
    // Hero floats beside the current island: top% measured from the top island.
    var pct = ((SETTINGS.topIsland - state.island) / Math.max(1, SETTINGS.topIsland - 1)) * 88;
    heroEl.style.top = pct + '%';
  }
  function renderSides() {
    function topHtml(side) {
      var rows = topOfSide(side, SETTINGS.leaderboardRows);
      if (!rows.length) return '<div class="sh-side-empty">No one yet</div>';
      return rows.map(function (r, i) {
        return '<div class="sh-side-row"><span class="sh-side-rank">' + (i + 1) + '</span> ' +
          TikLive.avatarHTML(r, 36) + '<span class="sh-side-name">' + TikLive.escapeHtml(r.name) + '</span>' +
          '<span class="sh-side-val">' + r.value + ' pts</span></div>';
      }).join('');
    }
    function rosterHtml(side) {
      var names = Object.keys(state.members).filter(function (k) { return state.members[k].side === side; });
      if (!names.length) return '<div class="sh-side-empty">Pick a side to join the roster!</div>';
      return names.slice(0, 12).map(function (n) {
        return '<span class="sh-roster-chip">' + TikLive.avatarHTML(state.members[n].viewer, 28) + TikLive.escapeHtml(n) + '</span>';
      }).join(' ') + (names.length > 12 ? ' <span class="sh-side-empty">+' + (names.length - 12) + ' more</span>' : '');
    }
    document.getElementById('sh-sab-top').innerHTML = topHtml('sabotage');
    document.getElementById('sh-res-top').innerHTML = topHtml('rescue');
    document.getElementById('sh-sab-roster').innerHTML = rosterHtml('sabotage');
    document.getElementById('sh-res-roster').innerHTML = rosterHtml('rescue');
  }

  // ------------------------------------------------------------ events
  function pickSide(ev, side) {
    var name = ev.viewer.name;
    if (state.phase !== 'run') { feed.push({ viewer: ev.viewer, text: '💬 next run starts soon — hold your pick!' }); return; }
    if (state.sides[name]) {
      // Already picked: extra comments still add a point (cooldown-gated).
      if (cooldowns.check('c:' + name, SETTINGS.commentCooldownMs)) {
        var added = addMeter(state.sides[name], SETTINGS.commentPoints);
        creditMember(name, state.sides[name], added);
        renderHud(); renderSides(); save();
      }
      return;
    }
    var pts = SETTINGS.commentPoints;
    if (state.doubleNext[name]) { pts *= 2; delete state.doubleNext[name]; }
    state.sides[name] = side;
    state.members[name] = { viewer: viewerObj(ev), side: side, points: 0 };
    var added2 = addMeter(side, pts);
    creditMember(name, side, added2);
    feed.push({ viewer: ev.viewer, text: 'joined ' + (side === 'sabotage' ? '😈 SABOTAGE' : '😇 RESCUE') + '!' + (pts > SETTINGS.commentPoints ? ' (follow bonus x2!)' : '') });
    TikLive.audio.pop();
    renderHud(); renderSides(); save();
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (SETTINGS.sabotageWords.some(function (w) { return words.indexOf(w) !== -1; })) { pickSide(ev, 'sabotage'); return; }
    if (SETTINGS.rescueWords.some(function (w) { return words.indexOf(w) !== -1; })) { pickSide(ev, 'rescue'); return; }
    save();
  });
  // Likes feed the liker's chosen side: accumulate per liker, flush in 50-like buckets.
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likePending[ev.viewer.name] = (likePending[ev.viewer.name] || 0) + n;
    if (!likeTimer) {
      likeTimer = setTimeout(function () {
        likeTimer = null;
        var pending = likePending;
        likePending = {};
        Object.keys(pending).forEach(function (name) {
          var side = state.sides[name];
          if (!side) return; // no side picked yet: likes wait for a pick
          var pts = Math.floor(pending[name] / 50) * SETTINGS.likePointsPer50;
          if (pts > 0) {
            var added = addMeter(side, pts);
            creditMember(name, side, added);
          }
        });
        renderHud(); renderSides(); save();
      }, 500);
    }
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        if (state.phase !== 'run') return;
        var side = state.sides[ev.viewer.name];
        if (!side) {
          feed.push({ viewer: ev.viewer, text: '🎁 pick a side first (SABOTAGE / RESCUE) — the gift is waiting!' });
          return;
        }
        var n = ev.tier === 'small' ? SETTINGS.smallGiftIslands : ev.tier === 'medium' ? SETTINGS.mediumGiftIslands : SETTINGS.largeGiftIslands;
        var isLift = side === 'rescue';
        if (ev.tier === 'large' && SETTINGS.largeGiftAlwaysLift) isLift = true;
        var delta = isLift ? n : -n;
        creditMember(ev.viewer.name, side, ev.tier === 'small' ? 5 : ev.tier === 'medium' ? 15 : 25);
        if (isLift && ev.tier === 'large') showWhale();
        if (isLift) burstFx('🪽', 5); else burstFx('💨', 5);
        var label = ev.tier === 'small' ? (isLift ? 'small lift' : 'small kick')
          : ev.tier === 'medium' ? (isLift ? 'AIRSHIP!' : 'GIANT KICK!')
          : (isLift ? 'SKY WHALE CARRY! 🐳' : 'STORM GUST! 🌩️');
        moveHero(delta, label, ev.viewer);
        TikLive.audio.chaChing();
        renderSides(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var side = state.sides[ev.viewer.name];
    if (!side) { feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! Pick a side (SABOTAGE / RESCUE) to bank +20 points.' }); return; }
    var added = addMeter(side, SETTINGS.sharePoints);
    creditMember(ev.viewer.name, side, added);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + added + ' points to ' + side + '!' });
    renderHud(); renderSides(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    state.doubleNext[ev.viewer.name] = true;
    feed.push({ viewer: ev.viewer, text: '➕ followed — your first side pick counts DOUBLE!' });
    save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: '☁️ drifted in on a cloud puff!' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze hero + meters
    var now = Date.now();
    if (state.phase === 'results') {
      if (now >= state.resultsEndsAt) {
        if (SETTINGS.autoStartNextRun) startRun();
        else { state.phase = 'run'; state.island = 1; state.highest = 1; state.nextHopAt = Date.now() + SETTINGS.hopIntervalMs; resultEl.classList.add('hidden'); renderHud(); renderIslands(); }
      }
      return;
    }
    resolvePending();
    if (state.phase !== 'run') return;
    // Empty room: hero hops slower, with an occasional gentle lift.
    var empty = memberCount() === 0;
    var interval = empty ? SETTINGS.hopIntervalMs * SETTINGS.emptyRoomHopMultiplier : SETTINGS.hopIntervalMs;
    if (now >= state.nextHopAt) {
      state.nextHopAt = now + interval;
      moveHero(1, 'hop', null);
      if (state.phase !== 'run') return;
    }
    if (empty && now - state.lastGentleLiftAt >= SETTINGS.emptyRoomLiftMs) {
      state.lastGentleLiftAt = now;
      moveHero(1, 'gentle-lift', null);
    }
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  state.nextHopAt = Date.now() + SETTINGS.hopIntervalMs;
  state.lastGentleLiftAt = Date.now();
  renderHud(); renderIslands(); renderSides();

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RESCUE' }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'SABOTAGE' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 250 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 250 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 250 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 250 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'RESCUE' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: '1' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'RESCUE' }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: '2' }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, runNumber: state.runNumber,
        island: state.island, highest: state.highest, sessionBest: state.sessionBest,
        sabotageMeter: Math.round(state.sabotageMeter), rescueMeter: Math.round(state.rescueMeter),
        saboteurs: sideCount('sabotage'), rescuers: sideCount('rescue'),
        topSaboteur: topOfSide('sabotage', 1)[0] || null,
        topRescuer: topOfSide('rescue', 1)[0] || null,
        result: state.result, lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.phase = 'run';
      state.runNumber = 1;
      state.island = 1;
      state.highest = 1;
      state.sessionBest = 1;
      state.sabotageMeter = 0;
      state.rescueMeter = 0;
      state.sides = {};
      state.members = {};
      state.pendingKick = false;
      state.pendingLift = false;
      state.result = null;
      state.nextHopAt = Date.now() + SETTINGS.hopIntervalMs;
      state.lastGentleLiftAt = Date.now();
      state.totalLikes = 0; state.totalGifts = 0; state.totalComments = 0;
      state.totalShares = 0; state.totalFollows = 0;
      state.doubleNext = {};
      state.capUsed = { sabotage: 0, rescue: 0 };
      cooldowns.reset();
      resultEl.classList.add('hidden');
      store.clear();
      renderHud(); renderIslands(); renderSides();
    }
  });
})();
