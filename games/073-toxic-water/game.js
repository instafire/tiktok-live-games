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
