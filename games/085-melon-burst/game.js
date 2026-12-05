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
})();
