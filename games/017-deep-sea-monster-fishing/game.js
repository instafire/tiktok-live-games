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
  // ---- pass-2 juice state (presentation only; mechanics untouched)
  var dsFloaters = [], dsBurstQueue = [], dsShakeUntil = 0, dsShakeMag = 0;
  var dsCombo = 0, dsBestCombo = 0, dsLastHelpAt = 0, dsLastEventAt = Date.now(), dsEventCount = 0;
  var dsDepthShown = null, dsHeatShown = null, dsTensionKey = '', dsCtaText = '';
  var dsPrevPullerOrder = [], dsPrevTopName = '', dsAnticipateUntil = 0;
  var dsMoodOverride = '', dsMoodUntil = 0, dsLookTarget = 'boat', dsLastCreakAt = 0;
  var dsCalloutEl = document.getElementById('ds-callout');
  var dsComboEl = document.getElementById('ds-combo');
  var dsCtaEl = document.getElementById('ds-cta');
  var dsCalloutTimer = null;
  function dsFloater(x, y, text, color, size) {
    dsFloaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 46, at: Date.now() });
    if (dsFloaters.length > 12) dsFloaters.shift();
  }
  function dsBurst(x, y, n, colors, power) {
    dsBurstQueue.push({ x: x, y: y, n: n, colors: colors, power: power || 1 });
  }
  function dsShake(mag, ms) { dsShakeMag = mag; dsShakeUntil = Date.now() + ms; }
  function dsCallout(text, bad, ms) {
    dsCalloutEl.textContent = text;
    dsCalloutEl.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(dsCalloutTimer);
    dsCalloutTimer = setTimeout(function () { dsCalloutEl.className = 'hidden'; }, ms || 2400);
  }
  function dsComboBump() {
    var now = Date.now();
    if (now - dsLastHelpAt > 9000) dsCombo = 0;
    dsLastHelpAt = now; dsCombo++; dsBestCombo = Math.max(dsBestCombo, dsCombo);
    if (dsCombo >= 3) {
      dsComboEl.textContent = '🎣 PULL CHAIN x' + dsCombo;
      dsComboEl.className = 'show';
      // combo badge carries the chain; no duplicate floater
      TikLive.audio.beep(560 + dsCombo * 60, 90);
    }
  }
  function dsNoteEvent() { dsLastEventAt = Date.now(); dsEventCount++; }
  var dsMuteBtn = document.getElementById('ds-mute');
  function dsSyncMute() { dsMuteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  dsMuteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); dsSyncMute(); });
  dsSyncMute();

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
    if (top && dsPrevTopName && top.viewer.name !== dsPrevTopName && top.total >= 10) {
      dsCallout('🏆 ' + top.viewer.name.toUpperCase() + ' TAKES TOP PULLER!');
      topPullerEl.classList.remove('ds-pop'); void topPullerEl.offsetWidth; topPullerEl.classList.add('ds-pop');
    }
    if (top) dsPrevTopName = top.viewer.name;
    if (dsDepthShown === null) dsDepthShown = state.depth;
    if (dsHeatShown === null) dsHeatShown = state.heat;
    var dsDepthDiff = state.depth - dsDepthShown;
    dsDepthShown += dsDepthDiff * 0.35;
    if (Math.abs(state.depth - dsDepthShown) < .2) dsDepthShown = state.depth;
    dsHeatShown += (state.heat - dsHeatShown) * 0.35;
    if (Math.abs(state.heat - dsHeatShown) < .2) dsHeatShown = state.heat;
    depthEl.textContent = 'Depth: ' + Math.round(dsDepthShown) + ' m';
    depthEl.classList.toggle('ds-pop', Math.abs(dsDepthDiff) > 6);
    heatBar.set(Math.round(dsHeatShown), 100);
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
      var dsOrder = rows.slice(0, SETTINGS.maxLeaderboard).map(function (r) { return r.name; });
      var dsRowEls = document.querySelectorAll('#ds-leaderboard .tl-lb-row');
      dsOrder.forEach(function (name, idx) {
        var prevIdx = dsPrevPullerOrder.indexOf(name);
        if (prevIdx > idx && dsRowEls[idx]) dsRowEls[idx].classList.add('ds-rankup');
      });
      dsPrevPullerOrder = dsOrder;
    }
    // persistent prompt = best next action for the current depth/heat
    var dsStunned = Date.now() < state.stunUntil;
    var dsNextCta = state.phase === 'caught' ? '🎉 Caught! Next dive is deeper…'
      : state.phase === 'snapped' ? '💥 Snapped! Next round is shallower…'
      : state.heat >= 85 ? '🔥 LINE ABOUT TO SNAP! 🔁 Share cools −15 • 💣 Medium bomb cools −30 • 🚢 Large sub cools fully'
      : state.depth <= 20 ? '🌊 SO CLOSE! 💬 Comment = −2 m • ❤️ Likes reel • ⭐ Follow = −5 m'
      : dsStunned ? '💣 Monster stunned — heat paused! 💬 Comment + ❤️ likes NOW!'
      : state.heat >= 65 ? '⚠️ Heat rising! 🔁 Share = cool line • 💣 Bomb stuns • 💬 Comment = −2 m'
      : '❤️ Likes reel • 💬 Comment = −2 m • 🔁 Share cools • 💣 Small/medium bomb • 🚢 Large rescue sub −30 m';
    if (dsNextCta !== dsCtaText) { dsCtaText = dsNextCta; dsCtaEl.textContent = dsNextCta; }
    dsCtaEl.classList.toggle('ds-attract', Date.now() - dsLastEventAt > 18000 || dsEventCount === 0);
    var dsSortedPullers = Object.keys(state.pullers).map(function (n) { return state.pullers[n].total; }).sort(function (a, b) { return b - a; });
    var dsCloseRace = dsSortedPullers.length > 1 && dsSortedPullers[0] >= 10 && dsSortedPullers[0] - dsSortedPullers[1] <= 2;
    var dsKey = state.phase !== 'fishing' ? ''
      : state.heat >= 85 ? 'snap'
      : state.depth <= 15 ? 'surface'
      : dsStunned ? 'stunned'
      : dsCloseRace ? 'close' : '';
    if (dsKey && dsKey !== dsTensionKey) {
      if (dsKey === 'snap') { dsCallout('🔥 LINE ABOUT TO SNAP — COOL IT!', true, 3000); dsShake(8, 500); }
      else if (dsKey === 'surface') dsCallout('🌊 MONSTER AT THE SURFACE — FINISH IT!');
      else if (dsKey === 'stunned') dsCallout('💣 STUNNED — PULL NOW!');
      else dsCallout('⚔️ TOP PULLER RACE — TOO CLOSE!');
    }
    dsTensionKey = dsKey;
    // line creak SFX tier as heat climbs
    if (state.phase === 'fishing' && state.heat >= 72 && Date.now() - dsLastCreakAt > 950 - state.heat * 6) {
      dsLastCreakAt = Date.now();
      TikLive.audio.beep(140 + state.heat * 2.2, 90);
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
    dsCombo = 0; dsBestCombo = 0; dsComboEl.className = 'hidden'; dsTensionKey = '';
    dsDepthShown = state.depth; dsHeatShown = 0; dsPrevPullerOrder = []; dsPrevTopName = '';
    dsCallout('🌊 ROUND ' + state.round + ' — MONSTER AT ' + Math.round(state.depth) + ' M!');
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
    showOverlay('🎉', 'CAUGHT IT!', 'The monster is on the boat! Round ' + state.round + ' complete. Best pull chain x' + dsBestCombo + '.',
      topPullerHTML(), 'Next dive is deeper — round ' + (state.round + 1) + ' starts in ' + SETTINGS.roundEndSeconds + 's…');
    statusEl.textContent = 'CAUGHT! 🎉';
    dsCallout('🎉 CAUGHT IT!', false, 3600); dsShake(10, 650);
    dsBurst(516, 380, 70, ['#fde047', '#86efac', '#7dd3fc', '#ffffff'], 1.8);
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
    showOverlay('💥', 'LINE SNAPPED!', 'The monster escaped into the deep… Best pull chain x' + dsBestCombo + '.',
      topPullerHTML(), 'Next round starts one level shallower — round ' + (state.round + 1) + ' in ' + SETTINGS.roundEndSeconds + 's…');
    statusEl.textContent = 'LINE SNAPPED 💥';
    dsCallout('💥 LINE SNAPPED!', true, 3600); dsShake(14, 800);
    dsFloater(516, 330, '💥 SNAP!', '#fca5a5', 68);
    TikLive.audio.sad();
    state.roundEndsAt = Date.now() + SETTINGS.roundEndSeconds * 1000;
    state.depthLevel = Math.max(0, state.depthLevel - 1);
    state.round++;
    save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('join', function (ev) {
    dsNoteEvent(); dsLookTarget = 'boat';
    dsFloater(300, 520, '👋 ' + ev.viewer.name, '#bae6fd', 40);
    feed.push({ viewer: ev.viewer, text: 'joined the crew! Everyone pulls together — like, comment, share 🎣' });
  });
  TikLive.on('like', function (ev) {
    dsNoteEvent(); dsLookTarget = 'boat';
    var n = ev.count || 1;
    if (n >= 25) {
      dsFloater(516, 300, '❤️ ' + n + ' likes — REEL!', '#f9a8d4', 48);
      dsBurst(516, 430, 22, ['#f9a8d4', '#7dd3fc', '#ffffff'], 1);
      dsComboBump();
    }
    state.totalLikes += n;
    if (state.phase !== 'fishing') return;
    var prior = pendingReels.get(ev.viewer.name);
    pendingReels.set(ev.viewer.name, { viewer: ev.viewer, count: n + (prior ? prior.count : 0) });
  });
  TikLive.on('comment', function (ev) {
    dsNoteEvent(); dsLookTarget = 'boat';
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
      dsFloater(516, 560, '💪 −' + pulled + ' m ' + ev.viewer.name + '!', '#fef9c3', 48);
      dsBurst(516, 650, 24, ['#e0f2fe', '#7dd3fc', '#ffffff'], 1.05);
      dsShake(4, 320); dsComboBump();
      dsMoodOverride = 'scared'; dsMoodUntil = Date.now() + 900;
      feed.push({ viewer: ev.viewer, text: '💪 strong pull! −' + SETTINGS.commentPull + ' m' });
      TikLive.audio.pop();
      if (state.depth <= 0) endRoundCaught();
    }
    renderHUD();
  });
  TikLive.on('share', function (ev) {
    dsNoteEvent(); dsLookTarget = 'boat';
    state.totalShares++;
    if (!cooldowns.check('share:' + ev.viewer.name, SETTINGS.shareCooldownMs)) return;
    if (state.phase === 'fishing') {
      var dsHeatBefore = state.heat;
      coolLine(SETTINGS.shareCool, ev.viewer, '🔁 share cooled the line');
      dsFloater(660, 360, '❄️ −' + Math.round(dsHeatBefore - state.heat) + ' heat!', '#a5f3fc', 46);
      dsBurst(660, 430, 24, ['#a5f3fc', '#e0f2fe', '#ffffff'], 1);
      dsComboBump();
      if (dsHeatBefore >= 85) dsCallout('❄️ LINE SAVED — COOLED!');
    }
    renderHUD();
  });
  TikLive.on('follow', function (ev) {
    dsNoteEvent(); dsLookTarget = 'boat';
    state.totalFollows++;
    if (state.phase === 'fishing') {
      var pulled = Math.min(state.depth, SETTINGS.followPull);
      state.depth -= pulled;
      creditPull(ev.viewer, pulled);
      dsFloater(516, 500, '⭐ −' + pulled + ' m ' + ev.viewer.name + '!', '#fde68a', 50);
      dsBurst(516, 600, 30, ['#fde047', '#ffffff', '#7dd3fc'], 1.2);
      dsComboBump();
      feed.push({ viewer: ev.viewer, text: 'followed — pull burst! −' + SETTINGS.followPull + ' m' });
      if (state.depth <= 0) endRoundCaught();
    }
    renderHUD();
  });
  TikLive.on('gift', function (ev) {
    dsNoteEvent();
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    dsAnticipateUntil = Date.now() + 650;
    dsLookTarget = tier === 'large' ? 'sub' : 'bomb';
    dsMoodOverride = 'scared'; dsMoodUntil = Date.now() + 1100;
    dsFloater(516, 250, (tier === 'small' ? '💣 depth bomb' : tier === 'medium' ? '💣💣 bigger bomb' : '🚢 rescue sub') + ' incoming…', '#fef3c7', tier === 'large' ? 54 : 44);
    TikLive.audio.beep(tier === 'large' ? 880 : tier === 'medium' ? 660 : 520, 110);
    queue.push({
      run: function () {
        if (state.phase !== 'fishing') { feed.push({ viewer: ev.viewer, text: 'gift landed between rounds — saved for the next dive 🎁' }); return; }
        if (tier === 'small') {
          state.bombs++;
          state.stunUntil = Date.now() + SETTINGS.bombStunSeconds * 1000;
          bombEl.classList.remove('hidden');
          setTimeout(function () { bombEl.classList.add('hidden'); }, 1500);
          feed.push({ viewer: ev.viewer, text: '💣 DEPTH BOMB! Monster stunned — heat paused ' + SETTINGS.bombStunSeconds + 's' });
          dsFloater(516, 430, '💣 STUNNED ' + SETTINGS.bombStunSeconds + 's!', '#fde047', 56);
          dsBurst(650, 620, 44, ['#fde047', '#7dd3fc', '#ffffff'], 1.45);
          dsShake(9, 600); dsComboBump(); dsCallout('💣 DEPTH BOMB — MONSTER STUNNED!');
          TikLive.audio.thud();
        } else if (tier === 'medium') {
          state.bombs++;
          state.stunUntil = Date.now() + SETTINGS.bombStunSeconds * 1000;
          coolLine(SETTINGS.mediumBombCool, ev.viewer, '💣💣 BIGGER BOMB! Monster stunned + line cooled');
          bombEl.classList.remove('hidden');
          setTimeout(function () { bombEl.classList.add('hidden'); }, 1500);
          dsFloater(516, 430, '💣💣 STUNNED + ❄️ −' + SETTINGS.mediumBombCool + ' heat!', '#fde047', 52);
          dsBurst(650, 620, 54, ['#fde047', '#a5f3fc', '#ffffff'], 1.65);
          dsShake(11, 700); dsComboBump(); dsCallout('💣💣 BIGGER BOMB — STUN + COOL!');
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
          dsFloater(516, 430, '🚢 −' + Math.round(before - state.depth) + ' m + ❄️ FULL COOL!', '#fde68a', 54);
          dsBurst(516, 620, 58, ['#fde047', '#7dd3fc', '#ffffff'], 1.7);
          dsShake(8, 600); dsComboBump(); dsCallout('🚢 RESCUE SUB HAUL!');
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
      dsCombo = 0; dsBestCombo = 0; dsComboEl.className = 'hidden'; dsTensionKey = '';
      dsDepthShown = state.depth; dsHeatShown = 0; dsPrevPullerOrder = []; dsPrevTopName = '';
      dsFloaters = []; dsBurstQueue = [];
      store.clear();
      renderHUD();
    }
  });

  /* ================================================================
     ART LAYER (presentation only) — canvas deep-sea scene: detailed
     kraken, fishing boat + fisherman, layered ocean, particles.
     Reads state/SETTINGS, never writes game state.
     ================================================================ */
  (function () {
    var canvas = document.getElementById('ds-canvas'); if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height, TAU = Math.PI * 2;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var SURF = 252; // waterline y

    function rr(x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function ell(x, y, rx, ry, c) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = c; ctx.fill(); }
    function circ(x, y, r, c) { ell(x, y, r, r, c); }
    function tri(x1, y1, x2, y2, x3, y3, c) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
      ctx.fillStyle = c; ctx.fill();
    }
    function seg(x1, y1, x2, y2, c, w) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
    }
    function shade(hex, f) {
      var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      return 'rgb(' + Math.min(255, Math.round(r * f)) + ',' + Math.min(255, Math.round(g * f)) + ',' + Math.min(255, Math.round(b * f)) + ')';
    }
    function lerp(a, b, k) { return a + (b - a) * k; }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function heart(x, y, s, c) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(0, 8);
      ctx.bezierCurveTo(-14, -4, -8, -16, 0, -7); ctx.bezierCurveTo(8, -16, 14, -4, 0, 8);
      ctx.fill(); ctx.restore();
    }
    function star(x, y, r, c, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = c;
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var rad = i % 2 ? r * .45 : r, a = i * Math.PI / 5 - Math.PI / 2;
        ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath(); ctx.fill(); ctx.restore();
    }

    /* ---------------- ambient life ---------------- */
    var FISH_COLS = [['#ffb347', '#ff7b54'], ['#4dd0e1', '#0288d1'], ['#f48fb1', '#c2185b'], ['#aed581', '#558b2f'], ['#ffd54f', '#f57f17']];
    var fish = [], jellies = [], motes = [], kelp = [];
    for (var i = 0; i < 16; i++) fish.push({
      x: Math.random() * W, y: 300 + Math.random() * 560, s: .55 + Math.random() * .95,
      dir: i % 2 ? 1 : -1, v: .35 + Math.random() * .8, c: FISH_COLS[i % FISH_COLS.length],
      ph: Math.random() * TAU, deep: Math.random()
    });
    for (i = 0; i < 4; i++) jellies.push({ x: 110 + i * 270 + Math.random() * 70, y: 430 + Math.random() * 380, s: .7 + Math.random() * .6, ph: Math.random() * TAU, c: ['#f9a8d4', '#c4b5fd', '#7dd3fc', '#fda4af'][i] });
    for (i = 0; i < 70; i++) motes.push({ x: Math.random() * W, y: SURF + Math.random() * (H - SURF), s: 1.4 + Math.random() * 3.2, v: .1 + Math.random() * .35, ph: Math.random() * TAU });
    for (i = 0; i < 9; i++) kelp.push({ x: i < 5 ? 18 + i * 34 : W - 18 - (i - 5) * 34, h: 170 + Math.random() * 220, ph: Math.random() * TAU, w: 8 + Math.random() * 7 });

    var particles = [], popups = [], rings = [];
    function burst(x, y, colors, n, speed, life, size, shape) {
      for (var j = 0; j < n; j++) {
        var a = Math.random() * TAU, sp = speed * (.35 + Math.random() * .85);
        particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * .3,
          life: 0, max: life * (.6 + Math.random() * .7), size: size * (.6 + Math.random() * .9),
          color: colors[j % colors.length], shape: shape || 'dot', rot: Math.random() * TAU });
      }
      if (particles.length > 460) particles.splice(0, particles.length - 460);
    }
    function floatUp(x, y, colors, n, shape, size) {
      for (var j = 0; j < n; j++) particles.push({
        x: x + (Math.random() - .5) * 190, y: y + (Math.random() - .5) * 40,
        vx: (Math.random() - .5) * .9, vy: -1.5 - Math.random() * 1.8,
        life: 0, max: 85 + Math.random() * 45, size: (size || 11) * (.7 + Math.random() * .7),
        color: colors[j % colors.length], shape: shape, rot: Math.random() * TAU });
    }
    function confettiRain(n) {
      var cols = ['#ffd32a', '#ff6b9d', '#38bdf8', '#4ade80', '#c084fc', '#ffffff'];
      for (var j = 0; j < n; j++) particles.push({
        x: 40 + Math.random() * (W - 80), y: -30 - Math.random() * 300,
        vx: -1 + Math.random() * 2, vy: 2.4 + Math.random() * 2.6, life: 0,
        max: 200 + Math.random() * 90, size: 7 + Math.random() * 8,
        color: cols[j % cols.length], shape: 'confetti', rot: Math.random() * TAU });
    }
    function popup(x, y, text, color, size) {
      popups.push({ x: x, y: y, text: text, color: color, size: size || 52, life: 0 });
      if (popups.length > 6) popups.shift();
    }

    /* ---------------- reaction state (polled diffs) ---------------- */
    var prev = { likes: 0, comments: 0, shares: 0, follows: 0, bombs: 0, subs: 0, catches: 0, snaps: 0, phase: state.phase };
    var monsterY = 860, reelAngle = 0, shakeUntil = 0, inkUntil = 0;
    var bombAnim = null, subAnim = null, coolUntil = 0, pullSurgeUntil = 0, snapAt = 0, caughtAt = 0;

    function poll(now) {
      while (dsBurstQueue.length) {
        var dsJob = dsBurstQueue.shift();
        burst(dsJob.x, dsJob.y, dsJob.colors, dsJob.n, 6 * dsJob.power, 70, 9, 'drop');
      }
      if (state.totalLikes > prev.likes) {
        floatUp(516, 130, ['#ff6b9d', '#ff2d78', '#ffd32a'], Math.min(14, 4 + (state.totalLikes - prev.likes) / 6), 'heart', 12);
        prev.likes = state.totalLikes;
      }
      if (state.totalComments > prev.comments) {
        pullSurgeUntil = now + 650; shakeUntil = now + 500;
        popup(516, monsterY - 250, 'PULL! 💪', '#fef9c3', 56);
        burst(516, monsterY - 60, ['#e0f2fe', '#7dd3fc', '#ffffff'], 20, 5, 50, 7, 'drop');
        prev.comments = state.totalComments;
      }
      if (state.totalShares > prev.shares) {
        coolUntil = now + 1300;
        popup(660, 330, '❄ COOLING', '#a5f3fc', 44);
        prev.shares = state.totalShares;
      }
      if (state.totalFollows > prev.follows) {
        burst(516, 120, ['#ffd32a', '#ffffff', '#fbbf24'], 30, 6, 65, 10, 'star');
        popup(516, 66, 'NEW CREW! ⭐', '#fde68a', 46);
        prev.follows = state.totalFollows;
      }
      if (state.bombs > prev.bombs) { bombAnim = { start: now }; prev.bombs = state.bombs; }
      if (state.subs > prev.subs) { subAnim = { start: now }; prev.subs = state.subs; }
      if (state.catches > prev.catches) {
        caughtAt = now; confettiRain(150);
        floatUp(516, 330, ['#ff6b9d', '#ffd32a'], 22, 'heart', 14);
        prev.catches = state.catches;
      }
      if (state.snaps > prev.snaps) {
        snapAt = now; inkUntil = now + 1600;
        burst(516, monsterY - 170, ['#f8fafc', '#fca5a5'], 26, 7, 55, 6, 'spark');
        popup(516, 300, '💥 SNAP!', '#fca5a5', 64);
        prev.snaps = state.snaps;
      }
      prev.phase = state.phase;
    }

    /* ---------------- backdrop ---------------- */
    function drawSky(t) {
      var g = ctx.createLinearGradient(0, 0, 0, SURF + 30);
      g.addColorStop(0, '#7dd3fc'); g.addColorStop(.55, '#bae6fd'); g.addColorStop(1, '#fef3c7');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, SURF + 30);
      // sun + glow
      var sg = ctx.createRadialGradient(872, 66, 8, 872, 66, 150);
      sg.addColorStop(0, 'rgba(253,224,71,.95)'); sg.addColorStop(.35, 'rgba(253,224,71,.45)'); sg.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = sg; ctx.fillRect(700, 0, 332, 220);
      circ(872, 66, 38, '#fde047'); circ(872, 66, 31, '#fef08a');
      // clouds
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      [[150, 58, 1], [640, 40, .75], [330, 96, .6]].forEach(function (c, ci) {
        var cx = ((c[0] + (reduced ? 0 : t / (90 + ci * 40))) % (W + 260)) - 130;
        ell(cx, c[1], 62 * c[2], 24 * c[2], 'rgba(255,255,255,.92)');
        ell(cx - 42 * c[2], c[1] + 8 * c[2], 42 * c[2], 18 * c[2], 'rgba(255,255,255,.92)');
        ell(cx + 46 * c[2], c[1] + 7 * c[2], 46 * c[2], 19 * c[2], 'rgba(255,255,255,.92)');
        ell(cx + 4 * c[2], c[1] - 16 * c[2], 40 * c[2], 22 * c[2], 'rgba(255,255,255,.95)');
      });
      // distant islands
      ctx.fillStyle = '#5b8a72';
      ctx.beginPath(); ctx.moveTo(-20, SURF + 6); ctx.quadraticCurveTo(90, SURF - 74, 210, SURF + 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a7a63';
      ctx.beginPath(); ctx.moveTo(W - 250, SURF + 6); ctx.quadraticCurveTo(W - 120, SURF - 58, W + 20, SURF + 6); ctx.closePath(); ctx.fill();
      // palm silhouettes on left island
      seg(96, SURF - 58, 104, SURF - 96, '#3f6b52', 7);
      for (var p = 0; p < 5; p++) {
        var pa = -2.6 + p * .55;
        ctx.beginPath(); ctx.moveTo(104, SURF - 96);
        ctx.quadraticCurveTo(104 + Math.cos(pa) * 34, SURF - 96 + Math.sin(pa) * 26 - 8, 104 + Math.cos(pa) * 56, SURF - 96 + Math.sin(pa) * 40 + 14);
        ctx.strokeStyle = '#3f6b52'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke();
      }
      // birds
      ctx.strokeStyle = 'rgba(30,64,90,.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var b = 0; b < 4; b++) {
        var bx = 190 + b * 150 + Math.sin(t / 1400 + b * 2) * 16, by = 52 + (b % 2) * 34 + Math.cos(t / 900 + b) * 5;
        var flap = reduced ? 4 : Math.sin(t / 160 + b * 1.7) * 7;
        ctx.beginPath(); ctx.moveTo(bx - 17, by + flap); ctx.quadraticCurveTo(bx - 6, by - 6, bx, by);
        ctx.quadraticCurveTo(bx + 6, by - 6, bx + 17, by + flap); ctx.stroke();
      }
    }

    function drawSea(t) {
      var g = ctx.createLinearGradient(0, SURF, 0, H);
      g.addColorStop(0, '#1d9fd1'); g.addColorStop(.22, '#0e6ea8'); g.addColorStop(.5, '#0a4470');
      g.addColorStop(.78, '#062544'); g.addColorStop(1, '#03101f');
      ctx.fillStyle = g; ctx.fillRect(0, SURF, W, H - SURF);
      // god rays
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (var r = 0; r < 6; r++) {
        var rx = 90 + r * 175 + Math.sin(t / 2600 + r * 1.9) * 26;
        var rg = ctx.createLinearGradient(rx, SURF, rx + 130, SURF + 640);
        rg.addColorStop(0, 'rgba(186,240,253,.20)'); rg.addColorStop(1, 'rgba(186,240,253,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.moveTo(rx, SURF); ctx.lineTo(rx + 54, SURF);
        ctx.lineTo(rx + 210, SURF + 640); ctx.lineTo(rx + 90, SURF + 640); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      // depth zone lines + labels
      var zones = [[SURF + 190, 'SUNLIGHT'], [SURF + 430, 'TWILIGHT'], [SURF + 670, 'MIDNIGHT'], [SURF + 860, 'THE ABYSS']];
      ctx.font = '900 21px system-ui, sans-serif'; ctx.textAlign = 'left';
      zones.forEach(function (z) {
        ctx.strokeStyle = 'rgba(186,230,253,.20)'; ctx.lineWidth = 2; ctx.setLineDash([12, 12]);
        ctx.beginPath(); ctx.moveTo(0, z[0]); ctx.lineTo(W, z[0]); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(186,230,253,.55)'; ctx.fillText(z[1], 22, z[0] - 10);
      });
      // trench walls (far silhouettes) drift slowly = parallax depth
      var dsPar = reduced ? 0 : Math.sin(t / 2600) * 12;
      ctx.fillStyle = 'rgba(4,28,50,.55)';
      ctx.beginPath(); ctx.moveTo(0, 560);
      ctx.lineTo(74 + dsPar, 700); ctx.lineTo(44 + dsPar, 880); ctx.lineTo(96 + dsPar, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(W, 600);
      ctx.lineTo(W - 82 + dsPar, 740); ctx.lineTo(W - 48 + dsPar, 910); ctx.lineTo(W - 104 + dsPar, H); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      // sunken wreck silhouette
      ctx.save(); ctx.translate(196, H - 128); ctx.rotate(-.1); ctx.fillStyle = 'rgba(3,20,38,.72)';
      ctx.beginPath(); ctx.moveTo(-118, 0); ctx.lineTo(118, 0); ctx.lineTo(82, 44); ctx.lineTo(-76, 44); ctx.closePath(); ctx.fill();
      ctx.fillRect(-8, -104, 12, 104);
      ctx.beginPath(); ctx.moveTo(4, -100); ctx.lineTo(74, -18); ctx.lineTo(4, -18); ctx.closePath(); ctx.fill();
      ctx.restore();
      // plankton motes
      motes.forEach(function (m) {
        var my = m.y - (reduced ? 0 : (t / 60 * m.v) % (H - SURF));
        if (my < SURF) my += H - SURF;
        ctx.globalAlpha = .25 + .45 * Math.abs(Math.sin(t / 800 + m.ph));
        circ(m.x + Math.sin(t / 1100 + m.ph) * 9, my, m.s, '#bae6fd');
      });
      ctx.globalAlpha = 1;
    }

    function drawSurface(t) {
      // layered waves
      for (var layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        var base = SURF - 8 + layer * 13, amp = 9 - layer * 2;
        ctx.moveTo(0, base);
        for (var x = 0; x <= W; x += 24) {
          ctx.lineTo(x, base + Math.sin(x / 88 + (reduced ? 0 : t / (420 + layer * 160)) + layer * 2.1) * amp);
        }
        ctx.lineTo(W, base + 46); ctx.lineTo(0, base + 46); ctx.closePath();
        ctx.fillStyle = ['rgba(125,211,252,.75)', 'rgba(56,170,220,.65)', 'rgba(20,120,180,.55)'][layer];
        ctx.fill();
      }
      // foam sparkles
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var f = 0; f < 26; f++) {
        var fx = (f * 173 + (reduced ? 0 : t / 14)) % W;
        ell(fx, SURF + 4 + (f % 3) * 11 + Math.sin(t / 500 + f) * 3, 13 + (f % 4) * 5, 3.4, 'rgba(255,255,255,.7)');
      }
      ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(240,249,255,.92)';
      ctx.shadowColor = 'rgba(3,60,100,.8)'; ctx.shadowBlur = 6;
      ctx.textAlign = 'left'; ctx.fillText('~ SURFACE ~', 26, SURF - 34);
      ctx.shadowBlur = 0;
    }

    /* ---------------- sea life ---------------- */
    function drawFish(f, t) {
      if (!reduced) {
        f.x += f.dir * f.v;
        if (f.x > W + 90) f.x = -90; if (f.x < -90) f.x = W + 90;
      }
      var y = f.y + Math.sin(t / 700 + f.ph) * 10, s = f.s;
      ctx.save(); ctx.translate(f.x, y); ctx.scale(f.dir * s, s);
      ctx.globalAlpha = .55 + .45 * (1 - f.deep);
      var wag = reduced ? 0 : Math.sin(t / 130 + f.ph) * 9;
      // tail + fin
      tri(-30, 0, -56, -19 + wag, -56, 19 + wag, f.c[1]);
      tri(-4, -17, 12, -32, 22, -14, f.c[1]);
      tri(2, 15, 16, 29, 24, 12, f.c[1]);
      // body
      var bg = ctx.createLinearGradient(0, -24, 0, 24);
      bg.addColorStop(0, shade(f.c[0], 1.18)); bg.addColorStop(.55, f.c[0]); bg.addColorStop(1, shade(f.c[0], .72));
      ctx.beginPath(); ctx.ellipse(0, 0, 40, 23, 0, 0, TAU); ctx.fillStyle = bg; ctx.fill();
      ell(12, 7, 24, 13, 'rgba(255,255,255,.35)');
      // stripes
      ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, 40, 23, 0, 0, TAU); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.fillRect(-16, -24, 8, 48); ctx.fillRect(2, -24, 6, 48);
      ctx.restore();
      // gill + eye + mouth
      ctx.beginPath(); ctx.arc(16, 0, 15, -1.1, 1.1); ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3; ctx.stroke();
      circ(25, -6, 6.5, '#ffffff'); circ(27, -6, 3.6, '#14202e'); circ(28.4, -7.6, 1.4, '#ffffff');
      ctx.beginPath(); ctx.arc(35, 4, 5, .3, 2.2); ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
    }
    function drawJelly(j, t) {
      var pulse = reduced ? 1 : 1 + Math.sin(t / 480 + j.ph) * .09;
      var y = j.y + (reduced ? 0 : Math.sin(t / 1600 + j.ph) * 26);
      ctx.save(); ctx.translate(j.x, y); ctx.scale(j.s * pulse, j.s / pulse);
      ctx.globalAlpha = .82;
      var g = ctx.createRadialGradient(0, -18, 6, 0, 0, 58);
      g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.45, j.c); g.addColorStop(1, 'rgba(120,80,200,.25)');
      ctx.beginPath(); ctx.arc(0, 0, 46, Math.PI, 0);
      ctx.quadraticCurveTo(30, 16, 15, 8); ctx.quadraticCurveTo(0, 18, -15, 8);
      ctx.quadraticCurveTo(-30, 16, -46, 0); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      ell(-14, -26, 15, 9, 'rgba(255,255,255,.75)');
      // face
      circ(-13, -12, 3.6, '#3b2a52'); circ(13, -12, 3.6, '#3b2a52');
      ctx.beginPath(); ctx.arc(0, -6, 7, .25, Math.PI - .25); ctx.strokeStyle = '#3b2a52'; ctx.lineWidth = 3; ctx.stroke();
      ell(-24, -4, 7, 4.4, 'rgba(255,120,170,.55)'); ell(24, -4, 7, 4.4, 'rgba(255,120,170,.55)');
      // tentacles
      ctx.strokeStyle = j.c; ctx.lineCap = 'round';
      for (var k = -2; k <= 2; k++) {
        ctx.lineWidth = 6 - Math.abs(k);
        ctx.beginPath(); ctx.moveTo(k * 16, 10);
        var sway = reduced ? 0 : Math.sin(t / 420 + j.ph + k) * 13;
        ctx.bezierCurveTo(k * 16 + sway, 44, k * 16 - sway, 76, k * 16 + sway * .6, 112);
        ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
    function drawSeabed(t) {
      // sand + rocks
      var g = ctx.createLinearGradient(0, H - 120, 0, H);
      g.addColorStop(0, '#2c4a63'); g.addColorStop(1, '#101f30');
      ctx.beginPath(); ctx.moveTo(0, H - 62);
      for (var x = 0; x <= W; x += 48) ctx.lineTo(x, H - 62 + Math.sin(x / 130) * 17);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      [[70, H - 58, 92, 46], [250, H - 44, 64, 34], [790, H - 50, 78, 40], [962, H - 60, 96, 50], [520, H - 34, 58, 28]].forEach(function (r) {
        ell(r[0], r[1], r[2], r[3], '#22384e');
        ell(r[0] - r[2] * .3, r[1] - r[3] * .42, r[2] * .55, r[3] * .5, '#33506b');
      });
      // treasure chest (right)
      ctx.save(); ctx.translate(856, H - 92); ctx.rotate(-.06);
      rr(-52, -6, 104, 56, 9); ctx.fillStyle = '#7c4a21'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, -6, 52, Math.PI, 0); ctx.closePath(); ctx.fillStyle = '#96602c'; ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(-52, -12, 104, 10); ctx.fillRect(-8, -56, 16, 106);
      rr(-15, -14, 30, 36, 7); ctx.fillStyle = '#f59e0b'; ctx.fill();
      circ(0, 2, 7, '#78350f');
      for (var ci = 0; ci < 7; ci++) circ(-40 + ci * 14, -50 - (ci % 3) * 7, 8, ci % 2 ? '#fde047' : '#fbbf24');
      ctx.restore();
      // anchor (left)
      ctx.save(); ctx.translate(138, H - 104); ctx.rotate(.5);
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -58); ctx.lineTo(0, 52); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-34, -34); ctx.lineTo(34, -34); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 18, 46, .25, Math.PI - .25); ctx.stroke();
      circ(0, -70, 15, 'rgba(0,0,0,0)');
      ctx.beginPath(); ctx.arc(0, -70, 15, 0, TAU); ctx.lineWidth = 9; ctx.stroke();
      tri(-46, 34, -66, 62, -24, 60, '#475569'); tri(46, 34, 66, 62, 24, 60, '#475569');
      ctx.restore();
      // corals + anemones + starfish
      function coral(x, y, s, c) {
        ctx.strokeStyle = c; ctx.lineCap = 'round';
        [[0, 0, 0, -62, 15], [0, -30, -30, -66, 11], [0, -38, 30, -74, 11], [-30, -66, -44, -92, 8], [30, -74, 46, -96, 8]].forEach(function (b) {
          seg(x + b[0] * s, y + b[1] * s, x + b[2] * s, y + b[3] * s, c, b[4] * s);
          circ(x + b[2] * s, y + b[3] * s, b[4] * s * .62, shade(c, 1.35));
        });
      }
      coral(66, H - 52, 1.05, '#fb7185'); coral(966, H - 48, .9, '#f472b6');
      coral(318, H - 40, .62, '#fb923c'); coral(712, H - 38, .58, '#c084fc');
      [[196, '#4ade80'], [660, '#facc15'], [352, '#38bdf8']].forEach(function (a, ai) {
        for (var k = 0; k < 9; k++) {
          var sway = reduced ? 0 : Math.sin(t / 520 + k + ai * 2) * 6;
          seg(a[0] + (k - 4) * 7, H - 44, a[0] + (k - 4) * 11 + sway, H - 84 - (k % 3) * 9, a[1], 7);
          circ(a[0] + (k - 4) * 11 + sway, H - 86 - (k % 3) * 9, 5.5, shade(a[1], 1.4));
        }
      });
      [[262, '#fb923c'], [586, '#f472b6'], [760, '#facc15']].forEach(function (sf, si) {
        star(sf[0], H - 36, 24, sf[1], si * .7);
        circ(sf[0], H - 36, 5, shade(sf[1], .7));
      });
      // kelp foreground
      kelp.forEach(function (k) {
        ctx.beginPath();
        var sway = reduced ? 0 : Math.sin(t / 900 + k.ph) * 30;
        ctx.moveTo(k.x - k.w / 2, H);
        ctx.bezierCurveTo(k.x - k.w / 2 + sway * .3, H - k.h * .4, k.x + sway - k.w / 3, H - k.h * .75, k.x + sway, H - k.h);
        ctx.bezierCurveTo(k.x + sway + k.w / 3, H - k.h * .75, k.x + k.w / 2 + sway * .3, H - k.h * .4, k.x + k.w / 2, H);
        ctx.closePath();
        var kg = ctx.createLinearGradient(0, H - k.h, 0, H);
        kg.addColorStop(0, 'rgba(52,199,123,.88)'); kg.addColorStop(1, 'rgba(13,84,54,.95)');
        ctx.fillStyle = kg; ctx.fill();
      });
    }

    /* ---------------- boat + fisherman ---------------- */
    function drawBoat(t, now) {
      var bob = reduced ? 0 : Math.sin(t / 760) * 7;
      var lean = state.pullRate > .05 || now < pullSurgeUntil ? -0.035 : 0;
      ctx.save(); ctx.translate(516, SURF - 18 + bob); ctx.rotate((reduced ? 0 : Math.sin(t / 980) * .016) + lean);
      // wake foam
      ell(0, 34, 236, 20, 'rgba(255,255,255,.5)');
      ell(-150, 40, 90, 13, 'rgba(255,255,255,.45)'); ell(160, 40, 96, 13, 'rgba(255,255,255,.45)');
      // hull
      var hg = ctx.createLinearGradient(0, -34, 0, 44);
      hg.addColorStop(0, '#e05252'); hg.addColorStop(.45, '#c22f3d'); hg.addColorStop(1, '#7c1d2c');
      ctx.beginPath();
      ctx.moveTo(-238, -30); ctx.lineTo(248, -30); ctx.lineTo(196, 38);
      ctx.quadraticCurveTo(0, 62, -186, 38); ctx.closePath(); ctx.fillStyle = hg; ctx.fill();
      ctx.fillStyle = '#f8fafc'; ctx.fillRect(-238, -42, 486, 17);
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(-228, -16, 466, 9);
      // portholes + name
      for (var p = 0; p < 5; p++) {
        circ(-150 + p * 72, 12, 15, '#fef3c7');
        circ(-150 + p * 72, 12, 10.5, '#0e4a6e');
        circ(-154 + p * 72, 8, 3.6, 'rgba(255,255,255,.85)');
      }
      ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff7ed';
      
      // cabin
      rr(-196, -138, 150, 98, 14); ctx.fillStyle = '#f1f5f9'; ctx.fill();
      ctx.fillStyle = '#0e7490'; rr(-208, -154, 174, 24, 11); ctx.fill();
      rr(-178, -120, 48, 44, 9); ctx.fillStyle = '#7dd3fc'; ctx.fill();
      rr(-116, -120, 48, 44, 9); ctx.fillStyle = '#7dd3fc'; ctx.fill();
      ctx.strokeStyle = 'rgba(8,47,73,.5)'; ctx.lineWidth = 4;
      rr(-178, -120, 48, 44, 9); ctx.stroke(); rr(-116, -120, 48, 44, 9); ctx.stroke();
      seg(-154, -120, -154, -76, 'rgba(8,47,73,.4)', 4); seg(-92, -120, -92, -76, 'rgba(8,47,73,.4)', 4);
      // smokestack + puffs
      rr(-66, -176, 40, 66, 8); ctx.fillStyle = '#334155'; ctx.fill();
      ctx.fillStyle = '#f59e0b'; ctx.fillRect(-66, -176, 40, 15);
      if (!reduced) for (var sm = 0; sm < 3; sm++) {
        var sp = ((t / 1500) + sm / 3) % 1;
        ctx.globalAlpha = .5 * (1 - sp);
        circ(-46 + sp * 54, -192 - sp * 58, 13 + sp * 17, '#e2e8f0');
      }
      ctx.globalAlpha = 1;
      // mast + flag + lantern string
      seg(96, -40, 96, -208, '#7c4a21', 11);
      var wave = reduced ? 0 : Math.sin(t / 240) * 7;
      ctx.beginPath(); ctx.moveTo(96, -208);
      ctx.quadraticCurveTo(140, -220 + wave, 182, -202 + wave);
      ctx.quadraticCurveTo(140, -188 + wave, 96, -176); ctx.closePath();
      ctx.fillStyle = '#ff2d78'; ctx.fill();
      star(128, -197 + wave * .6, 11, '#ffffff', .3);
      for (var ln = 0; ln < 6; ln++) {
        var lx = lerp(-196, 96, ln / 5), ly = -146 + Math.sin(ln / 5 * Math.PI) * 26;
        circ(lx, ly, 8, ['#fde047', '#f9a8d4', '#7dd3fc'][ln % 3]);
        circ(lx - 2, ly - 2, 2.6, '#ffffff');
      }
      // life ring
      circ(-216, -84, 27, '#f8fafc'); circ(-216, -84, 15, '#c22f3d');
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-243, -92, 20, 16); ctx.fillRect(-209, -92, 20, 16);
      ctx.fillRect(-224, -111, 16, 20); ctx.fillRect(-224, -77, 16, 20);
      circ(-216, -84, 14, '#f1f5f9');
      // crates + barrels
      rr(150, -84, 52, 44, 6); ctx.fillStyle = '#a16207'; ctx.fill();
      seg(150, -84, 202, -40, '#713f12', 6); seg(202, -84, 150, -40, '#713f12', 6);
      rr(-40, -78, 40, 38, 8); ctx.fillStyle = '#0e7490'; ctx.fill();
      ctx.fillStyle = '#155e75'; ctx.fillRect(-40, -66, 40, 7); ctx.fillRect(-40, -52, 40, 7);

      /* fisherman — leans back + cranks when the crew pulls */
      var pulling = state.pullRate > .05 || now < pullSurgeUntil;
      var crank = pulling && !reduced ? Math.sin(t / 110) : 0;
      ctx.save(); ctx.translate(38, -42); ctx.rotate(pulling ? -.14 : Math.sin(t / 900) * .03);
      // legs + boots
      seg(-8, -6, -18, 0, '#1e3a5f', 17); seg(14, -6, 26, 0, '#1e3a5f', 17);
      ell(-22, 2, 16, 7, '#292524'); ell(31, 2, 16, 7, '#292524');
      // torso: yellow rain jacket
      var jg = ctx.createLinearGradient(0, -104, 0, -8);
      jg.addColorStop(0, '#fde047'); jg.addColorStop(1, '#eab308');
      ctx.beginPath(); ctx.moveTo(-27, -8); ctx.quadraticCurveTo(-33, -78, -16, -102);
      ctx.lineTo(24, -102); ctx.quadraticCurveTo(38, -70, 30, -8); ctx.closePath(); ctx.fillStyle = jg; ctx.fill();
      seg(4, -100, 4, -12, '#a16207', 5);
      circ(4, -84, 4, '#713f12'); circ(4, -62, 4, '#713f12'); circ(4, -40, 4, '#713f12');
      rr(-24, -42, 20, 18, 5); ctx.fillStyle = 'rgba(161,98,7,.55)'; ctx.fill();
      // arms to the reel
      seg(22, -88, 58, -64 + crank * 9, '#eab308', 19);
      seg(18, -72, 52, -46 - crank * 9, '#ca8a04', 17);
      circ(60, -63 + crank * 9, 11, '#f2c29b'); circ(54, -45 - crank * 9, 11, '#e8b088');
      // head: beard, nose, determined eyes, sou'wester hat
      circ(2, -128, 30, '#f2c29b');
      ctx.beginPath(); ctx.arc(2, -114, 27, .15, Math.PI - .15);
      ctx.quadraticCurveTo(2, -76, -25, -114); ctx.closePath(); ctx.fillStyle = '#e7e5e4'; ctx.fill();
      ell(2, -104, 15, 9, '#f5f5f4');
      circ(6, -124, 7, '#e8a87c'); // nose
      var dsFisherMood = state.heat >= 85 ? 'worried' : pulling ? 'excited' : Date.now() - dsLastEventAt > 18000 ? 'sleepy' : 'happy';
      var blink = dsFisherMood === 'sleepy' ? (t % 2800) > 2100 : (t % 3400) > 3250;
      if (blink) { seg(-16, -136, -6, -136, '#292524', 4); seg(14, -136, 24, -136, '#292524', 4); }
      else {
        circ(-11, -136, 5.6, '#ffffff'); circ(19, -136, 5.6, '#ffffff');
        var dsFisherLook = dsFisherMood === 'worried' ? 0 : 2; circ(-11 + dsFisherLook, -135, 3, '#1c1917'); circ(19 + dsFisherLook, -135, 3, '#1c1917');
      }
      if (dsFisherMood === 'worried') { seg(-18, -150, -5, -141, '#d6d3d1', 6); seg(25, -150, 12, -141, '#d6d3d1', 6); }
      else if (dsFisherMood === 'sleepy') { seg(-18, -144, -5, -143, '#d6d3d1', 6); seg(12, -143, 25, -144, '#d6d3d1', 6); }
      else { seg(-18, -147, -5, -143, '#d6d3d1', 6); seg(12, -143, 25, -147, '#d6d3d1', 6); } // brows
      ell(-20, -120, 8, 5.4, 'rgba(244,114,182,.5)'); ell(26, -120, 8, 5.4, 'rgba(244,114,182,.5)');
      if (dsFisherMood === 'sleepy') { ell(4, -104, 7, 9, '#7c2d12'); }
      else if (dsFisherMood === 'worried') { ctx.beginPath(); ctx.arc(4, -98, 8, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 4; ctx.stroke(); }
      else if (dsFisherMood === 'excited') { ell(4, -104, 9, 11, '#7c2d12'); ell(4, -99, 5, 4, '#f472b6'); }
      else { ctx.beginPath(); ctx.arc(4, -108, 9, .3, Math.PI - .6); ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 4; ctx.stroke(); } // grin in beard
      ell(2, -152, 46, 13, '#facc15'); // hat brim
      ctx.beginPath(); ctx.arc(2, -152, 30, Math.PI, 0); ctx.closePath(); ctx.fillStyle = '#fde047'; ctx.fill();
      ctx.fillStyle = '#0e7490'; ctx.fillRect(-28, -160, 60, 10);
      ctx.restore();

      // crane + winch reel (spins while pulling)
      seg(120, -40, 196, -196, '#475569', 15);
      seg(196, -196, 196, -168, '#475569', 10);
      seg(96, -150, 188, -192, '#64748b', 6);
      if (pulling && !reduced) reelAngle += .24;
      ctx.save(); ctx.translate(128, -58); ctx.rotate(reelAngle);
      circ(0, 0, 27, '#334155'); circ(0, 0, 19, '#94a3b8');
      for (var sp2 = 0; sp2 < 4; sp2++) seg(0, 0, Math.cos(sp2 * Math.PI / 2) * 18, Math.sin(sp2 * Math.PI / 2) * 18, '#334155', 6);
      circ(0, 0, 7, '#f59e0b');
      ctx.restore();
      // seagull on the mast
      ctx.save(); ctx.translate(96, -222);
      ell(0, 0, 21, 13, '#f8fafc'); circ(17, -11, 10, '#f8fafc');
      tri(25, -12, 40, -8, 25, -5, '#f59e0b');
      circ(19, -13, 2.8, '#1c1917');
      ell(-4, -3, 15, 8, '#cbd5e1');
      tri(-18, -2, -36, -9, -20, 5, '#94a3b8');
      seg(-2, 12, -2, 22, '#f59e0b', 4); seg(7, 12, 7, 22, '#f59e0b', 4);
      ctx.restore();
      ctx.restore();
      return { tipX: 516 + 196, tipY: SURF - 18 + bob - 172, bob: bob };
    }

    /* ---------------- the monster ---------------- */
    function drawMonster(t, now, mx, my, s) {
      var stunned = now < state.stunUntil;
      var caught = state.phase === 'caught';
      var snapped = state.phase === 'snapped';
      var angry = state.heat >= 65 && state.phase === 'fishing';
      var scared = now < dsMoodUntil && dsMoodOverride === 'scared';
      var sleepy = !stunned && !caught && !angry && Date.now() - dsLastEventAt > 18000;
      var struggle = (state.pullRate > .05 || now < pullSurgeUntil) && !stunned;
      var wob = reduced ? 0 : Math.sin(t / 620) * .022 + (struggle ? Math.sin(t / 90) * .02 : 0);
      var squash = 1 + (reduced ? 0 : Math.sin(t / 540) * .018);
      if (now < dsAnticipateUntil && !reduced) squash += Math.sin((dsAnticipateUntil - now) / 650 * Math.PI) * .07; // anticipation crouch

      // glow aura (bioluminescence, stronger in the deep)
      var depthFrac = clamp(state.depth / Math.max(1, SETTINGS.startDepth), 0, 1.6);
      var ag = ctx.createRadialGradient(mx, my, 40, mx, my, 330 * s);
      ag.addColorStop(0, 'rgba(192,132,252,' + (.16 + depthFrac * .14) + ')');
      ag.addColorStop(1, 'rgba(192,132,252,0)');
      ctx.fillStyle = ag; ctx.fillRect(mx - 340 * s, my - 340 * s, 680 * s, 680 * s);

      ctx.save(); ctx.translate(mx, my); ctx.rotate(wob); ctx.scale(s * squash, s / squash);
      if (stunned) ctx.filter = 'saturate(.45) brightness(1.12)';

      /* tentacles behind body */
      var tentCols = ['#8b4fa8', '#7c3f9c', '#9a5cb4', '#71388f'];
      for (var k = 0; k < 8; k++) {
        var side = k < 4 ? -1 : 1, idx = k % 4;
        var bx = side * (38 + idx * 37), by = 108 - idx * 10;
        var reach = 132 + idx * 38, droop = 150 + idx * 26;
        var wavePh = t / (stunned || sleepy ? 2400 : 460) + k * 1.35;
        var sway = reduced ? 0 : Math.sin(wavePh) * (stunned ? 7 : 30);
        var lift = struggle && !reduced ? Math.sin(t / 150 + k * 2) * 26 : 0;
        var waveArm = snapped && k === 7; // waves goodbye on snap
        var pts = [];
        for (var segI = 0; segI <= 12; segI++) {
          var f = segI / 12;
          var px = bx + side * reach * Math.pow(f, .8) + Math.sin(f * 4.2 + wavePh) * 30 * f;
          var py = by + droop * Math.sin(f * Math.PI * .58) - lift * f + Math.cos(f * 3.4 + wavePh) * 17 * f - Math.pow(f, 3) * 58;
          if (waveArm) { px = bx + side * (60 + f * 130) + Math.sin(t / 180) * 34 * f; py = by - f * 190; }
          pts.push([px + sway * f, py]);
        }
        for (segI = 0; segI < 12; segI++) {
          var wdt = lerp(50, 14, segI / 12);
          seg(pts[segI][0], pts[segI][1], pts[segI + 1][0], pts[segI + 1][1], tentCols[k % 4], wdt);
        }
        // suckers
        for (segI = 2; segI < 12; segI += 2) {
          circ(pts[segI][0], pts[segI][1] + lerp(15, 5, segI / 12), lerp(9.5, 4.5, segI / 12), 'rgba(253,224,240,.88)');
          circ(pts[segI][0], pts[segI][1] + lerp(15, 5, segI / 12), lerp(4.6, 2.2, segI / 12), 'rgba(190,90,160,.75)');
        }
        circ(pts[12][0], pts[12][1], 8, shade(tentCols[k % 4], 1.25));
      }

      /* mantle / head */
      var hg2 = ctx.createRadialGradient(-58, -104, 30, 0, -10, 250);
      hg2.addColorStop(0, '#e9a8c8'); hg2.addColorStop(.38, '#c26bb0');
      hg2.addColorStop(.72, '#8b4fa8'); hg2.addColorStop(1, '#5b2f7d');
      ctx.beginPath();
      ctx.moveTo(-146, 92);
      ctx.bezierCurveTo(-192, -24, -148, -172, -52, -204);
      ctx.quadraticCurveTo(0, -224, 52, -204);
      ctx.bezierCurveTo(148, -172, 192, -24, 146, 92);
      ctx.quadraticCurveTo(96, 148, 0, 146);
      ctx.quadraticCurveTo(-96, 148, -146, 92);
      ctx.closePath(); ctx.fillStyle = hg2; ctx.fill();
      ctx.strokeStyle = 'rgba(66,28,96,.55)'; ctx.lineWidth = 5; ctx.stroke();
      // belly shade + spots + glow dots
      ell(0, 96, 118, 46, 'rgba(253,224,240,.30)');
      [[-104, -118, 17], [-132, -38, 13], [112, -128, 15], [136, -30, 12], [-70, -168, 11], [76, -172, 10], [-142, 40, 11], [144, 44, 11]].forEach(function (sp3) {
        ell(sp3[0], sp3[1], sp3[2], sp3[2] * .78, 'rgba(91,47,125,.42)');
      });
      for (var gd = 0; gd < 12; gd++) {
        var ga2 = gd / 12 * TAU;
        ctx.globalAlpha = .45 + .55 * Math.abs(Math.sin(t / 640 + gd * 1.4));
        circ(Math.cos(ga2) * 148, -30 + Math.sin(ga2) * 128, 5.4, '#67e8f9');
      }
      ctx.globalAlpha = 1;
      ell(-64, -150, 56, 30, 'rgba(255,255,255,.34)'); // sheen
      // side fins / ears
      [-1, 1].forEach(function (sd) {
        var flap = reduced ? 0 : Math.sin(t / 380 + (sd > 0 ? 1.6 : 0)) * 12;
        ctx.beginPath();
        ctx.moveTo(sd * 148, -96);
        ctx.quadraticCurveTo(sd * 216, -128 + flap, sd * 224, -52 + flap);
        ctx.quadraticCurveTo(sd * 190, -18, sd * 152, -30);
        ctx.closePath(); ctx.fillStyle = '#a55bb8'; ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sd * 158, -84);
        ctx.quadraticCurveTo(sd * 200, -102 + flap, sd * 204, -58 + flap);
        ctx.quadraticCurveTo(sd * 180, -38, sd * 158, -44);
        ctx.closePath(); ctx.fillStyle = 'rgba(249,168,212,.75)'; ctx.fill();
      });
      // little crown of barnacles + starfish pal
      [[-38, -206, 15], [-8, -216, 18], [24, -208, 14]].forEach(function (bn) {
        circ(bn[0], bn[1], bn[2], '#e7e5e4'); circ(bn[0], bn[1], bn[2] * .55, '#a8a29e');
        circ(bn[0], bn[1], bn[2] * .28, '#57534e');
      });
      star(104, -166, 23, '#fb923c', .5 + (reduced ? 0 : Math.sin(t / 700) * .12));
      circ(104, -166, 4.6, '#9a3412');
      circ(97, -170, 2.4, '#431407'); circ(111, -170, 2.4, '#431407');

      /* face */
      var blink = !stunned && !caught && (sleepy ? (t % 2800) > 2100 : (t % 3100) > 2950);
      var lookX = dsLookTarget === 'bomb' ? 7 : dsLookTarget === 'sub' ? -7 : clamp((712 - mx) / 90, -7, 7);
      var lookY = dsLookTarget === 'surface' || state.depth <= 20 ? -11 : dsLookTarget === 'bomb' ? -3 : -8; // eyes track boat / bomb / sub
      [-62, 62].forEach(function (ex) {
        if (caught) { // happy closed arcs
          ctx.beginPath(); ctx.arc(ex, -62, 27, Math.PI * 1.08, Math.PI * 1.92);
          ctx.strokeStyle = '#2e1065'; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.stroke();
          return;
        }
        if (stunned) { // X X eyes
          seg(ex - 21, -88, ex + 21, -46, '#2e1065', 11);
          seg(ex + 21, -88, ex - 21, -46, '#2e1065', 11);
          return;
        }
        ell(ex, -66, 37, blink ? 5 : 41, '#ffffff');
        if (!blink) {
          var ig = ctx.createRadialGradient(ex + lookX, -72 + lookY, 3, ex + lookX, -66 + lookY, 24);
          ig.addColorStop(0, '#7dd3fc'); ig.addColorStop(.55, '#2563eb'); ig.addColorStop(1, '#172554');
          circ(ex + lookX, -66 + lookY, 21, ig);
          circ(ex + lookX, -66 + lookY, 10.5, '#0b1026');
          circ(ex + lookX - 7, -76 + lookY, 5.6, '#ffffff');
          circ(ex + lookX + 8, -56 + lookY, 3, 'rgba(255,255,255,.9)');
        }
        // lashes
        for (var la = -1; la <= 1; la++) {
          seg(ex + la * 24, -102, ex + la * 31, -118, '#2e1065', 6);
        }
      });
      // brows: angry / worried / relaxed
      ctx.strokeStyle = '#4a2066'; ctx.lineWidth = 11; ctx.lineCap = 'round';
      if (angry || scared) {
        seg(-102, -138, -34, -116, '#4a2066', 11); seg(102, -138, 34, -116, '#4a2066', 11);
      } else if (sleepy) {
        seg(-100, -124, -36, -120, '#4a2066', 10); seg(100, -124, 36, -120, '#4a2066', 10);
      } else if (stunned) {
        seg(-100, -122, -36, -134, '#4a2066', 10); seg(100, -122, 36, -134, '#4a2066', 10);
      } else {
        ctx.beginPath(); ctx.arc(-62, -108, 40, Math.PI * 1.18, Math.PI * 1.72); ctx.stroke();
        ctx.beginPath(); ctx.arc(62, -108, 40, Math.PI * 1.28, Math.PI * 1.82); ctx.stroke();
      }
      // cheeks + nostrils
      ell(-116, -6, 27, 16, 'rgba(255,110,160,.55)'); ell(116, -6, 27, 16, 'rgba(255,110,160,.55)');
      circ(-15, -24, 4.6, 'rgba(74,32,102,.7)'); circ(15, -24, 4.6, 'rgba(74,32,102,.7)');
      /* mouth */
      if (sleepy) {
        ell(0, 34, 24, 30, '#4a1030');
        ell(0, 52, 15, 12, '#f472b6'); // yawn
      } else if (stunned) {
        ell(0, 34, 30, 24, '#4a1030');
        ell(0, 52, 19, 15, '#f472b6'); // tongue out
        seg(0, 42, 0, 62, 'rgba(190,24,93,.6)', 4);
      } else if (caught) {
        ctx.beginPath(); ctx.arc(0, 6, 52, .12, Math.PI - .12);
        ctx.quadraticCurveTo(0, 74, -52, 18); ctx.closePath(); ctx.fillStyle = '#4a1030'; ctx.fill();
        ell(0, 44, 30, 15, '#f472b6');
        tri(-40, 16, -24, 16, -32, 40, '#ffffff'); tri(24, 16, 40, 16, 32, 40, '#ffffff');
      } else if (angry || struggle) {
        ell(0, 30, 46, 34, '#4a1030');
        ell(0, 50, 28, 14, '#e11d63');
        tri(-42, 6, -24, 2, -33, 30, '#ffffff'); tri(24, 2, 42, 6, 33, 30, '#ffffff');
        tri(-14, 58, 2, 60, -6, 38, '#ffffff'); tri(14, 60, 28, 56, 20, 38, '#ffffff');
      } else {
        ctx.beginPath(); ctx.arc(0, 0, 56, .18, Math.PI - .18);
        ctx.quadraticCurveTo(0, 74, -56, 16); ctx.closePath(); ctx.fillStyle = '#4a1030'; ctx.fill();
        ell(0, 46, 32, 15, '#f472b6');
        tri(-44, 14, -26, 14, -35, 42, '#ffffff'); tri(26, 14, 44, 14, 35, 42, '#ffffff');
      }
      ctx.filter = 'none';
      ctx.restore();

      // dizzy stars orbiting when stunned
      if (stunned) {
        for (var ds = 0; ds < 5; ds++) {
          var da = t / 420 + ds * TAU / 5;
          star(mx + Math.cos(da) * 150 * s, my - 196 * s + Math.sin(da) * 30 * s, 19, '#fde047', da);
        }
      }
      // ink cloud
      if (now < inkUntil) {
        ctx.globalAlpha = .5 * clamp((inkUntil - now) / 900, 0, 1);
        for (var ik = 0; ik < 9; ik++) {
          circ(mx + Math.cos(ik * 2.4) * (60 + ik * 17), my + 60 + Math.sin(ik * 1.9) * 56, 34 + ik * 6, '#1e1b3a');
        }
        ctx.globalAlpha = 1;
      }
      // name plate
      var label = stunned ? '★ STUNNED ★' : caught ? '♥ CAUGHT ♥' : sleepy ? '💤 THE MONSTER' : scared ? '😱 THE MONSTER' : 'THE MONSTER';
      ctx.font = '900 27px system-ui, sans-serif';
      var tw = ctx.measureText(label).width + 44;
      var ly = clamp(my + 252 * s, 0, H - 56);
      rr(mx - tw / 2, ly, tw, 44, 22);
      ctx.fillStyle = 'rgba(30,10,52,.82)'; ctx.fill();
      ctx.strokeStyle = stunned ? '#fde047' : '#c084fc'; ctx.lineWidth = 3; ctx.stroke();
      ctx.textAlign = 'center'; ctx.fillStyle = stunned ? '#fde047' : '#e9d5ff';
      ctx.fillText(label, mx, ly + 31);
    }

    /* ---------------- line, bomb, sub, gauge ---------------- */
    function drawLine(t, now, tip, mx, my) {
      if (state.phase === 'snapped') return; // broken
      var hx = mx + 30, hy = my - 196; // hook at monster's crown
      var heatK = clamp(state.heat / 100, 0, 1);
      var col = heatK < .5 ? '#f8fafc' : heatK < .78 ? '#fbbf24' : '#ef4444';
      if (now < coolUntil) col = '#7dd3fc';
      var vib = state.heat >= 72 && !reduced ? Math.sin(t / 34) * (state.heat >= 85 ? 7 : 4) : 0;
      var sag = clamp((hy - tip.tipY) * .05, 8, 42) * (1 - heatK * .7);
      ctx.save();
      ctx.shadowColor = col; ctx.shadowBlur = 8 + heatK * 16;
      ctx.beginPath(); ctx.moveTo(tip.tipX, tip.tipY);
      ctx.quadraticCurveTo((tip.tipX + hx) / 2 + vib, (tip.tipY + hy) / 2 + sag, hx + vib, hy);
      ctx.strokeStyle = col; ctx.lineWidth = 5 + heatK * 2.4 + (state.heat >= 85 && !reduced ? Math.sin(t / 90) * 1.2 : 0); ctx.stroke();
      ctx.restore();
      // hook + lure sparkle
      ctx.beginPath(); ctx.arc(hx + vib, hy + 13, 15, Math.PI * .9, Math.PI * 2.25);
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.stroke();
      tri(hx + vib - 13, hy + 2, hx + vib - 26, hy - 12, hx + vib - 4, hy - 8, '#e2e8f0');
      if ((t % 900) < 160) star(hx + vib + 20, hy - 12, 13, '#fef9c3', t / 300);
      // cooling steam / snow along the line
      if (now < coolUntil && Math.random() < .75) {
        var f = Math.random();
        particles.push({ x: lerp(tip.tipX, hx, f) + (Math.random() - .5) * 26, y: lerp(tip.tipY, hy, f),
          vx: (Math.random() - .5) * .6, vy: -.8 - Math.random(), life: 0, max: 55,
          size: 8 + Math.random() * 8, color: '#e0f2fe', shape: 'steam', rot: 0 });
      }
      // heat smoke wisps
      if (state.heat >= 72 && Math.random() < .4) {
        var f2 = .25 + Math.random() * .6;
        particles.push({ x: lerp(tip.tipX, hx, f2), y: lerp(tip.tipY, hy, f2),
          vx: .5, vy: -1.1, life: 0, max: 60, size: 9 + Math.random() * 9,
          color: 'rgba(148,163,184,.8)', shape: 'steam', rot: 0 });
      }
    }
    function drawBomb(t, now, mx, my) {
      if (!bombAnim) return;
      var p = (now - bombAnim.start) / 1500;
      if (p >= 1) { bombAnim = null; return; }
      if (p < .48) { // falling with fins + blinking light
        var f = p / .48, bx = lerp(712, mx + 150, f), by = lerp(60, my - 60, f * f);
        ctx.save(); ctx.translate(bx, by); ctx.rotate(.5 + f * .7);
        ell(0, 0, 30, 44, '#334155'); ell(-9, -14, 11, 20, 'rgba(255,255,255,.35)');
        tri(-24, -34, -48, -62, -8, -44, '#ef4444'); tri(24, -34, 48, -62, 8, -44, '#ef4444');
        ctx.fillStyle = '#fbbf24'; ctx.fillRect(-30, 6, 60, 13);
        circ(0, -16, 8, (t % 260) < 130 ? '#ef4444' : '#7f1d1d');
        ctx.restore();
        if (Math.random() < .8) particles.push({ x: bx, y: by - 40, vx: (Math.random() - .5), vy: -1, life: 0, max: 40, size: 7, color: '#e0f2fe', shape: 'bubble', rot: 0 });
      } else if (!bombAnim.boom) {
        bombAnim.boom = true; inkUntil = now + 1300; shakeUntil = now + 600;
        rings.push({ x: mx + 150, y: my - 60, r: 24, max: 300, color: '#bae6fd', life: 0 });
        rings.push({ x: mx + 150, y: my - 60, r: 10, max: 210, color: '#fde047', life: 0 });
        burst(mx + 150, my - 60, ['#e0f2fe', '#7dd3fc', '#fde047', '#ffffff'], 52, 8, 70, 9, 'drop');
        popup(mx, my - 300, '💣 STUNNED!', '#fde047', 58);
      }
    }
    function drawSub(t, now, my) {
      if (!subAnim) return;
      var p = (now - subAnim.start) / 2600;
      if (p >= 1) { subAnim = null; return; }
      var sx = lerp(-240, W + 240, p), sy = clamp(my - 272, 392, H - 320) + Math.sin(t / 500) * 12;
      // spotlight cone toward monster
      var cg = ctx.createLinearGradient(sx + 150, sy, 516, my);
      cg.addColorStop(0, 'rgba(254,240,138,.4)'); cg.addColorStop(1, 'rgba(254,240,138,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.moveTo(sx + 150, sy - 16); ctx.lineTo(516 + 90, my + 60);
      ctx.lineTo(516 - 110, my + 40); ctx.closePath(); ctx.fill();
      var dsSubPop = p < .18 ? .55 + (p / .18) * .55 : 1;
      ctx.save(); ctx.translate(sx, sy); ctx.scale(dsSubPop, dsSubPop);
      // hull
      var hg3 = ctx.createLinearGradient(0, -52, 0, 52);
      hg3.addColorStop(0, '#fde047'); hg3.addColorStop(.55, '#f59e0b'); hg3.addColorStop(1, '#b45309');
      ctx.beginPath(); ctx.ellipse(0, 0, 168, 54, 0, 0, TAU); ctx.fillStyle = hg3; ctx.fill();
      ctx.strokeStyle = 'rgba(120,53,15,.6)'; ctx.lineWidth = 4; ctx.stroke();
      tri(-158, 0, -212, -46, -206, 0, '#d97706'); tri(-158, 0, -212, 46, -206, 0, '#b45309');
      // conning tower + periscope
      rr(-52, -92, 96, 48, 16); ctx.fillStyle = '#f59e0b'; ctx.fill();
      seg(8, -92, 8, -128, '#92400e', 13); seg(8, -128, 44, -128, '#92400e', 13);
      circ(50, -128, 10, '#0e4a6e');
      // portholes with crew faces
      for (var p2 = 0; p2 < 4; p2++) {
        var px = -96 + p2 * 62;
        circ(px, -4, 24, '#fef3c7'); circ(px, -4, 18, '#0e4a6e');
        circ(px, 2, 11, ['#f2c29b', '#8d5524', '#ffdbac', '#c68642'][p2]);
        circ(px - 2, 0, 2.2, '#1c1917'); circ(px + 6, 0, 2.2, '#1c1917'); // crew eyes on the monster
        ctx.beginPath(); ctx.arc(px, 4, 5.5, .3, Math.PI - .3); ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 2.4; ctx.stroke();
        ctx.beginPath(); ctx.arc(px, -3, 11, Math.PI, 0); ctx.fillStyle = ['#1a1a1a', '#111111', '#7c2d12', '#3b2f2f'][p2]; ctx.fill();
      }
      ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#78350f';
      ctx.fillText('RESCUE', 30, 40);
      // propeller + bubbles
      ctx.save(); ctx.translate(-196, 0); ctx.rotate(reduced ? 0 : t / 46);
      ell(0, -30, 10, 32, '#92400e'); ell(0, 30, 10, 32, '#92400e');
      ctx.restore();
      ctx.restore();
      if (Math.random() < .9) particles.push({ x: sx - 215, y: sy + (Math.random() - .5) * 50, vx: -2.2, vy: -.7, life: 0, max: 55, size: 6 + Math.random() * 8, color: '#e0f2fe', shape: 'bubble', rot: 0 });
      if (!subAnim.hailed && p > .42) { subAnim.hailed = true; popup(516, 300, '🚢 RESCUE SUB!', '#fde68a', 54); }
    }
    function drawGauge(now) {
      var gx = W - 66, gy = 314, gh = H - 314 - 120;
      rr(gx, gy, 34, gh, 17); ctx.fillStyle = 'rgba(2,16,32,.66)'; ctx.fill();
      ctx.strokeStyle = 'rgba(186,230,253,.5)'; ctx.lineWidth = 3; ctx.stroke();
      var maxD = Math.max(SETTINGS.startDepth, state.depth, 1);
      var frac = clamp(state.depth / maxD, 0, 1);
      var fillH = gh * (1 - frac);
      ctx.save(); rr(gx, gy, 34, gh, 17); ctx.clip();
      var fg = ctx.createLinearGradient(0, gy + gh - fillH, 0, gy + gh);
      fg.addColorStop(0, '#7dd3fc'); fg.addColorStop(1, '#0369a1');
      ctx.fillStyle = fg; ctx.fillRect(gx, gy + gh - fillH, 34, fillH);
      ctx.restore();
      ctx.font = '800 20px system-ui, sans-serif'; ctx.textAlign = 'right';
      for (var tk = 0; tk <= 4; tk++) {
        var ty = gy + gh * tk / 4;
        seg(gx - 12, ty, gx, ty, 'rgba(224,242,254,.75)', 3);
        ctx.fillStyle = 'rgba(224,242,254,.85)';
        ctx.fillText(Math.round(maxD * tk / 4) + 'm', gx - 18, ty + 7);
      }
      var my2 = gy + gh * frac;
      var dsGaugePop = state.pullRate > .05 && !reduced ? 1 + Math.sin(now / 120) * .18 : 1;
      tri(gx - 4, my2, gx - 30 * dsGaugePop, my2 - 15 * dsGaugePop, gx - 30 * dsGaugePop, my2 + 15 * dsGaugePop, '#fbbf24');
      circ(gx + 17, my2, 10, '#fbbf24'); circ(gx + 17, my2, 5, '#78350f');
      ctx.font = '900 22px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = '#e0f2fe';
      ctx.fillText('DEPTH', gx + 36, gy - 16);
    }

    /* ---------------- particles / popups / frame ---------------- */
    function drawFx() {
      rings = rings.filter(function (r) {
        r.life++; r.r += (r.max - r.r) * .09 + 3;
        ctx.globalAlpha = clamp(1 - r.r / r.max, 0, 1) * .85;
        ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * .62, 0, 0, TAU);
        ctx.strokeStyle = r.color; ctx.lineWidth = 7; ctx.stroke();
        ctx.globalAlpha = 1;
        return r.r < r.max - 4;
      });
      particles = particles.filter(function (p) {
        p.life++;
        if (p.shape === 'confetti') { p.vy = Math.min(p.vy + .045, 3.6); p.vx += Math.sin(p.life / 9 + p.rot) * .05; p.rot += .12; }
        else if (p.shape === 'bubble' || p.shape === 'heart' || p.shape === 'steam') { p.vx += Math.sin(p.life / 11 + p.rot) * .035; }
        else p.vy += .13;
        p.x += p.vx; p.y += p.vy;
        var a = clamp(1 - p.life / p.max, 0, 1);
        ctx.globalAlpha = a;
        if (p.shape === 'heart') heart(p.x, p.y, p.size / 11, p.color);
        else if (p.shape === 'star') star(p.x, p.y, p.size, p.color, p.rot + p.life / 14);
        else if (p.shape === 'confetti') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore();
        } else if (p.shape === 'bubble') {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.strokeStyle = 'rgba(224,242,254,.85)'; ctx.lineWidth = 2.6; ctx.stroke();
          circ(p.x - p.size * .34, p.y - p.size * .34, p.size * .24, 'rgba(255,255,255,.9)');
        } else if (p.shape === 'steam') {
          ell(p.x, p.y, p.size, p.size * .72, p.color);
        } else if (p.shape === 'drop') {
          ell(p.x, p.y, p.size * .55, p.size, p.color);
        } else circ(p.x, p.y, p.size * .62, p.color);
        ctx.globalAlpha = 1;
        return p.life < p.max && p.y < H + 40;
      });
      popups = popups.filter(function (p) {
        p.life++;
        var a = p.life < 12 ? p.life / 12 : clamp(1 - (p.life - 46) / 22, 0, 1);
        var sc = p.life < 12 ? .7 + p.life / 12 * .42 : 1.12 - Math.min(.12, (p.life - 12) / 90);
        ctx.save(); ctx.translate(p.x, p.y - p.life * .85); ctx.scale(sc, sc);
        ctx.globalAlpha = a;
        ctx.font = '900 ' + p.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(2,24,44,.88)';
        ctx.strokeText(p.text, 0, 0);
        ctx.fillStyle = p.color; ctx.fillText(p.text, 0, 0);
        ctx.restore(); ctx.globalAlpha = 1;
        return p.life < 72;
      });
    }

    function frame(t) {
      var now = Date.now();
      poll(now);
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      if (now < shakeUntil && !reduced) ctx.translate((Math.random() - .5) * 13, (Math.random() - .5) * 10);
      if (now < dsShakeUntil && !reduced) {
        var dsShK = Math.max(0, (dsShakeUntil - now) / 700);
        ctx.translate((Math.random() - .5) * dsShakeMag * 2 * dsShK, (Math.random() - .5) * dsShakeMag * 1.4 * dsShK);
      }

      drawSky(t);
      drawSea(t);
      jellies.forEach(function (j) { drawJelly(j, t); });
      fish.forEach(function (f) { if (f.deep > .45 || f.s >= .82) drawFish(f, t); });
      drawSeabed(t);

      // monster target position from depth
      var maxD = Math.max(SETTINGS.startDepth, state.depth, 1);
      var frac = clamp(state.depth / maxD, 0, 1);
      var targetY = lerp(452, 848, Math.pow(frac, .92));
      if (state.phase === 'caught') targetY = 408;
      if (state.phase === 'snapped') targetY = Math.min(900, monsterY + 2.4);
      monsterY += (targetY - monsterY) * .045;
      var mScale = lerp(1.12, .94, frac);
      var mx = 500 + (reduced ? 0 : Math.sin(t / 1700) * 20);

      var tip = drawBoat(t, now);
      drawSurface(t);
      // splash ring when monster nears the surface
      if (frac < .24 && state.phase === 'fishing') {
        for (var sr = 0; sr < 3; sr++) {
          var rp = ((t / 1300) + sr / 3) % 1;
          ctx.globalAlpha = (1 - rp) * .65;
          ctx.beginPath(); ctx.ellipse(mx, SURF + 16, 90 + rp * 210, 15 + rp * 30, 0, 0, TAU);
          ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 5; ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (Math.random() < .5) particles.push({ x: mx + (Math.random() - .5) * 300, y: SURF + 8, vx: (Math.random() - .5) * 2, vy: -2.6 - Math.random() * 2.4, life: 0, max: 42, size: 7 + Math.random() * 6, color: '#e0f2fe', shape: 'drop', rot: 0 });
      }
      drawLine(t, now, tip, mx, monsterY);
      drawMonster(t, now, mx, monsterY, mScale);
      fish.forEach(function (f) { if (f.deep <= .45 && f.s < .82) drawFish(f, t); });
      drawBomb(t, now, mx, monsterY);
      drawSub(t, now, monsterY);
      drawGauge(now);
      // ambient bubble columns from seabed vents
      if (Math.random() < .35) {
        var vx = [150, 520, 880][Math.floor(Math.random() * 3)];
        particles.push({ x: vx + (Math.random() - .5) * 34, y: H - 70, vx: (Math.random() - .5) * .4, vy: -1.5 - Math.random() * 1.4, life: 0, max: 210, size: 4.5 + Math.random() * 7.5, color: '#e0f2fe', shape: 'bubble', rot: Math.random() * TAU });
      }
      // monster breath bubbles
      if (Math.random() < .22) {
        particles.push({ x: mx + (Math.random() - .5) * 90, y: monsterY - 130, vx: (Math.random() - .5) * .5, vy: -1.7 - Math.random(), life: 0, max: 130, size: 4 + Math.random() * 7, color: '#e0f2fe', shape: 'bubble', rot: Math.random() * TAU });
      }
      // foreground rocks/kelp silhouettes drift opposite the trench walls
      ctx.save(); ctx.globalAlpha = .9; ctx.fillStyle = '#02101f';
      var dsFg = reduced ? 0 : Math.sin(t / 2600) * -18;
      ctx.beginPath(); ctx.moveTo(-30 + dsFg, H); ctx.lineTo(30 + dsFg, H - 190); ctx.lineTo(92 + dsFg, H); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(W + 30 + dsFg, H); ctx.lineTo(W - 36 + dsFg, H - 220); ctx.lineTo(W - 104 + dsFg, H); ctx.closePath(); ctx.fill();
      ctx.restore();
      drawFx();
      // floating score text from the main layer
      dsFloaters = dsFloaters.filter(function (f) { return now - f.at < 1600; });
      dsFloaters.forEach(function (f) {
        var age = (now - f.at) / 1600;
        var pop = age < .16 ? .6 + age / .16 * .55 : 1.15 - Math.min(.15, (age - .16) * .4);
        ctx.save(); ctx.translate(f.x, f.y - age * 112); ctx.scale(pop, pop);
        ctx.globalAlpha = age > .72 ? 1 - (age - .72) / .28 : 1;
        ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(2,24,44,.9)'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0); ctx.restore();
      });
      ctx.restore();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();
})();
