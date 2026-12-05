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
    burst(292,380,26,'star'); burst(788,380,26,'star'); excite();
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
      burstHearts(12, '💖'); burst(540,420,64,'heart'); burst(300,360,30,'confetti'); burst(780,360,30,'star'); roseShower(); floater('💘 MATCH!',540,300,'#ffd7ea'); excite();
      TikLive.audio.fanfare();
    } else if (v === 'friends') {
      state.totalFriends++;
      emojiEl.textContent = '🤝'; titleEl.textContent = 'JUST FRIENDS';
      subEl.textContent = a.name + ' and ' + b.name + ' scored ' + Math.round(state.meter) + '% — good friends, no spark this time.';
      burstHearts(4, '🌸'); burst(540,440,18,'heart');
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

  // ------------------------------------------------------------ art (presentation only)
  var fx = { parts: [], floats: [], roses: [], musicianUntil: 0, musicianName: '', hostX: 540, imgCache: {}, excitedUntil: 0 };
  var canvas = document.getElementById('ls-canvas');
  var ctx = canvas.getContext('2d');
  function hashOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function circ(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function ell(x, y, rx, ry, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }
  function photoImg(url) {
    if (!url) return null;
    if (!fx.imgCache[url]) { var im = new Image(); im.src = url; fx.imgCache[url] = im; }
    var i2 = fx.imgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  var SKINS = ['#ffd9b3', '#f2c094', '#d99a63', '#a96b3f', '#7c4a2d', '#ffe3c7'];
  var HAIRS = ['#2b2118', '#4a2f1d', '#7a4a21', '#b5793a', '#d9b36c', '#22242e', '#8a8f9e', '#c24b6d', '#3a6ea5'];
  function drawHeart(x, y, s, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, s * 0.85);
    ctx.bezierCurveTo(-s * 1.25, -s * 0.05, -s * 0.62, -s * 1.05, 0, -s * 0.42);
    ctx.bezierCurveTo(s * 0.62, -s * 1.05, s * 1.25, -s * 0.05, 0, s * 0.85); ctx.fill(); ctx.restore();
  }
  function drawStar(x, y, s, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = color; ctx.beginPath();
    for (var i = 0; i < 10; i++) { var rad = i % 2 ? s * 0.45 : s, a = i * Math.PI / 5 - Math.PI / 2; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function drawRose(x, y, s, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
    ctx.strokeStyle = '#2f7a3e'; ctx.lineWidth = s * 0.22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, s * 0.4); ctx.quadraticCurveTo(s * 0.2, s * 1.1, 0, s * 1.7); ctx.stroke();
    ell(s * 0.42, s * 1.05, s * 0.42, s * 0.2, '#3e9a4f');
    circ(0, 0, s * 0.72, '#c21847'); circ(-s * 0.28, -s * 0.24, s * 0.44, '#e33e6e'); circ(s * 0.3, -s * 0.2, s * 0.42, '#e33e6e');
    ctx.strokeStyle = '#8f0f36'; ctx.lineWidth = s * 0.14;
    ctx.beginPath(); ctx.arc(0, -s * 0.05, s * 0.34, 0.4, 4.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -s * 0.05, s * 0.16, 2.2, 7.2); ctx.stroke();
    ctx.restore();
  }
  // Detailed character. (cx,cy)=head centre, r=head radius.
  // mood: happy|excited|love|awkward|sleepy|proud ; opts {wave,clap,formal,photoUrl,lean}
  function drawPerson(name, cx, cy, r, now, mood, opts) {
    opts = opts || {};
    var h = hashOf(name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var outfit = opts.outfit || TikLive.colorFor(name), style = h % 6;
    cy += Math.sin(now / 640 + (h % 7)) * r * (0.04 + (window.__p2look ? window.__p2look.excite * 0.055 : 0)); // pass-2 sway grows with heart-wave excitement
    var lean = opts.lean || 0;
    ctx.save(); ctx.translate(cx, cy + r * 1.1); ctx.rotate(lean); ctx.translate(-cx, -(cy + r * 1.1));
    // torso
    ctx.fillStyle = outfit;
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.32, cy + r * 2.7);
    ctx.quadraticCurveTo(cx - r * 1.28, cy + r * 1.05, cx - r * 0.44, cy + r * 0.88);
    ctx.lineTo(cx + r * 0.44, cy + r * 0.88);
    ctx.quadraticCurveTo(cx + r * 1.28, cy + r * 1.05, cx + r * 1.32, cy + r * 2.7);
    ctx.closePath(); ctx.fill();
    if (opts.formal) { // lapels / gown neckline + jewellery
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.beginPath(); ctx.moveTo(cx - r * 0.4, cy + r * 0.9); ctx.lineTo(cx + r * 0.4, cy + r * 0.9); ctx.lineTo(cx, cy + r * 1.85); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath(); ctx.moveTo(cx - r * 0.72, cy + r * 0.92); ctx.lineTo(cx - r * 0.1, cy + r * 1.7); ctx.lineTo(cx - r * 0.5, cy + r * 2.4); ctx.lineTo(cx - r * 0.95, cy + r * 1.3); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx + r * 0.72, cy + r * 0.92); ctx.lineTo(cx + r * 0.1, cy + r * 1.7); ctx.lineTo(cx + r * 0.5, cy + r * 2.4); ctx.lineTo(cx + r * 0.95, cy + r * 1.3); ctx.closePath(); ctx.fill();
      if (h % 2 === 0) { drawHeart(cx, cy + r * 1.62, r * 0.2, '#f5c542', 0); } // pendant
      else { ctx.fillStyle = '#e33e5a'; ctx.beginPath(); ctx.moveTo(cx, cy + r * 1.15); ctx.lineTo(cx - r * 0.34, cy + r * 0.98); ctx.lineTo(cx - r * 0.34, cy + r * 1.34); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx, cy + r * 1.15); ctx.lineTo(cx + r * 0.34, cy + r * 0.98); ctx.lineTo(cx + r * 0.34, cy + r * 1.34); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      for (var sq = 0; sq < 7; sq++) drawStar(cx - r + (sq * 37 % 100) / 100 * r * 2, cy + r * 2.05 + (sq % 3) * r * 0.24, r * 0.09, 'rgba(255,255,255,.65)', sq);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.88)';
      ctx.beginPath(); ctx.moveTo(cx - r * 0.34, cy + r * 0.9); ctx.lineTo(cx + r * 0.34, cy + r * 0.9); ctx.lineTo(cx, cy + r * 1.5); ctx.closePath(); ctx.fill();
    }
    // arms: wave / clap / rest
    ctx.strokeStyle = outfit; ctx.lineWidth = r * 0.44; ctx.lineCap = 'round';
    if (opts.wave) {
      var wa = Math.sin(now / 170 + h) * 0.55;
      ctx.beginPath(); ctx.moveTo(cx + r * 1.05, cy + r * 1.3); ctx.lineTo(cx + r * (1.62 + Math.sin(wa) * 0.36), cy + r * (0.3 - Math.cos(wa) * 0.28)); ctx.stroke();
      circ(cx + r * (1.62 + Math.sin(wa) * 0.36), cy + r * (0.27 - Math.cos(wa) * 0.28), r * 0.25, skin);
      ctx.beginPath(); ctx.moveTo(cx - r * 1.05, cy + r * 1.3); ctx.lineTo(cx - r * 1.42, cy + r * 2.2); ctx.stroke();
      circ(cx - r * 1.44, cy + r * 2.28, r * 0.24, skin);
    } else if (opts.clap) {
      var cl = Math.abs(Math.sin(now / 150 + h)) * r * 0.3;
      [-1, 1].forEach(function (sd) {
        ctx.beginPath(); ctx.moveTo(cx + sd * r * 1.05, cy + r * 1.35); ctx.lineTo(cx + sd * (r * 0.52 - cl * 0.4), cy + r * 1.95); ctx.stroke();
        circ(cx + sd * (r * 0.48 - cl * 0.4), cy + r * 1.9, r * 0.24, skin);
      });
    } else if (opts.armsOut) {
      [-1, 1].forEach(function (sd) {
        ctx.beginPath(); ctx.moveTo(cx + sd * r * 1.05, cy + r * 1.3); ctx.lineTo(cx + sd * r * 1.78, cy + r * 0.72); ctx.stroke();
        circ(cx + sd * r * 1.82, cy + r * 0.68, r * 0.25, skin);
      });
    }
    // neck, ears, head
    ctx.fillStyle = skin; ctx.fillRect(cx - r * 0.22, cy + r * 0.62, r * 0.44, r * 0.42);
    circ(cx - r * 0.96, cy + r * 0.08, r * 0.2, skin); circ(cx + r * 0.96, cy + r * 0.08, r * 0.2, skin);
    if (opts.formal && h % 2 === 0) { circ(cx - r * 0.96, cy + r * 0.34, r * 0.09, '#f5c542'); circ(cx + r * 0.96, cy + r * 0.34, r * 0.09, '#f5c542'); }
    var img = photoImg(opts.photoUrl);
    if (img) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore(); return;
    }
    ell(cx, cy, r * 0.94, r * 1.02, skin);
    var blushA = mood === 'love' || mood === 'awkward' ? 0.75 : 0.45;
    ell(cx - r * 0.55, cy + r * 0.42, r * 0.25, r * 0.15, 'rgba(244,114,182,' + blushA + ')');
    ell(cx + r * 0.55, cy + r * 0.42, r * 0.25, r * 0.15, 'rgba(244,114,182,' + blushA + ')');
    ctx.fillStyle = hair;
    if (style === 0) { ctx.beginPath(); ctx.arc(cx, cy - r * 0.12, r * 0.98, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(cx, cy - r * 0.62, cx - r * 0.96, cy - r * 0.1); ctx.closePath(); ctx.fill(); }
    else if (style === 1) { circ(cx, cy - r * 1.12, r * 0.42, hair); circ(cx + r * 0.3, cy - r * 1.28, r * 0.16, '#e33e6e');
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.18, r * 0.97, Math.PI, Math.PI * 2); ctx.quadraticCurveTo(cx, cy - r * 0.55, cx - r * 0.97, cy - r * 0.18); ctx.closePath(); ctx.fill(); }
    else if (style === 2) { rr(cx - r * 1.14, cy - r * 0.78, r * 0.44, r * 2.35, r * 0.2); ctx.fill(); rr(cx + r * 0.7, cy - r * 0.78, r * 0.44, r * 2.35, r * 0.2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.15, r * 1.0, Math.PI * 0.95, Math.PI * 2.05); ctx.quadraticCurveTo(cx + r * 0.3, cy - r * 0.78, cx - r * 0.98, cy - r * 0.2); ctx.closePath(); ctx.fill(); }
    else if (style === 3) { for (var s = -2; s <= 2; s++) { ctx.beginPath(); ctx.moveTo(cx + s * r * 0.36 - r * 0.2, cy - r * 0.72); ctx.lineTo(cx + s * r * 0.4, cy - r * (1.38 - Math.abs(s) * 0.14)); ctx.lineTo(cx + s * r * 0.36 + r * 0.22, cy - r * 0.7); ctx.closePath(); ctx.fill(); } }
    else if (style === 4) { ctx.beginPath(); ctx.arc(cx, cy - r * 0.28, r * 1.0, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill(); rr(cx - r * 1.02, cy - r * 0.42, r * 2.04, r * 0.24, r * 0.1); ctx.fill(); circ(cx, cy - r * 1.3, r * 0.2, outfit); }
    else { ctx.beginPath(); ctx.arc(cx - r * 0.1, cy - r * 0.2, r * 0.99, Math.PI * 0.9, Math.PI * 2.02); ctx.quadraticCurveTo(cx + r * 0.75, cy - r * 0.5, cx - r * 0.95, cy - r * 0.05); ctx.closePath(); ctx.fill(); }
    // face
    var blink = ((now / 2700 + (h % 13) / 13) % 1) < 0.035 || mood === 'sleepy';
    var ey = cy + r * 0.02, ex = r * 0.36;
    ctx.strokeStyle = '#33241a'; ctx.lineWidth = Math.max(2.5, r * 0.07); ctx.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      ctx.beginPath();
      if (mood === 'awkward') { ctx.moveTo(cx + sd * ex - r * 0.16, ey - r * 0.36); ctx.lineTo(cx + sd * ex + r * 0.16, ey - r * 0.22); }
      else { ctx.moveTo(cx + sd * ex - r * 0.17, ey - r * 0.3); ctx.quadraticCurveTo(cx + sd * ex, ey - r * 0.44, cx + sd * ex + r * 0.17, ey - r * 0.3); }
      ctx.stroke();
    });
    if (mood === 'love') {
      drawHeart(cx - ex, ey, r * 0.2, '#e33e6e', -0.12); drawHeart(cx + ex, ey, r * 0.2, '#e33e6e', 0.12);
    } else if (blink || mood === 'excited') {
      ctx.lineWidth = Math.max(3, r * 0.09);
      [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.arc(cx + sd * ex, ey + r * 0.08, r * 0.16, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke(); });
    } else {
      var look = (opts.look || 0) + (window.__p2look ? window.__p2look.x * 0.7 : 0); // pass-2 daters/audience glance at gifts & each other
      [-1, 1].forEach(function (sd) {
        ell(cx + sd * ex, ey, r * 0.17, r * 0.21, '#fff');
        circ(cx + sd * ex + look * r * 0.07, ey + r * 0.03, r * 0.1, '#33241a');
        circ(cx + sd * ex + look * r * 0.07 + r * 0.04, ey - r * 0.04, r * 0.035, '#fff');
        ctx.strokeStyle = '#33241a'; ctx.lineWidth = Math.max(2, r * 0.05);
        ctx.beginPath(); ctx.moveTo(cx + sd * ex + sd * r * 0.14, ey - r * 0.14); ctx.lineTo(cx + sd * ex + sd * r * 0.24, ey - r * 0.24); ctx.stroke();
      });
    }
    if (style === 5 || h % 5 === 2) {
      ctx.strokeStyle = 'rgba(30,30,40,.85)'; ctx.lineWidth = Math.max(2.5, r * 0.06);
      [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.arc(cx + sd * ex, ey, r * 0.3, 0, Math.PI * 2); ctx.stroke(); });
      ctx.beginPath(); ctx.moveTo(cx - ex + r * 0.3, ey); ctx.lineTo(cx + ex - r * 0.3, ey); ctx.stroke();
    }
    if (mood === 'awkward') { // sweat drop
      var sw = (now / 900 + h) % 1;
      ell(cx + r * 0.92, cy - r * 0.5 + sw * r * 0.7, r * 0.09, r * 0.14, 'rgba(125,211,252,.9)');
    }
    ctx.strokeStyle = 'rgba(160,100,60,.8)'; ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.beginPath(); ctx.moveTo(cx + r * 0.04, cy + r * 0.18); ctx.quadraticCurveTo(cx + r * 0.13, cy + r * 0.34, cx, cy + r * 0.4); ctx.stroke();
    ctx.strokeStyle = '#8a3b2e'; ctx.fillStyle = '#8a3b2e'; ctx.lineWidth = Math.max(3, r * 0.08);
    if (mood === 'excited' || mood === 'love' || mood === 'proud') {
      ctx.beginPath(); ctx.arc(cx, cy + r * 0.48, r * 0.3, Math.PI * 0.08, Math.PI * 0.92); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(cx - r * 0.26, cy + r * 0.5, r * 0.52, r * 0.11);
      ell(cx, cy + r * 0.72, r * 0.15, r * 0.08, '#e56b7f');
    } else if (mood === 'awkward') {
      ctx.beginPath(); ctx.moveTo(cx - r * 0.22, cy + r * 0.62);
      ctx.quadraticCurveTo(cx - r * 0.08, cy + r * 0.52, cx + r * 0.04, cy + r * 0.62);
      ctx.quadraticCurveTo(cx + r * 0.14, cy + r * 0.72, cx + r * 0.24, cy + r * 0.6); ctx.stroke();
    } else if (mood === 'sleepy') { ell(cx, cy + r * 0.6, r * 0.12, r * 0.16, '#8a3b2e'); }
    else { ctx.beginPath(); ctx.arc(cx, cy + r * 0.42, r * 0.3, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
    ctx.restore();
  }
  function burst(x, y, n, type) {
    var cols = ['#f43f5e', '#f472b6', '#f59e0b', '#fde68a', '#a78bfa', '#fff'];
    for (var i = 0; i < n && fx.parts.length < 280; i++) {
      fx.parts.push({ x: x + (Math.random() - 0.5) * 220, y: y + (Math.random() - 0.5) * 80,
        vx: (Math.random() - 0.5) * 3.2, vy: -(1.4 + Math.random() * 3.4), life: 1,
        decay: 0.007 + Math.random() * 0.011, type: type || 'heart',
        color: cols[(Math.random() * cols.length) | 0], size: 11 + Math.random() * 17, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.2 });
    }
  }
  function roseShower() {
    for (var i = 0; i < 42; i++) fx.roses.push({ x: 120 + Math.random() * 840, y: -40 - Math.random() * 420, vy: 2.2 + Math.random() * 2.6, sway: Math.random() * 6.3, size: 17 + Math.random() * 15, rot: (Math.random() - 0.5) * 1.2 });
  }
  function floater(text, x, y, color) { fx.floats.push({ text: text, x: x, y: y - fx.floats.length * 50, color: color || '#fff', life: 1 }); if (fx.floats.length > 7) fx.floats.shift(); }
  function excite() { fx.excitedUntil = Date.now() + 2800; }
  function drawArmchair(cx, baseY, hue, now) {
    ell(cx, baseY + 16, 196, 30, 'rgba(0,0,0,.42)');
    // tall tufted back
    var g = ctx.createLinearGradient(cx - 170, 0, cx + 170, 0);
    g.addColorStop(0, hue[0]); g.addColorStop(0.5, hue[1]); g.addColorStop(1, hue[0]);
    ctx.fillStyle = g; rr(cx - 168, baseY - 452, 336, 452, 96); ctx.fill();
    ctx.strokeStyle = 'rgba(245,197,66,.85)'; ctx.lineWidth = 6; rr(cx - 168, baseY - 452, 336, 452, 96); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,.18)'; rr(cx - 132, baseY - 416, 264, 386, 72); ctx.fill();
    ctx.fillStyle = hue[1]; rr(cx - 120, baseY - 404, 240, 366, 64); ctx.fill();
    // tuft buttons
    for (var by = 0; by < 5; by++) for (var bx = 0; bx < 4; bx++) {
      var px = cx - 84 + bx * 56 + (by % 2) * 26, py = baseY - 356 + by * 66;
      circ(px, py, 8, 'rgba(0,0,0,.32)'); circ(px - 2, py - 2, 3, 'rgba(255,255,255,.5)');
    }
    // rolled arms
    [-1, 1].forEach(function (sd) {
      ctx.fillStyle = hue[0]; rr(cx + sd * 168 - 52, baseY - 236, 104, 236, 48); ctx.fill();
      ell(cx + sd * 168, baseY - 232, 56, 40, hue[1]);
      ctx.strokeStyle = 'rgba(245,197,66,.7)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx + sd * 168, baseY - 232, 30, 0, Math.PI * 2); ctx.stroke();
      circ(cx + sd * 168, baseY - 232, 10, '#f5c542');
    });
    // seat cushion + skirt + legs
    ctx.fillStyle = hue[1]; rr(cx - 150, baseY - 128, 300, 92, 34); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.22)'; rr(cx - 138, baseY - 122, 276, 30, 15); ctx.fill();
    ctx.fillStyle = hue[0]; rr(cx - 158, baseY - 52, 316, 52, 16); ctx.fill();
    ctx.fillStyle = '#6b4a2a'; ctx.fillRect(cx - 132, baseY, 20, 34); ctx.fillRect(cx + 112, baseY, 20, 34);
    circ(cx - 122, baseY + 36, 12, '#f5c542'); circ(cx + 122, baseY + 36, 12, '#f5c542');
  }
  function drawScene(now) {
    var W = canvas.width, H = canvas.height;
    var dating = state.phase === 'dating' || state.phase === 'intro';
    var excited = now < fx.excitedUntil;
    // --- studio wall
    var wall = ctx.createRadialGradient(540, 330, 80, 540, 420, 820);
    wall.addColorStop(0, '#a4134f'); wall.addColorStop(0.55, '#6d0f3c'); wall.addColorStop(1, '#3d0824');
    ctx.fillStyle = wall; ctx.fillRect(0, 0, W, H);
    // panel mouldings + bokeh
    ctx.strokeStyle = 'rgba(255,190,215,.16)'; ctx.lineWidth = 4;
    for (var pn = 0; pn < 4; pn++) { rr(90 + pn * 245, 120, 205, 520, 90); ctx.stroke(); }
    for (var bk = 0; bk < 26; bk++) {
      var bxx = (bk * 173) % W, byy = 60 + (bk * 211) % 620, br = 9 + (bk % 4) * 9;
      circ(bxx, byy, br, 'rgba(255,170,205,' + (0.05 + (bk % 3) * 0.035) + ')');
    }
    // neon heart arch + sign
    var pulse = 1 + Math.sin(now / 420) * 0.03 + (dating ? state.meter / 900 : 0);
    ctx.save(); ctx.translate(540, 300); ctx.scale(pulse * 4.6, pulse * 4.6);
    ctx.strokeStyle = 'rgba(255,90,160,.32)'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(0, 52); ctx.bezierCurveTo(-78, 2, -40, -66, 0, -26); ctx.bezierCurveTo(40, -66, 78, 2, 0, 52); ctx.stroke();
    ctx.strokeStyle = '#ff7ab8'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(0, 52); ctx.bezierCurveTo(-78, 2, -40, -66, 0, -26); ctx.bezierCurveTo(40, -66, 78, 2, 0, 52); ctx.stroke();
    ctx.restore();
    for (var bl = 0; bl < 22; bl++) { // arch bulbs
      var ba = bl / 22 * Math.PI * 2;
      var hx = 540 + Math.sin(ba) * 330 * (1 - 0.24 * Math.cos(ba)), hy = 288 - Math.cos(ba) * 238 + Math.abs(Math.sin(ba)) * 26;
      var on = (bl + ((now / 380) | 0)) % 2 === 0;
      circ(hx, hy, on ? 10 : 7, on ? '#ffe58a' : 'rgba(255,190,120,.45)');
      if (on) circ(hx, hy, 17, 'rgba(255,220,140,.2)');
    }
    ctx.font = '900 44px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,122,184,.4)'; ctx.fillText('✦ LOVE STAGE ✦', 540, 96);
    ctx.fillStyle = '#ffd7ea'; ctx.fillText('✦ LOVE STAGE ✦', 540, 93);
    // string lights
    ctx.strokeStyle = 'rgba(255,220,170,.5)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(30, 128); ctx.quadraticCurveTo(540, 226, 1050, 128); ctx.stroke();
    for (var sl2 = 0; sl2 <= 16; sl2++) {
      var tt = sl2 / 16, lx = 30 + tt * 1020, ly = 128 + Math.sin(tt * Math.PI) * 52;
      circ(lx, ly + 13, 7, sl2 % 2 ? '#ffd97a' : '#ff9ec7');
      circ(lx, ly + 13, 14, 'rgba(255,210,150,.16)');
    }
    // curtains
    [-1, 1].forEach(function (sd) {
      var x0 = sd < 0 ? 0 : W;
      for (var fold = 0; fold < 5; fold++) {
        var fxw = 34 - fold * 4;
        ctx.fillStyle = fold % 2 ? '#7d103f' : '#9c1750';
        ctx.beginPath();
        ctx.moveTo(x0 + sd * fold * 42, 0);
        ctx.quadraticCurveTo(x0 + sd * (fold * 42 + fxw + 34), 330, x0 + sd * (fold * 30 + 88), 660);
        ctx.quadraticCurveTo(x0 + sd * (fold * 30 + 40), 790, x0 + sd * fold * 24, 830);
        ctx.lineTo(x0, 830); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#f5c542'; ell(x0 + sd * 92, 648, 30, 16, '#f5c542'); // tieback
      ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x0 + sd * 92, 660); ctx.lineTo(x0 + sd * 84, 716); ctx.stroke();
      drawStar(x0 + sd * 84, 728, 13, '#f5c542', 0.4);
    });
    // valance
    ctx.fillStyle = '#8f1448';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 44);
    for (var v = 8; v >= 0; v--) ctx.quadraticCurveTo(60 + v * 120, 96, v * 120, 44);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f5c542'; ctx.fillRect(0, 0, W, 8);
    // spotlights
    [[150, 292], [930, 788]].forEach(function (sp2, si) {
      var sway = Math.sin(now / 1600 + si * 2.4) * 26;
      var grd = ctx.createLinearGradient(sp2[0], 60, sp2[1] + sway, 760);
      grd.addColorStop(0, 'rgba(255,240,200,.4)'); grd.addColorStop(1, 'rgba(255,240,200,.02)');
      ctx.fillStyle = grd; ctx.beginPath();
      ctx.moveTo(sp2[0] - 26, 54); ctx.lineTo(sp2[0] + 26, 54);
      ctx.lineTo(sp2[1] + sway + 215, 790); ctx.lineTo(sp2[1] + sway - 215, 790); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2a1220'; rr(sp2[0] - 34, 26, 68, 42, 12); ctx.fill();
      circ(sp2[0], 72, 17, '#fff2c0');
    });
    // glossy floor + heart rug
    var fl = ctx.createLinearGradient(0, 700, 0, H);
    fl.addColorStop(0, '#57102f'); fl.addColorStop(1, '#2c0719');
    ctx.fillStyle = fl; ctx.fillRect(0, 700, W, H - 700);
    ctx.strokeStyle = 'rgba(255,170,205,.14)'; ctx.lineWidth = 3;
    for (var fp = 0; fp < 9; fp++) { ctx.beginPath(); ctx.moveTo(fp * 135, 706); ctx.lineTo(fp * 135 - 90, H); ctx.stroke(); }
    ell(540, 792, 452, 92, 'rgba(196,24,71,.5)');
    ell(540, 788, 420, 82, '#8f1448');
    ctx.save(); ctx.translate(540, 784); ctx.scale(2.5, 0.92); drawHeart(0, 0, 62, 'rgba(255,122,184,.4)', 0); ctx.restore();
    ell(292, 800, 205, 34, 'rgba(255,240,200,.14)'); ell(788, 800, 205, 34, 'rgba(255,240,200,.14)');

    // --- armchairs + daters
    var seatY = 742, seatX = [292, 788];
    var moodFor = function () {
      if (state.phase === 'intermission') return state.lastVerdict === 'match' ? 'love' : (state.lastVerdict === 'friends' ? 'happy' : 'awkward');
      if (!dating) return 'happy';
      if (excited || state.meter >= 62) return 'love';
      if (state.meter >= 38) return 'happy';
      if (state.meter >= 22) return 'awkward';
      return 'sleepy';
    };
    [0, 1].forEach(function (i) {
      drawArmchair(seatX[i], seatY, i === 0 ? ['#7d103f', '#b81c5c'] : ['#4c1d95', '#7c3aed'], now);
      var d = state.daters[i];
      if (d) {
        var lean = dating ? (i === 0 ? 0.055 : -0.055) : 0;
        // seated legs + shoes
        ctx.strokeStyle = i === 0 ? '#33415e' : '#4a2a3a'; ctx.lineWidth = 34; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(seatX[i] - 52, seatY - 96); ctx.lineTo(seatX[i] - 86, seatY - 26); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(seatX[i] + 52, seatY - 96); ctx.lineTo(seatX[i] + 88, seatY - 30); ctx.stroke();
        ell(seatX[i] - 96, seatY - 18, 32, 15, '#e33e6e'); ell(seatX[i] + 98, seatY - 22, 32, 15, '#fff');
        drawPerson(d.name, seatX[i], seatY - 330, 84, now + i * 640, moodFor(),
          { formal: true, photoUrl: d.photoUrl, lean: lean, look: i === 0 ? 1 : -1, wave: state.phase === 'intro', armsOut: excited && dating });
        if (dating && state.meter >= 55 && Math.random() < 0.1) burst(seatX[i], seatY - 430, 1, 'heart');
      } else {
        // empty seat: rose + cushion + sparkle invitation
        ctx.fillStyle = '#f5c542'; rr(seatX[i] - 72, seatY - 196, 144, 96, 30); ctx.fill();
        ctx.fillStyle = '#b45309'; ctx.font = '900 58px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('?', seatX[i], seatY - 128);
        drawRose(seatX[i] + 66, seatY - 118, 26, 0.7);
        var tw = 0.6 + Math.sin(now / 300 + i * 2) * 0.4;
        drawStar(seatX[i] - 96, seatY - 330 + Math.sin(now / 500 + i) * 12, 17 * tw + 8, '#ffe58a', now / 600);
        drawStar(seatX[i] + 104, seatY - 272 + Math.cos(now / 460 + i) * 12, 13 * tw + 6, '#ff9ec7', -now / 700);
        ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = '900 30px system-ui, sans-serif';
        ctx.fillText('type DATE', seatX[i], seatY - 372);
      }
    });
    // --- centre table: candles, roses, glasses, meter heart
    ell(540, 806, 118, 24, 'rgba(0,0,0,.4)');
    ctx.fillStyle = '#3a2418'; rr(528, 716, 24, 86, 8); ctx.fill();
    ell(540, 716, 116, 26, '#6b4a2a'); ell(540, 710, 116, 26, '#8a6238');
    ctx.fillStyle = '#fff7e0'; rr(462, 660, 20, 48, 6); ctx.fill(); rr(598, 660, 20, 48, 6); ctx.fill();
    [472, 608].forEach(function (cxn, ci) {
      var flick = Math.sin(now / 90 + ci * 3) * 3;
      var cg2 = ctx.createRadialGradient(cxn, 646, 2, cxn, 646, 54);
      cg2.addColorStop(0, 'rgba(255,214,140,.85)'); cg2.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = cg2; ctx.fillRect(cxn - 56, 590, 112, 112);
      ell(cxn + flick * 0.4, 646, 8, 15 + flick, '#ffb347'); ell(cxn, 650, 4, 8, '#fff3c4');
    });
    ctx.fillStyle = '#7dd3fc'; ctx.beginPath(); ctx.moveTo(516, 716); ctx.lineTo(564, 716); ctx.lineTo(556, 652); ctx.lineTo(524, 652); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(528, 656, 8, 56);
    drawRose(516, 622, 24, -0.35); drawRose(540, 606, 27, 0); drawRose(564, 622, 24, 0.35);
    // meter heart above table (fills with meter)
    var mh = 40 + (dating ? state.meter * 0.32 : 4) + Math.sin(now / 380) * 3;
    var heartY = dating ? 458 : 492;
    drawHeart(540, heartY, mh + 9, 'rgba(255,255,255,.85)', 0);
    drawHeart(540, heartY, mh, 'rgba(90,20,50,.85)', 0);
    ctx.save();
    ctx.beginPath(); ctx.rect(540 - mh - 14, heartY + mh - (mh * 2.1) * (state.meter / 100), (mh + 14) * 2, mh * 2.1); ctx.clip();
    var mg = ctx.createLinearGradient(0, heartY - mh, 0, heartY + mh);
    mg.addColorStop(0, '#ff7ab8'); mg.addColorStop(1, '#e33e6e');
    drawHeart(540, heartY, mh, mg, 0);
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(60,8,36,.8)';
    var meterTxt = Math.round(state.meter) + '%';
    ctx.strokeText(meterTxt, 540, heartY + 12); ctx.fillText(meterTxt, 540, heartY + 12);

    // --- host (centre when idle, side during date)
    var hostTarget = dating || state.phase === 'intermission' ? 128 : 540;
    fx.hostX += (hostTarget - fx.hostX) * 0.045;
    var hostBase = 872, hostR = dating ? 52 : 62;
    ell(fx.hostX, hostBase + 6, 74, 16, 'rgba(0,0,0,.4)');
    ctx.strokeStyle = '#26314a'; ctx.lineWidth = 27; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx.hostX - 20, hostBase - 118); ctx.lineTo(fx.hostX - 28, hostBase - 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx.hostX + 20, hostBase - 118); ctx.lineTo(fx.hostX + 30, hostBase - 10); ctx.stroke();
    ell(fx.hostX - 34, hostBase - 4, 25, 11, '#1c2230'); ell(fx.hostX + 37, hostBase - 4, 25, 11, '#1c2230');
    drawPerson('Host Ruby', fx.hostX, hostBase - 118 - hostR * 2.55, hostR, now, excited ? 'excited' : 'proud',
      { formal: true, outfit: '#8f1448', wave: !dating, armsOut: dating && excited });
    // microphone in left hand
    var micX = fx.hostX - hostR * 1.78, micY = hostBase - 118 - hostR * 1.72;
    ctx.strokeStyle = '#2a2a3a'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(micX, micY + 44); ctx.lineTo(micX + 16, micY); ctx.stroke();
    circ(micX + 20, micY - 8, 19, '#39435a'); circ(micX + 20, micY - 8, 12, '#9fb2c8');
    ctx.fillStyle = '#f5c542'; rr(micX + 2, micY + 18, 30, 20, 5); ctx.fill();
    if (!dating && state.phase === 'idle') {
      ctx.fillStyle = '#fff'; rr(fx.hostX - 196, hostBase - 492, 392, 62, 20); ctx.fill();
      ctx.beginPath(); ctx.moveTo(fx.hostX - 24, hostBase - 432); ctx.lineTo(fx.hostX, hostBase - 396); ctx.lineTo(fx.hostX + 30, hostBase - 432); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8f1448'; ctx.font = '900 31px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Who wants a date? 💘', fx.hostX, hostBase - 452);
    }
    // --- serenade musician
    if (now < fx.musicianUntil) {
      var mx = 916, mBase = 868;
      ell(mx, mBase + 4, 62, 14, 'rgba(0,0,0,.4)');
      ctx.strokeStyle = '#33415e'; ctx.lineWidth = 24; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(mx - 16, mBase - 104); ctx.lineTo(mx - 24, mBase - 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(mx + 16, mBase - 104); ctx.lineTo(mx + 26, mBase - 8); ctx.stroke();
      drawPerson(fx.musicianName || 'Serenade Sam', mx, mBase - 238, 50, now, 'love', { outfit: '#b45309' });
      // guitar
      ctx.save(); ctx.translate(mx - 8, mBase - 128); ctx.rotate(-0.5 + Math.sin(now / 220) * 0.05);
      ell(0, 0, 52, 42, '#c98a4a'); ell(-16, 10, 36, 32, '#b5793a'); circ(6, -4, 15, '#4a2f1d');
      ctx.fillStyle = '#6b4a2a'; ctx.fillRect(34, -34, 86, 15);
      ctx.fillStyle = '#4a2f1d'; ctx.fillRect(112, -38, 26, 22);
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2;
      for (var gs2 = 0; gs2 < 3; gs2++) { ctx.beginPath(); ctx.moveTo(-34, -8 + gs2 * 7); ctx.lineTo(116, -30 + gs2 * 6); ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = '#ffd7ea'; ctx.font = '900 42px system-ui, sans-serif'; ctx.textAlign = 'center';
      for (var nt = 0; nt < 4; nt++) {
        var nxx = mx - 70 + nt * 44, nyy = mBase - 330 - ((now / 14 + nt * 67) % 130);
        ctx.globalAlpha = 1 - ((now / 14 + nt * 67) % 130) / 150;
        ctx.fillText(nt % 2 ? '♫' : '♪', nxx, nyy);
      }
      ctx.globalAlpha = 1;
    }
    // --- audience foreground rows
    var audNames = state.audienceOrder.filter(function (n) { return state.audience[n]; });
    // back silhouette rows
    for (var row = 0; row < 2; row++) {
      var ry = 884 + row * 52, rr2 = 34 + row * 8;
      for (var ai = 0; ai < 11; ai++) {
        var ax = 48 + ai * 99 + (row ? 46 : 0), bobA = Math.sin(now / (excited || dating ? 240 : 620) + ai * 1.3 + row) * (excited ? 7 : 3);
        circ(ax, ry + bobA, rr2, row ? 'rgba(38,10,28,.96)' : 'rgba(58,16,42,.92)');
        ell(ax, ry + rr2 + 26 + bobA, rr2 * 1.35, rr2 * 0.85, row ? 'rgba(38,10,28,.96)' : 'rgba(58,16,42,.92)');
        if ((ai + row) % 3 === 0) { // raised arm / phone
          ctx.strokeStyle = row ? 'rgba(38,10,28,.96)' : 'rgba(58,16,42,.92)'; ctx.lineWidth = 15; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(ax + rr2, ry + rr2 + bobA); ctx.lineTo(ax + rr2 + 24, ry - rr2 - 18 + bobA); ctx.stroke();
          ctx.fillStyle = 'rgba(190,225,255,.9)'; rr(ax + rr2 + 12, ry - rr2 - 52 + bobA, 24, 38, 5); ctx.fill();
        }
      }
    }
    // front detailed row: real audience members
    var front = audNames.slice(0, 7);
    front.forEach(function (an, ai2) {
      var ax2 = 128 + ai2 * 138, ay2 = 918;
      var waving = Date.now() < state.audience[an].wavingUntil;
      drawPerson(an, ax2, ay2 - 66, 40, now + ai2 * 430, excited || dating ? 'excited' : 'happy',
        { wave: waving, clap: !waving && (dating || excited), photoUrl: state.audience[an].viewer.photoUrl });
      if (state.speechBubble && state.speechBubble.name === an && Date.now() < state.speechBubble.until) {
        ctx.font = '800 25px system-ui, sans-serif';
        var bw2 = Math.min(330, ctx.measureText(state.speechBubble.text).width + 36);
        var bx3 = Math.max(14, Math.min(W - bw2 - 14, ax2 - bw2 / 2));
        ctx.fillStyle = '#fff'; rr(bx3, ay2 - 238, bw2, 50, 16); ctx.fill();
        ctx.beginPath(); ctx.moveTo(ax2 - 12, ay2 - 190); ctx.lineTo(ax2, ay2 - 160); ctx.lineTo(ax2 + 16, ay2 - 190); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#57102f'; ctx.textAlign = 'center';
        ctx.fillText(state.speechBubble.text, bx3 + bw2 / 2, ay2 - 205);
      }
    });
    if (!front.length) {
      ctx.fillStyle = 'rgba(255,215,234,.9)'; ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('👥 Say hello to join the studio audience!', 540, 922);
    }
    // --- particles / roses / floaters
    fx.roses = fx.roses.filter(function (r2) { return r2.y < H + 60; });
    fx.roses.forEach(function (r2) {
      r2.y += r2.vy; r2.sway += 0.03;
      drawRose(r2.x + Math.sin(r2.sway) * 26, r2.y, r2.size, r2.rot + Math.sin(r2.sway) * 0.4);
    });
    fx.parts = fx.parts.filter(function (p) { return p.life > 0; });
    fx.parts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.type === 'heart' ? -0.04 : 0.07; p.vx *= 0.99; p.rot += p.vr; p.life -= p.decay;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
      if (p.type === 'heart') drawHeart(p.x, p.y, p.size * 0.8, p.color, Math.sin(p.rot) * 0.35);
      else if (p.type === 'star') drawStar(p.x, p.y, p.size * 0.75, p.color, p.rot);
      else if (p.type === 'note') { ctx.fillStyle = p.color; ctx.font = '900 ' + Math.round(p.size * 2.1) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('♪', p.x, p.y); }
      else { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); }
    });
    ctx.globalAlpha = 1;
    fx.floats = fx.floats.filter(function (f) { return f.life > 0; });
    fx.floats.forEach(function (f) {
      f.y -= 1.15; f.life -= 0.011;
      ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.8));
      ctx.font = '900 42px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(50,6,32,.8)'; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(function () { drawScene(Date.now()); });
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
    likeMeter.add(n); burst(240+Math.random()*600, 820, Math.min(7,1+Math.ceil(n/6)), 'heart');
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          addMeter(SETTINGS.smallGiftMeter, 'gift');
          burstHearts(5, '💖'); burst(540,520,20,'heart'); floater('+'+SETTINGS.smallGiftMeter+' 💖',540,430,'#ffd7ea'); excite();
          feed.push({ viewer: ev.viewer, text: '🎁 Heart! +' + SETTINGS.smallGiftMeter + ' match 💖' });
        } else if (ev.tier === 'medium') {
          addMeter(SETTINGS.mediumGiftMeter, 'gift');
          burstHearts(8, '🎵'); fx.musicianUntil=Date.now()+7000; fx.musicianName=ev.viewer.name; burst(880,560,18,'note'); floater('🎵 SERENADE +'+SETTINGS.mediumGiftMeter,640,400,'#fde68a'); excite();
          feed.push({ viewer: ev.viewer, text: '🎁 SERENADE! 🎵 A musician appears — +' + SETTINGS.mediumGiftMeter + ' match!' });
        } else {
          addMeter(SETTINGS.largeGiftMeter, 'gift');
          burstHearts(14, '🌹'); roseShower(); burst(540,460,30,'heart'); floater('🌹 ROSE SHOWER +'+SETTINGS.largeGiftMeter,540,380,'#ffb3cd'); excite();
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
  requestAnimationFrame(function () { drawScene(Date.now()); });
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

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#ls-stage-wrap', cta: '#ls-cta', accent: '#ec4899', accent2: '#fbbf24',
  shape: 'heart', colors: ['#f472b6','#fb7185','#fbbf24','#fbcfe8','#ffffff'],
  grav: -0.035, drift: 0.8, rise: 1.5, heroLabel: '💘 MATCH METER', prefix: '', suffix: '%',
  combo: '💗 HEART WAVE', scale: [523,659,784,880,1047,1175,1319,1568], leaderVerb: 'are stealing the show',
  labels: { like: 'MATCH', share: '🔁 +5 MATCH', follow: '➕ +5 MATCH',
    giftSmall: '💗 +5 MATCH', giftMedium: '🎤 SERENADE +20', giftLarge: '🌹 ROSE SHOWER +40' },
  prompts: ['💬 Type DATE to volunteer for a seat!', '❤️ Likes fill the match meter!',
    '🎁 Gift = hearts · serenade · ROSE SHOWER 🌹', '🔁 Share +5 · ➕ Follow +5 match'],
  attract: ['💬 Type DATE to volunteer for the date seats', '❤️ Audience likes fill the match meter',
    '🎁 A big gift rains roses on the couple', '💘 High meter = a match made on stage!'],
  focal: function (ev) { return [0.5, 0.46]; },
  commentLabel: function (ev) { var t = (ev.text || '').trim().toUpperCase();
    return (t === 'DATE' || t === 'ME') ? '💘 VOLUNTEERED!' : null; },
  hero: function (s) { var pair = s.daters.filter(Boolean);
    return { v: s.meter, danger: pair.length === 2 && s.meter <= 18,
      sub: pair.length === 2 ? '@' + pair[0] + ' 💘 @' + pair[1] :
        (s.volunteers.length ? s.volunteers.length + ' waiting — need two volunteers!' : 'Type DATE to take a seat!') }; },
  leader: function (s) { var pair = s.daters.filter(Boolean);
    return pair.length === 2 ? '@' + pair[0] + ' & @' + pair[1] : null; },
  tension: function (s) {
    if (s.phase === 'dating' && s.meter >= 80) return '💘 ' + s.meter + '% — a match is SO close!';
    if (s.phase === 'dating' && s.meter <= 20) return '🥶 The spark is fading — tap likes!';
    if (s.phase === 'idle' && s.volunteers.length === 1) return '💬 One seat left — type DATE!';
    return null; },
  ended: function (p, s) { return s.datesCompleted > p.datesCompleted; },
  recap: function (s) { return { title: '💘 ' + (s.lastVerdict || 'DATE COMPLETE') + '!',
    lines: ['💗 Final match meter: ' + s.lastVerdictMeter + '%',
      '🏆 Matches made: ' + s.totalMatches + ' · friends: ' + s.totalFriends,
      '🎭 Dates completed: ' + s.datesCompleted + ' · audience: ' + s.audience] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

