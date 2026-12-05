/* Sand Breaker — viewers bury a tropical island in sand blocks printed
   with their own profile photo; the streamer digs the field clear with
   a shovel (click / spacebar, hold for a charged dig) before the pile
   hits the limit. An unattended auto-dig fallback keeps OBS/harness
   runs moving; streamer input pre-empts it. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '087-sand-breaker',
    // No join keyword stated on the source page: any comment, like or
    // gift drops a block. Pin "EVERY COMMENT BURIES ME IN SAND".
    pileLimit: 44,                // TEST-SHORTENED (real stream: 500);
                                  // pile reaching this = chat wins
    startingPile: 12,             // TEST-SHORTENED (real stream: 40)
    roundMs: 15000,               // TEST-SHORTENED (real stream: 180000)
    timerEnabled: true,           // round timer on/off
    timerWinMode: 'survived',     // 'survived' = streamer wins at timer
                                  // expiry under the limit; 'none' =
                                  // timer just extends, clear/limit only
    celebrationMs: 2500,          // TEST-SHORTENED (real stream: 8000)
    // Input table (suggested defaults — not stated on the source page).
    blocksPerComment: 1,
    commentCooldownMs: 1000,      // per-viewer block rate limit
    likesPerBlock: 10,            // each batch of 10 likes = +1 block
    giftBlocks: { small: 5, medium: 15, large: 40 }, // large = sandstorm
    shareBlocks: 3,
    shareCooldownMs: 10000,
    followBlocks: 5,              // gold-trimmed blocks
    dropRatePerSec: 5,            // blocks land at max 5/s via the queue;
                                  // the queue NEVER silently drops a
                                  // block — leftovers carry to next round
    // Streamer digging.
    digPower: 1,                  // blocks per normal dig
    chargedDigBlocks: 5,          // hold SPACE / Shift+click: radius dig
    chargedHoldMs: 600,           // hold this long for a charged dig
    comboWindowMs: 2500,          // digs inside this window chain combo
    autoDigEnabled: true,         // unattended fallback (OBS / no hands)
    autoDigMs: 1100,              // auto-dig cadence (1 top block)
    autoDigPauseMs: 4000,         // streamer input pauses auto-dig this long
    // Empty room: AI "tide" trickles blocks so the field is never empty.
    tideEnabled: true,
    tideIdleMs: 6000,             // no human event for this long…
    tideEveryMs: 4000,            // …then +1 tide block this often
    tideName: 'Tide 🌊',
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'digging',           // digging -> celebration -> digging …
      round: 1,
      blocks: [],                 // landed: {id,name,photoUrl,gold,landedAt}
      queue: [],                  // waiting to land: {name,photoUrl,gold}
      nextBlockId: 1,
      contributors: {},           // session: name -> {name,photoUrl,blocks}
      roundContributors: {},      // this round, same shape
      dugThisRound: 0, totalDug: 0,
      combo: 0, lastDigAt: 0,
      streamerWins: 0, chatWins: 0, roundsCompleted: 0,
      lastResult: null,           // {kind,round,topBurier,blocks}
      roundStartedAt: 0, roundEndsAt: 0, celebrationEndsAt: 0,
      autoDigPausedUntil: 0, lastHumanAt: Date.now(), lastTideAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🧱 PILE vs LIMIT');
  var $ = function (id) { return document.getElementById(id); };
  $('sdb-feed').appendChild(feed.root);
  $('sdb-leaderboard').appendChild(board.root);
  $('sdb-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('sdb-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function burst(emoji) {
    var fx = $('sdb-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sdb-burst';
          s.textContent = [emoji, '🏖️', '✨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function swingShovel() {
    var sh = $('sdb-shovel');
    sh.classList.add('swing');
    setTimeout(function () { sh.classList.remove('swing'); }, 190);
  }
  function topContributor(map) {
    var best = null;
    Object.keys(map).forEach(function (n) {
      if (!best || map[n].blocks > best.blocks) best = map[n];
    });
    return best;
  }

  // ------------------------------------------------------------ blocks
  function credit(map, viewer, n) {
    var c = map[viewer.name];
    if (!c) {
      c = { name: viewer.name, photoUrl: viewer.photoUrl || '', blocks: 0 };
      map[viewer.name] = c;
    }
    if (viewer.photoUrl) c.photoUrl = viewer.photoUrl;
    c.blocks += n;
  }
  // Queue n blocks for a viewer. Contribution counts immediately (a paid
  // gift is never wasted); blocks land at dropRatePerSec and any queue
  // left at round end carries into the next round — never dropped.
  function queueBlocks(viewer, n, opts) {
    opts = opts || {};
    for (var i = 0; i < n; i++) {
      state.queue.push({ name: viewer.name, photoUrl: viewer.photoUrl || '',
        gold: !!opts.gold });
    }
    credit(state.contributors, viewer, n);
    credit(state.roundContributors, viewer, n);
    renderAll();
  }
  function landNextBlock() {
    if (state.phase !== 'digging' || !state.queue.length) return;
    var q = state.queue.shift();
    state.blocks.push({ id: state.nextBlockId++, name: q.name,
      photoUrl: q.photoUrl, gold: q.gold, landedAt: now() });
    TikLive.audio.thud();
    if (state.blocks.length >= SETTINGS.pileLimit) {
      renderAll();
      endRound('buried');
      return;
    }
    renderAll();
  }
  function digBlocks(index, count, source) {
    if (state.phase !== 'digging' || !state.blocks.length) return 0;
    index = Math.max(0, Math.min(index, state.blocks.length - 1));
    var removed = state.blocks.splice(index, count);
    if (!removed.length) return 0;
    state.dugThisRound += removed.length;
    state.totalDug += removed.length;
    var t = now();
    state.combo = (t - state.lastDigAt <= SETTINGS.comboWindowMs)
      ? state.combo + removed.length : removed.length;
    state.lastDigAt = t;
    swingShovel();
    TikLive.audio.pop();
    if (source === 'streamer') {
      setMoment('⛏️ Dig! ' + removed.length + ' block' +
        (removed.length > 1 ? 's' : '') + ' cleared' +
        (state.combo > 2 ? ' — combo ×' + state.combo + '!' : '!') +
        ' ' + state.blocks.length + ' left.');
    }
    renderAll();
    checkCleared();
    return removed.length;
  }
  function checkCleared() {
    if (state.phase !== 'digging') return;
    if (state.blocks.length === 0 && state.queue.length === 0 &&
        now() - state.roundStartedAt > 4000) {
      endRound('cleared');
    }
  }

  // ------------------------------------------------------------ round flow
  function startRound(round) {
    state.phase = 'digging';
    state.round = round;
    state.blocks = [];
    state.roundContributors = {};
    state.dugThisRound = 0;
    state.combo = 0;
    state.roundStartedAt = now();
    state.roundEndsAt = SETTINGS.timerEnabled ? now() + SETTINGS.roundMs : 0;
    for (var i = 0; i < SETTINGS.startingPile; i++) {
      state.blocks.push({ id: state.nextBlockId++, name: SETTINGS.tideName,
        photoUrl: '', gold: false, landedAt: 0 });
    }
    $('sdb-ceremony').classList.add('hidden');
    setMoment('🏖️ Round ' + round + ' — every comment buries the streamer in sand!');
    feed.push({ viewer: null, text: '🏖️ Round ' + round +
      ' — dig the field clear before ' + SETTINGS.pileLimit + ' blocks!' });
    renderAll();
  }
  function endRound(kind) {
    if (state.phase !== 'digging') return;
    state.phase = 'celebration';
    state.celebrationEndsAt = now() + SETTINGS.celebrationMs;
    state.roundsCompleted++;
    var top = topContributor(state.roundContributors);
    state.lastResult = { kind: kind, round: state.round,
      topBurier: top ? top.name : null, blocks: state.blocks.length,
      dug: state.dugThisRound };
    var title, emoji, sub;
    if (kind === 'buried') {
      state.chatWins++;
      title = '🌊 BURIED! CHAT WINS!';
      emoji = '🌊🧱😱';
      sub = 'The pile hit ' + SETTINGS.pileLimit + ' blocks — the streamer is ' +
        'buried! Top burier: ' + (top ? top.name : 'the tide') +
        '. Score ⛏️ ' + state.streamerWins + '–' + state.chatWins + ' 🌊';
      TikLive.audio.sad();
      burst('🌊');
    } else if (kind === 'survived') {
      state.streamerWins++;
      title = '⏱️ SURVIVED! STREAMER WINS!';
      emoji = '⏱️⛏️🎉';
      sub = 'Time up with the pile at ' + state.blocks.length + '/' +
        SETTINGS.pileLimit + ' — the streamer survived the sand! Score ⛏️ ' +
        state.streamerWins + '–' + state.chatWins + ' 🌊';
      TikLive.audio.fanfare();
      burst('🎉');
    } else {
      state.streamerWins++;
      title = '🏖️ FIELD CLEARED!';
      emoji = '🏖️⛏️🎉';
      sub = 'Every block dug — ' + state.dugThisRound +
        ' blocks cleared this round! Score ⛏️ ' + state.streamerWins +
        '–' + state.chatWins + ' 🌊';
      TikLive.audio.fanfare();
      burst('🎉');
    }
    $('sdb-ceremony-emoji').textContent = emoji;
    $('sdb-ceremony-title').textContent = title;
    $('sdb-ceremony-face').innerHTML = (kind === 'buried' && top)
      ? TikLive.avatarHTML({ name: top.name, photoUrl: top.photoUrl }, 190)
      : '<span style="font-size:150px">🪏</span>';
    $('sdb-ceremony-sub').textContent = sub;
    var ranked = Object.keys(state.roundContributors)
      .map(function (n) { return state.roundContributors[n]; })
      .sort(function (a, b) { return b.blocks - a.blocks; }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('sdb-ceremony-stand').innerHTML = ranked.map(function (c, i) {
      return '<div class="sdb-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="sdb-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML({ name: c.name, photoUrl: c.photoUrl }, 60) +
        '<span class="sdb-stand-name">' + TikLive.escapeHtml(c.name) + '</span>' +
        '<span class="sdb-stand-kg">🧱 ' + c.blocks + ' blocks</span></div>';
    }).join('');
    $('sdb-ceremony').classList.remove('hidden');
    $('sdb-last').innerHTML = (kind === 'buried' && top)
      ? TikLive.avatarHTML({ name: top.name, photoUrl: top.photoUrl }, 52) +
        '<span>🌊 <b>' + TikLive.escapeHtml(top.name) + '</b> buried the ' +
        'streamer in round ' + state.round + '! Score ⛏️ ' +
        state.streamerWins + '–' + state.chatWins + ' 🌊</span>'
      : '<span>' + TikLive.escapeHtml(title) + ' Round ' + state.round +
        ' to the streamer. Score ⛏️ ' + state.streamerWins + '–' +
        state.chatWins + ' 🌊</span>';
    setMoment(title);
    feed.push({ viewer: null, text: title + ' Next field loading…' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var danger = state.phase === 'digging' &&
      state.blocks.length >= SETTINGS.pileLimit * 0.75;
    $('sdb-phase').textContent = state.phase === 'digging'
      ? (danger ? '⚠️ DANGER' : '⛏️ DIGGING') : '🎉 ROUND END';
    $('sdb-timer').textContent = state.phase === 'celebration'
      ? fmtClock(state.celebrationEndsAt - now())
      : (state.roundEndsAt ? fmtClock(state.roundEndsAt - now()) : '--');
    $('sdb-blocks').textContent = state.blocks.length + '/' + SETTINGS.pileLimit;
    $('sdb-dug').textContent = state.dugThisRound +
      (state.combo > 2 ? ' 🔥×' + state.combo : '');
    $('sdb-score').textContent = state.streamerWins + '–' + state.chatWins;
    progress.set(state.blocks.length, SETTINGS.pileLimit);
    progress.setLabel('🧱 PILE — round ' + state.round +
      (danger ? ' ⚠️ NEAR THE LIMIT!' : ''));
    progress.setValueText(state.blocks.length + ' / ' + SETTINGS.pileLimit +
      ' blocks · ⛏️ dug ' + state.dugThisRound);
    var banner = $('sdb-banner');
    banner.className = state.phase === 'celebration' ? 'celebration'
      : danger ? 'danger' : 'digging';
    banner.textContent = state.phase === 'celebration'
      ? '🎉 Round ' + state.round + ' over — next field loading!'
      : danger
        ? '⚠️ PILE AT ' + state.blocks.length + '/' + SETTINGS.pileLimit +
          ' — DIG, STREAMER, DIG!'
        : '⛏️ DIG! Clear the field before the pile hits ' +
          SETTINGS.pileLimit + '!';
    $('sdb-queue').textContent = state.queue.length
      ? '🌧️ ' + state.queue.length + ' block' +
        (state.queue.length > 1 ? 's' : '') + ' falling… (queue never drops)'
      : '';
  }
  function renderField() {
    var field = $('sdb-field');
    if (!state.blocks.length) {
      field.innerHTML = '<div class="sdb-empty">🏖️ The field is clear — ' +
        'comment and your photo block drops right here!</div>';
      return;
    }
    var t = now();
    field.innerHTML = state.blocks.map(function (b) {
      return '<div class="sdb-block' + (b.gold ? ' gold' : '') +
        (t - b.landedAt < 350 ? ' fresh' : '') + '" data-id="' + b.id +
        '" title="Click to dig">' +
        TikLive.avatarHTML({ name: b.name, photoUrl: b.photoUrl }, 44) +
        '<span class="sdb-block-name">' + TikLive.escapeHtml(b.name) +
        (b.gold ? ' ✨' : '') + '</span></div>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.contributors)
      .map(function (n) {
        var c = state.contributors[n];
        return { name: n, photoUrl: c.photoUrl || '', value: c.blocks,
          color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() { renderHud(); renderField(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, streamerWins: state.streamerWins,
      chatWins: state.chatWins, roundsCompleted: state.roundsCompleted,
      totalDug: state.totalDug, contributors: state.contributors,
      lastResult: state.lastResult });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.streamerWins = saved.streamerWins || 0;
    state.chatWins = saved.chatWins || 0;
    state.roundsCompleted = saved.roundsCompleted || 0;
    state.totalDug = saved.totalDug || 0;
    state.contributors = saved.contributors || {};
    state.lastResult = saved.lastResult || null;
  }

  // ------------------------------------------------------------ streamer input
  function streamerDig(index, charged) {
    state.autoDigPausedUntil = now() + SETTINGS.autoDigPauseMs;
    var n = charged ? SETTINGS.chargedDigBlocks : SETTINGS.digPower;
    var start = charged
      ? Math.max(0, index - Math.floor(n / 2)) : index;
    if (digBlocks(start, n, 'streamer') === 0 && state.phase === 'digging') {
      setMoment('🏖️ Nothing to dig — the field is clear!');
    }
  }
  $('sdb-field').addEventListener('click', function (e) {
    var node = e.target;
    while (node && !(node.classList && node.classList.contains('sdb-block'))) {
      node = node.parentNode;
    }
    if (!node) return;
    var id = Number(node.getAttribute('data-id'));
    var idx = state.blocks.findIndex(function (b) { return b.id === id; });
    if (idx >= 0) streamerDig(idx, !!e.shiftKey);
  });
  var spaceDownAt = 0;
  document.addEventListener('keydown', function (e) {
    if (e.code !== 'Space' || e.repeat) return;
    e.preventDefault();
    spaceDownAt = now();
  });
  document.addEventListener('keyup', function (e) {
    if (e.code !== 'Space') return;
    e.preventDefault();
    var held = spaceDownAt ? now() - spaceDownAt : 0;
    spaceDownAt = 0;
    streamerDig(state.blocks.length - 1, held >= SETTINGS.chargedHoldMs);
  });

  // ------------------------------------------------------------ events
  function human(ev) { state.lastHumanAt = now(); }
  TikLive.on('comment', function (ev) {
    human(ev);
    state.totalComments++;
    if (!state.cooldowns.check('comment:' + ev.viewer.name,
        SETTINGS.commentCooldownMs)) return;
    queueBlocks(ev.viewer, SETTINGS.blocksPerComment);
    feed.push({ viewer: ev.viewer, text: '💬 +1 sand block! 🧱' });
    setMoment('🧱 ' + ev.viewer.name + ' drops a sand block — pile at ' +
      state.blocks.length + '/' + SETTINGS.pileLimit + '!');
    renderAll();
  });
  TikLive.on('like', function (ev) {
    human(ev);
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerBlock);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerBlock;
    queueBlocks(ev.viewer, batches);
    feed.push({ viewer: ev.viewer, text: '❤️ likes — +' + batches + ' block! 🧱' });
    setMoment('❤️ ' + name + '\'s likes drop ' + batches + ' sand block' +
      (batches > 1 ? 's' : '') + '!');
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    human(ev);
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var n = SETTINGS.giftBlocks[tier] || SETTINGS.giftBlocks.small;
    queueBlocks(ev.viewer, n);
    TikLive.audio.chaChing();
    if (tier === 'large') {
      var scene = $('sdb-scene');
      scene.classList.remove('shake');
      void scene.offsetWidth; // restart the shake animation
      scene.classList.add('shake');
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — SANDSTORM! +' +
        n + ' blocks! 🌪️' });
      setMoment('🌪️ SANDSTORM! ' + ev.viewer.name + ' dumps +' + n +
        ' blocks on the island!');
      burst('🌪️');
    } else if (tier === 'medium') {
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — cluster of +' +
        n + ' blocks! 🧱' });
      setMoment('🎁 ' + ev.viewer.name + ' drops a cluster of ' + n + ' blocks!');
      burst('🧱');
    } else {
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — +' + n + ' blocks! 🧱' });
      setMoment('🎁 ' + ev.viewer.name + ' adds ' + n + ' sand blocks!');
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    human(ev);
    if (!state.cooldowns.check('share:' + ev.viewer.name,
        SETTINGS.shareCooldownMs)) return;
    state.totalShares++;
    queueBlocks(ev.viewer, SETTINGS.shareBlocks);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — +' +
      SETTINGS.shareBlocks + ' blocks! 🧱' });
    setMoment('🔁 ' + ev.viewer.name + ' shares — +' + SETTINGS.shareBlocks +
      ' sand blocks!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    human(ev);
    state.totalFollows++;
    queueBlocks(ev.viewer, SETTINGS.followBlocks, { gold: true });
    feed.push({ viewer: ev.viewer, text: '➕ followed — +' +
      SETTINGS.followBlocks + ' gold-trimmed blocks! ✨' });
    setMoment('➕ ' + ev.viewer.name + ' follows — gold-trimmed blocks incoming! ✨');
    TikLive.audio.chaChing();
    burst('✨');
    renderAll();
  });
  TikLive.on('join', function (ev) {
    human(ev);
    state.totalJoins++;
    feed.push({ viewer: ev.viewer,
      text: '✨ arrived — EVERY COMMENT BURIES ME IN SAND! 🧱' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze round timers
      if (state.roundEndsAt) state.roundEndsAt += dt;
      if (state.celebrationEndsAt) state.celebrationEndsAt += dt;
      state.lastHumanAt += dt;
      return;
    }
    if (state.phase === 'celebration' && t >= state.celebrationEndsAt) {
      startRound(state.round + 1);
      save();
      return;
    }
    if (state.phase === 'digging' && SETTINGS.timerEnabled &&
        state.roundEndsAt && t >= state.roundEndsAt) {
      if (SETTINGS.timerWinMode === 'survived') { endRound('survived'); return; }
      state.roundEndsAt = t + SETTINGS.roundMs; // clear/limit only mode
      setMoment('⏱️ Timer extended — clear the field or hit the limit!');
    }
    if (state.phase === 'digging' && SETTINGS.tideEnabled &&
        t - state.lastHumanAt >= SETTINGS.tideIdleMs &&
        t - state.lastTideAt >= SETTINGS.tideEveryMs) {
      state.lastTideAt = t;
      queueBlocks({ name: SETTINGS.tideName, photoUrl: '' }, 1);
      feed.push({ viewer: null, text: '🌊 The tide washes in another block…' });
      setMoment('🌊 Quiet room — the tide keeps piling sand. Comment to bury me!');
    }
    renderHud();
  }, 200);
  // Drop queue: blocks land at max dropRatePerSec, never dropped.
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    landNextBlock();
  }, Math.round(1000 / SETTINGS.dropRatePerSec));
  // Unattended auto-dig fallback; streamer input pauses it.
  setInterval(function () {
    if (!TikLive.isConnected() || !SETTINGS.autoDigEnabled) return;
    if (state.phase !== 'digging' || now() < state.autoDigPausedUntil) return;
    if (state.blocks.length) digBlocks(state.blocks.length - 1, 1, 'auto');
  }, SETTINGS.autoDigMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  startRound(state.round);
  feed.push({ viewer: null, text: '🏖️ Welcome to Sand Breaker! EVERY COMMENT BURIES ME IN SAND!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'bury him!' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'sand!' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 10 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'more sand!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'bury bury' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 20 }, delayMs: 1200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'almost there' }, delayMs: 1500 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'gg' }, delayMs: 2000 }
  ];


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics. Canvas click
  // routes to the same streamerDig() the legacy field click used.
  var cv = $('sdb-canvas'), cx = cv.getContext('2d');
  var W = 1032, H = 1000, TAU = Math.PI * 2;
  var COLS = 8, BW = 112, BH = 92, GAP = 8, GX = 40, GY = 292;
  var parts = [], imgCache = {}, prevBlocks = -1, prevDug = 0, swingAt = -9e9;
  var SKIN = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffdbac'];
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
  function circ(x, y, r, fill) { cx.beginPath(); cx.arc(x, y, r, 0, TAU); cx.fillStyle = fill; cx.fill(); }
  function ell(x, y, rx, ry, fill) { cx.beginPath(); cx.ellipse(x, y, rx, ry, 0, 0, TAU); cx.fillStyle = fill; cx.fill(); }
  function line(x1, y1, x2, y2, col, w) { cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.strokeStyle = col; cx.lineWidth = w; cx.lineCap = 'round'; cx.stroke(); }
  function txt(s, x, y, size, col, align, weight) {
    cx.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    cx.textAlign = align || 'center'; cx.textBaseline = 'middle'; cx.fillStyle = col;
    cx.fillText(s, x, y);
  }
  function spawn(x, y, n, cols, spd, grav, size) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, v = spd * (0.35 + Math.random());
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.7,
        life: 0, ttl: 0.55 + Math.random() * 0.7, col: cols[i % cols.length],
        r: size * (0.5 + Math.random()), grav: grav, rect: Math.random() < 0.4,
        rot: Math.random() * TAU });
    }
    if (parts.length > 420) parts.splice(0, parts.length - 420);
  }
  function drawParts(dt) {
    parts = parts.filter(function (p) { return p.life < p.ttl; });
    parts.forEach(function (p) {
      p.life += dt; p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += dt * 6;
      cx.save(); cx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillStyle = p.col;
      if (p.rect) cx.fillRect(-p.r, -p.r * 0.6, p.r * 2, p.r * 1.2);
      else { cx.beginPath(); cx.arc(0, 0, p.r, 0, TAU); cx.fill(); }
      cx.restore();
    });
  }
  function avatar(x, y, r, name, photoUrl) {
    circ(x, y, r + 3, '#fff7ed');
    var img = null;
    if (photoUrl) {
      if (!imgCache[photoUrl]) { var im = new Image(); im.src = photoUrl; imgCache[photoUrl] = im; }
      img = imgCache[photoUrl];
      if (!(img.complete && img.naturalWidth)) img = null;
    }
    if (img) {
      cx.save(); cx.beginPath(); cx.arc(x, y, r, 0, TAU); cx.clip();
      cx.drawImage(img, x - r, y - r, r * 2, r * 2); cx.restore();
    } else {
      circ(x, y, r, TikLive.colorFor(name));
      txt((name.trim().charAt(0) || '?').toUpperCase(), x, y + 1, r * 1.05, '#fff');
    }
    cx.beginPath(); cx.arc(x - r * 0.35, y - r * 0.42, r * 0.32, Math.PI * 0.9, Math.PI * 1.7);
    cx.strokeStyle = 'rgba(255,255,255,.75)'; cx.lineWidth = 3; cx.stroke();
  }
  function cloud(x, y, s, a) {
    cx.save(); cx.globalAlpha = a; cx.fillStyle = '#ffffff';
    [[0, 0, 46], [42, 8, 36], [-44, 10, 34], [8, -18, 38]].forEach(function (c) {
      cx.beginPath(); cx.ellipse(x + c[0] * s, y + c[1] * s, c[2] * s, c[2] * 0.55 * s, 0, 0, TAU); cx.fill();
    });
    cx.restore();
  }
  function palm(x, y, s, flip, t) {
    var sway = Math.sin(t * 1.1 + x) * 7 * s;
    cx.save(); cx.translate(x, y); cx.scale(flip * s, s);
    cx.beginPath(); cx.moveTo(0, 6);
    cx.quadraticCurveTo(16 + sway * 0.4, -120, Math.sin(6 * 0.32) * 26 + sway, -232);
    cx.strokeStyle = '#92400e'; cx.lineWidth = 30; cx.lineCap = 'round'; cx.stroke();
    cx.beginPath(); cx.moveTo(-6, 2);
    cx.quadraticCurveTo(9 + sway * 0.4, -120, Math.sin(6 * 0.32) * 26 + sway - 6, -228);
    cx.strokeStyle = '#b45309'; cx.lineWidth = 13; cx.stroke();
    for (var i = 1; i < 7; i++) {
      var px = Math.sin(i * 0.32) * 24 + sway * i / 7, py = -i * 33;
      line(px - 13 + i, py, px + 13 - i, py - 5, 'rgba(69,26,3,.5)', 4);
    }
    var tx = Math.sin(6 * 0.32) * 26 + sway, ty = -238;
    for (var f = 0; f < 8; f++) {
      var ang = -Math.PI * 0.95 + f * 0.36 + Math.sin(t * 1.6 + f) * 0.05;
      var ex = tx + Math.cos(ang) * 118, ey = ty + Math.sin(ang) * 62 + 44;
      cx.beginPath(); cx.moveTo(tx, ty);
      cx.quadraticCurveTo(tx + Math.cos(ang) * 70, ty + Math.sin(ang) * 66 - 26, ex, ey);
      cx.strokeStyle = f % 2 ? '#16a34a' : '#22c55e'; cx.lineWidth = 13; cx.lineCap = 'round'; cx.stroke();
      cx.beginPath(); cx.moveTo(tx, ty);
      cx.quadraticCurveTo(tx + Math.cos(ang) * 70, ty + Math.sin(ang) * 66 - 26, ex, ey);
      cx.strokeStyle = 'rgba(187,247,208,.8)'; cx.lineWidth = 4; cx.stroke();
    }
    circ(tx - 14, ty + 12, 13, '#65a30d'); circ(tx + 12, ty + 14, 12, '#84cc16'); circ(tx, ty + 24, 11, '#4d7c0f');
    cx.restore();
  }
  function blockPos(i) { return { x: GX + (i % COLS) * (BW + GAP), y: GY + Math.floor(i / COLS) * (BH + GAP) }; }
  function drawBlock(b, i, t) {
    var p = blockPos(i), age = (Date.now() - b.landedAt) / 1000;
    var drop = b.landedAt && age < 0.38 ? -Math.pow(1 - age / 0.38, 2) * 150 : 0;
    var squash = b.landedAt && age >= 0.38 && age < 0.55 ? 1 - Math.sin((age - 0.38) / 0.17 * Math.PI) * 0.07 : 1;
    var h = hash(b.name + '#' + b.id);
    cx.save(); cx.translate(p.x + BW / 2, p.y + BH + drop); cx.scale(1 / squash, squash);
    cx.translate(-BW / 2, -BH);
    ell(BW / 2, BH + 5, BW * 0.46, 8, 'rgba(120,53,15,.35)');
    var g = cx.createLinearGradient(0, 0, 0, BH);
    if (b.gold) { g.addColorStop(0, '#fef08a'); g.addColorStop(0.55, '#facc15'); g.addColorStop(1, '#d97706'); }
    else { g.addColorStop(0, ['#fde68a', '#fef3c7', '#fcd34d'][h % 3]); g.addColorStop(0.6, '#fbbf24'); g.addColorStop(1, '#d97706'); }
    rr(0, 6, BW, BH - 6, 14); cx.fillStyle = g; cx.fill();
    cx.lineWidth = b.gold ? 5 : 3; cx.strokeStyle = b.gold ? '#fff7ed' : 'rgba(146,64,14,.8)'; cx.stroke();
    if (b.gold) { cx.shadowColor = 'rgba(250,204,21,.95)'; cx.shadowBlur = 18 + Math.sin(t * 5 + i) * 7; rr(0, 6, BW, BH - 6, 14); cx.stroke(); cx.shadowBlur = 0; }
    // top face + bevel
    cx.beginPath(); cx.moveTo(8, 14); cx.lineTo(20, 0); cx.lineTo(BW - 6, 0); cx.lineTo(BW - 10, 12); cx.closePath();
    cx.fillStyle = b.gold ? '#fef9c3' : '#fff7d6'; cx.fill();
    cx.strokeStyle = 'rgba(146,64,14,.5)'; cx.lineWidth = 2; cx.stroke();
    rr(5, BH - 16, BW - 10, 9, 5); cx.fillStyle = 'rgba(146,64,14,.4)'; cx.fill();
    // sand speckles + crack (deterministic per block)
    for (var s2 = 0; s2 < 14; s2++) {
      var sx = 8 + ((h >> (s2 % 16)) % 97), sy = 16 + ((h >> ((s2 + 5) % 16)) % 66);
      circ(sx, sy, 1.8, s2 % 3 ? 'rgba(146,64,14,.45)' : 'rgba(255,255,255,.65)');
    }
    if (h % 3 === 0) { line(14, 20, 26, 34, 'rgba(120,53,15,.5)', 2); line(26, 34, 20, 46, 'rgba(120,53,15,.5)', 2); }
    if (b.name === SETTINGS.tideName) {
      cx.strokeStyle = '#0284c7'; cx.lineWidth = 5; cx.lineCap = 'round';
      for (var wv = 0; wv < 2; wv++) {
        cx.beginPath();
        for (var wx = 0; wx <= 44; wx += 4) cx.lineTo(BW / 2 - 22 + wx, 30 + wv * 13 + Math.sin(wx * 0.32 + t * 4) * 4);
        cx.stroke();
      }
    } else avatar(BW / 2, 36, 21, b.name, b.photoUrl);
    // name plate
    rr(7, BH - 34, BW - 14, 24, 12); cx.fillStyle = 'rgba(69,26,3,.82)'; cx.fill();
    var label = b.name.replace(/\s*🌊$/, '') + (b.gold ? ' ✨' : '');
    var fs = 19; cx.font = '900 ' + fs + 'px system-ui, sans-serif';
    while (cx.measureText(label).width > BW - 26 && fs > 11) { fs--; cx.font = '900 ' + fs + 'px system-ui, sans-serif'; }
    txt(label, BW / 2, BH - 21, fs, b.gold ? '#fde047' : '#fff7ed');
    if (b.gold && Math.sin(t * 6 + i * 2) > 0.55) txt('✦', 16, 22, 22, '#fff7ed');
    cx.restore();
  }
  function drawDigger(t, danger) {
    var swing = Math.max(0, 1 - (Date.now() - swingAt) / 420);
    var bob = Math.sin(t * 2.6) * 4, x = 168, y = 972 + bob * 0.3;
    ell(x + 10, 978, 104, 16, 'rgba(120,53,15,.4)');
    cx.save(); cx.translate(x, y);
    var lean = swing * 0.38 + (danger ? Math.sin(t * 9) * 0.03 : Math.sin(t * 1.8) * 0.02);
    cx.rotate(lean * 0.45);
    // legs + boots
    line(-16, -96, -30, -14, '#c68642', 24); line(20, -96, 44, -14, '#c68642', 24);
    rr(-58, -24, 52, 20, 9); cx.fillStyle = '#7c2d12'; cx.fill();
    rr(24, -24, 56, 20, 9); cx.fillStyle = '#7c2d12'; cx.fill();
    // shorts + belt
    rr(-42, -138, 92, 52, 14); cx.fillStyle = '#0e7490'; cx.fill();
    rr(-42, -138, 92, 14, 7); cx.fillStyle = '#164e63'; cx.fill();
    rr(-12, -138, 24, 14, 4); cx.fillStyle = '#facc15'; cx.fill();
    // torso: striped tee
    var tg = cx.createLinearGradient(0, -238, 0, -130);
    tg.addColorStop(0, '#fb7185'); tg.addColorStop(1, '#e11d48');
    rr(-48, -240, 100, 112, 26); cx.fillStyle = tg; cx.fill();
    cx.save(); rr(-48, -240, 100, 112, 26); cx.clip();
    cx.fillStyle = 'rgba(255,255,255,.85)';
    [-216, -186, -156].forEach(function (sy) { cx.fillRect(-48, sy, 100, 11); });
    cx.restore();
    circ(2, -196, 17, '#fde047'); txt('⛏', 2, -195, 20, '#92400e');
    // arms to shovel (swing arc)
    var sa = -0.5 + swing * 1.15 + Math.sin(t * 2.6) * 0.05;
    var hx = 66 + Math.sin(sa) * 46, hy = -196 + Math.cos(sa) * 30;
    line(40, -224, hx, hy, '#c68642', 22);
    line(-40, -220, hx - 34, hy + 26, '#b97a3e', 22);
    circ(hx, hy, 14, '#c68642'); circ(hx - 34, hy + 26, 13, '#b97a3e');
    // shovel
    cx.save(); cx.translate(hx, hy); cx.rotate(sa + 0.55);
    line(0, -64, 0, 96, '#92400e', 13);
    rr(-17, -92, 34, 34, 12); cx.strokeStyle = '#78350f'; cx.lineWidth = 9; cx.stroke();
    cx.beginPath(); cx.moveTo(-30, 92); cx.lineTo(30, 92); cx.lineTo(17, 152); cx.quadraticCurveTo(0, 168, -17, 152); cx.closePath();
    var sg = cx.createLinearGradient(0, 92, 0, 165); sg.addColorStop(0, '#7dd3fc'); sg.addColorStop(1, '#0369a1');
    cx.fillStyle = sg; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#075985'; cx.stroke();
    line(0, 98, 0, 150, 'rgba(255,255,255,.55)', 5);
    ell(0, 108, 20, 10, '#fbbf24');
    cx.restore();
    // head
    var hyy = -292 + bob;
    circ(0, hyy, 52, '#c68642');
    ell(-50, hyy + 4, 10, 14, '#b97a3e'); ell(50, hyy + 4, 10, 14, '#b97a3e');
    // hair tufts under hat
    cx.fillStyle = '#292524';
    [-34, -12, 12, 34].forEach(function (hx2) { cx.beginPath(); cx.ellipse(hx2, hyy - 34, 15, 20, hx2 * 0.01, 0, TAU); cx.fill(); });
    // straw hat
    ell(0, hyy - 40, 76, 17, '#f59e0b'); ell(0, hyy - 44, 76, 15, '#fbbf24');
    cx.beginPath(); cx.ellipse(0, hyy - 46, 42, 30, 0, Math.PI, TAU); cx.fillStyle = '#fcd34d'; cx.fill();
    rr(-43, hyy - 52, 86, 13, 6); cx.fillStyle = '#dc2626'; cx.fill();
    // face: eyes track pile, expression by danger/combo
    var look = danger ? 6 : (state.queue.length ? Math.sin(t * 6) * 4 + 3 : 3), blink = (t % 3.4) > 3.28; /* pass2 eyes track the rain */
    [-19, 19].forEach(function (ex) {
      ell(ex, hyy - 8, 11, blink ? 2 : 13, '#fff');
      if (!blink) { circ(ex + look, hyy - 6, 6, '#1c1917'); circ(ex + look + 2, hyy - 9, 2, '#fff'); }
    });
    cx.strokeStyle = '#292524'; cx.lineWidth = 5; cx.lineCap = 'round';
    cx.beginPath();
    if (danger) { cx.moveTo(-30, hyy - 30); cx.lineTo(-9, hyy - 21); cx.moveTo(30, hyy - 30); cx.lineTo(9, hyy - 21); }
    else { cx.moveTo(-30, hyy - 24); cx.quadraticCurveTo(-19, hyy - 31, -8, hyy - 24); cx.moveTo(8, hyy - 24); cx.quadraticCurveTo(19, hyy - 31, 30, hyy - 24); }
    cx.stroke();
    ell(0, hyy + 8, 7, 9, '#a16207');
    ell(-34, hyy + 14, 11, 7, 'rgba(244,114,182,.65)'); ell(34, hyy + 14, 11, 7, 'rgba(244,114,182,.65)');
    cx.beginPath();
    if (danger) { cx.ellipse(0, hyy + 30, 13, 16, 0, 0, TAU); cx.fillStyle = '#7f1d1d'; cx.fill(); ell(0, hyy + 38, 8, 6, '#f472b6'); }
    else if (state.combo > 2) { cx.arc(0, hyy + 18, 22, 0.15 * Math.PI, 0.85 * Math.PI); cx.closePath(); cx.fillStyle = '#7f1d1d'; cx.fill(); rr(-16, hyy + 24, 32, 9, 4); cx.fillStyle = '#fff'; cx.fill(); }
    else { cx.arc(0, hyy + 14, 19, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#7f1d1d'; cx.lineWidth = 6; cx.stroke(); }
    if (danger) for (var d = 0; d < 3; d++) {
      var dy = ((t * 90 + d * 37) % 70);
      ell(58 + d * 9, hyy - 30 + dy, 5, 8, 'rgba(56,189,248,.9)');
    }
    cx.restore();
    if (state.combo > 2) { var cy3 = 596 + Math.sin(t * 7) * 5; rr(x - 108, cy3 - 27, 228, 54, 27); cx.fillStyle = 'rgba(127,29,29,.9)'; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = '#fca5a5'; cx.stroke(); txt('🔥 COMBO ×' + state.combo, x + 6, cy3 + 1, 32, '#fff'); }
  }
  function drawCrab(t) {
    var x = 768 + Math.sin(t * 0.55) * 82, y = 876, step = Math.sin(t * 10) * 6;
    ell(x, y + 26, 62, 10, 'rgba(120,53,15,.35)');
    cx.strokeStyle = '#dc2626'; cx.lineWidth = 7; cx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      for (var l = 0; l < 3; l++) {
        cx.beginPath(); cx.moveTo(x + sd * 34, y + 6 + l * 6);
        cx.lineTo(x + sd * (62 + l * 6), y - 8 + l * 12 + (l % 2 ? step : -step)); cx.stroke();
      }
      var cy2 = y - 34 + Math.sin(t * 3 + sd) * 7;
      circ(x + sd * 58, cy2, 21, '#ef4444');
      cx.beginPath(); cx.moveTo(x + sd * 58, cy2); cx.lineTo(x + sd * 84, cy2 - 20); cx.lineTo(x + sd * 66, cy2 + 2); cx.closePath();
      cx.fillStyle = '#f87171'; cx.fill();
    });
    ell(x, y, 48, 32, '#ef4444'); ell(x, y - 8, 40, 24, '#f87171');
    line(x - 14, y - 26, x - 18, y - 48, '#b91c1c', 6); line(x + 14, y - 26, x + 18, y - 48, '#b91c1c', 6);
    circ(x - 18, y - 52, 11, '#fff'); circ(x + 18, y - 52, 11, '#fff');
    var crabLook = state.queue.length ? Math.sin(t * 7) * 4 : Math.cos(t * .55) * 3; /* pass2 crab tracks falling blocks */
    circ(x - 18 + crabLook, y - 50, 5.5, '#1c1917'); circ(x + 18 + crabLook, y - 50, 5.5, '#1c1917');
    cx.beginPath(); cx.arc(x, y + 2, 15, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#7f1d1d'; cx.lineWidth = 5; cx.stroke();
    ell(-26 + x, y + 6, 8, 5, 'rgba(254,205,211,.8)'); ell(26 + x, y + 6, 8, 5, 'rgba(254,205,211,.8)');
  }
  function drawScene(t, dt) {
    var danger = state.phase === 'digging' && state.blocks.length >= SETTINGS.pileLimit * 0.75;
    // reaction particles on land / dig
    if (prevBlocks >= 0 && state.blocks.length > prevBlocks && state.blocks.length) {
      var lp = blockPos(state.blocks.length - 1);
      spawn(lp.x + BW / 2, lp.y + BH, 14, ['#fbbf24', '#fde68a', '#d97706', '#fff7ed'], 130, 520, 5);
    }
    if (state.dugThisRound > prevDug) {
      swingAt = Date.now();
      var tp = blockPos(Math.max(0, state.blocks.length - 1));
      spawn(tp.x + BW / 2, tp.y + 40, 22, ['#f59e0b', '#fde68a', '#ffffff', '#fbbf24'], 230, 640, 6);
    }
    prevBlocks = state.blocks.length; prevDug = state.dugThisRound;
    // sky
    var sky = cx.createLinearGradient(0, 0, 0, 430);
    sky.addColorStop(0, '#0284c7'); sky.addColorStop(0.45, '#38bdf8'); sky.addColorStop(1, '#bae6fd');
    cx.fillStyle = sky; cx.fillRect(0, 0, W, 440);
    // sun with face + rotating rays
    var sunX = 516, sunY = 168;
    cx.save(); cx.translate(sunX, sunY); cx.rotate(t * 0.12);
    cx.fillStyle = 'rgba(253,224,71,.85)';
    for (var r2 = 0; r2 < 12; r2++) { cx.rotate(TAU / 12); cx.beginPath(); cx.moveTo(56, -11); cx.lineTo(92, 0); cx.lineTo(56, 11); cx.closePath(); cx.fill(); }
    cx.restore();
    circ(sunX, sunY, 58, '#fde047'); circ(sunX, sunY, 50, '#fef08a');
    circ(sunX - 17, sunY - 8, 6, '#92400e'); circ(sunX + 17, sunY - 8, 6, '#92400e');
    cx.beginPath(); cx.arc(sunX, sunY + 6, 20, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#92400e'; cx.lineWidth = 5; cx.lineCap = 'round'; cx.stroke();
    ell(sunX - 32, sunY + 10, 10, 6, 'rgba(251,146,60,.8)'); ell(sunX + 32, sunY + 10, 10, 6, 'rgba(251,146,60,.8)');
    cloud(150 + ((t * 14) % 120), 128, 1, 0.95); cloud(830 - ((t * 10) % 100), 104, 0.8, 0.9);
    cloud(660 + Math.sin(t * 0.3) * 26, 208, 0.62, 0.75); cloud(300 + Math.sin(t * 0.22 + 2) * 30, 222, 0.55, 0.7);
    // gulls
    cx.strokeStyle = 'rgba(255,255,255,.95)'; cx.lineWidth = 4; cx.lineCap = 'round';
    for (var gu = 0; gu < 4; gu++) {
      var gx2 = ((t * (26 + gu * 7) + gu * 300) % 1180) - 70, gy2 = 118 + gu * 34 + Math.sin(t * 2 + gu) * 8;
      var flap = Math.sin(t * 7 + gu * 2) * 8;
      cx.beginPath(); cx.moveTo(gx2 - 17, gy2 + flap); cx.quadraticCurveTo(gx2 - 6, gy2 - 7, gx2, gy2);
      cx.quadraticCurveTo(gx2 + 6, gy2 - 7, gx2 + 17, gy2 + flap); cx.stroke();
    }
    // distant islands + sailboat
    ell(96, 414, 150, 34, '#0f766e'); ell(96, 402, 104, 26, '#14b8a6');
    ell(948, 420, 140, 30, '#0f766e'); ell(948, 410, 92, 22, '#2dd4bf');
    var bx = 872 + Math.sin(t * 0.4) * 18, by = 372 + Math.sin(t * 1.7) * 5;
    cx.beginPath(); cx.moveTo(bx, by - 74); cx.lineTo(bx, by - 8); cx.lineTo(bx + 44, by - 8); cx.closePath(); cx.fillStyle = '#fff'; cx.fill();
    cx.beginPath(); cx.moveTo(bx - 5, by - 60); cx.lineTo(bx - 5, by - 8); cx.lineTo(bx - 36, by - 8); cx.closePath(); cx.fillStyle = '#fda4af'; cx.fill();
    line(bx, by - 78, bx, by + 4, '#78350f', 5);
    cx.beginPath(); cx.moveTo(bx - 46, by); cx.lineTo(bx + 52, by); cx.lineTo(bx + 34, by + 20); cx.lineTo(bx - 30, by + 20); cx.closePath(); cx.fillStyle = '#b45309'; cx.fill();
    // sea with animated foam
    var sea = cx.createLinearGradient(0, 400, 0, 560);
    sea.addColorStop(0, '#22d3ee'); sea.addColorStop(1, '#0891b2');
    cx.fillStyle = sea; cx.fillRect(0, 402, W, 150);
    cx.strokeStyle = 'rgba(255,255,255,.8)'; cx.lineWidth = 5; cx.lineCap = 'round';
    for (var wv2 = 0; wv2 < 5; wv2++) {
      cx.beginPath();
      for (var wx2 = 0; wx2 <= W; wx2 += 16) {
        var wy = 424 + wv2 * 26 + Math.sin(wx2 * 0.02 + t * 2.4 + wv2 * 1.7) * 5;
        if (wx2 === 0) cx.moveTo(wx2, wy); else cx.lineTo(wx2, wy);
      }
      cx.globalAlpha = 0.35 + wv2 * 0.13; cx.stroke(); cx.globalAlpha = 1;
    }
    // beach
    var beach = cx.createLinearGradient(0, 500, 0, H);
    beach.addColorStop(0, '#fde68a'); beach.addColorStop(0.5, '#fcd34d'); beach.addColorStop(1, '#f59e0b');
    cx.fillStyle = beach; cx.beginPath(); cx.moveTo(0, 528);
    for (var bx2 = 0; bx2 <= W; bx2 += 32) cx.lineTo(bx2, 528 + Math.sin(bx2 * 0.011 + t * 1.6) * 9);
    cx.lineTo(W, H); cx.lineTo(0, H); cx.closePath(); cx.fill();
    cx.beginPath();
    for (var fx2 = 0; fx2 <= W; fx2 += 16) { var fy = 532 + Math.sin(fx2 * 0.011 + t * 1.6) * 9; if (!fx2) cx.moveTo(fx2, fy); else cx.lineTo(fx2, fy); }
    cx.strokeStyle = 'rgba(255,255,255,.9)'; cx.lineWidth = 7; cx.stroke();
    for (var sp = 0; sp < 130; sp++) {
      var hsp = hash('sand' + sp);
      circ(hsp % W, 560 + (hsp >> 4) % 420, 2.2, sp % 3 ? 'rgba(180,83,9,.35)' : 'rgba(255,255,255,.55)');
    }
    // shells / starfish / bucket
    txt('🐚', 934, 902, 44, '#fff'); txt('⭐', 66, 700, 34, '#fff'); txt('🐚', 352, 958, 36, '#fff');
    cx.save(); cx.translate(952, 884); cx.rotate(Math.sin(t * 2) * 0.04);
    cx.beginPath(); cx.moveTo(-38, -34); cx.lineTo(38, -34); cx.lineTo(28, 38); cx.lineTo(-28, 38); cx.closePath();
    cx.fillStyle = '#ec4899'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#9d174d'; cx.stroke();
    ell(0, -36, 40, 11, '#f9a8d4'); ell(0, -40, 30, 13, '#fbbf24');
    cx.beginPath(); cx.arc(0, -34, 38, Math.PI, TAU); cx.strokeStyle = '#fde047'; cx.lineWidth = 6; cx.stroke();
    txt('★', 0, 4, 34, '#fff'); cx.restore();
    // palms framing the wall
    // wall shadow plinth
    var rows = Math.max(1, Math.ceil(state.blocks.length / COLS));
    rr(GX - 16, GY - 18, COLS * (BW + GAP) + 24, Math.min(6, rows) * (BH + GAP) + 30, 26);
    cx.fillStyle = 'rgba(120,53,15,.30)'; cx.fill();
    // empty-slot ghosts up to limit rows
    for (var gi = state.blocks.length; gi < SETTINGS.pileLimit; gi++) {
      var gp = blockPos(gi);
      rr(gp.x, gp.y + 6, BW, BH - 6, 14);
      cx.fillStyle = 'rgba(255,255,255,.10)'; cx.fill();
      cx.setLineDash([7, 7]); cx.lineWidth = 2.5; cx.strokeStyle = 'rgba(146,64,14,.28)'; cx.stroke(); cx.setLineDash([]);
    }
    // limit flag line over last row
    var ly = GY + 5 * (BH + GAP) - 14;
    cx.setLineDash([14, 10]); line(GX - 8, ly, GX + COLS * (BW + GAP), ly, 'rgba(220,38,38,.75)', 4); cx.setLineDash([]);
    rr(848, ly - 46, 128, 34, 10); cx.fillStyle = '#dc2626'; cx.fill();
    txt('⚠ LIMIT ' + SETTINGS.pileLimit, 912, ly - 28, 20, '#fff');
    line(858, ly - 12, 858, ly + 26, '#7f1d1d', 6);

    // sandcastle + beach umbrella filling the open beach
    cx.save(); cx.translate(700, 830);
    ell(0, 58, 150, 18, 'rgba(120,53,15,.35)');
    [[-96, -58, 56, 116], [40, -58, 56, 116], [-34, -104, 68, 160]].forEach(function (tw) {
      rr(tw[0], tw[1], tw[2], tw[3], 8); cx.fillStyle = '#f59e0b'; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(146,64,14,.7)'; cx.stroke();
      for (var cr = 0; cr < 3; cr++) { rr(tw[0] + 3 + cr * (tw[2] / 3), tw[1] - 16, tw[2] / 3 - 7, 18, 3); cx.fillStyle = '#fbbf24'; cx.fill(); cx.stroke(); }
      rr(tw[0] + tw[2] / 2 - 9, tw[1] + 34, 18, 26, 9); cx.fillStyle = '#78350f'; cx.fill();
    });
    rr(-62, -6, 124, 64, 8); cx.fillStyle = '#fbbf24'; cx.fill(); cx.strokeStyle = 'rgba(146,64,14,.7)'; cx.stroke();
    cx.beginPath(); cx.arc(0, 58, 26, Math.PI, TAU); cx.lineTo(26, 58); cx.closePath(); cx.fillStyle = '#451a03'; cx.fill();
    line(0, -120, 0, -168, '#78350f', 5);
    cx.beginPath(); cx.moveTo(0, -168); cx.lineTo(46 + Math.sin(t * 6) * 5, -156); cx.lineTo(0, -142); cx.closePath();
    cx.fillStyle = '#ec4899'; cx.fill();
    txt('🐚', -128, 40, 36, '#fff'); txt('⭐', 128, 46, 32, '#fff');
    cx.restore();
    cx.save(); cx.translate(452, 848);
    ell(6, 66, 118, 15, 'rgba(120,53,15,.32)');
    rr(-96, 34, 192, 34, 12); cx.fillStyle = '#38bdf8'; cx.fill();
    cx.save(); rr(-96, 34, 192, 34, 12); cx.clip(); cx.fillStyle = '#fff';
    [-64, -16, 32].forEach(function (sx3) { cx.fillRect(sx3, 34, 20, 34); }); cx.restore();
    line(0, 58, -14, -96, '#92400e', 8);
    for (var seg = 0; seg < 6; seg++) {
      cx.beginPath(); cx.moveTo(-14, -96);
      cx.arc(-14, -96, 128, Math.PI + seg * Math.PI / 6, Math.PI + (seg + 1) * Math.PI / 6);
      cx.closePath(); cx.fillStyle = seg % 2 ? '#fff7ed' : '#ef4444'; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(127,29,29,.55)'; cx.stroke();
    }
    circ(-14, -102, 9, '#facc15');
    cx.restore();
    if (!state.blocks.length) txt('🏖️ Field clear — comment and your block drops here!', 516, GY + 120, 34, '#78350f');
    state.blocks.forEach(function (b, i) { drawBlock(b, i, t); });
    // falling queue rain (visual of state.queue)
    var rain = Math.min(12, state.queue.length);
    for (var qi = 0; qi < rain; qi++) {
      var q = state.queue[qi], hq = hash(q.name + qi);
      var qx = 80 + ((hq + qi * 149) % 870), qy = 92 + ((t * (140 + (hq % 80)) + qi * 67) % 196);
      cx.save(); cx.translate(qx, qy); cx.rotate(Math.sin(t * 3 + qi) * 0.16);
      line(0, -58, 0, -26, 'rgba(255,255,255,.65)', 5);
      rr(-30, -26, 60, 52, 11);
      var qg = cx.createLinearGradient(0, -26, 0, 26);
      qg.addColorStop(0, q.gold ? '#fef08a' : '#fde68a'); qg.addColorStop(1, '#d97706');
      cx.fillStyle = qg; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = q.gold ? '#fff7ed' : 'rgba(146,64,14,.8)'; cx.stroke();
      avatar(0, 0, 15, q.name, q.photoUrl);
      cx.restore();
    }
    palm(30, 768, 1.18, 1, t); palm(1004, 768, 1.18, -1, t + 2);
    drawDigger(t, danger);
    drawCrab(t);
    drawParts(dt);
    if (danger) {
      var vg = cx.createRadialGradient(516, 500, 320, 516, 500, 760);
      vg.addColorStop(0, 'rgba(220,38,38,0)');
      vg.addColorStop(1, 'rgba(220,38,38,' + (0.34 + Math.sin(t * 6) * 0.13) + ')');
      cx.fillStyle = vg; cx.fillRect(0, 0, W, H);
    }
    if (state.phase === 'celebration' && Math.random() < 0.5)
      spawn(120 + Math.random() * 790, 240 + Math.random() * 160, 8,
        ['#f472b6', '#facc15', '#38bdf8', '#4ade80', '#ffffff'], 210, 420, 6);
  }
  cv.addEventListener('click', function (e) {
    var r = cv.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    var col = Math.floor((x - GX) / (BW + GAP)), row = Math.floor((y - GY) / (BH + GAP));
    if (col < 0 || col >= COLS || row < 0) return;
    var idx = row * COLS + col;
    if (idx < state.blocks.length) streamerDig(idx, !!e.shiftKey);
  });
  var lastT = performance.now();
  (function loop(ts) {
    var dt = Math.min(0.05, (ts - lastT) / 1000); lastT = ts;
    drawScene(ts / 1000, dt);
    requestAnimationFrame(loop);
  })(lastT);

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = topContributor(state.contributors);
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        roundsCompleted: state.roundsCompleted,
        blocksOnField: state.blocks.length, pileLimit: SETTINGS.pileLimit,
        queueLength: state.queue.length,
        blocks: state.blocks.map(function (b) {
          return { name: b.name, gold: b.gold };
        }),
        dugThisRound: state.dugThisRound, totalDug: state.totalDug,
        combo: state.combo,
        streamerWins: state.streamerWins, chatWins: state.chatWins,
        lastResult: state.lastResult,
        topBurier: top ? top.name : null,
        contributors: Object.keys(state.contributors).map(function (n) {
          return { name: n, blocks: state.contributors[n].blocks };
        }).sort(function (a, b) { return b.blocks - a.blocks; }),
        autoDigEnabled: SETTINGS.autoDigEnabled,
        autoDigPaused: now() < state.autoDigPausedUntil,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('sdb-last').textContent = '🏖️ No round finished yet — chat piles the sand, the streamer digs it clear!';
      store.clear();
      startRound(1);
    }
  });
})();

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "sdb-scene", "cta": "sdb-cta", "board": "sdb-leaderboard", "colors": ["#fbbf24", "#fde68a", "#fb923c", "#ffffff", "#38bdf8"], "shape": "tile", "scale": 466, "combo": "🏖️ BURY STREAK", "prompt": "💬 Every comment <b>buries the streamer</b> in a sand block with your name!<small>🎁 small +5 · medium +15 cluster · large +40 SANDSTORM · streamer digs to survive</small>", "teach": ["💬 Comment — a sand block with YOUR name drops", "🏖️ Bury the streamer before they dig clear!", "🎁 Large gift = 🌪️ SANDSTORM of 40 blocks!"], "giftText": {"small": "🏖️ {name}: +5 BLOCKS!", "medium": "🧱 {name} dumps a +15 cluster!", "large": "🌪️ {name}: SANDSTORM +40!!"}, "socialText": {"share": "🏖️ {name}: +3 blocks!", "follow": "✨ {name}: +5 GOLD blocks!"},hero:function(s){return ['🧱 BLOCKS TO BURY HIM',Math.max(0,s.pileLimit-s.blocksOnField),'','pile '+s.blocksOnField+'/'+s.pileLimit+' · ⛏️ dug '+s.dugThisRound+' · score '+s.streamerWins+'–'+s.chatWins]},tension:function(s){if(s.phase!=='digging')return null;var left=s.pileLimit-s.blocksOnField;if(left>0&&left<=5)return '⚠️ ONLY '+left+' BLOCKS FROM BURIED — COMMENT NOW!';if(s.queueLength>=10&&s.blocksOnField>=s.pileLimit*0.6)return '🌧️ '+s.queueLength+' BLOCKS RAINING DOWN!';if(s.blocksOnField<=3&&s.dugThisRound>5)return '⛏️ ALMOST CLEAR — CHAT, PILE IT BACK UP!';return null},recap:function(p,s){if(p.phase==='digging'&&s.phase!=='digging')return '🎉 RECAP: Round '+s.round+' over! Top burier '+(s.topBurier||'—')+' · dug '+s.dugThisRound+' · score streamer '+s.streamerWins+' – chat '+s.chatWins;return null}};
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

