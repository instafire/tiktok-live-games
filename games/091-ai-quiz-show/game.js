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
    TikLive.audio.fanfare(); burst('🏆');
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
