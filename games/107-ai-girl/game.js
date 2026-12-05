/* AI Girl — Mia "checks the profile" of every gifter and delivers a
   playful MY TYPE / NOT MY TYPE verdict: photo card, thinking beat,
   compatibility-meter spin, verdict banner, spoken reaction.
   OFFLINE BUILD (see README deviation box): no external AI API, no
   network, no real TTS. Replies are keyword-aware templates naming the
   commenter; the "voice" is engine WebAudio synth blips, one per word,
   with a CSS/SVG mouth toggling in time and on-screen captions.
   Verdicts are weighted chance only — never based on appearance,
   gender, age or any personal attribute. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Values flagged "suggested default / not stated on the source page"
  // in the prompt live here, editable without touching logic.
  var SETTINGS = {
    gameId: '107-ai-girl',
    girlName: 'Mia',
    verdictTypeWeight: 0.5,       // P("my type"); suggested ~50/50
    seededRng: true,              // deterministic verdicts for tests; flip to false for live randomness
    rngSeed: 1,
    maxSameVerdictStreak: 5,      // after this many identical verdicts, force variety
    queueMaxVisible: 5,           // suggested FIFO cap; paid overflow is held, never dropped
    mergeSameViewerMs: 5000,      // merge same-viewer gifts inside this window into one check
    vipThresholdCoins: 500,       // at/above = VIP check (extra animation, hearts, new look)
    freeCheckEnabled: true,       // "check me" comment joins the free-check queue
    freeCheckKeyword: 'check me',
    freeQueueMax: 10,
    likesPerKiss: 200,            // suggested: every 200 likes = kiss/wave
    kissCooldownMs: 5000,         // max one kiss per 5 s
    kindMode: true,               // verdicts stay playful, never mean (on by default)
    wordMs: 150,                  // TEST-SHORTENED speech pace (real: 300/word)
    lookPhaseMs: 650,             // TEST-SHORTENED (real check total: 10-20 s)
    meterSpinMs: 900,             // TEST-SHORTENED (real: 2500)
    verdictHoldMs: 1400,          // TEST-SHORTENED (real: 3000)
    milestoneEveryChecks: 4,      // TEST-SHORTENED (real: 10) — "type of the hour" ceremony
    ceremonyMs: 5000,
    tallyResetMinutes: 60,        // hourly tally reset option; 0 = never
    idleFillerMs: 4000,           // TEST-SHORTENED (real: 12000)
    commentCooldownMs: 4000,      // per-viewer reply cooldown
    joinBatchMs: 3000,
    showNamePhoto: true,
    bannedWords: ['badword', 'spamlink', 'scam', 'stupid', 'idiot', 'shutup', 'hateyou', 'freecoins'],
    blockedUsers: [],
    looks: [
      { name: 'Bubblegum', hair: '#ec4899', outfit: '#be185d', accent: '#f9a8d4', hat: '🎀', skin: '#fcd9b8' },
      { name: 'Lavender',  hair: '#a78bfa', outfit: '#6d28d9', accent: '#c4b5fd', hat: '🦋', skin: '#ffdbac' },
      { name: 'Golden',    hair: '#f59e0b', outfit: '#b45309', accent: '#fcd34d', hat: '👑', skin: '#f1c27d' },
      { name: 'Mint Soda', hair: '#34d399', outfit: '#047857', accent: '#6ee7b7', hat: '🌿', skin: '#e0ac69' },
      { name: 'Sky Pop',   hair: '#38bdf8', outfit: '#0369a1', accent: '#7dd3fc', hat: '⭐', skin: '#fcd9b8' },
      { name: 'Cherry',    hair: '#ef4444', outfit: '#991b1b', accent: '#fca5a5', hat: '🍒', skin: '#ffe0bd' }
    ],
    startLook: 0,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'idle',              // idle | checking | ceremony
      checkQueue: [],             // paid checks {viewer, coins, vip, at}
      overflowQueue: [],          // paid checks beyond visible cap (never dropped)
      freeQueue: [],              // "check me" viewers
      speechQueue: [],            // {text, kind} replies/welcomes
      current: null,              // check in progress
      lookIndex: SETTINGS.startLook,
      mood: 'smile',              // smile | thinking | love | playful | kiss
      accessory: '',
      types: 0, nots: 0, checks: 0, freeChecks: 0, vipChecks: 0,
      streakVerdict: null, streak: 0,
      typeOfHour: null,           // most recent "my type" viewer
      lastVerdict: null,          // {name, verdict, compat}
      viewers: {},                // name -> {viewer, checks, types, gifts, coins}
      pendingJoins: [], pendingKiss: false,
      likeRemainder: 0, totalLikes: 0, kisses: 0,
      totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0, totalJoins: 0,
      filtered: 0, merged: 0, ceremonies: 0, linesSpoken: 0,
      tallyStartedAt: Date.now()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(5);
  var likeBar = TikLive.progressBar('❤️ LIKES TO NEXT KISS');
  var cooldowns = TikLive.createCooldowns();
  var $ = function (id) { return document.getElementById(id); };
  $('ag-feed').appendChild(feed.root);
  $('ag-leaderboard').appendChild(board.root);
  $('ag-like-bar').appendChild(likeBar.root);

  var rngState = SETTINGS.rngSeed >>> 0;
  function rand() {
    if (!SETTINGS.seededRng) return Math.random();
    rngState = (rngState * 1103515245 + 12345) % 2147483648;
    return rngState / 2147483648;
  }
  var token = 0;                  // invalidates stale timers on reset/interrupt
  var speaking = false;
  var speechKind = null;
  var lastSpokeEndAt = Date.now();
  var lastKissAt = 0;
  var idleIdx = 0, joinTimer = null, meterTimer = null;

  // ------------------------------------------------------------ girl art
  function look() { return SETTINGS.looks[state.lookIndex]; }
  function renderGirl(mouthOpen) {
    var L = look(), m = state.mood;
    var eyes;
    if (m === 'love') eyes = '<text x="168" y="238" font-size="52" text-anchor="middle">💖</text><text x="292" y="238" font-size="52" text-anchor="middle">💖</text>';
    else if (m === 'playful') eyes = '<path d="M140 228 Q168 212 196 228" stroke="#3f2d20" stroke-width="9" fill="none" stroke-linecap="round"/><circle cx="292" cy="226" r="15" fill="#3f2d20"/><circle cx="297" cy="220" r="5" fill="#fff"/>';
    else if (m === 'thinking') eyes = '<circle cx="176" cy="218" r="14" fill="#3f2d20"/><circle cx="300" cy="218" r="14" fill="#3f2d20"/><path d="M138 188 Q168 176 198 186 M262 186 Q292 176 322 188" stroke="#3f2d20" stroke-width="8" fill="none" stroke-linecap="round"/>';
    else eyes = '<circle cx="168" cy="226" r="16" fill="#3f2d20"/><circle cx="292" cy="226" r="16" fill="#3f2d20"/><circle cx="174" cy="219" r="5" fill="#fff"/><circle cx="298" cy="219" r="5" fill="#fff"/><path d="M140 204 Q168 192 196 204 M264 204 Q292 192 320 204" stroke="#3f2d20" stroke-width="7" fill="none" stroke-linecap="round"/>';
    var mouthH = mouthOpen ? 30 : (m === 'kiss' ? 16 : 8);
    var mouth = m === 'kiss' && !mouthOpen
      ? '<ellipse cx="230" cy="302" rx="14" ry="16" fill="#e11d48"/>'
      : '<ellipse cx="230" cy="300" rx="' + (mouthOpen ? 26 : 34) + '" ry="' + mouthH + '" fill="#9f1239"/><ellipse cx="230" cy="' + (300 + mouthH / 2) + '" rx="16" ry="' + (mouthH / 2.4) + '" fill="#fb7185"/>';
    var arms = m === 'playful'
      ? '<path d="M150 452 L316 512 M310 452 L144 512" stroke="' + L.skin + '" stroke-width="34" stroke-linecap="round"/>'
      : '<path d="M148 448 Q96 520 84 586 M312 448 Q364 520 376 586" stroke="' + L.skin + '" stroke-width="34" fill="none" stroke-linecap="round"/>';
    $('ag-girl').innerHTML =
      '<svg viewBox="0 0 460 620">' +
      '<path d="M70 560 Q40 180 140 84 Q230 8 320 84 Q420 180 390 560 Q330 600 230 588 Q130 600 70 560Z" fill="' + L.hair + '"/>' +
      arms +
      '<path d="M140 620 Q150 440 230 428 Q310 440 320 620Z" fill="' + L.outfit + '"/>' +
      '<path d="M182 436 Q230 486 278 436 L262 620 L198 620Z" fill="' + L.accent + '" opacity=".85"/>' +
      '<rect x="206" y="356" width="48" height="84" rx="20" fill="' + L.skin + '"/>' +
      '<ellipse cx="230" cy="238" rx="118" ry="132" fill="' + L.skin + '"/>' +
      '<path d="M112 238 Q104 96 230 88 Q356 96 348 238 Q322 150 268 142 Q300 196 286 214 Q250 140 176 148 Q128 156 112 238Z" fill="' + L.hair + '"/>' +
      eyes +
      '<ellipse cx="140" cy="278" rx="26" ry="14" fill="#f9a8d4" opacity=".8"/><ellipse cx="320" cy="278" rx="26" ry="14" fill="#f9a8d4" opacity=".8"/>' +
      mouth +
      '<text x="330" y="96" font-size="74" text-anchor="middle">' + L.hat + '</text>' +
      (state.accessory ? '<text x="112" y="470" font-size="58" text-anchor="middle">' + state.accessory + '</text>' : '') +
      '</svg>';
  }
  function setMood(m, cls) {
    state.mood = m;
    $('ag-girl').className = cls || 'ag-bob';
    renderGirl(false);
  }
  function burst(emoji, n) {
    var fx = $('ag-fx');
    for (var i = 0; i < (n || 8); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ag-burst';
          s.textContent = [emoji, '💖', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (30 + Math.random() * 45) + '%';
          s.style.fontSize = (40 + Math.random() * 44) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1700);
        }, i * 90);
      })(i);
    }
  }

  // ------------------------------------------------------------ speech
  // Word-by-word captions + mouth toggle + one synth blip per word.
  function speak(text, kind, done) {
    var my = ++token;
    speaking = true; speechKind = kind || 'reply';
    state.linesSpoken++;
    $('ag-caption-who').textContent = '💖 ' + SETTINGS.girlName;
    var words = text.split(/\s+/), i = 0, shown = '';
    (function step() {
      if (my !== token) return;               // interrupted / reset
      if (i >= words.length) {
        speaking = false; speechKind = null;
        lastSpokeEndAt = Date.now();
        renderGirl(false);
        if (done) done();
        pump();
        return;
      }
      var w = words[i++];
      shown += (shown ? ' ' : '') + w;
      $('ag-caption-text').textContent = shown;
      renderGirl(i % 2 === 0);
      TikLive.audio.beep(620 + (w.length * 47) % 420, 80);
      setTimeout(step, SETTINGS.wordMs);
    })();
  }
  function interruptSpeech() { if (speaking && speechKind !== 'check') { token++; speaking = false; speechKind = null; } }

  // ------------------------------------------------------------ helpers
  function ensureViewer(ev) {
    var name = ev.viewer.name;
    if (!state.viewers[name]) {
      state.viewers[name] = { viewer: { name: name, photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(name) },
        checks: 0, types: 0, gifts: 0, coins: 0 };
    }
    return state.viewers[name];
  }
  function setBanner(t, vip) {
    var b = $('ag-banner');
    b.textContent = t;
    b.className = vip ? 'vip' : 'idle';
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length) % arr.length]; } // not seeded: verdict RNG stays deterministic
  function bannedIn(text) {
    var low = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, '') + ' ';
    return SETTINGS.bannedWords.some(function (w) { return low.indexOf(w) >= 0; });
  }
  function mask(text) {
    var out = String(text || '');
    SETTINGS.bannedWords.forEach(function (w) {
      out = out.replace(new RegExp(w, 'gi'), '***');
    });
    return out;
  }
  function render() {
    $('ag-types').textContent = state.types;
    $('ag-nots').textContent = state.nots;
    $('ag-streak').textContent = state.streak ? state.streak + '× ' + (state.streakVerdict === 'type' ? '💘' : '🙈') : '—';
    $('ag-queuecount').textContent = state.checkQueue.length + state.overflowQueue.length + state.freeQueue.length;
    $('ag-look').textContent = look().name;
    likeBar.set(state.likeRemainder, SETTINGS.likesPerKiss);
    var q = state.checkQueue.concat(state.overflowQueue, state.freeQueue).slice(0, 5);
    $('ag-queue-list').innerHTML = q.map(function (c) {
      return '<div class="ag-qrow">' + TikLive.avatarHTML(c.viewer, 36) + '<span>' +
        TikLive.escapeHtml(c.viewer.name) + (c.vip ? ' 👑' : c.free ? ' 🆓' : '') + '</span></div>';
    }).join('');
    var rows = Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.checks > 0; })
      .sort(function (a, b) { return b.types - a.types || b.checks - a.checks; })
      .map(function (v) { return { name: v.viewer.name + ' (' + v.checks + ' checks)', photoUrl: v.viewer.photoUrl, value: v.types }; });
    board.render(rows);
  }
  function save() {
    store.save({ types: state.types, nots: state.nots, checks: state.checks,
      lookIndex: state.lookIndex, typeOfHour: state.typeOfHour && state.typeOfHour.name });
  }

  // ------------------------------------------------------------ check flow
  function queueCheck(viewer, coins, free) {
    var now = Date.now();
    var existing = state.checkQueue.concat(state.overflowQueue).filter(function (c) {
      return c.viewer.name === viewer.name && now - c.at < SETTINGS.mergeSameViewerMs;
    })[0];
    if (existing && !free) {                 // merge, never drop the paid gift
      existing.coins += coins;
      existing.vip = existing.coins >= SETTINGS.vipThresholdCoins;
      state.merged++;
      feed.push({ viewer: viewer, text: '🎁 merged into ' + viewer.name + "'s check (" + existing.coins + ' coins)' });
      render(); return;
    }
    var item = { viewer: viewer, coins: coins, free: !!free,
      vip: coins >= SETTINGS.vipThresholdCoins, at: now };
    if (free) {
      if (state.freeQueue.length >= SETTINGS.freeQueueMax) {
        feed.push({ viewer: viewer, text: '🆓 free queue full — gift to jump in, ' + viewer.name + '!' });
        return;
      }
      state.freeQueue.push(item);
    } else if (state.checkQueue.length >= SETTINGS.queueMaxVisible) {
      state.overflowQueue.push(item);         // held, promoted as slots free
    } else state.checkQueue.push(item);
    render();
    interruptSpeech();
    pump();
  }

  function pump() {
    if (speaking || state.phase !== 'idle') return;
    while (state.checkQueue.length < SETTINGS.queueMaxVisible && state.overflowQueue.length) {
      state.checkQueue.push(state.overflowQueue.shift());
    }
    var next = state.checkQueue.shift() || state.freeQueue.shift();
    if (next) { startCheck(next); return; }
    if (state.pendingKiss) { state.pendingKiss = false; doKiss(); return; }
    if (state.speechQueue.length) {
      var s = state.speechQueue.shift();
      speak(s.text, s.kind);
      return;
    }
    render();
  }

  function startCheck(item) {
    state.phase = 'checking';
    state.current = item;
    var name = item.viewer.name;
    var v = state.viewers[name] || ensureViewer({ viewer: item.viewer });
    // Gift-driven look/mood changes: small = accessory + happy,
    // medium = outfit colour cycle, large/VIP = full new look.
    var tier = TikLive.tier(item.coins);
    if (item.vip) { state.lookIndex = (state.lookIndex + 1) % SETTINGS.looks.length; state.accessory = '👑'; }
    else if (tier === 'medium') { state.lookIndex = (state.lookIndex + 1) % SETTINGS.looks.length; state.accessory = '🌸'; }
    else if (!item.free) state.accessory = '✨';
    setMood('thinking');
    setBanner(item.vip ? '👑 VIP CHECK — ' + name + '!' : '🔍 Checking ' + name + '…', item.vip);
    if (SETTINGS.showNamePhoto) {
      $('ag-profile').className = '';
      $('ag-profile-photo').innerHTML = TikLive.avatarHTML(item.viewer, 150);
      $('ag-profile-name').textContent = name;
      $('ag-profile-tag').textContent = item.vip ? '👑 VIP profile' : item.free ? '🆓 free check' : '🎁 ' + item.coins + ' coins';
    }
    $('ag-verdict').className = 'hidden';
    setMeter(0);
    feed.push({ viewer: item.viewer, text: (item.vip ? '👑 VIP check: ' : '🔍 checking ') + name });
    render();
    var my = ++token;
    setTimeout(function () {
      if (my !== token) return;
      speak(pick([
        'Ooh, ' + name + '! Let me check your profile…',
        name + ', hold still, I am looking at your profile…',
        'Okay ' + name + ', profile check time, let me see…'
      ]), 'check', function () { spinMeter(item); });
    }, SETTINGS.lookPhaseMs);
  }

  function setMeter(pct) {
    $('ag-meter-fill').style.width = pct + '%';
    $('ag-meter-needle').style.left = pct + '%';
    $('ag-meter-value').textContent = Math.round(pct) + ' %';
  }
  function spinMeter(item) {
    var my = token;
    var start = Date.now();
    TikLive.audio.pop();
    meterTimer = setInterval(function () {
      if (my !== token) { clearInterval(meterTimer); return; }
      var t = (Date.now() - start) / SETTINGS.meterSpinMs;
      if (t >= 1) { clearInterval(meterTimer); deliverVerdict(item); return; }
      setMeter(50 + 48 * Math.sin(t * Math.PI * 5) * (1 - t * 0.55));
      if (Math.random() < 0.5) TikLive.audio.beep(500 + Math.random() * 700, 50);
    }, 70);
  }

  function deliverVerdict(item) {
    var name = item.viewer.name;
    var verdict = rand() < SETTINGS.verdictTypeWeight ? 'type' : 'not';
    if (state.streakVerdict === verdict && state.streak >= SETTINGS.maxSameVerdictStreak) {
      verdict = verdict === 'type' ? 'not' : 'type';   // force variety, never looks rigged
    }
    var compat = verdict === 'type' ? 72 + Math.floor(rand() * 28) : 8 + Math.floor(rand() * 37);
    setMeter(compat);
    state.checks++;
    if (item.free) state.freeChecks++;
    if (item.vip) state.vipChecks++;
    if (verdict === 'type') { state.types++; state.typeOfHour = item.viewer; }
    else state.nots++;
    if (state.streakVerdict === verdict) state.streak++;
    else { state.streakVerdict = verdict; state.streak = 1; }
    state.lastVerdict = { name: name, verdict: verdict, compat: compat };
    var v = state.viewers[name];
    if (v) { v.checks++; if (verdict === 'type') v.types++; }
    var banner = $('ag-verdict');
    banner.className = verdict;
    banner.textContent = verdict === 'type' ? '💘 MY TYPE!' : '🙈 NOT MY TYPE';
    if (verdict === 'type') {
      setMood('love', 'ag-dance');
      burst('💖', item.vip ? 16 : 10);
      TikLive.audio.fanfare();
    } else {
      setMood('playful', 'ag-shake');
      burst('🙈', 6);
      TikLive.audio.pop();
    }
    setBanner(verdict === 'type' ? '💘 ' + name + ' is MY TYPE!' : '🙈 ' + name + '… not my type!', item.vip);
    $('ag-last').textContent = (verdict === 'type' ? '💘 ' : '🙈 ') + name + ' — ' +
      compat + '% compatible · tally ' + state.types + ' 💘 vs ' + state.nots + ' 🙈';
    feed.push({ viewer: item.viewer, text: (verdict === 'type' ? '💘 MY TYPE: ' : '🙈 not my type: ') + name + ' (' + compat + '%)' });
    render(); save();
    var line = verdict === 'type' ? pick([
      name + ', you are totally my type! ' + compat + ' percent!',
      'Okay ' + name + ', verdict: my type! Hearts for you!',
      name + '… my type, obviously! Look at that profile!'
    ]) : pick([
      'Hehe, ' + name + ', not my type — but you are still cute!',
      name + ', the meter says not my type. Friends though!',
      'Sorry ' + name + ', not my type today. Gift again, who knows?'
    ]);
    if (item.vip) line = 'VIP verdict! ' + line;
    speak(line, 'check', function () {
      setTimeout(function () {
        $('ag-verdict').className = 'hidden';
        $('ag-profile').className = 'hidden';
        state.current = null;
        state.phase = 'idle';
        setMood('smile');
        setBanner('🎁 Send a gift and I\'ll check you!');
        if (state.checks % SETTINGS.milestoneEveryChecks === 0) ceremony();
        else pump();
      }, SETTINGS.verdictHoldMs);
    });
  }

  function ceremony() {
    state.phase = 'ceremony';
    state.ceremonies++;
    var star = state.typeOfHour;
    $('ag-ceremony').className = '';
    $('ag-ceremony-face').innerHTML = star ? TikLive.avatarHTML(star, 190) : '<span style="font-size:120px">💖</span>';
    $('ag-ceremony-sub').innerHTML =
      (star ? '👑 <b>' + TikLive.escapeHtml(star.name) + '</b> is Mia\'s type of the hour!<br>' : 'No "my type" yet this hour — gift to change that!<br>') +
      '💘 ' + state.types + ' my type · 🙈 ' + state.nots + ' not my type · ' + state.checks + ' checks<br>' +
      '🎁 Gift = your profile check next!';
    setMood('love', 'ag-dance');
    burst('👑', 16);
    TikLive.audio.fanfare();
    feed.push({ text: '👑 Type of the hour: ' + (star ? star.name : '—') });
    render();
    setTimeout(function () {
      $('ag-ceremony').className = 'hidden';
      state.phase = 'idle';
      setMood('smile');
      pump();
    }, SETTINGS.ceremonyMs);
  }

  function doKiss() {
    if (Date.now() - lastKissAt < SETTINGS.kissCooldownMs) { state.pendingKiss = true; return; }
    lastKissAt = Date.now();
    state.kisses++;
    setMood('kiss', 'ag-dance');
    burst('😘', 10);
    TikLive.audio.chaChing();
    setBanner('😘 ' + state.totalLikes + ' likes — kiss for chat!');
    speak('Mwah! Thank you for all the likes, chat!', 'reply', function () { setMood('smile'); });
  }

  // ------------------------------------------------------------ replies
  function replyFor(name, text) {
    var t = text.toLowerCase();
    if (/\b(hi|hello|hey|hii+)\b/.test(t)) return pick(['Hi ' + name + '! Gift me and I will check you!', 'Hello hello, ' + name + '! You look checkable today!']);
    if (/beautiful|cute|pretty|gorgeous|love you/.test(t)) return 'Aww, ' + name + ', you are making me blush!';
    if (/joke|funny/.test(t)) return name + ', why did the profile blush? It got checked by me!';
    if (/sad|tired|bad day/.test(t)) return 'Cheer up, ' + name + '! A profile check fixes everything.';
    if (/bye|goodnight/.test(t)) return 'Bye ' + name + '! Come back for another check!';
    if (/sing|dance/.test(t)) return 'For you, ' + name + '? A tiny dance, watch me!';
    if (t.indexOf('?') >= 0) return 'Great question, ' + name + '! My answer: send a gift and find out!';
    return pick(['Ooh, ' + name + ' said something interesting!', name + ', I heard you! Now gift me a check!']);
  }
  var IDLE_LINES = [
    'Send a gift and I will check your profile, chat!',
    'Who is my type today? Gift and let us find out!',
    'Type check me for a free check, or gift for VIP!',
    'I am bored, somebody gift me a profile to check!',
    'Two hundred likes and I blow you all a kiss!'
  ];

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    var v = ensureViewer(ev);
    v.gifts++; v.coins += ev.coins;
    state.totalGifts++;
    queueCheck({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '' }, ev.coins, false);
  });
  TikLive.on('comment', function (ev) {
    ensureViewer(ev);
    state.totalComments++;
    var name = ev.viewer.name, text = ev.text || '';
    if (SETTINGS.blockedUsers.indexOf(name) >= 0) return;
    if (bannedIn(text)) {
      state.filtered++;
      feed.push({ viewer: ev.viewer, text: '🚫 ' + name + ': ' + mask(text) });
      state.speechQueue.unshift({ text: name + ', keep it friendly and I will check you!', kind: 'reply' });
      render(); pump(); return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 ' + name + ': ' + text.slice(0, 60) });
    if (text.trim().toLowerCase() === SETTINGS.freeCheckKeyword) {
      if (SETTINGS.freeCheckEnabled) {
        queueCheck({ name: name, photoUrl: ev.viewer.photoUrl || '' }, 0, true);
        feed.push({ viewer: ev.viewer, text: '🆓 ' + name + ' joined the free-check queue' });
      } else {
        state.speechQueue.push({ text: name + ', free checks are off — a gift gets you checked!', kind: 'reply' });
      }
      render(); pump(); return;
    }
    if (cooldowns.check('reply:' + name, SETTINGS.commentCooldownMs)) {
      state.speechQueue.push({ text: replyFor(name, text), kind: 'reply' });
      if (/sing|dance/.test(text.toLowerCase())) setMood('smile', 'ag-dance');
    }
    render(); pump();
  });
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    state.totalLikes += batch;
    state.likeRemainder += batch;
    while (state.likeRemainder >= SETTINGS.likesPerKiss) {
      state.likeRemainder -= SETTINGS.likesPerKiss;
      state.pendingKiss = true;
    }
    render(); pump();
  });
  TikLive.on('like', function (ev) { ensureViewer(ev); likeMeter.add(ev.count); });
  function welcome(ev, kindLabel) {
    ensureViewer(ev);
    feed.push({ viewer: ev.viewer, text: kindLabel + ' ' + ev.viewer.name });
    state.speechQueue.unshift({ text: pick([
      'Welcome, ' + ev.viewer.name + '! Gift me and I will check you!',
      ev.viewer.name + ', hi hi! You are officially checkable now!'
    ]), kind: 'reply' });
    setMood('smile', 'ag-dance');
    burst('👋', 6);
    render(); pump();
  }
  TikLive.on('follow', function (ev) { state.totalFollows++; welcome(ev, '➕ followed:'); });
  TikLive.on('share', function (ev) { state.totalShares++; welcome(ev, '🔁 shared:'); });
  TikLive.on('join', function (ev) {
    ensureViewer(ev);
    state.totalJoins++;
    state.pendingJoins.push(ev.viewer.name);
    if (!joinTimer) {
      joinTimer = setTimeout(function () {
        joinTimer = null;
        var names = state.pendingJoins.splice(0);
        if (!names.length) return;
        var shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '');
        feed.push({ text: '👋 welcome ' + shown });
        state.speechQueue.push({ text: 'Welcome, ' + shown + '! Gift me for a profile check!', kind: 'reply' });
        pump();
      }, SETTINGS.joinBatchMs);
    }
    render();
  });

  // Idle filler + hourly tally reset.
  setInterval(function () {
    if (SETTINGS.tallyResetMinutes > 0 &&
        Date.now() - state.tallyStartedAt > SETTINGS.tallyResetMinutes * 60000) {
      state.types = 0; state.nots = 0; state.tallyStartedAt = Date.now();
      feed.push({ text: '🕐 hourly tally reset' });
      render();
    }
    if (!speaking && state.phase === 'idle' && !state.checkQueue.length &&
        !state.freeQueue.length && !state.speechQueue.length &&
        Date.now() - lastSpokeEndAt > SETTINGS.idleFillerMs) {
      speak(IDLE_LINES[idleIdx++ % IDLE_LINES.length], 'idle');
    }
  }, 700);
  setInterval(save, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot/reset
  function reset() {
    token++;
    if (meterTimer) clearInterval(meterTimer);
    state = freshState();
    rngState = SETTINGS.rngSeed >>> 0;
    speaking = false; speechKind = null;
    $('ag-verdict').className = 'hidden';
    $('ag-ceremony').className = 'hidden';
    $('ag-profile').className = 'hidden';
    setMeter(0);
    setMood('smile');
    setBanner('🎁 Send a gift and I\'ll check you!');
    $('ag-caption-text').textContent = 'Hi hi! Gift me and I\'ll check your profile…';
    $('ag-last').textContent = '💖 No checks yet — be the first profile Mia checks!';
    render();
  }
  var saved = store.load(6 * 3600 * 1000);
  if (saved && saved.checks) {
    state.types = saved.types || 0; state.nots = saved.nots || 0;
    state.checks = saved.checks || 0;
    if (typeof saved.lookIndex === 'number') state.lookIndex = saved.lookIndex % SETTINGS.looks.length;
  }
  setMood('smile');
  render();
  setTimeout(function () {
    if (!speaking && state.phase === 'idle') {
      speak('Hi hi, I am ' + SETTINGS.girlName + '! Send a gift and I will check your profile!', 'idle');
    }
  }, 600);

  TikLive.registerGame('107-ai-girl', {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: '107-ai-girl', phase: state.phase, mood: state.mood,
        look: look().name, types: state.types, nots: state.nots,
        checks: state.checks, freeChecks: state.freeChecks, vipChecks: state.vipChecks,
        streak: state.streak, streakVerdict: state.streakVerdict,
        queue: state.checkQueue.length, overflow: state.overflowQueue.length,
        freeQueue: state.freeQueue.length,
        current: state.current ? state.current.viewer.name : null,
        lastVerdict: state.lastVerdict,
        typeOfHour: state.typeOfHour ? state.typeOfHour.name : null,
        ceremonies: state.ceremonies, kisses: state.kisses,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, filtered: state.filtered, merged: state.merged,
        linesSpoken: state.linesSpoken
      };
    }
  });
})();
