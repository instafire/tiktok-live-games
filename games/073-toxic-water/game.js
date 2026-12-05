/* Toxic Water — parkour over murky toxic water: jump block to block to
   reach the exit without touching the water. The streamer jumps
   (SPACE / click); gifts push the player, cage them, or release the
   monsters. Likes/shares/follows give a steady buff. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '073-toxic-water',
    setupMs: 1800,                // TEST-SHORTENED course overview (real
                                  // stream: 10000 suggested)
    runMs: 20000,                 // TEST-SHORTENED run timer (real stream:
                                  // 180000 = 3 minutes suggested)
    resultsMs: 9000,              // clear / fail card length
    baseBlocks: 10,               // blocks to the exit on course 1;
    blocksPerCourse: 2,           // each cleared course gets longer
    maxBlocks: 16,
    checkpointEnabled: true,      // restart from the halfway checkpoint
                                  // after a fall (off = from the start)
    sinkFromFraction: 0.5,        // later blocks sink if you linger
    sinkMs: 8000,                 // standing this long on a sinking block
                                  // = fall (shrinks on later courses)
    // Gift -> hazard mapping (suggested defaults; not stated on page).
    pushAmount: 34,               // small gift shove; offset >= 100 = fall
    pushDecayPerSec: 8,           // balance recovery
    cageMs: 3000,                 // medium gift lock-up ("a few seconds")
    monsterMs: 2600,              // large gift: jump within this or the
                                  // monster grabs you
    hazardWarningMs: 700,         // warning banner before cage / monster
    maxConcurrentHazards: 2,      // suggested cap; the rest queue
    maxQueuedHazards: 5,          // suggested pending cap
    hazardCooldownMs: 10000,      // suggested: one hazard per gifter / 10s
    likesPerSteady: 10,           // like batch = steady buff
    steadyMs: 4000,               // wider landing tolerance: pushes halved,
                                  // balance recovers twice as fast
    autoJumpMs: 1050,             // TEST/demo autopilot: if the streamer
                                  // hasn't jumped by then, the runner hops
                                  // so an unattended OBS source keeps
                                  // playing. Set 0 for streamer-only jumps.
    leaderboardRows: 4,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'setup',             // setup -> run -> results -> setup...
      course: 1, coursesCleared: 0, falls: 0, attempts: 0,
      phaseEndsAt: Date.now() + SETTINGS.setupMs,
      runStartedAt: 0, runEndsAt: 0,
      blocks: [], blockIndex: 0, checkpointIndex: 0, restartIndex: 0,
      offset: 0, steadyUntil: 0,
      cageUntil: 0, monsterDeadline: 0, monsterBlock: -1,
      jumping: false, lastJumpAt: 0, landedAt: Date.now(),
      hazardQueue: [], activeHazards: 0, hazardsApplied: 0,
      lastHazard: null, results: null,
      bestTimeMs: 0, clearTimes: [],
      saboteurs: {}, helpers: {},
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var sabBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var helpBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('tw-feed').appendChild(feed.root);
  $('tw-saboteurs').appendChild(sabBoard.root);
  $('tw-helpers').appendChild(helpBoard.root);

  function setMoment(t) { $('tw-moment').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function fmtTime(ms) { return (Math.round(ms / 100) / 10).toFixed(1) + 's'; }
  function burst(emoji, n) {
    var fx = $('tw-fx');
    for (var i = 0; i < (n || 6); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'tw-burst';
          s.textContent = [emoji, '🫧', '☣️'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (10 + Math.random() * 40) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }
  function callout(ev, html) {
    $('tw-callout').innerHTML = TikLive.avatarHTML(ev.viewer, 52) + '<span>' + html + '</span>';
  }
  function record(map, ev, coins) {
    var r = map[ev.viewer.name] ||
      (map[ev.viewer.name] = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', coins: 0, count: 0 });
    r.count++;
    r.coins += coins || 0;
    return r;
  }

  // ------------------------------------------------------------ course
  function buildCourse() {
    var n = Math.min(SETTINGS.maxBlocks,
      SETTINGS.baseBlocks + (state.course - 1) * SETTINGS.blocksPerCourse);
    state.blocks = [];
    var heights = [62, 44, 56, 36, 52, 40, 58, 34, 50, 42, 60, 38, 54, 46, 64, 40, 56];
    for (var i = 0; i <= n; i++) {
      state.blocks.push({
        x: 7 + (86 * i) / n,
        y: heights[(i + state.course) % heights.length],
        exit: i === n,
        checkpoint: i === Math.floor(n / 2),
        sinks: i >= Math.ceil(n * SETTINGS.sinkFromFraction) && i < n
      });
    }
    state.checkpointIndex = Math.floor(n / 2);
  }
  function blockCount() { return state.blocks.length - 1; }
  function renderBlocks() {
    $('tw-blocks').innerHTML = state.blocks.map(function (b, i) {
      var cls = 'tw-block' + (b.exit ? ' exit' : '') + (b.checkpoint ? ' checkpoint' : '');
      return '<div class="' + cls + '" data-block="' + i + '" style="left:' + b.x +
        '%;top:' + b.y + '%">' + (b.exit ? '🚪' : b.checkpoint ? '🚩' : (i + '')) + '</div>';
    }).join('');
    renderPlayer();
  }
  function renderPlayer() {
    var b = state.blocks[state.blockIndex];
    if (!b) return;
    var p = $('tw-player');
    p.style.left = b.x + '%';
    p.style.top = b.y + '%';
    p.classList.toggle('steady', Date.now() < state.steadyUntil);
    var cage = $('tw-cage');
    if (Date.now() < state.cageUntil) {
      cage.classList.remove('hidden');
      cage.style.left = b.x + '%';
      cage.style.top = b.y + '%';
      $('tw-cage-count').textContent = Math.ceil((state.cageUntil - Date.now()) / 1000) + 's';
    } else cage.classList.add('hidden');
    var monster = $('tw-monster');
    if (state.monsterDeadline && Date.now() < state.monsterDeadline) {
      monster.classList.remove('hidden');
      monster.style.left = b.x + '%';
      monster.style.top = (b.y + 16) + '%';
    } else monster.classList.add('hidden');
  }
  function renderBoards() {
    function rows(map, byCoins) {
      return Object.keys(map).map(function (k) { return map[k]; })
        .sort(function (a, b) {
          return byCoins ? (b.coins - a.coins || b.count - a.count)
                         : (b.count - a.count || b.coins - a.coins);
        })
        .slice(0, SETTINGS.leaderboardRows)
        .map(function (r) {
          return { name: r.name, photoUrl: r.photoUrl || '',
            value: byCoins ? r.coins : r.count, color: TikLive.colorFor(r.name) };
        });
    }
    sabBoard.render(rows(state.saboteurs, true));
    helpBoard.render(rows(state.helpers, false));
  }
  function renderHud() {
    var now = Date.now();
    $('tw-course').textContent = state.course;
    $('tw-block').textContent = state.blockIndex + '/' + blockCount();
    $('tw-best').textContent = state.bestTimeMs ? fmtTime(state.bestTimeMs) : '—';
    $('tw-falls').textContent = state.falls;
    $('tw-progress-fill').style.width =
      (blockCount() ? (state.blockIndex / blockCount()) * 100 : 0) + '%';
    if (state.phase === 'setup') {
      $('tw-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('tw-next').innerHTML = '👀 Course ' + state.course + ' overview — ' + blockCount() +
        ' blocks to the exit. Run starts in ' + fmtClock(state.phaseEndsAt - now) + '!';
    } else if (state.phase === 'results') {
      $('tw-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('tw-next').textContent = '☣️ Next attempt in ' + fmtClock(state.phaseEndsAt - now) +
        ' — gifts queue up as hazards!';
    } else {
      $('tw-timer').textContent = fmtClock(state.runEndsAt - now);
      var bits = [];
      if (now < state.cageUntil) bits.push('🔒 CAGED ' + Math.ceil((state.cageUntil - now) / 1000) + 's');
      if (state.monsterDeadline) bits.push('🐙 MONSTER — JUMP!');
      if (now < state.steadyUntil) bits.push('💚 steady');
      if (state.offset > 40) bits.push('⚖️ balance ' + Math.round(100 - state.offset) + '%');
      if (state.hazardQueue.length) bits.push('⏳ ' + state.hazardQueue.length + ' hazards queued');
      $('tw-next').textContent = '🏃 Block ' + state.blockIndex + '/' + blockCount() +
        (bits.length ? ' · ' + bits.join(' · ') : ' · SPACE to jump!');
    }
    renderPlayer();
  }
  function renderAll() { renderHud(); renderBoards(); }

  // ------------------------------------------------------------ run flow
  function startRun() {
    state.phase = 'run';
    state.attempts++;
    state.blockIndex = state.restartIndex;
    state.offset = 0;
    state.cageUntil = 0;
    state.monsterDeadline = 0;
    state.runStartedAt = Date.now();
    state.runEndsAt = Date.now() + SETTINGS.runMs;
    state.lastJumpAt = Date.now();
    state.landedAt = Date.now();
    $('tw-results').classList.add('hidden');
    renderBlocks();
    setMoment('🏃 GO! Course ' + state.course + ' — jump block to block, mind the water!');
    feed.push({ viewer: null, text: '🏃 Run started on course ' + state.course + '!' });
    TikLive.audio.beep(880, 140);
    renderAll();
    pumpHazards();
  }
  function endRun(cleared, reason) {
    if (state.phase !== 'run') return;
    state.phase = 'results';
    state.phaseEndsAt = Date.now() + SETTINGS.resultsMs;
    state.cageUntil = 0;
    state.monsterDeadline = 0;
    $('tw-warning').classList.add('hidden');
    var elapsed = Date.now() - state.runStartedAt;
    if (cleared) {
      state.coursesCleared++;
      state.clearTimes.push(elapsed);
      if (!state.bestTimeMs || elapsed < state.bestTimeMs) state.bestTimeMs = elapsed;
      state.results = { cleared: true, course: state.course, timeMs: elapsed,
        bestTimeMs: state.bestTimeMs, reason: reason };
      $('tw-results-emoji').textContent = '🏆🚪🎉';
      $('tw-results-title').textContent = 'COURSE ' + state.course + ' CLEAR!';
      $('tw-results-sub').textContent = 'Exit reached in ' + fmtTime(elapsed) +
        '! Best time ' + fmtTime(state.bestTimeMs) + '. Course ' + (state.course + 1) +
        ' is longer — gifts ready?';
      setMoment('🏆 CLEAR in ' + fmtTime(elapsed) + ' — next course is harder!');
      feed.push({ viewer: null, text: '🏆 Course ' + state.course + ' clear in ' + fmtTime(elapsed) + '!' });
      TikLive.audio.fanfare();
      burst('🏆', 12);
      state.course++;
      state.restartIndex = 0;
    } else {
      state.falls++;
      state.results = { cleared: false, course: state.course, timeMs: elapsed,
        bestTimeMs: state.bestTimeMs, reason: reason, blockIndex: state.blockIndex };
      $('tw-results-emoji').textContent = '🐙☣️💦';
      $('tw-results-title').textContent = reason === 'timeout' ? '⏱️ TIME UP!' : '💦 INTO THE TOXIC WATER!';
      var restartNote = SETTINGS.checkpointEnabled && state.blockIndex >= state.checkpointIndex
        ? 'Restarting from the 🚩 checkpoint (block ' + state.checkpointIndex + ').'
        : 'Restarting from the beginning.';
      $('tw-results-sub').textContent = reasonText(reason) + ' ' + restartNote;
      setMoment('💦 ' + reasonText(reason));
      feed.push({ viewer: null, text: '💦 Fall #' + state.falls + ' — ' + reasonText(reason) });
      TikLive.audio.sad();
      burst('🐙', 10);
      state.restartIndex = SETTINGS.checkpointEnabled && state.blockIndex >= state.checkpointIndex
        ? state.checkpointIndex : 0;
    }
    $('tw-results-stats').innerHTML =
      '<span class="tw-stat">🏁 Course ' + state.course + '</span>' +
      '<span class="tw-stat">🏆 Cleared ' + state.coursesCleared + '</span>' +
      '<span class="tw-stat">💀 Falls ' + state.falls + '</span>' +
      '<span class="tw-stat">⏱️ Best ' + (state.bestTimeMs ? fmtTime(state.bestTimeMs) : '—') + '</span>';
    $('tw-results').classList.remove('hidden');
    renderAll(); save();
  }
  function reasonText(reason) {
    return reason === 'monster' ? 'The monster grabbed the runner! 🐙'
      : reason === 'push' ? 'Pushed clean off the block! 💨'
      : reason === 'sink' ? 'The block sank into the toxic water! 🧱'
      : reason === 'timeout' ? 'The run timer ran out! ⏱️'
      : 'Splash! The water is lethal. ☣️';
  }
  function nextAttempt() {
    state.phase = 'setup';
    state.phaseEndsAt = Date.now() + SETTINGS.setupMs;
    buildCourse();
    state.blockIndex = state.restartIndex;
    $('tw-results').classList.add('hidden');
    renderBlocks();
    setMoment('👀 Course ' + state.course + ' overview — ' + blockCount() + ' blocks to the exit!');
    renderAll();
  }

  // ------------------------------------------------------------ jumping
  function jump(byAuto) {
    if (state.phase !== 'run' || state.jumping) return false;
    if (Date.now() < state.cageUntil) {
      if (!byAuto) { TikLive.audio.thud(); setMoment('🔒 CAGED — cannot jump yet!'); }
      return false;
    }
    state.jumping = true;
    state.lastJumpAt = Date.now();
    var p = $('tw-player');
    p.classList.remove('jumping');
    void p.offsetWidth;
    p.classList.add('jumping');
    TikLive.audio.pop();
    var escapedMonster = !!state.monsterDeadline;
    if (escapedMonster) {
      state.monsterDeadline = 0;
      setMoment('🐙 The monster lunges — and misses! Quick jump!');
      feed.push({ viewer: null, text: '🐙 Monster missed — runner escaped!' });
      burst('💦', 6);
    }
    state.blockIndex++;
    state.landedAt = Date.now();
    renderBlocks();
    setTimeout(function () {
      state.jumping = false;
      if (state.phase !== 'run') return;
      if (state.blockIndex >= blockCount()) { endRun(true, 'exit'); return; }
      if (state.blockIndex === state.checkpointIndex) {
        setMoment('🚩 Checkpoint reached — falls restart from here!');
        feed.push({ viewer: null, text: '🚩 Checkpoint reached!' });
        TikLive.audio.chaChing();
      }
      renderAll();
    }, 480);
    renderAll();
    return true;
  }

  // ------------------------------------------------------------ hazards
  function queueHazard(ev, tier) {
    if (state.hazardQueue.length >= SETTINGS.maxQueuedHazards) {
      callout(ev, '☣️ <b>' + TikLive.escapeHtml(ev.viewer.name) +
        '</b> — hazard queue full, the monsters are busy!');
      feed.push({ viewer: ev.viewer, text: '⏳ hazard queue full — gift noted!' });
      return;
    }
    state.hazardQueue.push({ ev: ev, tier: tier });
    pumpHazards();
  }
  function pumpHazards() {
    while (state.phase === 'run' &&
           state.activeHazards < SETTINGS.maxConcurrentHazards &&
           state.hazardQueue.length) {
      applyHazard(state.hazardQueue.shift());
    }
    renderHud();
  }
  function applyHazard(item) {
    var ev = item.ev, tier = item.tier;
    state.hazardsApplied++;
    state.lastHazard = { tier: tier, by: ev.viewer.name, at: Date.now() };
    record(state.saboteurs, ev, ev.coins);
    if (tier === 'small') {
      var steady = Date.now() < state.steadyUntil;
      var amount = steady ? SETTINGS.pushAmount / 2 : SETTINGS.pushAmount;
      state.offset = Math.min(130, state.offset + amount);
      callout(ev, '💨 <b>' + TikLive.escapeHtml(ev.viewer.name) + '</b> PUSHED the runner!' +
        (steady ? ' (steady buff halved it 💚)' : ''));
      setMoment('💨 Push! Balance at ' + Math.max(0, Math.round(100 - state.offset)) + '%!');
      feed.push({ viewer: ev.viewer, text: '💨 push! Balance ' + Math.max(0, Math.round(100 - state.offset)) + '%' });
      var p = $('tw-player');
      p.classList.remove('pushed');
      void p.offsetWidth;
      p.classList.add('pushed');
      TikLive.audio.thud();
      burst('💨', 5);
      if (state.offset >= 100) { endRun(false, 'push'); return; }
      renderAll();
      return;
    }
    // Medium / large: warning banner first, then the hazard lands.
    state.activeHazards++;
    var warn = $('tw-warning');
    warn.textContent = tier === 'medium'
      ? '⚠️ LOCK-UP INCOMING from ' + ev.viewer.name + '! 🔒'
      : '⚠️ MONSTER INCOMING from ' + ev.viewer.name + '! 🐙';
    warn.classList.remove('hidden');
    TikLive.audio.beep(440, 220);
    setTimeout(function () {
      warn.classList.add('hidden');
      if (state.phase !== 'run') { state.activeHazards--; return; }
      if (tier === 'medium') {
        state.cageUntil = Date.now() + SETTINGS.cageMs;
        callout(ev, '🔒 <b>' + TikLive.escapeHtml(ev.viewer.name) +
          '</b> LOCKED the runner in a cage!');
        setMoment('🔒 Caged for ' + Math.round(SETTINGS.cageMs / 1000) + 's — no jumping!');
        feed.push({ viewer: ev.viewer, text: '🔒 lock-up cage!' });
        TikLive.audio.thud();
        burst('🔒', 7);
        setTimeout(function () {
          state.activeHazards = Math.max(0, state.activeHazards - 1);
          if (state.phase === 'run') {
            setMoment('🔓 Cage open — jump!');
            state.lastJumpAt = Date.now(); // autopilot resumes from here
          }
          pumpHazards();
        }, SETTINGS.cageMs);
      } else {
        state.monsterDeadline = Date.now() + SETTINGS.monsterMs;
        state.monsterBlock = state.blockIndex;
        callout(ev, '🐙 <b>' + TikLive.escapeHtml(ev.viewer.name) +
          '</b> RELEASED A MONSTER!');
        setMoment('🐙 MONSTER! Jump within ' + (SETTINGS.monsterMs / 1000) + 's or get grabbed!');
        feed.push({ viewer: ev.viewer, text: '🐙 released a monster!' });
        TikLive.audio.sad();
        burst('🐙', 9);
        setTimeout(function () {
          state.activeHazards = Math.max(0, state.activeHazards - 1);
          pumpHazards();
        }, SETTINGS.monsterMs);
      }
      renderAll();
    }, SETTINGS.hazardWarningMs);
    renderAll();
  }
  function steadyBuff(ev, why) {
    state.steadyUntil = Date.now() + SETTINGS.steadyMs;
    state.offset = Math.max(0, state.offset - 18);
    record(state.helpers, ev, 0);
    feed.push({ viewer: ev.viewer, text: '💚 steady buff (' + why + ')!' });
    setMoment('💚 Steady! ' + ev.viewer.name + ' steadies the runner — pushes halved!');
    renderAll();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ course: state.course, coursesCleared: state.coursesCleared,
      falls: state.falls, bestTimeMs: state.bestTimeMs,
      clearTimes: state.clearTimes.slice(-10) });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.bestTimeMs = saved.bestTimeMs || 0;
    state.coursesCleared = saved.coursesCleared || 0;
    state.falls = saved.falls || 0;
    state.clearTimes = saved.clearTimes || [];
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (!state.cooldowns.check('comment:' + ev.viewer.name, 3000)) return;
    // Cheers and taunts float over the course (escaped, truncated).
    var text = String(ev.text || '').slice(0, 42);
    if (!text) return;
    var f = document.createElement('span');
    f.className = 'tw-floater';
    f.textContent = ev.viewer.name + ': ' + text;
    f.style.left = (6 + Math.random() * 46) + '%';
    f.style.top = (12 + Math.random() * 34) + '%';
    $('tw-floaters').appendChild(f);
    setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 2700);
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    if (state.likeRemainder >= SETTINGS.likesPerSteady) {
      state.likeRemainder = state.likeRemainder % SETTINGS.likesPerSteady;
      steadyBuff(ev, 'likes');
      burst('❤️', 4);
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    if (!state.cooldowns.check('hazard:' + ev.viewer.name, SETTINGS.hazardCooldownMs)) {
      callout(ev, '☣️ <b>' + TikLive.escapeHtml(ev.viewer.name) +
        '</b> — hazard cooldown, the monsters need a breather!');
      feed.push({ viewer: ev.viewer, text: '⏳ hazard on cooldown — gift noted!' });
      record(state.saboteurs, ev, ev.coins);
      renderAll();
      return;
    }
    var what = tier === 'small' ? '💨 PUSH incoming!' :
      tier === 'medium' ? '🔒 LOCK-UP incoming!' : '🐙 MONSTER incoming!';
    callout(ev, '🎁 <b>' + TikLive.escapeHtml(ev.viewer.name) + '</b> — ' + what +
      (state.phase !== 'run' ? ' (queued for the run)' : ''));
    queueHazard(ev, tier);
    renderAll();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    steadyBuff(ev, 'share');
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    steadyBuff(ev, 'follow');
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — gifts push, cage, release monsters! ☣️' });
    burst('✨', 3);
  });

  // Streamer jump controls: SPACE or click/tap the scene.
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); jump(false); }
  });
  $('tw-scene').addEventListener('click', function () { jump(false); });

  // ------------------------------------------------------------ loops
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // disconnect: freeze every timer
      state.phaseEndsAt += dt;
      if (state.runEndsAt) state.runEndsAt += dt;
      if (state.cageUntil) state.cageUntil += dt;
      if (state.monsterDeadline) state.monsterDeadline += dt;
      if (state.steadyUntil) state.steadyUntil += dt;
      state.lastJumpAt += dt;
      state.landedAt += dt;
      return;
    }
    if (state.phase === 'setup' && now >= state.phaseEndsAt) { startRun(); return; }
    if (state.phase === 'results' && now >= state.phaseEndsAt) { nextAttempt(); return; }
    if (state.phase === 'run') {
      if (now >= state.runEndsAt) { endRun(false, 'timeout'); return; }
      // Fairness: the monster deadline pauses while caged — a cage +
      // monster combo must not be an unavoidable grab.
      if (state.monsterDeadline && now < state.cageUntil) state.monsterDeadline += dt;
      if (state.monsterDeadline && now >= state.monsterDeadline) {
        state.monsterDeadline = 0;
        endRun(false, 'monster');
        return;
      }
      // Balance recovery (twice as fast while steady).
      var decay = SETTINGS.pushDecayPerSec * (now < state.steadyUntil ? 2 : 1) * (dt / 1000);
      state.offset = Math.max(0, state.offset - decay);
      // Sinking blocks.
      var b = state.blocks[state.blockIndex];
      if (b && b.sinks) {
        var sinkMs = Math.max(3500, SETTINGS.sinkMs - (state.course - 1) * 700);
        var stood = now - state.landedAt;
        var el = document.querySelector('[data-block="' + state.blockIndex + '"]');
        if (el) el.classList.toggle('sinking', stood > sinkMs * 0.45);
        if (stood >= sinkMs) { endRun(false, 'sink'); return; }
      }
      // Autopilot hop if the streamer hasn't jumped.
      if (SETTINGS.autoJumpMs > 0 && !state.jumping && now >= state.cageUntil &&
          now - state.lastJumpAt >= SETTINGS.autoJumpMs) {
        jump(true);
        return;
      }
      pumpHazards();
    }
    renderHud();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var twC = $('tw-canvas'), twX = twC.getContext('2d');
  var TW_W = 1032, TW_H = 1100, TW_WATER = 818;
  var twParts = [], twT0 = Date.now();
  var twPrev = { block: -1, offset: 0, cage: false, monster: false, steady: false,
    phase: '', falls: 0, cleared: 0, likes: 0, comments: 0 };
  var twJump = null, twLandAt = 0, twPushAt = 0, twCageAt = 0, twMonsterAt = 0,
      twSteadyAt = 0, twHeartAt = 0;
  function twHash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function twRR(x, y, w, h, r) { twX.beginPath(); twX.moveTo(x + r, y); twX.arcTo(x + w, y, x + w, y + h, r); twX.arcTo(x + w, y + h, x, y + h, r); twX.arcTo(x, y + h, x, y, r); twX.arcTo(x, y, x + w, y, r); twX.closePath(); }
  function twCirc(x, y, r, c) { twX.fillStyle = c; twX.beginPath(); twX.arc(x, y, r, 0, 7); twX.fill(); }
  function twEll(x, y, rx, ry, c, rot) { twX.fillStyle = c; twX.beginPath(); twX.ellipse(x, y, rx, ry, rot || 0, 0, 7); twX.fill(); }
  function twLine(x1, y1, x2, y2, c, w) { twX.strokeStyle = c; twX.lineWidth = w; twX.lineCap = 'round'; twX.beginPath(); twX.moveTo(x1, y1); twX.lineTo(x2, y2); twX.stroke(); }
  function twPoly(pts, c) { twX.fillStyle = c; twX.beginPath(); twX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) twX.lineTo(pts[i][0], pts[i][1]); twX.closePath(); twX.fill(); }
  function twSpawn(x, y, n, colors, spread, up, size, grav, shape) {
    for (var i = 0; i < n; i++) twParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread,
      vy: -Math.random() * up - 14, life: 1, decay: 0.008 + Math.random() * 0.016,
      c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav,
      rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, shape: shape || 'dot' });
    if (twParts.length > 460) twParts.splice(0, twParts.length - 460);
  }
  function twDrawParts() {
    for (var i = twParts.length - 1; i >= 0; i--) { var p = twParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { twParts.splice(i, 1); continue; }
      twX.save(); twX.globalAlpha = Math.min(1, p.life * 1.7); twX.translate(p.x, p.y); twX.rotate(p.rot); twX.fillStyle = p.c;
      if (p.shape === 'rect') twX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      else if (p.shape === 'ring') { twX.strokeStyle = p.c; twX.lineWidth = 3; twX.beginPath(); twX.arc(0, 0, p.s * (1.6 - p.life), 0, 7); twX.stroke(); }
      else if (p.shape === 'heart') { twX.beginPath(); twX.moveTo(0, p.s * 0.55);
        twX.bezierCurveTo(-p.s, -p.s * 0.1, -p.s * 0.45, -p.s * 0.85, 0, -p.s * 0.3);
        twX.bezierCurveTo(p.s * 0.45, -p.s * 0.85, p.s, -p.s * 0.1, 0, p.s * 0.55); twX.fill(); }
      else { twX.beginPath(); twX.arc(0, 0, p.s / 2, 0, 7); twX.fill(); }
      twX.restore(); }
    twX.globalAlpha = 1;
  }
  function twBlockPos(b) { return { x: b.x / 100 * TW_W, y: 212 + b.y * 6.35 }; }
  function twSplash(x, y, big) {
    twSpawn(x, y, big ? 30 : 14, ['#d9f99d', '#a3e635', '#ecfccb', '#65a30d'], big ? 420 : 240, big ? 340 : 220, 12, 560);
    twSpawn(x, y, 3, ['rgba(217,249,157,.9)'], 30, 10, 26, 0, 'ring');
  }

  // ---- scenery pieces ----
  function twSky(t) {
    var g = twX.createLinearGradient(0, 0, 0, TW_WATER);
    g.addColorStop(0, '#04150f'); g.addColorStop(0.38, '#0b2e1d');
    g.addColorStop(0.72, '#274d1c'); g.addColorStop(1, '#4d6218');
    twX.fillStyle = g; twX.fillRect(0, 0, TW_W, TW_H);
    // stars / toxic spores
    for (var i = 0; i < 90; i++) {
      var sx = twHash(i) * TW_W, sy = twHash(i + 200) * 430;
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.7 + twHash(i + 9)) + i));
      twX.globalAlpha = tw * (sy > 330 ? 0.35 : 0.9);
      twCirc(sx, sy, 1.4 + twHash(i + 40) * 2.2, i % 5 ? '#fef9c3' : '#bef264');
    }
    twX.globalAlpha = 1;
    // sickly moon + halo (top-left, clear of the exit)
    var mg = twX.createRadialGradient(158, 138, 20, 158, 138, 210);
    mg.addColorStop(0, 'rgba(217,249,157,.5)'); mg.addColorStop(1, 'rgba(217,249,157,0)');
    twX.fillStyle = mg; twX.fillRect(0, 0, 430, 380);
    twCirc(158, 138, 64, '#e7f6c8');
    twCirc(132, 116, 13, 'rgba(132,158,92,.45)'); twCirc(182, 158, 17, 'rgba(132,158,92,.4)');
    twCirc(160, 178, 9, 'rgba(132,158,92,.45)'); twCirc(196, 112, 8, 'rgba(132,158,92,.4)');
    twX.strokeStyle = 'rgba(101,163,13,.55)'; twX.lineWidth = 4;
    twX.beginPath(); twX.arc(158, 138, 64, 0, 7); twX.stroke();
    // slow toxic clouds crossing the moon
    for (var c = 0; c < 4; c++) {
      var cx = ((twHash(c + 70) * 1300 + t * (9 + c * 4)) % 1350) - 170;
      var cy = 78 + c * 62 + Math.sin(t * 0.4 + c) * 7;
      twX.globalAlpha = 0.30;
      twEll(cx, cy, 118, 27, '#365314'); twEll(cx + 62, cy + 9, 84, 21, '#365314');
      twEll(cx - 66, cy + 10, 76, 19, '#2c4a12');
      twX.globalAlpha = 1;
    }
  }
  function twFactory(t) {
    // ruined plant skyline on the far shore
    var base = 452;
    twX.fillStyle = '#0a2117';
    twX.beginPath(); twX.moveTo(0, base);
    twX.lineTo(0, 398); twX.lineTo(120, 398); twX.lineTo(120, 356); twX.lineTo(196, 356);
    twX.lineTo(196, 410); twX.lineTo(330, 410); twX.lineTo(330, 372); twX.lineTo(430, 372);
    twX.lineTo(430, base); twX.lineTo(640, base); twX.lineTo(640, 388); twX.lineTo(760, 388);
    twX.lineTo(760, 344); twX.lineTo(846, 344); twX.lineTo(846, 404); twX.lineTo(1032, 404);
    twX.lineTo(1032, base); twX.closePath(); twX.fill();
    // chimneys + drifting smoke
    var chim = [[158, 356, 250], [706, 388, 272], [902, 404, 318]];
    for (var i = 0; i < chim.length; i++) {
      var cx = chim[i][0], top = chim[i][2];
      twX.fillStyle = '#0a2117'; twX.fillRect(cx - 17, top, 34, chim[i][1] - top);
      twX.fillStyle = '#7f1d1d'; twX.fillRect(cx - 17, top, 34, 12);
      twCirc(cx, top - 8, 5, (Math.sin(t * 3.4 + i * 2) > 0 ? '#f87171' : '#7f1d1d'));
      for (var s = 0; s < 6; s++) {
        var pr = ((t * 0.055 + s / 6 + i * 0.23) % 1);
        twX.globalAlpha = 0.17 * (1 - pr);
        twEll(cx + pr * 84 + Math.sin(t + s) * 7, top - 16 - pr * 118, 15 + pr * 34, 12 + pr * 24, '#a8b89a');
      }
      twX.globalAlpha = 1;
    }
    // lit windows + tanks + pipes
    var bldgs = [[8, 404, 104, 40], [128, 362, 60, 82], [204, 416, 118, 28], [338, 378, 84, 66],
      [648, 394, 104, 50], [768, 350, 70, 94], [854, 410, 168, 34]];
    for (var wnd = 0; wnd < 42; wnd++) {
      var bd = bldgs[wnd % bldgs.length];
      var wx = bd[0] + twHash(wnd + 500) * Math.max(10, bd[2] - 14), wy = bd[1] + twHash(wnd + 600) * Math.max(8, bd[3] - 16);
      twX.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.9 + wnd * 1.7));
      twX.fillStyle = wnd % 4 ? '#fde68a' : '#bef264'; twX.fillRect(wx, wy, 11, 14);
    }
    twX.globalAlpha = 1;
    twEll(520, 414, 62, 40, '#0d2a1c'); twEll(520, 382, 62, 15, '#123524');
    twLine(452, 428, 640, 428, '#0d2a1c', 13);
    twLine(196, 392, 330, 392, '#0d2a1c', 10);
    // dead trees
    var trees = [64, 966, 590];
    for (var tr = 0; tr < trees.length; tr++) {
      var tx = trees[tr], sway = Math.sin(t * 0.8 + tr * 2) * 3;
      twLine(tx, 462, tx + sway, 392, '#06180f', 11);
      twLine(tx + sway * 0.6, 420, tx - 38, 382, '#06180f', 7);
      twLine(tx + sway * 0.8, 408, tx + 42, 368, '#06180f', 7);
      twLine(tx + 42, 368, tx + 62, 344, '#06180f', 5);
      twLine(tx - 38, 382, tx - 58, 358, '#06180f', 5);
    }
    // far shore bank
    var bg = twX.createLinearGradient(0, 438, 0, 560);
    bg.addColorStop(0, '#173d24'); bg.addColorStop(1, 'rgba(23,61,36,0)');
    twX.fillStyle = bg; twX.fillRect(0, 438, TW_W, 130);
  }
  function twFog(t, y, alpha, speed) {
    for (var i = 0; i < 6; i++) {
      var fx = ((twHash(i + y) * 1400 + t * speed * (i % 2 ? 1 : -0.7)) % 1450 + 1450) % 1450 - 210;
      twX.globalAlpha = alpha;
      twEll(fx, y + Math.sin(t * 0.5 + i * 2) * 8, 150, 24, '#d9f99d');
      twEll(fx + 110, y + 13, 120, 22, '#ecfccb');
    }
    twX.globalAlpha = 1;
  }
  function twWater(t, front) {
    var top = front ? TW_WATER + 78 : TW_WATER;
    var g = twX.createLinearGradient(0, top, 0, TW_H);
    if (front) { g.addColorStop(0, 'rgba(101,163,13,.42)'); g.addColorStop(0.35, 'rgba(63,98,18,.82)'); g.addColorStop(1, '#142b05'); }
    else { g.addColorStop(0, '#84cc16'); g.addColorStop(0.3, '#4d7c0f'); g.addColorStop(1, '#1a2e05'); }
    twX.fillStyle = g; twX.beginPath(); twX.moveTo(0, TW_H);
    for (var x = 0; x <= TW_W; x += 24) {
      var y = top + Math.sin(x * 0.018 + t * (front ? 2.5 : 1.7)) * 8 + Math.sin(x * 0.043 - t * 3.1) * 4;
      twX.lineTo(x, y);
    }
    twX.lineTo(TW_W, TW_H); twX.closePath(); twX.fill();
    if (front) return;
    // glowing slicks
    for (var i = 0; i < 7; i++) {
      var sx = 70 + twHash(i + 800) * 890, sy = TW_WATER + 22 + twHash(i + 900) * 96;
      var pulse = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 2.2);
      twX.globalAlpha = 0.20 + pulse * 0.30;
      twEll(sx + Math.sin(t * 0.6 + i) * 16, sy, 74 + pulse * 30, 13, i % 3 ? '#bef264' : '#c084fc');
    }
    twX.globalAlpha = 1;
    // moonlight streaks
    twX.strokeStyle = 'rgba(236,252,203,.5)'; twX.lineWidth = 5; twX.lineCap = 'round';
    for (var m = 0; m < 9; m++) {
      var my = TW_WATER + 24 + m * 22, mw = 26 + twHash(m + 31) * 54;
      var mx = 158 + Math.sin(t * 2 + m * 1.8) * 20;
      twX.globalAlpha = 0.5 - m * 0.045;
      twX.beginPath(); twX.moveTo(mx - mw / 2, my); twX.lineTo(mx + mw / 2, my); twX.stroke();
    }
    twX.globalAlpha = 1;
    // rising bubbles
    for (var b = 0; b < 46; b++) {
      var pr = (twHash(b + 1200) + t * (0.05 + twHash(b + 1300) * 0.075)) % 1;
      var bx = 26 + twHash(b + 1400) * 980 + Math.sin(t * 2.4 + b) * 7;
      var by = TW_H - 26 - pr * (TW_H - TW_WATER - 44);
      twX.globalAlpha = 0.25 + pr * 0.6;
      twX.strokeStyle = '#ecfccb'; twX.lineWidth = 2.4;
      twX.beginPath(); twX.arc(bx, by, 3.5 + twHash(b + 1500) * 8.5, 0, 7); twX.stroke();
      twCirc(bx - 3, by - 3, 1.8, 'rgba(255,255,255,.9)');
    }
    twX.globalAlpha = 1;
    // drifting monster eyes under the surface
    for (var e = 0; e < 5; e++) {
      var ex = 110 + e * 205 + Math.sin(t * 0.32 + e * 2.4) * 54;
      var ey = TW_WATER + 58 + (e % 2) * 58 + Math.sin(t * 1.3 + e) * 6;
      var blink = (Math.sin(t * 0.9 + e * 3.1) > 0.965) ? 0.12 : 1;
      twEll(ex, ey + 12, 44, 17, 'rgba(20,43,5,.55)');
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        twEll(ex + s2 * 19, ey, 13, 13 * blink, '#fef9c3');
        if (blink > 0.5) { twCirc(ex + s2 * 19 + Math.sin(t * 0.7 + e) * 4, ey + 1, 6, '#1a2e05');
          twCirc(ex + s2 * 19 + 2, ey - 3, 2, '#fff'); }
      }
    }
    // ambient tentacle tips curling out of the water
    var tips = [238, 742, 928];
    for (var tp = 0; tp < tips.length; tp++) {
      var rise = 0.5 + 0.5 * Math.sin(t * 0.55 + tp * 2.3);
      if (rise < 0.25) continue;
      var tx2 = tips[tp] + Math.sin(t * 0.8 + tp) * 10, ty2 = TW_WATER + 30;
      var th = 54 * rise;
      twX.strokeStyle = '#7e22ce'; twX.lineWidth = 21; twX.lineCap = 'round';
      twX.beginPath(); twX.moveTo(tx2, ty2 + 26);
      twX.quadraticCurveTo(tx2 + 6, ty2 - th * 0.6, tx2 + 30, ty2 - th);
      twX.quadraticCurveTo(tx2 + 48, ty2 - th - 8, tx2 + 44, ty2 - th + 16); twX.stroke();
      twX.strokeStyle = 'rgba(216,180,254,.85)'; twX.lineWidth = 6;
      twX.beginPath(); twX.moveTo(tx2 - 4, ty2 + 18);
      twX.quadraticCurveTo(tx2 + 2, ty2 - th * 0.6, tx2 + 24, ty2 - th + 4); twX.stroke();
      for (var su = 0; su < 3; su++) twCirc(tx2 + 12 + su * 11, ty2 - th * (0.35 + su * 0.24), 4.4, '#e9d5ff');
      twX.strokeStyle = 'rgba(236,252,203,.65)'; twX.lineWidth = 3.4;
      twX.beginPath(); twX.ellipse(tx2 + 8, ty2 + 24, 44, 10, 0, 0, 7); twX.stroke();
    }
  }
  function twToxicSymbol(x, y, r, c) {
    twCirc(x, y, r * 0.30, c);
    for (var i = 0; i < 3; i++) {
      var a = -Math.PI / 2 + i * Math.PI * 2 / 3;
      twX.fillStyle = c; twX.beginPath();
      twX.arc(x, y, r, a - 0.52, a + 0.52);
      twX.arc(x, y, r * 0.46, a + 0.52, a - 0.52, true);
      twX.closePath(); twX.fill();
    }
  }
  function twBarrel(x, y, s, color, t) {
    twEll(x, y + 4, 52 * s, 11 * s, 'rgba(0,0,0,.4)');
    var g = twX.createLinearGradient(x - 42 * s, 0, x + 42 * s, 0);
    g.addColorStop(0, color); g.addColorStop(0.45, '#f8fafc'); g.addColorStop(0.52, color); g.addColorStop(1, '#1f2937');
    twX.fillStyle = g; twRR(x - 42 * s, y - 104 * s, 84 * s, 104 * s, 12 * s); twX.fill();
    twEll(x, y - 104 * s, 42 * s, 11 * s, '#d6d3d1');
    twX.strokeStyle = 'rgba(0,0,0,.45)'; twX.lineWidth = 5 * s;
    [0.24, 0.55, 0.84].forEach(function (f) {
      twX.beginPath(); twX.ellipse(x, y - 104 * s * f, 42 * s, 9 * s, 0, 0, Math.PI); twX.stroke();
    });
    twToxicSymbol(x, y - 56 * s, 21 * s, '#fef08a');
    // glowing drip
    var drip = (t * 0.4 + x) % 1;
    twCirc(x + 30 * s, y - 96 * s + drip * 62 * s, 4.4 * s, '#a3e635');
  }
  function twForeground(t) {
    // reeds both corners, swaying
    for (var side = 0; side < 2; side++) {
      for (var i = 0; i < 13; i++) {
        var rx = side ? TW_W - 8 - i * 15 - twHash(i + side * 40) * 22 : 8 + i * 15 + twHash(i) * 22;
        var rh = 120 + twHash(i + 90 + side * 30) * 150;
        var bend = Math.sin(t * 1.5 + i * 0.9 + side * 3) * 13 + (side ? -16 : 16);
        twX.strokeStyle = i % 3 ? '#14532d' : '#166534'; twX.lineWidth = 7; twX.lineCap = 'round';
        twX.beginPath(); twX.moveTo(rx, TW_H + 6);
        twX.quadraticCurveTo(rx + bend * 0.3, TW_H - rh * 0.6, rx + bend, TW_H - rh); twX.stroke();
        if (i % 4 === 0) twEll(rx + bend, TW_H - rh - 16, 8, 25, '#78350f', bend * 0.01);
      }
    }
    twBarrel(86, 962, 0.92, '#65a30d', t);
    twBarrel(170, 978, 0.72, '#7e22ce', t + 2);
    // warning sign, right foreground
    var sx = 934, sy = 862;
    twLine(sx, 1030, sx, sy + 44, '#44403c', 13);
    twX.save(); twX.translate(sx, sy); twX.rotate(Math.sin(t * 1.2) * 0.03 - 0.04);
    twPoly([[0, -58], [58, 42], [-58, 42]], '#facc15');
    twX.strokeStyle = '#1c1917'; twX.lineWidth = 7; twX.lineJoin = 'round';
    twX.beginPath(); twX.moveTo(0, -58); twX.lineTo(58, 42); twX.lineTo(-58, 42); twX.closePath(); twX.stroke();
    twToxicSymbol(0, 6, 25, '#1c1917');
    twX.restore();
    twX.fillStyle = '#fef9c3'; twX.font = '900 25px system-ui, sans-serif';
    twX.textAlign = 'center'; twX.textBaseline = 'middle';
    twX.fillText('TOXIC!', sx, sy + 76);
  }

  // ---- course blocks ----
  function twBlock(b, i, t, now) {
    var p = twBlockPos(b);
    var bob = Math.sin(t * 1.7 + i * 1.35) * 4;
    var isCurrent = i === state.blockIndex && state.phase === 'run';
    var sinkWarn = 0;
    if (isCurrent && b.sinks) {
      var sinkMs = Math.max(3500, SETTINGS.sinkMs - (state.course - 1) * 700);
      sinkWarn = Math.max(0, Math.min(1, (now - state.landedAt) / sinkMs));
    }
    var tilt = sinkWarn > 0.45 ? Math.sin(t * 17) * 0.035 * sinkWarn : Math.sin(t * 1.3 + i) * 0.008;
    var y = p.y + bob + sinkWarn * 17;
    // support pillar into the water + ripple + reflection
    twPoly([[p.x - 15, y + 30], [p.x + 15, y + 30], [p.x + 10, TW_WATER + 54], [p.x - 10, TW_WATER + 54]], 'rgba(68,64,60,.78)');
    twLine(p.x - 6, y + 44, p.x - 4, TW_WATER + 40, 'rgba(163,230,53,.35)', 5);
    twLine(p.x + 7, y + 60, p.x + 5, TW_WATER + 44, 'rgba(0,0,0,.35)', 4);
    twX.strokeStyle = 'rgba(236,252,203,.55)'; twX.lineWidth = 3.4;
    var rip = 40 + Math.sin(t * 2.2 + i * 2) * 9;
    twX.beginPath(); twX.ellipse(p.x, TW_WATER + 30, rip, 10, 0, 0, 7); twX.stroke();
    twX.globalAlpha = 0.4;
    twX.beginPath(); twX.ellipse(p.x, TW_WATER + 44, rip * 0.62, 7, 0, 0, 7); twX.stroke();
    twX.globalAlpha = 1;
    twX.save(); twX.translate(p.x, y); twX.rotate(tilt);
    // slab: front face then top face (simple 3D)
    var w = b.exit ? 132 : 114, h = 44, depth = 17;
    var front = twX.createLinearGradient(0, 0, 0, h);
    if (b.exit) { front.addColorStop(0, '#b45309'); front.addColorStop(1, '#78350f'); }
    else if (b.checkpoint) { front.addColorStop(0, '#0369a1'); front.addColorStop(1, '#0c2f4a'); }
    else { front.addColorStop(0, '#57534e'); front.addColorStop(1, '#292524'); }
    twX.fillStyle = front; twRR(-w / 2, 0, w, h, 9); twX.fill();
    // strata + cracks on front
    twX.strokeStyle = 'rgba(0,0,0,.4)'; twX.lineWidth = 3;
    twX.beginPath(); twX.moveTo(-w / 2 + 8, 17); twX.lineTo(w / 2 - 8, 15); twX.stroke();
    twX.beginPath(); twX.moveTo(-w / 4, 4); twX.lineTo(-w / 4 + 12, 22); twX.lineTo(-w / 4 + 4, 38); twX.stroke();
    twX.beginPath(); twX.moveTo(w / 3, 6); twX.lineTo(w / 3 - 10, 26); twX.stroke();
    if (sinkWarn > 0.45) { // glowing stress cracks
      twX.strokeStyle = 'rgba(250,204,21,' + (0.5 + 0.5 * Math.sin(t * 12)) + ')'; twX.lineWidth = 3.6;
      twX.beginPath(); twX.moveTo(-w / 3, 2); twX.lineTo(-8, 20); twX.lineTo(14, 12); twX.lineTo(w / 3, 30); twX.stroke();
    }
    // top face
    var top = twX.createLinearGradient(0, -depth, 0, 4);
    if (b.exit) { top.addColorStop(0, '#fde68a'); top.addColorStop(1, '#f59e0b'); }
    else if (b.checkpoint) { top.addColorStop(0, '#bae6fd'); top.addColorStop(1, '#38bdf8'); }
    else { top.addColorStop(0, '#e7e5e4'); top.addColorStop(1, '#a8a29e'); }
    twX.fillStyle = top; twX.beginPath();
    twX.moveTo(-w / 2, 2); twX.lineTo(-w / 2 + 15, -depth);
    twX.lineTo(w / 2 - 15, -depth); twX.lineTo(w / 2, 2); twX.closePath(); twX.fill();
    twX.strokeStyle = 'rgba(28,25,23,.55)'; twX.lineWidth = 3; twX.stroke();
    // moss + toxic puddle on top
    twEll(-w / 4, -8, 22, 6, 'rgba(101,163,13,.75)');
    twEll(w / 4, -11, 15, 5, 'rgba(163,230,53,.8)');
    twEll(w / 6, -5, 11, 4, 'rgba(192,132,252,.65)');
    // hazard stripes on sinking blocks
    if (b.sinks && !b.exit) {
      twX.save(); twRR(-w / 2, h - 15, w, 15, 6); twX.clip();
      for (var hs = -4; hs < 8; hs++) {
        twX.fillStyle = hs % 2 ? '#facc15' : '#1c1917';
        twPoly([[hs * 22, h], [hs * 22 + 13, h - 15], [hs * 22 + 26, h - 15], [hs * 22 + 13, h]], twX.fillStyle);
      }
      twX.restore();
    }
    // bolts + number plaque
    twCirc(-w / 2 + 13, 12, 4.4, '#d6d3d1'); twCirc(w / 2 - 13, 12, 4.4, '#d6d3d1');
    if (!b.exit && !b.checkpoint) {
      twX.fillStyle = 'rgba(0,0,0,.55)'; twRR(-19, 7, 38, 30, 8); twX.fill();
      twX.fillStyle = '#fef9c3'; twX.font = '900 24px system-ui, sans-serif';
      twX.textAlign = 'center'; twX.textBaseline = 'middle';
      twX.fillText(String(i), 0, 23);
    }
    if (i < state.blockIndex && state.phase !== 'setup') { // visited tick
      twX.strokeStyle = '#4ade80'; twX.lineWidth = 6; twX.lineCap = 'round';
      twX.beginPath(); twX.moveTo(-13, -24); twX.lineTo(-4, -15); twX.lineTo(15, -34); twX.stroke();
    }
    if (isCurrent) { // pulsing landing ring
      twX.strokeStyle = 'rgba(250,204,21,' + (0.55 + 0.4 * Math.sin(t * 6)) + ')';
      twX.lineWidth = 5;
      twX.beginPath(); twX.ellipse(0, -depth - 3, w * 0.50, 13, 0, 0, 7); twX.stroke();
    }
    twX.restore();
    if (b.checkpoint) twFlag(p.x - 40, y - 14, t);
    if (b.exit) twExitDoor(p.x, y - 14, t);
    if (sinkWarn > 0.45) { // sinking warning badge
      twCirc(p.x + 58, y - 58 + Math.sin(t * 9) * 4, 21, '#dc2626');
      twX.strokeStyle = '#fff'; twX.lineWidth = 4;
      twX.beginPath(); twX.arc(p.x + 58, y - 58 + Math.sin(t * 9) * 4, 21, 0, 7); twX.stroke();
      twX.fillStyle = '#fff'; twX.font = '900 30px system-ui, sans-serif';
      twX.textAlign = 'center'; twX.textBaseline = 'middle';
      twX.fillText('!', p.x + 58, y - 57 + Math.sin(t * 9) * 4);
    }
    return { x: p.x, y: y - depth };
  }
  function twFlag(x, y, t) {
    twLine(x, y, x, y - 104, '#e7e5e4', 7);
    twCirc(x, y - 108, 8, '#facc15');
    var wave = Math.sin(t * 7) * 7;
    twPoly([[x, y - 104], [x + 58, y - 92 + wave], [x, y - 72]], '#38bdf8');
    twPoly([[x, y - 104], [x + 58, y - 92 + wave], [x + 30, y - 88 + wave * 0.5], [x, y - 86]], '#7dd3fc');
    twCirc(x + 17, y - 90 + wave * 0.3, 6, '#fff');
    var g = twX.createRadialGradient(x + 8, y - 60, 6, x + 8, y - 60, 84);
    g.addColorStop(0, 'rgba(56,189,248,.4)'); g.addColorStop(1, 'rgba(56,189,248,0)');
    twX.fillStyle = g; twX.fillRect(x - 80, y - 150, 176, 176);
  }
  function twExitDoor(x, y, t) {
    x = Math.min(x, TW_W - 92);
    var glow = 0.65 + 0.35 * Math.sin(t * 3.2);
    var g = twX.createRadialGradient(x, y - 92, 14, x, y - 92, 190);
    g.addColorStop(0, 'rgba(253,224,71,' + 0.5 * glow + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
    twX.fillStyle = g; twX.fillRect(x - 195, y - 290, 390, 390);
    // stone arch + pillars
    twX.fillStyle = '#78716c'; twRR(x - 66, y - 196, 132, 200, 58); twX.fill();
    twX.fillStyle = '#57534e'; twRR(x - 66, y - 196, 132, 200, 58); twX.globalAlpha = 0.35; twX.fill(); twX.globalAlpha = 1;
    for (var s = 0; s < 5; s++) {
      twX.strokeStyle = 'rgba(0,0,0,.35)'; twX.lineWidth = 3.4;
      twX.beginPath(); twX.moveTo(x - 64, y - 150 + s * 36); twX.lineTo(x + 64, y - 150 + s * 36); twX.stroke();
    }
    twEll(x - 44, y - 182, 20, 8, 'rgba(101,163,13,.8)');
    twEll(x + 40, y - 196, 24, 9, 'rgba(101,163,13,.7)');
    // glowing doorway
    var dg = twX.createLinearGradient(0, y - 178, 0, y);
    dg.addColorStop(0, '#fef9c3'); dg.addColorStop(0.55, '#fde047'); dg.addColorStop(1, '#f59e0b');
    twX.fillStyle = dg; twRR(x - 44, y - 178, 88, 182, 42); twX.fill();
    // open door panel, swung left
    twPoly([[x - 44, y - 160], [x - 86, y - 138], [x - 86, y - 8], [x - 44, y]], '#92400e');
    twPoly([[x - 78, y - 128], [x - 52, y - 142], [x - 52, y - 24], [x - 78, y - 14]], '#b45309');
    twCirc(x - 56, y - 78, 6, '#facc15');
    // light rays + sparkles spilling out
    twX.globalAlpha = 0.20 * glow;
    twPoly([[x - 40, y - 170], [x + 40, y - 170], [x + 118, y + 6], [x - 118, y + 6]], '#fef08a');
    twX.globalAlpha = 1;
    for (var sp = 0; sp < 6; sp++) {
      var sy = y - 160 + ((t * 34 + sp * 47) % 165);
      var sx = x + Math.sin(t * 2.4 + sp * 2.1) * 34;
      twCirc(sx, sy, 3.6, '#fff7cc');
    }
    // EXIT sign
    twX.fillStyle = '#14532d'; twRR(x - 52, y - 238, 104, 44, 12); twX.fill();
    twX.strokeStyle = '#4ade80'; twX.lineWidth = 4; twRR(x - 52, y - 238, 104, 44, 12); twX.stroke();
    twX.fillStyle = '#ecfccb'; twX.font = '900 32px system-ui, sans-serif';
    twX.textAlign = 'center'; twX.textBaseline = 'middle';
    twX.fillText('EXIT →', x, y - 215);
    twLine(x - 34, y - 194, x - 34, y - 206, '#44403c', 5);
    twLine(x + 34, y - 194, x + 34, y - 206, '#44403c', 5);
  }

  // ---- runner ----
  function twRunner(x, feetY, s, t, pose, lean) {
    var bob = pose === 'idle' ? Math.sin(t * 3.4) * 3.2 : 0;
    var squash = 1;
    var landAge = (Date.now() - twLandAt) / 1000;
    if (landAge < 0.28 && pose === 'idle') squash = 1 - Math.sin(landAge / 0.28 * Math.PI) * 0.13;
    twX.save(); twX.translate(x, feetY + bob); twX.rotate(lean || 0); twX.scale(s, s * squash);
    var skin = '#f0b98a', jacket = '#f59e0b', jacketD = '#d97706', pants = '#155e75';
    var hipY = -72, shY = -118, headY = -152;
    // backpack (behind, left side)
    twX.fillStyle = '#0d9488'; twRR(-46, -128, 34, 58, 13); twX.fill();
    twX.fillStyle = '#14b8a6'; twRR(-46, -128, 34, 22, 11); twX.fill();
    twCirc(-29, -92, 8, '#facc15');
    twToxicSymbol(-29, -92, 6, '#14532d');
    // legs + shoes by pose
    var run = Math.sin(t * 11) * 13;
    if (pose === 'jump') {
      twLine(-11, hipY, -26, -40, pants, 17); twLine(-26, -40, -12, -12, pants, 15);
      twLine(12, hipY, 30, -48, pants, 17); twLine(30, -48, 44, -22, pants, 15);
      twEll(-8, -8, 17, 8, '#dc2626'); twEll(50, -18, 17, 8, '#dc2626');
      twEll(-8, -12, 17, 5, '#fff'); twEll(50, -22, 17, 5, '#fff');
    } else if (pose === 'fall') {
      twLine(-11, hipY, -34, -34, pants, 17); twLine(12, hipY, 38, -40, pants, 17);
      twEll(-40, -30, 17, 8, '#dc2626'); twEll(45, -36, 17, 8, '#dc2626');
    } else if (pose === 'celebrate') {
      var hop = Math.abs(Math.sin(t * 6)) * 9;
      twLine(-11, hipY - hop, -17, -8, pants, 17); twLine(12, hipY - hop, 19, -8, pants, 17);
      twEll(-13, -5, 18, 8, '#dc2626'); twEll(24, -5, 18, 8, '#dc2626');
      twEll(-13, -9, 18, 5, '#fff'); twEll(24, -9, 18, 5, '#fff');
      hipY -= hop; shY -= hop; headY -= hop;
    } else {
      var step = pose === 'idle' ? Math.sin(t * 3.4) * 3 : run * 0.3;
      twLine(-11, hipY, -16 - step, -8, pants, 17);
      twLine(12, hipY, 18 + step, -8, pants, 17);
      twEll(-11 - step, -5, 18, 8, '#dc2626'); twEll(24 + step, -5, 18, 8, '#dc2626');
      twEll(-11 - step, -9, 18, 5, '#fff'); twEll(24 + step, -9, 18, 5, '#fff');
      // knee pads
      twCirc(-14 - step * 0.5, -40, 9, '#0e7490'); twCirc(15 + step * 0.5, -40, 9, '#0e7490');
    }
    // torso: rain jacket with zipper, pocket, belt, reflective stripe
    var tg = twX.createLinearGradient(-30, 0, 32, 0);
    tg.addColorStop(0, jacketD); tg.addColorStop(0.5, jacket); tg.addColorStop(1, jacketD);
    twX.fillStyle = tg; twRR(-31, shY - 8, 63, 66, 19); twX.fill();
    twX.fillStyle = '#fef08a'; twX.fillRect(-31, shY + 34, 63, 9);
    twLine(1, shY - 4, 1, hipY + 4, '#92400e', 5);
    twX.fillStyle = jacketD; twRR(-26, shY + 12, 19, 17, 5); twX.fill();
    twRR(10, shY + 12, 19, 17, 5); twX.fill();
    twX.fillStyle = '#78350f'; twRR(-31, hipY - 4, 63, 13, 5); twX.fill();
    twCirc(1, hipY + 2, 7, '#facc15');
    twToxicSymbol(19, shY + 20, 7, '#14532d');
    // arms by pose
    var wave = Math.sin(t * 8) * 8;
    function arm(sx, ex, ey, hx, hy) {
      twLine(sx, shY + 6, ex, ey, jacket, 16);
      twLine(ex, ey, hx, hy, jacketD, 14);
      twCirc(hx, hy, 10, skin);
    }
    if (pose === 'jump' || pose === 'celebrate' || pose === 'fall') {
      arm(-27, -52, shY - 26 + wave * 0.5, -58, shY - 58 + wave);
      arm(28, 54, shY - 30 - wave * 0.5, 62, shY - 62 - wave);
    } else if (pose === 'caged') {
      arm(-27, -50, shY + 22, -56, shY - 12);
      arm(28, 52, shY + 22, 58, shY - 12);
    } else if (pose === 'pushed' || pose === 'scared') {
      arm(-27, -56, shY - 4 + wave, -66, shY + 22);
      arm(28, 56, shY - 14 - wave, 68, shY + 10);
    } else {
      var swing = Math.sin(t * 3.4) * 7;
      arm(-27, -46, shY + 30, -40, shY + 58 + swing);
      arm(28, 48, shY + 28, 54, shY + 52 - swing);
    }
    // neck + head
    twX.fillStyle = skin; twRR(-10, headY + 26, 21, 20, 7); twX.fill();
    twCirc(0, headY, 37, skin);
    twEll(-36, headY + 4, 8, 11, skin); twEll(36, headY + 4, 8, 11, skin);
    // hair + red headband with fluttering tails
    twX.fillStyle = '#3b2314';
    twX.beginPath(); twX.arc(0, headY - 6, 37, Math.PI * 1.02, Math.PI * 1.98); twX.fill();
    twEll(-24, headY - 27, 17, 13, '#3b2314'); twEll(8, headY - 36, 20, 14, '#3b2314');
    twEll(28, headY - 24, 14, 11, '#3b2314');
    twX.fillStyle = '#dc2626'; twRR(-38, headY - 25, 76, 15, 7); twX.fill();
    twCirc(0, headY - 17, 7, '#facc15');
    var flutter = Math.sin(t * 9) * 6;
    twPoly([[-36, headY - 18], [-62, headY - 6 + flutter], [-38, headY - 2]], '#b91c1c');
    twPoly([[-36, headY - 12], [-58, headY + 8 - flutter], [-36, headY + 2]], '#dc2626');
    // face
    var blink = (Math.sin(t * 1.35) > 0.982 && pose === 'idle');
    var lookX = pose === 'scared' || pose === 'caged' ? 0 : 4;
    if (pose === 'pushed' || pose === 'fall') { // dizzy X eyes
      twLine(-20, headY - 2, -7, headY + 11, '#1c1917', 5); twLine(-7, headY - 2, -20, headY + 11, '#1c1917', 5);
      twLine(8, headY - 2, 21, headY + 11, '#1c1917', 5); twLine(21, headY - 2, 8, headY + 11, '#1c1917', 5);
    } else if (blink || pose === 'celebrate') {
      twX.strokeStyle = '#1c1917'; twX.lineWidth = 4.6; twX.lineCap = 'round';
      twX.beginPath(); twX.arc(-14, headY + 6, 8, Math.PI * 1.08, Math.PI * 1.92); twX.stroke();
      twX.beginPath(); twX.arc(15, headY + 6, 8, Math.PI * 1.08, Math.PI * 1.92); twX.stroke();
    } else {
      var er = pose === 'scared' ? 9.5 : 7.6;
      twCirc(-14, headY + 4, er, '#fff'); twCirc(15, headY + 4, er, '#fff');
      twCirc(-14 + lookX, headY + 5, er * 0.52, '#1c1917');
      twCirc(15 + lookX, headY + 5, er * 0.52, '#1c1917');
      twCirc(-11 + lookX, headY + 1, 2.2, '#fff'); twCirc(18 + lookX, headY + 1, 2.2, '#fff');
    }
    // brows
    twX.strokeStyle = '#3b2314'; twX.lineWidth = 5; twX.lineCap = 'round';
    twX.beginPath();
    if (pose === 'scared' || pose === 'caged') {
      twX.moveTo(-23, headY - 6); twX.lineTo(-6, headY - 13);
      twX.moveTo(24, headY - 6); twX.lineTo(7, headY - 13);
    } else if (pose === 'pushed') {
      twX.moveTo(-23, headY - 12); twX.lineTo(-6, headY - 6);
      twX.moveTo(24, headY - 12); twX.lineTo(7, headY - 6);
    } else {
      twX.moveTo(-23, headY - 10); twX.quadraticCurveTo(-14, headY - 15, -5, headY - 10);
      twX.moveTo(6, headY - 10); twX.quadraticCurveTo(15, headY - 15, 24, headY - 10);
    }
    twX.stroke();
    // nose + cheeks + mouth
    twLine(2, headY + 9, -1, headY + 16, '#d18a52', 4);
    twEll(-25, headY + 17, 9, 5.6, 'rgba(244,114,182,.55)');
    twEll(27, headY + 17, 9, 5.6, 'rgba(244,114,182,.55)');
    twX.strokeStyle = '#7c2d12'; twX.lineWidth = 4.6;
    if (pose === 'jump' || pose === 'scared' || pose === 'fall') {
      twEll(1, headY + 25, 9, 11, '#7c2d12'); twEll(1, headY + 30, 6, 5, '#f472b6');
    } else if (pose === 'pushed' || pose === 'caged') {
      twX.beginPath();
      for (var mz = 0; mz < 5; mz++) {
        var mx2 = -13 + mz * 7, my2 = headY + 26 + (mz % 2 ? -4 : 3);
        if (!mz) twX.moveTo(mx2, my2); else twX.lineTo(mx2, my2);
      }
      twX.stroke();
    } else {
      twX.beginPath(); twX.arc(1, headY + 17, 13, Math.PI * 0.14, Math.PI * 0.86); twX.stroke();
      if (pose === 'celebrate') { twEll(1, headY + 25, 10, 7, '#7c2d12'); }
    }
    if (pose === 'scared' || pose === 'caged') { // sweat drops
      for (var sd = 0; sd < 3; sd++) {
        var sdx = -44 + sd * 44, sdy = headY - 26 + ((t * 60 + sd * 31) % 44);
        twEll(sdx, sdy, 5, 8, 'rgba(125,211,252,.95)');
      }
    }
    twX.restore();
  }
  function twCage(x, feetY, t, drop01) {
    var bounce = drop01 >= 1 ? 0 : Math.pow(1 - drop01, 2) * -330;
    var top = feetY - 232 + bounce, w = 192, h = 238;
    twEll(x, feetY + 8, 86, 13, 'rgba(0,0,0,.35)');
    // chains from above
    twX.strokeStyle = '#57534e'; twX.lineWidth = 6;
    twX.setLineDash([11, 8]);
    twX.beginPath(); twX.moveTo(x - 52, top); twX.lineTo(x - 52, top - 190); twX.stroke();
    twX.beginPath(); twX.moveTo(x + 52, top); twX.lineTo(x + 52, top - 190); twX.stroke();
    twX.setLineDash([]);
    // roof plate + frame
    var g = twX.createLinearGradient(0, top, 0, top + 30);
    g.addColorStop(0, '#78716c'); g.addColorStop(1, '#44403c');
    twX.fillStyle = g; twRR(x - w / 2 - 8, top, w + 16, 30, 10); twX.fill();
    twCirc(x - w / 2 + 8, top + 15, 5, '#d6d3d1'); twCirc(x + w / 2 - 8, top + 15, 5, '#d6d3d1');
    twCirc(x, top + 15, 5, '#d6d3d1');
    twX.strokeStyle = '#44403c'; twX.lineWidth = 11;
    twRR(x - w / 2, top + 24, w, h - 24, 12); twX.stroke();
    // vertical bars with highlight
    for (var i = 0; i < 7; i++) {
      var bx = x - w / 2 + 14 + i * (w - 28) / 6;
      twLine(bx, top + 28, bx, feetY + 2, '#57534e', 10);
      twLine(bx - 2.6, top + 32, bx - 2.6, feetY - 4, '#d6d3d1', 3);
    }
    twLine(x - w / 2, top + 118, x + w / 2, top + 118, '#44403c', 9);
    // padlock + countdown
    var remain = Math.max(0, Math.ceil((state.cageUntil - Date.now()) / 1000));
    twX.strokeStyle = '#a8a29e'; twX.lineWidth = 8;
    twX.beginPath(); twX.arc(x + 54, top + 120, 14, Math.PI, 0); twX.stroke();
    twX.fillStyle = '#f59e0b'; twRR(x + 34, top + 118, 40, 38, 9); twX.fill();
    twCirc(x + 54, top + 134, 6, '#451a03'); twLine(x + 54, top + 134, x + 54, top + 147, '#451a03', 5);
    twCirc(x + w / 2 - 4, top + 2, 27, '#dc2626');
    twX.strokeStyle = '#fff'; twX.lineWidth = 4.4;
    twX.beginPath(); twX.arc(x + w / 2 - 4, top + 2, 27, 0, 7); twX.stroke();
    twX.fillStyle = '#fff'; twX.font = '900 34px system-ui, sans-serif';
    twX.textAlign = 'center'; twX.textBaseline = 'middle';
    twX.fillText(String(remain), x + w / 2 - 4, top + 4);
  }
  function twMonster(x, blockY, t, rise01, fracLeft) {
    var headY = TW_WATER + 30 + (blockY + 118 - (TW_WATER + 30)) * rise01;
    var sway = Math.sin(t * 2.1) * 9;
    var hx = x + sway;
    // body column down into the water
    var bg = twX.createLinearGradient(hx - 78, 0, hx + 78, 0);
    bg.addColorStop(0, '#6b21a8'); bg.addColorStop(0.5, '#a855f7'); bg.addColorStop(1, '#581c87');
    twX.fillStyle = bg;
    twX.beginPath();
    twX.moveTo(hx - 66, headY + 40);
    twX.quadraticCurveTo(hx - 88, (headY + TW_WATER) / 2, hx - 58, TW_WATER + 74);
    twX.lineTo(hx + 58, TW_WATER + 74);
    twX.quadraticCurveTo(hx + 88, (headY + TW_WATER) / 2, hx + 66, headY + 40);
    twX.closePath(); twX.fill();
    twEll(hx, (headY + TW_WATER) / 2 + 34, 42, Math.max(30, (TW_WATER - headY) / 2.6), 'rgba(233,213,255,.5)');
    for (var ring = 0; ring < 4; ring++) {
      var ry = headY + 96 + ring * 58;
      if (ry > TW_WATER + 40) break;
      twX.strokeStyle = 'rgba(88,28,135,.55)'; twX.lineWidth = 5;
      twX.beginPath(); twX.ellipse(hx, ry, 46, 13, 0, 0.15, Math.PI - 0.15); twX.stroke();
    }
    // grasping tentacles wrapping toward the block
    for (var side = -1; side <= 1; side += 2) {
      var wob = Math.sin(t * 5.2 + side * 2) * 13;
      twX.strokeStyle = '#9333ea'; twX.lineWidth = 30; twX.lineCap = 'round';
      twX.beginPath(); twX.moveTo(hx + side * 58, headY + 52);
      twX.quadraticCurveTo(hx + side * 138, headY + 6 + wob, hx + side * 104, blockY - 26 + wob * 0.5);
      twX.quadraticCurveTo(hx + side * 84, blockY - 58 + wob * 0.5, hx + side * 52, blockY - 40);
      twX.stroke();
      twX.strokeStyle = 'rgba(216,180,254,.9)'; twX.lineWidth = 8;
      twX.beginPath(); twX.moveTo(hx + side * 52, headY + 42);
      twX.quadraticCurveTo(hx + side * 126, headY - 2 + wob, hx + side * 96, blockY - 30 + wob * 0.5); twX.stroke();
      for (var su = 0; su < 5; su++) {
        var sp = su / 4;
        twCirc(hx + side * (72 + Math.sin(sp * 2.4) * 52), headY + 40 - sp * (headY - blockY + 66) + wob * sp,
          7.5 - sp * 2.4, '#f3e8ff');
      }
      // lower splash tentacle
      twX.strokeStyle = '#7e22ce'; twX.lineWidth = 24;
      twX.beginPath(); twX.moveTo(hx + side * 52, TW_WATER + 56);
      twX.quadraticCurveTo(hx + side * 128, TW_WATER + 30 + wob, hx + side * 150, TW_WATER - 38 + wob);
      twX.stroke();
      twCirc(hx + side * 150, TW_WATER - 40 + wob, 13, '#a855f7');
    }
    // head dome
    var hg = twX.createRadialGradient(hx - 30, headY - 52, 18, hx, headY, 112);
    hg.addColorStop(0, '#d8b4fe'); hg.addColorStop(0.45, '#a855f7'); hg.addColorStop(1, '#6b21a8');
    twX.fillStyle = hg;
    twX.beginPath(); twX.ellipse(hx, headY, 88, 82, 0, 0, 7); twX.fill();
    twX.strokeStyle = 'rgba(59,7,100,.6)'; twX.lineWidth = 4; twX.stroke();
    // spots + fins + horns
    var spots = [[-52, -42, 13], [48, -56, 10], [-66, 6, 9], [64, -8, 12], [8, -70, 8]];
    spots.forEach(function (sp) { twCirc(hx + sp[0], headY + sp[1], sp[2], 'rgba(233,213,255,.65)'); });
    twPoly([[hx - 82, headY - 18], [hx - 124, headY - 52], [hx - 104, headY + 8]], '#7e22ce');
    twPoly([[hx + 82, headY - 18], [hx + 124, headY - 52], [hx + 104, headY + 8]], '#7e22ce');
    twPoly([[hx - 40, headY - 72], [hx - 52, headY - 112], [hx - 16, headY - 82]], '#facc15');
    twPoly([[hx + 40, headY - 72], [hx + 52, headY - 112], [hx + 16, headY - 82]], '#facc15');
    // angry eyes on stalks of brow
    for (var e2 = -1; e2 <= 1; e2 += 2) {
      var ex = hx + e2 * 34, ey = headY - 24;
      twCirc(ex, ey, 21, '#fff');
      twCirc(ex + Math.sin(t * 3) * 4, ey + 4, 10.5, '#1c1917');
      twCirc(ex + 4, ey - 3, 3.6, '#fff');
      twX.strokeStyle = '#3b0764'; twX.lineWidth = 10; twX.lineCap = 'round';
      twX.beginPath(); twX.moveTo(ex - e2 * 24, ey - 30); twX.lineTo(ex + e2 * 20, ey - 13); twX.stroke();
    }
    // toothy grin
    twEll(hx, headY + 38, 46, 27, '#3b0764');
    twEll(hx, headY + 50, 30, 13, '#be185d');
    for (var th = 0; th < 6; th++) {
      var tx3 = hx - 38 + th * 15.5;
      twPoly([[tx3, headY + 17], [tx3 + 13, headY + 17], [tx3 + 6.5, headY + 36]], '#fff');
      twPoly([[tx3 + 4, headY + 60], [tx3 + 16, headY + 60], [tx3 + 10, headY + 44]], '#fff');
    }
    twEll(hx - 62, headY + 30, 13, 8, 'rgba(244,114,182,.6)');
    twEll(hx + 62, headY + 30, 13, 8, 'rgba(244,114,182,.6)');
    // countdown ring + JUMP tag
    twX.strokeStyle = 'rgba(255,255,255,.35)'; twX.lineWidth = 10;
    twX.beginPath(); twX.arc(hx, headY, 106, 0, 7); twX.stroke();
    twX.strokeStyle = fracLeft < 0.35 ? '#ef4444' : '#facc15';
    twX.beginPath(); twX.arc(hx, headY, 106, -Math.PI / 2, -Math.PI / 2 + fracLeft * Math.PI * 2); twX.stroke();
    var tagY = headY - 96 + Math.sin(t * 8) * 5;
    var tagX = hx < TW_W / 2 ? hx + 178 : hx - 178;
    twX.fillStyle = '#dc2626'; twRR(tagX - 76, tagY - 27, 152, 54, 27); twX.fill();
    twX.strokeStyle = '#fff'; twX.lineWidth = 4.4; twRR(tagX - 76, tagY - 27, 152, 54, 27); twX.stroke();
    twX.fillStyle = '#fff'; twX.font = '900 34px system-ui, sans-serif';
    twX.textAlign = 'center'; twX.textBaseline = 'middle';
    twX.fillText('JUMP!', tagX, tagY + 2);
  }

  function twDraw(t) {
    var now = Date.now();
    var caged = now < state.cageUntil;
    var monster = !!state.monsterDeadline && now < state.monsterDeadline;
    var steady = now < state.steadyUntil;
    // ---- reaction detection (presentation only) ----
    if (state.blockIndex !== twPrev.block) {
      if (state.phase === 'run' && twPrev.block >= 0 && state.blocks[twPrev.block] && state.blocks[state.blockIndex]) {
        var a = twBlockPos(state.blocks[twPrev.block]), b2 = twBlockPos(state.blocks[state.blockIndex]);
        twJump = { x1: a.x, y1: a.y - 17, x2: b2.x, y2: b2.y - 17, t0: now };
        twSpawn(a.x, a.y - 14, 10, ['#e7e5e4', '#a3e635', '#fef9c3'], 190, 130, 9, 330);
      }
      twPrev.block = state.blockIndex;
    }
    if (twJump && now - twJump.t0 > 480) { twJump = null; twLandAt = now;
      var lb = state.blocks[state.blockIndex];
      if (lb) { var lp = twBlockPos(lb); twSpawn(lp.x, lp.y - 16, 12, ['#e7e5e4', '#bef264'], 220, 90, 9, 380); } }
    if (state.offset > twPrev.offset + 4) { twPushAt = now;
      var pb = state.blocks[state.blockIndex];
      if (pb) { var pp = twBlockPos(pb);
        twSpawn(pp.x - 90, pp.y - 120, 20, ['#e0f2fe', '#fff', '#bae6fd'], 130, 60, 11, 40); } }
    twPrev.offset = state.offset;
    if (caged && !twPrev.cage) { twCageAt = now;
      setTimeout(function () { var cb = state.blocks[state.blockIndex];
        if (cb) { var cp = twBlockPos(cb); twSpawn(cp.x, cp.y - 16, 18, ['#d6d3d1', '#facc15'], 300, 150, 10, 420); } }, 330); }
    twPrev.cage = caged;
    if (monster && !twPrev.monster) { twMonsterAt = now;
      var mb = state.blocks[state.monsterBlock >= 0 ? state.monsterBlock : state.blockIndex];
      if (mb) twSplash(twBlockPos(mb).x, TW_WATER + 26, true); }
    twPrev.monster = monster;
    if (steady && !twPrev.steady) { twSteadyAt = now;
      var sb = state.blocks[state.blockIndex];
      if (sb) { var spp = twBlockPos(sb);
        twSpawn(spp.x, spp.y - 110, 22, ['#4ade80', '#bbf7d0', '#fef08a'], 240, 190, 10, 130, 'heart'); } }
    twPrev.steady = steady;
    if (state.phase !== twPrev.phase) {
      if (state.phase === 'results' && state.results) {
        if (state.results.cleared) twSpawn(TW_W / 2, 330, 90,
          ['#facc15', '#4ade80', '#38bdf8', '#f472b6', '#fff'], 640, 430, 15, 400, 'rect');
        else { var fb = state.blocks[state.blockIndex];
          if (fb) twSplash(twBlockPos(fb).x, TW_WATER + 30, true); }
      }
      twPrev.phase = state.phase;
    }
    if (state.totalLikes !== twPrev.likes) { twPrev.likes = state.totalLikes; }
    if (state.totalComments !== twPrev.comments) {
      twPrev.comments = state.totalComments; twHeartAt = now;
      var hb = state.blocks[state.blockIndex];
      if (hb) { var hp = twBlockPos(hb);
        twSpawn(hp.x + 60, hp.y - 190, 7, ['#f472b6', '#fda4af', '#fff'], 150, 150, 13, -60, 'heart'); }
    }
    // ambient spores drifting up
    if (Math.random() < 0.16) twSpawn(Math.random() * TW_W, TW_WATER - Math.random() * 260, 1,
      ['rgba(190,242,100,.9)', 'rgba(254,240,138,.9)'], 26, 34, 6, -26);

    // ---- scene ----
    twSky(t);
    twFactory(t);
    twFog(t, 486, 0.13, 22);
    // dotted route between block tops
    if (state.blocks.length > 1) {
      twX.strokeStyle = state.phase === 'setup' ? 'rgba(254,249,195,.85)' : 'rgba(254,249,195,.52)';
      twX.lineWidth = 6.5; twX.lineCap = 'round'; twX.setLineDash([1, 16]);
      twX.lineDashOffset = -t * 46;
      twX.beginPath();
      state.blocks.forEach(function (b, i) {
        var p = twBlockPos(b);
        if (!i) twX.moveTo(p.x, p.y - 30);
        else { var prev = twBlockPos(state.blocks[i - 1]);
          twX.quadraticCurveTo((prev.x + p.x) / 2, Math.min(prev.y, p.y) - 118, p.x, p.y - 30); }
      });
      twX.stroke(); twX.setLineDash([]);
    }
    // monster behind blocks' runner but over the water
    var monsterPos = null;
    if (monster) {
      var mbi = state.monsterBlock >= 0 ? state.monsterBlock : state.blockIndex;
      var mbp = twBlockPos(state.blocks[mbi] || state.blocks[state.blockIndex]);
      monsterPos = mbp;
    }
    // blocks (supports + slabs)
    var tops = state.blocks.map(function (b, i) { return twBlock(b, i, t, now); });
    twWater(t, false);
    if (monsterPos) {
      var rise = Math.min(1, (now - twMonsterAt) / 520);
      rise = 1 - Math.pow(1 - rise, 3);
      var frac = Math.max(0, Math.min(1, (state.monsterDeadline - now) / SETTINGS.monsterMs));
      twMonster(monsterPos.x, monsterPos.y - 17, t, rise, frac);
      if (Math.random() < 0.03) twSplash(monsterPos.x + (Math.random() - 0.5) * 190, TW_WATER + 34, false);
    }
    // runner position
    var cur = tops[state.blockIndex] || { x: TW_W / 2, y: 520 };
    var rx = cur.x, ry = cur.y, pose = 'idle', lean = 0;
    var fell = state.phase === 'results' && state.results && !state.results.cleared;
    var cleared = state.phase === 'results' && state.results && state.results.cleared;
    if (twJump) {
      var jp = Math.min(1, (now - twJump.t0) / 480);
      rx = twJump.x1 + (twJump.x2 - twJump.x1) * jp;
      ry = twJump.y1 + (twJump.y2 - twJump.y1) * jp - Math.sin(jp * Math.PI) * 128;
      pose = 'jump'; lean = 0.10;
      if (Math.random() < 0.7) twSpawn(rx - 16, ry - 60, 1, ['rgba(255,255,255,.85)', '#bef264'], 40, 20, 8, 60);
    } else if (fell) {
      rx = cur.x; ry = TW_WATER + 62 + Math.sin(t * 2.6) * 9; pose = 'fall'; lean = Math.sin(t * 2.2) * 0.14;
      if (Math.random() < 0.05) twSplash(rx + (Math.random() - 0.5) * 120, TW_WATER + 36, false);
    } else if (cleared) {
      pose = 'celebrate';
      if (Math.random() < 0.08) twSpawn(rx + (Math.random() - 0.5) * 260, ry - 230, 3,
        ['#facc15', '#4ade80', '#f472b6', '#38bdf8'], 200, 170, 12, 330, 'rect');
    } else if (caged) pose = 'caged';
    else if (monster) pose = 'scared';
    else if (now - twPushAt < 750) pose = 'pushed';
    if (!twJump && !fell) lean += Math.min(0.34, state.offset / 100 * 0.36) +
      (now - twPushAt < 750 ? Math.sin((now - twPushAt) / 750 * Math.PI) * 0.22 : 0);
    // shadow on the block
    if (!fell) {
      var shScale = twJump ? 0.55 + 0.45 * Math.abs(Math.sin(Math.min(1, (now - twJump.t0) / 480) * Math.PI - Math.PI / 2)) : 1;
      twEll(rx, cur.y + 5, 52 * shScale, 11 * shScale, 'rgba(0,0,0,.38)');
    }
    // steady shield bubble
    if (steady && !fell) {
      var pulse = 1 + Math.sin(t * 5.4) * 0.045;
      twX.strokeStyle = 'rgba(74,222,128,.95)'; twX.lineWidth = 6;
      twX.beginPath(); twX.ellipse(rx, ry - 104, 88 * pulse, 122 * pulse, 0, 0, 7); twX.stroke();
      twX.strokeStyle = 'rgba(187,247,208,.55)'; twX.lineWidth = 13;
      twX.beginPath(); twX.ellipse(rx, ry - 104, 88 * pulse, 122 * pulse, 0, -2.4, -1.1); twX.stroke();
      if (Math.random() < 0.07) twSpawn(rx + (Math.random() - 0.5) * 150, ry - 40 - Math.random() * 160, 1,
        ['#4ade80', '#fef08a'], 30, 60, 8, -40, 'heart');
    }
    twRunner(rx, ry, 1.06, t, pose, lean);
    // balance meter over the head when pushed
    if (state.offset > 6 && state.phase === 'run' && !fell) {
      var bal = Math.max(0, 100 - state.offset);
      twX.fillStyle = 'rgba(0,0,0,.68)'; twRR(rx - 66, ry - 248, 132, 34, 17); twX.fill();
      twX.fillStyle = bal > 55 ? '#4ade80' : bal > 28 ? '#facc15' : '#ef4444';
      twRR(rx - 60, ry - 242, 120 * bal / 100, 22, 11); twX.fill();
      twX.fillStyle = '#fff'; twX.font = '900 20px system-ui, sans-serif';
      twX.textAlign = 'center'; twX.textBaseline = 'middle';
      twX.fillText('⚖ ' + Math.round(bal) + '%', rx, ry - 230);
    }
    if (caged && !fell) {
      var drop = Math.min(1, (now - twCageAt) / 340);
      drop = 1 - Math.pow(1 - drop, 2);
      twCage(cur.x, cur.y + 2, t, drop);
    }
    twWater(t, true);
    twFog(t, TW_WATER - 40, 0.10, 30);
    twForeground(t);
    twDrawParts();
    // vignette
    var vg = twX.createRadialGradient(TW_W / 2, TW_H / 2, TW_H * 0.34, TW_W / 2, TW_H / 2, TW_H * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,20,8,.42)');
    twX.fillStyle = vg; twX.fillRect(0, 0, TW_W, TW_H);
  }
  function twLoop() { twDraw((Date.now() - twT0) / 1000); requestAnimationFrame(twLoop); }
  requestAnimationFrame(twLoop);


  // ------------------------------------------------------------ boot
  restore();
  buildCourse();
  renderBlocks();
  renderAll();
  feed.push({ viewer: null, text: '☣️ Welcome to Toxic Water! Gifts push, cage and release monsters!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'go go go!' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 30 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'watch out!' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Maya', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 20 }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: 'jump!' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'so close!' }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, course: state.course,
        coursesCleared: state.coursesCleared, falls: state.falls,
        attempts: state.attempts,
        blockIndex: state.blockIndex, blocks: blockCount(),
        checkpointIndex: state.checkpointIndex, restartIndex: state.restartIndex,
        offset: Math.round(state.offset),
        caged: Date.now() < state.cageUntil,
        monsterActive: !!state.monsterDeadline,
        steady: Date.now() < state.steadyUntil,
        hazardQueueLength: state.hazardQueue.length,
        activeHazards: state.activeHazards, hazardsApplied: state.hazardsApplied,
        lastHazard: state.lastHazard, results: state.results,
        bestTimeMs: state.bestTimeMs, clearTimes: state.clearTimes.slice(),
        topSaboteur: (function () {
          var list = Object.keys(state.saboteurs).map(function (k) { return state.saboteurs[k]; })
            .sort(function (a, b) { return b.coins - a.coins; });
          return list.length ? { name: list[0].name, coins: list[0].coins } : null;
        })(),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var best = state.bestTimeMs;
      state = freshState();
      state.bestTimeMs = best;
      buildCourse();
      $('tw-results').classList.add('hidden');
      $('tw-warning').classList.add('hidden');
      $('tw-callout').textContent = '🎁 No sabotage yet — gifts push, cage and release monsters!';
      store.clear();
      renderBlocks();
      setMoment('☣️ The water bubbles… monsters are watching from below.');
      renderAll();
    }
  });
})();


/* ===== PASS-2 JUICE LAYER (visual/audio only — scoring, event mapping,
   persistence and test sequences untouched) ===== */
