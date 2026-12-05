/* AI Quiz Show — a TV trivia studio. The "AI host" is a built-in,
   original question bank + template host lines (NO external AI API —
   see README deviation). Chat answers A/B/C/D, fastest correct wins
   most, gifts are jokers: 50/50, extra time, double points. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '091-ai-quiz-show',
    // No join keyword (suggested default): answering A/B/C/D enters you.
    questionsPerGame: 3,          // TEST-SHORTENED (real stream: 10)
    introMs: 1400,                // "get ready" card before Q1
    answerMs: 3200,               // TEST-SHORTENED (real stream: 20000)
    revealMs: 1100,               // TEST-SHORTENED (real stream: 5000,
                                  // prompt suggests ~15s celebration)
    ceremonyMs: 6000,             // winner screen (real: 10000)
    pointsPerCorrect: 100,        // suggested default
    speedBonusMax: 50,            // fastest correct earns up to +50
    speedBonusEnabled: true,
    // Gift jokers (suggested defaults — source names no gifts).
    smallGiftJoker: 'fifty',      // small = 50/50 for the gifter;
                                  // flip to 'double' to swap small/large
    largeGiftJoker: 'double',     // large = double next correct;
                                  // flip to 'fifty' to swap small/large
    extraTimeMs: 1000,            // medium gift (real stream: 10000)
    likesPerTimeBonus: 100,       // every 100 likes…
    likeTimeBonusMs: 500,         // …adds time (real stream: 5000)
    followGrantsFifty: true,      // follow = one free 50/50 joker
    tieMode: 'shared',            // 'shared' win | 'suddenDeath' extra Q
    hostVoice: false,             // speechSynthesis host (streamer toggle;
                                  // off by default so OBS stays silent)
    category: 'mixed',            // 'mixed' or a category name below
    shuffleQuestions: false,      // deterministic order (true = shuffled)
    botAnswers: true,             // empty room: studio bots answer so the
    botDelayMs: 1800,             // screen is never static; real answers
    botNames: ['StudioBot Mia', 'StudioBot Rex', 'StudioBot Ada'],
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  // Built-in original question bank (editable): q, 4 options, correct
  // index, category. 32 questions across general/sport/music/science.
  var QUESTIONS = [
    { q: 'Which planet is known as the Red Planet?', o: ['Venus', 'Mars', 'Jupiter', 'Mercury'], a: 1, c: 'science' },
    { q: 'How many sides does a hexagon have?', o: ['Five', 'Seven', 'Six', 'Eight'], a: 2, c: 'general' },
    { q: 'Which ocean is the largest on Earth?', o: ['Atlantic', 'Indian', 'Arctic', 'Pacific'], a: 3, c: 'general' },
    { q: 'In soccer, how many players does each team field?', o: ['11', '9', '10', '12'], a: 0, c: 'sport' },
    { q: 'Which instrument has 88 keys?', o: ['Guitar', 'Piano', 'Violin', 'Flute'], a: 1, c: 'music' },
    { q: 'What is the chemical symbol for gold?', o: ['Ag', 'Fe', 'Au', 'Pb'], a: 2, c: 'science' },
    { q: 'Which country is home to the kangaroo?', o: ['Brazil', 'India', 'Kenya', 'Australia'], a: 3, c: 'general' },
    { q: 'How many minutes are in a full day?', o: ['1440', '1240', '1600', '720'], a: 0, c: 'general' },
    { q: 'Which sport uses a shuttlecock?', o: ['Squash', 'Badminton', 'Tennis', 'Cricket'], a: 1, c: 'sport' },
    { q: 'Who painted the Mona Lisa?', o: ['Van Gogh', 'Picasso', 'Da Vinci', 'Rembrandt'], a: 2, c: 'general' },
    { q: 'What gas do plants absorb from the air?', o: ['Oxygen', 'Nitrogen', 'Helium', 'Carbon dioxide'], a: 3, c: 'science' },
    { q: 'How many strings does a standard guitar have?', o: ['Six', 'Four', 'Five', 'Seven'], a: 0, c: 'music' },
    { q: 'Which is the longest river in the world?', o: ['Amazon', 'Nile', 'Yangtze', 'Mississippi'], a: 1, c: 'general' },
    { q: 'In which year did humans first land on the Moon?', o: ['1959', '1975', '1969', '1981'], a: 2, c: 'science' },
    { q: 'Which team sport is played with an oval ball?', o: ['Baseball', 'Hockey', 'Basketball', 'Rugby'], a: 3, c: 'sport' },
    { q: 'What is the capital of Japan?', o: ['Tokyo', 'Seoul', 'Beijing', 'Bangkok'], a: 0, c: 'general' },
    { q: 'Which note comes after "do" in solfege?', o: ['Mi', 'Re', 'Fa', 'Sol'], a: 1, c: 'music' },
    { q: 'At what temperature does water boil at sea level?', o: ['90°C', '80°C', '100°C', '120°C'], a: 2, c: 'science' },
    { q: 'How many continents are there on Earth?', o: ['Five', 'Six', 'Eight', 'Seven'], a: 3, c: 'general' },
    { q: 'Which athlete is famous for the "100m sprint" world record?', o: ['Usain Bolt', 'Mo Farah', 'Carl Lewis', 'Tyson Gay'], a: 0, c: 'sport' },
    { q: 'Which metal is liquid at room temperature?', o: ['Iron', 'Mercury', 'Copper', 'Tin'], a: 1, c: 'science' },
    { q: 'What is the main ingredient in guacamole?', o: ['Tomato', 'Onion', 'Avocado', 'Pepper'], a: 2, c: 'general' },
    { q: 'Which composer wrote the "Moonlight Sonata"?', o: ['Mozart', 'Bach', 'Chopin', 'Beethoven'], a: 3, c: 'music' },
    { q: 'How many legs does a spider have?', o: ['Eight', 'Six', 'Ten', 'Four'], a: 0, c: 'science' },
    { q: 'Which desert is the largest hot desert?', o: ['Gobi', 'Sahara', 'Mojave', 'Kalahari'], a: 1, c: 'general' },
    { q: 'In tennis, what is a score of zero called?', o: ['Nil', 'Duck', 'Love', 'Ace'], a: 2, c: 'sport' },
    { q: 'Which organ pumps blood around the body?', o: ['Liver', 'Lung', 'Kidney', 'Heart'], a: 3, c: 'science' },
    { q: 'What colour do you get mixing blue and yellow paint?', o: ['Green', 'Purple', 'Orange', 'Brown'], a: 0, c: 'general' },
    { q: 'Which band released the album "Abbey Road"?', o: ['Queen', 'The Beatles', 'ABBA', 'Led Zeppelin'], a: 1, c: 'music' },
    { q: 'How many rings are on the Olympic flag?', o: ['Four', 'Six', 'Five', 'Seven'], a: 2, c: 'sport' },
    { q: 'Which force keeps us on the ground?', o: ['Magnetism', 'Friction', 'Inertia', 'Gravity'], a: 3, c: 'science' },
    { q: 'What is the smallest prime number?', o: ['Two', 'One', 'Three', 'Zero'], a: 0, c: 'general' }
  ];
  var LETTERS = ['A', 'B', 'C', 'D'];
  var HOST_ASK = ['Here we go, chat — lock in your answer!', 'Think fast, type your letter!', 'No pressure… only the whole studio watching!', 'A, B, C or D — what is it going to be?'];
  var HOST_RIGHT = ['The studio erupts — that is correct!', 'Spot on! The crowd goes wild!', 'Yes! Sharp brains in this chat!'];
  var HOST_WRONG = ['Ooh, the trap answer claimed many!', 'So close, yet so far!', 'The studio gasps — not that one!'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'intro',           // intro -> question -> reveal -> … -> ceremony
      gameNumber: 1,
      qIndex: 0,                // questions asked this game
      question: null,
      answers: {},              // name -> {letter, at, viewer}
      scores: {},               // name -> points (this game)
      viewers: {},
      fifty: {},                // name -> 50/50 jokers held
      doubleNext: {},           // name -> true
      eliminated: [],           // letters eliminated publicly this question
      phaseEndsAt: 0, questionStartedAt: 0, questionMs: SETTINGS.answerMs,
      bankedTimeMs: 0,          // extra time gifted between questions
      suddenDeath: false,
      winners: [],
      likeBank: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      gamesPlayed: 0,           // persisted
      paused: false, pausedRemaining: 0
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('q-feed').appendChild(feed.root);
  $('q-board').appendChild(board.root);
  var saved = store.load(24 * 3600 * 1000);
  if (saved && typeof saved.gamesPlayed === 'number') state.gamesPlayed = saved.gamesPlayed;

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function esc(s) { return TikLive.escapeHtml(s); }
  function setMoment(t) { $('q-moment').textContent = t; }
  function setLast(t) { $('q-last').textContent = t; }
  function hostSay(line, speak) {
    $('q-host-line').textContent = line;
    if (speak && SETTINGS.hostVoice && window.speechSynthesis) {
      try {
        var u = new SpeechSynthesisUtterance(line);
        u.rate = 1.05; window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch (e) { /* voice is optional, never break the show */ }
    }
  }
  function burst(emoji) {
    var fx = $('q-fx');
    for (var i = 0; i < 8; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'q-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (6 + Math.random() * 40) + '%';
          s.style.fontSize = (40 + Math.random() * 40) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }
  function remember(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(ev.viewer.name) };
    if (!(ev.viewer.name in state.scores)) state.scores[ev.viewer.name] = 0;
  }
  function sortedScores() {
    return Object.keys(state.scores).map(function (n) {
      var v = state.viewers[n] || { name: n, photoUrl: '' };
      return { name: n, photoUrl: v.photoUrl, color: TikLive.colorFor(n), value: state.scores[n] };
    }).sort(function (a, b) { return b.value - a.value || a.name.localeCompare(b.name); });
  }
  function questionPool() {
    var pool = QUESTIONS.filter(function (q) {
      return SETTINGS.category === 'mixed' || q.c === SETTINGS.category;
    });
    return pool.length ? pool : QUESTIONS;
  }
  function pickQuestion() {
    var pool = questionPool();
    if (SETTINGS.shuffleQuestions) return pool[Math.floor(Math.random() * pool.length)];
    var base = (state.gameNumber - 1) * SETTINGS.questionsPerGame;
    return pool[(base + state.qIndex) % pool.length];
  }

  // ------------------------------------------------------------ flow
  function startGame() {
    state.phase = 'intro';
    state.qIndex = 0; state.scores = {}; state.answers = {};
    state.suddenDeath = false; state.winners = []; state.bankedTimeMs = 0;
    $('q-ceremony').className = 'hidden';
    state.phaseEndsAt = now() + SETTINGS.introMs;
    hostSay('Welcome to AI Quiz Show! ' + SETTINGS.questionsPerGame + ' questions — type A, B, C or D!', true);
    setMoment('🎙️ Get ready — first question incoming!');
    setLast('🎙️ Game ' + state.gameNumber + ' — answer fast, score big!');
    render();
  }
  function startQuestion() {
    state.question = pickQuestion();
    state.qIndex++;
    state.phase = 'question';
    state.answers = {}; state.eliminated = [];
    state.questionMs = SETTINGS.answerMs + state.bankedTimeMs;
    state.bankedTimeMs = 0;
    state.questionStartedAt = now();
    state.phaseEndsAt = now() + state.questionMs;
    hostSay(HOST_ASK[(state.qIndex - 1) % HOST_ASK.length], true);
    setMoment('💬 Type A, B, C or D — first answer counts!');
    setLast('❓ Q' + state.qIndex + ': ' + state.question.q);
    TikLive.audio.pop();
    render();
    if (SETTINGS.botAnswers) {
      setTimeout(function () {
        if (state.phase !== 'question') return;
        var real = Object.keys(state.answers).filter(function (n) {
          return SETTINGS.botNames.indexOf(n) < 0;
        }).length;
        if (real >= 1) return; // real chat is playing; bots stand down
        SETTINGS.botNames.forEach(function (n, i) {
          var letter = LETTERS[(state.question.a + i) % 4];
          answer({ viewer: { name: n, photoUrl: '' } }, letter, true);
        });
      }, SETTINGS.botDelayMs);
    }
  }
  function reveal() {
    state.phase = 'reveal';
    state.phaseEndsAt = now() + SETTINGS.revealMs;
    var q = state.question, correct = LETTERS[q.a];
    var counts = [0, 0, 0, 0], fastest = null;
    Object.keys(state.answers).forEach(function (n) {
      var ans = state.answers[n];
      counts[LETTERS.indexOf(ans.letter)]++;
      if (ans.letter === correct) {
        var frac = Math.max(0, 1 - (ans.at - state.questionStartedAt) / state.questionMs);
        var pts = SETTINGS.pointsPerCorrect +
          (SETTINGS.speedBonusEnabled ? Math.round(SETTINGS.speedBonusMax * frac) : 0);
        if (state.doubleNext[n]) { pts *= 2; delete state.doubleNext[n]; }
        ans.points = pts;
        state.scores[n] = (state.scores[n] || 0) + pts;
        if (!fastest || ans.at < fastest.at) fastest = { name: n, at: ans.at, points: pts };
      } else { ans.points = 0; }
    });
    var mostPicked = counts.indexOf(Math.max.apply(null, counts));
    var right = counts[q.a], total = counts.reduce(function (a, b) { return a + b; }, 0);
    artMood = right > 0 ? 'happy' : 'sad';
    if (right > 0) { hostSay(HOST_RIGHT[state.qIndex % HOST_RIGHT.length] + ' Answer: ' + correct + ' — ' + q.o[q.a] + '!', true); TikLive.audio.chaChing(); burst('🎉'); }
    else { hostSay(HOST_WRONG[state.qIndex % HOST_WRONG.length] + ' It was ' + correct + ' — ' + q.o[q.a] + '.', true); TikLive.audio.sad(); }
    setMoment('✅ Correct: ' + correct + ') ' + q.o[q.a] + ' — ' + right + '/' + total + ' got it' +
      (fastest ? ' · ⚡ fastest: ' + fastest.name + ' +' + fastest.points : ''));
    setLast('✅ Q' + state.qIndex + ' answer ' + correct + ' — ' +
      (mostPicked !== q.a && total ? 'most picked wrong: ' + LETTERS[mostPicked] + ' 😱' : 'chat nailed it!'));
    feed.push({ text: '✅ Answer ' + correct + ') ' + q.o[q.a] + ' (' + right + '/' + total + ' correct)' });
    render();
  }
  function endGame() {
    var rows = sortedScores().filter(function (r) { return r.value > 0; });
    var top = rows.length ? rows[0].value : 0;
    var tied = rows.filter(function (r) { return r.value === top; });
    if (SETTINGS.tieMode === 'suddenDeath' && tied.length > 1 && !state.suddenDeath) {
      state.suddenDeath = true;
      hostSay('A tie at the top! Sudden-death question decides it!', true);
      setLast('⚡ TIE — sudden-death question incoming!');
      startQuestion();
      return;
    }
    state.phase = 'ceremony';
    state.winners = tied.map(function (r) { return r.name; });
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    state.gamesPlayed++;
    store.save({ gamesPlayed: state.gamesPlayed });
    var names = state.winners.length ? state.winners.join(' & ') : 'Nobody';
    $('q-ceremony-title').textContent = state.winners.length > 1 ? '🤝 SHARED WIN!' : '🏆 ' + names.toUpperCase() + ' WINS!';
    $('q-ceremony-face').innerHTML = state.winners.length
      ? TikLive.avatarHTML(state.viewers[state.winners[0]] || { name: state.winners[0] }, 150) : '🎙️';
    $('q-ceremony-sub').textContent = state.winners.length
      ? names + ' — ' + top + ' points over ' + state.qIndex + ' questions!'
      : 'No correct answers this game — chat, redeem yourselves next round!';
    $('q-ceremony-stand').innerHTML = rows.slice(0, 3).map(function (r, i) {
      return '<div class="q-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="q-stand-medal">' + ['🥇', '🥈', '🥉'][i] + '</span>' +
        TikLive.avatarHTML(r, 72) +
        '<span class="q-stand-name">' + esc(r.name) + '</span>' +
        '<span class="q-stand-pts">' + r.value + ' pts</span></div>';
    }).join('');
    $('q-ceremony').className = '';
    hostSay('And our champion is… ' + names + '!', true);
    setLast('🏆 ' + names + ' takes the crown with ' + top + ' pts!');
    TikLive.audio.fanfare(); burst('🏆'); artBurst();
    render();
  }
  function tick() {
    if (!state.paused && TikLive.isConnected()) {
      if (state.phase === 'intro' && now() >= state.phaseEndsAt) startQuestion();
      else if (state.phase === 'question' && now() >= state.phaseEndsAt) reveal();
      else if (state.phase === 'reveal' && now() >= state.phaseEndsAt) {
        if (state.suddenDeath || state.qIndex >= SETTINGS.questionsPerGame) endGame();
        else startQuestion();
      } else if (state.phase === 'ceremony' && now() >= state.phaseEndsAt) {
        state.gameNumber++; startGame();
      }
    }
    renderTimer();
  }
  setInterval(tick, 120);
  setInterval(function () { store.save({ gamesPlayed: state.gamesPlayed }); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ answers + jokers
  function parseAnswer(text) {
    var t = String(text || '').trim().toUpperCase();
    if (!state.question) return null;
    var m = t.match(/^([ABCD])(?:\b|[).:!\s]|$)/);
    if (m) return m[1];
    for (var i = 0; i < 4; i++) {
      if (t === state.question.o[i].toUpperCase()) return LETTERS[i];
    }
    return null;
  }
  function answer(ev, letter, isBot) {
    if (state.phase !== 'question') return false;
    var name = ev.viewer.name;
    remember(ev);
    if (state.answers[name]) return false; // first answer counts
    state.answers[name] = { letter: letter, at: now(), viewer: ev.viewer };
    if (!isBot) {
      feed.push({ viewer: ev.viewer, text: 'answered ' + letter + ' 🙋' });
      TikLive.audio.beep(620 + LETTERS.indexOf(letter) * 90, 70);
    }
    render();
    return true;
  }
  function useFifty(ev) {
    var name = ev.viewer.name;
    remember(ev);
    if (state.phase !== 'question' || !state.question) {
      feed.push({ viewer: ev.viewer, text: '🃏 50/50 saved for the next question' });
      return;
    }
    if (state.answers[name]) {
      feed.push({ viewer: ev.viewer, text: '🃏 already answered — 50/50 kept for later' });
      return;
    }
    if (!state.fifty[name]) {
      feed.push({ viewer: ev.viewer, text: '🃏 no 50/50 held — small gift or follow earns one!' });
      return;
    }
    state.fifty[name]--;
    // Public screen: eliminated letters are announced to the studio,
    // credited to the holder (a private hint is impossible on stream).
    var wrong = LETTERS.filter(function (L, i) { return i !== state.question.a; });
    state.eliminated = wrong.slice(0, 2);
    feed.push({ viewer: ev.viewer, text: '🃏 50/50! Not ' + state.eliminated.join(' or ') + ' — ' + name + ' narrows it down!' });
    setMoment('🃏 ' + name + ' used 50/50 — it is NOT ' + state.eliminated.join(' or ') + '!');
    TikLive.audio.pop(); burst('🃏');
    render();
  }
  function addTime(ms, why, ev) {
    if (state.phase === 'question') {
      state.phaseEndsAt += ms; state.questionMs += ms;
      feed.push({ viewer: ev && ev.viewer, text: '⏱️ +' + Math.round(ms / 1000) + 's ' + why });
      setMoment('⏱️ +' + Math.round(ms / 1000) + ' seconds ' + why + '!');
    } else {
      state.bankedTimeMs += ms; // never drop a paid gift: bank it
      feed.push({ viewer: ev && ev.viewer, text: '⏱️ +' + Math.round(ms / 1000) + 's banked for the next question ' + why });
    }
    TikLive.audio.chaChing();
    render();
  }
  function grantJoker(ev, kind) {
    remember(ev);
    var name = ev.viewer.name;
    if (kind === 'fifty') {
      state.fifty[name] = (state.fifty[name] || 0) + 1;
      feed.push({ viewer: ev.viewer, text: '🃏 earned a 50/50 joker — type JOKER to use it!' });
      setMoment('🃏 ' + name + ' holds a 50/50 — type JOKER!');
    } else {
      state.doubleNext[name] = true;
      feed.push({ viewer: ev.viewer, text: '✖️2 DOUBLE POINTS armed for the next correct answer!' });
      setMoment('✖️2 ' + name + ' — next correct answer scores double!');
    }
    TikLive.audio.chaChing(); burst(kind === 'fifty' ? '🃏' : '✖️');
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var t = String(ev.text || '').trim().toUpperCase();
    if (t === 'JOKER' || t === '50/50' || t === '5050') { useFifty(ev); return; }
    var letter = parseAnswer(ev.text);
    if (letter && state.phase === 'question') {
      if (!answer(ev, letter)) {
        feed.push({ viewer: ev.viewer, text: 'already locked in — first answer counts 🔒' });
      }
    } else if (letter) {
      feed.push({ viewer: ev.viewer, text: 'answers open on the next question 🎙️' });
    } else {
      remember(ev);
      feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 40) });
    }
    render();
  });
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    state.totalLikes += batch;
    state.likeBank += batch;
    while (state.likeBank >= SETTINGS.likesPerTimeBonus) {
      state.likeBank -= SETTINGS.likesPerTimeBonus;
      addTime(SETTINGS.likeTimeBonusMs, 'from likes ❤️', null);
    }
    render();
  });
  TikLive.on('like', function (ev) { remember(ev); likeMeter.add(ev.count || 1); });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    if (tier === 'small') grantJoker(ev, SETTINGS.smallGiftJoker);
    else if (tier === 'large') grantJoker(ev, SETTINGS.largeGiftJoker);
    else addTime(SETTINGS.extraTimeMs, 'from ' + ev.viewer.name + "'s gift 🎁", ev);
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    remember(ev);
    if (SETTINGS.followGrantsFifty) {
      state.fifty[ev.viewer.name] = (state.fifty[ev.viewer.name] || 0) + 1;
      feed.push({ viewer: ev.viewer, text: '➕ followed — free 50/50 joker earned! 🃏' });
      setMoment('➕ ' + ev.viewer.name + ' followed — free 50/50, type JOKER!');
    }
    TikLive.audio.pop(); burst('➕');
    render();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    remember(ev);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the show — hype burst! 🎉' });
    setMoment('🔁 ' + ev.viewer.name + ' shared — studio hype!');
    TikLive.audio.pop(); burst('🎉');
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    remember(ev);
    feed.push({ viewer: ev.viewer, text: '👋 joined the studio — type A, B, C or D!' });
    render();
  });
  // Streamer controls: Space pause/resume, N skip, R reset game.
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') {
      e.preventDefault();
      if (state.paused) { state.paused = false; state.phaseEndsAt = now() + state.pausedRemaining; setMoment('▶️ Show resumed'); }
      else { state.paused = true; state.pausedRemaining = Math.max(0, state.phaseEndsAt - now()); setMoment('⏸️ Paused — streamer talking'); }
    } else if (e.key === 'n' || e.key === 'N') {
      if (state.phase === 'question') reveal();
      else if (state.phase === 'reveal') state.phaseEndsAt = now();
    } else if (e.key === 'r' || e.key === 'R') { reset(); }
  });

  // ------------------------------------------------------------ render
  function renderTimer() {
    var remain = state.paused ? state.pausedRemaining : Math.max(0, state.phaseEndsAt - now());
    $('q-timer').textContent = state.phase === 'question' ? Math.ceil(remain / 1000) + 's' : '–';
    var pct = state.phase === 'question' && state.questionMs > 0
      ? Math.max(0, Math.min(100, remain / state.questionMs * 100)) : 0;
    $('q-timerfill').style.width = pct + '%';
    $('q-timerfill').className = remain < 5000 && state.phase === 'question' ? 'low' : '';
  }
  function render() {
    $('q-num').textContent = state.phase === 'intro' ? '–' :
      Math.min(state.qIndex, SETTINGS.questionsPerGame) + ' / ' + SETTINGS.questionsPerGame +
      (state.suddenDeath ? ' ⚡' : '');
    $('q-answers').textContent = Object.keys(state.answers).length;
    var rows = sortedScores();
    $('q-leader').textContent = rows.length && rows[0].value > 0
      ? rows[0].name + ' ' + rows[0].value : '—';
    board.render(rows.filter(function (r) { return r.value > 0; }));
    if (state.question && state.phase !== 'intro') {
      $('q-cat').textContent = state.question.c.toUpperCase() +
        (state.suddenDeath ? ' · ⚡ SUDDEN DEATH' : '');
      $('q-question').textContent = state.question.q;
    }
    var counts = [0, 0, 0, 0], chips = [[], [], [], []];
    Object.keys(state.answers).forEach(function (n) {
      var i = LETTERS.indexOf(state.answers[n].letter);
      counts[i]++; chips[i].push(state.answers[n].viewer);
    });
    var total = Math.max(1, counts.reduce(function (a, b) { return a + b; }, 0));
    var tiles = $('q-tiles');
    tiles.innerHTML = '';
    if (state.question) {
      state.question.o.forEach(function (opt, i) {
        var L = LETTERS[i];
        var d = document.createElement('div');
        d.className = 'q-tile t' + i +
          (state.eliminated.indexOf(L) >= 0 && state.phase === 'question' ? ' eliminated' : '') +
          (state.phase === 'reveal' || state.phase === 'ceremony'
            ? (i === state.question.a ? ' correct' : ' dim') : '');
        d.innerHTML = '<span class="q-letter">' + L + '</span>' +
          '<span class="q-shape">' + ['▲', '●', '■', '◆'][i] + '</span>' +
          '<span class="q-opt">' + esc(opt) + '</span>' +
          '<span class="q-dist"><span class="q-dist-fill" style="width:' +
            Math.round(counts[i] / total * 100) + '%"></span></span>' +
          '<span class="q-pct">' + (counts[i] ? Math.round(counts[i] / total * 100) + '%' : '') + '</span>' +
          '<span class="q-chips">' + chips[i].slice(0, 5).map(function (v) {
            return TikLive.avatarHTML(v, 34);
          }).join('') + '</span>';
        tiles.appendChild(d);
      });
    }
    renderTimer();
  }

  function reset() {
    var games = state.gamesPlayed;
    state = freshState();
    state.gamesPlayed = games;
    startGame();
  }

  // ------------------------------------------------------------ art (presentation only)
  var artMood = 'wave', artConfetti = [];
  function artBurst() {
    var cols = ['#facc15', '#fb7185', '#38bdf8', '#4ade80', '#c084fc', '#fff'];
    for (var i = 0; i < 70; i++) artConfetti.push({
      x: Math.random() * 1032, y: -30 - Math.random() * 320,
      vx: (Math.random() - .5) * 2.6, vy: 2.2 + Math.random() * 3.6,
      s: 8 + Math.random() * 12, r: Math.random() * 6.28, vr: (Math.random() - .5) * .32,
      c: cols[i % cols.length], life: 1 });
  }
  function qrr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function qcirc(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 6.29); c.fill(); }
  function qell(c, x, y, rx, ry, col) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 6.29); c.fill(); }
  function qlimb(c, x1, y1, x2, y2, w, col) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  function qseed(i, k) { var v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }

  // The AI host: a bow-tied robot presenter. mood: wave|think|happy|sad|celebrate
  function drawHost(c, cx, baseY, s, t, mood) {
    var bob = Math.sin(t / 420) * 4 * s;
    var hy = baseY - 252 * s + bob; // head centre
    qell(c, cx, baseY + 6 * s, 92 * s, 15 * s, 'rgba(0,0,0,.35)');
    // legs + shoes behind podium
    qlimb(c, cx - 26 * s, baseY - 66 * s, cx - 30 * s, baseY - 12 * s, 24 * s, '#1e293b');
    qlimb(c, cx + 26 * s, baseY - 66 * s, cx + 30 * s, baseY - 12 * s, 24 * s, '#0f172a');
    qell(c, cx - 36 * s, baseY - 8 * s, 24 * s, 9 * s, '#111827');
    qell(c, cx + 36 * s, baseY - 8 * s, 24 * s, 9 * s, '#111827');
    // torso: navy suit, white shirt, gold buttons
    var tg = c.createLinearGradient(cx, hy + 62 * s, cx, baseY - 52 * s);
    tg.addColorStop(0, '#3730a3'); tg.addColorStop(1, '#1e1b4b');
    c.fillStyle = tg; qrr(c, cx - 62 * s, hy + 58 * s, 124 * s, 128 * s, 30 * s); c.fill();
    c.fillStyle = '#f8fafc'; c.beginPath();
    c.moveTo(cx - 30 * s, hy + 62 * s); c.lineTo(cx + 30 * s, hy + 62 * s); c.lineTo(cx, hy + 140 * s); c.closePath(); c.fill();
    c.fillStyle = '#facc15';
    qcirc(c, cx - 40 * s, hy + 112 * s, 6 * s, '#facc15'); qcirc(c, cx + 40 * s, hy + 112 * s, 6 * s, '#facc15');
    qcirc(c, cx - 40 * s, hy + 142 * s, 6 * s, '#facc15'); qcirc(c, cx + 40 * s, hy + 142 * s, 6 * s, '#facc15');
    c.fillStyle = '#facc15'; qrr(c, cx - 62 * s, hy + 168 * s, 124 * s, 12 * s, 6 * s); c.fill();
    // pocket square
    c.fillStyle = '#fb7185'; c.beginPath();
    c.moveTo(cx + 34 * s, hy + 88 * s); c.lineTo(cx + 52 * s, hy + 74 * s); c.lineTo(cx + 54 * s, hy + 92 * s); c.closePath(); c.fill();
    // arms: left waves/points/celebrates, right holds the mic
    var wave = Math.sin(t / 150) * 14 * s;
    var lx, ly;
    if (mood === 'celebrate' || mood === 'wave') { lx = cx - 104 * s; ly = hy + 6 * s + wave; }
    else if (mood === 'happy') { lx = cx - 108 * s; ly = hy + 40 * s + wave * .5; }
    else if (mood === 'sad') { lx = cx - 84 * s; ly = hy + 150 * s; }
    else { lx = cx - 96 * s; ly = hy + 92 * s + Math.sin(t / 300) * 6 * s; } // think: presenting
    qlimb(c, cx - 54 * s, hy + 78 * s, lx, ly, 30 * s, '#312e81');
    qcirc(c, lx, ly, 17 * s, '#cbd5e1');
    qlimb(c, lx, ly, lx - 12 * s, ly - 20 * s, 8 * s, '#94a3b8');
    qlimb(c, lx, ly, lx + 4 * s, ly - 24 * s, 8 * s, '#94a3b8');
    var mx = cx + 78 * s, my = hy + 74 * s + Math.sin(t / 380) * 4 * s;
    qlimb(c, cx + 54 * s, hy + 78 * s, mx, my + 34 * s, 30 * s, '#312e81');
    qcirc(c, mx, my + 34 * s, 16 * s, '#cbd5e1');
    // microphone
    qlimb(c, mx, my + 38 * s, mx - 16 * s, my - 16 * s, 13 * s, '#111827');
    qcirc(c, mx - 20 * s, my - 30 * s, 24 * s, '#475569');
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 3 * s;
    [-12, 0, 12].forEach(function (o) { c.beginPath(); c.arc(mx - 20 * s, my - 30 * s, Math.abs(o) + 8 * s, 3.6, 5.8); c.stroke(); });
    c.fillStyle = '#facc15'; qrr(c, mx - 30 * s, my - 2 * s, 22 * s, 12 * s, 5 * s); c.fill();
    // neck + bow tie
    c.fillStyle = '#94a3b8'; qrr(c, cx - 14 * s, hy + 44 * s, 28 * s, 26 * s, 8 * s); c.fill();
    c.fillStyle = '#e11d48';
    c.beginPath(); c.moveTo(cx, hy + 70 * s); c.lineTo(cx - 34 * s, hy + 54 * s); c.lineTo(cx - 34 * s, hy + 88 * s); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(cx, hy + 70 * s); c.lineTo(cx + 34 * s, hy + 54 * s); c.lineTo(cx + 34 * s, hy + 88 * s); c.closePath(); c.fill();
    qcirc(c, cx, hy + 70 * s, 10 * s, '#be123c');
    // head: silver shell, dark screen face
    var hg = c.createLinearGradient(cx - 78 * s, hy - 78 * s, cx + 78 * s, hy + 62 * s);
    hg.addColorStop(0, '#e2e8f0'); hg.addColorStop(.55, '#a5b4fc'); hg.addColorStop(1, '#818cf8');
    c.fillStyle = hg; qrr(c, cx - 80 * s, hy - 80 * s, 160 * s, 140 * s, 46 * s); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 4 * s; c.stroke();
    // ear dials
    qcirc(c, cx - 84 * s, hy - 6 * s, 17 * s, '#f59e0b'); qcirc(c, cx + 84 * s, hy - 6 * s, 17 * s, '#f59e0b');
    qcirc(c, cx - 84 * s, hy - 6 * s, 8 * s, '#92400e'); qcirc(c, cx + 84 * s, hy - 6 * s, 8 * s, '#92400e');
    // antenna + glowing ? bulb
    qlimb(c, cx, hy - 78 * s, cx + Math.sin(t / 300) * 8 * s, hy - 116 * s, 8 * s, '#64748b');
    var bulbX = cx + Math.sin(t / 300) * 8 * s;
    qcirc(c, bulbX, hy - 128 * s, 21 * s, 'rgba(250,204,21,.35)');
    qcirc(c, bulbX, hy - 128 * s, 14 * s, '#facc15');
    c.fillStyle = '#713f12'; c.font = '900 ' + Math.round(19 * s) + 'px system-ui'; c.textAlign = 'center';
    c.fillText('?', bulbX, hy - 121 * s); c.textAlign = 'left';
    // face screen
    c.fillStyle = '#0b1026'; qrr(c, cx - 62 * s, hy - 62 * s, 124 * s, 104 * s, 34 * s); c.fill();
    c.strokeStyle = 'rgba(56,189,248,.8)'; c.lineWidth = 3.5 * s; c.stroke();
    var blink = (t % 3300) < 120;
    var look = mood === 'think' ? Math.sin(t / 650) * 7 * s : 0;
    [-30, 30].forEach(function (o) {
      var ex = cx + o * s + look, ey = hy - 22 * s;
      if (mood === 'celebrate') { c.fillStyle = '#fde047'; c.font = Math.round(34 * s) + 'px serif'; c.textAlign = 'center'; c.fillText('★', ex, ey + 12 * s); c.textAlign = 'left'; }
      else if (mood === 'happy') { c.strokeStyle = '#4ade80'; c.lineWidth = 6 * s; c.beginPath(); c.arc(ex, ey + 6 * s, 13 * s, 3.35, 6.05); c.stroke(); }
      else if (mood === 'sad') { qcirc(c, ex, ey + 4 * s, 7 * s, '#93c5fd');
        qlimb(c, ex - 13 * s, ey - 16 * s, ex + 11 * s, ey - 8 * s, 5 * s, '#93c5fd'); }
      else if (blink) qlimb(c, ex - 11 * s, ey, ex + 11 * s, ey, 5 * s, '#7dd3fc');
      else { qcirc(c, ex, ey, 10 * s, '#7dd3fc'); qcirc(c, ex + 3 * s, ey - 3 * s, 3.4 * s, '#fff'); }
    });
    // mouth
    if (mood === 'sad') { c.strokeStyle = '#93c5fd'; c.lineWidth = 5.5 * s; c.beginPath(); c.arc(cx, hy + 38 * s, 16 * s, 3.5, 5.95); c.stroke(); }
    else if (mood === 'think') {
      var open = 7 + Math.abs(Math.sin(t / 130)) * 9; // talking while asking
      qell(c, cx, hy + 24 * s, 15 * s, open * s, '#fda4af');
      qell(c, cx, hy + 24 * s + open * .4 * s, 9 * s, open * .45 * s, '#be123c');
    } else {
      c.fillStyle = '#fff'; c.beginPath(); c.arc(cx, hy + 12 * s, 24 * s, .25, 2.9); c.closePath(); c.fill();
      qell(c, cx, hy + 30 * s, 13 * s, 7 * s, '#fb7185');
    }
    qell(c, cx - 44 * s, hy + 16 * s, 10 * s, 6 * s, 'rgba(251,113,133,.75)');
    qell(c, cx + 44 * s, hy + 16 * s, 10 * s, 6 * s, 'rgba(251,113,133,.75)');
    // name badge
    c.fillStyle = '#facc15'; qrr(c, cx - 44 * s, baseY - 46 * s, 88 * s, 30 * s, 15 * s); c.fill();
    c.fillStyle = '#713f12'; c.font = '900 ' + Math.round(19 * s) + 'px system-ui'; c.textAlign = 'center';
    c.fillText('★ HOST ★', cx, baseY - 25 * s); c.textAlign = 'left';
  }

  function drawAudience(c, W, H, t, rows) {
    var skins = ['#f2b183', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
    var shirts = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#14b8a6', '#f97316'];
    var hairs = ['#111827', '#3b2314', '#92400e', '#e5e7eb', '#7c2d12', '#db2777'];
    for (var r = 0; r < rows; r++) {
      var n = 9 - r, y = H - 26 - r * 74, s = 1 - r * .16;
      for (var i = 0; i < n; i++) {
        var x = (i + .5) * W / n + (r % 2) * 26;
        var bob = Math.abs(Math.sin(t / 300 + i * 1.7 + r * 2)) * 9 * s;
        var hy = y - 52 * s - bob;
        c.fillStyle = shirts[(i + r * 3) % 8];
        qrr(c, x - 40 * s, hy + 26 * s, 80 * s, 66 * s, 24 * s); c.fill();
        if ((i + r) % 3 === 0) { // arms up cheering
          qlimb(c, x - 34 * s, hy + 40 * s, x - 56 * s, hy - 22 * s - bob, 15 * s, shirts[(i + r * 3) % 8]);
          qlimb(c, x + 34 * s, hy + 40 * s, x + 56 * s, hy - 26 * s - bob, 15 * s, shirts[(i + r * 3) % 8]);
          qcirc(c, x - 56 * s, hy - 24 * s - bob, 10 * s, skins[(i + r) % 5]);
          qcirc(c, x + 56 * s, hy - 28 * s - bob, 10 * s, skins[(i + r) % 5]);
        }
        qcirc(c, x, hy, 30 * s, skins[(i * 2 + r) % 5]);
        c.fillStyle = hairs[(i + r * 2) % 6];
        c.beginPath(); c.arc(x, hy - 6 * s, 30.5 * s, 3.3, 6.1); c.fill();
        if ((i + r) % 4 === 1) { qcirc(c, x - 30 * s, hy - 20 * s, 11 * s, hairs[(i + r * 2) % 6]); qcirc(c, x + 30 * s, hy - 20 * s, 11 * s, hairs[(i + r * 2) % 6]); }
        qcirc(c, x - 11 * s, hy + 2 * s, 3.6 * s, '#1f2937'); qcirc(c, x + 11 * s, hy + 2 * s, 3.6 * s, '#1f2937');
        c.strokeStyle = '#7c2d12'; c.lineWidth = 3.4 * s;
        c.beginPath(); c.arc(x, hy + 10 * s, 11 * s, .3, 2.85); c.stroke();
        qell(c, x - 20 * s, hy + 12 * s, 7 * s, 4.4 * s, 'rgba(251,113,133,.65)');
        qell(c, x + 20 * s, hy + 12 * s, 7 * s, 4.4 * s, 'rgba(251,113,133,.65)');
        if (r === 0 && i % 3 === 1) { // answer-letter sign
          var L = 'ABCD'[(i + 1) % 4], lc = ['#22c55e', '#38bdf8', '#f59e0b', '#ef4444'][(i + 1) % 4];
          qlimb(c, x + 40 * s, hy + 30 * s, x + 52 * s, hy - 58 * s, 7 * s, '#92400e');
          c.fillStyle = lc; qrr(c, x + 24 * s, hy - 108 * s, 58 * s, 58 * s, 12 * s); c.fill();
          c.strokeStyle = '#fff'; c.lineWidth = 4 * s; c.stroke();
          c.fillStyle = '#fff'; c.font = '900 ' + Math.round(38 * s) + 'px system-ui'; c.textAlign = 'center';
          c.fillText(L, x + 53 * s, hy - 66 * s); c.textAlign = 'left';
        }
      }
    }
  }

  function drawStage(c, W, H, t, withAudience) {
    var bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#170b38'); bg.addColorStop(.42, '#3b1173'); bg.addColorStop(.78, '#701a4d'); bg.addColorStop(1, '#2a0a3a');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    // starfield + floating ?/★
    for (var i = 0; i < 54; i++)
      qcirc(c, qseed(i, 1) * W, qseed(i, 2) * H * .72, 1.6 + qseed(i, 3) * 2.6,
        'rgba(255,255,255,' + (.3 + .65 * Math.abs(Math.sin(t / 750 + i))) + ')');
    c.textAlign = 'center';
    for (i = 0; i < 9; i++) {
      var fx = 90 + qseed(i, 4) * (W - 180), fy = 90 + qseed(i, 5) * H * .5 + Math.sin(t / 700 + i * 2) * 15;
      c.fillStyle = ['rgba(250,204,21,.8)', 'rgba(125,211,252,.8)', 'rgba(240,171,252,.8)'][i % 3];
      c.font = '900 ' + (30 + (i % 3) * 13) + 'px system-ui';
      c.fillText(i % 2 ? '★' : '?', fx, fy);
    }
    c.textAlign = 'left';
    // marquee arch of bulbs
    for (i = 0; i <= 26; i++) {
      var a = Math.PI + i / 26 * Math.PI;
      var bx = W / 2 + Math.cos(a) * W * .47, by = H * .52 + Math.sin(a) * H * .47;
      var on = (t / 320 + i) % 2 < 1;
      qcirc(c, bx, by, 15, on ? 'rgba(250,204,21,.32)' : 'rgba(251,113,133,.2)');
      qcirc(c, bx, by, 7.5, on ? '#fde047' : '#fb7185');
    }
    // disco ball
    qlimb(c, W / 2, 0, W / 2, 66, 5, 'rgba(255,255,255,.6)');
    qcirc(c, W / 2, 104, 40, '#c7d2fe');
    c.strokeStyle = 'rgba(99,102,241,.75)'; c.lineWidth = 3;
    [-26, -9, 9, 26].forEach(function (o) { c.beginPath(); c.moveTo(W / 2 - 38, 104 + o); c.lineTo(W / 2 + 38, 104 + o); c.stroke();
      c.beginPath(); c.moveTo(W / 2 + o, 68); c.lineTo(W / 2 + o, 140); c.stroke(); });
    for (i = 0; i < 7; i++) { var sa = t / 500 + i * .9;
      qcirc(c, W / 2 + Math.cos(sa) * 62, 104 + Math.sin(sa) * 46, 4, '#fff'); }
    // sweeping spotlights
    [[70, '#fde047'], [W / 2, '#7dd3fc'], [W - 70, '#f0abfc']].forEach(function (s, si) {
      var sway = Math.sin(t / 1100 + si * 2.1) * W * .3;
      var gr = c.createLinearGradient(s[0], 0, W / 2 + sway, H * .92);
      gr.addColorStop(0, 'rgba(255,255,255,.34)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr; c.beginPath(); c.moveTo(s[0], 0);
      c.lineTo(W / 2 + sway - 190, H * .94); c.lineTo(W / 2 + sway + 190, H * .94); c.closePath(); c.fill();
      qcirc(c, s[0], 16, 17, s[1]);
    });
    // curtains with folds + gold trim
    [0, 1].forEach(function (side) {
      var x0 = side ? W : 0, dir = side ? -1 : 1;
      for (var f = 0; f < 5; f++) {
        var fw = 34 - f * 3;
        c.fillStyle = f % 2 ? '#9f1239' : '#be123c';
        c.beginPath();
        c.moveTo(x0 + dir * f * 27, 0);
        c.quadraticCurveTo(x0 + dir * (f * 27 + fw + 26), H * .42, x0 + dir * (f * 27 + 12), H * .86);
        c.lineTo(x0 + dir * f * 27, H * .86); c.closePath(); c.fill();
      }
      c.fillStyle = '#881337'; c.fillRect(side ? W - 138 : 0, 0, 138, 44);
      c.fillStyle = '#facc15'; c.fillRect(side ? W - 138 : 0, 44, 138, 9);
      for (var sc = 0; sc < 5; sc++) qcirc(c, (side ? W - 124 : 14) + sc * 27, 56, 13, '#881337');
      // tieback
      qell(c, x0 + dir * 96, H * .6, 26, 15, '#facc15');
    });
    // stage floor + reflection glow
    var fl = c.createLinearGradient(0, H * .84, 0, H);
    fl.addColorStop(0, '#4c1d95'); fl.addColorStop(1, '#170b38');
    c.fillStyle = fl; c.fillRect(0, H * .84, W, H * .16);
    qell(c, W / 2, H * .9, W * .42, 46, 'rgba(240,171,252,.22)');
    c.strokeStyle = 'rgba(250,204,21,.65)'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(120, H * .84); c.lineTo(W - 120, H * .84); c.stroke();
    if (withAudience) drawAudience(c, W, H, t, 2);
  }

  var bgCanvas = $('q-bg'), bgCtx = bgCanvas ? bgCanvas.getContext('2d') : null;
  var hostCanvas = $('q-host-canvas'), hostCtx = hostCanvas ? hostCanvas.getContext('2d') : null;
  var cerCanvas = $('q-ceremony-canvas'), cerCtx = cerCanvas ? cerCanvas.getContext('2d') : null;
  function artLoop() {
    var t = now();
    var mood = state.phase === 'ceremony' ? 'celebrate'
      : state.phase === 'reveal' ? artMood
      : state.phase === 'question' ? 'think' : 'wave';
    if (bgCtx) {
      drawStage(bgCtx, bgCanvas.width, bgCanvas.height, t, true);
      artConfetti = artConfetti.filter(function (p) { return p.life > 0 && p.y < bgCanvas.height + 40; });
      artConfetti.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vy += .03; p.life -= .005;
        bgCtx.save(); bgCtx.translate(p.x, p.y); bgCtx.rotate(p.r);
        bgCtx.fillStyle = p.c; bgCtx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); bgCtx.restore();
      });
    }
    if (hostCtx) { hostCtx.clearRect(0, 0, hostCanvas.width, hostCanvas.height);
      drawHost(hostCtx, hostCanvas.width / 2, hostCanvas.height - 6, .8, t, mood); }
    if (cerCtx && $('q-ceremony').className !== 'hidden') {
      var W = cerCanvas.width, H = cerCanvas.height;
      drawStage(cerCtx, W, H, t, true);
      // podium steps centre-bottom
      [[-238, 58, '#b45309', '2'], [-78, 92, '#f59e0b', '1'], [82, 42, '#d97706', '3']].forEach(function (st) {
        cerCtx.fillStyle = st[2]; qrr(cerCtx, W / 2 + st[0], H - st[1], 156, st[1], 10); cerCtx.fill();
        cerCtx.fillStyle = 'rgba(255,255,255,.4)'; qrr(cerCtx, W / 2 + st[0], H - st[1], 156, 13, 6); cerCtx.fill();
        cerCtx.fillStyle = 'rgba(69,26,3,.85)'; cerCtx.font = '900 34px system-ui'; cerCtx.textAlign = 'center';
        cerCtx.fillText(st[3], W / 2 + st[0] + 78, H - 12); cerCtx.textAlign = 'left';
      });
      drawHost(cerCtx, 205, H - 150 - Math.abs(Math.sin(t / 330)) * 22, 1.12, t, 'celebrate');
      cerCtx.font = '168px serif';
      cerCtx.fillText('🏆', W - 300, H - 250 + Math.sin(t / 400) * 12);
      var cols = ['#facc15', '#fb7185', '#38bdf8', '#4ade80', '#c084fc'];
      for (var i = 0; i < 90; i++) {
        var cx = (qseed(i, 11) * W + Math.sin(t / 520 + i) * 26 + W) % W;
        var cy = ((qseed(i, 12) * H + t * .15 * (1 + qseed(i, 13))) % (H + 40)) - 20;
        cerCtx.save(); cerCtx.translate(cx, cy); cerCtx.rotate(t / 300 + i);
        cerCtx.fillStyle = cols[i % 5]; cerCtx.fillRect(-10, -4, 20, 9); cerCtx.restore();
      }
    }
    requestAnimationFrame(artLoop);
  }
  requestAnimationFrame(artLoop);

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        gameNumber: state.gameNumber, qIndex: state.qIndex,
        question: state.question ? state.question.q : null,
        answers: Object.keys(state.answers).length,
        scores: state.scores, winners: state.winners,
        fiftyHeld: state.fifty, doubleArmed: Object.keys(state.doubleNext),
        eliminated: state.eliminated, bankedTimeMs: state.bankedTimeMs,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        gamesPlayed: state.gamesPlayed
      };
    }
  });
  startGame();
})();

