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


  // ------------------------------------------------------------ canvas art
  var mmC = $('mm-canvas'), mmX = mmC.getContext('2d'), mmT0 = Date.now();
  function mmRR(x,y,w,h,r){mmX.beginPath();mmX.moveTo(x+r,y);mmX.arcTo(x+w,y,x+w,y+h,r);mmX.arcTo(x+w,y+h,x,y+h,r);mmX.arcTo(x,y+h,x,y,r);mmX.arcTo(x,y,x+w,y,r);mmX.closePath();}
  function mmCirc(x,y,r,c){mmX.fillStyle=c;mmX.beginPath();mmX.arc(x,y,r,0,7);mmX.fill();}
  function mmEll(x,y,rx,ry,c){mmX.fillStyle=c;mmX.beginPath();mmX.ellipse(x,y,rx,ry,0,0,7);mmX.fill();}
  function mmLine(x1,y1,x2,y2,c,w){mmX.strokeStyle=c;mmX.lineWidth=w;mmX.lineCap='round';mmX.beginPath();mmX.moveTo(x1,y1);mmX.lineTo(x2,y2);mmX.stroke();}
  function mmPill(x,y,text,bg,fg,size){mmX.font='900 '+(size||22)+'px system-ui,sans-serif';var w=mmX.measureText(text).width+30;mmX.fillStyle=bg;mmRR(x-w/2,y-(size||22)*0.85,w,(size||22)*1.7,(size||22)*0.85);mmX.fill();mmX.strokeStyle='rgba(255,255,255,.85)';mmX.lineWidth=2.5;mmX.stroke();mmX.fillStyle=fg;mmX.textAlign='center';mmX.textBaseline='middle';mmX.fillText(text,x,y+1);}
  function mmHash(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h;}
  var MM_SKIN=['#f6c79b','#e8a97e','#c97e52','#8d5524','#ffdbb4'];
  var MM_HAIR=['#2b2118','#5b3a1e','#111827','#8a5a2b','#6b7280','#7c2d12'];
  var MM_SUIT=['#1e3a5f','#4c1d95','#7f1d1d','#134e4a','#374151'];

  function mmFace(x,y,r,skin,hair,mood,t,seed,glasses){
    // ears + head
    mmCirc(x-r*0.96,y+r*0.08,r*0.22,skin);mmCirc(x+r*0.96,y+r*0.08,r*0.22,skin);
    mmCirc(x,y,r,skin);
    // hair cap with swoop
    mmX.fillStyle=hair;mmX.beginPath();mmX.arc(x,y-r*0.12,r*1.02,Math.PI*1.02,Math.PI*1.98);mmX.quadraticCurveTo(x+r*0.55,y-r*0.72,x+r*0.1,y-r*0.52);mmX.quadraticCurveTo(x-r*0.45,y-r*0.78,x-r*1.0,y-r*0.25);mmX.closePath();mmX.fill();
    mmEll(x-r*0.45,y-r*0.86,r*0.34,r*0.16,hair);
    var blink=((t+seed*0.7)%3.4)<0.12;
    var look=mood==='worried'?Math.sin(t*7)*r*0.07:mood==='focus'?0:Math.sin(t*0.9+seed)*r*0.05;
    [-1,1].forEach(function(s){
      var ex=x+s*r*0.36,ey=y+r*0.02;
      if(mood==='win'){mmX.strokeStyle='#26221f';mmX.lineWidth=r*0.07;mmX.lineCap='round';mmX.beginPath();mmX.arc(ex,ey+r*0.08,r*0.17,Math.PI*1.1,Math.PI*1.9);mmX.stroke();}
      else if(blink||mood==='lose'){mmLine(ex-r*0.15,ey,ex+r*0.15,ey,'#26221f',r*0.07);}
      else{mmEll(ex,ey,r*0.17,r*0.21,'#fff');mmCirc(ex+look,ey+r*0.03,r*0.095,'#26221f');mmCirc(ex+look+r*0.035,ey-r*0.02,r*0.032,'#fff');}
      // brows by mood
      mmX.strokeStyle=hair;mmX.lineWidth=r*0.09;mmX.lineCap='round';mmX.beginPath();
      if(mood==='angry'){mmX.moveTo(ex-s*r*0.2,ey-r*0.42);mmX.lineTo(ex+s*r*0.18,ey-r*0.24);}
      else if(mood==='worried'||mood==='lose'){mmX.moveTo(ex-s*r*0.18,ey-r*0.26);mmX.lineTo(ex+s*r*0.18,ey-r*0.44);}
      else{mmX.moveTo(ex-r*0.18,ey-r*0.38);mmX.lineTo(ex+r*0.18,ey-r*0.4);}
      mmX.stroke();
      if(glasses){mmX.strokeStyle='#1f2937';mmX.lineWidth=r*0.055;mmX.beginPath();mmX.arc(ex,ey,r*0.27,0,7);mmX.stroke();}
    });
    if(glasses)mmLine(x-r*0.1,y,x+r*0.1,y,'#1f2937',r*0.05);
    // nose, cheeks, mouth
    mmLine(x,y+r*0.14,x-r*0.06,y+r*0.34,'rgba(120,60,30,.55)',r*0.05);
    mmEll(x-r*0.62,y+r*0.38,r*0.2,r*0.12,'rgba(244,114,182,.45)');
    mmEll(x+r*0.62,y+r*0.38,r*0.2,r*0.12,'rgba(244,114,182,.45)');
    mmX.strokeStyle='#7c2d12';mmX.lineWidth=r*0.075;mmX.lineCap='round';mmX.beginPath();
    if(mood==='win'||mood==='happy'){mmX.arc(x,y+r*0.38,r*0.34,Math.PI*0.12,Math.PI*0.88);}
    else if(mood==='angry'||mood==='lose'){mmX.arc(x,y+r*0.78,r*0.28,Math.PI*1.18,Math.PI*1.82);}
    else if(mood==='worried'){mmX.moveTo(x-r*0.24,y+r*0.62);for(var i=1;i<=4;i++)mmX.lineTo(x-r*0.24+i*r*0.12,y+r*0.62+(i%2?-r*0.07:r*0.07));}
    else{mmX.arc(x,y+r*0.42,r*0.24,Math.PI*0.2,Math.PI*0.8);}
    mmX.stroke();
    if(mood==='win'){mmEll(x,y+r*0.58,r*0.2,r*0.13,'#991b1b');mmEll(x,y+r*0.64,r*0.13,r*0.07,'#f472b6');}
  }

  function mmManager(x,groundY,s,item,t){
    var h=mmHash(item.name),skin=MM_SKIN[h%5],hair=MM_HAIR[h%6],suit=MM_SUIT[h%5];
    var bob=Math.sin(t*3.2+h)*4*s, lean=item.tier==='large'?-0.06:0.04;
    mmEll(x,groundY+8,86*s,16*s,'rgba(0,0,0,.28)');
    mmX.save();mmX.translate(x,groundY);mmX.rotate(lean);mmX.scale(s,s);
    // legs + shoes
    mmX.fillStyle='#232936';mmRR(-52,-150,42,148,14);mmX.fill();mmRR(12,-150,42,148,14);mmX.fill();
    mmEll(-36,-4,34,13,'#111827');mmEll(38,-4,34,13,'#111827');
    // torso suit, shirt, tie, pocket square, badge
    mmX.fillStyle=suit;mmRR(-78,-330+bob,156,196,42);mmX.fill();
    mmX.fillStyle='#f8fafc';mmX.beginPath();mmX.moveTo(-34,-328+bob);mmX.lineTo(34,-328+bob);mmX.lineTo(0,-196+bob);mmX.closePath();mmX.fill();
    mmX.fillStyle=item.tier==='large'?'#dc2626':item.tier==='medium'?'#f59e0b':'#0ea5e9';
    mmX.beginPath();mmX.moveTo(-11,-322+bob);mmX.lineTo(11,-322+bob);mmX.lineTo(7,-238+bob);mmX.lineTo(0,-218+bob);mmX.lineTo(-7,-238+bob);mmX.closePath();mmX.fill();
    mmX.fillStyle='rgba(255,255,255,.9)';mmRR(38,-292+bob,30,20,4);mmX.fill();
    mmX.fillStyle='#fde68a';mmRR(-70,-268+bob,40,26,5);mmX.fill();
    mmX.fillStyle='#713f12';mmX.font='900 15px system-ui';mmX.textAlign='center';mmX.fillText('BOSS',-50,-250+bob);
    // pointing arm (toward streamer) + clipboard arm
    var dir=x<516?1:-1, wag=Math.sin(t*6+h)*10;
    mmLine(dir*66,-300+bob,dir*138,-252+bob+wag,suit,40);
    mmCirc(dir*146,-250+bob+wag,21,skin);
    mmLine(dir*158,-256+bob+wag,dir*186,-266+bob+wag,skin,13);
    mmLine(-dir*66,-300+bob,-dir*104,-206+bob,suit,40);
    mmCirc(-dir*106,-198+bob,20,skin);
    mmX.save();mmX.translate(-dir*112,-176+bob);mmX.rotate(dir*0.18);
    mmX.fillStyle='#92400e';mmRR(-42,-58,84,116,8);mmX.fill();
    mmX.fillStyle='#fff7ed';mmRR(-34,-48,68,96,5);mmX.fill();
    mmX.fillStyle='#9ca3af';mmRR(-16,-66,32,18,6);mmX.fill();
    mmX.strokeStyle='#cbd5e1';mmX.lineWidth=5;for(var i=0;i<4;i++){mmX.beginPath();mmX.moveTo(-24,-24+i*20);mmX.lineTo(24,-24+i*20);mmX.stroke();}
    mmX.strokeStyle='#dc2626';mmX.lineWidth=6;mmX.beginPath();mmX.moveTo(-22,34);mmX.lineTo(22,-2);mmX.moveTo(22,34);mmX.lineTo(-22,-2);mmX.stroke();
    mmX.restore();
    // neck + head
    mmX.fillStyle=skin;mmRR(-18,-366+bob,36,48,12);mmX.fill();
    mmFace(0,-408+bob,64,skin,hair,'angry',t,h%7,h%3===0);
    // anger vein + steam puffs
    mmX.strokeStyle='#dc2626';mmX.lineWidth=7;mmX.lineCap='round';
    var vx=52,vy=-452+bob;mmX.beginPath();mmX.moveTo(vx-14,vy);mmX.lineTo(vx+14,vy);mmX.moveTo(vx,vy-14);mmX.lineTo(vx,vy+14);mmX.stroke();
    mmX.restore();
    var label=item.name+' • '+(item.tier==='large'?'THE MANAGER':item.tier==='medium'?'MEETING':'QUICK Q?');
    mmPill(x,groundY-512*s,label,item.tier==='large'?'rgba(153,27,27,.94)':'rgba(30,41,59,.92)','#fff',21);
  }

  function mmCoworker(x,y,s,seed,t,shirt){
    mmEll(x,y+58*s,74*s,13*s,'rgba(0,0,0,.2)');
    mmX.fillStyle=shirt;mmRR(x-52*s,y-6*s,104*s,72*s,26*s);mmX.fill();
    mmFace(x,y-52*s,42*s,MM_SKIN[seed%5],MM_HAIR[(seed+2)%6],seed%2?'happy':'focus',t,seed,seed%3===1);
    // monitor
    mmX.fillStyle='#1f2937';mmRR(x-58*s,y+34*s,116*s,74*s,9*s);mmX.fill();
    mmX.fillStyle='#164e63';mmRR(x-50*s,y+42*s,100*s,58*s,6*s);mmX.fill();
    mmX.fillStyle='rgba(165,243,252,.85)';
    for(var i=0;i<3;i++)mmX.fillRect(x-40*s,(y+52*s)+i*16*s,(58+((seed+i*17)%28))*s,7*s);
    var tap=Math.sin(t*11+seed*2)*7*s;
    mmLine(x-44*s,y+34*s,x-24*s,y+112*s+t*0,shirt,20*s);
    mmCirc(x-22*s,y+112*s+tap,13*s,MM_SKIN[seed%5]);
    mmCirc(x+24*s,y+112*s-tap,13*s,MM_SKIN[seed%5]);
  }

  function mmDraw(t){
    var W=1032,H=880,now=Date.now();
    var phase=state.phase, paused=state.active.length>0;
    var focus=now<state.focusUntil;
    var urgent=phase==='work'&&(state.phaseEndsAt-now)<=SETTINGS.finalWarningMs;
    var won=phase==='results'&&state.lastResult&&state.lastResult.won;
    var melt=phase==='results'&&state.lastResult&&state.lastResult.reason==='meltdown';
    mmX.save();
    if(melt)mmX.translate(Math.sin(t*40)*3,Math.cos(t*34)*2);
    // wall + floor
    var g=mmX.createLinearGradient(0,0,0,H);g.addColorStop(0,'#bae6fd');g.addColorStop(.52,'#e0f2fe');g.addColorStop(.53,'#fde68a');g.addColorStop(1,'#b45309');
    mmX.fillStyle=g;mmX.fillRect(-8,-8,W+16,H+16);
    mmX.fillStyle='rgba(255,255,255,.35)';for(var i=0;i<9;i++)mmX.fillRect(i*128,0,3,470);
    mmX.fillStyle='#92400e';mmX.fillRect(0,462,W,10);
    // floor boards perspective
    mmX.strokeStyle='rgba(69,26,3,.4)';mmX.lineWidth=4;
    for(i=-4;i<13;i++){mmX.beginPath();mmX.moveTo(516+i*70,472);mmX.lineTo(516+i*150,H);mmX.stroke();}
    for(i=0;i<5;i++){mmX.beginPath();mmX.moveTo(0,520+i*88);mmX.lineTo(W,520+i*88);mmX.stroke();}
    mmEll(516,812,430,62,'rgba(14,116,144,.5)');mmEll(516,812,392,50,'rgba(34,211,238,.35)');
    // ceiling lights
    [220,516,812].forEach(function(x){mmLine(x,0,x,34,'#475569',6);mmX.fillStyle='#fef9c3';mmRR(x-74,34,148,24,12);mmX.fill();mmEll(x,72,120,26,'rgba(254,249,195,.4)');});
    // windows with city + drifting clouds
    [36,742].forEach(function(x,wi){
      mmX.fillStyle='#7dd3fc';mmRR(x,78,254,252,16);mmX.fill();
      var sg=mmX.createLinearGradient(0,78,0,330);sg.addColorStop(0,'#38bdf8');sg.addColorStop(1,'#fef9c3');mmX.fillStyle=sg;mmRR(x+8,86,238,236,12);mmX.fill();
      mmCirc(x+196,128,30,'#fde047');mmCirc(x+196,128,44,'rgba(253,224,71,.35)');
      mmX.fillStyle='rgba(255,255,255,.92)';
      var cx=x+50+((t*14+wi*90)%190);
      mmEll(cx,132,42,18,'rgba(255,255,255,.92)');mmEll(cx+34,124,34,20,'rgba(255,255,255,.92)');
      mmX.fillStyle='#64748b';
      [[14,150,52],[74,110,64],[146,168,48],[202,128,40]].forEach(function(b){mmX.fillRect(x+b[0],330-b[1],b[2],b[1]);mmX.fillStyle='#fde68a';for(var r=0;r<4;r++)for(var c=0;c<2;c++)if((r+c+wi)%2)mmX.fillRect(x+b[0]+10+c*22,342-b[1]+r*30,12,16);mmX.fillStyle='#64748b';});
      mmX.strokeStyle='#475569';mmX.lineWidth=10;mmRR(x,78,254,252,16);mmX.stroke();
      mmLine(x+127,78,x+127,330,'#475569',7);mmLine(x,204,x+254,204,'#475569',7);
      // blinds
      mmX.fillStyle='rgba(255,255,255,.55)';for(i=0;i<4;i++)mmX.fillRect(x+8,86+i*17,238,8);
    });
    // whiteboard center-back
    mmX.fillStyle='#fff';mmRR(352,84,328,196,14);mmX.fill();mmX.strokeStyle='#94a3b8';mmX.lineWidth=8;mmX.stroke();
    mmX.fillStyle='#0f766e';mmX.font='900 30px system-ui';mmX.textAlign='center';mmX.fillText('Q3 REPORT 📈',516,126);
    mmX.strokeStyle='#cbd5e1';mmX.lineWidth=3;for(i=0;i<4;i++){mmX.beginPath();mmX.moveTo(384,152+i*30);mmX.lineTo(648,152+i*30);mmX.stroke();}
    mmX.strokeStyle=urgent||melt?'#dc2626':'#0891b2';mmX.lineWidth=8;mmX.lineCap='round';mmX.beginPath();
    mmX.moveTo(392,248);mmX.lineTo(452,214);mmX.lineTo(500,232);mmX.lineTo(560,176);mmX.lineTo(640,196);mmX.stroke();
    mmCirc(640,196,10,'#dc2626');
    mmX.fillStyle='#f472b6';mmRR(596,238,62,34,4);mmX.fill();mmX.fillStyle='#831843';mmX.font='900 17px system-ui';mmX.fillText('ASAP!',627,260);
    // clock (hands spin faster when urgent)
    mmCirc(516,352,46,'#fff');mmX.strokeStyle='#334155';mmX.lineWidth=8;mmX.beginPath();mmX.arc(516,352,46,0,7);mmX.stroke();
    for(i=0;i<12;i++){var a=i*Math.PI/6;mmLine(516+Math.sin(a)*36,352-Math.cos(a)*36,516+Math.sin(a)*42,352-Math.cos(a)*42,'#334155',4);}
    var spd=urgent?2.4:0.25;
    mmLine(516,352,516+Math.sin(t*spd)*24,352-Math.cos(t*spd)*24,'#1e293b',7);
    mmLine(516,352,516+Math.sin(t*spd*6)*36,352-Math.cos(t*spd*6)*36,'#dc2626',5);
    mmCirc(516,352,6,'#1e293b');
    // poster + shelf + cabinet + door
    mmX.save();mmX.translate(318,392);mmX.rotate(-0.04);mmX.fillStyle='#fef3c7';mmRR(-62,-76,124,152,8);mmX.fill();mmX.strokeStyle='#d97706';mmX.lineWidth=5;mmX.stroke();
    mmX.fillStyle='#b45309';mmX.font='900 25px system-ui';mmX.textAlign='center';mmX.fillText('SYNERGY!',0,-34);mmX.font='900 19px system-ui';mmX.fillStyle='#92400e';mmX.fillText('circle',0,2);mmX.fillText('back ↩',0,30);mmCirc(0,58,17,'#f59e0b');mmX.restore();
    mmX.fillStyle='#78350f';mmX.fillRect(648,428,150,14);
    ['#dc2626','#2563eb','#16a34a','#9333ea'].forEach(function(c,bi){mmX.fillStyle=c;mmRR(696+bi*26,382,22,46,4);mmX.fill();});
    mmEll(668,408,22,17,'#b45309');mmEll(654,382,18,26,'#16a34a');mmEll(682,378,20,30,'#22c55e');mmEll(668,366,16,24,'#15803d');
    // filing cabinet left, door right with queue silhouettes
    mmX.fillStyle='#64748b';mmRR(24,404,112,196,12);mmX.fill();
    for(i=0;i<3;i++){mmX.fillStyle='#94a3b8';mmRR(36,418+i*60,88,48,8);mmX.fill();mmX.fillStyle='#334155';mmRR(62,436+i*60,36,10,5);mmX.fill();}
    mmX.fillStyle='#e2e8f0';mmRR(44,392,72,22,5);mmX.fill();mmX.fillStyle='#475569';mmX.font='900 15px system-ui';mmX.textAlign='center';mmX.fillText('FORMS',80,408);
    mmX.fillStyle='#7c4a21';mmRR(906,338,112,262,12);mmX.fill();mmX.fillStyle='#a16207';mmRR(920,356,84,104,10);mmX.fill();
    mmX.fillStyle='rgba(186,230,253,.85)';mmRR(928,364,68,88,8);mmX.fill();
    state.queue.slice(0,3).forEach(function(q,qi){var qx=946+qi*26;mmCirc(qx,404,17,'rgba(30,41,59,.75)');mmEll(qx,448,24,26,'rgba(30,41,59,.75)');});
    mmCirc(926,486,9,'#fde047');
    if(state.queue.length)mmPill(962,318,'⏳ '+state.queue.length+' waiting','rgba(30,41,59,.92)','#fde68a',20);
    // coworkers at side desks
    mmCoworker(238,452,0.92,3,t,'#0ea5e9');
    mmCoworker(800,452,0.92,8,t,'#db2777');
    mmX.fillStyle='#92400e';mmRR(138,560,210,26,10);mmX.fill();mmRR(700,560,210,26,10);mmX.fill();
    // ---- streamer (hero, center)
    var mood=won?'win':melt?'lose':paused?'worried':focus?'focus':phase==='setup'?'happy':'focus';
    var bob=phase==='work'&&!paused?Math.sin(t*10)*3:Math.sin(t*2)*3;
    var sx=516, headY=438+bob+(melt?26:0);
    // chair
    mmX.fillStyle='#1e3a5f';mmRR(sx-118,442,236,238,52);mmX.fill();
    mmX.fillStyle='#2563eb';mmRR(sx-98,462,196,198,42);mmX.fill();
    mmEll(sx,724,120,20,'rgba(0,0,0,.25)');
    // torso hoodie + zip + pocket
    mmX.fillStyle='#0f766e';mmRR(sx-112,540+bob,224,168,58);mmX.fill();
    mmX.fillStyle='#115e59';mmRR(sx-112,640+bob,224,68,30);mmX.fill();
    mmLine(sx,556+bob,sx,700+bob,'#ccfbf1',7);
    mmX.strokeStyle='rgba(204,251,241,.8)';mmX.lineWidth=5;mmRR(sx-56,646+bob,112,42,14);mmX.stroke();
    mmCirc(sx-42,584+bob,17,'#fde047');mmX.fillStyle='#713f12';mmX.font='900 17px system-ui';mmX.textAlign='center';mmX.fillText('★',sx-42,590+bob);
    // arms: typing / raised win / droop lose / palms-up worried
    var tapL=Math.sin(t*13)*10,tapR=Math.cos(t*13)*10;
    if(won){
      var wave=Math.sin(t*7)*16;
      mmLine(sx-96,578,sx-178,452+wave,'#0f766e',46);mmCirc(sx-184,442+wave,25,'#f6c79b');
      mmLine(sx+96,578,sx+178,452-wave,'#0f766e',46);mmCirc(sx+184,442-wave,25,'#f6c79b');
    }else if(paused){
      mmLine(sx-96,584,sx-172,540+Math.sin(t*6)*8,'#0f766e',46);mmCirc(sx-180,534+Math.sin(t*6)*8,25,'#f6c79b');
      mmLine(sx+96,584,sx+172,540+Math.cos(t*6)*8,'#0f766e',46);mmCirc(sx+180,534+Math.cos(t*6)*8,25,'#f6c79b');
    }else{
      mmLine(sx-96,590+bob,sx-88,706+tapL,'#0f766e',46);mmCirc(sx-86,712+tapL,24,'#f6c79b');
      mmLine(sx+96,590+bob,sx+88,706+tapR,'#0f766e',46);mmCirc(sx+86,712+tapR,24,'#f6c79b');
    }
    // neck + head (big, detailed)
    mmX.fillStyle='#f6c79b';mmRR(sx-24,512+bob,48,52,14);mmX.fill();
    mmFace(sx,headY,88,'#f6c79b','#2b2118',mood,t,1,true);
    // headphones when focus (or always, pushed up otherwise)
    mmX.strokeStyle=focus?'#dc2626':'#334155';mmX.lineWidth=17;mmX.beginPath();mmX.arc(sx,headY-6,98,Math.PI*1.05,Math.PI*1.95);mmX.stroke();
    mmX.fillStyle=focus?'#ef4444':'#475569';mmRR(sx-122,headY-26,42,76,18);mmX.fill();mmRR(sx+80,headY-26,42,76,18);mmX.fill();
    mmX.fillStyle='rgba(255,255,255,.85)';mmCirc(sx-101,headY+12,10,'rgba(255,255,255,.85)');mmCirc(sx+101,headY+12,10,'rgba(255,255,255,.85)');
    if(focus){mmLine(sx+108,headY+44,sx+72,headY+82,'#334155',8);mmCirc(sx+68,headY+86,11,'#111827');
      mmX.fillStyle='#7c3aed';mmX.font='900 40px system-ui';mmX.textAlign='center';
      mmX.fillText('♪',sx-168,headY-60+Math.sin(t*4)*12);mmX.fillText('♫',sx+172,headY-84+Math.cos(t*4)*12);}
    // sweat drops when interrupted / urgent / meltdown steam
    if(paused||urgent||melt){
      for(i=0;i<5;i++){var ph=(t*1.6+i*0.23)%1,dx=(i-2)*52;
        mmEll(sx+dx,headY-70+ph*90,9,14,'rgba(56,189,248,'+(0.95-ph)+')');}
    }
    if(melt){for(i=0;i<4;i++){var sp=(t*0.9+i*0.27)%1;mmEll(sx-118,headY-30-sp*110,20+sp*26,16+sp*20,'rgba(255,255,255,'+(0.75-sp*0.7)+')');mmEll(sx+118,headY-30-sp*110,20+sp*26,16+sp*20,'rgba(255,255,255,'+(0.75-sp*0.7)+')');}}
    mmPill(sx,headY-128,paused?'😤 INTERRUPTED!':focus?'🎧 IN THE ZONE':won?'🏆 TASK DONE!':melt?'💥 MELTDOWN':phase==='setup'?'☕ GET READY…':'⌨️ STREAMER WORKING',paused||melt?'rgba(153,27,27,.94)':'rgba(8,47,73,.92)','#fff',22);
    // ---- managers flanking (active interruptions)
    state.active.slice(0,2).forEach(function(item,idx){
      mmManager(idx===0?150:882,806,item.tier==='large'?1.02:0.9,item,t);
    });
    // ---- desk foreground
    var dg=mmX.createLinearGradient(0,690,0,880);dg.addColorStop(0,'#d97706');dg.addColorStop(.18,'#b45309');dg.addColorStop(1,'#78350f');
    mmX.fillStyle=dg;mmRR(96,692,840,196,24);mmX.fill();
    mmX.strokeStyle='rgba(69,26,3,.5)';mmX.lineWidth=4;for(i=0;i<7;i++){mmX.beginPath();mmX.moveTo(130+i*128,700);mmX.lineTo(130+i*128,880);mmX.stroke();}
    mmX.fillStyle='rgba(255,255,255,.22)';mmX.fillRect(96,692,840,12);
    // drawers
    [150,742].forEach(function(x){mmX.fillStyle='rgba(0,0,0,.22)';mmRR(x,790,140,72,12);mmX.fill();mmX.fillStyle='#fde68a';mmRR(x+48,818,44,11,5);mmX.fill();});
    // monitor left with live report + progress
    mmX.fillStyle='#111827';mmRR(168,548,252,168,16);mmX.fill();
    mmX.fillStyle=paused?'#450a0a':'#082f49';mmRR(180,560,228,144,10);mmX.fill();
    mmX.fillStyle='#e0f2fe';mmX.font='900 21px system-ui';mmX.textAlign='left';
    mmX.fillText(paused?'⏸ PAUSED!':'📄 REPORT',196,590);
    for(i=0;i<4;i++){mmX.fillStyle=i<Math.round(state.progress/25)?'#4ade80':'rgba(148,163,184,.55)';mmX.fillRect(196,606+i*20,120+((i*37)%70),10);}
    mmX.fillStyle='rgba(255,255,255,.25)';mmRR(196,686-14,196,13,6);mmX.fill();
    mmX.fillStyle='#22c55e';if(state.progress>1){mmRR(196,672,196*state.progress/100,13,6);mmX.fill();}
    mmX.fillStyle='#fff';mmX.font='900 24px system-ui';mmX.textAlign='right';mmX.fillText(Math.round(state.progress)+'%',404,594);
    mmX.fillStyle='#374151';mmX.fillRect(276,716,36,30);mmEll(294,752,58,11,'#1f2937');
    // sticky notes on monitor edge (from comments)
    state.stickies.slice(-3).forEach(function(s,si){
      mmX.save();mmX.translate(188+si*6,540+si*3);mmX.rotate(-0.1+si*0.09);
      mmX.fillStyle=['#fde047','#fbcfe8','#a5f3fc'][si%3];mmRR(-30,-26,60,52,5);mmX.fill();
      mmX.fillStyle='#713f12';mmX.font='800 11px system-ui';mmX.textAlign='center';
      var words=String(s.text).slice(0,18);mmX.fillText(words.slice(0,9),0,-4);mmX.fillText(words.slice(9),0,13);
      mmX.restore();
    });
    // keyboard center + keys lighting up while typing
    mmX.fillStyle='#1f2937';mmRR(392,724,248,66,16);mmX.fill();
    for(var r=0;r<3;r++)for(var c=0;c<9;c++){
      var lit=phase==='work'&&!paused&&((Math.floor(t*9)+r*9+c)%7===0);
      mmX.fillStyle=lit?'#38bdf8':'#e5e7eb';mmRR(404+c*26,734+r*19,20,14,4);mmX.fill();}
    // typing hands over the keyboard
    if(!won&&!paused&&phase!=='results'){
      mmCirc(452,738+tapL,23,'#f6c79b');mmCirc(580,738+tapR,23,'#f6c79b');
      mmX.strokeStyle='rgba(120,60,30,.6)';mmX.lineWidth=3.5;
      [-12,0,12].forEach(function(off){mmLine(452+off,726+tapL,452+off,744+tapL,'rgba(120,60,30,.6)',3.5);mmLine(580+off,726+tapR,580+off,744+tapR,'rgba(120,60,30,.6)',3.5);});
    }
    // mouse + buzzing phone
    mmEll(676,756,30,40,'#111827');mmEll(676,742,18,22,'#374151');mmLine(676,716,676,736,'#6b7280',5);
    var buzz=paused?Math.sin(t*46)*4:0;
    mmX.save();mmX.translate(736+buzz,742);mmX.rotate(0.22);
    mmX.fillStyle='#111827';mmRR(-30,-56,60,112,14);mmX.fill();
    mmX.fillStyle=paused?'#fecaca':'#bae6fd';mmRR(-24,-48,48,96,9);mmX.fill();
    mmX.fillStyle='#991b1b';mmX.font='900 26px system-ui';mmX.textAlign='center';mmX.fillText(paused?'!':'✉',0,8);
    mmX.restore();
    if(paused){mmX.strokeStyle='rgba(220,38,38,.8)';mmX.lineWidth=5;for(i=1;i<3;i++){mmX.beginPath();mmX.arc(736,742,52+i*20,-0.7,0.7);mmX.stroke();mmX.beginPath();mmX.arc(736,742,52+i*20,Math.PI-0.7,Math.PI+0.7);mmX.stroke();}}
    // paper stack (shrinks as progress grows) + loose sheets + stamp
    var stackH=64-state.progress*0.45;
    for(i=0;i<6;i++){mmX.fillStyle=i%2?'#fff':'#fef3c7';mmRR(800+((i%3)-1)*5,716-stackH+i*7,104,12,4);mmX.fill();mmX.strokeStyle='#d6d3d1';mmX.lineWidth=2;mmX.stroke();}
    mmX.fillStyle='#475569';mmX.font='900 17px system-ui';mmX.textAlign='center';mmX.fillText('INBOX',852,716-stackH-10);
    mmX.save();mmX.translate(852,806);mmX.rotate(-0.14);mmX.fillStyle='#fff';mmRR(-62,-42,124,84,6);mmX.fill();
    mmX.strokeStyle='#cbd5e1';mmX.lineWidth=4;for(i=0;i<3;i++){mmX.beginPath();mmX.moveTo(-46,-20+i*20);mmX.lineTo(46,-20+i*20);mmX.stroke();}
    if(won){mmX.strokeStyle='#16a34a';mmX.lineWidth=6;mmRR(-52,-30,104,52,8);mmX.stroke();mmX.fillStyle='#16a34a';mmX.font='900 24px system-ui';mmX.fillText('DONE ✓',0,8);}
    mmX.restore();
    // coffee with steam
    mmX.fillStyle='#fff';mmRR(118,742,64,56,10);mmX.fill();mmX.strokeStyle='#fff';mmX.lineWidth=10;mmX.beginPath();mmX.arc(190,770,20,-1.2,1.2);mmX.stroke();
    mmEll(150,748,30,9,'#6f3b12');
    mmX.strokeStyle='rgba(255,255,255,.85)';mmX.lineWidth=6;mmX.lineCap='round';
    for(i=0;i<2;i++){mmX.beginPath();var bx=138+i*24;mmX.moveTo(bx,728);mmX.quadraticCurveTo(bx+Math.sin(t*3+i)*12,700,bx,672);mmX.stroke();}
    mmX.fillStyle='#dc2626';mmX.font='900 20px system-ui';mmX.textAlign='center';mmX.fillText('☕',150,782);
    // desk lamp glow right + plant corners
    mmLine(948,700,902,596,'#334155',13);mmX.fillStyle='#f59e0b';mmX.beginPath();mmX.moveTo(868,600);mmX.lineTo(936,600);mmX.lineTo(916,552);mmX.lineTo(888,552);mmX.closePath();mmX.fill();
    mmEll(902,640,110,54,'rgba(253,224,71,.30)');
    [[52,872],[980,872]].forEach(function(p,pi){
      mmX.fillStyle='#b45309';mmX.beginPath();mmX.moveTo(p[0]-40,p[1]);mmX.lineTo(p[0]+40,p[1]);mmX.lineTo(p[0]+28,p[1]-62);mmX.lineTo(p[0]-28,p[1]-62);mmX.closePath();mmX.fill();
      for(i=0;i<7;i++){var la=-1.25+i*0.42+Math.sin(t*1.6+i+pi)*0.05;
        mmX.save();mmX.translate(p[0],p[1]-58);mmX.rotate(la);
        mmEll(0,-52,16,46,i%2?'#16a34a':'#22c55e');
        mmLine(0,-14,0,-92,'rgba(20,83,45,.7)',3.5);mmX.restore();}
    });
    // dust motes + focus sparkles + win confetti / paper burst
    for(i=0;i<26;i++){var dx=(i*173+t*(10+i%5*4))%W,dy=90+((i*97)%560)+Math.sin(t+i)*10;mmCirc(dx,dy,3,'rgba(255,255,255,.5)');}
    if(focus)for(i=0;i<14;i++){var fa=t*2.4+i*0.45;mmCirc(sx+Math.cos(fa)*170,headY+40+Math.sin(fa)*130,6,i%2?'#fde047':'#67e8f9');}
    if(won)for(i=0;i<70;i++){var px=(i*149)%W,py=((i*211)+t*(150+i%4*40))%920-20;
      mmX.save();mmX.translate(px,py);mmX.rotate(t*3+i);mmX.fillStyle=['#f472b6','#38bdf8','#fde047','#4ade80','#a78bfa'][i%5];mmX.fillRect(-9,-5,18,10);mmX.restore();}
    if(urgent&&phase==='work'){mmX.strokeStyle='rgba(220,38,38,'+(0.45+Math.sin(t*8)*0.3)+')';mmX.lineWidth=16;mmX.strokeRect(4,4,W-8,H-8);}
    if(melt){var vg=mmX.createRadialGradient(516,440,260,516,440,720);vg.addColorStop(0,'rgba(220,38,38,0)');vg.addColorStop(1,'rgba(153,27,27,.3)');mmX.fillStyle=vg;mmX.fillRect(0,0,W,H);}
    mmX.restore();
  }
  function mmLoop(){mmDraw((Date.now()-mmT0)/1000);requestAnimationFrame(mmLoop);}
  requestAnimationFrame(mmLoop);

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
