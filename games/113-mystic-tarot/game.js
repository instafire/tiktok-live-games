/* Mystic Tarot — a gentle reading table. Viewers type 🔮 or ask a
   question, join the queue, and get a 3-card spread (past / present /
   future) dealt face-up one by one with original meanings and a
   warm, entertainment-only verdict. Gifts jump the queue / upgrade
   to a 5-card VIP spread; likes feed the candles. No win/lose —
   readings run until the streamer ends the LIVE. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '113-mystic-tarot',
    // Spread + queue (suggested defaults — not stated on the page).
    spreadSize: 3,                // past / present / future
    vipSpreadSize: 5,             // upgraded VIP spread
    welcomeSpreadSize: 1,         // one-card follow welcome pull
    queueMax: 10,                 // shown/active cap; overflow keeps
                                  // its position number and carries
                                  // over — requests never drop
    queueDisplayMax: 5,           // rows drawn in the queue panel
    // Reading pace. TEST-SHORTENED so a full reading + verdict fits
    // the harness; real-stream values in the comments.
    shuffleMs: 900,               // real: 3000
    flipMs: 1050,                 // real: 9000 (reading ≈ 30–45 s)
    verdictMs: 2800,              // real: 8000
    idleGapMs: 500,               // real: 2000 between readings
    // Unattended fallback: readings auto-advance on the timers above
    // so OBS never stalls. Streamer Space/button pre-empts any step.
    // Set false and every step waits for the streamer. Gifts never
    // trigger the fallback.
    autoAdvance: true,
    // Gift behaviour (not stated on the page — suggested default).
    // giftMode 'jump' (default): medium+ jumps to the front of the
    // queue, large also upgrades to the 5-card VIP spread.
    // 'upgrade-only': no jump; medium+ upgrades the spread instead.
    // 'off': gifts only feed candle energy (gifter still auto-joins).
    giftMode: 'jump',
    giftJumpThresholdCoins: 100,  // medium tier and up
    giftVipThresholdCoins: 500,   // large tier and up
    giftGapMs: 400,               // FIFO gift pacing, never drops
    smallGiftEnergy: 30,          // candle offering from a small gift
    // Likes / follow / share (suggested defaults).
    energyPerLike: 1,
    energyGoal: 100,              // full meter = candles flare +
                                  // heart stamp on the reading
    shareEnergy: 20,
    welcomePullOnFollow: true,    // follower gets a 1-card pull
    commentCooldownMs: 1000,      // floating-star spam guard
    // Display + safety.
    showQuestion: true,           // privacy toggle (streamer Q key)
    questionMaxChars: 90,
    verdictStyle: 'gentle',       // only style shipped: warm,
                                  // positive-leaning, entertainment
    blocklist: ['damn', 'hell', 'shit', 'fuck', 'bitch', 'bastard',
      'idiot', 'stupid', 'hate you', 'kill', 'die', 'suicide',
      'http://', 'https://', 'www.', '.com', 'crypto giveaway'],
    rngSeed: 113,
    randomizeSeedOnLoad: false,
    saveIntervalMs: 30000
  };
  var POSITIONS = {
    1: ['✨ TODAY’S SPARK'],
    3: ['🌙 PAST', '🔮 PRESENT', '⭐ FUTURE'],
    5: ['🌙 PAST', '🔮 PRESENT', '🎁 HIDDEN GIFT', '🌱 GENTLE CHALLENGE', '⭐ FUTURE']
  };
  // Original 22-card deck, written for this game. Meanings are
  // template text (not copied from any published deck) and every
  // card leans warm: glow 2 = bright, 1 = warm, 0 = a gentle pause.
  // No card or verdict ever speaks of health, death, money loss or
  // relationships ending.
  var DECK = [
    { name: 'The Wanderer', emoji: '🧭', key: 'a fresh step', glow: 2, meaning: 'A new path opens under your feet. Curiosity is your compass today.' },
    { name: 'The Lantern', emoji: '🏮', key: 'quiet guidance', glow: 2, meaning: 'Someone kind is lighting the way. Follow the small warm signs.' },
    { name: 'The Moon Garden', emoji: '🌙', key: 'dreams ripening', glow: 1, meaning: 'What you planted in secret is growing. Rest, and let it bloom.' },
    { name: 'The Sun', emoji: '☀️', key: 'clear joy', glow: 2, meaning: 'Plain happiness, no riddle attached. Soak it up and share it.' },
    { name: 'The Star', emoji: '⭐', key: 'hope returning', glow: 2, meaning: 'A wish you whispered is travelling back toward you.' },
    { name: 'The River', emoji: '🏞️', key: 'going with the flow', glow: 1, meaning: 'Pushing less gets you further. Let the current help.' },
    { name: 'The Key', emoji: '🗝️', key: 'a door unlocking', glow: 2, meaning: 'The answer is simpler than it looks — and already in your hand.' },
    { name: 'The Mirror', emoji: '🪞', key: 'seeing yourself kindly', glow: 1, meaning: 'Look again, softer this time. You are doing better than you think.' },
    { name: 'The Compass Rose', emoji: '🌹', key: 'true north', glow: 1, meaning: 'Your heart already picked a direction. Trust the first tug.' },
    { name: 'The Phoenix Feather', emoji: '🪶', key: 'rising lighter', glow: 2, meaning: 'An old weight is lifting. You get to start this chapter lighter.' },
    { name: 'The Lighthouse', emoji: '🗼', key: 'steady through fog', glow: 1, meaning: 'Things feel foggy, but your light is steady. Ships find you.' },
    { name: 'The Seed', emoji: '🌱', key: 'small beginnings', glow: 1, meaning: 'Tiny effort now, tall tree later. Water it a little every day.' },
    { name: 'The Rainbow Bridge', emoji: '🌈', key: 'after the rain', glow: 2, meaning: 'The grey patch is ending. Colour is already on its way back.' },
    { name: 'The Owl', emoji: '🦉', key: 'patient wisdom', glow: 0, meaning: 'Wait and watch a little longer. The wise move reveals itself.' },
    { name: 'The Hourglass', emoji: '⏳', key: 'timing ripening', glow: 0, meaning: 'Not yet — but soon. Good things are still in the oven.' },
    { name: 'The Anchor', emoji: '⚓', key: 'staying grounded', glow: 1, meaning: 'Hold your ground gently. Stability is your superpower right now.' },
    { name: 'The Kite', emoji: '🪁', key: 'playful lift', glow: 2, meaning: 'Loosen your grip and let joy pull you upward for a while.' },
    { name: 'The Teacup', emoji: '🍵', key: 'a cosy pause', glow: 0, meaning: 'Slow down and warm your hands. The answer comes when you rest.' },
    { name: 'The Firefly Jar', emoji: '🫙', key: 'small lights together', glow: 1, meaning: 'Friends and small kindnesses add up to real light.' },
    { name: 'The Mountain Path', emoji: '🏔️', key: 'steady climb', glow: 1, meaning: 'One step, then the next. The view from higher up is worth it.' },
    { name: 'The Open Window', emoji: '🪟', key: 'fresh air', glow: 2, meaning: 'Let something new in — an idea, a person, a breeze of change.' },
    { name: 'The Golden Thread', emoji: '🧵', key: 'everything connects', glow: 2, meaning: 'Loose ends are weaving together into something beautiful.' }
  ];
  // Verdict templates by glow band — gentle/positive-leaning only.
  var VERDICTS = {
    bright: [
      '✨ YES — the cards are smiling. Walk toward it with your chin up.',
      '☀️ A warm YES. The path is lit; take the first step this week.',
      '🌈 YES, and sooner than you expect. Keep your heart open.'
    ],
    warm: [
      '🔮 A gentle YES, in its own good time. Nurture it and it grows.',
      '🌱 The cards lean YES — slowly, kindly, surely. Keep watering.',
      '🕯️ YES with patience. The candles say: steady hands, warm heart.'
    ],
    pause: [
      '⏳ WAIT a little — something lovely is still ripening for you.',
      '🌙 Not yet, dear heart. Rest first; the answer arrives softer.',
      '🍵 PAUSE and breathe. A change is coming, and it carries a gift.'
    ]
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'idle',              // idle -> shuffle -> dealing -> verdict
      queue: [],                  // {viewer, question, spread, vip, welcome}
      current: null,              // queue entry + cards/revealed/likes
      nextAt: 0,                  // auto-advance deadline
      readingsDone: 0, cardsDealt: 0, verdictsShown: 0, skipped: 0,
      energy: 0, heartStamps: 0, candleFlares: 0,
      recent: [],                 // {name, verdict, vip} newest first
      best: null,                 // reading of the hour {name, likes}
      giftQueue: [], nextGiftAt: 0,
      viewers: {},
      lastEvent: null, lastVerdict: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var energyBar = TikLive.progressBar('🕯️ CANDLE ENERGY');
  var $ = function (id) { return document.getElementById(id); };
  $('mt-feed').appendChild(feed.root);
  $('mt-energy-bar').appendChild(energyBar.root);

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function setStatus(t) { $('mt-status').textContent = t; }
  function setMoment(t) { $('mt-moment').textContent = t; }
  function setBanner(t, cls) {
    var b = $('mt-banner');
    b.textContent = t;
    b.className = cls || '';
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function positionsFor(spread) {
    return POSITIONS[spread] || POSITIONS[3];
  }
  function isBlocked(text) {
    var low = ' ' + String(text || '').toLowerCase() + ' ';
    return SETTINGS.blocklist.some(function (w) {
      return low.indexOf(w.toLowerCase()) !== -1;
    });
  }
  // Displayed question: verbatim unless blocked / hidden / empty.
  function displayQuestion(raw) {
    if (!SETTINGS.showQuestion) return 'a question kept private 🤫';
    var q = String(raw || '').replace(/🔮/g, '').trim();
    if (!q) return 'a question held in the heart 💜';
    if (isBlocked(q)) return 'a secret question 🤫';
    if (q.length > SETTINGS.questionMaxChars) {
      q = q.slice(0, SETTINGS.questionMaxChars - 1) + '…';
    }
    return q;
  }
  function queueIndexOf(name) {
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].viewer.name === name) return i;
    }
    return -1;
  }
  function isCurrent(name) {
    return !!(state.current && state.current.viewer.name === name);
  }
  function starBurst(n, label) {
    var fx = $('mt-fx');
    var glyphs = ['✨', '⭐', '💜', '🔮', '🌙'];
    for (var i = 0; i < n; i++) {
      var d = document.createElement('div');
      d.className = 'mt-fall';
      d.textContent = glyphs[Math.floor(rng() * glyphs.length)];
      d.style.left = (rng() * 94) + '%';
      d.style.top = '-40px';
      d.style.animationDelay = (rng() * 0.5) + 's';
      fx.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 3000); })(d);
    }
    if (label) setMoment(label);
  }
  function floatingStar(name, glyph) {
    var el = document.createElement('div');
    el.className = 'mt-star';
    el.textContent = glyph + ' ' + name;
    el.style.left = (20 + rng() * 60) + '%';
    el.style.top = (30 + rng() * 34) + '%';
    $('mt-scene').appendChild(el);
    setTimeout(function () { el.remove(); }, 3500);
  }
  function nodReader() {
    var r = $('mt-reader');
    r.classList.add('nod');
    setTimeout(function () { r.classList.remove('nod'); }, 420);
  }
  function flareCandles() {
    ['mt-candle-l', 'mt-candle-r'].forEach(function (id) {
      $(id).classList.add('flare');
      setTimeout(function () { $(id).classList.remove('flare'); }, 1600);
    });
  }

  // ------------------------------------------------------------ queue
  function enqueue(entry, front) {
    var idx = queueIndexOf(entry.viewer.name);
    if (idx !== -1) return idx;               // one active request
    if (front) state.queue.unshift(entry);
    else state.queue.push(entry);
    return queueIndexOf(entry.viewer.name);
  }
  function joinQueue(viewer, rawQuestion, opts) {
    opts = opts || {};
    if (isCurrent(viewer.name)) {
      setStatus('🔮 ' + viewer.name + ', your cards are on the table right now!');
      return -1;
    }
    var existing = queueIndexOf(viewer.name);
    if (existing !== -1) {
      setStatus('🔮 ' + viewer.name + ', you’re #' + (existing + 1) +
        ' in line — the cards remember you.');
      feed.push({ viewer: viewer, text: '🔮 already #' + (existing + 1) + ' in line' });
      render();
      return existing;
    }
    var entry = {
      viewer: viewer,
      question: rawQuestion || '',
      spread: opts.spread || SETTINGS.spreadSize,
      vip: !!opts.vip,
      welcome: !!opts.welcome
    };
    var pos = enqueue(entry, !!opts.front);
    state.lastEvent = 'queue:' + viewer.name + ':#' + (pos + 1);
    if (state.phase === 'idle') {
      startNextReading();
    } else {
      setStatus('🔮 ' + viewer.name + ' joins the queue at #' + (pos + 1) +
        (entry.vip ? ' — VIP!' : '') + (entry.welcome ? ' — welcome pull!' : ''));
      feed.push({ viewer: viewer, text: '🔮 #' + (pos + 1) + ' in the reading queue' });
    }
    render();
    save();
    return pos;
  }

  // ------------------------------------------------------------ reading flow
  function drawCards(n) {
    var deck = DECK.slice();
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    return deck.slice(0, n);
  }
  function startNextReading() {
    if (state.phase !== 'idle' || !state.queue.length) { renderIdle(); return; }
    var entry = state.queue.shift();
    state.current = {
      viewer: entry.viewer, question: entry.question,
      spread: entry.spread, vip: entry.vip, welcome: entry.welcome,
      cards: drawCards(entry.spread), revealed: 0,
      likes: 0, heartStamped: false, verdict: null
    };
    state.phase = 'shuffle';
    state.nextAt = now() + SETTINGS.shuffleMs;
    state.lastEvent = 'reading:' + entry.viewer.name;
    setBanner(entry.vip ? '👑 VIP READING FOR ' + entry.viewer.name.toUpperCase() + ' 👑'
      : entry.welcome ? '💜 WELCOME PULL FOR ' + entry.viewer.name.toUpperCase()
      : '🔮 READING FOR ' + entry.viewer.name.toUpperCase() + ' 🔮',
      entry.vip ? 'vip' : '');
    setStatus('🃏 The reader shuffles for ' + entry.viewer.name + '… breathe in, breathe out.');
    setMoment(entry.vip ? '👑 VIP ' + entry.spread + '-card spread — gift magic at work'
      : '🃏 ' + entry.spread + '-card spread · ❤️ likes feed the candles');
    feed.push({ viewer: entry.viewer, text: '🃏 reading begins' });
    TikLive.audio.pop();
    nodReader();
    render();
    save();
  }
  function revealNextCard() {
    var cur = state.current;
    if (!cur || cur.revealed >= cur.cards.length) return;
    var card = cur.cards[cur.revealed];
    cur.revealed++;
    state.cardsDealt++;
    state.lastEvent = 'card:' + card.name + ':' + cur.viewer.name;
    setStatus(card.emoji + ' ' + card.name + ' — ' + card.meaning);
    TikLive.audio.beep(620 + cur.revealed * 90, 220);
    nodReader();
    render();
  }
  function showVerdict() {
    var cur = state.current;
    if (!cur) return;
    var glow = cur.cards.reduce(function (s, c) { return s + c.glow; }, 0);
    var avg = glow / Math.max(1, cur.cards.length);
    var band = avg >= 1.4 ? 'bright' : avg >= 0.8 ? 'warm' : 'pause';
    var options = VERDICTS[band];
    cur.verdict = options[Math.floor(rng() * options.length)];
    state.phase = 'verdict';
    state.nextAt = now() + SETTINGS.verdictMs;
    state.verdictsShown++;
    state.lastVerdict = cur.verdict;
    state.lastEvent = 'verdict:' + cur.viewer.name;
    setBanner('✨ THE CARDS HAVE SPOKEN ✨', 'verdict');
    $('mt-verdict-emoji').textContent = cur.heartStamped ? '💜🔮💜' : '🔮✨';
    $('mt-verdict-text').textContent = cur.verdict;
    $('mt-verdict-sub').textContent = 'For ' + cur.viewer.name + ' · ' +
      cur.cards.map(function (c) { return c.emoji + ' ' + c.name; }).join('  ') +
      ' · for entertainment — trust your own heart first 💜';
    $('mt-verdict').classList.remove('hidden');
    setStatus('✨ ' + cur.viewer.name + '’s verdict is on the table. Screenshot it! 📸');
    if (band === 'bright') { TikLive.audio.fanfare(); starBurst(22); }
    else if (band === 'warm') { TikLive.audio.chaChing(); starBurst(12); }
    else { TikLive.audio.beep(392, 420); }
    flareCandles();
    render();
  }
  function finishReading(counted) {
    var cur = state.current;
    if (cur && counted) {
      state.readingsDone++;
      state.recent.unshift({ name: cur.viewer.name, verdict: cur.verdict || '',
        vip: cur.vip, likes: cur.likes });
      state.recent = state.recent.slice(0, 6);
      if (!state.best || cur.likes > state.best.likes) {
        state.best = { name: cur.viewer.name, likes: cur.likes };
      }
      feed.push({ viewer: cur.viewer, text: '✨ reading complete' });
    }
    state.current = null;
    state.phase = 'idle';
    $('mt-verdict').classList.add('hidden');
    save();
    if (state.queue.length) {
      state.nextAt = now() + SETTINGS.idleGapMs;
      setBanner('🔮 NEXT READING COMING UP… 🔮');
      setStatus('🌙 The reader gathers the cards. Next soul, step forward…');
      render();
    } else {
      renderIdle();
    }
  }
  // One step of the reading, whoever calls it (timer fallback or
  // streamer). Streamer input always pre-empts the timer.
  function advance() {
    if (state.phase === 'idle') { startNextReading(); return; }
    if (state.phase === 'shuffle') {
      state.phase = 'dealing';
      revealNextCard();
      state.nextAt = now() + SETTINGS.flipMs;
    } else if (state.phase === 'dealing') {
      if (state.current && state.current.revealed < state.current.cards.length) {
        revealNextCard();
        state.nextAt = now() + SETTINGS.flipMs;
      } else {
        showVerdict();
      }
    } else if (state.phase === 'verdict') {
      finishReading(true);
    }
    render();
  }
  function renderIdle() {
    if (state.phase !== 'idle' || state.current) return;
    setBanner('🔮 TYPE 🔮 FOR YOUR READING 🔮');
    setStatus('🌙 The table is ready. Comment 🔮 or ask a question ending in “?”');
    setMoment('🎁 medium gift = VIP queue jump · large = jump + 5-card spread · ❤️ likes feed the candles');
    render();
  }

  // ------------------------------------------------------------ energy
  function addEnergy(n, label) {
    state.energy += n;
    while (state.energy >= SETTINGS.energyGoal) {
      state.energy -= SETTINGS.energyGoal;
      state.candleFlares++;
      flareCandles();
      if (state.current && !state.current.heartStamped) {
        state.current.heartStamped = true;
        state.heartStamps++;
        setMoment('💜 Heart stamp! The candles flare for ' + state.current.viewer.name + '’s reading!');
        feed.push({ text: '💜 heart stamp on ' + state.current.viewer.name + '’s reading' });
      } else {
        setMoment('🕯️ The candles flare with all your love!');
        feed.push({ text: '🕯️ candle flare #' + state.candleFlares });
      }
      TikLive.audio.chaChing();
      starBurst(10);
    }
    if (label) setMoment(label);
    render();
  }

  // ------------------------------------------------------------ gifts
  function applyGift(g) {
    var viewer = rememberViewer(g.viewer);
    var jump = g.coins >= SETTINGS.giftJumpThresholdCoins;
    var vip = g.coins >= SETTINGS.giftVipThresholdCoins;
    state.lastEvent = 'gift:' + g.tier + ':' + viewer.name;
    TikLive.audio.chaChing();
    starBurst(vip ? 24 : jump ? 14 : 7);
    if (SETTINGS.giftMode === 'off' || !jump) {
      // Small gift (or gifts-off mode): candle offering. The gifter
      // still auto-joins the queue — paid gifts never drop.
      addEnergy(SETTINGS.smallGiftEnergy);
      setStatus('🕯️ ' + viewer.name + '’s gift feeds the candles. Thank you!');
      feed.push({ viewer: viewer, text: '🎁 candle offering' });
      if (!isCurrent(viewer.name) && queueIndexOf(viewer.name) === -1) {
        joinQueue(viewer, '', {});
      }
      render(); save();
      return;
    }
    var spread = vip || SETTINGS.giftMode === 'upgrade-only'
      ? SETTINGS.vipSpreadSize : SETTINGS.spreadSize;
    if (isCurrent(viewer.name)) {
      // Upgrade the live reading in place when cards remain face-down.
      var cur = state.current;
      if (vip && cur.cards.length < SETTINGS.vipSpreadSize &&
          state.phase !== 'verdict') {
        var extra = drawCards(SETTINGS.vipSpreadSize)
          .filter(function (c) {
            return !cur.cards.some(function (x) { return x.name === c.name; });
          })
          .slice(0, SETTINGS.vipSpreadSize - cur.cards.length);
        cur.cards = cur.cards.concat(extra);
        cur.spread = cur.cards.length;
        cur.vip = true;
        setBanner('👑 VIP UPGRADE FOR ' + viewer.name.toUpperCase() + ' 👑', 'vip');
        setStatus('👑 ' + viewer.name + ' upgraded their own reading to ' +
          cur.cards.length + ' cards!');
        feed.push({ viewer: viewer, text: '👑 VIP upgrade mid-reading' });
      } else {
        addEnergy(SETTINGS.smallGiftEnergy * 2);
        setStatus('💜 ' + viewer.name + ' showers their own reading with love!');
        feed.push({ viewer: viewer, text: '🎁 gift love on their reading' });
      }
      render(); save();
      return;
    }
    var idx = queueIndexOf(viewer.name);
    if (idx !== -1) {
      var entry = state.queue[idx];
      entry.spread = Math.max(entry.spread, spread);
      entry.vip = entry.vip || vip;
      if (SETTINGS.giftMode === 'jump') {
        state.queue.splice(idx, 1);
        state.queue.unshift(entry);
      }
      setStatus('👑 ' + viewer.name + '’s gift ' +
        (SETTINGS.giftMode === 'jump' ? 'jumps them to the front' : 'upgrades their spread') +
        (entry.vip ? ' — VIP ' + entry.spread + '-card reading!' : '!'));
      feed.push({ viewer: viewer, text: '🎁 ' + (entry.vip ? 'VIP jump!' : 'queue jump!') });
    } else {
      joinQueue(viewer, '', {
        front: SETTINGS.giftMode === 'jump',
        spread: spread, vip: vip
      });
      setStatus('👑 ' + viewer.name + ' gifts their way ' +
        (SETTINGS.giftMode === 'jump' ? 'to the front of the queue' : 'into a VIP spread') + '!');
      feed.push({ viewer: viewer, text: '🎁 VIP reading claimed' });
    }
    render(); save();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalComments++;
    var text = (ev.text || '').trim();
    var asks = text.indexOf('🔮') !== -1 || /[?？]\s*$/.test(text);
    if (asks) {
      state.lastEvent = 'ask:' + viewer.name;
      joinQueue(viewer, text, {});
    } else {
      // Ordinary comments float as stars; they never interrupt.
      if (state.cooldowns.check('star:' + viewer.name, SETTINGS.commentCooldownMs)) {
        floatingStar(viewer.name, '✨');
      }
      state.lastEvent = 'comment:' + viewer.name;
      feed.push({ viewer: viewer, text: '💬 ' + text.slice(0, 42) });
      render();
    }
  });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.totalLikes += batch;
    if (state.current) state.current.likes += batch;
    addEnergy(batch * SETTINGS.energyPerLike);
    render();
  });
  TikLive.on('like', function (ev) {
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    state.giftQueue.push({ viewer: ev.viewer, coins: ev.coins, tier: ev.tier });
    render();
  });
  TikLive.on('follow', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalFollows++;
    state.lastEvent = 'follow:' + viewer.name;
    floatingStar(viewer.name, '💜');
    feed.push({ viewer: viewer, text: '➕ followed — welcome pull!' });
    TikLive.audio.pop();
    if (SETTINGS.welcomePullOnFollow && !isCurrent(viewer.name) &&
        queueIndexOf(viewer.name) === -1) {
      joinQueue(viewer, '', { spread: SETTINGS.welcomeSpreadSize, welcome: true });
    } else {
      setMoment('💜 ' + viewer.name + ' followed — welcome to the table!');
      render();
    }
  });
  TikLive.on('share', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalShares++;
    state.lastEvent = 'share:' + viewer.name;
    starBurst(18, '🔁 ' + viewer.name + ' shared — a starburst over the table!');
    feed.push({ viewer: viewer, text: '🔁 shared — ✨ starburst' });
    TikLive.audio.pop();
    addEnergy(SETTINGS.shareEnergy);
    render();
  });
  TikLive.on('join', function (ev) {
    var viewer = rememberViewer(ev.viewer);
    state.totalJoins++;
    state.lastEvent = 'join:' + viewer.name;
    floatingStar(viewer.name, '🌙');
    feed.push({ viewer: viewer, text: '👋 joined the table — type 🔮!' });
    render();
  });

  // ------------------------------------------------------------ streamer input
  function streamerNext() { advance(); }
  function streamerSkip() {
    if (!state.current) return;
    state.skipped++;
    feed.push({ text: '⏭️ streamer skipped ' + state.current.viewer.name + '’s reading' });
    finishReading(false);
    render();
  }
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { streamerNext(); e.preventDefault(); }
    else if (e.key === 'n' || e.key === 'N') streamerSkip();
    else if (e.key === 'q' || e.key === 'Q') toggleQuestion();
  });
  $('mt-btn-next').addEventListener('click', streamerNext);
  $('mt-btn-skip').addEventListener('click', streamerSkip);
  $('mt-btn-auto').addEventListener('click', function () {
    SETTINGS.autoAdvance = !SETTINGS.autoAdvance;
    this.textContent = '🤖 Auto-advance: ' + (SETTINGS.autoAdvance ? 'ON' : 'OFF');
    if (!SETTINGS.autoAdvance) setStatus('🃏 Auto-advance off — streamer deals with Space.');
    render();
  });
  function toggleQuestion() {
    SETTINGS.showQuestion = !SETTINGS.showQuestion;
    $('mt-btn-question').textContent =
      '❓ Questions: ' + (SETTINGS.showQuestion ? 'SHOWN' : 'HIDDEN');
    render();
  }
  $('mt-btn-question').addEventListener('click', toggleQuestion);

  // ------------------------------------------------------------ render
  function renderCards() {
    var wrap = $('mt-cards');
    var cur = state.current;
    var spread = cur ? cur.cards.length : SETTINGS.spreadSize;
    var positions = positionsFor(spread);
    wrap.className = spread >= 5 ? 'vip' : spread === 1 ? 'single' : '';
    wrap.innerHTML = '';
    for (var i = 0; i < spread; i++) {
      var card = cur ? cur.cards[i] : null;
      var revealed = !!(cur && i < cur.revealed);
      var slot = document.createElement('div');
      slot.className = 'mt-card-slot' + (revealed ? ' revealed' : '');
      slot.innerHTML =
        '<div class="mt-card-pos">' + TikLive.escapeHtml(positions[i] || '') + '</div>' +
        '<div class="mt-card' + (revealed ? ' flipped' : '') + '">' +
          '<div class="mt-card-inner">' +
            '<div class="mt-card-face mt-card-back"><span class="mt-back-star">✦</span><span>🔮</span></div>' +
            '<div class="mt-card-face mt-card-front">' +
              '<div class="mt-card-emoji">' + (card ? card.emoji : '🔮') + '</div>' +
              '<div class="mt-card-name">' + TikLive.escapeHtml(card ? card.name : '') + '</div>' +
              '<div class="mt-card-key">' + TikLive.escapeHtml(card ? card.key : '') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="mt-card-meaning">' +
          TikLive.escapeHtml(revealed && card ? card.meaning : ' ') + '</div>';
      wrap.appendChild(slot);
    }
    $('mt-shuffle').classList.toggle('hidden', state.phase !== 'shuffle');
  }
  function render() {
    $('mt-done').textContent = state.readingsDone;
    $('mt-qlen').textContent = state.queue.length;
    $('mt-energy').textContent = Math.round(state.energy);
    $('mt-hearts').textContent = state.heartStamps;
    energyBar.set(Math.round(state.energy), SETTINGS.energyGoal);
    energyBar.setValueText(Math.round(state.energy) + ' / ' + SETTINGS.energyGoal +
      ' · ' + state.candleFlares + ' flares');
    var asker = $('mt-asker');
    if (state.current) {
      asker.classList.remove('hidden');
      $('mt-asker-avatar').innerHTML = TikLive.avatarHTML(state.current.viewer, 64);
      $('mt-asker-text').innerHTML =
        TikLive.escapeHtml(state.current.viewer.name) +
        (state.current.vip ? ' <span class="mt-vip-tag">VIP</span>' : '') +
        (state.current.heartStamped ? ' 💜' : '') +
        '<span class="mt-q">“' +
        TikLive.escapeHtml(displayQuestion(state.current.question)) + '”</span>';
    } else {
      asker.classList.add('hidden');
    }
    renderCards();
    var qw = $('mt-queue');
    if (!state.queue.length) {
      qw.innerHTML = '<div class="tl-lb-empty">Queue is open — type 🔮</div>';
    } else {
      qw.innerHTML = state.queue.slice(0, SETTINGS.queueDisplayMax)
        .map(function (e, i) {
          return '<div class="mt-queue-row"><span class="mt-queue-pos">#' + (i + 1) +
            '</span>' + TikLive.avatarHTML(e.viewer, 34) +
            '<span class="mt-queue-name">' + TikLive.escapeHtml(e.viewer.name) +
            '</span>' + (e.vip ? '<span class="mt-vip-tag">VIP</span>' : '') +
            (e.welcome ? '<span>💜</span>' : '') + '</div>';
        }).join('') +
        (state.queue.length > SETTINGS.queueDisplayMax
          ? '<div class="tl-lb-empty">+' + (state.queue.length - SETTINGS.queueDisplayMax) +
            ' more waiting (next is #' + (SETTINGS.queueDisplayMax + 1) + ')</div>' : '');
    }
    var rw = $('mt-recent');
    rw.innerHTML = state.recent.length
      ? state.recent.slice(0, 4).map(function (r) {
          return '<div class="mt-recent-row"><span>' + (r.vip ? '👑' : '🔮') +
            '</span><span class="mt-queue-name">' + TikLive.escapeHtml(r.name) +
            '</span><span>❤️ ' + TikLive.fmtNum(r.likes) + '</span></div>';
        }).join('')
      : '<div class="tl-lb-empty">No readings yet tonight</div>';
    $('mt-spotlight').textContent = state.best
      ? '🏆 Reading of the hour: ' + state.best.name + ' · ❤️ ' +
        TikLive.fmtNum(state.best.likes) + ' likes during their reading'
      : '🏆 Reading of the hour: waiting for the first reading…';
  }

  // ------------------------------------------------------------ tick
  setInterval(function () {
    var t = now();
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.giftGapMs;
      applyGift(state.giftQueue.shift());
    }
    if (SETTINGS.autoAdvance && t >= state.nextAt) {
      if (state.phase === 'idle' && state.queue.length) startNextReading();
      else if (state.phase !== 'idle') advance();
    }
  }, 100);

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      queue: state.queue.map(function (e) {
        return { viewer: e.viewer, question: e.question,
          spread: e.spread, vip: e.vip, welcome: e.welcome };
      }),
      readingsDone: state.readingsDone, cardsDealt: state.cardsDealt,
      verdictsShown: state.verdictsShown, heartStamps: state.heartStamps,
      recent: state.recent, best: state.best
    });
  }
  setInterval(save, SETTINGS.saveIntervalMs);
  var saved = store.load(30 * 60 * 1000);
  if (saved) {
    state.queue = (saved.queue || []).map(function (e) {
      rememberViewer(e.viewer);
      return { viewer: state.viewers[e.viewer.name], question: e.question || '',
        spread: e.spread || SETTINGS.spreadSize, vip: !!e.vip, welcome: !!e.welcome };
    });
    state.readingsDone = saved.readingsDone || 0;
    state.cardsDealt = saved.cardsDealt || 0;
    state.verdictsShown = saved.verdictsShown || 0;
    state.heartStamps = saved.heartStamps || 0;
    state.recent = saved.recent || [];
    state.best = saved.best || null;
    if (state.queue.length) {
      setStatus('🔮 Welcome back — the queue was preserved, readings resume.');
      startNextReading();
    }
  }
  render();
  if (!state.current) renderIdle();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: function () {
      state = freshState();
      store.clear();
      $('mt-verdict').classList.add('hidden');
      renderIdle();
      render();
    },
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        queueLength: state.queue.length,
        queue: state.queue.map(function (e) { return e.viewer.name; }),
        currentAsker: state.current ? state.current.viewer.name : null,
        currentSpread: state.current ? state.current.cards.length : 0,
        currentVip: state.current ? state.current.vip : false,
        cardsRevealed: state.current ? state.current.revealed : 0,
        cardsOnTable: state.current
          ? state.current.cards.slice(0, state.current.revealed)
              .map(function (c) { return c.name; }) : [],
        verdict: state.current ? state.current.verdict : state.lastVerdict,
        readingsDone: state.readingsDone,
        cardsDealt: state.cardsDealt,
        verdictsShown: state.verdictsShown,
        skipped: state.skipped,
        energy: Math.round(state.energy),
        heartStamps: state.heartStamps,
        candleFlares: state.candleFlares,
        readingOfHour: state.best ? state.best.name : null,
        giftQueue: state.giftQueue.length,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
