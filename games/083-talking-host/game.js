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
  function setMouth(open) {
    var m = document.getElementById('th-mouth');
    if (m) m.classList.toggle('open', !!open);
  }

  // ------------------------------------------------------------ rendering
  function hostSVG() {
    var L = look();
    return '<svg class="th-host-svg" viewBox="0 0 300 350" aria-hidden="true">' +
      '<ellipse cx="150" cy="332" rx="96" ry="15" fill="rgba(0,0,0,.35)"/>' +
      '<path d="M70 350 q6 -96 80 -104 q74 8 80 104 z" fill="' + L.outfit + '"/>' +
      '<path d="M118 252 l32 44 l32 -44 l-14 -10 l-18 22 l-18 -22 z" fill="' + L.accent + '"/>' +
      '<g class="th-arm-wave"><rect x="196" y="150" width="26" height="104" rx="13" fill="' + L.outfit + '" transform="rotate(-38 209 202)"/>' +
      '<circle cx="252" cy="128" r="19" fill="' + L.skin + '"/></g>' +
      '<rect x="72" y="196" width="26" height="96" rx="13" fill="' + L.outfit + '" transform="rotate(16 85 244)"/>' +
      '<circle cx="66" cy="292" r="17" fill="' + L.skin + '"/>' +
      '<rect x="132" y="196" width="36" height="52" rx="14" fill="' + L.skin + '"/>' +
      '<ellipse cx="150" cy="128" rx="76" ry="88" fill="' + L.skin + '"/>' +
      '<path d="M72 128 q-8 -104 78 -108 q86 4 78 108 q2 58 -16 84 q6 -74 -18 -96 q-44 -34 -88 0 q-24 22 -18 96 q-18 -26 -16 -84z" fill="' + L.hair + '"/>' +
      '<ellipse class="th-eye" cx="120" cy="128" rx="10" ry="13" fill="#1f2937"/>' +
      '<ellipse class="th-eye" cx="180" cy="128" rx="10" ry="13" fill="#1f2937"/>' +
      '<circle cx="123" cy="123" r="3.5" fill="#fff"/><circle cx="183" cy="123" r="3.5" fill="#fff"/>' +
      '<path d="M104 106 q16 -10 32 -2 M164 104 q16 -8 32 2" stroke="#374151" stroke-width="6" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="98" cy="162" rx="15" ry="9" fill="rgba(244,114,182,.55)"/>' +
      '<ellipse cx="202" cy="162" rx="15" ry="9" fill="rgba(244,114,182,.55)"/>' +
      '<ellipse id="th-mouth" class="th-mouth" cx="150" cy="178" rx="17" ry="6" fill="#9d174d"/>' +
      '<text x="216" y="52" font-size="52">' + L.hat + '</text>' +
      '<rect x="196" y="286" width="14" height="52" rx="7" fill="#111827" transform="rotate(24 203 312)"/>' +
      '<circle cx="222" cy="278" r="21" fill="#374151"/><circle cx="222" cy="278" r="21" fill="none" stroke="' + L.accent + '" stroke-width="4"/>' +
      '</svg>';
  }
  function renderHost() {
    $('th-host').innerHTML = hostSVG();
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
