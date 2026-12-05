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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never changes mechanics.
  var cv = document.getElementById('sh-canvas');
  var cx = cv.getContext('2d');
  var W = cv.width, H = cv.height;
  var art = { disp: 1, prevIsland: 1, prevPhase: 'run', parts: [], floats: [], hop: 0, mood: 'idle', moodUntil: 0,
    ship: -1, whale: -1, storm: -1, impKick: 0, angelWave: 0, last: performance.now(), seed: 11 };
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
  function circ(x, y, r, c) { cx.fillStyle = c; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill(); }
  function ell(x, y, rx, ry, c) { cx.fillStyle = c; cx.beginPath(); cx.ellipse(x, y, rx, ry, 0, 0, 7); cx.fill(); }
  function poly(pts, c) { cx.fillStyle = c; cx.beginPath(); cx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) cx.lineTo(pts[i][0], pts[i][1]); cx.closePath(); cx.fill(); }
  function line(x1, y1, x2, y2, c, w) { cx.strokeStyle = c; cx.lineWidth = w || 4; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.stroke(); }
  function txt(s, x, y, size, c, align, weight) { cx.fillStyle = c; cx.font = (weight || 900) + ' ' + size + 'px system-ui,sans-serif'; cx.textAlign = align || 'center'; cx.textBaseline = 'middle'; cx.fillText(s, x, y); }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function mix(c1, c2, u) { return 'rgb(' + c1.map(function (v, i) { return Math.round(lerp(v, c2[i], u)); }).join(',') + ')'; }
  var SKINS = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffdbac'];
  var HAIRS = ['#3b2314', '#111827', '#b45309', '#dc2626', '#7c3aed', '#0e7490', '#db2777'];
  var OUTFITS = ['#ef4444', '#3b82f6', '#22c55e', '#a855f7', '#f59e0b', '#ec4899'];

  function burst(x, y, n, cols, spd, shape) {
    for (var i = 0; i < n; i++) { var a = Math.random() * 6.28, v = (0.3 + Math.random() * 0.7) * spd;
      art.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.4, life: 1, decay: 0.01 + Math.random() * 0.014,
        c: cols[(Math.random() * cols.length) | 0], s: 6 + Math.random() * 8, g: shape === 'heart' ? -0.03 : 0.07, shape: shape || 'dot', rot: Math.random() * 6 }); }
  }
  function islandX(i) { return 520 + Math.sin(i * 1.65) * 148; }
  function islandY(i) { return 575 - (i - art.disp) * 152; }

  function cloud(x, y, s, c) {
    ell(x, y, 62 * s, 25 * s, c); ell(x - 42 * s, y + 8 * s, 42 * s, 19 * s, c); ell(x + 44 * s, y + 8 * s, 46 * s, 20 * s, c); ell(x + 4 * s, y - 14 * s, 40 * s, 22 * s, c);
  }
  function island(i, t) {
    var x = islandX(i), y = islandY(i), h = hash('isle' + i), wdt = 300 + (h % 5) * 22;
    var here = i === state.island, passed = i < state.island, top = i === SETTINGS.topIsland;
    var bob = Math.sin(t * 0.0016 + i * 1.3) * 6; y += bob;
    cx.save(); if (passed) cx.globalAlpha = 0.62;
    ell(x, y + 128, wdt * 0.34, 15, 'rgba(12,74,110,.20)'); // soft shadow below
    // rocky underside
    var rock = cx.createLinearGradient(0, y, 0, y + 150); rock.addColorStop(0, '#a16207'); rock.addColorStop(0.4, '#92400e'); rock.addColorStop(1, '#5b3a1e');
    cx.fillStyle = rock; cx.beginPath();
    cx.moveTo(x - wdt / 2, y); cx.quadraticCurveTo(x - wdt * 0.30, y + 92, x - 14, y + 148);
    cx.quadraticCurveTo(x, y + 162, x + 16, y + 146); cx.quadraticCurveTo(x + wdt * 0.32, y + 90, x + wdt / 2, y);
    cx.closePath(); cx.fill();
    cx.strokeStyle = 'rgba(60,35,10,.45)'; cx.lineWidth = 3;
    [34, 66, 96].forEach(function (o, k) { cx.beginPath(); cx.moveTo(x - wdt / 2 + o * (k + 1) * 0.9, y + o); cx.quadraticCurveTo(x, y + o + 20, x + wdt / 2 - o * (k + 1) * 0.9, y + o); cx.stroke(); });
    // crystals in the rock
    [[-0.24, 58, '#38bdf8'], [0.2, 76, '#f472b6'], [0.02, 108, '#a78bfa']].forEach(function (cr) {
      var cxx = x + cr[0] * wdt, cyy = y + cr[1];
      poly([[cxx, cyy - 20], [cxx + 10, cyy], [cxx, cyy + 20], [cxx - 10, cyy]], cr[2]);
      poly([[cxx, cyy - 20], [cxx + 10, cyy], [cxx, cyy]], 'rgba(255,255,255,.55)'); });
    // grass top
    var gr = cx.createLinearGradient(0, y - 34, 0, y + 14);
    gr.addColorStop(0, here ? '#fde047' : '#86efac'); gr.addColorStop(0.55, here ? '#facc15' : '#4ade80'); gr.addColorStop(1, here ? '#d97706' : '#16a34a');
    cx.fillStyle = gr; cx.beginPath(); cx.ellipse(x, y - 8, wdt / 2, 34, 0, 0, 7); cx.fill();
    ell(x - wdt * 0.16, y - 20, wdt * 0.26, 15, 'rgba(255,255,255,.35)');
    // grass tufts + flowers (seeded per island)
    for (var gi = 0; gi < 9; gi++) { var gx = x - wdt * 0.36 + ((h >> (gi % 12)) % Math.max(40, Math.floor(wdt * 0.72))), gy = y - 14 + ((h >> (gi % 7)) % 16);
      line(gx, gy, gx - 4, gy - 13, '#15803d', 3.4); line(gx, gy, gx + 4, gy - 15, '#16a34a', 3.4);
      if (gi % 3 === 0) { circ(gx + 8, gy - 8, 5.5, ['#f472b6', '#facc15', '#fff', '#fb923c'][gi % 4]); circ(gx + 8, gy - 8, 2.2, '#fff7ed'); } }
    // tree / palm / mushroom by island
    var tx = x - wdt * 0.34, ty = y - 22, kind = h % 3;
    if (top) { // crown arch + flag
      cx.strokeStyle = '#f59e0b'; cx.lineWidth = 13; cx.beginPath(); cx.arc(x, y - 26, 104, Math.PI, 0); cx.stroke();
      cx.strokeStyle = '#fde68a'; cx.lineWidth = 5; cx.beginPath(); cx.arc(x, y - 26, 104, Math.PI, 0); cx.stroke();
      for (var ai = 0; ai <= 6; ai++) { var aa = Math.PI + ai * Math.PI / 6; circ(x + Math.cos(aa) * 104, y - 26 + Math.sin(aa) * 104, 9, ai % 2 ? '#f472b6' : '#38bdf8'); }
      poly([[x - 34, y - 168], [x - 34, y - 128], [x - 12, y - 146], [x + 10, y - 128], [x + 34, y - 168], [x + 34, y - 122], [x - 34, y - 122]], '#facc15');
      circ(x - 34, y - 172, 8, '#f59e0b'); circ(x, y - 152, 8, '#f59e0b'); circ(x + 34, y - 172, 8, '#f59e0b');
      txt('TOP!', x, y - 196, 30, '#b45309');
    } else if (kind === 0) { // round tree
      line(tx, ty, tx + 4, ty - 52, '#78350f', 13);
      circ(tx, ty - 82, 42, '#16a34a'); circ(tx - 34, ty - 58, 30, '#22c55e'); circ(tx + 36, ty - 58, 31, '#15803d'); circ(tx - 12, ty - 96, 17, 'rgba(255,255,255,.28)');
      [[-22, -76], [14, -92], [30, -54], [-38, -50]].forEach(function (f) { circ(tx + f[0], ty + f[1], 7, '#ef4444'); circ(tx + f[0] - 2, ty + f[1] - 2, 2.4, '#fecaca'); });
    } else if (kind === 1) { // palm
      cx.strokeStyle = '#92400e'; cx.lineWidth = 12; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(tx, ty); cx.quadraticCurveTo(tx + 14, ty - 54, tx + 34, ty - 88); cx.stroke();
      for (var pi = 0; pi < 6; pi++) { var pa = -2.7 + pi * 0.55 + Math.sin(t * 0.003 + i) * 0.05;
        cx.strokeStyle = pi % 2 ? '#16a34a' : '#22c55e'; cx.lineWidth = 8; cx.beginPath();
        cx.moveTo(tx + 34, ty - 88); cx.quadraticCurveTo(tx + 34 + Math.cos(pa) * 44, ty - 88 + Math.sin(pa) * 40 - 12, tx + 34 + Math.cos(pa) * 72, ty - 88 + Math.sin(pa) * 58 + 14); cx.stroke(); }
      circ(tx + 28, ty - 80, 9, '#78350f'); circ(tx + 42, ty - 78, 8, '#92400e');
    } else { // mushroom house
      rr(tx - 27, ty - 48, 54, 48, 9); cx.fillStyle = '#fef3c7'; cx.fill();
      cx.fillStyle = '#dc2626'; cx.beginPath(); cx.arc(tx, ty - 46, 44, Math.PI, 0); cx.fill();
      circ(tx - 18, ty - 66, 8, '#fff'); circ(tx + 14, ty - 78, 6, '#fff'); circ(tx + 26, ty - 56, 5, '#fff');
      rr(tx - 11, ty - 34, 22, 34, 10); cx.fillStyle = '#92400e'; cx.fill(); circ(tx + 6, ty - 17, 3, '#facc15');
      circ(tx + 20, ty - 30, 7, '#fbbf24');
    }
    // waterfall on some islands
    if (h % 4 === 1 && !top) { var wx = x + wdt * 0.36;
      var wfall = cx.createLinearGradient(0, y, 0, y + 190); wfall.addColorStop(0, 'rgba(125,211,252,.85)'); wfall.addColorStop(1, 'rgba(125,211,252,0)');
      cx.fillStyle = wfall; cx.fillRect(wx - 11, y - 6, 22, 196);
      cx.fillStyle = 'rgba(255,255,255,.75)';
      for (var wi = 0; wi < 4; wi++) { var wy = y + ((t * 0.22 + wi * 52) % 180); cx.fillRect(wx - 7 + (wi % 2) * 8, wy, 4, 22); }
      cloud(wx, y + 196, 0.55, 'rgba(255,255,255,.8)'); }
    if (i === 1) { rr(x + wdt * 0.24, y - 74, 104, 40, 10); cx.fillStyle = '#92400e'; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = '#fde68a'; cx.stroke();
      txt('START', x + wdt * 0.24 + 52, y - 53, 25, '#fde68a'); line(x + wdt * 0.24 + 52, y - 34, x + wdt * 0.24 + 52, y - 14, '#78350f', 8); }
    // number badge
    var bx = x + wdt * 0.30, by = y + 30;
    circ(bx, by, here ? 34 : 28, here ? '#db2777' : 'rgba(12,74,110,.88)');
    cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.beginPath(); cx.arc(bx, by, here ? 34 : 28, 0, 7); cx.stroke();
    txt(String(i), bx, by + 1, here ? 36 : 30, '#fff');
    if (here) { // golden pulse ring
      var pr = 1 + Math.sin(t * 0.008) * 0.05;
      cx.strokeStyle = 'rgba(250,204,21,.85)'; cx.lineWidth = 6; cx.beginPath(); cx.ellipse(x, y - 8, wdt / 2 * pr + 12, 44 * pr, 0, 0, 7); cx.stroke();
      for (var spi = 0; spi < 6; spi++) { var sa = t * 0.002 + spi * 1.047, sxp = x + Math.cos(sa) * (wdt / 2 + 6), syp = y - 26 + Math.sin(sa) * 30;
        txt('✦', sxp, syp, 26, '#facc15'); } }
    cx.restore();
    return { x: x, y: y };
  }

  // ---- hero: big anime kid, feet at (x,y)
  function hero(x, y, t) {
    var mood = performance.now() < art.moodUntil ? art.mood : (state.island <= 2 && state.phase === 'run' ? 'scared' : 'idle');
    var air = art.hop > 0 ? Math.sin(Math.min(1, art.hop) * Math.PI) : 0;
    var squash = art.hop > 0 && art.hop < 0.18 ? 0.86 : 1 + air * 0.05;
    var bob = mood === 'idle' ? Math.abs(Math.sin(t * 0.007)) * 7 : 0;
    y = y - bob - air * 66;
    ell(x, y + bob + air * 66 + 8, 62 - air * 18, 13, 'rgba(12,74,110,.30)');
    cx.save(); cx.translate(x, y); cx.scale(2 - squash > 1.14 ? 1.08 : 1, squash);
    if (mood === 'dizzy') cx.rotate(Math.sin(t * 0.03) * 0.22);
    // scarf flowing behind
    var sw = Math.sin(t * 0.01) * 12;
    poly([[-16, -168], [-104, -142 + sw], [-88, -112 + sw], [-18, -132]], '#f59e0b');
    poly([[-16, -160], [-82, -138 + sw], [-18, -140]], 'rgba(255,255,255,.25)');
    // legs + shoes
    var kick = mood === 'dizzy' ? Math.sin(t * 0.04) * 22 : air > 0.1 ? 16 : Math.sin(t * 0.007) * 6;
    line(-17, -72, -24 - kick * 0.4, -14, '#1e3a5f', 24); line(17, -72, 24 + kick * 0.4, -14 - (air > 0.1 ? 14 : 0), '#24466e', 24);
    ell(-28 - kick * 0.4, -9, 24, 12, '#dc2626'); ell(28 + kick * 0.4, -9 - (air > 0.1 ? 14 : 0), 24, 12, '#dc2626');
    ell(-28 - kick * 0.4, -14, 24, 7, '#fff'); ell(28 + kick * 0.4, -14 - (air > 0.1 ? 14 : 0), 24, 7, '#fff');
    // jacket body
    poly([[-44, -66], [44, -66], [36, -152], [-36, -152]], '#0ea5e9');
    poly([[-36, -152], [36, -152], [22, -104], [-22, -104]], 'rgba(255,255,255,.22)');
    poly([[-13, -152], [13, -152], [9, -96], [-9, -96]], '#fef3c7'); // shirt
    txt('★', 0, -122, 30, '#f59e0b');
    cx.fillStyle = '#0369a1'; cx.fillRect(-44, -78, 88, 13); circ(0, -71, 8, '#facc15');
    // arms by mood
    var skin = '#ffd9b3';
    if (mood === 'happy') { line(-36, -140, -74, -196 + Math.sin(t * 0.02) * 8, skin, 20); line(36, -140, 74, -196 - Math.sin(t * 0.02) * 8, skin, 20);
      circ(-76, -200 + Math.sin(t * 0.02) * 8, 14, skin); circ(76, -200 - Math.sin(t * 0.02) * 8, 14, skin); }
    else if (mood === 'dizzy' || mood === 'scared') { line(-36, -140, -80, -104 + Math.sin(t * 0.03) * 14, skin, 20); line(36, -140, 80, -104 - Math.sin(t * 0.03) * 14, skin, 20);
      circ(-82, -102 + Math.sin(t * 0.03) * 14, 14, skin); circ(82, -102 - Math.sin(t * 0.03) * 14, 14, skin); }
    else { var swing = Math.sin(t * 0.007) * 10; line(-36, -140, -62, -88 + swing, skin, 20); line(36, -140, 62, -88 - swing, skin, 20);
      circ(-63, -84 + swing, 14, skin); circ(63, -84 - swing, 14, skin); }
    // head
    circ(0, -196, 52, skin);
    ell(-52, -192, 11, 15, skin); ell(52, -192, 11, 15, skin);
    ell(-34, -172, 13, 8, 'rgba(244,114,182,.55)'); ell(34, -172, 13, 8, 'rgba(244,114,182,.55)');
    var blink = (t % 3600) < 130 && mood === 'idle';
    if (mood === 'dizzy') { txt('✕', -20, -198, 30, '#292524'); txt('✕', 20, -198, 30, '#292524');
      ell(0, -166, 11, 13, '#7f1d1d');
      for (var di = 0; di < 3; di++) { var da = t * 0.008 + di * 2.1; txt('★', Math.cos(da) * 58, -252 + Math.sin(da) * 13, 26, '#facc15'); } }
    else if (mood === 'happy' || blink) {
      cx.strokeStyle = '#292524'; cx.lineWidth = 6; cx.lineCap = 'round';
      cx.beginPath(); cx.arc(-20, -196, 11, 3.4, 6.0); cx.stroke(); cx.beginPath(); cx.arc(20, -196, 11, 3.4, 6.0); cx.stroke();
      ell(0, -168, 15, 12, '#7f1d1d'); ell(0, -161, 10, 6, '#fda4af'); }
    else if (mood === 'scared') { circ(-20, -198, 10, '#fff'); circ(20, -198, 10, '#fff'); circ(-20, -196, 5, '#1c1917'); circ(20, -196, 5, '#1c1917');
      ell(0, -166, 9, 11, '#7f1d1d');
      line(-32, -222, -9, -214, '#3b2314', 6); line(32, -222, 9, -214, '#3b2314', 6); }
    else { ell(-20, -198, 10, 14, '#1c1917'); ell(20, -198, 10, 14, '#1c1917');
      circ(-16, -204, 4, '#fff'); circ(24, -204, 4, '#fff'); circ(-23, -190, 2.4, '#7dd3fc'); circ(17, -190, 2.4, '#7dd3fc');
      cx.strokeStyle = '#9a3412'; cx.lineWidth = 5; cx.beginPath(); cx.arc(0, -176, 15, 0.35, 2.8); cx.stroke();
      line(-32, -220, -9, -223, '#3b2314', 6); line(32, -220, 9, -223, '#3b2314', 6); }
    ell(0, -182, 5, 7, 'rgba(194,120,60,.5)'); // nose
    // spiky hair
    cx.fillStyle = '#3b2314'; cx.beginPath();
    cx.moveTo(-54, -206);
    [[-58, -252], [-34, -232], [-30, -272], [-8, -240], [4, -280], [18, -240], [40, -266], [42, -230], [58, -246], [54, -204], [34, -222], [12, -210], [-12, -224], [-34, -210]].forEach(function (p) { cx.lineTo(p[0], p[1]); });
    cx.closePath(); cx.fill();
    cx.fillStyle = 'rgba(255,200,140,.35)'; cx.beginPath(); cx.moveTo(-30, -262); cx.lineTo(-8, -240); cx.lineTo(4, -270); cx.lineTo(2, -236); cx.lineTo(-18, -248); cx.closePath(); cx.fill();
    // headband
    cx.fillStyle = '#db2777'; cx.fillRect(-54, -226, 108, 17);
    circ(0, -217, 13, '#facc15'); txt('☁', 0, -216, 17, '#92400e');
    var tw = Math.sin(t * 0.012) * 9;
    poly([[52, -222], [96, -206 + tw], [54, -200]], '#db2777');
    cx.restore();
  }

  function imp(x, y, t) {
    var bob = Math.sin(t * 0.006) * 8; y += bob;
    cloud(x, y + 16, 1.15, 'rgba(76,29,79,.92)'); cloud(x, y + 8, 1.0, 'rgba(107,33,110,.95)');
    // tail
    cx.strokeStyle = '#7e22ce'; cx.lineWidth = 8; cx.lineCap = 'round'; cx.beginPath();
    cx.moveTo(x - 34, y - 44); cx.quadraticCurveTo(x - 86, y - 30 + Math.sin(t * 0.01) * 10, x - 78, y - 84); cx.stroke();
    poly([[x - 78, y - 104], [x - 92, y - 76], [x - 64, y - 76]], '#dc2626');
    // body
    poly([[x - 36, y - 8], [x + 36, y - 8], [x + 28, y - 88], [x - 28, y - 88]], '#7e22ce');
    poly([[x - 28, y - 88], [x + 28, y - 88], [x, y - 44]], '#dc2626');
    txt('😈', x, y - 62, 30, '#fff');
    // kick leg
    var kk = art.impKick > 0 ? Math.sin((1 - art.impKick) * Math.PI) : 0;
    line(x + 18, y - 16, x + 44 + kk * 62, y - 8 - kk * 44, '#581c87', 17);
    ell(x + 50 + kk * 66, y - 6 - kk * 48, 17, 10, '#292524');
    line(x - 18, y - 16, x - 28, y - 2, '#581c87', 17); ell(x - 30, y, 16, 9, '#292524');
    // arms + pitchfork
    line(x - 28, y - 76, x - 62, y - 116 + Math.sin(t * 0.008) * 7, '#c084fc', 15);
    line(x - 62, y - 196, x - 62, y - 60, '#92400e', 7);
    line(x - 62, y - 196, x - 62, y - 228, '#d4d4d8', 6); line(x - 78, y - 196, x - 78, y - 222, '#d4d4d8', 6); line(x - 46, y - 196, x - 46, y - 222, '#d4d4d8', 6);
    line(x - 78, y - 196, x - 46, y - 196, '#d4d4d8', 6);
    line(x + 28, y - 76, x + 60, y - 48 + Math.sin(t * 0.009) * 8, '#c084fc', 15); circ(x + 62, y - 46 + Math.sin(t * 0.009) * 8, 11, '#c084fc');
    // head
    circ(x, y - 122, 40, '#c084fc');
    ell(x - 40, y - 118, 9, 13, '#c084fc'); ell(x + 40, y - 118, 9, 13, '#c084fc');
    poly([[x - 34, y - 148], [x - 52, y - 196], [x - 12, y - 162]], '#facc15'); // horns
    poly([[x + 34, y - 148], [x + 52, y - 196], [x + 12, y - 162]], '#facc15');
    cx.fillStyle = '#581c87'; cx.beginPath(); cx.arc(x, y - 140, 40, Math.PI * 1.05, Math.PI * 1.95); cx.lineTo(x, y - 128); cx.fill(); // hair cap
    var grin = art.impKick > 0;
    line(x - 26, y - 140, x - 8, y - 132, '#292524', 6); line(x + 26, y - 140, x + 8, y - 132, '#292524', 6); // sly brows
    ell(x - 16, y - 122, 8, 11, '#fff'); ell(x + 16, y - 122, 8, 11, '#fff');
    circ(x - 13, y - 120, 4.4, '#dc2626'); circ(x + 19, y - 120, 4.4, '#dc2626');
    cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(x, y - 104, grin ? 20 : 16, 0.15, Math.PI - 0.15); cx.closePath(); cx.fill();
    poly([[x - 12, y - 102], [x - 5, y - 102], [x - 8, y - 88]], '#fff'); poly([[x + 6, y - 102], [x + 13, y - 102], [x + 10, y - 88]], '#fff');
    cx.strokeStyle = '#7f1d1d'; cx.lineWidth = 3.4; cx.beginPath(); cx.arc(x, y - 104, grin ? 20 : 16, 0.15, Math.PI - 0.15); cx.stroke();
    ell(x - 28, y - 106, 9, 6, 'rgba(244,114,182,.6)'); ell(x + 28, y - 106, 9, 6, 'rgba(244,114,182,.6)');
  }
  function angel(x, y, t) {
    var bob = Math.sin(t * 0.006 + 2) * 8; y += bob;
    cloud(x, y + 16, 1.15, 'rgba(255,255,255,.95)'); cloud(x, y + 8, 1.0, '#fff');
    // wings flapping
    var flap = Math.sin(t * 0.014) * 16;
    [-1, 1].forEach(function (sd) {
      cx.fillStyle = 'rgba(255,255,255,.96)';
      cx.beginPath(); cx.moveTo(x + sd * 24, y - 92);
      cx.quadraticCurveTo(x + sd * 104, y - 168 - flap, x + sd * 118, y - 92 - flap * 0.4);
      cx.quadraticCurveTo(x + sd * 88, y - 96, x + sd * 96, y - 58);
      cx.quadraticCurveTo(x + sd * 60, y - 66, x + sd * 58, y - 38);
      cx.quadraticCurveTo(x + sd * 34, y - 52, x + sd * 24, y - 60);
      cx.closePath(); cx.fill();
      cx.strokeStyle = 'rgba(125,211,252,.8)'; cx.lineWidth = 3.4; cx.stroke(); });
    // robe
    poly([[x - 42, y - 4], [x + 42, y - 4], [x + 26, y - 96], [x - 26, y - 96]], '#eff6ff');
    poly([[x - 26, y - 96], [x + 26, y - 96], [x + 12, y - 40], [x - 12, y - 40]], '#bfdbfe');
    cx.fillStyle = '#facc15'; cx.fillRect(x - 30, y - 62, 60, 10); circ(x, y - 57, 8, '#f59e0b');
    txt('♥', x, y - 82, 24, '#ec4899');
    // arms + wand
    var wave = art.angelWave > 0 ? Math.sin(t * 0.03) * 18 : Math.sin(t * 0.008) * 6;
    line(x + 26, y - 84, x + 62, y - 128 + wave, '#ffd9b3', 15);
    line(x + 62, y - 128 + wave, x + 88, y - 176 + wave, '#f59e0b', 6);
    txt('★', x + 92, y - 186 + wave, 40, '#facc15');
    if (Math.random() < 0.4) art.parts.push({ x: x + 92 + (Math.random() - 0.5) * 30, y: y - 186 + wave, vx: (Math.random() - 0.5), vy: 0.6 + Math.random(), life: 1, decay: 0.02, c: '#fde68a', s: 6, g: 0.01, shape: 'star', rot: 0 });
    line(x - 26, y - 84, x - 56, y - 50 - wave * 0.4, '#ffd9b3', 15); circ(x - 58, y - 48 - wave * 0.4, 11, '#ffd9b3');
    // head + halo
    circ(x, y - 128, 39, '#ffd9b3');
    ell(x - 26, y - 112, 10, 6.4, 'rgba(244,114,182,.6)'); ell(x + 26, y - 112, 10, 6.4, 'rgba(244,114,182,.6)');
    var blink = (t % 3400) < 120;
    if (blink || art.angelWave > 0) { cx.strokeStyle = '#292524'; cx.lineWidth = 4.6; cx.lineCap = 'round';
      cx.beginPath(); cx.arc(x - 15, y - 130, 8.4, 3.4, 6.0); cx.stroke(); cx.beginPath(); cx.arc(x + 15, y - 130, 8.4, 3.4, 6.0); cx.stroke(); }
    else { ell(x - 15, y - 130, 7.6, 10.6, '#1c1917'); ell(x + 15, y - 130, 7.6, 10.6, '#1c1917');
      circ(x - 12, y - 134, 2.8, '#fff'); circ(x + 18, y - 134, 2.8, '#fff'); }
    cx.strokeStyle = '#9a3412'; cx.lineWidth = 4.4; cx.beginPath(); cx.arc(x, y - 116, 12, 0.35, 2.8); cx.stroke();
    // golden hair
    cx.fillStyle = '#fbbf24'; cx.beginPath(); cx.arc(x, y - 132, 41, Math.PI * 1.02, Math.PI * 1.98);
    cx.quadraticCurveTo(x + 30, y - 148, x + 14, y - 138); cx.quadraticCurveTo(x, y - 150, x - 14, y - 138);
    cx.quadraticCurveTo(x - 30, y - 148, x - 41, y - 132); cx.fill();
    ell(x - 40, y - 104, 10, 26, '#fbbf24'); ell(x + 40, y - 104, 10, 26, '#fbbf24'); // side locks
    circ(x - 30, y - 158, 13, '#fbbf24'); circ(x + 30, y - 158, 13, '#fbbf24');
    cx.strokeStyle = '#facc15'; cx.lineWidth = 7; cx.beginPath(); cx.ellipse(x, y - 182 + Math.sin(t * 0.008) * 4, 30, 10, 0, 0, 7); cx.stroke();
    ell(x, y - 182 + Math.sin(t * 0.008) * 4, 44, 17, 'rgba(250,204,21,.18)');
  }
  function mini(x, y, name, side, t) {
    var h = hash(name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var bob = Math.abs(Math.sin(t * 0.008 + h)) * 6; y -= bob;
    cloud(x, y + 6, 0.52, side === 'sabotage' ? 'rgba(88,28,135,.9)' : 'rgba(255,255,255,.95)');
    poly([[x - 19, y], [x + 19, y], [x + 14, y - 38], [x - 14, y - 38]], side === 'sabotage' ? '#dc2626' : '#3b82f6');
    circ(x, y - 56, 21, skin);
    cx.fillStyle = hair; cx.beginPath(); cx.arc(x, y - 62, 21, Math.PI, 0); cx.fill(); cx.fillRect(x - 21, y - 64, 42, 7);
    if (side === 'sabotage') { poly([[x - 16, y - 74], [x - 24, y - 96], [x - 6, y - 80]], '#facc15'); poly([[x + 16, y - 74], [x + 24, y - 96], [x + 6, y - 80]], '#facc15'); }
    else { cx.strokeStyle = '#facc15'; cx.lineWidth = 4; cx.beginPath(); cx.ellipse(x, y - 86, 15, 5.4, 0, 0, 7); cx.stroke(); }
    circ(x - 7, y - 56, 3, '#1c1917'); circ(x + 7, y - 56, 3, '#1c1917');
    cx.strokeStyle = '#9a3412'; cx.lineWidth = 2.8; cx.beginPath(); cx.arc(x, y - 48, 6.4, 0.35, 2.8); cx.stroke();
    ell(x - 13, y - 48, 5, 3.4, 'rgba(244,114,182,.6)'); ell(x + 13, y - 48, 5, 3.4, 'rgba(244,114,182,.6)');
    txt(name.charAt(0).toUpperCase(), x, y - 18, 19, '#fff');
  }
  function meter(x, pts, side) {
    var isSab = side === 'sabotage';
    rr(x - 27, 128, 54, 430, 27); cx.fillStyle = 'rgba(255,255,255,.55)'; cx.fill();
    cx.lineWidth = 4; cx.strokeStyle = 'rgba(255,255,255,.95)'; cx.stroke();
    var u = Math.min(1, pts / SETTINGS.meterThreshold), fh = 414 * u;
    if (fh > 8) { var g = cx.createLinearGradient(0, 550 - fh, 0, 550);
      g.addColorStop(0, isSab ? '#f87171' : '#60a5fa'); g.addColorStop(1, isSab ? '#b91c1c' : '#1d4ed8');
      rr(x - 19, 550 - fh, 38, fh, 19); cx.fillStyle = g; cx.fill();
      ell(x, 550 - fh + 4, 15, 7, 'rgba(255,255,255,.65)'); }
    for (var i = 1; i < 4; i++) line(x - 27, 128 + i * 107.5, x + 27, 128 + i * 107.5, 'rgba(12,74,110,.35)', 3);
    circ(x, 92, 34, isSab ? '#7e22ce' : '#2563eb'); cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.beginPath(); cx.arc(x, 92, 34, 0, 7); cx.stroke();
    txt(isSab ? '😈' : '😇', x, 94, 36, '#fff');
    rr(x - 62, 578, 124, 40, 20); cx.fillStyle = isSab ? 'rgba(127,29,29,.92)' : 'rgba(30,64,175,.92)'; cx.fill();
    txt((isSab ? 'KICK ' : 'LIFT ') + Math.round(pts), x, 599, 24, '#fff');
  }
  function airship(x, y, t) {
    ell(x, y, 148, 62, '#f472b6'); ell(x, y - 16, 120, 44, 'rgba(255,255,255,.35)');
    [-84, -28, 28, 84].forEach(function (o, i) { cx.strokeStyle = i % 2 ? 'rgba(255,255,255,.65)' : 'rgba(219,39,119,.55)'; cx.lineWidth = 13;
      cx.beginPath(); cx.ellipse(x + o * 0.82, y, Math.max(12, 62 - Math.abs(o) * 0.42), 60, 0, 0, 7); cx.stroke(); });
    poly([[x - 148, y], [x - 196, y - 52], [x - 188, y + 6], [x - 196, y + 52]], '#db2777'); // fins
    txt('RESCUE', x, y + 2, 34, '#fff');
    line(x - 58, y + 48, x - 44, y + 92, '#92400e', 5); line(x + 58, y + 48, x + 44, y + 92, '#92400e', 5);
    rr(x - 72, y + 90, 144, 54, 16); cx.fillStyle = '#92400e'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#5b3a1e'; cx.stroke();
    [-42, 0, 42].forEach(function (o) { circ(x + o, y + 112, 15, '#bae6fd'); cx.lineWidth = 3.4; cx.strokeStyle = '#5b3a1e'; cx.beginPath(); cx.arc(x + o, y + 112, 15, 0, 7); cx.stroke(); });
    var pr = Math.sin(t * 0.09) * 30; line(x + 84, y + 116 - pr, x + 84, y + 116 + pr, '#44403c', 7); circ(x + 84, y + 116, 7, '#292524');
    circ(x - 96, y - 34, 9, '#facc15');
  }
  function whale(x, y, t) {
    var sw = Math.sin(t * 0.006) * 10;
    cx.save(); cx.translate(x, y); cx.rotate(Math.sin(t * 0.004) * 0.05);
    ell(0, 0, 168, 72, '#38bdf8'); ell(0, 26, 150, 46, '#e0f2fe');
    cx.strokeStyle = 'rgba(3,105,161,.4)'; cx.lineWidth = 3.4;
    [-70, -24, 24, 70].forEach(function (o) { cx.beginPath(); cx.ellipse(o, 30, 26, 34, 0, 0.2, Math.PI - 0.2); cx.stroke(); });
    poly([[-158, -8], [-228, -62 + sw], [-214, 2], [-228, 58 - sw]], '#0284c7'); // tail
    poly([[24, 52], [66, 104 + sw * 0.5], [92, 44]], '#0284c7'); // fin
    circ(104, -22, 13, '#fff'); circ(108, -22, 7, '#1c1917'); circ(111, -26, 2.6, '#fff');
    ell(132, 8, 17, 10, 'rgba(244,114,182,.65)');
    cx.strokeStyle = '#0369a1'; cx.lineWidth = 5; cx.beginPath(); cx.arc(122, 6, 30, 0.3, 1.7); cx.stroke();
    // water spout hearts
    for (var i = 0; i < 5; i++) { var u = ((t * 0.0011 + i * 0.2) % 1);
      txt('♥', 62 + Math.sin(u * 9 + i) * 26, -72 - u * 86, 20 + u * 14, 'rgba(56,189,248,' + (1 - u) + ')'); }
    cx.restore();
  }
  function stormCloud(x, y, t) {
    ell(x, y, 128, 54, '#475569'); ell(x - 76, y + 14, 76, 40, '#334155'); ell(x + 78, y + 14, 80, 42, '#3f4c63'); ell(x, y - 34, 84, 44, '#64748b');
    circ(x - 34, y - 8, 11, '#fff'); circ(x + 34, y - 8, 11, '#fff'); circ(x - 30, y - 6, 5.4, '#1c1917'); circ(x + 30, y - 6, 5.4, '#1c1917');
    line(x - 50, y - 30, x - 18, y - 20, '#1e293b', 7); line(x + 50, y - 30, x + 18, y - 20, '#1e293b', 7);
    cx.strokeStyle = '#1e293b'; cx.lineWidth = 6; cx.beginPath(); cx.arc(x, y + 34, 24, Math.PI * 1.15, Math.PI * 1.85); cx.stroke();
    if ((t % 900) < 480) { poly([[x - 8, y + 48], [x + 30, y + 48], [x + 4, y + 96], [x + 34, y + 96], [x - 26, y + 168], [x - 8, y + 112], [x - 38, y + 112]], '#facc15');
      ell(x, y + 100, 70, 80, 'rgba(250,204,21,.16)'); }
    cx.strokeStyle = 'rgba(125,211,252,.75)'; cx.lineWidth = 4; cx.lineCap = 'round';
    for (var i = 0; i < 9; i++) { var rx = x - 104 + i * 26 + Math.sin(t * 0.02 + i) * 4, ry = y + 52 + ((t * 0.35 + i * 37) % 90);
      cx.beginPath(); cx.moveTo(rx, ry); cx.lineTo(rx - 9, ry + 26); cx.stroke(); }
  }

  function drawScene(now) {
    var dt = Math.min(50, now - art.last); art.last = now; var t = now;
    // reactions from state changes (presentation only)
    if (state.island !== art.prevIsland) {
      var delta = state.island - art.prevIsland; art.hop = 0.001;
      if (delta > 0) { art.mood = 'happy'; art.moodUntil = now + 1400; art.angelWave = 1;
        burst(islandX(state.island), islandY(state.island) - 120, 22, ['#f472b6', '#facc15', '#fff', '#7dd3fc'], 4.4, 'heart');
        if (delta >= 3) art.ship = 0;
        art.floats.push({ x: islandX(state.island) + 185, y: islandY(state.island) - 290, s: '+' + delta + ' 🪽', life: 1, c: '#2563eb' });
      } else { art.mood = 'dizzy'; art.moodUntil = now + 1500; art.impKick = 1;
        burst(islandX(state.island), islandY(state.island) - 120, 18, ['#a78bfa', '#facc15', '#fff'], 4.4, 'star');
        if (delta <= -3) art.storm = 0;
        art.floats.push({ x: islandX(state.island) - 185, y: islandY(state.island) - 290, s: delta + ' 🦶', life: 1, c: '#dc2626' }); }
      art.prevIsland = state.island;
    }
    if (!whaleEl.classList.contains('hidden') && art.whale < 0) art.whale = 0;
    if (state.phase === 'results' && art.prevPhase !== 'results') {
      if (state.result === 'victory') { art.mood = 'happy'; art.moodUntil = now + 4000; art.ship = 0; }
      else { art.mood = 'dizzy'; art.moodUntil = now + 4000; }
    }
    art.prevPhase = state.phase;
    art.disp += (state.island - art.disp) * Math.min(1, dt * 0.0058);
    if (Math.abs(state.island - art.disp) < 0.002) art.disp = state.island;
    if (art.hop > 0) { art.hop += dt / 620; if (art.hop >= 1) art.hop = 0; }
    art.impKick = Math.max(0, art.impKick - dt / 640); art.angelWave = Math.max(0, art.angelWave - dt / 1500);
    if (art.ship >= 0) { art.ship += dt / 3400; if (art.ship > 1) art.ship = -1; }
    if (art.whale >= 0) { art.whale += dt / 3800; if (art.whale > 1) art.whale = -1; }
    if (art.storm >= 0) { art.storm += dt / 3000; if (art.storm > 1) art.storm = -1; }
    var alt = Math.min(1, art.disp / SETTINGS.topIsland);
    // sky shifts with altitude
    var sky = cx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, mix([56, 140, 220], [30, 27, 90], alt));
    sky.addColorStop(0.5, mix([125, 211, 252], [124, 58, 237], alt * 0.75));
    sky.addColorStop(1, mix([254, 215, 170], [244, 114, 182], alt * 0.6));
    cx.fillStyle = sky; cx.fillRect(0, 0, W, H);
    // stars appear up high
    if (alt > 0.25) { art.seed = 7; cx.save(); cx.globalAlpha = (alt - 0.25) * 1.2;
      for (var si = 0; si < 60; si++) { art.seed = (art.seed * 16807) % 2147483647; var sx = art.seed / 2147483647 * W;
        art.seed = (art.seed * 16807) % 2147483647; var sy = art.seed / 2147483647 * 520;
        txt('✦', sx, sy, 13 + (si % 3) * 6, '#fff'); } cx.restore(); }
    // sun + rainbow
    ell(150, 118, 92, 92, 'rgba(253,224,71,.30)'); circ(150, 118, 48, '#fde047'); circ(150, 118, 38, '#fef9c3');
    circ(136, 110, 5, '#92400e'); circ(164, 110, 5, '#92400e');
    cx.strokeStyle = '#92400e'; cx.lineWidth = 4.4; cx.beginPath(); cx.arc(150, 122, 17, 0.35, 2.8); cx.stroke();
    ell(126, 130, 10, 6, 'rgba(244,114,182,.6)'); ell(174, 130, 10, 6, 'rgba(244,114,182,.6)');
    cx.save(); cx.globalAlpha = 0.34; cx.lineWidth = 17;
    ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'].forEach(function (c, i) {
      cx.strokeStyle = c; cx.beginPath(); cx.arc(520, 1010, 560 - i * 18, Math.PI * 1.14, Math.PI * 1.86); cx.stroke(); });
    cx.restore();
    // distant islands + parallax clouds
    [[196, 300, 0.5], [856, 238, 0.42], [790, 470, 0.34], [238, 520, 0.3]].forEach(function (d, i) {
      var dy = d[1] + Math.sin(t * 0.0012 + i * 2) * 9 + (art.disp * 14) % 60 - 30;
      cx.save(); cx.globalAlpha = 0.5; ell(d[0], dy, 96 * d[2] * 2, 20 * d[2] * 2, '#4ade80');
      poly([[d[0] - 92 * d[2] * 2, dy], [d[0], dy + 108 * d[2] * 2], [d[0] + 92 * d[2] * 2, dy]], '#92400e');
      circ(d[0] - 30 * d[2] * 2, dy - 44 * d[2] * 2, 30 * d[2] * 2, '#16a34a'); cx.restore(); });
    for (var ci = 0; ci < 7; ci++) { var clx = ((ci * 310 + t * 0.014 * (1 + ci * 0.16)) % (W + 380)) - 190;
      var cly = 70 + ci * 118 + ((art.disp * 46) % 118) - 59;
      cloud(clx, cly, 0.85 + (ci % 3) * 0.3, 'rgba(255,255,255,' + (0.5 + (ci % 3) * 0.16) + ')'); }
    // birds
    cx.strokeStyle = 'rgba(12,74,110,.75)'; cx.lineWidth = 3.4; cx.lineCap = 'round';
    for (var bi = 0; bi < 4; bi++) { var bx = ((bi * 340 + t * 0.04) % (W + 160)) - 80, by = 150 + bi * 46 + Math.sin(t * 0.004 + bi) * 8, flap = Math.sin(t * 0.02 + bi * 2) * 7;
      cx.beginPath(); cx.moveTo(bx - 16, by + flap); cx.quadraticCurveTo(bx - 6, by - 7, bx, by); cx.quadraticCurveTo(bx + 6, by - 7, bx + 16, by + flap); cx.stroke(); }
    // dotted climb path
    cx.save(); cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.lineWidth = 5; cx.setLineDash([2, 17]); cx.lineCap = 'round';
    cx.beginPath();
    for (var pi2 = Math.max(1, Math.floor(art.disp) - 3); pi2 <= Math.min(SETTINGS.topIsland, Math.ceil(art.disp) + 3); pi2++) {
      var px = islandX(pi2), py = islandY(pi2) - 40; if (pi2 === Math.max(1, Math.floor(art.disp) - 3)) cx.moveTo(px, py); else cx.lineTo(px, py); }
    cx.stroke(); cx.restore();
    // islands far-to-near (top first so lower overlap naturally)
    var heroPos = null;
    for (var ii = Math.min(SETTINGS.topIsland, Math.ceil(art.disp) + 3); ii >= Math.max(1, Math.floor(art.disp) - 3); ii--) {
      var pos = island(ii, t); if (ii === state.island) heroPos = pos; }
    if (!heroPos) heroPos = { x: islandX(state.island), y: islandY(state.island) };
    // airship / whale / storm behind hero
    if (art.ship >= 0) airship(-240 + art.ship * (W + 480), 196 + Math.sin(art.ship * 9) * 20, t);
    if (art.whale >= 0) whale(W + 260 - art.whale * (W + 520), 330 + Math.sin(art.whale * 7) * 26, t);
    if (art.storm >= 0) cx.save(); cx.globalAlpha = 0.92; stormCloud(heroPos.x - 215 + Math.sin(art.storm * 6) * 40, Math.max(140, heroPos.y - 470), t); cx.restore();
    hero(heroPos.x, heroPos.y - 13, t);
    // hero island bubble
    rr(heroPos.x - 92, heroPos.y - 356, 184, 50, 25); cx.fillStyle = 'rgba(12,74,110,.88)'; cx.fill();
    cx.lineWidth = 3.4; cx.strokeStyle = '#fff'; cx.stroke();
    poly([[heroPos.x - 13, heroPos.y - 308], [heroPos.x + 13, heroPos.y - 308], [heroPos.x, heroPos.y - 282]], 'rgba(12,74,110,.88)');
    txt('ISLAND ' + state.island, heroPos.x, heroPos.y - 330, 29, '#fff');
    // meters + mascots + roster minis
    meter(72, state.sabotageMeter, 'sabotage');
    meter(W - 72, state.rescueMeter, 'rescue');
    var sabNames = Object.keys(state.members).filter(function (k) { return state.members[k].side === 'sabotage'; });
    var resNames = Object.keys(state.members).filter(function (k) { return state.members[k].side === 'rescue'; });
    sabNames.slice(0, 4).forEach(function (n, i) { mini(138 + (i % 2) * 86, 700 - Math.floor(i / 2) * 116, n, 'sabotage', t + i * 300); });
    resNames.slice(0, 4).forEach(function (n, i) { mini(W - 138 - (i % 2) * 86, 700 - Math.floor(i / 2) * 116, n, 'rescue', t + i * 300); });
    imp(150, 902, t);
    angel(W - 150, 902, t);
    rr(52, 884, 196, 42, 21); cx.fillStyle = 'rgba(127,29,29,.94)'; cx.fill(); txt('😈 SABOTAGE', 150, 906, 25, '#fff');
    rr(W - 248, 884, 196, 42, 21); cx.fillStyle = 'rgba(30,64,175,.94)'; cx.fill(); txt('😇 RESCUE', W - 150, 906, 25, '#fff');
    // cloud sea at bottom
    for (var csi = 0; csi < 6; csi++) cloud(csi * 205 + Math.sin(t * 0.001 + csi) * 16, H + 26, 1.5, 'rgba(255,255,255,.92)');
    // particles
    if (Math.random() < 0.55) art.parts.push({ x: Math.random() * W, y: H - 30, vx: (Math.random() - 0.5) * 0.8, vy: -0.9 - Math.random() * 1.3, life: 1, decay: 0.004, c: '#fff', s: 5, g: -0.003, shape: 'spark', rot: 0 });
    if (state.phase === 'results' && state.result === 'victory' && Math.random() < 0.7)
      art.parts.push({ x: Math.random() * W, y: -12, vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 2.4, life: 1, decay: 0.0035, c: OUTFITS[(Math.random() * OUTFITS.length) | 0], s: 9, g: 0.012, shape: 'confetti', rot: Math.random() * 6 });
    art.parts = art.parts.filter(function (p) { p.life -= p.decay * dt / 16; p.x += p.vx * dt / 16; p.y += p.vy * dt / 16; p.vy += p.g * dt / 16; p.rot += 0.06 * dt / 16; return p.life > 0 && p.y < H + 30; });
    art.parts.forEach(function (p) { cx.save(); cx.globalAlpha = Math.max(0, Math.min(1, p.life)); cx.translate(p.x, p.y);
      if (p.shape === 'heart') txt('♥', 0, 0, p.s * 2.1, p.c);
      else if (p.shape === 'star') { cx.rotate(p.rot); txt('★', 0, 0, p.s * 2.2, p.c); }
      else if (p.shape === 'confetti') { cx.rotate(p.rot); cx.fillStyle = p.c; cx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      else circ(0, 0, p.s * 0.42, p.c);
      cx.restore(); });
    art.floats = art.floats.filter(function (f) { f.life -= dt / 1500; f.y -= dt * 0.05; return f.life > 0; });
    art.floats.forEach(function (f) { cx.save(); cx.globalAlpha = Math.max(0, f.life);
      cx.font = '900 50px system-ui,sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 9; cx.strokeStyle = 'rgba(255,255,255,.9)';
      cx.strokeText(f.s, f.x, f.y); txt(f.s, f.x, f.y, 50, f.c); cx.restore(); });
    requestAnimationFrame(drawScene);
  }
  requestAnimationFrame(drawScene);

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
