/* Talking Host — Nova, a CSS/SVG host character, works through the
   comment queue: she reads each commenter's name, shows their photo
   and comment as a caption card, and answers aloud with word-by-word
   captions, a mouth that moves per word, and synth voice blips.
   Gifts jump the queue, earn shout-outs, and switch her look.
   OFFLINE BUILD: no external AI, TTS, or network — answers come from
   keyword-aware templates that reference the commenter and comment,
   and the "voice" is WebAudio tones via TikLive.audio. See README. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '083-talking-host',
    hostName: 'Nova',
    // Every comment enters the queue automatically — no join word.
    queueCap: 20,                 // oldest dropped (with on-screen note)
    onePendingPerViewer: true,    // spam guard
    queueOrder: 'oldest',         // 'oldest' | 'newest' | 'random'
    wordMs: 190,                  // TEST-SHORTENED speech pace (real: 340/word)
    lineGapMs: 550,               // pause between host lines
    idleFillerMs: 3500,           // TEST-SHORTENED (real: 12000) — never dead air
    joinBatchMs: 3000,            // greet joiners in batches, not one by one
    likesPerHype: 50,             // each batch: +1 hype + host reaction
    hypeTarget: 10,               // full meter = special performance, resets
    hypePerMidGift: 2,
    hypePerLargeGift: 3,
    // 8 built-in looks (prompt cites 28 on the source — see README).
    looks: [
      { name: 'Neon Pop',    hair: '#e879f9', outfit: '#a21caf', accent: '#f0abfc', hat: '🎧', skin: '#fcd9b8',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(232,121,249,.45) 0%,transparent 52%),linear-gradient(180deg,#2e1065 0%,#581c87 46%,#831843 100%)' },
      { name: 'Ocean Breeze', hair: '#0ea5e9', outfit: '#0369a1', accent: '#7dd3fc', hat: '🕶️', skin: '#f1c27d',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(56,189,248,.45) 0%,transparent 52%),linear-gradient(180deg,#082f49 0%,#075985 46%,#164e63 100%)' },
      { name: 'Golden Hour', hair: '#f59e0b', outfit: '#b45309', accent: '#fcd34d', hat: '👑', skin: '#ffdbac',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(251,191,36,.45) 0%,transparent 52%),linear-gradient(180deg,#451a03 0%,#92400e 46%,#7c2d12 100%)' },
      { name: 'Mint Fresh',  hair: '#34d399', outfit: '#047857', accent: '#6ee7b7', hat: '🌿', skin: '#e0ac69',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(52,211,153,.45) 0%,transparent 52%),linear-gradient(180deg,#022c22 0%,#065f46 46%,#134e4a 100%)' },
      { name: 'Crimson Star', hair: '#ef4444', outfit: '#991b1b', accent: '#fca5a5', hat: '⭐', skin: '#fcd9b8',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(239,68,68,.45) 0%,transparent 52%),linear-gradient(180deg,#450a0a 0%,#7f1d1d 46%,#831843 100%)' },
      { name: 'Lavender Dream', hair: '#a78bfa', outfit: '#6d28d9', accent: '#c4b5fd', hat: '🦋', skin: '#ffdbac',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(167,139,250,.45) 0%,transparent 52%),linear-gradient(180deg,#2e1065 0%,#5b21b6 46%,#4c1d95 100%)' },
      { name: 'Sunset DJ',   hair: '#fb923c', outfit: '#c2410c', accent: '#fdba74', hat: '🎧', skin: '#c68642',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(251,146,60,.45) 0%,transparent 52%),linear-gradient(180deg,#431407 0%,#9a3412 46%,#831843 100%)' },
      { name: 'Ice Queen',   hair: '#e2e8f0', outfit: '#155e75', accent: '#a5f3fc', hat: '❄️', skin: '#ffe0bd',
        bg: 'radial-gradient(ellipse at 50% 0%,rgba(165,243,252,.45) 0%,transparent 52%),linear-gradient(180deg,#083344 0%,#155e75 46%,#1e3a8a 100%)' }
    ],
    startLook: 0,
    // Profanity / banned-word filter: a banned comment is never spoken
    // and is shown masked. Edit freely; matching is substring, lowercase.
    bannedWords: ['badword', 'spamlink', 'scam', 'stupid', 'idiot',
      'shutup', 'hateyou', 'freecoins'],
    blockedUsers: [],
    answerStyle: 'warm',          // template flavour label (warm/funny/hype)
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      queue: [],                // {viewer, text, kind, jump, at}
      speaking: null,           // current item + answer + word index
      lookIndex: SETTINGS.startLook,
      hype: 0,
      answered: 0,
      linesSpoken: 0,
      filtered: 0,
      queueJumps: 0, shoutOuts: 0, lookSwitches: 0, performances: 0,
      talkers: {},              // name -> {viewer, answered, gifts}
      pendingJoins: [],         // names waiting for a batched greeting
      lastLine: null,           // {name, kind, answer}
      lastGifter: null,
      likeRemainder: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🔥 HYPE METER');
  var $ = function (id) { return document.getElementById(id); };
  $('th-feed').appendChild(feed.root);
  $('th-leaderboard').appendChild(board.root);
  $('th-progress').appendChild(progress.root);
  $('th-hostname').textContent = SETTINGS.hostName;
  $('th-neon').textContent = '✨ ' + SETTINGS.hostName.toUpperCase() + ' ✨';

  var speechToken = 0;          // invalidates stale word timers on reset
  var lastSpokeEndAt = Date.now();
  var idleIdx = 0;
  var joinTimer = null;

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('th-moment').textContent = t; }
  function now() { return Date.now(); }
  function look() { return SETTINGS.looks[state.lookIndex]; }
  function ensureTalker(ev) {
    var name = ev.viewer.name;
    if (!state.talkers[name]) {
      state.talkers[name] = {
        viewer: { name: name, photoUrl: ev.viewer.photoUrl || '',
          color: TikLive.colorFor(name) },
        answered: 0, gifts: 0
      };
    }
    return state.talkers[name];
  }
  function burst(emoji) {
    if (typeof thBurstParts === 'function')
      thBurstParts(emoji === '❤️' ? 'heart' : 'confetti');
    var fx = $('th-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'th-burst';
          s.textContent = [emoji, '✨', '🎙️'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function hypeReaction(ms) {
    $('th-host').classList.add('hype');
    setTimeout(function () { $('th-host').classList.remove('hype'); }, ms || 2200);
  }

  // ------------------------------------------------------------ filter
  function bannedHit(text) {
    var low = String(text || '').toLowerCase();
    return SETTINGS.bannedWords.some(function (w) {
      return low.indexOf(w) !== -1;
    });
  }
  function maskBanned(text) {
    var out = String(text || '');
    SETTINGS.bannedWords.forEach(function (w) {
      out = out.replace(new RegExp(w, 'gi'), '***');
    });
    return out;
  }

  // ------------------------------------------------------------ templates
  // Keyword-aware scripted answers. Every answer names the commenter;
  // fallbacks quote a sanitized snippet of their comment.
  function pick(arr, seed) {
    return arr[Math.abs(seed) % arr.length];
  }
  function seedOf(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }
  function answerFor(item) {
    var name = item.viewer ? item.viewer.name : 'friend';
    var text = String(item.text || '');
    var low = text.toLowerCase();
    var seed = seedOf(name + text + state.linesSpoken);
    if (item.kind === 'filtered') {
      return pick([
        'Hey ' + name + ', let us keep it friendly in here — ask me anything else!',
        name + ', I skipped that one, but I still see you! What else is on your mind?'
      ], seed);
    }
    if (item.kind === 'shoutout') {
      return 'Huge shout-out to ' + name + '! Thank you for the gift, you absolute star — this one is for you!';
    }
    if (item.kind === 'jump-thanks') {
      return 'Thank you ' + name + '! You jumped the queue — front row energy, I love it!';
    }
    if (item.kind === 'look') {
      return name + ', new look unlocked — ' + look().name + '! How do I look, chat? Rate it!';
    }
    if (item.kind === 'welcome') return text; // prebuilt greeting line
    if (item.kind === 'share') {
      return 'Shout-out to ' + name + ' for sharing the stream — bring your friends, there is room for everyone!';
    }
    if (item.kind === 'follow') {
      return 'Welcome to the family, ' + name + '! Thanks for the follow — you are officially one of us now!';
    }
    if (item.kind === 'performance') {
      return 'Hype meter FULL! This is your host ' + SETTINGS.hostName +
        ' performing for the best chat on the internet — keep those likes coming!';
    }
    if (item.kind === 'idle') return text; // prebuilt filler line
    // Regular comment: keyword-aware templates.
    if (/\b(hi|hello|hey|yo|hiya)\b/.test(low)) {
      return pick([
        'Hey ' + name + '! So good to see you — how is your day going?',
        'Hello hello, ' + name + '! Welcome in, what shall we talk about?'
      ], seed);
    }
    if (/\b(joke|funny|laugh)\b/.test(low)) {
      return pick([
        name + ', why did the phone go to the doctor? It had a bad case of low battery!',
        'Okay ' + name + ' — I told my Wi-Fi a joke once. It never connected. Tough crowd!'
      ], seed);
    }
    if (/\b(love|great|awesome|amazing|beautiful|best|cool)\b/.test(low)) {
      return pick([
        'Aw, ' + name + ', you are making me blush! Right back at you, superstar.',
        name + ', comments like yours are why I host — thank you!'
      ], seed);
    }
    if (/\b(sad|tired|bad day|rough|stressed)\b/.test(low)) {
      return 'Sending you a big hug, ' + name + '. Stick around, we will turn this day around together.';
    }
    if (/\b(bye|goodnight|gtg|see you)\b/.test(low)) {
      return 'Bye for now, ' + name + '! Come back soon — I will keep your seat warm.';
    }
    if (/\b(sing|song|dance)\b/.test(low)) {
      return name + ', you asked for it — la la la, this one goes out to you and the whole chat!';
    }
    if (text.indexOf('?') !== -1 ||
        /\b(what|why|how|when|where|who|can you|do you)\b/.test(low)) {
      return pick([
        'Great question, ' + name + '! My honest answer: yes, and chat — what do you think?',
        name + ', I love that question. Short answer: absolutely. Long answer: stick around and see!'
      ], seed);
    }
    var snippet = maskBanned(text).split(/\s+/).slice(0, 6).join(' ');
    return pick([
      name + ', "' + snippet + '" — I hear you! Tell me more, chat is listening.',
      'Love that energy, ' + name + '! "' + snippet + '" — noted, and I agree completely.',
      name + ' said it best: "' + snippet + '". Who else in chat feels that?'
    ], seed);
  }
  var IDLE_LINES = [
    'Chat, quick question — coffee or tea? Defend your answer in the comments!',
    'While we wait, tell me where you are watching from — I read every name!',
    'Fun fact: I never sleep, I just wait for your comments. Keep them coming!',
    'Gifters, you can jump my queue, get a shout-out, or even change my look!',
    'Who is new here? Say hi and I will greet you by name!',
    'Double-tap if you are having a good day — let us fill that hype meter!'
  ];

  // ------------------------------------------------------------ queue
  function enqueue(item, front) {
    if (state.queue.length >= SETTINGS.queueCap) {
      var dropIdx = state.queue.findIndex(function (q) { return !q.jump; });
      var dropped = state.queue.splice(dropIdx === -1 ? 0 : dropIdx, 1)[0];
      feed.push({ viewer: null, text: '💬 queue full — oldest comment dropped (' +
        (dropped.viewer ? dropped.viewer.name : 'host') + ')' });
    }
    if (front) {
      // Behind existing queue-jumps, ahead of everyone else.
      var i = 0;
      while (i < state.queue.length && state.queue[i].jump) i++;
      state.queue.splice(i, 0, item);
    } else {
      state.queue.push(item);
    }
    renderAll();
    maybeSpeak();
  }
  function nextItem() {
    if (!state.queue.length) return null;
    if (state.queue[0].jump || SETTINGS.queueOrder === 'oldest') {
      return state.queue.shift();
    }
    if (SETTINGS.queueOrder === 'newest') return state.queue.pop();
    var i = Math.floor(Math.random() * state.queue.length);
    return state.queue.splice(i, 1)[0];
  }

  // ------------------------------------------------------------ speech
  function maybeSpeak() {
    if (state.speaking) return;
    var item = nextItem();
    if (!item) return;
    speak(item);
  }
  function speak(item) {
    var answer = answerFor(item);
    var words = answer.split(/\s+/).filter(Boolean);
    state.speaking = { item: item, answer: answer, words: words, idx: 0 };
    state.linesSpoken++;
    if (item.kind === 'comment' || item.kind === 'filtered') {
      state.answered++;
      if (item.viewer) ensureTalker(item).answered++;
    }
    state.lastLine = { name: item.viewer ? item.viewer.name : SETTINGS.hostName,
      kind: item.kind, answer: answer };
    // Caption card: who + their comment + word-by-word answer.
    $('th-caption-who').innerHTML =
      (item.viewer ? TikLive.avatarHTML(item.viewer, 46) : '🎙️') +
      '<span>' + TikLive.escapeHtml(item.viewer ? item.viewer.name : SETTINGS.hostName) +
      (item.jump ? ' ⏭️ queue jump!' : '') + '</span>';
    $('th-caption-comment').textContent = item.kind === 'comment' ||
        item.kind === 'filtered'
      ? '“' + maskBanned(item.text) + '”'
      : '🎙️ ' + SETTINGS.hostName + ' is talking…';
    $('th-caption-answer').innerHTML = words.map(function (w, i) {
      return '<span class="th-word" id="th-w-' + i + '">' +
        TikLive.escapeHtml(w) + '</span>';
    }).join(' ');
    $('th-last').innerHTML =
      (item.viewer ? TikLive.avatarHTML(item.viewer, 52) : '') +
      '<span>🎙️ <b>' + SETTINGS.hostName + '</b> to <b>' +
      TikLive.escapeHtml(item.viewer ? item.viewer.name : 'chat') +
      '</b>: ' + TikLive.escapeHtml(answer) + '</span>';
    setMoment('🎙️ ' + SETTINGS.hostName + ' is answering ' +
      (item.viewer ? item.viewer.name : 'chat') + '…');
    if (item.kind === 'shoutout' || item.kind === 'performance' ||
        item.kind === 'look') {
      hypeReaction(2600);
      burst('📣');
    }
    thMood = item.kind === 'shoutout' || item.kind === 'performance' ||
        item.kind === 'look' ? 'excited'
      : item.kind === 'filtered' ? 'gentle'
      : item.kind === 'welcome' || item.kind === 'follow' ? 'welcome'
      : /joke|la la/.test(answer) ? 'laugh' : 'talk';
    thMoodUntil = now() + words.length * SETTINGS.wordMs + 900;
    renderAll();
    var token = ++speechToken;
    var tick = function () {
      if (token !== speechToken || !state.speaking) return;
      var s = state.speaking;
      if (s.idx >= s.words.length) {
        setMouth(false);
        state.speaking = null;
        lastSpokeEndAt = now();
        renderAll();
        setTimeout(function () {
          if (token === speechToken) maybeSpeak();
        }, SETTINGS.lineGapMs);
        return;
      }
      var wordEl = $('th-w-' + s.idx);
      if (wordEl) wordEl.classList.add('said');
      var word = s.words[s.idx];
      setMouth(true);
      // Synth voice blip: pitch varies with the word, like intonation.
      var pitch = 330 + ((word.length * 47 + s.idx * 29) % 240) +
        (/[!?]$/.test(word) ? 90 : 0);
      TikLive.audio.beep(pitch, 75);
      s.idx++;
      setTimeout(function () {
        if (token === speechToken) setMouth(false);
      }, Math.floor(SETTINGS.wordMs * 0.62));
      setTimeout(tick, SETTINGS.wordMs);
    };
    tick();
  }
  function setMouth(open) { thMouthT = open ? .55 + Math.random() * .45 : 0; }

  // ------------------------------------------------------------ rendering
  function renderHost() {
    $('th-scene').style.background = look().bg;
    $('th-look').textContent = look().hat + ' ' + look().name;
  }
  function renderHud() {
    $('th-queuecount').textContent = state.queue.length +
      (state.speaking ? ' +1🎙️' : '');
    $('th-hype').textContent = state.hype + '/' + SETTINGS.hypeTarget;
    $('th-answered').textContent = state.answered;
    progress.set(state.hype, SETTINGS.hypeTarget);
    progress.setLabel('🔥 HYPE METER — ' + look().hat + ' ' + look().name + ' look');
    progress.setValueText(state.hype + ' / ' + SETTINGS.hypeTarget +
      ' hype · ' + state.linesSpoken + ' lines spoken');
    var banner = $('th-banner');
    banner.className = state.speaking ? 'speaking' : 'idle';
    banner.textContent = state.speaking
      ? '🎙️ ' + SETTINGS.hostName.toUpperCase() + ' IS TALKING — comment to join the queue!'
      : '🎙️ ' + SETTINGS.hostName.toUpperCase() + ' IS LIVE — comment to talk to her!';
    // Slim queue side-list.
    var rows = state.queue.slice(0, 5).map(function (q) {
      return '<div class="th-q-row' + (q.jump ? ' jump' : '') + '">' +
        (q.viewer ? TikLive.avatarHTML(q.viewer, 34) : '🎙️') +
        '<span class="th-q-name">' +
        TikLive.escapeHtml(q.viewer ? q.viewer.name : SETTINGS.hostName) +
        '</span><span>' + (q.jump ? '⏭️' : '💬') + '</span></div>';
    }).join('');
    $('th-queue-list').innerHTML = state.queue.length
      ? '<div class="th-q-title">💬 UP NEXT (' + state.queue.length + ')</div>' + rows
      : '';
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.talkers).map(function (n) {
      return state.talkers[n];
    }).filter(function (t) { return t.answered + t.gifts > 0; })
      .sort(function (a, b) {
        return (b.answered + b.gifts * 2) - (a.answered + a.gifts * 2);
      }).slice(0, SETTINGS.leaderboardRows).map(function (t) {
        return { name: t.viewer.name, photoUrl: t.viewer.photoUrl || '',
          value: t.answered + t.gifts * 2,
          color: TikLive.colorFor(t.viewer.name) };
      });
    board.render(rows);
  }
  function renderAll() { renderHud(); renderLeaderboard(); }

  // ------------------------------------------------------------ canvas art
  // Detailed studio set + Nova. Presentation only: reads state/look,
  // never writes game state. Mouth/mood/particles fed by hooks above.
  var thC = $('th-canvas'), thX = thC.getContext('2d');
  var thMouth = 0, thMouthT = 0, thMood = 'warm', thMoodUntil = 0;
  var thParts = [], thT0 = Date.now();
  function thBurstParts(kind) {
    var cols = ['#f0abfc', '#fbbf24', '#38bdf8', '#fb7185', '#a3e635', '#fff'];
    for (var i = 0; i < 26; i++) thParts.push({
      x: 300 + Math.random() * 430, y: 300 + Math.random() * 220,
      vx: (Math.random() - .5) * 190, vy: -70 - Math.random() * 190,
      r: 4 + Math.random() * 7, c: cols[i % cols.length],
      rot: Math.random() * 6.3, vr: (Math.random() - .5) * 9,
      life: 1, kind: kind || 'confetti' });
  }
  function rr(x, y, w, h, r) {
    thX.beginPath();
    thX.moveTo(x + r, y); thX.arcTo(x + w, y, x + w, y + h, r);
    thX.arcTo(x + w, y + h, x, y + h, r); thX.arcTo(x, y + h, x, y, r);
    thX.arcTo(x, y, x + w, y, r); thX.closePath();
  }
  function circ(x, y, r, fill) {
    thX.beginPath(); thX.arc(x, y, r, 0, 6.284);
    if (fill) { thX.fillStyle = fill; thX.fill(); }
  }
  function ell(x, y, rx, ry, fill) {
    thX.beginPath(); thX.ellipse(x, y, rx, ry, 0, 0, 6.284);
    if (fill) { thX.fillStyle = fill; thX.fill(); }
  }
  function shade(hex, f) { // f<1 darker, >1 lighter
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, ((n >> 16) & 255) * f) | 0;
    var g = Math.min(255, ((n >> 8) & 255) * f) | 0;
    var b = Math.min(255, (n & 255) * f) | 0;
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function heart(x, y, s, c, a) {
    thX.save(); thX.translate(x, y); thX.scale(s, s);
    thX.globalAlpha = a; thX.fillStyle = c; thX.beginPath();
    thX.moveTo(0, 10); thX.bezierCurveTo(-16, -4, -9, -16, 0, -7);
    thX.bezierCurveTo(9, -16, 16, -4, 0, 10); thX.fill(); thX.restore();
  }
  function spark(x, y, s, c, a) {
    thX.save(); thX.translate(x, y); thX.globalAlpha = a;
    thX.fillStyle = c; thX.beginPath();
    thX.moveTo(0, -s); thX.quadraticCurveTo(2, -2, s, 0);
    thX.quadraticCurveTo(2, 2, 0, s); thX.quadraticCurveTo(-2, 2, -s, 0);
    thX.quadraticCurveTo(-2, -2, 0, -s); thX.fill(); thX.restore();
  }

  function drawStudio(t, W, H, L, hype) {
    var fy0 = H - 360;
    // wall: vertical light panels tinted by the look
    var g = thX.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, shade(L.outfit, .38)); g.addColorStop(.55, shade(L.outfit, .62));
    g.addColorStop(1, shade(L.outfit, .3));
    thX.fillStyle = g; thX.fillRect(0, 0, W, H);
    for (var i = 0; i < 9; i++) {
      thX.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.10)';
      thX.fillRect(i * W / 9, 0, W / 18, H * .78);
      thX.fillStyle = L.accent; thX.globalAlpha = .5 + .3 * Math.sin(t * 2 + i);
      thX.fillRect(i * W / 9 + W / 18 - 2, 60, 4, H * .66); thX.globalAlpha = 1;
    }
    // grand arch behind Nova
    var ax = 452, ay = fy0 - 130;
    thX.save();
    thX.shadowColor = L.accent; thX.shadowBlur = 42;
    thX.strokeStyle = L.accent; thX.lineWidth = 10;
    thX.beginPath(); thX.arc(ax, ay, 300, Math.PI, 0); thX.stroke();
    thX.lineWidth = 4; thX.beginPath(); thX.arc(ax, ay, 272, Math.PI, 0); thX.stroke();
    thX.restore();
    var rg = thX.createRadialGradient(ax, 380, 40, ax, 380, 320);
    rg.addColorStop(0, 'rgba(255,255,255,.34)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    thX.fillStyle = rg; thX.beginPath(); thX.arc(ax, 380, 320, 0, 6.284); thX.fill();
    // equalizer bars inside arch (dance when speaking / hype)
    var speaking = !!state.speaking;
    for (var b = 0; b < 15; b++) {
      var bx = ax - 252 + b * 36;
      var amp = speaking || hype ? 46 + 58 * Math.abs(Math.sin(t * 6 + b * 1.3))
                                 : 16 + 12 * Math.sin(t * 1.6 + b);
      thX.fillStyle = L.accent; thX.globalAlpha = .20;
      rr(bx, fy0 + 44 - amp, 20, amp, 9); thX.fill(); thX.globalAlpha = 1;
    }
    // neon sign
    thX.save(); thX.textAlign = 'center';
    thX.font = '900 62px system-ui,sans-serif';
    thX.shadowColor = L.hair; thX.shadowBlur = 30 + 10 * Math.sin(t * 3);
    thX.fillStyle = '#fff'; thX.fillText('NOVA', 218, 138);
    thX.font = '800 24px system-ui,sans-serif'; thX.shadowBlur = 14;
    thX.fillStyle = L.accent; thX.fillText('★ LIVE STUDIO ★', 218, 172);
    thX.restore();
    // spotlights
    [[90, 70, 330], [W - 90, 70, W - 330]].forEach(function (s, k) {
      var sway = Math.sin(t * .9 + k * 2.4) * 60;
      var lg = thX.createLinearGradient(s[0], s[1], s[2] + sway, fy0 + 60);
      lg.addColorStop(0, 'rgba(255,244,190,.34)'); lg.addColorStop(1, 'rgba(255,244,190,0)');
      thX.fillStyle = lg; thX.beginPath();
      thX.moveTo(s[0] - 16, s[1]); thX.lineTo(s[0] + 16, s[1]);
      thX.lineTo(s[2] + sway + 130, fy0 + 70); thX.lineTo(s[2] + sway - 130, fy0 + 70);
      thX.closePath(); thX.fill();
      circ(s[0], s[1], 21, '#1f2937'); circ(s[0], s[1], 13, '#fef08a');
      thX.strokeStyle = '#111827'; thX.lineWidth = 6;
      thX.beginPath(); thX.moveTo(s[0], 0); thX.lineTo(s[0], s[1] - 18); thX.stroke();
    });
    // disco ball
    var dx = 128, dy = 262 + Math.sin(t * 1.3) * 6;
    thX.strokeStyle = 'rgba(255,255,255,.5)'; thX.lineWidth = 3;
    thX.beginPath(); thX.moveTo(dx, 60); thX.lineTo(dx, dy - 44); thX.stroke();
    circ(dx, dy, 46, '#cbd5e1');
    thX.save(); thX.beginPath(); thX.arc(dx, dy, 46, 0, 6.284); thX.clip();
    for (var r2 = -3; r2 < 4; r2++) for (var c2 = -3; c2 < 4; c2++) {
      thX.fillStyle = (r2 + c2 + ((t * 3) | 0)) % 2 ? L.accent : '#f8fafc';
      thX.globalAlpha = .75;
      thX.fillRect(dx + c2 * 15 - 7, dy + r2 * 15 - 7, 13, 13);
    }
    thX.restore(); thX.globalAlpha = 1;
    circ(dx - 16, dy - 18, 10, 'rgba(255,255,255,.85)');
    // string lights
    for (var s2 = 0; s2 <= 16; s2++) {
      var lx = 30 + s2 * (W - 60) / 16;
      var ly = 92 + Math.sin(s2 / 16 * Math.PI) * 34;
      var cols = ['#fbbf24', '#f472b6', '#38bdf8', '#a3e635'];
      thX.save(); thX.shadowColor = cols[s2 % 4]; thX.shadowBlur = 16;
      circ(lx, ly, 7, cols[s2 % 4]); thX.restore();
    }
    // speaker stacks + plant
    [36, W - 116].forEach(function (sx) {
      [fy0 - 150].forEach(function (sy3) { rr(sx, sy3, 80, 190, 12); thX.fillStyle = '#111827'; thX.fill();
      thX.strokeStyle = L.accent; thX.lineWidth = 3; thX.stroke();
      [sy3 + 42, sy3 + 122].forEach(function (cy, k) {
        circ(sx + 40, cy, k ? 30 : 24, '#1f2937');
        circ(sx + 40, cy, k ? 18 : 13, '#374151');
        circ(sx + 40, cy, 6 + (speaking ? 2 * Math.sin(t * 10) : 0), L.accent);
      }); });
    });
    // floor + rug + reflection pool
    var fy = fy0;
    var fg = thX.createLinearGradient(0, fy, 0, H);
    fg.addColorStop(0, shade(L.outfit, .5)); fg.addColorStop(1, 'rgba(0,0,0,.55)');
    thX.fillStyle = fg; thX.fillRect(0, fy, W, H - fy);
    thX.strokeStyle = 'rgba(255,255,255,.14)'; thX.lineWidth = 2;
    for (var f2 = 0; f2 < 7; f2++) {
      thX.beginPath(); thX.moveTo(0, fy + f2 * 42); thX.lineTo(W, fy + f2 * 42); thX.stroke();
    }
    ell(ax, fy + 66, 300, 52, shade(L.outfit, .85));
    ell(ax, fy + 66, 262, 42, L.accent); thX.globalAlpha = .35;
    ell(ax, fy + 66, 262, 42, '#fff'); thX.globalAlpha = 1;
    ell(ax, fy + 62, 190, 30, 'rgba(0,0,0,.30)');
    return fy;
  }

  function drawAudience(t, W, fy, hype) {
    // front-row fans with glow sticks, behind the caption card line
    var skins = ['#fcd9b8', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
    var hairs = ['#1f2937', '#78350f', '#b45309', '#e879f9', '#0ea5e9', '#ef4444'];
    for (var i = 0; i < 11; i++) {
      var x = 52 + i * (W - 104) / 10;
      var bob = Math.abs(Math.sin(t * (hype ? 7 : 3) + i * 1.1)) * (hype ? 13 : 6);
      var y = fy + 42 - bob;
      var sc = i % 2 ? .8 : .9;
      thX.save(); thX.translate(x, y); thX.scale(sc, sc);
      // body / shirt
      rr(-30, 26, 60, 66, 18); thX.fillStyle = hairs[(i + 2) % hairs.length]; thX.fill();
      // raised arm + glow stick
      var wave = Math.sin(t * 5 + i * 1.7) * .35;
      thX.save(); thX.translate(26, 34); thX.rotate(-2.4 + wave);
      rr(-7, 0, 14, 46, 7); thX.fillStyle = skins[i % skins.length]; thX.fill();
      thX.save(); thX.shadowColor = '#f0abfc'; thX.shadowBlur = 14;
      rr(-4, -34, 8, 38, 4); thX.fillStyle = i % 2 ? '#f0abfc' : '#7dd3fc'; thX.fill();
      thX.restore(); thX.restore();
      // head + hair + face
      circ(0, 0, 27, skins[i % skins.length]);
      thX.beginPath(); thX.arc(0, -4, 27, Math.PI * 1.02, Math.PI * 1.98);
      thX.lineTo(27, -16); thX.quadraticCurveTo(0, -34, -27, -16);
      thX.closePath(); thX.fillStyle = hairs[i % hairs.length]; thX.fill();
      circ(-9, 2, 3.2, '#1f2937'); circ(9, 2, 3.2, '#1f2937');
      thX.strokeStyle = '#9d174d'; thX.lineWidth = 3; thX.lineCap = 'round';
      thX.beginPath(); thX.arc(0, 8, 9, .25, Math.PI - .25); thX.stroke();
      ell(-16, 10, 6, 4, 'rgba(244,114,182,.6)');
      ell(16, 10, 6, 4, 'rgba(244,114,182,.6)');
      thX.restore();
    }
  }

  function drawNova(t, fy, L, hype) {
    var speaking = !!state.speaking;
    var bounce = hype ? Math.abs(Math.sin(t * 8)) * 22 : Math.sin(t * 2.1) * 5;
    var sway = Math.sin(t * (hype ? 4.4 : 1.5)) * (hype ? .07 : .028);
    var cx = 452, feetY = fy + 20 - bounce;
    var nsc = Math.max(.78, Math.min(1, (feetY - 92) / 612));
    thX.save(); thX.translate(cx, feetY); thX.rotate(sway); thX.scale(nsc, nsc);
    // ---- legs + shoes
    [-1, 1].forEach(function (s) {
      var step = hype ? Math.sin(t * 8 + (s > 0 ? Math.PI : 0)) * 16 : s * 4;
      thX.strokeStyle = L.skin; thX.lineWidth = 30; thX.lineCap = 'round';
      thX.beginPath(); thX.moveTo(s * 38, -150);
      thX.quadraticCurveTo(s * 48, -78, s * 52 + step, -18); thX.stroke();
      // shoe: heel + toe + sparkle strap
      thX.save(); thX.translate(s * 52 + step, -12);
      rr(-26, -14, 62, 22, 10); thX.fillStyle = shade(L.outfit, .8); thX.fill();
      rr(-26, 2, 62, 8, 4); thX.fillStyle = '#fff'; thX.fill();
      thX.fillRect(-22, 6, 10, 14);
      spark(8, -16, 9, L.accent, .95);
      thX.restore();
    });
    // ---- back hair (big volume, strands)
    var hairG = thX.createLinearGradient(0, -560, 0, -240);
    hairG.addColorStop(0, shade(L.hair, 1.18)); hairG.addColorStop(1, shade(L.hair, .72));
    thX.fillStyle = hairG; thX.beginPath();
    thX.moveTo(-118, -300);
    thX.bezierCurveTo(-138, -470, -84, -566, 0, -570);
    thX.bezierCurveTo(84, -566, 138, -470, 118, -300);
    thX.bezierCurveTo(108, -238, 84, -262, 74, -300);
    thX.bezierCurveTo(60, -246, 34, -268, 22, -306);
    thX.bezierCurveTo(8, -252, -16, -272, -28, -308);
    thX.bezierCurveTo(-44, -250, -68, -270, -78, -302);
    thX.bezierCurveTo(-92, -258, -112, -252, -118, -300);
    thX.closePath(); thX.fill();
    thX.strokeStyle = 'rgba(255,255,255,.35)'; thX.lineWidth = 5; thX.lineCap = 'round';
    [-78, -40, 44, 82].forEach(function (hx, i) {
      thX.beginPath(); thX.moveTo(hx, -540 + (i % 2) * 22);
      thX.quadraticCurveTo(hx * 1.22, -420, hx * 1.08, -306); thX.stroke();
    });
    // ---- dress: flared skirt with pleats + sparkles, bodice, belt
    var dressG = thX.createLinearGradient(0, -400, 0, -130);
    dressG.addColorStop(0, shade(L.outfit, 1.25)); dressG.addColorStop(1, shade(L.outfit, .78));
    thX.fillStyle = dressG; thX.beginPath();
    thX.moveTo(-58, -398); thX.lineTo(58, -398);
    thX.bezierCurveTo(96, -300, 128, -210, 138, -138);
    thX.quadraticCurveTo(0, -104, -138, -138);
    thX.bezierCurveTo(-128, -210, -96, -300, -58, -398);
    thX.closePath(); thX.fill();
    thX.strokeStyle = 'rgba(0,0,0,.18)'; thX.lineWidth = 4;
    [-84, -42, 0, 42, 84].forEach(function (px) {
      thX.beginPath(); thX.moveTo(px * .45, -300);
      thX.quadraticCurveTo(px, -220, px * 1.32, -140); thX.stroke();
    });
    for (var sp = 0; sp < 16; sp++) {
      var sx2 = -110 + (sp * 67) % 220, sy2 = -280 + (sp * 41) % 130;
      spark(sx2, sy2, 6 + (sp % 3) * 2, '#fff',
        .45 + .45 * Math.sin(t * 4 + sp * 1.7));
    }
    // collar + chest panel + necklace
    thX.fillStyle = L.accent; thX.beginPath();
    thX.moveTo(-58, -398); thX.lineTo(0, -330); thX.lineTo(58, -398);
    thX.lineTo(34, -412); thX.lineTo(0, -362); thX.lineTo(-34, -412);
    thX.closePath(); thX.fill();
    thX.strokeStyle = '#fbbf24'; thX.lineWidth = 4;
    thX.beginPath(); thX.arc(0, -404, 34, .35, Math.PI - .35); thX.stroke();
    spark(0, -368, 11, '#fde68a', 1);
    // belt with star buckle
    rr(-66, -312, 132, 26, 12); thX.fillStyle = shade(L.outfit, .55); thX.fill();
    circ(0, -299, 17, '#fbbf24'); spark(0, -299, 12, '#fff7ed', 1);
    // ---- arms: right waves/points, left holds the mic
    function arm(side, ang, bend) {
      var shx = side * 56, shy = -388;
      var ex = shx + Math.cos(ang) * 74, ey = shy + Math.sin(ang) * 74;
      var hx = ex + Math.cos(ang + bend) * 70, hy = ey + Math.sin(ang + bend) * 70;
      // puff sleeve
      circ(shx, shy, 30, shade(L.outfit, 1.15));
      circ(shx, shy, 30, 'rgba(255,255,255,.10)');
      thX.strokeStyle = L.skin; thX.lineWidth = 25; thX.lineCap = 'round';
      thX.beginPath(); thX.moveTo(shx, shy);
      thX.quadraticCurveTo(ex, ey, hx, hy); thX.stroke();
      // bracelet + hand with fingers
      circ(ex + (hx - ex) * .72, ey + (hy - ey) * .72, 14, 'rgba(0,0,0,0)');
      thX.strokeStyle = '#fbbf24'; thX.lineWidth = 6;
      thX.beginPath();
      thX.arc(ex + (hx - ex) * .74, ey + (hy - ey) * .74, 13, 0, 6.284); thX.stroke();
      circ(hx, hy, 17, L.skin);
      thX.strokeStyle = L.skin; thX.lineWidth = 7;
      for (var f3 = -1; f3 <= 1; f3++) {
        thX.beginPath(); thX.moveTo(hx, hy);
        thX.lineTo(hx + Math.cos(ang + bend + f3 * .5) * 24,
                   hy + Math.sin(ang + bend + f3 * .5) * 24); thX.stroke();
      }
      return { x: hx, y: hy };
    }
    var waving = hype || thMood === 'welcome';
    var waveA = waving ? -1.15 + Math.sin(t * 9) * .3
      : speaking ? -.35 + Math.sin(t * 3.2) * .2
      : .62 + Math.sin(t * 1.8) * .1;
    arm(1, waveA, waving ? -.45 : speaking ? -.5 : -.85);
    var micA = speaking ? 2.9 : 1.95 + Math.sin(t * 1.8 + 1) * .08;
    var hand = arm(-1, micA, speaking ? -1.9 : -.7);
    // microphone in left hand
    thX.save(); thX.translate(hand.x, hand.y);
    thX.rotate(speaking ? .55 : -.35);
    rr(-9, -58, 18, 66, 8); thX.fillStyle = '#111827'; thX.fill();
    rr(-9, -20, 18, 10, 4); thX.fillStyle = L.accent; thX.fill();
    circ(0, -72, 24, '#374151');
    thX.strokeStyle = 'rgba(255,255,255,.4)'; thX.lineWidth = 2;
    [-14, -5, 5, 14].forEach(function (o) {
      thX.beginPath(); thX.moveTo(-22, -72 + o); thX.lineTo(22, -72 + o); thX.stroke();
      thX.beginPath(); thX.moveTo(o, -94); thX.lineTo(o, -50); thX.stroke();
    });
    thX.strokeStyle = L.accent; thX.lineWidth = 4;
    thX.beginPath(); thX.arc(0, -72, 24, 0, 6.284); thX.stroke();
    if (speaking) { // sound rings from mic
      thX.strokeStyle = L.accent;
      for (var ri = 0; ri < 3; ri++) {
        thX.globalAlpha = .55 - ri * .16; thX.lineWidth = 4;
        thX.beginPath();
        thX.arc(0, -72, 34 + ri * 15 + (t * 46 % 15), -2.5, -1.1); thX.stroke();
      }
      thX.globalAlpha = 1;
    }
    thX.restore();
    // ---- neck + face
    rr(-22, -448, 44, 56, 16); thX.fillStyle = shade(L.skin, .92); thX.fill();
    ell(0, -492, 84, 94, L.skin);
    ell(-84, -486, 15, 22, L.skin); ell(84, -486, 15, 22, L.skin);
    circ(-86, -462, 7, '#fbbf24'); circ(86, -462, 7, '#fbbf24'); // earrings
    spark(-86, -448, 8, '#fde68a', .9); spark(86, -448, 8, '#fde68a', .9);
    // front fringe sweep
    thX.fillStyle = hairG; thX.beginPath();
    thX.moveTo(-86, -500);
    thX.bezierCurveTo(-88, -584, -40, -606, 6, -600);
    thX.bezierCurveTo(62, -594, 90, -552, 86, -496);
    thX.bezierCurveTo(60, -548, 18, -560, -22, -548);
    thX.bezierCurveTo(-58, -538, -78, -522, -86, -500);
    thX.closePath(); thX.fill();
    thX.strokeStyle = 'rgba(255,255,255,.4)'; thX.lineWidth = 5;
    thX.beginPath(); thX.moveTo(-58, -576);
    thX.quadraticCurveTo(0, -600, 58, -566); thX.stroke();
    // side locks framing face
    [-1, 1].forEach(function (s) {
      thX.fillStyle = shade(L.hair, .92); thX.beginPath();
      thX.moveTo(s * 78, -540);
      thX.bezierCurveTo(s * 104, -470, s * 98, -392, s * 80, -348);
      thX.bezierCurveTo(s * 62, -392, s * 60, -480, s * 62, -528);
      thX.closePath(); thX.fill();
    });
    // accessory per look
    var li = state.lookIndex;
    if (li === 0 || li === 6) { // headphones
      thX.strokeStyle = '#111827'; thX.lineWidth = 13;
      thX.beginPath(); thX.arc(0, -512, 92, Math.PI * 1.08, Math.PI * 1.92); thX.stroke();
      [-1, 1].forEach(function (s) {
        rr(s * 92 - 17, -528, 34, 58, 14);
        thX.fillStyle = shade(L.outfit, 1.1); thX.fill();
        circ(s * 92, -499, 10, L.accent);
      });
    } else if (li === 1) { // sunglasses pushed up
      thX.save(); thX.translate(0, -566); thX.rotate(-.06);
      [-38, 38].forEach(function (ox) {
        rr(ox - 32, -17, 64, 36, 15); thX.fillStyle = '#0f172a'; thX.fill();
        thX.fillStyle = 'rgba(125,211,252,.75)';
        thX.beginPath(); thX.moveTo(ox - 22, 12); thX.lineTo(ox - 2, -13);
        thX.lineTo(ox + 12, -13); thX.lineTo(ox - 8, 12); thX.closePath(); thX.fill();
      });
      thX.fillStyle = '#0f172a'; thX.fillRect(-10, -8, 20, 8);
      thX.restore();
    } else if (li === 2 || li === 7) { // crown / tiara
      thX.save(); thX.translate(0, -592); thX.rotate(Math.sin(t * 2) * .04);
      thX.fillStyle = li === 2 ? '#fbbf24' : '#bae6fd'; thX.beginPath();
      thX.moveTo(-46, 16); thX.lineTo(-46, -16); thX.lineTo(-22, 2);
      thX.lineTo(0, -30); thX.lineTo(22, 2); thX.lineTo(46, -16);
      thX.lineTo(46, 16); thX.closePath(); thX.fill();
      circ(-30, 6, 6, '#f472b6'); circ(0, 2, 7, '#38bdf8'); circ(30, 6, 6, '#a3e635');
      spark(0, -38, 10, '#fff7ed', .95);
      thX.restore();
    } else { // hair clip: leaf / star / butterfly
      var clipC = li === 3 ? '#22c55e' : li === 4 ? '#facc15' : '#c084fc';
      thX.save(); thX.translate(66, -556); thX.rotate(.4);
      if (li === 5) {
        ell(-13, -6, 15, 10, clipC); ell(13, -6, 15, 10, clipC);
        ell(-11, 9, 12, 8, shade(clipC, .8)); ell(11, 9, 12, 8, shade(clipC, .8));
        rr(-3, -14, 6, 28, 3); thX.fillStyle = '#4c1d95'; thX.fill();
      } else spark(0, 0, 20, clipC, 1);
      thX.restore();
    }
    // ---- face: brows, eyes, nose, blush, mouth
    var mood = Date.now() < thMoodUntil ? thMood : (speaking ? 'talk' : 'warm');
    thX.strokeStyle = '#4a2c1a'; thX.lineWidth = 7; thX.lineCap = 'round';
    var browY = mood === 'excited' || mood === 'laugh' ? -528 : -520;
    [-1, 1].forEach(function (s) {
      thX.beginPath();
      thX.moveTo(s * 52, browY + (mood === 'gentle' ? (s > 0 ? 4 : -2) : 0));
      thX.quadraticCurveTo(s * 34, browY - 11, s * 16, browY - 2); thX.stroke();
    });
    var blink = (t % 3.7) > 3.55;
    var happyEyes = mood === 'laugh' || (hype && mood !== 'gentle');
    [-1, 1].forEach(function (s) {
      var ex2 = s * 34, ey2 = -494;
      if (happyEyes || blink) {
        thX.strokeStyle = '#1f2937'; thX.lineWidth = 7;
        thX.beginPath();
        if (happyEyes) thX.arc(ex2, ey2 + 4, 15, Math.PI * 1.12, Math.PI * 1.88);
        else { thX.moveTo(ex2 - 14, ey2); thX.lineTo(ex2 + 14, ey2); }
        thX.stroke();
      } else {
        ell(ex2, ey2, 16, 19, '#fff');
        var lookX = speaking ? 5 : (state.queue.length ? -5 : Math.sin(t * .8) * 4); /* pass2 look-at caption/queue */
        var lookY = speaking ? 3 : -2;
        circ(ex2 + lookX, ey2 + 1 + lookY, 10.5, shade(L.hair, .55));
        circ(ex2 + lookX, ey2 + 1, 5.5, '#111827');
        circ(ex2 + lookX + 4, ey2 - 4, 3.4, '#fff');
        circ(ex2 + lookX - 3, ey2 + 5, 1.8, '#fff');
        thX.strokeStyle = '#1f2937'; thX.lineWidth = 5;
        thX.beginPath(); thX.arc(ex2, ey2 - 2, 16, Math.PI * 1.08, Math.PI * 1.92); thX.stroke();
        for (var lash = 0; lash < 3; lash++) { // lashes
          var la = Math.PI * (1.18 + lash * .3) + (s > 0 ? .35 : -.35);
          thX.lineWidth = 4; thX.beginPath();
          thX.moveTo(ex2 + Math.cos(la) * 16, ey2 - 2 + Math.sin(la) * 16);
          thX.lineTo(ex2 + Math.cos(la) * 24, ey2 - 2 + Math.sin(la) * 24);
          thX.stroke();
        }
      }
    });
    // nose + freckles + blush
    thX.strokeStyle = 'rgba(160,90,50,.65)'; thX.lineWidth = 4;
    thX.beginPath(); thX.moveTo(2, -478);
    thX.quadraticCurveTo(8, -466, 1, -460); thX.stroke();
    thX.fillStyle = 'rgba(160,90,50,.5)';
    [[-46, -462], [-36, -456], [40, -458], [50, -464]].forEach(function (p) {
      circ(p[0], p[1], 2.4, 'rgba(160,90,50,.5)');
    });
    ell(-58, -456, 17, 10, 'rgba(244,114,182,.55)');
    ell(58, -456, 17, 10, 'rgba(244,114,182,.55)');
    // mouth: lip-sync open amount, smile/laugh shapes by mood
    thMouth += (thMouthT - thMouth) * .45;
    var mo = speaking ? thMouth : 0;
    if (mood === 'laugh' || mood === 'excited') mo = Math.max(mo, .75);
    var mw = 21 + mo * 5, mh = 5 + mo * 21;
    ell(0, -434, mw, mh, '#7f1d3a');
    if (mo > .25) { // tongue + teeth
      ell(0, -434 + mh * .45, mw * .62, mh * .42, '#fb7185');
      rr(-mw * .8, -434 - mh, mw * 1.6, mh * .55, 5);
      thX.fillStyle = '#fff'; thX.fill();
    }
    thX.strokeStyle = '#be185d'; thX.lineWidth = 5;
    thX.beginPath(); thX.arc(0, -440, mw + 3, .3, Math.PI - .3); thX.stroke();
    if (!speaking && mood !== 'laugh') { // resting smile corners
      circ(-mw - 4, -438, 3.5, '#be185d'); circ(mw + 4, -438, 3.5, '#be185d');
    }
    thX.restore();
  }

  function drawBubbles(t, L) {
    // floating chat bubbles for queued viewers (left side)
    var names = state.queue.slice(0, 4);
    names.forEach(function (q, i) {
      var x = 152 + (i % 2) * 52, y = 352 + i * 82 + Math.sin(t * 1.7 + i * 2) * 9;
      var nm = q.viewer ? q.viewer.name : SETTINGS.hostName;
      thX.save();
      rr(x - 62, y - 30, 124, 60, 20);
      thX.fillStyle = 'rgba(255,255,255,.94)'; thX.fill();
      thX.beginPath(); thX.moveTo(x + 34, y + 24); thX.lineTo(x + 62, y + 44);
      thX.lineTo(x + 12, y + 28); thX.closePath(); thX.fill();
      circ(x - 36, y, 19, TikLive.colorFor(nm));
      thX.fillStyle = '#fff'; thX.font = '900 21px system-ui,sans-serif';
      thX.textAlign = 'center'; thX.fillText(nm.charAt(0).toUpperCase(), x - 36, y + 7);
      thX.fillStyle = '#1f2937'; thX.font = '800 20px system-ui,sans-serif';
      thX.textAlign = 'left';
      thX.fillText(nm.slice(0, 7), x - 10, y - 2);
      thX.fillStyle = '#9ca3af'; thX.font = '700 16px system-ui,sans-serif';
      thX.fillText(q.jump ? '⏭️ jump!' : '💬 queued', x - 10, y + 20);
      thX.restore();
    });
    // ambient hearts / notes / sparkles drifting up
    for (var i2 = 0; i2 < 14; i2++) {
      var px = (i2 * 173 + 60) % 980 + 26;
      var py = 720 - ((t * (26 + i2 * 3) + i2 * 97) % 540);
      var a = .25 + .4 * Math.abs(Math.sin(t * 2 + i2));
      if (i2 % 3 === 0) heart(px, py, .8, '#fb7185', a);
      else if (i2 % 3 === 1) spark(px, py, 11, L.accent, a);
      else {
        thX.save(); thX.globalAlpha = a; thX.fillStyle = '#fde68a';
        thX.font = '900 30px system-ui,sans-serif'; thX.textAlign = 'center';
        thX.fillText('♪', px, py); thX.restore();
      }
    }
  }

  function thDraw() {
    var scene = $('th-scene');
    var W = scene.clientWidth, H = scene.clientHeight;
    if (thC.width !== W || thC.height !== H) { thC.width = W; thC.height = H; }
    var t = (Date.now() - thT0) / 1000;
    var L = look();
    var hype = $('th-host').classList.contains('hype');
    thX.clearRect(0, 0, W, H);
    var fy = drawStudio(t, W, H, L, hype);
    drawBubbles(t, L);
    drawNova(t, fy, L, hype);
    drawAudience(t, W, fy, hype);
    // particles
    thParts = thParts.filter(function (p) { return p.life > 0; });
    thParts.forEach(function (p) {
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += 260 / 60;
      p.rot += p.vr / 60; p.life -= .011;
      thX.save(); thX.translate(p.x, p.y); thX.rotate(p.rot);
      thX.globalAlpha = Math.max(0, p.life); thX.fillStyle = p.c;
      if (p.kind === 'heart') { thX.restore(); heart(p.x, p.y, p.r / 9, p.c, Math.max(0, p.life)); }
      else { thX.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); thX.restore(); }
    });
    requestAnimationFrame(thDraw);
  }
  requestAnimationFrame(thDraw);



  // ------------------------------------------------------------ hype
  function addHype(n, ev) {
    state.hype += n;
    if (state.hype >= SETTINGS.hypeTarget) {
      state.hype = 0;
      state.performances++;
      feed.push({ viewer: ev ? ev.viewer : null,
        text: '🔥 HYPE METER FULL — special performance!' });
      setMoment('🔥 Hype meter full — ' + SETTINGS.hostName + ' performs!');
      TikLive.audio.fanfare();
      burst('🔥');
      hypeReaction(3200);
      enqueue({ viewer: ev ? ev.viewer : null, text: '',
        kind: 'performance', jump: true, at: now() }, true);
    }
    renderAll();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ lookIndex: state.lookIndex, hype: state.hype,
      answered: state.answered, linesSpoken: state.linesSpoken,
      talkers: Object.keys(state.talkers).map(function (n) {
        var t = state.talkers[n];
        return { name: n, photoUrl: t.viewer.photoUrl,
          answered: t.answered, gifts: t.gifts };
      }) });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    if (typeof saved.lookIndex === 'number' &&
        SETTINGS.looks[saved.lookIndex]) state.lookIndex = saved.lookIndex;
    state.hype = saved.hype || 0;
    state.answered = saved.answered || 0;
    state.linesSpoken = saved.linesSpoken || 0;
    (saved.talkers || []).forEach(function (t) {
      var talker = ensureTalker({ viewer: { name: t.name, photoUrl: t.photoUrl } });
      talker.answered = t.answered || 0;
      talker.gifts = t.gifts || 0;
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    ensureTalker(ev);
    var name = ev.viewer.name;
    if (SETTINGS.blockedUsers.indexOf(name) !== -1) {
      feed.push({ viewer: ev.viewer, text: '🚫 blocked — comment skipped' });
      return;
    }
    if (SETTINGS.onePendingPerViewer && state.queue.some(function (q) {
      return q.viewer && q.viewer.name === name && q.kind === 'comment';
    })) {
      feed.push({ viewer: ev.viewer, text: '💬 one pending comment each — yours is in the queue!' });
      return;
    }
    if (bannedHit(ev.text)) {
      state.filtered++;
      feed.push({ viewer: ev.viewer, text: '🚫 filtered: “' +
        maskBanned(ev.text) + '” — not spoken' });
      setMoment('🚫 ' + name + "'s comment was filtered — keep it friendly!");
      enqueue({ viewer: ev.viewer, text: ev.text, kind: 'filtered',
        jump: false, at: now() }, false);
      renderAll();
      return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 queued: “' +
      String(ev.text || '').slice(0, 42) + '”' });
    enqueue({ viewer: ev.viewer, text: ev.text, kind: 'comment',
      jump: false, at: now() }, false);
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerHype);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder -= batches * SETTINGS.likesPerHype;
    feed.push({ viewer: ev.viewer, text: '❤️ likes — +' + batches + ' hype! 🔥' });
    setMoment('❤️ ' + ev.viewer.name + "'s likes hype " + SETTINGS.hostName + ' up!');
    TikLive.audio.pop();
    hypeReaction(1600);
    burst('❤️');
    addHype(batches, ev);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var talker = ensureTalker(ev);
    talker.gifts++;
    var tier = TikLive.tier(ev.coins);
    state.lastGifter = { name: ev.viewer.name, tier: tier };
    TikLive.audio.chaChing();
    if (tier === 'small') {
      // Queue jump: move their pending comment to the front, or a
      // thank-you line if they have written none.
      var idx = state.queue.findIndex(function (q) {
        return q.viewer && q.viewer.name === ev.viewer.name &&
          q.kind === 'comment';
      });
      state.queueJumps++;
      if (idx !== -1) {
        var item = state.queue.splice(idx, 1)[0];
        item.jump = true;
        state.queue.unshift(item);
        feed.push({ viewer: ev.viewer, text: '🎁 small gift — ⏭️ jumps to the front of the queue!' });
        setMoment('⏭️ ' + ev.viewer.name + ' jumps the queue!');
      } else {
        feed.push({ viewer: ev.viewer, text: '🎁 small gift — ⏭️ queue-jump thank-you!' });
        setMoment('⏭️ ' + ev.viewer.name + ' jumps the queue!');
        enqueue({ viewer: ev.viewer, text: '', kind: 'jump-thanks',
          jump: true, at: now() }, true);
      }
      burst('⏭️');
      renderAll(); maybeSpeak();
    } else if (tier === 'medium') {
      state.shoutOuts++;
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — 📣 personal shout-out!' });
      setMoment('📣 Shout-out incoming for ' + ev.viewer.name + '!');
      burst('📣');
      hypeReaction(2600);
      enqueue({ viewer: ev.viewer, text: '', kind: 'shoutout',
        jump: true, at: now() }, true);
      addHype(SETTINGS.hypePerMidGift, ev);
    } else {
      // Large gift: switch look immediately, special bit next line.
      state.lookIndex = (state.lookIndex + 1) % SETTINGS.looks.length;
      state.lookSwitches++;
      renderHost();
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — 👗 new look: ' +
        look().hat + ' ' + look().name + '!' });
      setMoment('👗 ' + ev.viewer.name + ' switches ' + SETTINGS.hostName +
        ' to the ' + look().name + ' look!');
      TikLive.audio.fanfare();
      burst('👗');
      hypeReaction(3000);
      enqueue({ viewer: ev.viewer, text: '', kind: 'look',
        jump: true, at: now() }, true);
      addHype(SETTINGS.hypePerLargeGift, ev);
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    ensureTalker(ev);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — name read-out next line! 🎙️' });
    setMoment('🔁 ' + ev.viewer.name + ' shares — ' + SETTINGS.hostName +
      ' will read their name out!');
    TikLive.audio.pop();
    enqueue({ viewer: ev.viewer, text: '', kind: 'share',
      jump: false, at: now() }, true);
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    ensureTalker(ev);
    feed.push({ viewer: ev.viewer, text: '➕ followed — welcome by name! 🎙️' });
    setMoment('➕ ' + ev.viewer.name + ' follows — welcome incoming!');
    TikLive.audio.chaChing();
    enqueue({ viewer: ev.viewer, text: '', kind: 'follow',
      jump: false, at: now() }, true);
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    ensureTalker(ev);
    if (state.pendingJoins.indexOf(ev.viewer.name) === -1) {
      state.pendingJoins.push(ev.viewer.name);
    }
    feed.push({ viewer: ev.viewer, text: '✨ arrived — greeting queued! 🎙️' });
    burst('✨');
    if (!joinTimer) {
      joinTimer = setTimeout(function () {
        joinTimer = null;
        var names = state.pendingJoins.splice(0, state.pendingJoins.length);
        if (!names.length) return;
        var shown = names.slice(0, 3).join(', ');
        var extra = names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '';
        enqueue({ viewer: null, kind: 'welcome', jump: false, at: now(),
          text: 'Welcome, ' + shown + extra + '! Say hi in chat and I will answer you by name!' },
          false);
      }, SETTINGS.joinBatchMs);
    }
    renderAll();
  });

  // ------------------------------------------------------------ loops
  setInterval(function () {
    if (!TikLive.isConnected()) return; // queue persists through a blip
    // Idle filler: the host never dead-airs.
    if (!state.speaking && !state.queue.length &&
        now() - lastSpokeEndAt >= SETTINGS.idleFillerMs) {
      var line = IDLE_LINES[idleIdx % IDLE_LINES.length];
      idleIdx++;
      enqueue({ viewer: null, text: line, kind: 'idle',
        jump: false, at: now() }, false);
      return;
    }
    renderHud();
  }, 300);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderHost();
  renderAll();
  feed.push({ viewer: null, text: '🎙️ ' + SETTINGS.hostName +
    ' is live! Comment anything and she answers you by name!' });
  enqueue({ viewer: null, kind: 'idle', jump: false, at: now(),
    text: 'Hey everyone, I am ' + SETTINGS.hostName +
      ', your host! Comment anything and I will answer you by name!' }, false);

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'hi Nova, love the show!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'what is your favourite song?' }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'you are amazing!' }, delayMs: 900 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'tell us a joke' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'you are stupid' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'hello from Toronto!' }, delayMs: 900 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        hostName: SETTINGS.hostName,
        speaking: !!state.speaking,
        currentKind: state.speaking ? state.speaking.item.kind : null,
        currentName: state.speaking && state.speaking.item.viewer
          ? state.speaking.item.viewer.name : null,
        queue: state.queue.map(function (q) {
          return { name: q.viewer ? q.viewer.name : SETTINGS.hostName,
            kind: q.kind, jump: !!q.jump };
        }),
        queueCap: SETTINGS.queueCap,
        lookIndex: state.lookIndex, lookName: look().name,
        lookCount: SETTINGS.looks.length,
        hype: state.hype, hypeTarget: SETTINGS.hypeTarget,
        answered: state.answered, linesSpoken: state.linesSpoken,
        filtered: state.filtered,
        queueJumps: state.queueJumps, shoutOuts: state.shoutOuts,
        lookSwitches: state.lookSwitches, performances: state.performances,
        lastLine: state.lastLine, lastGifter: state.lastGifter,
        talkers: Object.keys(state.talkers).map(function (n) {
          var t = state.talkers[n];
          return { name: n, answered: t.answered, gifts: t.gifts };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      speechToken++;
      state = freshState();
      lastSpokeEndAt = now();
      if (joinTimer) { clearTimeout(joinTimer); joinTimer = null; }
      $('th-caption-who').textContent = '🎙️ ' + SETTINGS.hostName;
      $('th-caption-comment').textContent = 'Waiting for your comment…';
      $('th-caption-answer').innerHTML = '';
      $('th-last').textContent = '🎙️ No comments answered yet — be the first ' +
        SETTINGS.hostName + ' talks to!';
      store.clear();
      renderHost();
      setMoment('🎙️ ' + SETTINGS.hostName + ' never dead-airs — ask her anything in chat!');
      renderAll();
    }
  });
})();

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "th-scene", "cta": "th-cta", "board": "th-leaderboard", "colors": ["#f472b6", "#fbbf24", "#a78bfa", "#ffffff", "#38bdf8"], "shape": "heart", "scale": 659, "combo": "💬 CHAT STREAK", "prompt": "💬 Comment anything — <b>Nova</b> reads your name and answers!<small>🎁 gifts jump the queue + shout-out + new look · ❤️ likes fill the hype meter</small>", "teach": ["💬 Comment — Nova reads your name out loud", "🎁 A gift jumps the queue and changes her look!", "❤️ Likes fill hype — full meter = she goes wild!"], "giftText": {"small": "🎁 {name} gets a shout-out!", "medium": "⏭️ {name} JUMPS THE QUEUE!", "large": "👑 {name}: VIP SHOUT-OUT + NEW LOOK!"}, "socialText": {"share": "🔁 {name} shared the LIVE!", "follow": "💖 {name} followed Nova!"},hero:function(s){return ['🔥 HYPE METER',s.hype,' / '+s.hypeTarget,s.speaking?('🎙️ talking to '+(s.currentName||'chat')):'🎙️ waiting for your comment']},tension:function(s){if(s.hype>=s.hypeTarget*0.85)return '🔥 HYPE ALMOST FULL — NOVA IS ABOUT TO POP OFF!';if(s.queue.length>=4)return '💬 '+s.queue.length+' PEOPLE IN THE QUEUE — GIFTS JUMP IT!';if(s.queue.length===0&&!s.speaking)return '🎙️ NOVA IS WAITING — BE THE FIRST COMMENT!';return null},recap:function(p,s){if(p.hype<s.hypeTarget&&s.hype>=s.hypeTarget)return '🔥 RECAP: HYPE MAXED! '+s.answered+' comments answered · '+s.shoutOuts+' shout-outs · look: '+s.lookName;if(p.lookIndex!==s.lookIndex)return '✨ RECAP: Nova switched to the '+s.lookName+' look! '+s.answered+' answered so far';return null}};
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

