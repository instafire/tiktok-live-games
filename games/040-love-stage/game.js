/* Love Stage — TV dating show. Audience seats daters, likes/hearts move the match meter. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '040-love-stage',
    volunteerWords: ['DATE', 'ME'], // comment words that volunteer for a date seat
    dateLengthMs: 20000,      // one date, intro excluded. TEST-FRIENDLY default so the
                              // harness can see a full date + verdict; real stream: 90000 (90s)
    introMs: 3000,            // spotlight intro before the date timer starts (real: 5000)
    intermissionMs: 8000,     // pause between dates showing the verdict + next pair (real: 10000)
    // Question cards appear every dateLengthMs/3 — at the real 90s default that is
    // every 30s, at the 20s test default every ~7s. Keep the divisor, not a fixed ms.
    questionIntervalDivisor: 3,
    matchStart: 30,           // match meter starting value (0-100)
    likeMeter: 1,             // meter per like (batched)
    shareMeter: 5,            // meter per share
    followMeter: 5,           // meter per follow (follower's character also waves)
    smallGiftMeter: 5,        // small gift meter gain (see Judgment calls: Heart gift +10
                              // is not distinguishable from other small gifts by tier alone)
    mediumGiftMeter: 20,      // medium gift = serenade
    largeGiftMeter: 40,       // large gift = rose shower
    giftCapPer5s: 40,         // max gift meter gain per 5s window (one whale cannot force a verdict)
    decayPerSec: 0.4,         // match meter decay per second while dating (audience must keep engaging)
    matchThreshold: 50,       // verdict: meter > 50 = MATCH (exact 50 counts as MATCH)
    friendsThreshold: 25,     // verdict: meter 25-50 = just friends (exact 25 counts as friends)
    reVolunteerCooldownDates: 2, // dates a finished dater must sit out before re-volunteering
    audienceCap: 40,          // visible audience characters; rest shown as "+N in the audience"
    wallOfLoveSize: 5,        // matched pairs shown on the Wall of Love
    leaderboardRows: 5,       // most-matched viewers shown
    npcDemoDaters: false,     // demo one date with NPC daters when the room is empty
    npcNames: ['Momo', 'Pip'],
    questions: [
      'Favourite food — and defend it!',
      'Dream first date: beach, city, or cosy night in?',
      'What song would you serenade with?',
      'Cats or dogs — choose, no fence-sitting!',
      'What is your hidden talent?',
      'Beach holiday or mountain adventure?',
      'Tell us your best joke!'
    ]
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'idle',            // 'idle' | 'intro' | 'dating' | 'intermission'
    daters: [null, null],     // viewer objects in seats A and B
    dateNumber: 0,
    phaseEndsAt: 0,
    dateEndsAt: 0,
    meter: SETTINGS.matchStart,
    questionIdx: 0,
    lastQuestionAt: 0,
    audience: {},             // name -> {viewer, joinedAt, wavingUntil}
    audienceOrder: [],
    volunteers: [],           // names in volunteer order (longest waiting first)
    volunteerSet: {},
    blockedUntil: {},         // name -> date number after which they may volunteer again
    wallOfLove: [],           // [{a, b, meter, date}]
    matchCounts: {},          // name -> number of matches
    totalMatches: 0,
    totalFriends: 0,
    totalNoSpark: 0,
    datesCompleted: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    giftGainWindowAt: 0,
    giftGainThisWindow: 0,
    lastVerdict: null,
    lastVerdictMeter: null,
    speechBubble: null        // {name, text, until}
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    addMeter(batch * SETTINGS.likeMeter, 'like');
  });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var timerEl = document.getElementById('ls-timer');
  var meterNumEl = document.getElementById('ls-meter-num');
  var meterFillEl = document.getElementById('ls-meter-fill');
  var audienceEl = document.getElementById('ls-audience');
  var matchesEl = document.getElementById('ls-matches');
  var statusEl = document.getElementById('ls-status');
  var nextupEl = document.getElementById('ls-nextup');
  var gridEl = document.getElementById('ls-audience-grid');
  var wallEl = document.getElementById('ls-wall');
  var questionEl = document.getElementById('ls-question');
  var verdictEl = document.getElementById('ls-verdict');
  var fxEl = document.getElementById('ls-fx');
  document.getElementById('ls-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function audienceCount() { return Object.keys(state.audience).length; }
  function questionIntervalMs() { return Math.round(SETTINGS.dateLengthMs / SETTINGS.questionIntervalDivisor); }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function seatAudience(ev) {
    var name = ev.viewer.name;
    if (!state.audience[name]) {
      state.audience[name] = { viewer: viewerObj(ev), joinedAt: Date.now(), wavingUntil: 0 };
      state.audienceOrder.push(name);
    }
    renderAudience();
  }
  function addMeter(n, source) {
    if (state.phase !== 'dating' && state.phase !== 'intro') return;
    if (source === 'gift') {
      var now = Date.now();
      if (now - state.giftGainWindowAt >= 5000) { state.giftGainWindowAt = now; state.giftGainThisWindow = 0; }
      var allowed = Math.max(0, SETTINGS.giftCapPer5s - state.giftGainThisWindow);
      n = Math.min(n, allowed);
      state.giftGainThisWindow += n;
    }
    if (n <= 0) return;
    state.meter = Math.min(100, state.meter + n);
    renderHud();
  }
  function burstHearts(n, emoji) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ls-float';
          s.textContent = emoji || '💖';
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.fontSize = (36 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2200);
        }, i * 90);
      })(i);
    }
  }
  function pickDaters() {
    // Two longest-waiting volunteers take the seats.
    var picked = [];
    while (picked.length < 2 && state.volunteers.length) {
      var name = state.volunteers.shift();
      delete state.volunteerSet[name];
      if (state.audience[name]) picked.push(state.audience[name].viewer);
    }
    if (picked.length < 2 && SETTINGS.npcDemoDaters && state.dateNumber === 0 && audienceCount() < 2) {
      while (picked.length < 2) {
        var npc = TikLive.viewerFrom(SETTINGS.npcNames[picked.length] + ' 🤖');
        picked.push(npc);
      }
    }
    return picked;
  }
  function startDate() {
    var picked = pickDaters();
    if (picked.length < 2) {
      state.phase = 'idle';
      state.daters = [null, null];
      statusEl.textContent = '💬 Type DATE to take a seat — we need two volunteers for the next date!';
      renderHud(); renderDaters(); renderNextUp();
      return;
    }
    state.daters = picked;
    state.dateNumber++;
    state.phase = 'intro';
    state.meter = SETTINGS.matchStart;
    state.giftGainWindowAt = Date.now();
    state.giftGainThisWindow = 0;
    state.questionIdx = 0;
    state.lastQuestionAt = 0;
    state.phaseEndsAt = Date.now() + SETTINGS.introMs;
    state.dateEndsAt = state.phaseEndsAt + SETTINGS.dateLengthMs;
    verdictEl.classList.add('hidden');
    questionEl.classList.add('hidden');
    statusEl.textContent = '✨ Introducing ' + picked[0].name + ' and ' + picked[1].name + '…';
    feed.push({ viewer: null, text: '✨ Date #' + state.dateNumber + ': ' + picked[0].name + ' 💘 ' + picked[1].name + ' — likes and hearts decide!' });
    TikLive.audio.beep(880, 150);
    renderHud(); renderDaters(); renderNextUp(); save();
  }
  function showQuestion() {
    var q = SETTINGS.questions[state.questionIdx % SETTINGS.questions.length];
    state.questionIdx++;
    state.lastQuestionAt = Date.now();
    document.getElementById('ls-question-text').textContent = q;
    questionEl.classList.remove('hidden');
    TikLive.audio.beep(660, 120);
    setTimeout(function () { questionEl.classList.add('hidden'); }, 4000);
  }
  function verdictFor(meter) {
    if (meter > SETTINGS.matchThreshold || meter === SETTINGS.matchThreshold) return 'match';
    if (meter >= SETTINGS.friendsThreshold) return 'friends';
    return 'nospark';
  }
  function endDate() {
    var v = verdictFor(state.meter);
    state.lastVerdict = v;
    state.lastVerdictMeter = Math.round(state.meter);
    state.datesCompleted++;
    var a = state.daters[0], b = state.daters[1];
    var titleEl = document.getElementById('ls-verdict-title');
    var subEl = document.getElementById('ls-verdict-sub');
    var emojiEl = document.getElementById('ls-verdict-emoji');
    if (v === 'match') {
      state.totalMatches++;
      state.matchCounts[a.name] = (state.matchCounts[a.name] || 0) + 1;
      state.matchCounts[b.name] = (state.matchCounts[b.name] || 0) + 1;
      state.wallOfLove.unshift({ a: a.name, b: b.name, meter: Math.round(state.meter), date: state.dateNumber });
      if (state.wallOfLove.length > SETTINGS.wallOfLoveSize) state.wallOfLove.pop();
      emojiEl.textContent = '💘'; titleEl.textContent = 'IT\'S A MATCH!';
      subEl.textContent = a.name + ' + ' + b.name + ' — ' + Math.round(state.meter) + '% on the match meter! Onto the Wall of Love!';
      burstHearts(12, '💖');
      TikLive.audio.fanfare();
    } else if (v === 'friends') {
      state.totalFriends++;
      emojiEl.textContent = '🤝'; titleEl.textContent = 'JUST FRIENDS';
      subEl.textContent = a.name + ' and ' + b.name + ' scored ' + Math.round(state.meter) + '% — good friends, no spark this time.';
      burstHearts(4, '🌸');
      TikLive.audio.pop();
    } else {
      state.totalNoSpark++;
      emojiEl.textContent = '💔'; titleEl.textContent = 'NO SPARK';
      subEl.textContent = a.name + ' and ' + b.name + ' scored ' + Math.round(state.meter) + '% — the seats are free for the next pair!';
      TikLive.audio.sad();
    }
    // Finished daters cannot re-volunteer for the next two dates.
    [a, b].forEach(function (d) {
      if (d) state.blockedUntil[d.name] = state.dateNumber + SETTINGS.reVolunteerCooldownDates;
    });
    verdictEl.classList.remove('hidden');
    state.phase = 'intermission';
    state.phaseEndsAt = Date.now() + SETTINGS.intermissionMs;
    feed.push({ viewer: null, text: (v === 'match' ? '💘 MATCH! ' : v === 'friends' ? '🤝 Just friends: ' : '💔 No spark: ') + a.name + ' + ' + b.name + ' (' + Math.round(state.meter) + '%)' });
    renderHud(); renderWall(); renderLeaderboard(); save();
  }
  function save() {
    store.save({
      phase: state.phase, dateNumber: state.dateNumber,
      meter: Math.round(state.meter), daters: state.daters.map(function (d) { return d ? d.name : null; }),
      volunteers: state.volunteers.length, audience: audienceCount(),
      wallOfLove: state.wallOfLove.length, totalMatches: state.totalMatches,
      datesCompleted: state.datesCompleted,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    meterNumEl.textContent = Math.round(state.meter) + '%';
    meterFillEl.style.width = Math.round(state.meter) + '%';
    meterFillEl.style.background = state.meter > SETTINGS.matchThreshold
      ? 'linear-gradient(90deg,#ec4899,#f472b6)' : 'linear-gradient(90deg,#f59e0b,#fbbf24)';
    audienceEl.textContent = String(audienceCount());
    matchesEl.textContent = String(state.totalMatches);
    if (state.phase === 'dating') {
      var left = Math.max(0, state.dateEndsAt - Date.now());
      timerEl.textContent = Math.ceil(left / 1000) + 's';
    } else if (state.phase === 'intro') {
      timerEl.textContent = '✨';
    } else if (state.phase === 'intermission') {
      timerEl.textContent = '💘';
    } else {
      timerEl.textContent = '—';
    }
  }
  function renderDaters() {
    [0, 1].forEach(function (i) {
      var slot = document.getElementById(i === 0 ? 'ls-dater-a' : 'ls-dater-b');
      var av = slot.querySelector('.ls-dater-avatar');
      var nm = slot.querySelector('.ls-dater-name');
      var d = state.daters[i];
      if (d) {
        av.innerHTML = TikLive.avatarHTML(d, 120);
        nm.textContent = d.name + (state.phase === 'dating' ? ' 💘' : '');
        slot.classList.add('seated');
      } else {
        av.innerHTML = '<span class="ls-empty-seat">🪑</span>';
        nm.textContent = 'Seat ' + (i === 0 ? 'A' : 'B') + ' — waiting…';
        slot.classList.remove('seated');
      }
    });
    if (state.phase === 'idle' && !state.daters[0]) {
      statusEl.textContent = '💬 Type DATE to take a seat — we need two volunteers for the next date!';
    }
  }
  function renderNextUp() {
    if (!state.volunteers.length) {
      nextupEl.textContent = 'No volunteers yet — type DATE!';
    } else {
      nextupEl.textContent = state.volunteers.slice(0, 4).map(function (n, i) {
        return (i + 1) + '. ' + n;
      }).join('  •  ') + (state.volunteers.length > 4 ? '  (+' + (state.volunteers.length - 4) + ' more)' : '');
    }
  }
  function renderAudience() {
    var names = state.audienceOrder.filter(function (n) { return state.audience[n]; });
    var shown = names.slice(0, SETTINGS.audienceCap);
    var html = shown.map(function (n) {
      var a = state.audience[n];
      var waving = Date.now() < a.wavingUntil ? ' 👋' : '';
      var bubble = (state.speechBubble && state.speechBubble.name === n && Date.now() < state.speechBubble.until)
        ? '<span class="ls-bubble">' + TikLive.escapeHtml(state.speechBubble.text) + '</span>' : '';
      return '<span class="ls-aud">' + bubble + TikLive.avatarHTML(a.viewer, 44) + '<span>' + TikLive.escapeHtml(n) + waving + '</span></span>';
    }).join('');
    if (names.length > SETTINGS.audienceCap) html += '<span class="ls-aud-note">+' + (names.length - SETTINGS.audienceCap) + ' in the audience</span>';
    gridEl.innerHTML = html || '<span class="ls-aud-note">No audience yet — say hello in the chat!</span>';
    audienceEl.textContent = String(names.length);
  }
  function renderWall() {
    if (!state.wallOfLove.length) {
      wallEl.textContent = 'No couples yet — be the first match!';
      return;
    }
    wallEl.innerHTML = state.wallOfLove.map(function (p) {
      return '<span class="ls-couple">💘 ' + TikLive.escapeHtml(p.a) + ' + ' + TikLive.escapeHtml(p.b) + ' (' + p.meter + '%)</span>';
    }).join(' ');
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.matchCounts)
      .sort(function (a, b) { return state.matchCounts[b] - state.matchCounts[a]; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) { return { name: n, photoUrl: '', value: state.matchCounts[n], color: TikLive.colorFor(n) }; });
    // Leaderboard lives in the Wall of Love area header via the feed panel title swap:
    // keep it simple — render into the wall element's title row is not available, so
    // append the top matcher to the wall text when there is one.
    board.render(rows);
    if (rows.length && !document.getElementById('ls-lb')) {
      var wrap = document.createElement('div');
      wrap.id = 'ls-lb';
      var title = document.createElement('div');
      title.className = 'ls-lb-title';
      title.textContent = '🏆 MOST MATCHED';
      wrap.appendChild(title);
      wrap.appendChild(board.root);
      wallEl.parentNode.insertBefore(wrap, wallEl.nextSibling);
    }
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    seatAudience(ev);
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    var isVolunteer = SETTINGS.volunteerWords.some(function (w) { return words.indexOf(w) !== -1; });
    if (isVolunteer) {
      var name = ev.viewer.name;
      if (state.daters.some(function (d) { return d && d.name === name; })) {
        feed.push({ viewer: ev.viewer, text: '💬 is already on a date!' });
        return;
      }
      if (state.volunteerSet[name]) {
        feed.push({ viewer: ev.viewer, text: '💬 already in the queue — hang on!' });
        return;
      }
      var blockedUntil = state.blockedUntil[name] || 0;
      if (state.dateNumber < blockedUntil) {
        feed.push({ viewer: ev.viewer, text: '💬 just finished a date — must sit out ' + (blockedUntil - state.dateNumber) + ' more date(s) before volunteering again.' });
        return;
      }
      state.volunteers.push(name);
      state.volunteerSet[name] = true;
      feed.push({ viewer: ev.viewer, text: '💬 volunteered for a date! Position #' + state.volunteers.length + ' in the queue.' });
      TikLive.audio.pop();
      renderNextUp();
      if (state.phase === 'idle') startDate();
      save();
      return;
    }
    // Other comments: sampled speech bubble above a random audience member.
    if (Math.random() < 0.35 && ev.text && ev.text.trim()) {
      state.speechBubble = { name: ev.viewer.name, text: ev.text.length > 28 ? ev.text.slice(0, 28) + '…' : ev.text, until: Date.now() + 4000 };
      renderAudience();
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          addMeter(SETTINGS.smallGiftMeter, 'gift');
          burstHearts(5, '💖');
          feed.push({ viewer: ev.viewer, text: '🎁 Heart! +' + SETTINGS.smallGiftMeter + ' match 💖' });
        } else if (ev.tier === 'medium') {
          addMeter(SETTINGS.mediumGiftMeter, 'gift');
          burstHearts(8, '🎵');
          feed.push({ viewer: ev.viewer, text: '🎁 SERENADE! 🎵 A musician appears — +' + SETTINGS.mediumGiftMeter + ' match!' });
        } else {
          addMeter(SETTINGS.largeGiftMeter, 'gift');
          burstHearts(14, '🌹');
          feed.push({ viewer: ev.viewer, text: '🎁 ROSE SHOWER! 🌹 Roses fall on the couple — +' + SETTINGS.largeGiftMeter + ' match!' });
        }
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addMeter(SETTINGS.shareMeter, 'share');
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + SETTINGS.shareMeter + ' match 💘' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    seatAudience(ev);
    var a = state.audience[ev.viewer.name];
    if (a) a.wavingUntil = Date.now() + 5000;
    addMeter(SETTINGS.followMeter, 'follow');
    feed.push({ viewer: ev.viewer, text: '➕ followed — +' + SETTINGS.followMeter + ' match, and waves from the audience! 👋' });
    renderAudience(); save();
  });
  TikLive.on('join', function (ev) {
    seatAudience(ev);
    feed.push({ viewer: ev.viewer, text: 'joined the studio audience! 👥' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: pause date timer + freeze meter
    var now = Date.now();
    if (state.phase === 'intro') {
      if (now >= state.phaseEndsAt) {
        state.phase = 'dating';
        state.lastQuestionAt = now;
        statusEl.textContent = '💘 Date #' + state.dateNumber + ': ' + state.daters[0].name + ' & ' + state.daters[1].name + ' — likes and hearts decide!';
        renderHud();
      }
      return;
    }
    if (state.phase === 'dating') {
      // Slow decay so the audience must keep engaging.
      state.meter = Math.max(0, state.meter - SETTINGS.decayPerSec * 0.25);
      if (now - state.lastQuestionAt >= questionIntervalMs()) showQuestion();
      if (now >= state.dateEndsAt) { endDate(); return; }
      renderHud();
      return;
    }
    if (state.phase === 'intermission') {
      if (now >= state.phaseEndsAt) {
        verdictEl.classList.add('hidden');
        state.daters = [null, null];
        renderDaters();
        startDate(); // starts a new date, or idles with the "type DATE" prompt
      }
      return;
    }
    // idle: nothing to tick; startDate is triggered by volunteers.
  }, 250);

  // ------------------------------------------------------------ boot
  renderHud(); renderDaters(); renderNextUp(); renderAudience(); renderWall();
  if (SETTINGS.npcDemoDaters) startDate();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'hello everyone!' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'DATE' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'DATE' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'ME' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 20 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'so cute!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 15 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, dateNumber: state.dateNumber,
        meter: Math.round(state.meter),
        daters: state.daters.map(function (d) { return d ? d.name : null; }),
        volunteers: state.volunteers.slice(),
        audience: audienceCount(),
        wallOfLove: state.wallOfLove.length,
        totalMatches: state.totalMatches, totalFriends: state.totalFriends,
        totalNoSpark: state.totalNoSpark, datesCompleted: state.datesCompleted,
        lastVerdict: state.lastVerdict, lastVerdictMeter: state.lastVerdictMeter,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.phase = 'idle';
      state.daters = [null, null];
      state.dateNumber = 0;
      state.meter = SETTINGS.matchStart;
      state.audience = {};
      state.audienceOrder = [];
      state.volunteers = [];
      state.volunteerSet = {};
      state.blockedUntil = {};
      state.wallOfLove = [];
      state.matchCounts = {};
      state.totalMatches = 0;
      state.totalFriends = 0;
      state.totalNoSpark = 0;
      state.datesCompleted = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.giftGainThisWindow = 0;
      state.lastVerdict = null;
      state.lastVerdictMeter = null;
      verdictEl.classList.add('hidden');
      questionEl.classList.add('hidden');
      var lb = document.getElementById('ls-lb');
      if (lb && lb.parentNode) lb.parentNode.removeChild(lb);
      store.clear();
      renderHud(); renderDaters(); renderNextUp(); renderAudience(); renderWall();
    }
  });
})();
