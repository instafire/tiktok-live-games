/* Melon Burst — viewers snap named rubber bands around a giant
   watermelon until it bulges, pinches, cracks and POPS. The band
   that crosses capacity crowns its sender the Popper, photo full
   screen, then a fresh melon rolls on (overflow bands queue onto
   it in arrival order). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '085-melon-burst',
    // No join keyword stated on the page: any comment/like/gift bands.
    // Pin "EVERY COMMENT = A RUBBER BAND".
    capacity: 36,                 // TEST-SHORTENED (real stream: 100 bands)
    bandsPerComment: 1,
    likesPerBand: 10,             // batch of 10 likes = +1 band (last liker)
    bandsSmallGift: 3,
    bandsMediumGift: 10,          // + visible squeeze
    bandsLargeGift: 25,           // + pressure spike on the strain meter
    bandsShare: 2,
    bandsFollow: 5,               // one of them is a GOLD band
    bandApplyMs: 200,             // max ~5 bands/second, queue preserves order
    commentCooldownMs: 1000,      // one band per comment per viewer per 1s
    // Strain milestones (% of capacity): bulge, pinch, cracks.
    milestoneBulge: 50,
    milestonePinch: 75,
    milestoneCracks: 90,
    celebrationMs: 6000,          // popper celebration (real: 10000)
    autoNextMelon: true,          // fresh melon rolls on by itself
    melonSkin: 'classic',         // 'classic' | 'golden' | 'giant' (label/flavour)
    popperPrizeText: '💥🍉 POPPER OF THE MELON 🍉💥',
    helperEnabled: true,          // empty room: AI kitchen helper trickles bands
    helperName: 'Kitchen Helper 🤖',
    helperIdleMs: 6000,           // trickle starts after this long with no band
    helperEveryMs: 2600,          // …then one band this often
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var BAND_COLORS = ['#ef4444', '#f59e0b', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#f97316'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'banding',           // banding -> pop (celebration) -> banding …
      melonNumber: 1,
      bands: [],                  // applied: [{name, photoUrl, gold, color}]
      queue: [],                  // pending bands, arrival order (overflow-safe)
      banders: {},                // name -> {photoUrl, count} this melon
      allTimeBanders: {},         // name -> count across melons (persisted)
      popper: null,               // {name, photoUrl, melon, bands}
      pops: 0,
      milestonesHit: {},          // {bulge, pinch, cracks} this melon
      spikeUntil: 0,              // pressure-spike display window
      lastBandAt: 0,
      lastHelperAt: 0,
      phaseEndsAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0, lastLiker: null,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('📈 MELON STRAIN');
  var $ = function (id) { return document.getElementById(id); };
  $('mb-feed').appendChild(feed.root);
  $('mb-leaderboard').appendChild(board.root);
  $('mb-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('mb-moment').textContent = t; }
  function now() { return Date.now(); }
  function strainPct() {
    return Math.min(100, Math.round(state.bands.length / SETTINGS.capacity * 100));
  }
  function displayStrain() {
    var base = strainPct();
    if (now() < state.spikeUntil) return Math.min(100, base + 9);
    return base;
  }
  function burst(emoji, count) {
    var fx = $('mb-fx');
    var n = count || 7;
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'mb-burst';
          s.textContent = [emoji, '🍉', '💦', '✨'][i % 4];
          s.style.left = (6 + Math.random() * 86) + '%';
          s.style.top = (10 + Math.random() * 55) + '%';
          s.style.fontSize = (44 + Math.random() * 54) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 90);
      })(i);
    }
  }
  function topBanders(limit) {
    return Object.keys(state.banders).map(function (n) {
      return { name: n, photoUrl: state.banders[n].photoUrl, count: state.banders[n].count };
    }).sort(function (a, b) { return b.count - a.count; }).slice(0, limit);
  }

  // ------------------------------------------------------------ bands
  // Every band enters one FIFO queue and is applied at max ~5/second,
  // so bursts never skip the strain build-up and the popper is always
  // the sender whose band actually crossed capacity. Bands queued
  // past the pop simply apply to the next melon.
  function enqueueBands(viewer, count, opts) {
    opts = opts || {};
    for (var i = 0; i < count; i++) {
      state.queue.push({
        name: viewer.name, photoUrl: viewer.photoUrl || '',
        gold: !!opts.gold && i === 0,
        color: BAND_COLORS[(state.bands.length + state.queue.length) % BAND_COLORS.length]
      });
    }
    if (opts.squeeze) squeezeMelon();
    if (opts.spike) state.spikeUntil = now() + 1600;
    renderHud();
  }
  function squeezeMelon() {
    var m = $('mb-melon');
    m.classList.remove('squeeze'); void m.offsetWidth;
    m.classList.add('squeeze');
    setTimeout(function () { m.classList.remove('squeeze'); }, 600);
  }
  function applyNextBand() {
    if (state.phase !== 'banding' || !state.queue.length) return;
    var band = state.queue.shift();
    state.bands.push(band);
    state.lastBandAt = now();
    if (!state.banders[band.name]) {
      state.banders[band.name] = { photoUrl: band.photoUrl, count: 0 };
    }
    state.banders[band.name].count++;
    state.allTimeBanders[band.name] = (state.allTimeBanders[band.name] || 0) + 1;
    var pct = strainPct();
    // Tension audio rises with strain; heartbeat zone under 90%+.
    TikLive.audio.beep(240 + pct * 5, 70);
    setMoment('🎗️ ' + band.name + "'s band snaps on — " + state.bands.length +
      '/' + SETTINGS.capacity + ' bands, ' + pct + '% strain!' +
      (band.gold ? ' ✨ GOLD band!' : ''));
    checkMilestones(pct);
    if (state.bands.length >= SETTINGS.capacity) { popMelon(band); return; }
    appendBand(band, state.bands.length - 1);
    renderHud(); renderLeaderboard();
  }
  function checkMilestones(pct) {
    var stages = [
      ['bulge', SETTINGS.milestoneBulge, '🫧 The melon BULGES between the bands!'],
      ['pinch', SETTINGS.milestonePinch, '😬 PINCHING! The skin caves in at the bands!'],
      ['cracks', SETTINGS.milestoneCracks, '⚡ CRACKS spider across the melon — any band now!!']
    ];
    stages.forEach(function (st) {
      if (pct >= st[1] && !state.milestonesHit[st[0]]) {
        state.milestonesHit[st[0]] = true;
        feed.push({ viewer: null, text: st[2] + ' (' + pct + '% strain)' });
        setMoment(st[2]);
        TikLive.audio.beep(160, 220);
        burst('⚡', 5);
      }
    });
  }
  function popMelon(popperBand) {
    state.phase = 'pop';
    state.pops++;
    state.phaseEndsAt = now() + SETTINGS.celebrationMs;
    state.popper = { name: popperBand.name, photoUrl: popperBand.photoUrl,
      melon: state.melonNumber, bands: state.bands.length };
    $('mb-ceremony-title').textContent = SETTINGS.popperPrizeText;
    $('mb-ceremony-face').innerHTML =
      TikLive.avatarHTML({ name: popperBand.name, photoUrl: popperBand.photoUrl }, 210);
    $('mb-ceremony-sub').textContent = '💥 ' + popperBand.name +
      "'s band POPPED melon #" + state.melonNumber + ' at ' + state.bands.length +
      ' bands!! ' + (state.queue.length
        ? state.queue.length + ' queued bands roll onto the next melon!'
        : 'A fresh melon rolls on next!');
    var medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
    $('mb-ceremony-stand').innerHTML = topBanders(5).map(function (b, i) {
      return '<div class="mb-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="mb-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(b, 56) +
        '<span class="mb-stand-name">' + TikLive.escapeHtml(b.name) + '</span>' +
        '<span class="mb-stand-kg">🎗️ ' + b.count + ' bands</span></div>';
    }).join('');
    $('mb-ceremony').classList.remove('hidden');
    $('mb-last').innerHTML = TikLive.avatarHTML(
      { name: popperBand.name, photoUrl: popperBand.photoUrl }, 52) +
      '<span>💥 <b>' + TikLive.escapeHtml(popperBand.name) + '</b> POPPED melon #' +
      state.melonNumber + ' with band #' + state.bands.length + '!!</span>';
    setMoment('💥 POP!! ' + popperBand.name + ' burst the melon!!');
    feed.push({ viewer: { name: popperBand.name, photoUrl: popperBand.photoUrl },
      text: '💥 POP!! Their band burst melon #' + state.melonNumber + '!!' });
    TikLive.audio.fanfare();
    TikLive.audio.thud();
    burst('💥', 16);
    renderAll(); save();
  }
  function nextMelon() {
    state.phase = 'banding';
    state.melonNumber++;
    state.bands = [];
    state.banders = {};
    state.milestonesHit = {};
    state.spikeUntil = 0;
    state.phaseEndsAt = 0;
    state.lastBandAt = now();
    $('mb-ceremony').classList.add('hidden');
    $('mb-last').textContent = '🍉 Fresh ' + SETTINGS.melonSkin + ' melon #' +
      state.melonNumber + ' on the counter — ' + state.queue.length +
      ' queued bands ready to snap!';
    setMoment('🍉 Melon #' + state.melonNumber + ' — every comment is a band!');
    feed.push({ viewer: null, text: '🍉 Fresh melon #' + state.melonNumber +
      ' — who pops this one?' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var pct = displayStrain();
    $('mb-phase').textContent = state.phase === 'pop' ? '💥 POP!!'
      : pct >= SETTINGS.milestoneCracks ? '⚡ CRACKING'
      : pct >= SETTINGS.milestonePinch ? '😬 PINCHING'
      : pct >= SETTINGS.milestoneBulge ? '🫧 BULGING' : '🎗️ BANDING';
    $('mb-bands').textContent = state.bands.length + '/' + SETTINGS.capacity;
    $('mb-strain').textContent = pct + '%';
    $('mb-melon-no').textContent = '#' + state.melonNumber;
    $('mb-popper').textContent = state.popper ? state.popper.name : '—';
    progress.set(state.bands.length, SETTINGS.capacity);
    progress.setLabel('📈 STRAIN ' + pct + '% — ' +
      Math.max(0, SETTINGS.capacity - state.bands.length) + ' bands to POP');
    var banner = $('mb-banner');
    banner.className = state.phase === 'pop' ? 'pop'
      : pct >= SETTINGS.milestonePinch ? 'straining' : 'banding';
    banner.textContent = state.phase === 'pop'
      ? '💥 POP!! ' + (state.popper ? state.popper.name : '') + ' BURST THE MELON!!'
      : pct >= SETTINGS.milestoneCracks
        ? '⚡ CRACKING — THE NEXT BANDS COULD POP IT!!'
        : '🎗️ SNAP BANDS ON THE MELON — ' + state.bands.length + '/' +
          SETTINGS.capacity + ' bands!';
    $('mb-queue').textContent = state.queue.length
      ? '🎗️ ' + state.queue.length + ' bands queued to snap on…'
      : '🎗️ Comment = your named band snaps on!';
  }
  function bandSpanHTML(band, i) {
    // Bands wrap the melon as tilted rings; deterministic spread so
    // the same band always sits in the same place.
    var tilt = ((i * 37) % 56) - 28;
    var w = 104 - (i % 5) * 3;
    var h = 62 + (i % 4) * 9;
    return '<span class="mb-band' + (band.gold ? ' gold' : '') +
      '" style="width:' + w + '%;height:' + h + '%;border-color:' + band.color +
      ';transform:translate(-50%,-50%) rotate(' + tilt + 'deg)"></span>';
  }
  function tagsHTML() {
    // Name tags on the most recent bands, newest biggest.
    var recent = state.bands.slice(-5);
    return recent.map(function (band, i) {
      var idx = state.bands.length - recent.length + i;
      var angle = (idx * 67) % 360;
      var rad = angle * Math.PI / 180;
      var x = 50 + Math.cos(rad) * 38;
      var y = 50 + Math.sin(rad) * 34;
      var newest = i === recent.length - 1;
      return '<span class="mb-band-tag' + (band.gold ? ' gold' : '') +
        '" style="left:' + x + '%;top:' + y + '%;font-size:' +
        (newest ? 27 : 19) + 'px;opacity:' + (newest ? 1 : 0.75) + '">' +
        (band.gold ? '✨ ' : '🎗️ ') + TikLive.escapeHtml(band.name) + '</span>';
    }).join('');
  }
  function melonStageClass() {
    var pct = strainPct();
    var m = $('mb-melon');
    m.classList.toggle('bulge', pct >= SETTINGS.milestoneBulge && pct < SETTINGS.milestonePinch);
    m.classList.toggle('pinch', pct >= SETTINGS.milestonePinch && pct < SETTINGS.milestoneCracks);
    m.classList.toggle('cracking', pct >= SETTINGS.milestoneCracks);
  }
  function renderMelon() {
    melonStageClass();
    $('mb-band-layer').innerHTML =
      state.bands.map(bandSpanHTML).join('') + tagsHTML();
  }
  // Incremental: append just the new ring + refresh tags, instead of
  // rebuilding every band on every snap (keeps the 5/second queue
  // on schedule even on a busy stream PC).
  function appendBand(band, i) {
    melonStageClass();
    var layer = $('mb-band-layer');
    layer.insertAdjacentHTML('beforeend', bandSpanHTML(band, i));
    var oldTags = layer.querySelectorAll('.mb-band-tag');
    for (var j = 0; j < oldTags.length; j++) oldTags[j].remove();
    layer.insertAdjacentHTML('beforeend', tagsHTML());
  }
  function renderLeaderboard() {
    board.render(topBanders(SETTINGS.leaderboardRows).map(function (b) {
      return { name: b.name, photoUrl: b.photoUrl, value: b.count,
        color: TikLive.colorFor(b.name) };
    }));
  }
  function renderAll() { renderHud(); renderMelon(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ melonNumber: state.melonNumber, pops: state.pops,
      popper: state.popper, allTimeBanders: state.allTimeBanders });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.melonNumber = saved.melonNumber || 1;
    state.pops = saved.pops || 0;
    state.popper = saved.popper || null;
    state.allTimeBanders = saved.allTimeBanders || {};
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (!state.cooldowns.check('band:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
    enqueueBands(ev.viewer, SETTINGS.bandsPerComment);
    feed.push({ viewer: ev.viewer, text: '🎗️ +1 band snaps on!' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.lastLiker = ev.viewer;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerBand);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder -= batches * SETTINGS.likesPerBand;
    enqueueBands(state.lastLiker, batches);
    feed.push({ viewer: ev.viewer, text: '❤️ ' + (batches * SETTINGS.likesPerBand) +
      ' likes = +' + batches + ' band' + (batches > 1 ? 's' : '') + '!' });
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    TikLive.audio.chaChing();
    if (tier === 'small') {
      enqueueBands(ev.viewer, SETTINGS.bandsSmallGift);
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — +' +
        SETTINGS.bandsSmallGift + ' bands!' });
      setMoment('🎁 ' + ev.viewer.name + ' adds ' + SETTINGS.bandsSmallGift + ' bands!');
    } else if (tier === 'medium') {
      enqueueBands(ev.viewer, SETTINGS.bandsMediumGift, { squeeze: true });
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — +' +
        SETTINGS.bandsMediumGift + ' bands and a big SQUEEZE! 😬' });
      setMoment('😬 ' + ev.viewer.name + ' squeezes the melon with ' +
        SETTINGS.bandsMediumGift + ' bands!');
      burst('🎗️', 6);
    } else {
      enqueueBands(ev.viewer, SETTINGS.bandsLargeGift, { squeeze: true, spike: true });
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — +' +
        SETTINGS.bandsLargeGift + ' bands, PRESSURE SPIKE!! 📈' });
      setMoment('📈 PRESSURE SPIKE! ' + ev.viewer.name + ' dumps ' +
        SETTINGS.bandsLargeGift + ' bands on the melon!');
      burst('💥', 8);
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    enqueueBands(ev.viewer, SETTINGS.bandsShare);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — +' + SETTINGS.bandsShare + ' bands!' });
    TikLive.audio.pop();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    enqueueBands(ev.viewer, SETTINGS.bandsFollow, { gold: true });
    feed.push({ viewer: ev.viewer, text: '➕ followed — +' + SETTINGS.bandsFollow +
      ' bands, one GOLD! ✨' });
    setMoment('✨ ' + ev.viewer.name + ' follows — gold band incoming!');
    TikLive.audio.chaChing();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — EVERY COMMENT = A RUBBER BAND! 🍉' });
    burst('✨', 4);
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  state.lastBandAt = bootAt;
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze celebration timer
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      state.lastBandAt += dt;
      return;
    }
    if (state.phase === 'pop' && t >= state.phaseEndsAt) {
      if (SETTINGS.autoNextMelon) nextMelon();
      else { state.phaseEndsAt = t + 3000; }
      return;
    }
    // Empty room: the AI kitchen helper trickles bands so the melon
    // always creeps toward the pop.
    if (SETTINGS.helperEnabled && state.phase === 'banding' && !state.queue.length &&
        t - state.lastBandAt >= SETTINGS.helperIdleMs &&
        t - state.lastHelperAt >= SETTINGS.helperEveryMs) {
      state.lastHelperAt = t;
      enqueueBands({ name: SETTINGS.helperName, photoUrl: '' }, 1);
      feed.push({ viewer: null, text: '🤖 The kitchen helper snaps on a band…' });
    }
    renderHud();
  }, 250);
  // Band application queue: one band per tick, max ~5/second.
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    applyNextBand();
  }, SETTINGS.bandApplyMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🍉 Welcome to Melon Burst! EVERY COMMENT = A RUBBER BAND!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'band it!' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'pop pop pop' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'me next!' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 900 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'its bulging!!' }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'CRACKS!!' }, delayMs: 1100 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'any second now' }, delayMs: 1100 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        melonNumber: state.melonNumber, capacity: SETTINGS.capacity,
        bandsApplied: state.bands.length, bandsQueued: state.queue.length,
        strainPct: strainPct(),
        milestonesHit: Object.keys(state.milestonesHit),
        topBanders: topBanders(5),
        popper: state.popper, pops: state.pops,
        allTimeBanders: state.allTimeBanders,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var keepQueue = [];
      state = freshState();
      state.queue = keepQueue;
      state.lastBandAt = now();
      $('mb-ceremony').classList.add('hidden');
      $('mb-last').textContent = '🍉 Fresh melon on the counter — first band wins the glory race!';
      store.clear();
      setMoment('🍉 Comment anything and your named rubber band snaps onto the melon!');
      renderAll();
    }
  });

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates game logic.
  var mbC = $('mb-canvas'), mbX = mbC.getContext('2d');
  var mbT0 = Date.now(), mbParts = [], mbPrevBands = 0, mbPrevPhase = 'banding';
  var mbPrevMiles = 0, mbSqueezeAt = -9, mbWasSqueeze = false, mbPopAt = -9;
  function mbRR(x, y, w, h, r) { mbX.beginPath(); mbX.moveTo(x + r, y); mbX.arcTo(x + w, y, x + w, y + h, r); mbX.arcTo(x + w, y + h, x, y + h, r); mbX.arcTo(x, y + h, x, y, r); mbX.arcTo(x, y, x + w, y, r); mbX.closePath(); }
  function mbCirc(x, y, r, c) { mbX.fillStyle = c; mbX.beginPath(); mbX.arc(x, y, r, 0, 7); mbX.fill(); }
  function mbEll(x, y, rx, ry, c, rot) { mbX.fillStyle = c; mbX.beginPath(); mbX.ellipse(x, y, rx, ry, rot || 0, 0, 7); mbX.fill(); }
  function mbLine(x1, y1, x2, y2, c, w) { mbX.strokeStyle = c; mbX.lineWidth = w; mbX.lineCap = 'round'; mbX.beginPath(); mbX.moveTo(x1, y1); mbX.lineTo(x2, y2); mbX.stroke(); }
  function mbPill(x, y, text, bg, fg, size) {
    mbX.font = '900 ' + (size || 22) + 'px system-ui,sans-serif';
    var w = mbX.measureText(text).width + 30;
    mbX.fillStyle = 'rgba(0,0,0,.28)'; mbRR(x - w / 2, y - (size || 22) * 0.78 + 4, w, (size || 22) * 1.55, (size || 22) * 0.77); mbX.fill();
    mbX.fillStyle = bg; mbRR(x - w / 2, y - (size || 22) * 0.78, w, (size || 22) * 1.55, (size || 22) * 0.77); mbX.fill();
    mbX.fillStyle = fg; mbX.textAlign = 'center'; mbX.textBaseline = 'middle'; mbX.fillText(text, x, y + 1);
    return w;
  }
  function mbSpawn(x, y, n, colors, kinds, spd) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * (spd || 260);
      mbParts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 190,
        life: 0, max: 0.9 + Math.random() * 1.1, c: colors[i % colors.length],
        kind: kinds[i % kinds.length], s: 6 + Math.random() * 13, rot: Math.random() * 7, vr: (Math.random() - .5) * 11 });
    }
    if (mbParts.length > 420) mbParts.splice(0, mbParts.length - 420);
  }
  function mbDrawParts(dt) {
    mbParts = mbParts.filter(function (p) { return p.life < p.max; });
    mbParts.forEach(function (p) {
      p.life += dt; p.vy += 560 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      var al = Math.max(0, 1 - p.life / p.max);
      mbX.save(); mbX.globalAlpha = al; mbX.translate(p.x, p.y); mbX.rotate(p.rot);
      if (p.kind === 'seed') { mbEll(0, 0, p.s * .42, p.s * .68, '#1f2937'); }
      else if (p.kind === 'drop') { mbEll(0, 0, p.s * .55, p.s * .85, p.c); mbCirc(-p.s * .18, -p.s * .3, p.s * .18, 'rgba(255,255,255,.85)'); }
      else if (p.kind === 'star') { mbX.fillStyle = p.c; mbX.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? p.s * .38 : p.s, a = k * Math.PI / 4; mbX[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } mbX.closePath(); mbX.fill(); }
      else if (p.kind === 'band') { mbX.strokeStyle = p.c; mbX.lineWidth = 6; mbX.beginPath(); mbX.ellipse(0, 0, p.s * 1.5, p.s * .8, 0, 0, 7); mbX.stroke(); }
      else { mbX.fillStyle = p.c; mbX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      mbX.restore();
    });
  }
  function mbFace(x, y, s, mood, t, blinkSeed) {
    // s = face scale (~1). mood: calm|bulge|pinch|crack|joy
    var blink = ((t * 0.45 + blinkSeed) % 3.4) < 0.11;
    var ex = 58 * s, ey = y - 18 * s;
    [-1, 1].forEach(function (d) {
      if (mood === 'joy') { mbX.strokeStyle = '#172554'; mbX.lineWidth = 8 * s; mbX.lineCap = 'round'; mbX.beginPath(); mbX.arc(x + d * ex, ey + 6 * s, 20 * s, Math.PI * 1.12, Math.PI * 1.88); mbX.stroke(); }
      else if (blink || mood === 'pinch') { mbLine(x + d * ex - 19 * s, ey, x + d * ex + 19 * s, ey + (mood === 'pinch' ? -d * 9 * s : 0), '#172554', 8 * s); }
      else {
        var r = (mood === 'crack' ? 25 : 21) * s;
        mbCirc(x + d * ex, ey, r, '#ffffff');
        var gazeM = mood === 'crack' ? Math.sin(t * 9) * 6 * s : Math.sin(t * 1.7 + d) * 3 * s; /* pass2 panicked darting eyes */
        mbCirc(x + d * ex + gazeM, ey + (mood === 'crack' ? -3 : 2) * s, r * .52, '#172554');
        mbCirc(x + d * ex + 5 * s, ey - 5 * s, r * .2, '#ffffff');
      }
      // brows
      var by = ey - 36 * s, tilt = mood === 'crack' ? d * 13 : mood === 'pinch' ? -d * 11 : mood === 'bulge' ? d * 6 : 0;
      mbLine(x + d * ex - 22 * s, by + tilt * s, x + d * ex + 22 * s, by - tilt * s, '#14532d', 8 * s);
    });
    // cheeks (puff with strain)
    var puff = mood === 'calm' ? .45 : mood === 'joy' ? .8 : 1;
    mbEll(x - 104 * s, y + 34 * s, 34 * s * puff + 12 * s, 21 * s * puff + 8 * s, 'rgba(244,114,182,.62)');
    mbEll(x + 104 * s, y + 34 * s, 34 * s * puff + 12 * s, 21 * s * puff + 8 * s, 'rgba(244,114,182,.62)');
    // nose + mouth
    mbEll(x, y + 16 * s, 10 * s, 7 * s, 'rgba(20,83,45,.55)');
    mbX.strokeStyle = '#7f1d1d'; mbX.lineCap = 'round';
    if (mood === 'joy') {
      mbX.fillStyle = '#7f1d1d'; mbX.beginPath(); mbX.arc(x, y + 34 * s, 42 * s, 0.08 * Math.PI, 0.92 * Math.PI); mbX.closePath(); mbX.fill();
      mbEll(x, y + 62 * s, 24 * s, 12 * s, '#f472b6');
      mbX.fillStyle = '#fff'; mbRR(x - 30 * s, y + 34 * s, 60 * s, 13 * s, 6 * s); mbX.fill();
    } else if (mood === 'crack') {
      mbEll(x, y + 52 * s, 27 * s, 33 * s, '#7f1d1d'); mbEll(x, y + 68 * s, 16 * s, 12 * s, '#f472b6');
      mbX.fillStyle = '#fff'; mbRR(x - 20 * s, y + 24 * s, 40 * s, 12 * s, 5 * s); mbX.fill();
    } else if (mood === 'pinch') {
      mbX.lineWidth = 8 * s; mbX.beginPath();
      for (var i = 0; i <= 6; i++) mbX[i ? 'lineTo' : 'moveTo'](x - 42 * s + i * 14 * s, y + 52 * s + (i % 2 ? -8 : 8) * s);
      mbX.stroke();
    } else if (mood === 'bulge') {
      mbEll(x, y + 50 * s, 17 * s, 21 * s, '#7f1d1d'); mbEll(x, y + 60 * s, 9 * s, 7 * s, '#f472b6');
    } else {
      mbX.lineWidth = 8 * s; mbX.beginPath(); mbX.arc(x, y + 28 * s, 38 * s, 0.15 * Math.PI, 0.85 * Math.PI); mbX.stroke();
    }
  }
  function mbFruitPal(x, y, s, kind, t, excited) {
    var bob = Math.abs(Math.sin(t * (excited ? 7 : 2.6) + x)) * (excited ? 26 : 8);
    y -= bob;
    mbEll(x, y + 58 * s, 44 * s, 11 * s, 'rgba(0,0,0,.22)');
    var body = kind === 'orange' ? '#f97316' : kind === 'lemon' ? '#facc15' : kind === 'kiwi' ? '#84cc16' : '#ec4899';
    var dark = kind === 'orange' ? '#c2410c' : kind === 'lemon' ? '#ca8a04' : kind === 'kiwi' ? '#4d7c0f' : '#be185d';
    // feet + arms (waving)
    mbEll(x - 22 * s, y + 56 * s, 17 * s, 9 * s, dark); mbEll(x + 22 * s, y + 56 * s, 17 * s, 9 * s, dark);
    var wave = Math.sin(t * (excited ? 11 : 5) + x) * .55;
    mbLine(x - 38 * s, y + 8 * s, x - 66 * s, y - 26 * s + wave * 20 * s, dark, 13 * s);
    mbLine(x + 38 * s, y + 8 * s, x + 66 * s, y - 26 * s - wave * 20 * s, dark, 13 * s);
    mbCirc(x - 68 * s, y - 28 * s + wave * 20 * s, 11 * s, body); mbCirc(x + 68 * s, y - 28 * s - wave * 20 * s, 11 * s, body);
    // body
    if (kind === 'lemon') mbEll(x, y, 42 * s, 52 * s, body, .25); else mbCirc(x, y, 47 * s, body);
    mbEll(x - 16 * s, y - 20 * s, 17 * s, 11 * s, 'rgba(255,255,255,.45)', -.6);
    if (kind === 'kiwi') { mbCirc(x, y + 4 * s, 30 * s, '#d9f99d'); for (var i = 0; i < 10; i++) { var a = i / 10 * 6.28; mbEll(x + Math.cos(a) * 21 * s, y + 4 * s + Math.sin(a) * 21 * s, 3 * s, 5 * s, '#365314', a); } }
    if (kind === 'orange') for (var j = 0; j < 12; j++) mbCirc(x - 30 * s + (j * 37 % 60) * s, y - 26 * s + (j * 23 % 58) * s, 2.6 * s, 'rgba(194,65,12,.5)');
    // leaf / bow / cap
    if (kind === 'lemon') { mbX.fillStyle = '#ec4899'; mbEll(x - 15 * s, y - 54 * s, 17 * s, 10 * s, '#ec4899', -.5); mbEll(x + 15 * s, y - 54 * s, 17 * s, 10 * s, '#ec4899', .5); mbCirc(x, y - 54 * s, 8 * s, '#be185d'); }
    else { mbLine(x, y - 44 * s, x + 6 * s, y - 60 * s, '#78350f', 7 * s); mbEll(x + 22 * s, y - 60 * s, 20 * s, 10 * s, '#22c55e', -.45); }
    // outfit stripe
    mbX.save(); mbX.beginPath(); mbX.arc(x, y, 47 * s, 0, 7); mbX.clip();
    mbX.fillStyle = kind === 'orange' ? '#0ea5e9' : kind === 'lemon' ? '#a855f7' : '#f97316';
    mbX.fillRect(x - 50 * s, y + 30 * s, 100 * s, 22 * s);
    mbX.fillStyle = 'rgba(255,255,255,.85)'; mbX.fillRect(x - 50 * s, y + 30 * s, 100 * s, 5 * s);
    mbX.restore();
    mbFace(x, y - 2 * s, .34 * s, excited ? 'joy' : 'calm', t, x * .01);
  }
  function mbChefCat(x, y, t, excited, strain) {
    var bob = Math.sin(t * 2.8) * 5 - (excited ? Math.abs(Math.sin(t * 8)) * 20 : 0);
    y += bob;
    mbEll(x, y + 128, 74, 15, 'rgba(0,0,0,.24)');
    // tail
    mbX.strokeStyle = '#f59e0b'; mbX.lineWidth = 17; mbX.lineCap = 'round';
    mbX.beginPath(); mbX.moveTo(x - 48, y + 92); mbX.quadraticCurveTo(x - 108, y + 78, x - 96, y + 6 + Math.sin(t * 3.4) * 14); mbX.stroke();
    mbX.strokeStyle = '#b45309'; mbX.lineWidth = 8;
    mbX.beginPath(); mbX.moveTo(x - 100, y + 34); mbX.lineTo(x - 84, y + 40); mbX.stroke();
    // legs / shoes
    mbLine(x - 24, y + 92, x - 30, y + 122, '#1e3a8a', 24); mbLine(x + 24, y + 92, x + 32, y + 122, '#1e3a8a', 24);
    mbEll(x - 36, y + 128, 24, 11, '#dc2626'); mbEll(x + 40, y + 128, 24, 11, '#dc2626');
    // body: shirt + apron
    mbX.fillStyle = '#0ea5e9'; mbRR(x - 56, y + 6, 112, 96, 34); mbX.fill();
    mbX.fillStyle = '#fff7ed'; mbRR(x - 44, y + 26, 88, 80, 20); mbX.fill();
    mbX.strokeStyle = '#fdba74'; mbX.lineWidth = 4; mbRR(x - 44, y + 26, 88, 80, 20); mbX.stroke();
    mbCirc(x, y + 62, 17, '#dc2626'); mbEll(x - 6, y + 56, 6, 4, 'rgba(255,255,255,.7)', -.6);
    mbLine(x, y + 44, x + 5, y + 36, '#166534', 5);
    mbPill(x, y + 92, 'HELPER', '#fef3c7', '#92400e', 16);
    // arms: one stretched holding a rubber band, other waving / thumbs up
    var reach = Math.sin(t * 3.2) * 8;
    mbLine(x + 48, y + 34, x + 104, y - 6 + reach, '#f59e0b', 22);
    mbCirc(x + 108, y - 8 + reach, 15, '#fff7ed');
    mbX.strokeStyle = '#ef4444'; mbX.lineWidth = 8;
    mbX.beginPath(); mbX.ellipse(x + 128, y - 22 + reach, 30, 17, -.5, 0, 7); mbX.stroke();
    var waveA = excited ? Math.sin(t * 12) * 18 : Math.sin(t * 4) * 7;
    mbLine(x - 48, y + 34, x - 92, y - 38 + waveA, '#f59e0b', 22);
    mbCirc(x - 95, y - 42 + waveA, 15, '#fff7ed');
    // head: ears, face, stripes, whiskers
    mbX.fillStyle = '#f59e0b';
    [[-1], [1]].forEach(function (d) { mbX.beginPath(); mbX.moveTo(x + d[0] * 30, y - 58); mbX.lineTo(x + d[0] * 62, y - 104); mbX.lineTo(x + d[0] * 66, y - 44); mbX.closePath(); mbX.fill();
      mbX.fillStyle = '#fbcfe8'; mbX.beginPath(); mbX.moveTo(x + d[0] * 42, y - 60); mbX.lineTo(x + d[0] * 58, y - 90); mbX.lineTo(x + d[0] * 60, y - 52); mbX.closePath(); mbX.fill(); mbX.fillStyle = '#f59e0b'; });
    mbCirc(x, y - 34, 58, '#fbbf24');
    mbEll(x, y - 8, 34, 25, '#fff7ed');
    [-24, 0, 24].forEach(function (o) { mbLine(x + o, y - 88, x + o * .8, y - 70, '#b45309', 7); });
    [-1, 1].forEach(function (d) {
      mbLine(x + d * 34, y - 16, x + d * 78, y - 24, 'rgba(120,53,15,.75)', 3.5);
      mbLine(x + d * 34, y - 6, x + d * 76, y - 2, 'rgba(120,53,15,.75)', 3.5);
      mbEll(x + d * 38, y - 24, 13, 8, 'rgba(244,114,182,.65)');
    });
    var blink = (t % 3.1) < .1;
    [-1, 1].forEach(function (d) {
      if (excited) { mbX.strokeStyle = '#451a03'; mbX.lineWidth = 6; mbX.beginPath(); mbX.arc(x + d * 24, y - 36, 11, Math.PI * 1.1, Math.PI * 1.9); mbX.stroke(); }
      else if (blink) mbLine(x + d * 24 - 10, y - 42, x + d * 24 + 10, y - 42, '#451a03', 6);
      else { var catLook = strain >= 60 ? 5 : Math.sin(t * 1.1) * 3; mbCirc(x + d * 24 + catLook, y - 42, 10, '#451a03'); mbCirc(x + d * 27 + catLook, y - 46, 3.5, '#fff'); } /* pass2 cat watches melon */
    });
    mbEll(x, y - 22, 8, 6, '#ec4899');
    mbX.strokeStyle = '#9a3412'; mbX.lineWidth = 5; mbX.lineCap = 'round';
    mbX.beginPath(); mbX.arc(x - 9, y - 18, 10, .15 * Math.PI, .9 * Math.PI); mbX.stroke();
    mbX.beginPath(); mbX.arc(x + 9, y - 18, 10, .1 * Math.PI, .85 * Math.PI); mbX.stroke();
    // chef hat
    mbCirc(x - 30, y - 96, 27, '#ffffff'); mbCirc(x + 30, y - 96, 27, '#ffffff'); mbCirc(x, y - 112, 34, '#ffffff');
    mbX.fillStyle = '#f8fafc'; mbRR(x - 46, y - 92, 92, 30, 10); mbX.fill();
    mbX.strokeStyle = '#cbd5e1'; mbX.lineWidth = 3; mbRR(x - 46, y - 92, 92, 30, 10); mbX.stroke();
    mbCirc(x - 14, y - 120, 10, 'rgba(203,213,225,.55)'); mbCirc(x + 18, y - 104, 8, 'rgba(203,213,225,.55)');
    if (strain >= 75 && !excited) { // nervous sweat
      mbEll(x + 66, y - 58 + ((t * 90) % 44), 7, 11, '#38bdf8');
    }
  }
  function mbKitchen(t) {
    var g = mbX.createLinearGradient(0, 0, 0, 1000);
    g.addColorStop(0, '#fef9c3'); g.addColorStop(.42, '#fde68a'); g.addColorStop(.74, '#fdba74'); g.addColorStop(1, '#92400e');
    mbX.fillStyle = g; mbX.fillRect(0, 0, 1032, 1000);
    // wall tiles
    mbX.strokeStyle = 'rgba(180,83,9,.16)'; mbX.lineWidth = 3;
    for (var tx = 0; tx <= 1032; tx += 86) { mbX.beginPath(); mbX.moveTo(tx, 64); mbX.lineTo(tx, 762); mbX.stroke(); }
    for (var ty = 108; ty <= 762; ty += 72) { mbX.beginPath(); mbX.moveTo(0, ty); mbX.lineTo(1032, ty); mbX.stroke(); }
    // sun glow + window (left)
    var sg = mbX.createRadialGradient(150, 240, 20, 150, 240, 330);
    sg.addColorStop(0, 'rgba(255,255,255,.75)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    mbX.fillStyle = sg; mbX.fillRect(0, 60, 520, 620);
    mbX.fillStyle = '#7c2d12'; mbRR(38, 118, 252, 308, 18); mbX.fill();
    var wg = mbX.createLinearGradient(0, 130, 0, 420); wg.addColorStop(0, '#7dd3fc'); wg.addColorStop(1, '#dcfce7');
    mbX.save(); mbRR(54, 134, 220, 276, 12); mbX.clip();
    mbX.fillStyle = wg; mbX.fillRect(54, 134, 220, 276);
    mbCirc(214, 196, 38, '#fde047'); mbCirc(214, 196, 52, 'rgba(253,224,71,.35)');
    mbEll(118, 196, 46, 20, '#ffffff'); mbEll(152, 184, 36, 18, '#ffffff');
    mbEll(96, 392, 120, 42, '#4ade80'); mbEll(238, 404, 110, 38, '#22c55e');
    [[86, 356], [140, 372], [238, 352]].forEach(function (p) { mbLine(p[0], p[1] + 26, p[0], p[1], '#166534', 6); mbCirc(p[0], p[1] - 6, 13, '#ec4899'); mbCirc(p[0], p[1] - 6, 5, '#fde047'); });
    mbX.restore();
    mbLine(164, 134, 164, 410, '#7c2d12', 12); mbLine(54, 272, 274, 272, '#7c2d12', 12);
    // curtains
    [-1, 1].forEach(function (d) {
      var cx = d < 0 ? 54 : 274;
      mbX.fillStyle = '#dc2626'; mbX.beginPath(); mbX.moveTo(cx, 126);
      mbX.quadraticCurveTo(cx - d * 52, 250, cx - d * 8, 386); mbX.lineTo(cx, 386); mbX.closePath(); mbX.fill();
      mbX.fillStyle = 'rgba(255,255,255,.85)';
      for (var i = 0; i < 5; i++) mbCirc(cx - d * (14 + i * 4), 168 + i * 48, 6, 'rgba(255,255,255,.85)');
    });
    mbX.fillStyle = '#92400e'; mbRR(28, 420, 272, 20, 8); mbX.fill();
    // plant on sill
    mbX.fillStyle = '#c2410c'; mbX.beginPath(); mbX.moveTo(238, 420); mbX.lineTo(286, 420); mbX.lineTo(278, 458); mbX.lineTo(246, 458); mbX.closePath(); mbX.fill();
    for (var li = 0; li < 6; li++) { var la = -2.6 + li * .42; mbEll(262 + Math.cos(la) * 30, 402 + Math.sin(la) * 26, 20, 9, li % 2 ? '#16a34a' : '#22c55e', la); }
    // shelf + jars (right)
    mbX.fillStyle = '#92400e'; mbRR(742, 286, 262, 20, 8); mbX.fill(); mbRR(742, 452, 262, 20, 8); mbX.fill();
    mbLine(772, 306, 772, 336, '#78350f', 10); mbLine(974, 306, 974, 336, '#78350f', 10);
    var jars = [[786, '#ef4444', 'JAM'], [862, '#f59e0b', 'HONEY'], [938, '#22c55e', 'MINT']];
    jars.forEach(function (j, i) {
      mbX.fillStyle = 'rgba(255,255,255,.72)'; mbRR(j[0] - 30, 206, 60, 80, 12); mbX.fill();
      mbX.fillStyle = j[1]; mbRR(j[0] - 24, 232, 48, 48, 9); mbX.fill();
      mbX.fillStyle = '#78350f'; mbRR(j[0] - 32, 192, 64, 18, 7); mbX.fill();
      mbPill(j[0], 256, j[2], '#fff7ed', '#7c2d12', 14);
    });
    // plates + mugs lower shelf
    [800, 878, 956].forEach(function (px, i) {
      mbCirc(px, 408, 40, '#f8fafc'); mbCirc(px, 408, 29, ['#bae6fd', '#fbcfe8', '#bbf7d0'][i]); mbCirc(px, 408, 12, '#ffffff');
    });
    // chalkboard sign
    mbX.save(); mbX.translate(872, 150); mbX.rotate(.03);
    mbX.fillStyle = '#78350f'; mbRR(-118, -52, 236, 104, 14); mbX.fill();
    mbX.fillStyle = '#14532d'; mbRR(-106, -40, 212, 80, 10); mbX.fill();
    mbX.fillStyle = '#fef9c3'; mbX.font = '900 30px system-ui,sans-serif'; mbX.textAlign = 'center';
    mbX.fillText('BAND IT!', 0, -4);
    mbX.font = '800 19px system-ui,sans-serif'; mbX.fillStyle = '#bbf7d0';
    mbX.fillText('comment = 1 band', 0, 26);
    mbX.restore();
    // hanging pans (left-mid) + utensils
    mbLine(70, 470, 250, 470, '#78350f', 8);
    [[104, '#94a3b8', 34], [176, '#64748b', 27], [234, '#b45309', 24]].forEach(function (p) {
      mbLine(p[0], 470, p[0], 496, '#475569', 7); mbCirc(p[0], 496 + p[2], p[2], p[1]); mbCirc(p[0], 496 + p[2], p[2] * .68, 'rgba(255,255,255,.35)');
    });
    // pendant lamps
    [330, 702].forEach(function (lx, i) {
      var sway = Math.sin(t * 1.3 + i * 2) * 6;
      mbLine(lx, 64, lx + sway, 148, '#451a03', 6);
      var lg = mbX.createRadialGradient(lx + sway, 196, 8, lx + sway, 196, 150);
      lg.addColorStop(0, 'rgba(253,224,71,.55)'); lg.addColorStop(1, 'rgba(253,224,71,0)');
      mbX.fillStyle = lg; mbX.fillRect(lx - 160, 60, 320, 300);
      mbX.fillStyle = '#dc2626'; mbX.beginPath(); mbX.moveTo(lx + sway - 52, 196); mbX.lineTo(lx + sway + 52, 196); mbX.lineTo(lx + sway + 22, 146); mbX.lineTo(lx + sway - 22, 146); mbX.closePath(); mbX.fill();
      mbCirc(lx + sway, 202, 17, '#fef08a');
    });
    // bunting under banner
    var bunt = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'];
    mbX.strokeStyle = 'rgba(120,53,15,.7)'; mbX.lineWidth = 4; mbX.beginPath();
    mbX.moveTo(0, 78); mbX.quadraticCurveTo(516, 138, 1032, 78); mbX.stroke();
    for (var bi = 0; bi < 15; bi++) {
      var bx = 36 + bi * 68, by = 82 + Math.sin(bi / 14 * Math.PI) * 34;
      mbX.fillStyle = bunt[bi % 5]; mbX.beginPath(); mbX.moveTo(bx - 22, by); mbX.lineTo(bx + 22, by); mbX.lineTo(bx, by + 42); mbX.closePath(); mbX.fill();
    }
    // counter + cabinets
    mbX.fillStyle = '#b45309'; mbX.fillRect(0, 762, 1032, 238);
    var cg = mbX.createLinearGradient(0, 762, 0, 1000); cg.addColorStop(0, '#d97706'); cg.addColorStop(.16, '#b45309'); cg.addColorStop(1, '#78350f');
    mbX.fillStyle = cg; mbX.fillRect(0, 762, 1032, 238);
    mbX.fillStyle = '#f59e0b'; mbX.fillRect(0, 762, 1032, 16);
    mbX.strokeStyle = 'rgba(69,26,3,.35)'; mbX.lineWidth = 4;
    for (var wx = 0; wx < 1032; wx += 128) { mbX.beginPath(); mbX.moveTo(wx, 778); mbX.quadraticCurveTo(wx + 64, 786, wx + 128, 778); mbX.stroke(); }
    [70, 330, 590, 850].forEach(function (dx) {
      mbX.fillStyle = 'rgba(69,26,3,.28)'; mbRR(dx, 846, 190, 126, 16); mbX.fill();
      mbX.strokeStyle = 'rgba(254,215,170,.5)'; mbX.lineWidth = 4; mbRR(dx, 846, 190, 126, 16); mbX.stroke();
      mbCirc(dx + 95, 880, 10, '#fde68a');
    });
  }
  function mbMelonBody(cx, cy, rx, ry, t, mood) {
    mbEll(cx, cy + ry + 26, rx * .92, 30, 'rgba(0,0,0,.28)');
    // cutting board
    mbX.fillStyle = '#d97706'; mbRR(cx - rx - 56, cy + ry - 6, (rx + 56) * 2, 44, 20); mbX.fill();
    mbX.fillStyle = '#b45309'; mbRR(cx - rx - 56, cy + ry + 24, (rx + 56) * 2, 14, 7); mbX.fill();
    mbCirc(cx + rx + 26, cy + ry + 14, 11, '#78350f');
    var g = mbX.createRadialGradient(cx - rx * .38, cy - ry * .42, 40, cx, cy, rx * 1.25);
    g.addColorStop(0, '#86efac'); g.addColorStop(.38, '#22c55e'); g.addColorStop(.78, '#15803d'); g.addColorStop(1, '#14532d');
    mbEll(cx, cy, rx, ry, '#14532d');
    mbX.save(); mbX.beginPath(); mbX.ellipse(cx, cy, rx - 7, ry - 7, 0, 0, 7); mbX.clip();
    mbX.fillStyle = g; mbX.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
    // curved dark stripes
    for (var i = -4; i <= 4; i++) {
      mbX.strokeStyle = i % 2 ? 'rgba(5,46,22,.62)' : 'rgba(5,46,22,.8)';
      mbX.lineWidth = 30 - Math.abs(i) * 2.4; mbX.lineCap = 'round';
      mbX.beginPath();
      mbX.moveTo(cx + i * rx * .24, cy - ry - 10);
      mbX.bezierCurveTo(cx + i * rx * .34, cy - ry * .34, cx + i * rx * .34, cy + ry * .34, cx + i * rx * .24, cy + ry + 10);
      mbX.stroke();
    }
    // pale speckles + bottom shade + top light
    for (var sp = 0; sp < 46; sp++) {
      var sx = cx + Math.sin(sp * 37.7) * rx * .86, sy = cy + Math.cos(sp * 23.3) * ry * .84;
      mbEll(sx, sy, 7, 3.4, 'rgba(220,252,231,.28)', sp);
    }
    var sh = mbX.createLinearGradient(0, cy, 0, cy + ry);
    sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.34)');
    mbX.fillStyle = sh; mbX.fillRect(cx - rx, cy, rx * 2, ry);
    mbEll(cx - rx * .42, cy - ry * .52, rx * .3, ry * .17, 'rgba(255,255,255,.5)', -.55);
    mbEll(cx - rx * .5, cy - ry * .6, rx * .13, ry * .07, 'rgba(255,255,255,.75)', -.55);
    mbX.restore();
    mbX.strokeStyle = '#052e16'; mbX.lineWidth = 9;
    mbX.beginPath(); mbX.ellipse(cx, cy, rx - 4, ry - 4, 0, 0, 7); mbX.stroke();
    // stem + leaf
    mbX.strokeStyle = '#166534'; mbX.lineWidth = 17; mbX.lineCap = 'round';
    mbX.beginPath(); mbX.moveTo(cx + 6, cy - ry + 8); mbX.quadraticCurveTo(cx + 26, cy - ry - 42, cx + 58, cy - ry - 52); mbX.stroke();
    mbEll(cx + 96, cy - ry - 44, 52, 24, '#22c55e', -.5);
    mbEll(cx + 96, cy - ry - 44, 52, 24, 'rgba(0,0,0,0)');
    mbLine(cx + 56, cy - ry - 26, cx + 136, cy - ry - 62, '#15803d', 5);
    mbEll(cx - 62, cy - ry - 18, 38, 18, '#16a34a', .55);
  }
  function mbBands(cx, cy, rx, ry, t) {
    state.bands.forEach(function (band, i) {
      var tilt = (((i * 37) % 56) - 28) * Math.PI / 180;
      var w = rx * (1.04 - (i % 5) * .03), h = ry * (.62 + (i % 4) * .09);
      mbX.save(); mbX.translate(cx, cy); mbX.rotate(tilt);
      if (band.gold) { mbX.shadowColor = 'rgba(250,204,21,.95)'; mbX.shadowBlur = 24; }
      mbX.strokeStyle = 'rgba(0,0,0,.32)'; mbX.lineWidth = 13;
      mbX.beginPath(); mbX.ellipse(0, 5, w, h, 0, 0, 7); mbX.stroke();
      mbX.strokeStyle = band.gold ? '#facc15' : band.color; mbX.lineWidth = 10;
      mbX.beginPath(); mbX.ellipse(0, 0, w, h, 0, 0, 7); mbX.stroke();
      mbX.strokeStyle = 'rgba(255,255,255,.55)'; mbX.lineWidth = 3;
      mbX.beginPath(); mbX.ellipse(0, -3, w, h, 0, Math.PI * 1.08, Math.PI * 1.62); mbX.stroke();
      mbX.restore();
    });
    // recent name tags
    var recent = state.bands.slice(-5);
    recent.forEach(function (band, i) {
      var idx = state.bands.length - recent.length + i;
      var a = (idx * 67 % 360) * Math.PI / 180;
      var x = cx + Math.cos(a) * rx * .94, y = cy + Math.sin(a) * ry * .9;
      x = Math.max(110, Math.min(922, x)); y = Math.max(150, Math.min(800, y));
      var newest = i === recent.length - 1;
      mbX.globalAlpha = newest ? 1 : .82;
      mbPill(x, y, (band.gold ? '★ ' : '') + band.name, band.gold ? '#fef9c3' : '#fff7ed', '#7c2d12', newest ? 27 : 20);
      mbX.globalAlpha = 1;
    });
  }
  function mbCracks(cx, cy, rx, ry, amt) {
    if (amt <= 0) return;
    mbX.strokeStyle = 'rgba(254,249,195,.95)'; mbX.lineCap = 'round';
    var seeds = [[-.55, -.5, .4], [.5, -.62, 2.2], [-.72, .18, 1.1], [.66, .3, 3.4], [-.15, -.78, 5.2], [.2, .72, .9]];
    seeds.slice(0, Math.ceil(amt * seeds.length)).forEach(function (sd, si) {
      var x = cx + sd[0] * rx, y = cy + sd[1] * ry, a = sd[2];
      mbX.lineWidth = 6;
      mbX.beginPath(); mbX.moveTo(x, y);
      for (var k = 0; k < 5; k++) { a += (k % 2 ? .55 : -.5); x += Math.cos(a) * 34; y += Math.sin(a) * 30; mbX.lineTo(x, y); }
      mbX.stroke();
      mbX.lineWidth = 3.5;
      mbX.beginPath(); mbX.moveTo(x, y); mbX.lineTo(x + Math.cos(a + 1) * 42, y + Math.sin(a + 1) * 38); mbX.stroke();
      // red flesh peeking
      mbEll(cx + sd[0] * rx, cy + sd[1] * ry, 15, 9, 'rgba(239,68,68,.85)', sd[2]);
    });
  }
  function mbSlice(x, y, s, rot) {
    mbX.save(); mbX.translate(x, y); mbX.rotate(rot);
    mbX.fillStyle = '#15803d'; mbX.beginPath(); mbX.arc(0, 0, 62 * s, 0, Math.PI); mbX.closePath(); mbX.fill();
    mbX.fillStyle = '#dcfce7'; mbX.beginPath(); mbX.arc(0, 0, 53 * s, 0, Math.PI); mbX.closePath(); mbX.fill();
    mbX.fillStyle = '#ef4444'; mbX.beginPath(); mbX.arc(0, 0, 46 * s, 0, Math.PI); mbX.closePath(); mbX.fill();
    mbEll(-16 * s, 18 * s, 16 * s, 8 * s, 'rgba(255,255,255,.4)', -.4);
    [[-26, 14], [-6, 28], [16, 16], [30, 30], [2, 10]].forEach(function (p) { mbEll(p[0] * s, p[1] * s, 4 * s, 6.5 * s, '#1f2937', .3); });
    mbX.restore();
  }
  function mbHalf(x, y, s, rot, flip) {
    mbX.save(); mbX.translate(x, y); mbX.rotate(rot); mbX.scale(flip * s, s);
    mbEll(0, 86, 150, 22, 'rgba(0,0,0,.26)');
    mbX.fillStyle = '#14532d'; mbX.beginPath(); mbX.ellipse(0, 0, 168, 128, 0, 0, 7); mbX.fill();
    mbX.fillStyle = '#22c55e'; mbX.beginPath(); mbX.ellipse(0, 0, 158, 118, 0, 0, 7); mbX.fill();
    mbX.fillStyle = '#dcfce7'; mbX.beginPath(); mbX.ellipse(14, 0, 132, 102, 0, 0, 7); mbX.fill();
    var g = mbX.createRadialGradient(30, -30, 16, 20, 0, 150);
    g.addColorStop(0, '#fca5a5'); g.addColorStop(.45, '#ef4444'); g.addColorStop(1, '#b91c1c');
    mbX.fillStyle = g; mbX.beginPath(); mbX.ellipse(20, 0, 120, 92, 0, 0, 7); mbX.fill();
    for (var i = 0; i < 17; i++) {
      var sx2 = Math.sin(i * 12.9898) * 80, sy2 = Math.sin(i * 78.233) * 64;
      if ((sx2 - 20) * (sx2 - 20) / 12100 + sy2 * sy2 / 6400 < .92)
        mbEll(sx2 + 20, sy2, 6, 9.5, '#1f2937', i * .7);
    }
    mbEll(-8, -44, 44, 17, 'rgba(255,255,255,.42)', -.5);
    // jagged rind teeth on cut edge
    mbX.fillStyle = '#dcfce7';
    for (var k = 0; k < 7; k++) { var ty = -84 + k * 28; mbX.beginPath(); mbX.moveTo(-104, ty); mbX.lineTo(-78, ty + 13); mbX.lineTo(-104, ty + 26); mbX.closePath(); mbX.fill(); }
    mbX.restore();
  }
  function mbDraw(t, dt) {
    var pct = strainPct(), popped = state.phase === 'pop';
    // ---- event reactions (presentation only)
    if (state.bands.length > mbPrevBands && !popped) {
      var a = Math.random() * 6.28;
      mbSpawn(516 + Math.cos(a) * 300, 512 + Math.sin(a) * 250, 12,
        ['#fde047', '#ffffff', '#4ade80'], ['star', 'drop'], 240);
    }
    mbPrevBands = state.bands.length;
    var miles = Object.keys(state.milestonesHit).length;
    if (miles > mbPrevMiles) mbSpawn(516, 300, 26, ['#fde047', '#f97316', '#ffffff'], ['star', 'confetti'], 340);
    mbPrevMiles = miles;
    if (popped && mbPrevPhase !== 'pop') {
      mbPopAt = t;
      mbSpawn(516, 620, 90, ['#ef4444', '#f472b6', '#fde047', '#22c55e', '#3b82f6', '#ffffff'],
        ['drop', 'seed', 'confetti', 'star', 'band'], 560);
    }
    mbPrevPhase = state.phase;
    var sq = $('mb-melon').classList.contains('squeeze');
    if (sq && !mbWasSqueeze) mbSqueezeAt = t;
    mbWasSqueeze = sq;

    mbKitchen(t);
    var excited = popped;
    // side props: juice glass + lemon halves (right counter), knife + small melons (left)
    mbX.fillStyle = 'rgba(255,255,255,.55)'; mbRR(906, 646, 74, 112, 12); mbX.fill();
    mbX.fillStyle = '#ef4444'; mbRR(914, 682, 58, 68, 9); mbX.fill();
    mbEll(943, 682, 29, 8, '#fca5a5');
    mbLine(958, 646, 992, 576, '#ec4899', 11);
    mbSlice(918, 640, .55, -.5);
    mbEll(866, 748, 42, 24, '#fde047'); mbEll(866, 744, 34, 18, '#fef9c3');
    for (var sg2 = 0; sg2 < 6; sg2++) mbLine(866, 744, 866 + Math.cos(sg2) * 30, 744 + Math.sin(sg2) * 15, '#facc15', 3);
    // small melons pile left-back
    [[86, 724, 52], [168, 736, 42], [124, 682, 38]].forEach(function (m) {
      mbCirc(m[0], m[1], m[2], '#16a34a');
      mbX.strokeStyle = 'rgba(5,46,22,.7)'; mbX.lineWidth = 9;
      [-.45, 0, .45].forEach(function (o) { mbX.beginPath(); mbX.ellipse(m[0], m[1], Math.abs(o) * m[2] * 1.6 + 8, m[2] - 5, 0, 0, 7); mbX.stroke(); });
      mbEll(m[0] - m[2] * .36, m[1] - m[2] * .42, m[2] * .3, m[2] * .15, 'rgba(255,255,255,.5)', -.6);
    });

    if (!popped) {
      var mood = pct >= SETTINGS.milestoneCracks ? 'crack' : pct >= SETTINGS.milestonePinch ? 'pinch'
        : pct >= SETTINGS.milestoneBulge ? 'bulge' : 'calm';
      var breathe = 1 + Math.sin(t * 2.1) * .008;
      var grow = 1 + pct / 100 * .09;
      var sqK = Math.max(0, 1 - (t - mbSqueezeAt) / .55);
      var sx = breathe * grow * (1 - Math.sin(sqK * Math.PI) * .13 + pct / 100 * .05);
      var sy = breathe * grow * (1 + Math.sin(sqK * Math.PI) * .09 - pct / 100 * .035);
      var tremble = pct >= SETTINGS.milestoneCracks ? Math.sin(t * 46) * 4.5 : pct >= SETTINGS.milestonePinch ? Math.sin(t * 30) * 2 : 0;
      var cx = 516 + tremble, cy = 512 + Math.sin(t * 2.1) * 4;
      var rx = 302 * sx, ry = 262 * sy;
      // strain glow ring
      if (pct >= 50) {
        mbX.strokeStyle = 'rgba(239,68,68,' + (.22 + Math.sin(t * 6) * .12) + ')'; mbX.lineWidth = 16;
        mbX.beginPath(); mbX.ellipse(cx, cy, rx + 26, ry + 24, 0, 0, 7); mbX.stroke();
      }
      // little arms + feet on melon
      var armWave = Math.sin(t * (pct >= 75 ? 9 : 3.4)) * (pct >= 75 ? 22 : 10);
      mbLine(cx - rx + 26, cy + 66, cx - rx - 58, cy + 6 - armWave, '#15803d', 30);
      mbLine(cx + rx - 26, cy + 66, cx + rx + 58, cy + 6 + armWave, '#15803d', 30);
      mbCirc(cx - rx - 62, cy + 2 - armWave, 24, '#22c55e'); mbCirc(cx + rx + 62, cy + 2 + armWave, 24, '#22c55e');
      mbEll(cx - 150, cy + ry + 34, 56, 20, '#dc2626'); mbEll(cx + 150, cy + ry + 34, 56, 20, '#dc2626');
      mbEll(cx - 168, cy + ry + 26, 26, 10, 'rgba(255,255,255,.65)'); mbEll(cx + 132, cy + ry + 26, 26, 10, 'rgba(255,255,255,.65)');
      mbMelonBody(cx, cy, rx, ry, t, mood);
      mbCracks(cx, cy, rx, ry, pct >= SETTINGS.milestoneCracks ? 1 : pct >= SETTINGS.milestonePinch ? .45 : 0);
      mbBands(cx, cy, rx, ry, t);
      mbFace(cx, cy - 26, 1.28, mood, t, 0);
      // sweat flying at high strain
      if (pct >= 75) for (var sw = 0; sw < 4; sw++) {
        var swA = t * 2.6 + sw * 1.7, swR = rx + 44 + Math.sin(t * 5 + sw) * 14;
        mbEll(cx + Math.cos(swA) * swR, cy - 90 + Math.sin(swA * 1.3) * 90, 9, 14, '#38bdf8', swA);
      }
      // strain gauge badge on melon
      mbPill(cx, cy + ry - 34, pct + '% STRAIN · ' + state.bands.length + '/' + SETTINGS.capacity,
        pct >= 90 ? '#dc2626' : pct >= 75 ? '#ea580c' : pct >= 50 ? '#f59e0b' : '#16a34a', '#ffffff', 26);
    } else {
      // POP scene: split halves, slices, juice splat, flying bands
      var age = Math.min(1, (t - mbPopAt) / .55), ease = 1 - Math.pow(1 - age, 3);
      mbEll(516, 790, 400, 52, 'rgba(220,38,38,.5)');
      mbEll(300, 806, 130, 30, 'rgba(239,68,68,.55)'); mbEll(740, 800, 150, 34, 'rgba(239,68,68,.5)');
      for (var js = 0; js < 16; js++) mbCirc(180 + (js * 173 % 680), 742 + (js * 61 % 92), 6 + (js % 4) * 4, 'rgba(239,68,68,.75)');
      mbHalf(516 - 215 * ease, 648 - Math.sin(ease * Math.PI) * 60, 1.12, -.34 * ease, 1);
      mbHalf(516 + 215 * ease, 648 - Math.sin(ease * Math.PI) * 60, 1.12, .34 * ease, -1);
      mbSlice(196, 560 - ease * 40, 1.05, -.7); mbSlice(842, 548 - ease * 30, .95, .65);
      mbSlice(516, 500 - ease * 70, .8, .12);
      // happy face on the big slice
      mbFace(516, 548 - ease * 70, .42, 'joy', t, 1.2);
      if (Math.random() < .3) mbSpawn(160 + Math.random() * 712, 470 + Math.random() * 180, 3,
        ['#ef4444', '#fde047', '#22c55e', '#ec4899', '#3b82f6'], ['confetti', 'star', 'drop'], 190);
      mbPill(516, 862, '💥 POPPED AT ' + state.bands.length + ' BANDS!', '#dc2626', '#ffffff', 30);
    }

    // characters: chef cat left, fruit pals right
    mbChefCat(142, 636, t, excited, pct);
    mbFruitPal(884, 606, .92, 'orange', t, excited);
    mbFruitPal(806, 690, .78, 'lemon', t + 1.4, excited);
    mbFruitPal(946, 706, .72, 'kiwi', t + 2.6, excited);
    // ambient sparkles
    if (Math.random() < .12) mbSpawn(60 + Math.random() * 912, 150 + Math.random() * 520, 1,
      ['#ffffff', '#fde047'], ['star'], 40);
    mbDrawParts(dt);
  }
  var mbLast = Date.now();
  function mbLoop() {
    var n = Date.now(), dt = Math.min(.05, (n - mbLast) / 1000); mbLast = n;
    mbDraw((n - mbT0) / 1000, dt);
    requestAnimationFrame(mbLoop);
  }
  requestAnimationFrame(mbLoop);

})();

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "mb-scene", "cta": "mb-cta", "board": "mb-leaderboard", "colors": ["#ef4444", "#4ade80", "#f472b6", "#fde047", "#ffffff"], "shape": "seed", "scale": 523, "combo": "🎗️ BAND STREAK", "prompt": "💬 Every comment = <b>your named rubber band</b> on the melon!<small>🎁 small +3 · medium +10 squeeze · large +25 pressure spike · ➕ follow = GOLD band</small>", "teach": ["💬 Comment — your named band snaps onto the melon", "🎗️ Bands squeeze… bulge… pinch… CRACK…", "💥 Whose band POPS it? That could be yours!"], "giftText": {"small": "🎗️ {name}: +3 BANDS!", "medium": "😬 {name} SQUEEZES +10!", "large": "💥 {name}: PRESSURE SPIKE +25!!"}, "socialText": {"share": "🎗️ {name}: +2 bands!", "follow": "✨ {name} snaps a GOLD band!"},hero:function(s){return ['💥 BANDS TO POP',Math.max(0,s.capacity-s.bandsApplied),'','🍉 melon #'+s.melonNumber+' · strain '+s.strainPct+'%']},tension:function(s){var left=s.capacity-s.bandsApplied;if(s.phase!=='pop'&&left>0&&left<=3)return '💥 ONLY '+left+' BAND'+(left===1?'':'S')+' TO POP — NEXT COMMENT COULD DO IT!';if(s.phase!=='pop'&&s.strainPct>=80)return '⚡ CRACKING — ANY BAND COULD POP IT NOW!';return null},recap:function(p,s){if(p.phase!=='pop'&&s.phase==='pop'&&s.popper){var top=s.topBanders[0];return '💥 RECAP: '+s.popper.name+' popped melon #'+s.melonNumber+'! Top bander '+(top?top.name+' ('+top.bands+' bands)':'—')+' · '+s.bandsQueued+' bands roll to the next melon'}return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

