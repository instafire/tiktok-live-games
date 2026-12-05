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
  // Pass-2 juice (presentation only).
  var lastRevealedCount = 0, lastReadingName = null, prevQueueOrder = [];
  var shownHud = {}, starChain = 0, starChainUntil = 0, lastStarAt = 0;
  var attractStep = 0, lastAttractAt = 0;
  function bumpStars() {
    starChain = (now() - lastStarAt < 5000) ? starChain + 1 : 1;
    lastStarAt = now(); starChainUntil = now() + 5000;
    if (starChain >= 4) setMoment('✨ STAR CHAIN x' + starChain + ' — the parlour glows!');
  }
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
    if (n >= 10) bumpStars();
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
    artBurst('star', Math.min(26, n + 6), 516, 480);
    art.exciteUntil = now() + 1600;
    if (label) setMoment(label);
  }
  function floatingStar(name, glyph) {
    var el = document.createElement('div');
    el.className = 'mt-star';
    el.textContent = glyph + ' ' + name;
    el.style.left = (20 + rng() * 60) + '%';
    el.style.top = (30 + rng() * 34) + '%';
    $('mt-scene').appendChild(el);
    artBurst('star', 4, 200 + Math.random() * 632, 380 + Math.random() * 220);
    setTimeout(function () { el.remove(); }, 3500);
  }
  function nodReader() {
    art.nodUntil = now() + 420;
    artBurst('spark', 7, 516, 560);
    var r = $('mt-reader');
    r.classList.add('nod');
    setTimeout(function () { r.classList.remove('nod'); }, 420);
  }
  function flareCandles() {
    art.flareUntil = now() + 1600;
    artBurst('heart', 12, 516, 700);
    ['mt-candle-l', 'mt-candle-r'].forEach(function (id) {
      $(id).classList.add('flare');
      setTimeout(function () { $(id).classList.remove('flare'); }, 1600);
    });
  }

  // ------------------------------------------------------------ canvas art
  // Detailed parlour scene (presentation only): a drawn reader with
  // face/outfit/idle + event reactions, layered room depth, candles,
  // crystal ball, cat companion and particles. Uses Math.random and
  // its own clocks only — never the game rng, so card draws and test
  // sequences are untouched.
  var artCanvas = $('mt-canvas');
  var actx = artCanvas.getContext('2d');
  var art = { parts: [], nodUntil: 0, flareUntil: 0, exciteUntil: 0,
    lastT: 0 };
  function artBurst(kind, n, x, y) {
    var cols = { star: ['#fde68a', '#f9a8d4', '#c4b5fd', '#fff'],
      heart: ['#f472b6', '#e879f9', '#fda4af'],
      spark: ['#fde047', '#fbbf24', '#fff7ed'] }[kind] || ['#fff'];
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 40 + Math.random() * 190;
      art.parts.push({ kind: kind, x: x + (Math.random() - 0.5) * 420,
        y: y + (Math.random() - 0.5) * 160, vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 90, life: 0,
        max: 1300 + Math.random() * 1400,
        size: 7 + Math.random() * 12,
        color: cols[i % cols.length], rot: Math.random() * 6.28 });
    }
    if (art.parts.length > 260) art.parts.splice(0, art.parts.length - 260);
  }
  function aCirc(x, y, r, fill) {
    actx.fillStyle = fill; actx.beginPath();
    actx.arc(x, y, r, 0, 6.2832); actx.fill();
  }
  function aEll(x, y, rx, ry, fill, rot) {
    actx.fillStyle = fill; actx.beginPath();
    actx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); actx.fill();
  }
  function aRR(x, y, w, h, r, fill) {
    actx.fillStyle = fill; actx.beginPath();
    actx.roundRect(x, y, w, h, r); actx.fill();
  }
  function aStar4(x, y, s, fill, rot) {
    actx.save(); actx.translate(x, y); actx.rotate(rot || 0);
    actx.fillStyle = fill; actx.beginPath();
    actx.moveTo(0, -s); actx.quadraticCurveTo(s * 0.16, -s * 0.16, s, 0);
    actx.quadraticCurveTo(s * 0.16, s * 0.16, 0, s);
    actx.quadraticCurveTo(-s * 0.16, s * 0.16, -s, 0);
    actx.quadraticCurveTo(-s * 0.16, -s * 0.16, 0, -s);
    actx.fill(); actx.restore();
  }
  function aHeart(x, y, s, fill, rot) {
    actx.save(); actx.translate(x, y); actx.rotate(rot || 0);
    actx.fillStyle = fill; actx.beginPath();
    actx.moveTo(0, s * 0.85);
    actx.bezierCurveTo(-s * 1.25, -s * 0.1, -s * 0.62, -s * 1.05, 0, -s * 0.38);
    actx.bezierCurveTo(s * 0.62, -s * 1.05, s * 1.25, -s * 0.1, 0, s * 0.85);
    actx.fill(); actx.restore();
  }
  function aHash(i) { var v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }

  function drawCandle(x, y, s, t, flare) {
    var flick = Math.sin(t / 90 + x) * 0.5 + Math.sin(t / 47 + x * 2) * 0.5;
    var fh = (34 + flick * 5) * s * (flare ? 1.55 : 1) *
      (0.82 + Math.min(1, state.energy / SETTINGS.energyGoal) * 0.35);
    var glow = actx.createRadialGradient(x, y - 118 * s, 4, x, y - 118 * s, (flare ? 210 : 145) * s);
    glow.addColorStop(0, flare ? 'rgba(244,114,182,.5)' : 'rgba(251,191,36,.42)');
    glow.addColorStop(1, 'rgba(251,191,36,0)');
    actx.fillStyle = glow; actx.beginPath();
    actx.arc(x, y - 118 * s, (flare ? 210 : 145) * s, 0, 6.2832); actx.fill();
    // brass holder + wax column with drips
    aEll(x, y + 8 * s, 46 * s, 13 * s, '#92400e');
    aEll(x, y + 2 * s, 40 * s, 11 * s, '#d4af37');
    aRR(x - 21 * s, y - 96 * s, 42 * s, 100 * s, 9 * s, '#fef3c7');
    aRR(x - 21 * s, y - 96 * s, 15 * s, 100 * s, 8 * s, 'rgba(245,158,11,.35)');
    actx.fillStyle = '#fffbeb';
    [ -14, 2, 15 ].forEach(function (dx, i) {
      actx.beginPath();
      actx.ellipse(x + dx * s, y - (88 - i * 13) * s, 7 * s, (20 + i * 7) * s, 0, 0, 6.2832);
      actx.fill();
    });
    aEll(x, y - 96 * s, 21 * s, 7 * s, '#fffbeb');
    actx.strokeStyle = '#451a03'; actx.lineWidth = 3 * s;
    actx.beginPath(); actx.moveTo(x, y - 96 * s); actx.lineTo(x + flick * 2 * s, y - 108 * s); actx.stroke();
    // flame: outer / inner / core, leaning with the flicker
    var lean = flick * 6 * s;
    actx.fillStyle = flare ? '#f472b6' : '#f59e0b';
    actx.beginPath();
    actx.moveTo(x - 13 * s, y - 104 * s);
    actx.quadraticCurveTo(x - 15 * s, y - (104 + fh * 0.55) * s, x + lean, y - (104 + fh) * s);
    actx.quadraticCurveTo(x + 15 * s, y - (104 + fh * 0.55) * s, x + 13 * s, y - 104 * s);
    actx.quadraticCurveTo(x, y - 94 * s, x - 13 * s, y - 104 * s);
    actx.fill();
    actx.fillStyle = '#fde047';
    actx.beginPath();
    actx.moveTo(x - 7.5 * s, y - 103 * s);
    actx.quadraticCurveTo(x - 8 * s, y - (103 + fh * 0.4) * s, x + lean * 0.7, y - (103 + fh * 0.68) * s);
    actx.quadraticCurveTo(x + 8 * s, y - (103 + fh * 0.4) * s, x + 7.5 * s, y - 103 * s);
    actx.quadraticCurveTo(x, y - 96 * s, x - 7.5 * s, y - 103 * s);
    actx.fill();
    aEll(x + lean * 0.3, y - 108 * s, 3.4 * s, 6 * s, '#fff7ed');
  }

  function drawShelf(x, y, flip, t) {
    // wooden shelf with jars, books, plant and crystals
    aRR(x - 108, y, 216, 16, 6, '#5b3413');
    aRR(x - 108, y, 216, 6, 3, '#8a5a24');
    actx.fillStyle = '#3f2408';
    actx.beginPath(); actx.moveTo(x - 88, y + 16); actx.lineTo(x - 66, y + 16); actx.lineTo(x - 88, y + 44); actx.fill();
    actx.beginPath(); actx.moveTo(x + 88, y + 16); actx.lineTo(x + 66, y + 16); actx.lineTo(x + 88, y + 44); actx.fill();
    var jarCols = ['#2dd4bf', '#f472b6', '#a78bfa'];
    for (var i = 0; i < 3; i++) {
      var jx = x + flip * (-72 + i * 46);
      var jh = 44 + (i % 2) * 16;
      aRR(jx - 16, y - jh, 32, jh, 10, 'rgba(226,232,240,.28)');
      aRR(jx - 13, y - jh + 14, 26, jh - 14, 8, jarCols[i]);
      aCirc(jx - 5, y - jh + 26 + Math.sin(t / 600 + i * 2) * 3, 4, 'rgba(255,255,255,.75)');
      aCirc(jx + 6, y - 16 + Math.cos(t / 700 + i) * 3, 3, 'rgba(255,255,255,.6)');
      aRR(jx - 11, y - jh - 10, 22, 12, 4, '#d4af37');
      aRR(jx - 16, y - jh, 9, jh, 6, 'rgba(255,255,255,.35)');
    }
    // leaning books
    var bookCols = ['#be123c', '#0f766e', '#b45309', '#6d28d9'];
    for (var b = 0; b < 4; b++) {
      var bx = x + flip * (52 + b * 17);
      actx.save(); actx.translate(bx, y); actx.rotate(flip * (b === 3 ? -0.22 : 0.03 * b));
      aRR(-8, -58 - (b % 2) * 8, 16, 58 + (b % 2) * 8, 3, bookCols[b]);
      aRR(-8, -50 - (b % 2) * 8, 16, 5, 2, '#fde68a');
      aStar4(0, -30, 6, '#fde68a', 0);
      actx.restore();
    }
    // crystal cluster
    var cxp = x + flip * 96;
    [['#c4b5fd', 0, 40], ['#a78bfa', -14, 28], ['#e9d5ff', 14, 24]].forEach(function (c) {
      actx.fillStyle = c[0]; actx.beginPath();
      actx.moveTo(cxp + c[1] - 9, y); actx.lineTo(cxp + c[1], y - c[2]);
      actx.lineTo(cxp + c[1] + 9, y); actx.closePath(); actx.fill();
      actx.fillStyle = 'rgba(255,255,255,.55)'; actx.beginPath();
      actx.moveTo(cxp + c[1], y - c[2]); actx.lineTo(cxp + c[1] + 9, y);
      actx.lineTo(cxp + c[1], y); actx.closePath(); actx.fill();
    });
  }

  function drawCat(x, y, t, excited) {
    // sleeping / waking cat companion on the table
    var breathe = Math.sin(t / 700) * 2;
    var tail = Math.sin(t / (excited ? 180 : 620)) * (excited ? 16 : 8);
    actx.strokeStyle = '#3b2a4a'; actx.lineWidth = 15; actx.lineCap = 'round';
    actx.beginPath(); actx.moveTo(x + 52, y - 8);
    actx.quadraticCurveTo(x + 104, y - 4, x + 96 + tail, y - 52 - (excited ? 18 : 0));
    actx.stroke();
    actx.strokeStyle = '#f9a8d4'; actx.lineWidth = 15;
    actx.beginPath(); actx.moveTo(x + 98 + tail * 0.8, y - 44 - (excited ? 14 : 0));
    actx.lineTo(x + 96 + tail, y - 52 - (excited ? 18 : 0)); actx.stroke();
    aEll(x, y - 22 + breathe * 0.4, 66, 38 + breathe, '#4c3566');
    aEll(x - 8, y - 14, 44, 24, '#5d4378');
    // stripes
    actx.strokeStyle = 'rgba(20,10,35,.5)'; actx.lineWidth = 6;
    [-30, -6, 18].forEach(function (dx) {
      actx.beginPath(); actx.moveTo(x + dx, y - 54);
      actx.quadraticCurveTo(x + dx + 6, y - 34, x + dx, y - 16); actx.stroke();
    });
    // head resting on paws
    var hx = x - 58, hy = y - 30 + breathe * 0.5;
    actx.fillStyle = '#4c3566';
    actx.beginPath(); actx.moveTo(hx - 26, hy - 18); actx.lineTo(hx - 30, hy - 48); actx.lineTo(hx - 4, hy - 30); actx.fill();
    actx.beginPath(); actx.moveTo(hx + 26, hy - 18); actx.lineTo(hx + 30, hy - 48); actx.lineTo(hx + 4, hy - 30); actx.fill();
    actx.fillStyle = '#f9a8d4';
    actx.beginPath(); actx.moveTo(hx - 23, hy - 24); actx.lineTo(hx - 25, hy - 40); actx.lineTo(hx - 10, hy - 28); actx.fill();
    actx.beginPath(); actx.moveTo(hx + 23, hy - 24); actx.lineTo(hx + 25, hy - 40); actx.lineTo(hx + 10, hy - 28); actx.fill();
    aCirc(hx, hy, 34, '#563d73');
    aEll(hx, hy + 12, 18, 12, '#6b4f8a');
    actx.strokeStyle = '#241533'; actx.lineWidth = 3.4; actx.lineCap = 'round';
    if (excited) {
      aCirc(hx - 13, hy - 4, 4.4, '#fde047'); aCirc(hx + 13, hy - 4, 4.4, '#fde047');
      aCirc(hx - 13, hy - 4, 2, '#241533'); aCirc(hx + 13, hy - 4, 2, '#241533');
    } else {
      [-13, 13].forEach(function (dx) {
        actx.beginPath(); actx.arc(hx + dx, hy - 8, 7, 0.25, Math.PI - 0.25); actx.stroke();
      });
    }
    actx.fillStyle = '#f472b6'; actx.beginPath();
    actx.moveTo(hx - 5, hy + 6); actx.lineTo(hx + 5, hy + 6); actx.lineTo(hx, hy + 12); actx.fill();
    actx.strokeStyle = 'rgba(255,255,255,.65)'; actx.lineWidth = 2;
    [-1, 1].forEach(function (sgn) {
      for (var wI = 0; wI < 3; wI++) {
        actx.beginPath(); actx.moveTo(hx + sgn * 16, hy + 6 + wI * 5);
        actx.lineTo(hx + sgn * 42, hy + 2 + wI * 7); actx.stroke();
      }
    });
    aEll(x - 52, y + 4, 26, 10, '#563d73'); aEll(x - 6, y + 6, 26, 10, '#563d73');
    if (!excited) {
      actx.fillStyle = 'rgba(221,214,254,.85)';
      actx.font = '900 26px system-ui'; actx.textAlign = 'center';
      var zz = (t / 900) % 1;
      actx.globalAlpha = 1 - zz;
      actx.fillText('z', hx - 44 - zz * 16, hy - 52 - zz * 34);
      actx.globalAlpha = 1;
    }
  }

  function drawReader(t) {
    var phase = state.phase;
    var verdict = phase === 'verdict';
    var excited = verdict || t < art.exciteUntil;
    var nod = t < art.nodUntil ? Math.sin((art.nodUntil - t) / 420 * Math.PI) : 0;
    var sway = Math.sin(t / 1600) * 5;
    var cx = 516 + sway;
    var headY = 330 + Math.sin(t / 1100) * 4 + nod * 13;
    var tilt = Math.sin(t / 2100) * 0.035 + nod * 0.05;
    // VIP / verdict halo rays behind her
    if ((state.current && state.current.vip) || verdict) {
      actx.save(); actx.translate(516, 360); actx.rotate(t / 9000);
      for (var ri = 0; ri < 12; ri++) {
        actx.rotate(Math.PI / 6);
        actx.fillStyle = ri % 2 ? 'rgba(253,230,138,.13)' : 'rgba(244,114,182,.10)';
        actx.beginPath(); actx.moveTo(0, 0); actx.lineTo(430, -34); actx.lineTo(430, 34); actx.fill();
      }
      actx.restore();
    }
    // robe / torso (behind the card row)
    var robe = actx.createLinearGradient(0, 420, 0, 780);
    robe.addColorStop(0, '#7e22ce'); robe.addColorStop(0.55, '#581c87'); robe.addColorStop(1, '#3b0764');
    actx.fillStyle = robe; actx.beginPath();
    actx.moveTo(cx - 168, 790);
    actx.quadraticCurveTo(cx - 178, 540, cx - 118, 452);
    actx.quadraticCurveTo(cx - 60, 408, cx, 406);
    actx.quadraticCurveTo(cx + 60, 408, cx + 118, 452);
    actx.quadraticCurveTo(cx + 178, 540, cx + 168, 790);
    actx.closePath(); actx.fill();
    // shawl wrap + gold trim + embroidered stars/moons
    actx.strokeStyle = '#d4af37'; actx.lineWidth = 7;
    actx.beginPath(); actx.moveTo(cx - 104, 448);
    actx.quadraticCurveTo(cx, 560, cx + 104, 448); actx.stroke();
    actx.beginPath(); actx.moveTo(cx - 104, 448);
    actx.quadraticCurveTo(cx - 30, 640, cx - 66, 790); actx.stroke();
    actx.beginPath(); actx.moveTo(cx + 104, 448);
    actx.quadraticCurveTo(cx + 30, 640, cx + 66, 790); actx.stroke();
    for (var si = 0; si < 14; si++) {
      var sx = cx - 130 + aHash(si * 3 + 1) * 260;
      var sy = 500 + aHash(si * 7 + 2) * 260;
      aStar4(sx, sy, 7 + aHash(si) * 6, 'rgba(253,230,138,.8)', t / 2400 + si);
    }
    // necklace: turquoise beads + moon pendant
    for (var bi = 0; bi < 9; bi++) {
      var ba = Math.PI * (0.18 + bi * 0.08);
      aCirc(cx + Math.cos(ba) * 62, 428 + Math.sin(ba) * 44, 7, bi % 2 ? '#2dd4bf' : '#d4af37');
    }
    actx.fillStyle = '#fde68a'; actx.beginPath();
    actx.arc(cx, 492, 15, 0, 6.2832); actx.fill();
    actx.fillStyle = '#581c87'; actx.beginPath();
    actx.arc(cx + 7, 487, 12.5, 0, 6.2832); actx.fill();
    // arms: pose by phase (verdict = raised, shuffle = busy, else resting/gesturing)
    var handL, handR;
    if (verdict) { handL = [cx - 302, 336 + Math.sin(t / 300) * 10]; handR = [cx + 302, 336 + Math.cos(t / 300) * 10]; }
    else if (phase === 'shuffle') {
      handL = [cx - 150 + Math.sin(t / 130) * 34, 640 + Math.cos(t / 130) * 14];
      handR = [cx + 150 - Math.sin(t / 130) * 34, 640 - Math.cos(t / 130) * 14];
    } else if (phase === 'dealing') {
      handL = [cx - 238, 610]; handR = [cx + 196, 540 + Math.sin(t / 500) * 12];
    } else {
      handL = [cx - 242, 618 + Math.sin(t / 1400) * 6];
      handR = [cx + 242, 618 + Math.cos(t / 1400) * 6];
    }
    [[-1, handL], [1, handR]].forEach(function (arm) {
      var sgn = arm[0], hx = arm[1][0], hy = arm[1][1];
      var shX = cx + sgn * 118, shY = 462;
      // wide sleeve
      actx.fillStyle = '#6d28d9'; actx.beginPath();
      actx.moveTo(shX, shY - 26);
      actx.quadraticCurveTo(cx + sgn * 215, (shY + hy) / 2 - 30, hx + sgn * 16, hy + 6);
      actx.quadraticCurveTo(hx - sgn * 6, hy + 58, cx + sgn * 150, shY + 118);
      actx.quadraticCurveTo(cx + sgn * 96, shY + 60, shX, shY - 26);
      actx.fill();
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 6;
      actx.beginPath(); actx.moveTo(hx + sgn * 16, hy + 6);
      actx.quadraticCurveTo(hx - sgn * 6, hy + 58, cx + sgn * 150, shY + 118); actx.stroke();
      aStar4(cx + sgn * 168, (shY + hy) / 2 + 26, 11, 'rgba(253,230,138,.9)', t / 2000);
      // hand with fingers + rings + bracelet
      aCirc(hx, hy, 25, '#b97a56');
      actx.strokeStyle = '#b97a56'; actx.lineWidth = 10; actx.lineCap = 'round';
      for (var fi = 0; fi < 4; fi++) {
        var fa = -0.9 + fi * 0.5 + (verdict ? 0 : sgn * 0.5);
        actx.beginPath(); actx.moveTo(hx + Math.cos(fa) * 16, hy + Math.sin(fa) * 16);
        actx.lineTo(hx + Math.cos(fa) * (38 + (fi % 2) * 6), hy + Math.sin(fa) * (38 + (fi % 2) * 6));
        actx.stroke();
      }
      aCirc(hx + sgn * 12, hy - 18, 5, '#2dd4bf');
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 5;
      actx.beginPath(); actx.arc(hx - sgn * 14, hy + 16, 15, 0, 6.2832); actx.stroke();
    });
    // hair mass behind shoulders
    actx.fillStyle = '#2a1830'; actx.beginPath();
    actx.moveTo(cx - 112, headY + 190);
    actx.quadraticCurveTo(cx - 138, headY - 40, cx - 84, headY - 104);
    actx.quadraticCurveTo(cx, headY - 142, cx + 84, headY - 104);
    actx.quadraticCurveTo(cx + 138, headY - 40, cx + 112, headY + 190);
    actx.quadraticCurveTo(cx + 70, headY + 150, cx + 58, headY + 196);
    actx.quadraticCurveTo(cx + 20, headY + 158, cx, headY + 200);
    actx.quadraticCurveTo(cx - 20, headY + 158, cx - 58, headY + 196);
    actx.quadraticCurveTo(cx - 70, headY + 150, cx - 112, headY + 190);
    actx.fill();
    actx.strokeStyle = 'rgba(167,139,250,.55)'; actx.lineWidth = 5; actx.lineCap = 'round';
    [-88, -62, 62, 88].forEach(function (dx, i) {
      actx.beginPath(); actx.moveTo(cx + dx, headY - 60);
      actx.quadraticCurveTo(cx + dx + (i % 2 ? 14 : -14), headY + 60, cx + dx * 0.92, headY + 168);
      actx.stroke();
    });
    // neck + face
    aRR(cx - 24, headY + 66, 48, 58, 16, '#a96a48');
    actx.save(); actx.translate(cx, headY); actx.rotate(tilt);
    var skin = actx.createRadialGradient(-26, -34, 18, 0, 0, 108);
    skin.addColorStop(0, '#d99a6c'); skin.addColorStop(1, '#b97a56');
    aEll(0, 0, 84, 96, skin);
    aEll(-84, 6, 14, 22, '#b97a56'); aEll(84, 6, 14, 22, '#b97a56');
    // gold hoop earrings with teal drops
    [-88, 88].forEach(function (dx) {
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 5;
      actx.beginPath(); actx.arc(dx, 38, 15, 0, 6.2832); actx.stroke();
      aCirc(dx, 60, 7, '#2dd4bf');
    });
    // blush + nose
    aEll(-50, 34, 17, 10, 'rgba(244,114,182,.45)');
    aEll(50, 34, 17, 10, 'rgba(244,114,182,.45)');
    actx.strokeStyle = 'rgba(120,62,32,.8)'; actx.lineWidth = 4; actx.lineCap = 'round';
    actx.beginPath(); actx.moveTo(3, 8); actx.quadraticCurveTo(10, 28, 0, 36); actx.stroke();
    // eyes: blink, happy arcs on verdict, look-down while shuffling
    var blink = (t % 3400) < 150;
    var lookY = phase === 'shuffle' ? 6 : phase === 'dealing' ? 3 : 0;
    // Eyes track the card about to flip; idle gaze wanders the room.
    var lookX = 0;
    if (phase === 'dealing' && state.current) {
      var spreadN = Math.max(1, state.current.cards.length);
      lookX = ((Math.min(state.current.revealed, spreadN - 1) / Math.max(1, spreadN - 1)) - 0.5) * 13;
      lookY = 5;
    } else if (phase === 'idle') {
      lookX = Math.sin(t / 2600) * 6;
      lookY = Math.cos(t / 3400) * 2.5;
    }
    [-34, 34].forEach(function (dx) {
      actx.strokeStyle = '#2a1830'; actx.lineWidth = 6;
      actx.beginPath(); actx.arc(dx, -34, 19, Math.PI * 1.12, Math.PI * 1.88); actx.stroke(); // brow
      if (verdict) {
        actx.lineWidth = 6.5; actx.beginPath();
        actx.arc(dx, 2, 15, Math.PI * 1.08, Math.PI * 1.92); actx.stroke();
      } else if (blink) {
        actx.lineWidth = 5; actx.beginPath();
        actx.moveTo(dx - 15, -4); actx.quadraticCurveTo(dx, 3, dx + 15, -4); actx.stroke();
      } else {
        aEll(dx, -6, 16, 13, '#fff');
        aCirc(dx + lookX, -6 + lookY, 8.5, '#4a2c14');
        aCirc(dx + lookX, -6 + lookY, 4.2, '#160b04');
        aCirc(dx + lookX + 3, -10 + lookY, 2.6, '#fff');
        actx.strokeStyle = '#2a1830'; actx.lineWidth = 4.5;
        actx.beginPath(); actx.arc(dx, -8, 16, Math.PI * 1.05, Math.PI * 1.95); actx.stroke();
        actx.lineWidth = 3.4;
        [-12, 0, 12].forEach(function (lx) {
          actx.beginPath(); actx.moveTo(dx + lx, -19);
          actx.lineTo(dx + lx * 1.25, -27); actx.stroke();
        });
      }
    });
    // lips / smile
    if (verdict || excited) {
      actx.fillStyle = '#7f1d3a'; actx.beginPath();
      actx.arc(0, 48, 27, 0.12 * Math.PI, 0.88 * Math.PI); actx.closePath(); actx.fill();
      aEll(0, 66, 14, 7, '#f472b6');
      actx.fillStyle = '#fff'; aRR(-20, 46, 40, 10, 5, '#fff');
    } else if (phase === 'dealing') {
      // Anticipation: small "ooh" mouth while a card is about to flip.
      var ooh = 8 + Math.sin(t / 300) * 2.5;
      actx.fillStyle = '#7f1d3a';
      aEll(0, 52, ooh, ooh * 1.25, '#7f1d3a');
      actx.strokeStyle = '#9d2c4e'; actx.lineWidth = 4;
      actx.beginPath(); actx.arc(0, 52, ooh + 2, 0, 6.2832); actx.stroke();
    } else {
      actx.strokeStyle = '#9d2c4e'; actx.lineWidth = 7; actx.lineCap = 'round';
      actx.beginPath(); actx.arc(0, 40, 24, 0.22 * Math.PI, 0.78 * Math.PI); actx.stroke();
      actx.strokeStyle = 'rgba(244,114,182,.8)'; actx.lineWidth = 4;
      actx.beginPath(); actx.arc(0, 44, 17, 0.3 * Math.PI, 0.7 * Math.PI); actx.stroke();
    }
    // headscarf: teal wrap, gold band, jewel + moon pin, side tails
    actx.fillStyle = '#0f766e'; actx.beginPath();
    actx.moveTo(-88, -34);
    actx.quadraticCurveTo(-92, -112, 0, -122);
    actx.quadraticCurveTo(92, -112, 88, -34);
    actx.quadraticCurveTo(46, -66, 0, -62);
    actx.quadraticCurveTo(-46, -66, -88, -34);
    actx.fill();
    actx.strokeStyle = 'rgba(45,212,191,.8)'; actx.lineWidth = 5;
    [-52, -18, 18, 52].forEach(function (dx) {
      actx.beginPath(); actx.moveTo(dx, -116);
      actx.quadraticCurveTo(dx * 1.25, -88, dx * 1.45, -52); actx.stroke();
    });
    actx.strokeStyle = '#d4af37'; actx.lineWidth = 9;
    actx.beginPath(); actx.moveTo(-88, -34);
    actx.quadraticCurveTo(-46, -66, 0, -62);
    actx.quadraticCurveTo(46, -66, 88, -34); actx.stroke();
    for (var gi = 0; gi < 7; gi++) {
      aCirc(-66 + gi * 22, -52 - Math.sin(gi / 6 * Math.PI) * 9, 4.5, '#fde68a');
    }
    aCirc(0, -84, 17, '#d4af37'); aCirc(0, -84, 12, '#e879f9');
    aCirc(-4, -89, 4, 'rgba(255,255,255,.9)');
    aStar4(38, -96, 13, '#fde68a', t / 1600);
    actx.fillStyle = '#0f766e';
    actx.beginPath(); actx.moveTo(82, -52); actx.quadraticCurveTo(122, 30, 104, 118);
    actx.quadraticCurveTo(84, 60, 76, -6); actx.fill();
    actx.strokeStyle = '#d4af37'; actx.lineWidth = 4;
    actx.beginPath(); actx.moveTo(104, 118); actx.quadraticCurveTo(122, 30, 82, -52); actx.stroke();
    actx.restore();
    return { cx: cx, headY: headY };
  }

  function drawParlour(t) {
    var w = artCanvas.width, h = artCanvas.height;
    var flare = t < art.flareUntil;
    // wall + damask pattern
    var wall = actx.createRadialGradient(516, 430, 80, 516, 480, 780);
    wall.addColorStop(0, '#5b21b6'); wall.addColorStop(0.55, '#3b0764'); wall.addColorStop(1, '#1c0433');
    actx.fillStyle = wall; actx.fillRect(0, 0, w, h);
    actx.fillStyle = 'rgba(253,230,138,.07)';
    for (var py = 0; py < 12; py++) for (var px = 0; px < 12; px++) {
      var dx = px * 92 + (py % 2) * 46, dy = 96 + py * 82;
      actx.save(); actx.translate(dx, dy); actx.rotate(Math.PI / 4);
      actx.fillRect(-7, -7, 14, 14); actx.restore();
    }
    // arched window behind the reader: night sky, moon, rooftops
    actx.save();
    actx.beginPath();
    actx.moveTo(306, 560); actx.lineTo(306, 300);
    actx.quadraticCurveTo(306, 118, 516, 118);
    actx.quadraticCurveTo(726, 118, 726, 300);
    actx.lineTo(726, 560); actx.closePath(); actx.clip();
    var sky = actx.createLinearGradient(0, 110, 0, 560);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(0.6, '#4c1d95'); sky.addColorStop(1, '#86198f');
    actx.fillStyle = sky; actx.fillRect(306, 110, 420, 450);
    for (var si = 0; si < 70; si++) {
      var sx = 316 + aHash(si * 3) * 400, sy = 126 + aHash(si * 7) * 330;
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(t / 700 + si * 1.7));
      actx.globalAlpha = tw;
      aStar4(sx, sy, 3 + aHash(si) * 5, '#fef9c3', si);
    }
    actx.globalAlpha = 1;
    // crescent moon + halo
    var halo = actx.createRadialGradient(648, 216, 8, 648, 216, 110);
    halo.addColorStop(0, 'rgba(253,230,138,.55)'); halo.addColorStop(1, 'rgba(253,230,138,0)');
    actx.fillStyle = halo; actx.beginPath(); actx.arc(648, 216, 110, 0, 6.2832); actx.fill();
    aCirc(648, 216, 42, '#fde68a'); aCirc(668, 202, 36, '#312e81');
    // distant rooftops + lit windows
    actx.fillStyle = '#241040';
    [[306, 470, 120, 90], [410, 500, 110, 60], [560, 478, 130, 82], [668, 508, 90, 52]].forEach(function (b) {
      actx.fillRect(b[0], b[1], b[2], b[3]);
      actx.beginPath(); actx.moveTo(b[0] - 8, b[1]); actx.lineTo(b[0] + b[2] / 2, b[1] - 40);
      actx.lineTo(b[0] + b[2] + 8, b[1]); actx.fill();
    });
    actx.fillStyle = '#fbbf24';
    for (var wi = 0; wi < 16; wi++) {
      if (aHash(wi * 11) > 0.35) actx.fillRect(326 + aHash(wi * 5) * 380, 492 + aHash(wi * 9) * 48, 9, 12);
    }
    actx.restore();
    // window frame + mullions
    actx.strokeStyle = '#8a5a24'; actx.lineWidth = 14;
    actx.beginPath(); actx.moveTo(306, 560); actx.lineTo(306, 300);
    actx.quadraticCurveTo(306, 118, 516, 118);
    actx.quadraticCurveTo(726, 118, 726, 300); actx.lineTo(726, 560); actx.stroke();
    actx.strokeStyle = 'rgba(138,90,36,.85)'; actx.lineWidth = 7;
    actx.beginPath(); actx.moveTo(516, 122); actx.lineTo(516, 560); actx.stroke();
    actx.beginPath(); actx.moveTo(306, 340); actx.lineTo(726, 340); actx.stroke();
    // curtains with folds, tiebacks, tassels
    [-1, 1].forEach(function (sgn) {
      var ex = sgn < 0 ? 0 : w;
      var grad = actx.createLinearGradient(ex, 0, ex - sgn * 150, 0);
      grad.addColorStop(0, '#831843'); grad.addColorStop(0.6, '#be185d'); grad.addColorStop(1, '#500724');
      actx.fillStyle = grad; actx.beginPath();
      actx.moveTo(ex, 60); actx.lineTo(ex - sgn * 138, 60);
      actx.quadraticCurveTo(ex - sgn * 84, 330, ex - sgn * 118, 520);
      actx.quadraticCurveTo(ex - sgn * 60, 700, ex - sgn * 96, 880);
      actx.lineTo(ex, 880); actx.closePath(); actx.fill();
      actx.strokeStyle = 'rgba(0,0,0,.35)'; actx.lineWidth = 9;
      [34, 66, 98].forEach(function (off) {
        actx.beginPath(); actx.moveTo(ex - sgn * off, 70);
        actx.quadraticCurveTo(ex - sgn * (off - 26), 420, ex - sgn * (off - 8), 860); actx.stroke();
      });
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 8;
      actx.beginPath(); actx.moveTo(ex - sgn * 118, 520);
      actx.quadraticCurveTo(ex - sgn * 60, 552, ex, 540); actx.stroke();
      aCirc(ex - sgn * 104, 548, 12, '#d4af37');
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 4;
      for (var ti = -2; ti <= 2; ti++) {
        actx.beginPath(); actx.moveTo(ex - sgn * 104, 558);
        actx.lineTo(ex - sgn * 104 + ti * 6, 596); actx.stroke();
      }
      aStar4(ex - sgn * 62, 240, 10, 'rgba(253,230,138,.75)', t / 2200);
      aStar4(ex - sgn * 84, 690, 9, 'rgba(253,230,138,.6)', -t / 2600);
    });
    // shelves + hanging lanterns + string lights
    drawShelf(168, 392, 1, t);
    drawShelf(864, 392, -1, t);
    [168, 864].forEach(function (lx, li) {
      var swayL = Math.sin(t / 1300 + li * 2.4) * 7;
      actx.strokeStyle = 'rgba(212,175,55,.8)'; actx.lineWidth = 3;
      actx.beginPath(); actx.moveTo(lx, 64); actx.lineTo(lx + swayL, 150); actx.stroke();
      var lg = actx.createRadialGradient(lx + swayL, 196, 6, lx + swayL, 196, 104);
      lg.addColorStop(0, 'rgba(251,191,36,.5)'); lg.addColorStop(1, 'rgba(251,191,36,0)');
      actx.fillStyle = lg; actx.beginPath(); actx.arc(lx + swayL, 196, 104, 0, 6.2832); actx.fill();
      aRR(lx + swayL - 17, 148, 34, 12, 5, '#92400e');
      var lamp = actx.createLinearGradient(0, 160, 0, 238);
      lamp.addColorStop(0, '#fde68a'); lamp.addColorStop(1, '#f59e0b');
      actx.fillStyle = lamp; actx.beginPath();
      actx.ellipse(lx + swayL, 199, 34, 42, 0, 0, 6.2832); actx.fill();
      actx.strokeStyle = 'rgba(146,64,14,.75)'; actx.lineWidth = 3.4;
      [-20, 0, 20].forEach(function (off) {
        actx.beginPath(); actx.ellipse(lx + swayL + off * 0.4, 199, 12, 42, 0, 0, 6.2832); actx.stroke();
      });
      aStar4(lx + swayL, 199, 13, '#fff7ed', t / 1800);
      aRR(lx + swayL - 14, 238, 28, 10, 4, '#92400e');
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 3;
      actx.beginPath(); actx.moveTo(lx + swayL, 248); actx.lineTo(lx + swayL, 278); actx.stroke();
      aCirc(lx + swayL, 284, 6, '#f472b6');
    });
    // string lights swag (behind asker bar, peeking at the sides)
    actx.strokeStyle = 'rgba(253,230,138,.5)'; actx.lineWidth = 3;
    actx.beginPath(); actx.moveTo(70, 92);
    actx.quadraticCurveTo(516, 196, 962, 92); actx.stroke();
    for (var li2 = 0; li2 <= 16; li2++) {
      var lt = li2 / 16;
      var lx2 = (1 - lt) * (1 - lt) * 70 + 2 * (1 - lt) * lt * 516 + lt * lt * 962;
      var ly2 = (1 - lt) * (1 - lt) * 92 + 2 * (1 - lt) * lt * 196 + lt * lt * 92;
      var on = Math.sin(t / 420 + li2 * 1.9) > -0.25;
      aCirc(lx2, ly2 + 12, on ? 8 : 6, on ? ['#fde68a', '#f9a8d4', '#5eead4'][li2 % 3] : 'rgba(148,163,184,.5)');
      if (on) aCirc(lx2 - 2.5, ly2 + 9, 2.6, '#fff');
    }
    // reader
    drawReader(t);
    // velvet table foreground
    var table = actx.createRadialGradient(516, 806, 60, 516, 900, 640);
    table.addColorStop(0, '#6d28d9'); table.addColorStop(0.6, '#4c1d95'); table.addColorStop(1, '#2a0a4a');
    actx.fillStyle = table; actx.beginPath();
    actx.ellipse(516, 1010, 620, 300, 0, 0, 6.2832); actx.fill();
    actx.strokeStyle = 'rgba(212,175,55,.85)'; actx.lineWidth = 6;
    actx.beginPath(); actx.ellipse(516, 1010, 600, 286, 0, Math.PI * 1.08, Math.PI * 1.92); actx.stroke();
    actx.strokeStyle = 'rgba(0,0,0,.28)'; actx.lineWidth = 12;
    [-420, -260, -90, 90, 260, 420].forEach(function (off) {
      actx.beginPath(); actx.moveTo(516 + off, 796 + Math.abs(off) * 0.16);
      actx.quadraticCurveTo(516 + off * 1.12, 920, 516 + off * 1.2, 1000); actx.stroke();
    });
    // scattered face-down cards + runes + coins on the cloth
    [[300, 884, -0.4], [392, 922, 0.25], [648, 916, -0.2], [738, 880, 0.42]].forEach(function (c) {
      actx.save(); actx.translate(c[0], c[1]); actx.rotate(c[2]);
      aRR(-34, -50, 68, 100, 10, '#3b0764');
      actx.strokeStyle = '#d4af37'; actx.lineWidth = 4;
      actx.beginPath(); actx.roundRect(-34, -50, 68, 100, 10); actx.stroke();
      aStar4(0, -8, 17, '#fde68a', t / 3000);
      aCirc(0, 26, 9, '#a78bfa');
      actx.restore();
    });
    for (var ci = 0; ci < 9; ci++) {
      var coinX = 240 + aHash(ci * 13) * 552, coinY = 862 + aHash(ci * 17) * 96;
      aCirc(coinX, coinY, 11, '#d4af37'); aCirc(coinX - 3, coinY - 3, 4, '#fef08a');
      actx.strokeStyle = '#92400e'; actx.lineWidth = 2.4;
      actx.beginPath(); actx.arc(coinX, coinY, 7, 0, 6.2832); actx.stroke();
    }
    // shuffle fan of card backs between her hands
    if (state.phase === 'shuffle') {
      for (var fi2 = -3; fi2 <= 3; fi2++) {
        actx.save(); actx.translate(516, 726);
        actx.rotate(fi2 * 0.24 + Math.sin(t / 140 + fi2) * 0.07);
        aRR(-42, -118, 84, 126, 12, fi2 % 2 ? '#581c87' : '#4c1d95');
        actx.strokeStyle = '#d4af37'; actx.lineWidth = 4;
        actx.beginPath(); actx.roundRect(-42, -118, 84, 126, 12); actx.stroke();
        aStar4(0, -66, 20, '#fde68a', t / 900 + fi2);
        actx.restore();
      }
    }
    // candles, crystal ball, teacup, cat
    drawCandle(58, 772, 1.05, t, flare);
    drawCandle(974, 772, 1.05, t + 700, flare);
    drawCandle(150, 842, 0.72, t + 300, flare);
    // crystal ball on a claw stand, swirling inside
    var bx = 872, by = 806;
    var bg2 = actx.createRadialGradient(bx, by, 6, bx, by, 128);
    bg2.addColorStop(0, 'rgba(196,181,253,.55)'); bg2.addColorStop(1, 'rgba(196,181,253,0)');
    actx.fillStyle = bg2; actx.beginPath(); actx.arc(bx, by, 128, 0, 6.2832); actx.fill();
    actx.strokeStyle = '#92400e'; actx.lineWidth = 9; actx.lineCap = 'round';
    [-1, 0, 1].forEach(function (sgn) {
      actx.beginPath(); actx.moveTo(bx + sgn * 30, by + 52);
      actx.quadraticCurveTo(bx + sgn * 52, by + 84, bx + sgn * 58, by + 104); actx.stroke();
    });
    aEll(bx, by + 108, 66, 13, '#5b3413'); aEll(bx, by + 102, 58, 11, '#d4af37');
    var ball = actx.createRadialGradient(bx - 24, by - 30, 10, bx, by, 76);
    ball.addColorStop(0, 'rgba(237,233,255,.95)');
    ball.addColorStop(0.45, 'rgba(167,139,250,.85)');
    ball.addColorStop(1, 'rgba(76,29,149,.95)');
    aCirc(bx, by, 72, ball);
    actx.save(); actx.beginPath(); actx.arc(bx, by, 72, 0, 6.2832); actx.clip();
    for (var sw = 0; sw < 3; sw++) {
      actx.strokeStyle = 'rgba(255,255,255,' + (0.5 - sw * 0.13) + ')';
      actx.lineWidth = 9 - sw * 2;
      actx.beginPath();
      actx.arc(bx, by + 8, 20 + sw * 17, t / 900 + sw * 2.1, t / 900 + sw * 2.1 + 3.6);
      actx.stroke();
    }
    for (var bs = 0; bs < 8; bs++) {
      aStar4(bx - 46 + aHash(bs * 7) * 92, by - 46 + aHash(bs * 11) * 92,
        5 + aHash(bs) * 6, 'rgba(254,249,195,.95)', t / 1400 + bs);
    }
    actx.restore();
    aEll(bx - 28, by - 36, 20, 12, 'rgba(255,255,255,.75)', -0.6);
    actx.strokeStyle = 'rgba(253,230,138,.8)'; actx.lineWidth = 4;
    actx.beginPath(); actx.arc(bx, by, 72, 0, 6.2832); actx.stroke();
    // teacup with steam curls
    var tx2 = 700, ty2 = 936;
    aEll(tx2, ty2 + 22, 52, 11, '#e9d5ff');
    actx.fillStyle = '#f5f3ff'; actx.beginPath();
    actx.moveTo(tx2 - 42, ty2 - 18); actx.quadraticCurveTo(tx2 - 36, ty2 + 20, tx2, ty2 + 22);
    actx.quadraticCurveTo(tx2 + 36, ty2 + 20, tx2 + 42, ty2 - 18); actx.closePath(); actx.fill();
    aEll(tx2, ty2 - 18, 42, 10, '#b45309');
    actx.strokeStyle = '#f5f3ff'; actx.lineWidth = 8;
    actx.beginPath(); actx.arc(tx2 + 50, ty2 - 2, 16, -1.2, 1.2); actx.stroke();
    aHeart(tx2, ty2 + 2, 11, '#ec4899', 0);
    actx.strokeStyle = 'rgba(255,255,255,.65)'; actx.lineWidth = 4; actx.lineCap = 'round';
    [-16, 4, 22].forEach(function (off, i) {
      var ph = t / 650 + i * 2.1;
      actx.beginPath(); actx.moveTo(tx2 + off, ty2 - 34);
      actx.bezierCurveTo(tx2 + off + Math.sin(ph) * 12, ty2 - 58,
        tx2 + off - Math.sin(ph) * 12, ty2 - 80, tx2 + off + Math.sin(ph + 1) * 9, ty2 - 104);
      actx.stroke();
    });
    drawCat(196, 924, t, flare || state.phase === 'verdict');
    // heart stamp badge
    if (state.current && state.current.heartStamped) {
      var pulse = 1 + Math.sin(t / 260) * 0.08;
      aCirc(928, 500, 44 * pulse, 'rgba(190,24,93,.92)');
      actx.strokeStyle = '#fde68a'; actx.lineWidth = 5;
      actx.beginPath(); actx.arc(928, 500, 44 * pulse, 0, 6.2832); actx.stroke();
      aHeart(928, 502, 24 * pulse, '#fff', 0);
    }
    // ambient dust motes
    for (var mi = 0; mi < 46; mi++) {
      var mx = (aHash(mi * 19) * w + Math.sin(t / 2400 + mi) * 22 + w) % w;
      var my = 110 + ((aHash(mi * 23) * 780 + t * 0.012 * (0.5 + aHash(mi))) % 780);
      actx.globalAlpha = 0.16 + 0.3 * Math.abs(Math.sin(t / 900 + mi * 2.3));
      aCirc(mx, my, 2.4 + aHash(mi * 3) * 2.6, '#fde68a');
    }
    actx.globalAlpha = 1;
    // event particles
    var dt = Math.min(50, t - (art.lastT || t));
    art.lastT = t;
    for (var pi = art.parts.length - 1; pi >= 0; pi--) {
      var p = art.parts[pi];
      p.life += dt;
      if (p.life >= p.max) { art.parts.splice(pi, 1); continue; }
      p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000;
      p.vy -= 46 * dt / 1000; p.vx *= 0.992; p.rot += dt / 420;
      actx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      if (p.kind === 'heart') aHeart(p.x, p.y, p.size * 0.62, p.color, Math.sin(p.rot) * 0.5);
      else aStar4(p.x, p.y, p.size, p.color, p.rot);
    }
    actx.globalAlpha = 1;
    // vignette
    var vg = actx.createRadialGradient(516, 470, 380, 516, 520, 820);
    vg.addColorStop(0, 'rgba(10,2,24,0)'); vg.addColorStop(1, 'rgba(10,2,24,.5)');
    actx.fillStyle = vg; actx.fillRect(0, 0, w, h);
  }
  (function artLoop(t) {
    drawParlour(t || 0);
    requestAnimationFrame(artLoop);
  })(0);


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
    artBurst('star', 16, 200 + (cur.revealed - 1) * 160, 640);
    TikLive.audio.beep(620 + cur.revealed * 90, 220);
    TikLive.audio.pop();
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
    $('mt-verdict-recap').textContent = '📸 ' + cur.viewer.name + ' · ' +
      cur.cards.length + ' cards · ❤️ ' + TikLive.fmtNum(cur.likes) +
      ' likes during the reading' + (cur.heartStamped ? ' · 💜 heart-stamped' : '') +
      (state.queue.length ? ' · next up: ' + state.queue[0].viewer.name : ' · queue open — type 🔮');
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
    bumpStars();
    if (g.tier === 'large') TikLive.audio.fanfare();
    else if (g.tier === 'medium') TikLive.audio.chaChing();
    else { TikLive.audio.beep(880, 160); TikLive.audio.beep(1175, 200); }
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
  var muteBtn = $('mt-btn-mute');
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute();
  });
  syncMute();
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
      var justFlipped = revealed && cur && i === cur.revealed - 1 &&
        cur.revealed > lastRevealedCount && cur.viewer.name === lastReadingName;
      var isNext = !!(cur && state.phase === 'dealing' && i === cur.revealed);
      slot.className = 'mt-card-slot' + (revealed ? ' revealed' : '') +
        (justFlipped ? ' just-flipped' : '') + (isNext ? ' next-card' : '');
      slot.innerHTML =
        '<div class="mt-card-pos">' + TikLive.escapeHtml(positions[i] || '') + '</div>' +
        '<div class="mt-card' + (revealed ? ' flipped' : '') + '">' +
          '<div class="mt-card-inner">' +
            '<div class="mt-card-face mt-card-back"><span class="mt-back-star">✦</span><span class="mt-back-moon">☾</span><span>🔮</span><span class="mt-back-row">✦ ☾ ✦</span></div>' +
            '<div class="mt-card-face mt-card-front' + (card ? ' glow-' + card.glow : '') + '">' +
              '<div class="mt-card-orn">✦ ☾ ✦</div>' +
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
    if (cur) { lastRevealedCount = cur.revealed; lastReadingName = cur.viewer.name; }
  }
  function render() {
    [['mt-done', state.readingsDone], ['mt-qlen', state.queue.length],
     ['mt-energy', Math.round(state.energy)], ['mt-hearts', state.heartStamps]
    ].forEach(function (pair) {
      var shown = shownHud[pair[0]];
      if (shown == null) shown = pair[1];
      shown += (pair[1] - shown) * 0.45;
      if (Math.abs(pair[1] - shown) < 1) shown = pair[1];
      shownHud[pair[0]] = shown;
      var el = $(pair[0]);
      el.textContent = TikLive.fmtNum(Math.round(shown));
      el.style.transform = Math.abs(pair[1] - shown) > 2 ? 'scale(1.22)' : 'scale(1)';
    });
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
    // Queue jump flash: anyone who moved up gets highlighted.
    var qOrder = state.queue.map(function (e) { return e.viewer.name; });
    var qEls = $('mt-queue').querySelectorAll('.mt-queue-row');
    qOrder.forEach(function (name, i) {
      if (!qEls[i]) return;
      var prev = prevQueueOrder.indexOf(name);
      if (prev > i) {
        qEls[i].style.background = 'rgba(253,230,138,.4)';
        qEls[i].style.transform = 'scale(1.04)';
      } else if (prev === -1 && prevQueueOrder.length) {
        qEls[i].style.background = 'rgba(167,139,250,.35)';
      }
    });
    prevQueueOrder = qOrder;
    updateTensionAttractPrompt();
    $('mt-spotlight').textContent = state.best
      ? '🏆 Reading of the hour: ' + state.best.name + ' · ❤️ ' +
        TikLive.fmtNum(state.best.likes) + ' likes during their reading'
      : '🏆 Reading of the hour: waiting for the first reading…';
  }

  function updateTensionAttractPrompt() {
    var msg = '';
    if (state.current && state.best && state.current.likes > 0 &&
        state.current.likes >= state.best.likes * 0.8 &&
        state.current.viewer.name !== state.best.name)
      msg = '🏆 ' + state.current.viewer.name + ' is close to Reading of the Hour — tap ❤️!';
    else if (state.energy >= SETTINGS.energyGoal * 0.8)
      msg = '🕯️ Candles almost flaring — a few more likes for the heart stamp!';
    else if (state.queue.length >= 5)
      msg = '👑 ' + state.queue.length + ' in queue — a medium gift jumps you to the front!';
    else if (state.phase === 'dealing' && state.current &&
             state.current.revealed === state.current.cards.length - 1)
      msg = '⭐ The FUTURE card is next…';
    var tEl = $('mt-tension');
    tEl.textContent = msg;
    tEl.style.display = msg ? 'block' : 'none';
    var cta = $('mt-cta');
    if (state.phase === 'idle' && !state.queue.length)
      cta.innerHTML = '🔮 Comment <b>🔮</b> or ask a question — your reading starts right away!';
    else if (state.phase === 'verdict')
      cta.innerHTML = '📸 Screenshot the verdict! · 🔮 type 🔮 to join the queue';
    else if (state.queue.length >= 3)
      cta.innerHTML = '👑 Medium gift = VIP queue jump · large = jump + 5-card spread';
    else
      cta.innerHTML = '💬 🔮 or a question = join the queue · ❤️ likes = candle energy · ➕ follow = welcome pull · 🔁 share = starburst';
    var attract = $('mt-attract');
    if (state.phase === 'idle' && !state.queue.length && !state.current) {
      attract.style.display = 'flex';
      if (now() - lastAttractAt > 2600) {
        lastAttractAt = now();
        attractStep = (attractStep + 1) % 3;
        var lines = [['🔮', 'Type 🔮 in chat', 'join the reading queue'],
          ['❓', 'Ask a question', 'end it with ? and the cards answer gently'],
          ['👑', 'Gift for VIP', 'jump the queue + a 5-card spread']];
        $('mt-attract-emoji').textContent = lines[attractStep][0];
        $('mt-attract-big').textContent = lines[attractStep][1];
        $('mt-attract-small').textContent = lines[attractStep][2];
      }
    } else attract.style.display = 'none';
  }

  // ------------------------------------------------------------ tick
  setInterval(function () {
    var t = now();
    if (state.giftQueue.length && t >= state.nextGiftAt) {
      state.nextGiftAt = t + SETTINGS.giftGapMs;
      applyGift(state.giftQueue.shift());
    }
    if (t % 500 < 100) updateTensionAttractPrompt();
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