(function () {
  'use strict';
  var CFG = {"scene": "tw-scene", "lb": null, "anchor": [0.5, 0.55], "promptTop": 14, "accent": "#65a30d", "accent2": "#bef264", "glow": "rgba(163,230,53,.30)", "card": "rgba(26,46,5,.95)", "vig": "rgba(101,163,13,.6)", "palette": ["#a3e635", "#65a30d", "#bef264", "#facc15", "#67e8f9"], "glyphs": ["\u2623\ufe0f", "\ud83d\udca7", "\ud83d\udc40", "\ud83e\udee7"], "shape": "bubble", "gravity": 0.3, "burstUp": 6, "amb": [0.2, -0.7], "ambGlyph": false, "wave": "triangle", "scale": [330, 392, 440, 523, 587], "special": "ripple", "stampWord": "SPLASH!", "prompt": "\ud83c\udf81 GIFTS = SABOTAGE \u2014 PUSH, CAGE, MONSTERS!", "tips": ["\u2623\ufe0f Do NOT touch the water!", "\ud83c\udf81 Large gift releases the monster!", "\ud83d\udea9 Halfway block = checkpoint!", "\u2764\ufe0f Likes steady the jumper!"], "attractTitle": "\u2623\ufe0f TOXIC WATER", "mood0": "\ud83c\udfc3 Jumper: nervous", "comboWords": ["SPLASHING!", "WOBBLING!", "MONSTER STIRS!", "TOXIC FEVER!"], "labels": {"small": "{n} splashes! \ud83d\udca7", "medium": "{n} \u2014 BIG PUSH! \ud83c\udf0a", "large": "{n} \u2014 MONSTER!! \ud83d\udc79", "like": "steady\u2026 \u2764\ufe0f", "comment": "{n} shouts \ud83d\udcac", "follow": "{n} watches \ud83d\udc40", "share": "{n} watches \ud83d\udc40", "join": "{n} at the bank \ud83c\udfc3"}, "mood": "return s.monsterActive?'\ud83c\udfc3 Jumper: \ud83d\ude31 MONSTER!':s.caged?'\ud83c\udfc3 Jumper: \ud83d\udd12 caged!':s.blockIndex>=s.blocks-2?'\ud83c\udfc3 Jumper: \ud83e\udd29 exit in sight!':'\ud83c\udfc3 Jumper: \ud83d\ude2c nervous';", "tension": "if(s.monsterActive&&!p.monsterActive)return['monster','\ud83d\udc79 SOMETHING IS MOVING IN THE WATER\u2026','alarm']; if(s.blocks-s.blockIndex===2&&p.blockIndex<s.blockIndex)return['near-exit','\ud83c\udfc1 TWO blocks from the exit \u2014 so close!','warm']; if(s.caged&&!p.caged)return['caged','\ud83d\udd12 CAGED over toxic water!','warm']; return null;", "celebrate": "if(s.coursesCleared>p.coursesCleared)return['\ud83c\udfc1 COURSE CLEARED!','Course '+s.course+' unlocked \u2014 longer, sinkier, monsterier. Falls so far: '+s.falls]; if(s.falls>p.falls)return['\ud83d\udca6 SPLASH! MONSTER GOT HIM','Falls: '+s.falls+' \u00b7 back to block '+(s.restartIndex+1)+' \u2014 gifts can still ruin the retry!',true]; return null;"};
  try { init(); } catch (e) { /* juice must never break the game */ }
  function init() {
    if (!window.TikLive) return;
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    scene.style.setProperty('--p2-accent', CFG.accent);
    scene.style.setProperty('--p2-accent2', CFG.accent2);
    scene.style.setProperty('--p2-glow', CFG.glow);
    scene.style.setProperty('--p2-card', CFG.card);
    var top = CFG.promptTop || 14;

    var spot = document.createElement('div'); spot.className = 'p2-spot';
    spot.style.left = (CFG.anchor[0] * 100) + '%'; spot.style.top = (CFG.anchor[1] * 100) + '%';
    scene.appendChild(spot);
    var vig = document.createElement('div'); vig.className = 'p2-vig';
    vig.style.boxShadow = 'inset 0 0 140px 50px ' + CFG.vig;
    scene.appendChild(vig);
    var fx = document.createElement('canvas'); fx.className = 'p2-fx';
    scene.appendChild(fx);
    var ctx = fx.getContext('2d');
    var W = 1032, H = 900;
    function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 900; fx.width = Math.round(W/2); fx.height = Math.round(H/2); }
    sizeFx(); window.addEventListener('resize', sizeFx); setTimeout(sizeFx, 600);

    var prompt = document.createElement('div'); prompt.className = 'p2-prompt';
    prompt.style.bottom = '92px'; prompt.textContent = CFG.prompt;
    scene.appendChild(prompt);
    var comboEl = document.createElement('div'); comboEl.className = 'p2-combo';
    comboEl.style.top = (top + 4) + 'px';
    comboEl.innerHTML = '<div class="p2-combo-n">x0</div><div class="p2-combo-w"></div><div class="p2-combo-bar"><div class="p2-combo-fill"></div></div>';
    scene.appendChild(comboEl);
    var comboN = comboEl.querySelector('.p2-combo-n'), comboW = comboEl.querySelector('.p2-combo-w'),
        comboFill = comboEl.querySelector('.p2-combo-fill');
    var moodEl = document.createElement('div'); moodEl.className = 'p2-mood';
    moodEl.style.top = (top + 84) + 'px'; moodEl.style.left = 'auto'; moodEl.style.right = '14px'; moodEl.style.transformOrigin = 'right center'; moodEl.textContent = CFG.mood0;
    scene.appendChild(moodEl);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute';
    muteBtn.style.top = (top + 2) + 'px'; muteBtn.title = 'Sound on/off';
    function paintMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
    paintMute();
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
    scene.appendChild(muteBtn);
    var tensionEl = document.createElement('div'); tensionEl.className = 'p2-tension';
    tensionEl.style.top = (top + 84) + 'px'; scene.appendChild(tensionEl);
    var cardEl = document.createElement('div'); cardEl.className = 'p2-card';
    cardEl.innerHTML = '<div class="p2-card-t"></div><div class="p2-card-s"></div>';
    scene.appendChild(cardEl);
    var stampEl = document.createElement('div'); stampEl.className = 'p2-stamp';
    scene.appendChild(stampEl);

    // ---------- synth SFX tiers (own context, mute shared with engine) ----------
    var AC = null;
    function tone(f, dur, type, gain, delay, slide) {
      if (TikLive.audio.isMuted()) return;
      try {
        if (!AC) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return; AC = new C(); }
        if (AC.state === 'suspended') AC.resume().catch(function () {});
        var t0 = AC.currentTime + (delay || 0);
        var o = AC.createOscillator(), g = AC.createGain();
        o.type = type || CFG.wave; o.frequency.setValueAtTime(f, t0);
        if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t0 + dur);
        g.gain.setValueAtTime(gain || 0.07, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur + 0.03);
      } catch (e) {}
    }
    function arp(n, step, dur, gain) {
      for (var i = 0; i < n; i++) tone(CFG.scale[i % CFG.scale.length] * (i >= CFG.scale.length ? 2 : 1), dur || 0.22, CFG.wave, gain || 0.07, i * (step || 0.09));
    }
    function sfx(kind) {
      if (kind === 'small') { tone(CFG.scale[0], 0.14, CFG.wave, 0.06); tone(CFG.scale[2], 0.18, CFG.wave, 0.05, 0.06); }
      else if (kind === 'medium') arp(3, 0.08, 0.24, 0.07);
      else if (kind === 'large') { tone(CFG.scale[0] / 2, 0.5, 'sine', 0.13, 0, -60); arp(5, 0.09, 0.3, 0.08); }
      else if (kind === 'combo') tone(CFG.scale[Math.min(CFG.scale.length - 1, combo)] * 2, 0.12, 'triangle', 0.05);
      else if (kind === 'alarm') { tone(196, 0.28, 'square', 0.05); tone(196, 0.28, 'square', 0.05, 0.34); }
      else if (kind === 'fanfare') { arp(6, 0.12, 0.42, 0.08); tone(CFG.scale[0] / 2, 0.8, 'sine', 0.1, 0); }
      else if (kind === 'sad') { tone(CFG.scale[2], 0.35, 'sine', 0.07); tone(CFG.scale[0], 0.55, 'sine', 0.07, 0.3, -40); }
      else tone(CFG.scale[1], 0.12, CFG.wave, 0.045);
    }

    // ---------- particles / floating text ----------
    var parts = [], floats = [], rings = [];
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function burst(x, y, n, power, glyphMix) {
      for (var i = 0; i < n; i++) {
        var a = rnd(0, Math.PI * 2), v = rnd(0.25, 1) * (power || 7);
        parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (CFG.burstUp || 3),
          g: CFG.gravity, life: 1, decay: rnd(0.008, 0.02), size: rnd(7, 20),
          rot: rnd(0, 6.3), vr: rnd(-0.25, 0.25),
          col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
          glyph: (glyphMix && Math.random() < glyphMix) ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null,
          shape: CFG.shape });
      }
      if (parts.length > 380) parts.splice(0, parts.length - 380);
    }
    function rain(n) {
      for (var i = 0; i < n; i++) parts.push({ x: rnd(0, W), y: rnd(-H * 0.35, -10), vx: rnd(-1.6, 1.6),
        vy: rnd(2.5, 6), g: 0.05, life: 1, decay: rnd(0.003, 0.007), size: rnd(9, 24),
        rot: rnd(0, 6.3), vr: rnd(-0.3, 0.3), col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
        glyph: Math.random() < 0.22 ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null, shape: CFG.shape });
    }
    function floatText(x, y, text, size, col) {
      floats.push({ x: x, y: y, text: text, size: size || 44, col: col || '#fff', t: 0 });
      if (floats.length > 4) floats.shift();
    }
    function ring(x, y, col, max) { rings.push({ x: x, y: y, r: 12, max: max || 260, col: col || CFG.accent2, a: 0.9 }); }
    // ambient parallax: far layer small/slow, near layer big/fast
    var amb = [];
    for (var ai = 0; ai < 24; ai++) amb.push({ x: Math.random(), y: Math.random(), far: ai < 15, ph: rnd(0, 6.3) });
    var lastT = performance.now();
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min(7, (now - lastT) / 16.7); lastT = now;
      ctx.setTransform(0.5,0,0,0.5,0,0); ctx.clearRect(0, 0, W, H);
      // ambient
      for (var i = 0; i < amb.length; i++) {
        var p = amb[i], sp = (p.far ? 0.00016 : 0.00042) * dt;
        p.x += CFG.amb[0] * sp; p.y += CFG.amb[1] * sp; p.ph += 0.02 * dt;
        if (p.x > 1.05) p.x = -0.05; if (p.x < -0.05) p.x = 1.05;
        if (p.y > 1.05) p.y = -0.05; if (p.y < -0.05) p.y = 1.05;
        var ax = p.x * W + Math.sin(p.ph) * (p.far ? 8 : 20), ay = p.y * H;
        ctx.globalAlpha = p.far ? 0.16 : 0.3;
        ctx.fillStyle = CFG.palette[i % CFG.palette.length];
        if (CFG.ambGlyph && !p.far) { ctx.font = '30px serif'; ctx.fillText(CFG.glyphs[i % CFG.glyphs.length], ax, ay); }
        else { ctx.beginPath(); ctx.arc(ax, ay, p.far ? 4 : 9, 0, 6.3); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      // rings
      rings = rings.filter(function (r) { return r.a > 0.02; });
      rings.forEach(function (r) {
        r.r += (r.max - r.r) * 0.09 * dt; r.a *= Math.pow(0.94, dt);
        ctx.globalAlpha = r.a; ctx.strokeStyle = r.col; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.3); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      // particles with gravity
      parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 60; });
      parts.forEach(function (p) {
        p.vy += p.g * dt; p.vx *= Math.pow(0.985, dt); p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        if (p.glyph) { ctx.font = (p.size * 1.7) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(p.glyph, 0, 0); }
        else if (p.shape === 'rect') { ctx.fillStyle = p.col; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
        else if (p.shape === 'bubble') { ctx.strokeStyle = p.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(-p.size / 6, -p.size / 6, p.size / 7, 0, 6.3); ctx.fill(); }
        else { ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.fill(); }
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      // floating score text: pop-in overshoot, rise, fade (tween, no teleport)
      floats = floats.filter(function (f) { return f.t < 1; });
      floats.forEach(function (f) {
        f.t += 0.02 * dt;
        var pop = f.t < 0.16 ? (0.4 + (f.t / 0.16) * 0.85) : 1.25 - Math.min(0.25, (f.t - 0.16) * 0.5);
        var y = f.y - f.t * 150;
        ctx.save(); ctx.translate(f.x, y); ctx.scale(pop, pop);
        ctx.globalAlpha = f.t > 0.72 ? Math.max(0, 1 - (f.t - 0.72) / 0.28) : 1;
        ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.col; ctx.fillText(f.text, 0, 0); ctx.restore();
      });
      ctx.globalAlpha = 1;
      // combo decay bar
      if (combo > 0) {
        var left = Math.max(0, 1 - (Date.now() - comboAt) / 4500);
        comboFill.style.width = (left * 100) + '%';
        if (left <= 0) { combo = 0; comboEl.classList.remove('p2-on'); }
      }
    }
    requestAnimationFrame(frame);

    // ---------- shake / hit-stop / squash ----------
    function shake(mag) {
      if (!scene.animate) return;
      var k = [], n = 7;
      for (var i = 0; i <= n; i++) {
        var d = mag * (1 - i / n);
        k.push({ transform: 'translate(' + rnd(-d, d).toFixed(1) + 'px,' + rnd(-d, d).toFixed(1) + 'px) rotate(' + rnd(-d, d) * 0.06 + 'deg)' });
      }
      k.push({ transform: 'none' });
      scene.animate(k, { duration: 420, easing: 'ease-out' });
    }
    function squash(el, sx, sy, base) {
      base = base || '';
      if (el && el.animate) el.animate([
        { transform: base + ' scale(' + sx + ',' + sy + ')' },
        { transform: base + ' scale(1.06,0.94)' },
        { transform: base + ' scale(1,1)' }
      ], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    }

    // ---------- combo / prompt rotation / attract ----------
    var combo = 0, comboAt = 0, comboShown = 0, lastEventAt = Date.now(), tipIdx = 0, attractOn = false;
    function comboWord() {
      var w = CFG.comboWords;
      return combo >= 12 ? w[3] : combo >= 8 ? w[2] : combo >= 5 ? w[1] : combo >= 3 ? w[0] : '';
    }
    function bumpCombo(weight) {
      var now = Date.now();
      combo = (now - comboAt < 4500) ? combo + weight : weight;
      comboAt = now;
      if (combo >= 2) {
        comboEl.classList.add('p2-on');
        var from = comboShown, to = combo, t0 = performance.now();
        (function countUp(t) {
          var k = Math.min(1, (t - t0) / 320);
          comboShown = Math.round(from + (to - from) * k);
          comboN.textContent = 'x' + comboShown;
          if (k < 1) requestAnimationFrame(countUp);
        })(t0);
        comboW.textContent = comboWord();
        squash(comboEl, 1.25, 0.78);
        if (combo === 5 || combo === 8 || combo === 12) {
          floatText(W / 2, H * 0.34, comboWord() + ' x' + combo + '!', 40, CFG.accent2);
          burst(W / 2, H * 0.36, 26, 8, 0.3); sfx('combo');
        }
      }
    }
    setInterval(function () {
      tipIdx++;
      var idle = Date.now() - lastEventAt;
      if (idle > 15000) { // attract mode teaches the format
        attractOn = true;
        showCard(CFG.attractTitle, CFG.tips[tipIdx % CFG.tips.length] + '<br><br>👇 ' + CFG.prompt, 5600);
      } else if (!attractOn) {
        prompt.classList.add('p2-fade');
        setTimeout(function () {
          prompt.textContent = (tipIdx % 5 === 4) ? CFG.tips[tipIdx % CFG.tips.length] : CFG.prompt;
          prompt.classList.remove('p2-fade');
        }, 360);
      }
    }, 8000);

    var cardTimer = null;
    function showCard(title, sub, ms) {
      cardEl.querySelector('.p2-card-t').innerHTML = title;
      cardEl.querySelector('.p2-card-s').innerHTML = sub;
      cardEl.classList.add('p2-on');
      squash(cardEl, 1.08, 0.92, 'translate(-50%,-50%)');
      clearTimeout(cardTimer);
      cardTimer = setTimeout(function () { cardEl.classList.remove('p2-on'); attractOn = false; }, ms || 4500);
    }
    var tensionTimer = null, tensionKey = '', tensionAt = 0;
    function showTension(key, text, level) {
      var now = Date.now();
      if (key === tensionKey && now - tensionAt < 12000) return;
      tensionKey = key; tensionAt = now;
      tensionEl.textContent = text;
      tensionEl.className = 'p2-tension p2-on' + (level ? ' p2-' + level : '');
      squash(tensionEl, 1.12, 0.88, 'translateX(-50%)');
      clearTimeout(tensionTimer);
      tensionTimer = setTimeout(function () { tensionEl.classList.remove('p2-on'); }, 3400);
    }
    function stamp(word) {
      stampEl.textContent = word;
      stampEl.classList.remove('p2-on'); void stampEl.offsetWidth;
      stampEl.classList.add('p2-on');
    }
    function celebrate(title, sub, sad) {
      showCard(title, sub, 3800);
      if (sad) { sfx('sad'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1600); return; }
      sfx('fanfare'); rain(90); shake(9);
      setTimeout(function () { rain(70); burst(W / 2, H * 0.4, 60, 11, 0.35); }, 650);
      if (CFG.special === 'stamp') stamp(CFG.stampWord);
    }

    // ---------- event reactions ----------
    function anchorPt(jit) {
      return [W * CFG.anchor[0] + rnd(-(jit || 230), jit || 230), H * CFG.anchor[1] + rnd(-120, 90)];
    }
    function react(ev) {
      lastEventAt = Date.now();
      if (attractOn) { cardEl.classList.remove('p2-on'); attractOn = false; }
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var pt = anchorPt();
      spot.style.left = (pt[0] / W * 100) + '%'; spot.style.top = (pt[1] / H * 100) + '%';
      if (ev.type === 'gift') {
        var t = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(t === 'large' ? 3 : t === 'medium' ? 2 : 1);
        if (t === 'small') {
          burst(pt[0], pt[1], 16, 6, 0.4); ring(pt[0], pt[1], CFG.accent2, 150);
          floatText(pt[0], pt[1] - 40, CFG.labels.small.replace('{n}', name), 34, '#fff'); sfx('small');
        } else if (t === 'medium') {
          burst(pt[0], pt[1], 38, 9, 0.45); ring(pt[0], pt[1], CFG.accent2, 280); shake(4);
          floatText(pt[0], pt[1] - 50, CFG.labels.medium.replace('{n}', name), 40, '#fff'); sfx('medium');
        } else { // large: anticipation charge, then follow-through explosion
          floatText(pt[0], pt[1] - 90, '⚡ ' + name + ' ⚡', 40, CFG.accent2);
          ring(pt[0], pt[1], '#fff', 120); squash(prompt, 0.9, 1.14, 'translateX(-50%)');
          setTimeout(function () {
            burst(pt[0], pt[1], 85, 13, 0.5); ring(pt[0], pt[1], CFG.accent2, 430);
            ring(pt[0], pt[1], '#fff', 300); shake(11);
            floatText(pt[0], pt[1] - 60, CFG.labels.large.replace('{n}', name), 50, CFG.accent2);
            if (CFG.special === 'stamp') stamp(CFG.stampWord);
            if (CFG.special === 'beam') { for (var i = 0; i < 46; i++) parts.push({ x: pt[0] + rnd(-26, 26), y: rnd(-40, pt[1]), vx: rnd(-1, 1), vy: rnd(9, 16), g: 0, life: 1, decay: 0.03, size: rnd(8, 18), rot: 0, vr: 0, col: CFG.palette[i % CFG.palette.length], glyph: null, shape: 'rect' }); }
            if (CFG.special === 'ripple') { ring(pt[0], pt[1], CFG.accent2, 560); setTimeout(function () { ring(pt[0], pt[1], '#fff', 640); }, 220); }
            sfx('large');
          }, 280);
        }
      } else if (ev.type === 'like') {
        bumpCombo(1);
        burst(pt[0], H * 0.92, Math.min(26, 6 + (ev.count || 1) / 3), 5, 0.6);
        floatText(pt[0], H * 0.86, CFG.labels.like.replace('{n}', name), 32, '#fda4af');
        if (Math.random() < 0.5) sfx('pop');
      } else if (ev.type === 'comment') {
        bumpCombo(1);
        burst(pt[0], pt[1], 9, 4.5, 0.5);
        floatText(pt[0], pt[1] - 30, CFG.labels.comment.replace('{n}', name), 30, '#fff');
        sfx('pop');
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(1);
        burst(pt[0], pt[1], 22, 7, 0.5); ring(pt[0], pt[1], CFG.accent2, 210);
        floatText(pt[0], pt[1] - 44, CFG.labels[ev.type].replace('{n}', name), 36, '#fff');
        sfx('medium');
      }
    }
    ['gift', 'like', 'comment', 'follow', 'share', 'join'].forEach(function (t) { TikLive.on(t, react); });

    // ---------- state polling: mood, tension, celebration, rank flash ----------
    var prev = null, prevMood = CFG.mood0;
    var tensionFn = new Function('s', 'p', CFG.tension);
    var celebrateFn = new Function('s', 'p', CFG.celebrate);
    var moodFn = new Function('s', CFG.mood);
    setInterval(function () {
      var s = null;
      try { s = window.__tiklive && window.__tiklive.state(); } catch (e) {}
      if (!s || s.error) return;
      try {
        var m = moodFn(s);
        if (m && m !== prevMood) { prevMood = m; moodEl.textContent = m; squash(moodEl, 1.18, 0.82); }
        if (prev) {
          var c = celebrateFn(s, prev);
          if (c) celebrate(c[0], c[1], c[2]);
          var t = tensionFn(s, prev);
          if (t) { showTension(t[0], t[1], t[2]); if (t[2] === 'alarm') { sfx('alarm'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1400); shake(8); } }
        }
      } catch (e) {}
      prev = s;
    }, 450);

    if (CFG.lb) {
      var lb = document.getElementById(CFG.lb);
      if (lb && window.MutationObserver) {
        var seen = {};
        new MutationObserver(function () {
          Array.prototype.forEach.call(lb.children, function (row, i) {
            var key = row.textContent.replace(/\s+/g, ' ').slice(0, 60);
            if (seen[i] && seen[i] !== key) {
              row.classList.remove('p2-rank-flash'); void row.offsetWidth;
              row.classList.add('p2-rank-flash');
            }
            seen[i] = key;
          });
        }).observe(lb, { childList: true, characterData: true, subtree: true });
      }
    }
  }
})();