/* ===== PASS 2 presentation layer (2026-12-05) =====
   Presentation only: reads window.__tiklive.state() + TikLive events.
   Never mutates game state, scoring, persistence or event mapping.
   Juice: anticipation squash -> pop, gravity particles, floating text,
   shake + hit-stop ring on big moments, combo chain w/ decay, count-up
   hero counter, rank-flip animation, tension callouts, phase-aware
   action prompt, attract teaching, end recap, synth SFX tiers + mute,
   reaction face (mood / look-at / blink / idle variety), 2-layer
   parallax ambient motes. */
(function () {
  'use strict';
  var CFG = {"scene": "q-scene", "a": "#e879f9", "b": "#fde047", "bg": "linear-gradient(180deg,rgba(59,17,115,.94),rgba(42,10,58,.94))", "skin": "#e0e7ff", "accessory": "robot", "particle": "confetti", "ambient": "diamond", "drift": 1, "cols": ["#fde047", "#e879f9", "#38bdf8", "#fff", "#4ade80"], "scale": [784, 988, 1319], "comboName": "ANSWER RUSH", "leadText": "NEW LEADER!", "endPhases": ["ceremony"], "giftText": ["{name}: 50/50 JOKER!", "{name}: +TIME FOR ALL!", "{name}: DOUBLE POINTS ARMED!"], "welcome": "Welcome, {name}!", "commentFloat": null, "teach": ["\ud83d\udcac Type <b>A</b>, <b>B</b>, <b>C</b> or <b>D</b> to answer", "\u26a1 Fastest correct = up to <b>+50 bonus</b>", "\ud83c\udf81 Gifts = <b>jokers</b>: 50/50, +time, double points"], "heroTop": 30, "heroLeft": "59%"};
  var scene = document.getElementById(CFG.scene);
  if (!scene || !window.TikLive) return;
  scene.style.setProperty('--p2a', CFG.a);
  scene.style.setProperty('--p2b', CFG.b);
  scene.style.setProperty('--p2bg', CFG.bg);
  function mk(tag, cls, html) { var d = document.createElement(tag); d.className = cls; if (html) d.innerHTML = html; scene.appendChild(d); return d; }
  var fx = mk('canvas', 'p2-fx'); var fxX = fx.getContext('2d');
  var flash = mk('div', 'p2-flash');
  var hero = mk('div', 'p2-hero',
    '<canvas class="p2-face" width="176" height="176"></canvas>' +
    '<div><div class="p2-kicker"></div><div class="p2-big"></div><div class="p2-sub"></div></div>' +
    '<div class="p2-delta"></div>');
  var faceC = hero.querySelector('.p2-face'), faceX = faceC.getContext('2d');
  var elK = hero.querySelector('.p2-kicker'), elBig = hero.querySelector('.p2-big'),
      elSub = hero.querySelector('.p2-sub'), elDelta = hero.querySelector('.p2-delta');
  if (CFG.heroTop != null) hero.style.top = CFG.heroTop + 'px';
  if (CFG.heroLeft) hero.style.left = CFG.heroLeft;
  var callout = mk('div', 'p2-callout');
  var comboEl = mk('div', 'p2-combo', '<div class="p2-combo-label"></div><div class="p2-combo-track"><div class="p2-combo-fill"></div></div>');
  var comboLabel = comboEl.querySelector('.p2-combo-label'), comboFill = comboEl.querySelector('.p2-combo-fill');
  var recap = mk('div', 'p2-recap'); recap.style.display = 'none';
  var prompt = mk('div', 'p2-prompt');
  var mute = mk('button', 'p2-mute'); mute.type = 'button'; mute.title = 'Toggle sound';
  function paintMute() { mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  mute.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
  paintMute();

  var W = 1032, H = 1000;
  function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 1000; fx.width = W; fx.height = H; }
  sizeFx(); window.addEventListener('resize', sizeFx);

  var parts = [], floats = [], motes = [];
  for (var i = 0; i < 22; i++) motes.push({ x: Math.random(), y: Math.random(), layer: i % 2, s: 0.5 + Math.random(), ph: Math.random() * 6.28 });
  var mood = 'idle', moodUntil = 0, lookX = 0, lookTarget = 0, popT = -9, shake = 0;
  var lastEventAt = Date.now(), combo = 0, comboUntil = 0, comboBest = 0;
  var calloutUntil = 0, lastCallout = '', lastCalloutAt = 0, lastTensionSfx = 0;
  var dispNum = null, targetNum = null, lastRankKey = null, lastPhase = null, prev = null, attractIdx = 0, attractAt = 0;
  var COLS = CFG.cols;
  function now() { return Date.now(); }
  function state() { try { return window.__tiklive.state() || {}; } catch (e) { return {}; } }
  function sfx(tier) {
    var s = CFG.scale;
    if (tier === 1) TikLive.audio.beep(s[0], 90);
    else if (tier === 2) { TikLive.audio.beep(s[0], 100); setTimeout(function () { TikLive.audio.beep(s[1], 130); }, 80); }
    else if (tier === 3) { TikLive.audio.thud(); [0, 1, 2].forEach(function (k) { setTimeout(function () { TikLive.audio.beep(s[k], 170); }, k * 95); }); }
  }
  function setMood(m, ms) { mood = m; moodUntil = now() + (ms || 1800); }
  function burst(x, y, n, power) {
    for (var k = 0; k < n; k++) {
      var ang = Math.random() * 6.283, sp = (0.25 + Math.random() * 0.75) * (power || 7);
      parts.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3.2,
        r: Math.random() * 6.28, vr: (Math.random() - .5) * .35, life: 1,
        decay: 0.008 + Math.random() * 0.012, size: 5 + Math.random() * 11,
        col: COLS[(Math.random() * COLS.length) | 0] });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function floatText(text, x, y, size, col) {
    size = size || 44;
    fxX.font = '900 ' + size + 'px system-ui, sans-serif';
    var tw = fxX.measureText(text).width;
    if (tw > W * 0.9) size = Math.max(26, Math.floor(size * W * 0.9 / tw));
    y = (y == null ? H * 0.42 : y) - (floats.length % 3) * 56;
    floats.push({ text: text, x: x == null ? W / 2 : x, y: y,
      vy: -3.1, life: 1, size: size, col: col || '#fff', t0: now() });
    if (floats.length > 3) floats.shift();
  }
  function showCallout(text, moodName) {
    if (!text || (text === lastCallout && now() - lastCalloutAt < 9000)) return;
    lastCallout = text; lastCalloutAt = now(); calloutUntil = now() + 2600;
    callout.textContent = text; callout.classList.add('p2-show');
    if (moodName) setMood(moodName, 2200);
    if (now() - lastTensionSfx > 6000) { lastTensionSfx = now(); TikLive.audio.beep(CFG.scale[0] / 2, 160); }
  }
  function bigMoment(power) {
    shake = Math.max(shake, power || 10); popT = now();
    flash.classList.remove('p2-go'); void flash.offsetWidth; flash.classList.add('p2-go');
    var ring = mk('div', 'p2-ring'); setTimeout(function () { ring.remove(); }, 700);
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  function rain(n) { for (var k = 0; k < n; k++) parts.push({ x: Math.random() * W, y: -30 - Math.random() * 260,
    vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.4, r: Math.random() * 6.28,
    vr: (Math.random() - .5) * .3, life: 1, decay: 0.0035, size: 6 + Math.random() * 10,
    col: COLS[(Math.random() * COLS.length) | 0] }); }

  /* ---- reaction face: mood, look-at, blink, idle variety, accessory ---- */
  function drawFace(t) {
    var x = faceX, S = 176, cx = S / 2, idleFor = now() - lastEventAt;
    var sincePop = (now() - popT) / 1000;
    var sq = sincePop < 0.45 ? 1 + Math.sin(sincePop / 0.45 * Math.PI) * 0.14 : 1;
    var bob = Math.sin(t * 2.1) * 3 + (mood === 'happy' ? Math.abs(Math.sin(t * 7)) * -7 : 0);
    lookX += (lookTarget - lookX) * 0.12;
    if (idleFor > 6000 && mood === 'idle') lookTarget = Math.sin(t * 0.55) * 0.85;
    x.clearRect(0, 0, S, S); x.save(); x.translate(cx, cx + bob); x.scale((2 - sq) * 0.84, sq * 0.84);
    x.fillStyle = CFG.a; x.beginPath(); x.ellipse(0, 86, 52, 30, 0, 0, 6.29); x.fill();
    x.fillStyle = CFG.skin; x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 58, 0, 6.29); x.fill(); x.stroke();
    x.fillStyle = 'rgba(244,114,182,.5)';
    [-36, 36].forEach(function (dx) { x.beginPath(); x.ellipse(dx, 20, 11, 7, 0, 0, 6.29); x.fill(); });
    var blink = (t % 3.7) < 0.12 && mood !== 'shock';
    var ex = lookX * 9, ey = mood === 'think' ? -3 : mood === 'scared' ? -5 : 0;
    [-22, 22].forEach(function (dx) {
      if (mood === 'happy' && !blink) {
        x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
        x.beginPath(); x.arc(dx, -4, 11, Math.PI * 1.12, Math.PI * 1.88); x.stroke(); return;
      }
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(dx, -8, 13, blink ? 2.5 : 15, 0, 0, 6.29); x.fill();
      if (!blink) { x.fillStyle = '#1f2937'; x.beginPath();
        x.arc(dx + ex, -8 + ey, mood === 'shock' || mood === 'scared' ? 4.5 : 6.5, 0, 6.29); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(dx + ex + 2.4, -11 + ey, 2.2, 0, 6.29); x.fill(); }
    });
    x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
    var browY = mood === 'shock' || mood === 'scared' ? -38 : mood === 'determined' ? -26 : -32;
    var tilt = mood === 'determined' ? 4 : mood === 'scared' ? -6 : 0;
    x.beginPath(); x.moveTo(-34, browY - tilt); x.lineTo(-11, browY + tilt); x.stroke();
    x.beginPath(); x.moveTo(34, browY - tilt); x.lineTo(11, browY + tilt); x.stroke();
    var yawn = mood === 'idle' && idleFor > 9000 && (t % 7) < 1.1;
    x.strokeStyle = '#7c2d12'; x.fillStyle = '#7c2d12'; x.lineWidth = 6;
    if (yawn || mood === 'shock' || mood === 'scared') {
      x.beginPath(); x.ellipse(0, 30, yawn ? 13 : 11, yawn ? 17 : 15, 0, 0, 6.29); x.fill();
    } else if (mood === 'happy') {
      x.beginPath(); x.arc(0, 16, 24, 0.15 * Math.PI, 0.85 * Math.PI); x.fill();
      x.fillStyle = '#fff'; x.fillRect(-19, 17, 38, 8);
    } else if (mood === 'determined') {
      x.beginPath(); x.moveTo(-16, 32); x.lineTo(16, 32); x.stroke();
    } else if (mood === 'think') {
      x.beginPath(); x.arc(8, 34, 9, 0, 6.29); x.stroke();
    } else {
      x.beginPath(); x.arc(0, 18, 18, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
    }
    drawAccessory(x, t);
    x.restore();
  }
  function drawAccessory(x, t) {
    var A = CFG.accessory;
    x.lineCap = 'round';
    if (A === 'robot') {
      x.strokeStyle = CFG.b; x.lineWidth = 6;
      x.beginPath(); x.moveTo(0, -56); x.lineTo(0, -82); x.stroke();
      x.fillStyle = CFG.b; x.beginPath(); x.arc(0, -88, 10 + Math.sin(t * 6) * 2, 0, 6.29); x.fill();
      x.fillStyle = CFG.a; [-64, 64].forEach(function (dx) { x.beginPath(); x.arc(dx, -4, 13, 0, 6.29); x.fill(); });
      x.fillStyle = '#111827'; x.beginPath(); x.moveTo(0, 66); x.lineTo(-24, 52); x.lineTo(-24, 80); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(0, 66); x.lineTo(24, 52); x.lineTo(24, 80); x.closePath(); x.fill();
    } else if (A === 'cap' || A === 'farmer' || A === 'hardhat' || A === 'pilot' || A === 'headband') {
      if (A === 'farmer') { x.fillStyle = '#eab308'; x.beginPath(); x.ellipse(0, -42, 78, 17, 0, 0, 6.29); x.fill();
        x.beginPath(); x.arc(0, -44, 42, Math.PI, 0); x.fill(); }
      else if (A === 'headband') { x.fillStyle = CFG.a; x.fillRect(-58, -46, 116, 22);
        x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -35, 9, 0, 6.29); x.fill(); }
      else { x.fillStyle = A === 'hardhat' ? '#f59e0b' : CFG.a;
        x.beginPath(); x.arc(0, -34, 58, Math.PI, 0); x.fill();
        x.fillRect(-66, -40, 132, A === 'hardhat' ? 12 : 10);
        if (A === 'cap') { x.fillStyle = CFG.b; x.beginPath(); x.ellipse(52, -36, 34, 10, 0.25, 0, 6.29); x.fill(); }
        if (A === 'pilot') { x.strokeStyle = '#111827'; x.lineWidth = 7;
          [-24, 24].forEach(function (dx) { x.beginPath(); x.arc(dx, -42, 17, 0, 6.29); x.stroke(); });
          x.beginPath(); x.moveTo(-7, -42); x.lineTo(7, -42); x.stroke(); } }
    } else if (A === 'split') {
      x.fillStyle = '#38bdf8'; x.beginPath(); x.arc(-30, -66, 17, 0, 6.29); x.fill();
      x.fillStyle = '#f87171'; x.beginPath(); x.arc(30, -66, 17, 0, 6.29); x.fill();
      x.strokeStyle = '#e5e7eb'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(-30, -50); x.quadraticCurveTo(0, -26, 30, -50); x.stroke();
    } else if (A === 'champ') {
      x.fillStyle = '#6b7280'; [-46, 46].forEach(function (dx) { x.beginPath(); x.arc(dx, -48, 16, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.b; x.beginPath(); x.moveTo(-58, -30); x.lineTo(58, -30); x.lineTo(44, -58); x.lineTo(-44, -58); x.closePath(); x.fill();
    } else if (A === 'keeper') {
      x.fillStyle = CFG.b; [-72, 72].forEach(function (dx) {
        x.beginPath(); x.ellipse(dx, 26 + Math.sin(t * 5 + dx) * 5, 20, 26, dx < 0 ? -0.4 : 0.4, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.a; x.fillRect(-58, -48, 116, 20);
    } else if (A === 'lantern') {
      var fl = 0.75 + Math.sin(t * 11) * 0.25;
      var g = x.createRadialGradient(66, 34, 2, 66, 34, 52);
      g.addColorStop(0, 'rgba(253,224,71,' + (0.85 * fl) + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
      x.fillStyle = g; x.beginPath(); x.arc(66, 34, 52, 0, 6.29); x.fill();
      x.strokeStyle = '#d6d3d1'; x.lineWidth = 5; x.strokeRect(52, 12, 28, 42);
      x.fillStyle = '#fde047'; x.beginPath(); x.ellipse(66, 34, 7, 12 * fl, 0, 0, 6.29); x.fill();
      x.fillStyle = '#292524'; x.beginPath(); x.arc(0, -38, 58, Math.PI, 0); x.fill();
    }
  }

  function drawShape(x, kind, s, col) {
    x.fillStyle = col; x.strokeStyle = col;
    if (kind === 'confetti' || kind === 'chip') x.fillRect(-s / 2, -s / 3, s, s * 0.66);
    else if (kind === 'spark' || kind === 'hay') { x.lineWidth = Math.max(2, s * 0.22); x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke(); }
    else if (kind === 'diamond') { x.beginPath(); x.moveTo(0, -s); x.lineTo(s * .7, 0); x.lineTo(0, s); x.lineTo(-s * .7, 0); x.closePath(); x.fill(); }
    else if (kind === 'star') { x.beginPath(); for (var k = 0; k < 10; k++) { var r = k % 2 ? s * .45 : s, a = k * Math.PI / 5 - Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); }
    else if (kind === 'cloud') { x.beginPath(); x.ellipse(0, 0, s * 1.7, s * .62, 0, 0, 6.29); x.fill();
      x.beginPath(); x.ellipse(-s * .6, -s * .35, s * .8, s * .5, 0, 0, 6.29); x.fill(); }
    else { x.beginPath(); x.arc(0, 0, s * .55, 0, 6.29); x.fill(); }
  }
  var GRAV = { ember: -0.045, ash: 0.03, cloud: 0.012, hay: 0.09 };
  function drawFx(t, dt) {
    fxX.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = m.layer ? 0.011 : 0.0045;
      m.x += sp * dt * CFG.drift; m.y += Math.sin(t * 0.7 + m.ph) * 0.00035 * dt * 60;
      if (m.x > 1.08) m.x = -0.08; if (m.x < -0.08) m.x = 1.08;
      fxX.save(); fxX.globalAlpha = m.layer ? 0.30 : 0.16;
      fxX.translate(m.x * W, m.y * H); fxX.rotate(Math.sin(t + m.ph) * 0.5);
      drawShape(fxX, CFG.ambient, (m.layer ? 15 : 8) * m.s, COLS[0]); fxX.restore();
    });
    var g = GRAV[CFG.particle] != null ? GRAV[CFG.particle] : 0.16;
    parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 50; });
    parts.forEach(function (p) {
      p.vy += g * dt * 3.2; p.vx *= 0.992; p.x += p.vx * dt * 3.2; p.y += p.vy * dt * 3.2;
      p.r += p.vr * dt * 3.2; p.life -= p.decay * dt * 3.2;
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, p.life));
      fxX.translate(p.x, p.y); fxX.rotate(p.r); drawShape(fxX, CFG.particle, p.size, p.col); fxX.restore();
    });
    floats = floats.filter(function (f) { return f.life > 0; });
    floats.forEach(function (f) {
      var age = (now() - f.t0) / 1000;
      f.vy += 0.028 * dt * 3.2; f.y += f.vy * dt * 3.2; f.life -= 0.017 * dt * 3.2;
      var scale = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : 1.15 - Math.min(0.15, (age - 0.18) * 0.2);
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
      fxX.translate(f.x, f.y); fxX.scale(scale, scale);
      fxX.font = '900 ' + f.size + 'px system-ui, sans-serif'; fxX.textAlign = 'center';
      fxX.lineWidth = 9; fxX.strokeStyle = 'rgba(0,0,0,.72)'; fxX.strokeText(f.text, 0, 0);
      fxX.fillStyle = f.col; fxX.fillText(f.text, 0, 0); fxX.restore();
    });
  }

  CFG.hero = function(s){var rows=Object.keys(s.scores||{}).map(function(n){return{name:n,v:s.scores[n]}}).sort(function(x,y){return y.v-x.v});
     var top=rows[0],second=rows[1];
     return{kicker:'👑 LEADER',tpl:(top&&top.v>0)?'{n} PTS':'NO SCORES YET',num:(top&&top.v>0)?top.v:null,rankKey:(top&&top.v>0)?top.name:'none',
     sub:(top&&top.v>0)?top.name+(second?' · +'+(top.v-second.v)+' over '+second.name:' · unchallenged'):'first correct answer takes the crown'};};
  CFG.prompt = function(s){return s.phase==='question'?'💬 Type <b>A B C D</b> NOW — speed = bonus!':
     s.phase==='reveal'?'🎁 Gift = <b>joker</b> for the next question':
     s.phase==='ceremony'?'🏆 Champion crowned — next game soon!':'🎙️ Get ready… first question incoming';};
  CFG.tension = function(s,p){var rows=Object.keys(s.scores||{}).map(function(n){return s.scores[n]}).sort(function(x,y){return y-x});
     if(s.phase==='question'&&rows.length>1&&rows[0]-rows[1]<=50)return{text:'⚡ ONE ANSWER CAN FLIP THE LEAD!',mood:'determined'};
     if(s.phase==='question'&&(s.qIndex||0)>=2)return{text:'🔥 FINAL QUESTION — EVERYTHING COUNTS!',mood:'shock'};
     if(p&&s.answers>(p.answers||0)&&s.answers>=8)return{text:'🙋 '+s.answers+' ANSWERS IN!',mood:'happy'};return null;};
  CFG.recap = function(s){var w=(s.winners||[]).join(' & ')||'—';return '🏆 '+w+' · '+s.totalComments+' answers · '+s.totalGifts+' jokers gifted · best rush x'+comboBest;};

  function poll() {
    var s = state();
    var h = CFG.hero(s) || {};
    elK.textContent = h.kicker || '';
    elSub.textContent = h.sub || '';
    if (h.num != null) {
      if (targetNum != null && h.num !== targetNum) {
        var d = h.num - targetNum;
        elDelta.textContent = (d > 0 ? '▲' : '▼') + Math.abs(Math.round(d));
        hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
      }
      targetNum = h.num; if (dispNum == null) dispNum = h.num;
    } else { targetNum = null; dispNum = null; elDelta.textContent = ''; }
    hero._tpl = h.tpl || h.big || '';
    if (h.rankKey != null && lastRankKey != null && h.rankKey !== lastRankKey && h.rankKey !== 'none' && lastRankKey !== 'none') {
      hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
      showCallout(CFG.leadText || 'LEAD CHANGE!', 'shock'); burst(W / 2, 190, 34, 8); sfx(2);
    }
    if (h.rankKey != null) lastRankKey = h.rankKey;
    var idle = now() - lastEventAt > 14000;
    if (idle) {
      if (now() - attractAt > 3600) { attractAt = now(); attractIdx = (attractIdx + 1) % CFG.teach.length; }
      prompt.innerHTML = CFG.teach[attractIdx]; prompt.classList.add('p2-attract');
    } else {
      prompt.innerHTML = CFG.prompt(s); prompt.classList.remove('p2-attract');
    }
    var ten = CFG.tension ? CFG.tension(s, prev) : null;
    if (ten) showCallout(ten.text || ten, ten.mood);
    var phase = s.phase || '';
    if (phase !== lastPhase) {
      if (CFG.endPhases.indexOf(phase) >= 0 && lastPhase !== null) {
        rain(110); bigMoment(9); setMood(CFG.endMood || 'happy', 4200); sfx(3);
        recap.innerHTML = CFG.recap(s); recap.style.display = 'block'; comboEl.style.display = 'none';
      } else if (CFG.endPhases.indexOf(phase) < 0) { recap.style.display = 'none'; comboEl.style.display = ''; }
      lastPhase = phase;
    }
    if (now() > calloutUntil) callout.classList.remove('p2-show');
    prev = s;
  }
  setInterval(poll, 160); poll();

  TikLive.on('*', function (ev) {
    var t = now(); lastEventAt = t;
    combo = t < comboUntil ? combo + 1 : 1;
    comboUntil = t + 4200; comboBest = Math.max(comboBest, combo);
    if (combo === 5 || combo === 10 || combo === 20) {
      burst(W / 2, H * 0.55, 30 + combo, 8); sfx(2); setMood('happy', 1400);
    }
    var name = (ev.viewer && ev.viewer.name) || 'Viewer';
    if (ev.type === 'gift') {
      var tier = ev.tier === 'large' ? 3 : ev.tier === 'medium' ? 2 : 1;
      lookTarget = tier === 3 ? 0 : (Math.random() < .5 ? -1 : 1);
      setMood(tier === 3 ? 'shock' : tier === 2 ? 'happy' : 'determined', tier === 3 ? 2600 : 1700);
      popT = t + 130;
      burst(W / 2 + (Math.random() - .5) * 360, H * 0.44, [0, 16, 34, 64][tier], 5 + tier * 2.4);
      floatText(CFG.giftText[tier - 1].replace('{name}', name), W / 2, H * 0.40, tier === 3 ? 50 : 38, CFG.b);
      if (tier === 3) bigMoment(13); else if (tier === 2) shake = Math.max(shake, 4);
      sfx(tier);
    } else if (ev.type === 'comment') {
      lookTarget = (name.charCodeAt(0) % 2) ? -0.9 : 0.9;
      if (mood === 'idle') setMood('think', 900);
      if (CFG.commentFloat) floatText(CFG.commentFloat.replace('{name}', name).replace('{text}', String(ev.text || '').slice(0, 14)),
        W * (0.24 + Math.random() * 0.52), H * 0.62, 36, '#fff');
    } else if (ev.type === 'like') {
      if ((ev.count || 1) >= 20) { burst(W * (0.2 + Math.random() * 0.6), H * 0.7, 14, 5); setMood('happy', 1100); }
    } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
      setMood('happy', 1500); burst(W / 2, H * 0.5, 18, 6);
      floatText(CFG.welcome.replace('{name}', name), W / 2, H * 0.46, 40, '#fff');
      sfx(1);
    }
  });

  var lastT = performance.now(), lastDraw = 0;
  function frame(ts) {
    var dt = Math.min(3, (ts - lastT) / 16.7); lastT = ts;
    if (ts - lastDraw < 33) { requestAnimationFrame(frame); return; }
    dt = Math.min(4, (ts - lastDraw) / 16.7); lastDraw = ts;
    var t = ts / 1000;
    if (mood !== 'idle' && now() > moodUntil) mood = 'idle';
    if (targetNum != null && dispNum != null) {
      dispNum += (targetNum - dispNum) * Math.min(1, 0.16 * dt);
      if (Math.abs(targetNum - dispNum) < 0.6) dispNum = targetNum;
      elBig.textContent = String(hero._tpl || '').replace('{n}', Math.round(dispNum).toLocaleString('en-US'));
    } else elBig.textContent = hero._tpl || '';
    var left = comboUntil - now();
    if (combo >= 3 && left > 0) {
      comboEl.classList.add('p2-on');
      comboLabel.textContent = CFG.comboName + ' x' + combo;
      comboFill.style.width = Math.max(0, left / 4200 * 100) + '%';
    } else comboEl.classList.remove('p2-on');
    if (shake > 0.25) {
      scene.style.transform = 'translate(' + ((Math.random() - .5) * shake) + 'px,' + ((Math.random() - .5) * shake) + 'px)';
      shake *= Math.pow(0.86, dt);
    } else if (scene.style.transform) scene.style.transform = '';
    drawFace(t); drawFx(t, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
