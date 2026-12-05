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
