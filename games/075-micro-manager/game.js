/* Micro Manager — the streamer races a deadline to finish a boring
   task while viewer gifts play the worst micro-managers: small gifts
   pop a "quick question", medium gifts a meeting request, large gifts
   summon THE MANAGER for a status update. Work pauses while a pop-up
   is open; the streamer clicks to dismiss. Ignored pop-ups build the
   meltdown meter. No join keyword — gifts/comments/likes are the play. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '075-micro-manager',
    tasks: [ // editable boring-task list (streamer picks / rotates)
      'Type the quarterly report', 'Sort the paper stack',
      'File 40 expense forms', 'Update the spreadsheet',
      'Answer the inbox backlog', 'Stamp the invoice pile'
    ],
    setupMs: 1500,                // TEST-SHORTENED setup (real: 15000)
    deadlineMs: 15000,            // TEST-SHORTENED deadline (real: 300000
                                  // = 5 minutes)
    workDurationMs: 12000,        // uninterrupted work to finish (real:
                                  // tuned just under the deadline)
    progressMode: 'both',         // 'both' | 'timed' | 'manual' — timed
                                  // auto-progress + WORK button taps
    workTapProgress: 2.5,         // % per streamer WORK tap
    resultsMs: 7000,              // results screen before next task
    maxConcurrentInterruptions: 2, // suggested cap; rest queue
    interruptionQueueCap: 5,      // suggested max pending
    perGifterCooldownMs: 10000,   // one interruption per gifter / 10s
    // Gift -> interruption mapping (suggested defaults, not on page).
    interruptions: { // patience TEST-SHORTENED (real: 8000/12000/20000)
      small:  { title: '💬 Quick question!', patienceMs: 2400, clicks: 1,
                lines: ['“Quick question — got a sec?”', '“Just checking in… again.”', '“Can you look at this tiny thing?”'],
                dismiss: '✅ Answer & get back to work' },
      medium: { title: '📅 Meeting request!', patienceMs: 4200, clicks: 1,
                lines: ['“Mandatory sync in 2 minutes. Agenda: syncing.”', '“Let’s circle back — right now.”', '“Pre-meeting for the meeting?”'],
                dismiss: '🚫 Decline meeting' },
      large:  { title: '🧑‍💼 THE MANAGER IS HERE!', patienceMs: 9000, clicks: 3,
                lines: ['“Status update. Now. In detail.”', '“Why isn’t this done? Walk me through it.”', '“I need a report on the report.”'],
                dismiss: '🗣️ Give status update' }
    },
    meltdownThreshold: 3,         // ignored in a row -> meltdown ends run
    likesPerFocus: 10,            // like batch -> focus boost
    focusBoostMs: 4000,           // focus: work runs faster this long
    focusMultiplier: 1.8,
    commentInterruptionTick: false, // comments = sticky notes only
    finalWarningMs: 4000,         // TEST-SHORTENED final stretch (real:
                                  // 60000 = last minute, tick-tock)
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'setup',             // setup -> work -> results -> setup...
      taskIndex: 0, task: SETTINGS.tasks[0],
      progress: 0,                // 0-100
      phaseEndsAt: Date.now() + SETTINGS.setupMs,
      workStartedAt: 0,
      active: [],                 // open interruption pop-ups
      queue: [],                  // queued interruptions
      interruptionsTotal: 0, interruptionsSurvived: 0,
      ignoredStreak: 0, meltdowns: 0,
      tasksDone: 0, tasksFailed: 0, runsCompleted: 0,
      interrupters: {},           // name -> {name, photoUrl, count, coins}
      focusUntil: 0,
      lastResult: null,
      stickies: [],
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(5);
  var progressBar = TikLive.progressBar('📄 Task progress');
  var $ = function (id) { return document.getElementById(id); };
  $('mm-feed').appendChild(feed.root);
  $('mm-leaderboard').appendChild(board.root);
  $('mm-progress').appendChild(progressBar.root);
  var popupSeq = 0;

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('mm-moment').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function burst(emoji) {
    var fx = $('mm-fx');
    for (var i = 0; i < 6; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'mm-burst';
          s.textContent = [emoji, '📎', '✨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (40 + Math.random() * 36) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function topInterrupters() {
    return Object.keys(state.interrupters).map(function (k) { return state.interrupters[k]; })
      .sort(function (a, b) { return b.count - a.count || b.coins - a.coins; });
  }
  function addFocus(why, ev) {
    state.focusUntil = Math.max(state.focusUntil, Date.now() + SETTINGS.focusBoostMs);
    setMoment('🎧 Focus boost (' + why + ') — work speeds up!');
    if (ev) feed.push({ viewer: ev.viewer, text: '🎧 focus boost!' });
    renderHud();
  }

  // ------------------------------------------------------------ interruptions
  function queueInterruption(ev, tier) {
    var name = ev.viewer.name;
    if (!state.interrupters[name]) {
      state.interrupters[name] = { name: name, photoUrl: ev.viewer.photoUrl || '', count: 0, coins: 0 };
    }
    state.interrupters[name].count++;
    state.interrupters[name].coins += ev.coins || 0;
    state.interruptionsTotal++;
    if (state.phase !== 'work') {
      feed.push({ viewer: ev.viewer, text: '🧑‍💼 is now your manager — interruption noted for the next task!' });
      renderAll();
      return;
    }
    if (state.active.length + state.queue.length >=
        SETTINGS.maxConcurrentInterruptions + SETTINGS.interruptionQueueCap) {
      feed.push({ viewer: ev.viewer, text: '🧑‍💼 interruption queue full — manager waits outside!' });
      renderAll();
      return;
    }
    var def = SETTINGS.interruptions[tier];
    state.queue.push({
      id: ++popupSeq, name: name, photoUrl: ev.viewer.photoUrl || '',
      tier: tier, coins: ev.coins || 0,
      line: def.lines[Math.floor(Math.random() * def.lines.length)],
      clicksLeft: def.clicks, patienceMs: def.patienceMs, openedAt: 0
    });
    feed.push({ viewer: ev.viewer, text: '🧑‍💼 is now your manager! (' + tier + ' interruption)' });
    pumpInterruptions();
    renderAll();
  }
  function pumpInterruptions() {
    while (state.phase === 'work' &&
           state.active.length < SETTINGS.maxConcurrentInterruptions &&
           state.queue.length) {
      var item = state.queue.shift();
      item.openedAt = Date.now();
      state.active.push(item);
      setMoment('🛎️ ' + item.name + ' interrupts! Work paused — dismiss it!');
      TikLive.audio.beep(item.tier === 'large' ? 220 : 880, 180);
      if (item.tier === 'large') burst('🧑‍💼');
    }
    renderPopups();
  }
  function closeInterruption(item, dismissed) {
    state.active = state.active.filter(function (a) { return a.id !== item.id; });
    if (dismissed) {
      state.interruptionsSurvived++;
      state.ignoredStreak = 0;
      setMoment('✅ Dismissed ' + item.name + ' — back to work!');
      feed.push({ viewer: { name: item.name, photoUrl: item.photoUrl }, text: '✅ interruption dismissed — survived!' });
      TikLive.audio.pop();
    } else {
      state.ignoredStreak++;
      setMoment('😤 Ignored ' + item.name + '! Meltdown meter ' +
        state.ignoredStreak + '/' + SETTINGS.meltdownThreshold + '…');
      feed.push({ viewer: { name: item.name, photoUrl: item.photoUrl },
        text: '😤 ignored! Meltdown ' + state.ignoredStreak + '/' + SETTINGS.meltdownThreshold });
      TikLive.audio.sad();
      if (state.ignoredStreak >= SETTINGS.meltdownThreshold && state.phase === 'work') {
        endRun(false, 'meltdown');
        return;
      }
    }
    pumpInterruptions();
    renderAll();
  }
  var popupSignature = '';
  function renderPopups() {
    // Only rebuild cards when the set changes (rebuilding every tick
    // would restart the pop-in animation); patience bars update live.
    var sig = state.active.map(function (a) { return a.id + ':' + a.clicksLeft; }).join(',') +
      '|' + state.queue.length;
    var box = $('mm-popups');
    if (sig === popupSignature) {
      state.active.forEach(function (item, i) {
        var fill = box.querySelectorAll('.mm-popup-bar-fill')[i];
        if (fill) {
          var left = Math.max(0, item.patienceMs - (Date.now() - item.openedAt));
          fill.style.width = Math.round(left / item.patienceMs * 100) + '%';
        }
      });
      return;
    }
    popupSignature = sig;
    box.innerHTML = '';
    state.active.forEach(function (item) {
      var def = SETTINGS.interruptions[item.tier];
      var card = document.createElement('div');
      card.className = 'mm-popup ' + item.tier;
      var left = Math.max(0, item.patienceMs - (Date.now() - item.openedAt));
      card.innerHTML =
        '<div class="mm-popup-head">' +
          TikLive.avatarHTML({ name: item.name, photoUrl: item.photoUrl }, 52) +
          '<span>' + def.title + '</span></div>' +
        '<div class="mm-popup-body"><b>' + TikLive.escapeHtml(item.name) +
          '</b> is now your manager. ' + TikLive.escapeHtml(item.line) +
          (item.clicksLeft > 1 ? ' <b>(' + item.clicksLeft + ' answers needed)</b>' : '') +
          '</div>' +
        '<div class="mm-popup-bar"><div class="mm-popup-bar-fill" style="width:' +
          Math.round(left / item.patienceMs * 100) + '%"></div></div>' +
        '<button type="button" class="mm-dismiss">' + def.dismiss +
          (def.clicks > 1 ? ' (' + (def.clicks - item.clicksLeft + 1) + '/' + def.clicks + ')' : '') +
          '</button>';
      card.querySelector('.mm-dismiss').addEventListener('click', function () {
        item.clicksLeft--;
        if (item.clicksLeft <= 0) closeInterruption(item, true);
        else {
          setMoment('🧑‍💼 ' + item.name + ' wants more detail… (' + item.clicksLeft + ' to go)');
          TikLive.audio.beep(330, 140);
          renderPopups();
        }
      });
      box.appendChild(card);
    });
    if (state.queue.length) {
      var q = document.createElement('div');
      q.className = 'mm-popup';
      q.innerHTML = '<div class="mm-popup-body">⏳ ' + state.queue.length +
        ' more manager(s) waiting outside: ' +
        TikLive.escapeHtml(state.queue.map(function (i) { return i.name; }).join(', ')) + '</div>';
      box.appendChild(q);
    }
  }

  // ------------------------------------------------------------ run flow
  function startWork() {
    state.phase = 'work';
    state.progress = 0;
    state.workStartedAt = Date.now();
    state.phaseEndsAt = Date.now() + SETTINGS.deadlineMs;
    state.ignoredStreak = 0;
    $('mm-results').classList.add('hidden');
    setMoment('⌨️ GO! Finish “' + state.task + '” before the deadline!');
    feed.push({ viewer: null, text: '📄 Task: ' + state.task + ' — deadline running!' });
    TikLive.audio.beep(660, 160);
    pumpInterruptions();
    renderAll();
  }
  function endRun(won, reason) {
    if (state.phase !== 'work') return;
    state.phase = 'results';
    state.runsCompleted++;
    if (won) state.tasksDone++; else state.tasksFailed++;
    if (reason === 'meltdown') state.meltdowns++;
    state.phaseEndsAt = Date.now() + SETTINGS.resultsMs;
    var secs = Math.round((Date.now() - state.workStartedAt) / 1000);
    state.lastResult = {
      won: won, reason: reason, task: state.task,
      progress: Math.round(state.progress),
      interruptions: state.interruptionsTotal,
      survived: state.interruptionsSurvived, seconds: secs
    };
    state.active = []; state.queue = [];
    var title = $('mm-results-title');
    title.textContent = won ? '✅ TASK DONE!' :
      reason === 'meltdown' ? '😤 MANAGER MELTDOWN!' : '⏰ MISSED DEADLINE!';
    title.className = won ? '' : 'lose';
    $('mm-results-emoji').textContent = won ? '🏆✅📄' : reason === 'meltdown' ? '😤🧑‍💼💥' : '⏰😱📄';
    $('mm-results-sub').textContent =
      '“' + state.task + '” — ' + Math.round(state.progress) + '% done in ' + secs + 's · ' +
      state.interruptionsSurvived + '/' + state.interruptionsTotal + ' interruptions survived.';
    var top = topInterrupters().slice(0, 3);
    $('mm-results-top').textContent = top.length
      ? '🧑‍💼 Worst managers: ' + top.map(function (t) { return t.name + ' ×' + t.count; }).join(' · ')
      : '🧑‍💼 No interruptions — a calm day at the office.';
    $('mm-results').classList.remove('hidden');
    setMoment(won ? '🏆 Task done — stamp it!' : '💥 The managers win this round…');
    feed.push({ viewer: null, text: title.textContent + ' ' + state.task });
    if (won) { TikLive.audio.fanfare(); burst('🏆'); } else TikLive.audio.sad();
    renderAll(); save();
  }
  function nextTask() {
    state.taskIndex = (state.taskIndex + 1) % SETTINGS.tasks.length;
    state.task = SETTINGS.tasks[state.taskIndex];
    state.phase = 'setup';
    state.progress = 0;
    state.phaseEndsAt = Date.now() + SETTINGS.setupMs;
    $('mm-results').classList.add('hidden');
    setMoment('📋 Next boring task: “' + state.task + '”…');
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var now = Date.now();
    var timer = $('mm-timer');
    if (state.phase === 'work') {
      var left = state.phaseEndsAt - now;
      timer.textContent = fmtClock(left);
      timer.className = 'mm-hud-v' + (left <= SETTINGS.finalWarningMs ? ' urgent' : '');
    } else if (state.phase === 'setup') {
      timer.textContent = 'ready…';
      timer.className = 'mm-hud-v';
    } else {
      timer.textContent = fmtClock(state.phaseEndsAt - now);
      timer.className = 'mm-hud-v';
    }
    $('mm-task').textContent = state.task;
    $('mm-count').textContent = state.interruptionsSurvived + '/' + state.interruptionsTotal;
    $('mm-melt').textContent = state.ignoredStreak + '/' + SETTINGS.meltdownThreshold;
    $('mm-done').textContent = state.tasksDone;
    progressBar.setLabel('📄 ' + state.task + (state.active.length ? ' — PAUSED by manager!' : ''));
    progressBar.set(Math.round(state.progress), 100);
    progressBar.setValueText(Math.round(state.progress) + '%');
    $('mm-worker').className = state.active.length ? 'paused' : '';
    $('mm-worker-label').textContent = state.phase === 'work'
      ? (state.active.length ? 'interrupted! dismiss the pop-up!' :
         now < state.focusUntil ? 'in the zone 🎧' : 'the streamer, working…')
      : state.phase === 'setup' ? 'stretching, coffee in hand…' : 'results are in!';
    $('mm-next').textContent = state.phase === 'setup'
      ? '📋 Task: “' + state.task + '” — starting in ' + fmtClock(state.phaseEndsAt - now) + '!'
      : state.phase === 'work'
        ? (state.phaseEndsAt - now <= SETTINGS.finalWarningMs
            ? '⏰ FINAL STRETCH — managers smell fear! Gifts interrupt NOW!'
            : '🎁 Gifts are my boss — interrupt me! Likes give focus.')
        : '📋 Next task soon — gifts still crown new managers!';
    $('mm-stickies').innerHTML = state.stickies.slice(-6).map(function (s) {
      return '<span class="mm-sticky">' + TikLive.escapeHtml(s.text) +
        '<span class="who">— ' + TikLive.escapeHtml(s.name) + '</span></span>';
    }).join('');
  }
  function renderBoard() {
    board.render(topInterrupters().slice(0, 5).map(function (t) {
      return { name: t.name, photoUrl: t.photoUrl, value: t.count, color: TikLive.colorFor(t.name) };
    }));
  }
  function renderAll() { renderHud(); renderBoard(); renderPopups(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ tasksDone: state.tasksDone, tasksFailed: state.tasksFailed,
      runsCompleted: state.runsCompleted, taskIndex: state.taskIndex });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.tasksDone = saved.tasksDone || 0;
    state.tasksFailed = saved.tasksFailed || 0;
    state.runsCompleted = saved.runsCompleted || 0;
    state.taskIndex = saved.taskIndex || 0;
    state.task = SETTINGS.tasks[state.taskIndex % SETTINGS.tasks.length];
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = String(ev.text || '').trim().slice(0, 60);
    if (!text) return;
    state.stickies.push({ name: ev.viewer.name, text: text });
    if (state.stickies.length > 12) state.stickies.shift();
    feed.push({ viewer: ev.viewer, text: '🗒️ sticky note: “' + text + '”' });
    if (SETTINGS.commentInterruptionTick) state.ignoredStreak = Math.min(
      SETTINGS.meltdownThreshold, state.ignoredStreak); // setting hook, off
    renderHud();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerFocus);
    if (batches > 0) {
      state.likeRemainder -= batches * SETTINGS.likesPerFocus;
      addFocus('likes', ev);
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    if (!state.cooldowns.check('gift:' + ev.viewer.name, SETTINGS.perGifterCooldownMs)) {
      feed.push({ viewer: ev.viewer, text: '🧑‍💼 manager cooldown — one interruption per 10s!' });
      renderAll();
      return;
    }
    queueInterruption(ev, TikLive.tier(ev.coins));
    TikLive.audio.chaChing();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    addFocus('share', ev);
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    addFocus('follow', ev);
    feed.push({ viewer: ev.viewer, text: '➕ followed — new coworker, focus boost!' });
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ clocked in — gifts make you the boss! 🧑‍💼' });
  });

  // ------------------------------------------------------------ streamer controls
  $('mm-work').addEventListener('click', function () {
    if (state.phase !== 'work' || state.active.length) return;
    if (SETTINGS.progressMode === 'timed') return;
    state.progress = Math.min(100, state.progress + SETTINGS.workTapProgress);
    TikLive.audio.beep(740, 70);
    if (state.progress >= 100) endRun(true, 'done');
    else renderHud();
  });
  $('mm-mute').addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    this.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on';
  });

  // ------------------------------------------------------------ loops
  var lastTick = Date.now();
  var lastSecond = 0;
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // freeze deadline + patience clocks
      state.phaseEndsAt += dt;
      state.active.forEach(function (a) { a.openedAt += dt; });
      return;
    }
    if (state.phase === 'setup' && now >= state.phaseEndsAt) { startWork(); return; }
    if (state.phase === 'results' && now >= state.phaseEndsAt) { nextTask(); return; }
    if (state.phase === 'work') {
      // Patience expiry = ignored interruption.
      var expired = state.active.filter(function (a) {
        return now - a.openedAt >= a.patienceMs;
      })[0];
      if (expired) { closeInterruption(expired, false); return; }
      if (!state.active.length && SETTINGS.progressMode !== 'manual') {
        var rate = 100 / SETTINGS.workDurationMs * dt;
        if (now < state.focusUntil) rate *= SETTINGS.focusMultiplier;
        state.progress = Math.min(100, state.progress + rate);
        if (state.progress >= 100) { endRun(true, 'done'); return; }
      }
      if (now >= state.phaseEndsAt) { endRun(false, 'deadline'); return; }
      // Final-stretch tick-tock, once a second.
      if (state.phaseEndsAt - now <= SETTINGS.finalWarningMs &&
          now - lastSecond >= 1000) {
        lastSecond = now;
        TikLive.audio.beep(1047, 80);
      }
    }
    renderHud();
    if (state.active.length) renderPopups();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🧑‍💼 Micro Manager: gifts are my boss — interrupt me before the deadline!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'per my last email…' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 30 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'synergy!' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 20 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'circle back?' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, task: state.task,
        progress: Math.round(state.progress),
        activeInterruptions: state.active.map(function (a) {
          return { name: a.name, tier: a.tier, clicksLeft: a.clicksLeft };
        }),
        queuedInterruptions: state.queue.length,
        interruptionsTotal: state.interruptionsTotal,
        interruptionsSurvived: state.interruptionsSurvived,
        ignoredStreak: state.ignoredStreak,
        meltdownThreshold: SETTINGS.meltdownThreshold, meltdowns: state.meltdowns,
        tasksDone: state.tasksDone, tasksFailed: state.tasksFailed,
        runsCompleted: state.runsCompleted, lastResult: state.lastResult,
        topInterrupters: topInterrupters().slice(0, 5).map(function (t) {
          return { name: t.name, count: t.count, coins: t.coins };
        }),
        stickies: state.stickies.length,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var keepIndex = state.taskIndex;
      state = freshState();
      state.taskIndex = keepIndex;
      state.task = SETTINGS.tasks[keepIndex % SETTINGS.tasks.length];
      $('mm-results').classList.add('hidden');
      store.clear();
      setMoment('💼 A quiet office… for now. Gifts interrupt!');
      renderAll();
    }
  });
})();
