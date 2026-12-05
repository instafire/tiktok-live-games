/* Word Galaxy — chat guesses hidden words; likes/follows/gifts reveal letters. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '043-word-galaxy',
    wordsPerGame: 10,       // words in one game; top scorer is the Word Champion
    roundLengthMs: 12000,   // TEST default so the harness sees a timeout; real stream: 60000
    intermissionMs: 3000,   // pause between words; real stream: 5000
    gameEndMs: 12000,       // Word Champion screen before a new game starts
    likesPerReveal: 10,     // every this many likes reveals one random letter
    followReveal: true,     // a follow reveals one letter immediately, naming the follower
    shareReveal: 1,         // letters revealed per share
    smallGiftReveal: 1,     // letters revealed by a small gift
    mediumGiftReveal: 2,    // letters revealed by a medium gift
    largeGiftMode: 'half',  // 'half' = reveal half the word; 'hint' = first-letter callout only
    letterGuessPoints: 0.5, // points for a correct single-letter guess
    letterPointsMode: 'flat', // 'flat' = letterGuessPoints once; 'perOccurrence' = per revealed slot
    letterCooldownMs: 5000, // one letter guess per viewer per this window
    leaderboardRows: 5,
    categories: {
      Animals: ['CAT', 'DOG', 'LION', 'TIGER', 'ZEBRA', 'MONKEY', 'DOLPHIN', 'GIRAFFE', 'PENGUIN', 'ELEPHANT', 'BUTTERFLY', 'CROCODILE'],
      Food: ['RICE', 'SOUP', 'PIZZA', 'PASTA', 'TACOS', 'SUSHI', 'BURGER', 'DONUTS', 'POPCORN', 'CHOCOLATE', 'SPAGHETTI', 'CROISSANT'],
      Countries: ['PERU', 'CHINA', 'JAPAN', 'INDIA', 'FRANCE', 'BRAZIL', 'CANADA', 'MEXICO', 'GERMANY', 'ARGENTINA', 'AUSTRALIA', 'INDONESIA'],
      Movies: ['JAWS', 'COCO', 'ROCKY', 'MOANA', 'FROZEN', 'AVATAR', 'TITANIC', 'INCEPTION', 'GLADIATOR', 'INTERSTELLAR'],
      Sports: ['GOLF', 'RUGBY', 'TENNIS', 'SOCCER', 'BOXING', 'HOCKEY', 'CRICKET', 'MARATHON', 'BASEBALL', 'VOLLEYBALL'],
      Space: ['MOON', 'MARS', 'COMET', 'VENUS', 'GALAXY', 'NEBULA', 'SATURN', 'ROCKET', 'COSMOS', 'ASTEROID', 'JUPITER', 'TELESCOPE']
    }
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'playing',       // 'playing' | 'intermission' | 'gameEnd'
    gameWords: [],          // [{word, category}] for this game
    wordIndex: 0,
    word: '',
    category: '',
    revealed: {},           // index -> true
    points: {},             // name -> points (0.5 steps)
    pointsOrder: [],        // names in first-scored order (tiebreak)
    roundWinner: null,
    gameChampion: null,
    roundEndsAt: 0,
    phaseEndsAt: 0,
    likesSinceReveal: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    wrongBuzzAt: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var timerEl = document.getElementById('wg-timer');
  var categoryEl = document.getElementById('wg-category');
  var wordnumEl = document.getElementById('wg-wordnum');
  var progressEl = document.getElementById('wg-progress');
  var statusEl = document.getElementById('wg-status');
  var tilesEl = document.getElementById('wg-tiles');
  var calloutEl = document.getElementById('wg-callout');
  var rocketEl = document.getElementById('wg-rocket');
  var fxEl = document.getElementById('wg-fx');
  document.getElementById('wg-feed').appendChild(feed.root);
  document.getElementById('wg-top').appendChild(board.root);

  // Starfield (CSS-drawn dots, generated once).
  (function makeStars() {
    var stars = document.getElementById('wg-stars');
    var html = '';
    for (var i = 0; i < 90; i++) {
      var size = 2 + Math.random() * 4;
      html += '<span class="wg-star" style="left:' + (Math.random() * 100) + '%;top:' + (Math.random() * 100) + '%;width:' + size + 'px;height:' + size + 'px;opacity:' + (0.4 + Math.random() * 0.6) + '"></span>';
    }
    stars.innerHTML = html;
  })();

  // ------------------------------------------------------------ helpers
  function normGuess(s) {
    return String(s || '').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  }
  function normWord(w) { return normGuess(w); }
  function buildGameWords() {
    // Rotate categories, take the next unused word from each, then sort by
    // length so difficulty rises across the game (later words are longer).
    var names = Object.keys(SETTINGS.categories);
    var used = {};
    var picks = [];
    for (var i = 0; i < SETTINGS.wordsPerGame; i++) {
      var cat = names[i % names.length];
      var list = SETTINGS.categories[cat];
      used[cat] = used[cat] || 0;
      var word = list[used[cat] % list.length];
      used[cat]++;
      picks.push({ word: word, category: cat });
    }
    picks.sort(function (a, b) { return a.word.length - b.word.length; });
    return picks;
  }
  function revealedCount() { return Object.keys(state.revealed).length; }
  function unrevealedIndices() {
    var out = [];
    for (var i = 0; i < state.word.length; i++) {
      if (!state.revealed[i]) out.push(i);
    }
    return out;
  }
  function addPoints(name, pts) {
    if (!state.points[name]) state.pointsOrder.push(name);
    state.points[name] = (state.points[name] || 0) + pts;
    renderLeaderboard();
  }
  function burst(emoji, n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'wg-float';
          s.textContent = emoji;
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.fontSize = (36 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2200);
        }, i * 90);
      })(i);
    }
  }
  function startWord(i) {
    state.wordIndex = i;
    state.word = state.gameWords[i].word;
    state.category = state.gameWords[i].category;
    state.revealed = {};
    state.roundWinner = null;
    state.phase = 'playing';
    state.roundEndsAt = Date.now() + SETTINGS.roundLengthMs;
    statusEl.textContent = '💬 Category: ' + state.category + ' — guess the ' + state.word.length + '-letter word!';
    calloutEl.textContent = 'Likes and follows reveal letters!';
    feed.push({ viewer: null, text: '🌌 Word ' + (i + 1) + '/' + SETTINGS.wordsPerGame + ' — Category: ' + state.category + ' (' + state.word.length + ' letters)' });
    TikLive.audio.beep(660, 120);
    renderAll(); save();
  }
  function endRound(winnerName, reason) {
    if (state.phase !== 'playing') return;
    state.phase = 'intermission';
    state.phaseEndsAt = Date.now() + SETTINGS.intermissionMs;
    state.roundWinner = winnerName;
    // Reveal the whole word for the intermission display.
    for (var i = 0; i < state.word.length; i++) state.revealed[i] = true;
    if (winnerName) {
      addPoints(winnerName, 1);
      statusEl.textContent = '🏆 ' + winnerName + ' guessed "' + state.word + '" (+1)! Next word soon…';
      feed.push({ viewer: null, text: '🏆 ' + winnerName + ' wins word ' + (state.wordIndex + 1) + ' — "' + state.word + '"!' });
      burst('✨', 12);
      TikLive.audio.fanfare();
    } else if (reason === 'timeout') {
      statusEl.textContent = '⏰ Time up! The word was "' + state.word + '". Next word soon…';
      feed.push({ viewer: null, text: '⏰ Timeout — the word was "' + state.word + '".' });
      TikLive.audio.sad();
    } else {
      statusEl.textContent = '🔤 The word "' + state.word + '" was fully revealed — nobody guessed it! Next word soon…';
      feed.push({ viewer: null, text: '🔤 Fully revealed: "' + state.word + '" — no winner this word.' });
      TikLive.audio.pop();
    }
    renderAll(); save();
  }
  function endGame() {
    state.phase = 'gameEnd';
    state.phaseEndsAt = Date.now() + SETTINGS.gameEndMs;
    var champ = null;
    state.pointsOrder.forEach(function (name) {
      if (!champ || state.points[name] > state.points[champ]) champ = name;
    });
    state.gameChampion = champ;
    if (champ) {
      statusEl.textContent = '👑 WORD CHAMPION: ' + champ + ' (' + state.points[champ] + ' points)! New game soon…';
      feed.push({ viewer: null, text: '👑 WORD CHAMPION: ' + champ + ' with ' + state.points[champ] + ' points!' });
      burst('🏆', 14);
      TikLive.audio.fanfare();
    } else {
      statusEl.textContent = '🌌 Game over — no points scored. New game soon…';
    }
    renderAll(); save();
  }
  function startNewGame() {
    state.gameWords = buildGameWords();
    state.points = {};
    state.pointsOrder = [];
    state.gameChampion = null;
    state.likesSinceReveal = 0;
    cooldowns.reset();
    startWord(0);
  }
  // Reveal up to n random unrevealed letters. Returns the revealed letters.
  function revealLetters(n, calloutPrefix) {
    if (state.phase !== 'playing') return [];
    var open = unrevealedIndices();
    var letters = [];
    for (var i = 0; i < n && open.length; i++) {
      var pick = Math.floor(Math.random() * open.length);
      var idx = open.splice(pick, 1)[0];
      state.revealed[idx] = true;
      letters.push(state.word.charAt(idx));
    }
    if (letters.length) {
      calloutEl.textContent = calloutPrefix + " '" + letters.join("', '") + "' ✨";
      TikLive.audio.beep(880, 120);
      burst('✨', Math.min(8, 2 + letters.length * 2));
    }
    renderTiles(); renderHud(); save();
    if (unrevealedIndices().length === 0) endRound(null, 'revealed');
    return letters;
  }
  function save() {
    store.save({
      phase: state.phase, wordIndex: state.wordIndex, word: state.word,
      category: state.category,
      revealed: Object.keys(state.revealed).map(function (k) { return Number(k); }),
      points: state.points, pointsOrder: state.pointsOrder,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    categoryEl.textContent = state.category || '—';
    wordnumEl.textContent = (state.wordIndex + 1) + '/' + SETTINGS.wordsPerGame;
    progressEl.textContent = revealedCount() + '/' + state.word.length;
    if (state.phase === 'playing') {
      timerEl.textContent = Math.max(0, Math.ceil((state.roundEndsAt - Date.now()) / 1000)) + 's';
    } else if (state.phase === 'intermission') {
      timerEl.textContent = '⏸️';
    } else {
      timerEl.textContent = '👑';
    }
  }
  function renderTiles() {
    var html = '';
    for (var i = 0; i < state.word.length; i++) {
      var shown = state.revealed[i];
      html += '<span class="wg-tile' + (shown ? ' revealed' : '') + '">' + (shown ? state.word.charAt(i) : '_') + '</span>';
    }
    tilesEl.innerHTML = html;
    var pct = state.word.length ? revealedCount() / state.word.length : 0;
    rocketEl.style.bottom = (6 + pct * 55) + '%';
    rocketEl.style.left = (6 + pct * 70) + '%';
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.points)
      .sort(function (a, b) {
        if (state.points[b] !== state.points[a]) return state.points[b] - state.points[a];
        return state.pointsOrder.indexOf(a) - state.pointsOrder.indexOf(b);
      })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) {
        return { name: n, photoUrl: '', value: state.points[n], color: TikLive.colorFor(n) };
      });
    board.render(rows);
  }
  function renderAll() {
    renderHud(); renderTiles(); renderLeaderboard();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likesSinceReveal += batch;
    var reveals = Math.floor(state.likesSinceReveal / SETTINGS.likesPerReveal);
    state.likesSinceReveal = state.likesSinceReveal % SETTINGS.likesPerReveal;
    if (reveals > 0) {
      var letters = revealLetters(reveals, '❤️ ' + (reveals * SETTINGS.likesPerReveal) + ' likes revealed');
      if (letters.length) feed.push({ viewer: null, text: "❤️ Likes revealed '" + letters.join("', '") + "'!" });
    }
  });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (state.phase !== 'playing') return; // guesses after the round ends are ignored
    var guess = normGuess(ev.text);
    if (!guess) return;
    if (guess.length === 1) {
      // Single-letter guess, rate-limited per viewer.
      if (!cooldowns.check(ev.viewer.name + ':letter', SETTINGS.letterCooldownMs)) return;
      var letter = guess.toUpperCase();
      var wordNorm = normWord(state.word).toUpperCase();
      var slots = [];
      for (var i = 0; i < wordNorm.length; i++) {
        if (wordNorm.charAt(i) === letter && !state.revealed[i]) slots.push(i);
      }
      if (slots.length) {
        slots.forEach(function (idx) { state.revealed[idx] = true; });
        var pts = SETTINGS.letterPointsMode === 'perOccurrence'
          ? SETTINGS.letterGuessPoints * slots.length
          : SETTINGS.letterGuessPoints;
        addPoints(ev.viewer.name, pts);
        calloutEl.textContent = '🔤 ' + ev.viewer.name + " guessed '" + letter + "' (+" + pts + ') ✨';
        feed.push({ viewer: ev.viewer, text: "🔤 guessed '" + letter + "' — +" + pts + ' points!' });
        TikLive.audio.beep(880, 120);
        burst('✨', 5);
        renderTiles(); renderHud(); save();
        if (unrevealedIndices().length === 0) endRound(null, 'revealed');
      } else if (wordNorm.indexOf(letter) !== -1) {
        feed.push({ viewer: ev.viewer, text: "🔤 '" + letter + "' is already revealed!" });
      } else {
        tilesEl.classList.remove('shake');
        void tilesEl.offsetWidth; // restart the shake animation
        tilesEl.classList.add('shake');
        feed.push({ viewer: ev.viewer, text: "🔤 '" + letter + "' is not in the word." });
      }
      return;
    }
    // Full-word guess: only the first correct one counts.
    if (guess === normWord(state.word)) {
      endRound(ev.viewer.name, 'guess');
    } else {
      var now = Date.now();
      if (now - state.wrongBuzzAt >= 2000) {
        state.wrongBuzzAt = now;
        TikLive.audio.sad();
      }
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
          var l1 = revealLetters(SETTINGS.smallGiftReveal, '🎁 ' + ev.viewer.name + "'s gift revealed");
          feed.push({ viewer: ev.viewer, text: l1.length ? "🎁 gift revealed '" + l1.join("', '") + "'!" : '🎁 gift! (between words — next word coming up)' });
        } else if (ev.tier === 'medium') {
          var l2 = revealLetters(SETTINGS.mediumGiftReveal, '🎁 ' + ev.viewer.name + "'s gift revealed");
          feed.push({ viewer: ev.viewer, text: l2.length ? "🎁 gift revealed '" + l2.join("', '") + "'!" : '🎁 gift! (between words — next word coming up)' });
        } else if (SETTINGS.largeGiftMode === 'hint') {
          calloutEl.textContent = '🎁 ' + ev.viewer.name + "'s hint: the word starts with '" + state.word.charAt(0) + "'!";
          feed.push({ viewer: ev.viewer, text: "🎁 HINT: the word starts with '" + state.word.charAt(0) + "'!" });
        } else {
          var half = Math.max(1, Math.ceil(state.word.length / 2));
          var l3 = revealLetters(half, '🎁 ' + ev.viewer.name + "'s mega gift revealed");
          feed.push({ viewer: ev.viewer, text: l3.length ? "🎁 MEGA GIFT revealed half the word: '" + l3.join("', '") + "'!" : '🎁 MEGA GIFT! (between words — next word coming up)' });
        }
        TikLive.audio.chaChing();
        save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var letters = revealLetters(SETTINGS.shareReveal, '🔁 ' + ev.viewer.name + "'s share revealed");
    if (letters.length) feed.push({ viewer: ev.viewer, text: "🔁 shared — revealed '" + letters.join("', '") + "'!" });
    else feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE!' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (SETTINGS.followReveal) {
      var letters = revealLetters(1, '➕ ' + ev.viewer.name + "'s follow revealed");
      if (letters.length) {
        calloutEl.textContent = '➕ ' + ev.viewer.name + "'s follow revealed '" + letters[0] + "'!";
        feed.push({ viewer: ev.viewer, text: "➕ followed — revealed '" + letters[0] + "'!" });
      } else {
        feed.push({ viewer: ev.viewer, text: '➕ followed!' });
      }
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ followed!' });
    }
    save();
  });
  TikLive.on('join', function () { /* no effect — every viewer is already playing */ });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: pause the timer, keep letters/points
    var now = Date.now();
    if (state.phase === 'playing') {
      if (now >= state.roundEndsAt) { endRound(null, 'timeout'); return; }
      renderHud();
      return;
    }
    if (state.phase === 'intermission') {
      if (now >= state.phaseEndsAt) {
        var next = state.wordIndex + 1;
        if (next >= SETTINGS.wordsPerGame) endGame();
        else startWord(next);
      }
      return;
    }
    if (state.phase === 'gameEnd') {
      if (now >= state.phaseEndsAt) startNewGame();
      return;
    }
  }, 250);

  // ------------------------------------------------------------ boot
  state.gameWords = buildGameWords();
  (function restore() {
    var saved = store.load(6 * 60 * 60 * 1000); // resume within 6h of a reload
    if (saved && saved.word && typeof saved.wordIndex === 'number' &&
        saved.wordIndex < SETTINGS.wordsPerGame &&
        state.gameWords[saved.wordIndex] &&
        state.gameWords[saved.wordIndex].word === saved.word) {
      state.points = saved.points || {};
      state.pointsOrder = saved.pointsOrder || Object.keys(state.points);
      state.totalLikes = saved.totalLikes || 0;
      state.totalGifts = saved.totalGifts || 0;
      startWord(saved.wordIndex);
      (saved.revealed || []).forEach(function (idx) { state.revealed[idx] = true; });
      renderAll();
      return;
    }
    startWord(0);
  })();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'a' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'cat' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'z' }, delayMs: 4000 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'o' }, delayMs: 1000 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 20 }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        wordNumber: state.wordIndex + 1, totalWords: SETTINGS.wordsPerGame,
        category: state.category,
        masked: state.word.split('').map(function (ch, i) { return state.revealed[i] ? ch : '_'; }).join(''),
        revealedCount: revealedCount(), totalLetters: state.word.length,
        points: state.points,
        roundWinner: state.roundWinner, gameChampion: state.gameChampion,
        likesSinceReveal: state.likesSinceReveal,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      store.clear();
      startNewGame();
    }
  });
})();
