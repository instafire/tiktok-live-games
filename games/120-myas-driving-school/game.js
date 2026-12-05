// Mya's Driving School — Licence Review (game 120)
// Original comment-judging show: viewers comment a driving confession, Mya the
// cat instructor reads it aloud, a personalised licence card slides up and a
// rubber stamp slams the verdict. Mechanics studied from a TikTok LIVE format;
// all characters, names, lines and art are original. Engine events only —
// see docs/CONNECTOR.md for the real-connector hook.
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '120-myas-driving-school',
    verdictEveryMs: 12000,     // pick a queued confession at most this often…
    verdictMinMs: 5200,        // …but a backlog speeds judging up to this floor
    backlogSpeedupMs: 2600,    // each extra waiting driver shaves this off
    readMsMin: 1700, readMsMax: 2600, // "reading aloud" phase, scaled by script
    cardHoldMs: 3000,          // stamped card stays up this long
    themeEveryMs: 180000,      // location re-skin every 3 minutes…
    themeEveryVerdicts: 6,     // …or every 6 verdicts, whichever comes first
    queueCap: 30,
    likeMilestoneEvery: 1000,
    attractMs: 45000,          // idle attract mode after this long with no events
    rngSeed: 120120,
    classes: [
      'Class S Shopping Cart', 'Class T Turbo Tricycle', 'Class G Grandma’s Sedan',
      'Class P Pizza Delivery Scooter', 'Class B Bumper Car (Pro)', 'Class C Couch on Wheels',
      'Class R Riding Mower', 'Class K Kayak with Headlights', 'Class D Dusty Pickup',
      'Class F Forklift (Weekends)', 'Class L Limousine (Toy)', 'Class M Moon Rover Jr.'
    ],
    themes: [
      { name: 'PAWSVILLE DRIVING SCHOOL', short: 'Pawsville', flavour: '🌳 Pawsville — mind the duck crossing!',
        sky: ['#bae6fd', '#fef3c7'], far: '#86efac', mid: '#4ade80', floor: '#d6d3d1', floorLine: '#a8a29e',
        sign: 'MYA’S DRIVING SCHOOL', plate: 'MYA — HEAD INSTRUCTOR', particle: '🍃', accent: '#ea580c' },
      { name: 'GHOSTLY MANOR GARAGE', short: 'Ghostly Manor', flavour: '👻 Ghostly Manor — the hearse drives itself…',
        sky: ['#1e1b4b', '#4c1d95'], far: '#312e81', mid: '#3b0764', floor: '#44403c', floorLine: '#292524',
        sign: 'GHOSTLY MANOR GARAGE', plate: 'MYA — CHIEF HAUNTER', particle: '🦇', accent: '#c084fc' },
      { name: 'SUNKEN REEF DRIVING RANGE', short: 'Sunken Reef', flavour: '🫧 Sunken Reef — parallel parking, but wetter',
        sky: ['#075985', '#0e7490'], far: '#155e75', mid: '#164e63', floor: '#a8a29e', floorLine: '#78716c',
        sign: 'SUNKEN REEF RANGE', plate: 'MYA — CAPTAIN INSTRUCTOR', particle: '🫧', accent: '#22d3ee' },
      { name: 'MOLTEN VOLCANO TEST TRACK', short: 'Volcano Track', flavour: '🌋 Volcano Track — no stopping on the lava',
        sky: ['#450a0a', '#b45309'], far: '#7f1d1d', mid: '#991b1b', floor: '#292524', floorLine: '#ea580c',
        sign: 'VOLCANO TEST TRACK', plate: 'MYA — LAVA LICENCE OFFICER', particle: '🔥', accent: '#f59e0b' },
      { name: 'NEON TOKYO DRIFT SCHOOL', short: 'Neon Tokyo', flavour: '🏮 Neon Tokyo — drift responsibly, nya~',
        sky: ['#111827', '#312e81'], far: '#1f2937', mid: '#111827', floor: '#1f2937', floorLine: '#ec4899',
        sign: 'NEON DRIFT SCHOOL', plate: 'MYA — DRIFT SENSEI', particle: '✨', accent: '#ec4899' },
      { name: 'SNOWY MOUNTAIN PASS ACADEMY', short: 'Snowy Pass', flavour: '❄️ Snowy Pass — chains on, courage up',
        sky: ['#7dd3fc', '#e0f2fe'], far: '#e0f2fe', mid: '#bae6fd', floor: '#f8fafc', floorLine: '#cbd5e1',
        sign: 'SNOWY PASS ACADEMY', plate: 'MYA — AVALANCHE EXAMINER', particle: '❄️', accent: '#0284c7' }
    ]
  };

  // Verdict tiers, best to worst. Lines are original, template-filled.
  var TIERS = {
    approved: { label: 'APPROVED', emoji: '✅', mood: 'pleased', sound: 'fanfare',
      reactions: ['Well now, a driver after my own heart.', 'Oh, splendid. Textbook driving!',
        'Music to my whiskers.', 'Somebody actually read the handbook.'],
      jokes: ['Frame this licence. You earned the good parking spot.',
        'You may drive the mayor’s parade car. Slowly.',
        'Gold star, and I do not hand those out lightly.',
        'Teach the others. Please. I beg you.'] },
    learner: { label: 'LEARNER’S PERMIT', emoji: '🟢', mood: 'pleased', sound: 'pop',
      reactions: ['Hmm. Promising, with supervision.', 'Not bad. Not unsupervised, but not bad.',
        'A solid start, kitten.', 'We can work with this.'],
      jokes: ['Permit granted. A responsible adult must ride shotgun.',
        'Practice in empty car parks. Very empty ones.',
        'You get the L plate and my cautious optimism.',
        'Drive like my grandmother is watching. She is.'] },
    retake: { label: 'RETAKE THE TEST', emoji: '🟠', mood: 'shocked', sound: 'honk',
      reactions: ['Oh dear. Oh dear oh dear.', 'I need to sit down. I am sitting down.',
        'That is… a choice you made.', 'My tail just puffed up.'],
      jokes: ['Book another test. And maybe a bicycle meanwhile.',
        'The cones have filed a formal complaint.',
        'Study chapter four. All of chapter four.',
        'Come back when the car forgives you.'] },
    denied: { label: 'DENIED', emoji: '⛔', mood: 'shocked', sound: 'honk2',
      reactions: ['Absolutely not. Not on my roads.', 'I have seen crash-test dummies with better instincts.',
        'No. A thousand times no.', 'The steering wheel just filed for divorce.'],
      jokes: ['Application denied. The bus pass is that way.',
        'You are the reason insurance has a “yikes” tier.',
        'Walk. It builds character and saves mailboxes.',
        'Denied, with a complimentary helmet for walking.'] },
    banned: { label: 'BANNED FROM THE ROAD', emoji: '🚫', mood: 'horrified', sound: 'trombone',
      reactions: ['GOODNESS GRACIOUS. Lock the garage!', 'I am calling the traffic cones’ union.',
        'That is not driving, that is a weather event.', 'My nine lives just flashed before my eyes.'],
      jokes: ['Banned. From roads, driveways, and toy cars.',
        'Your licence photo is going on the wall of warnings.',
        'The road has a restraining order now.',
        'Banned for life. The tricycle is also nervous.'] }
  };

  // Keyword scoring: safe driving pushes up, chaos pushes down.
  var SAFE_WORDS = [
    ['seatbelt', 3], ['seat belt', 3], ['speed limit', 3], ['safely', 2], ['careful', 2],
    ['carefully', 2], ['mirror', 2], ['signal', 2], ['indicat', 2], ['yield', 2],
    ['crosswalk', 2], ['sober', 2], ['designated driver', 3], ['slow down', 2],
    ['stopped', 1], ['parked properly', 2], ['helmet', 1], ['both hands', 2],
    ['check', 1], ['patient', 1], ['never speed', 3], ['obey', 2]
  ];
  var CHAOS_WORDS = [
    ['crash', -4], ['run over', -5], ['ran over', -5], ['hit ', -3], ['drunk', -5],
    ['sideways', -3], ['school zone', -4], ['smoking', -3], ['smoke', -2],
    ['police', -3], ['chase', -3], ['flip', -3], ['flipped', -3], ['fire', -3],
    ['mailbox', -3], ['texting', -3], ['asleep', -4], ['sleeping', -4],
    ['backwards', -2], ['donut', -2], ['doughnut', -2], ['drift', -2],
    ['no brakes', -4], ['eyes closed', -5], ['blindfold', -5], ['wheelie', -2],
    ['honk', -1], ['grandma', -1], ['fence', -2], ['ditch', -3], ['lake', -3],
    ['through a', -1], ['red light', -3], ['stop sign', -2], ['beer', -3],
    ['racing', -3], ['race', -2], ['jump', -2], ['ramp', -2]
  ];

  var EXAMPLES = [
    '“I always wear my seatbelt and drive the speed limit”',
    '“I parallel parked first try, mirrors and all”',
    '“I once drove sideways through a school zone…”',
    '“I signal every turn, even in empty car parks”',
    '“I crashed into my own mailbox. Twice.”'
  ];
  var ATTRACT_CTAS = [
    '💬 Comment your driving confession!',
    '🪪 Best confession gets APPROVED — worst gets BANNED!',
    '🔁 Share for a fast pass to the front!',
    '🌹 Send a Rose to jump the queue!',
    '❤️ Tap to honk for your favourite driver!'
  ];

  // ------------------------------------------------------------ state
  function freshState() {
    return {
      queue: [],               // {viewer, text, priority, golden, at, key}
      phase: 'idle',           // idle | reading | card
      current: null,           // entry being judged
      currentVerdict: null,    // {tier, score, script, card fields…}
      verdicts: 0, counts: { approved: 0, learner: 0, retake: 0, denied: 0, banned: 0 },
      likes: 0, likeMilestones: 0, shares: 0, follows: 0,
      donators: {}, topDonator: null, // {name, coins}
      themeIndex: 0, verdictsSinceTheme: 0, themeChangedAt: Date.now(),
      lastVerdictStartAt: 0, lastEventAt: Date.now(),
      attract: false, attractIdx: 0,
      flags: {},               // name -> {priority, golden, fastPass} pending boosts
      lastVerdict: null,       // {name, tier, label, score}
      rngState: SETTINGS.rngSeed,
      voiceOn: false, mood: 'pleased', speakingUntil: 0
    };
  }
  var state = freshState();
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(7 * 24 * 3600 * 1000);
  if (saved) {
    state.verdicts = saved.verdicts || 0;
    state.counts = saved.counts || state.counts;
    state.donators = saved.donators || {};
    state.topDonator = saved.topDonator || null;
    state.themeIndex = (saved.themeIndex || 0) % SETTINGS.themes.length;
  }
  function persist() {
    store.save({ verdicts: state.verdicts, counts: state.counts, donators: state.donators,
      topDonator: state.topDonator, themeIndex: state.themeIndex });
  }

  var PARAMS = new URLSearchParams(window.location.search);
  if (PARAMS.get('clean') === '1') document.body.classList.add('ds-clean');
  var attractOverride = parseInt(PARAMS.get('attract') || '', 10);
  if (attractOverride > 0) SETTINGS.attractMs = attractOverride;
  var verdictOverride = parseInt(PARAMS.get('verdict') || '', 10);
  if (verdictOverride > 0) { SETTINGS.verdictEveryMs = verdictOverride; SETTINGS.verdictMinMs = Math.min(SETTINGS.verdictMinMs, verdictOverride); }
  var themeOverride = parseInt(PARAMS.get('theme') || '', 10);
  if (themeOverride > 0) SETTINGS.themeEveryMs = themeOverride;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return TikLive.escapeHtml(s); }
  function now() { return Date.now(); }
  function rng() { // seeded, deterministic variety for lines/classes/numbers
    state.rngState = (state.rngState * 1103515245 + 12345) % 2147483648;
    return state.rngState / 2147483648;
  }
  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }
  function theme() { return SETTINGS.themes[state.themeIndex]; }
  function nextTheme() { return SETTINGS.themes[(state.themeIndex + 1) % SETTINGS.themes.length]; }

  // ------------------------------------------------------------ sound + voice
  var audioCtx = null;
  function tone(freq, durMs, type, gain, whenMs, slideTo) {
    if (TikLive.audio.isMuted()) return;
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      var t0 = audioCtx.currentTime + (whenMs || 0) / 1000;
      var osc = audioCtx.createOscillator(), g = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + durMs / 1000);
      g.gain.setValueAtTime(gain || 0.08, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + durMs / 1000);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.03);
    } catch (e) { /* audio must never break the game */ }
  }
  function sfx(kind) {
    if (kind === 'stamp') { tone(90, 220, 'sine', 0.22, 0, 45); tone(220, 90, 'square', 0.05); }
    else if (kind === 'honk') { tone(392, 260, 'square', 0.06); tone(494, 260, 'square', 0.06); }
    else if (kind === 'honk2') { tone(392, 200, 'square', 0.07); tone(392, 320, 'square', 0.07, 240); tone(494, 320, 'square', 0.06, 240); }
    else if (kind === 'fanfare') { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 300, 'triangle', 0.09, i * 130); }); }
    else if (kind === 'pop') { tone(520, 100, 'triangle', 0.09); tone(780, 130, 'triangle', 0.07, 70); }
    else if (kind === 'trombone') { // sad wah-wah-wah-waaaah
      [233, 220, 208, 196].forEach(function (f, i) {
        tone(f, i === 3 ? 650 : 300, 'sawtooth', 0.045, i * 310, i === 3 ? 175 : f * 0.97);
      });
    }
    else if (kind === 'ding') { tone(1175, 200, 'sine', 0.07); }
    else if (kind === 'whoosh') { tone(300, 320, 'sine', 0.05, 0, 900); }
  }
  function speak(text) {
    if (!state.voiceOn || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.rate = 1.02; u.pitch = 1.25;
      window.speechSynthesis.speak(u);
    } catch (e) { /* TTS is optional */ }
  }

  // ------------------------------------------------------------ DOM helpers
  var feed = TikLive.feed(4);
  $('ds-feed').appendChild(feed.root);
  var toastTimer = null, bubbleTimer = null;
  function toast(text, ms) {
    var t = $('ds-toast');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, ms || 2600);
  }
  function bubble(html, ms) {
    var b = $('ds-bubble');
    b.innerHTML = html;
    b.classList.remove('hidden');
    clearTimeout(bubbleTimer);
    if (ms) bubbleTimer = setTimeout(function () { b.classList.add('hidden'); }, ms);
  }
  function banner(text, isVerdict) {
    var b = $('ds-banner');
    b.textContent = text;
    b.classList.toggle('verdict', !!isVerdict);
  }
  function fxBurst(emoji, count, rise) {
    var fx = $('ds-fx');
    for (var i = 0; i < count; i++) {
      var s = document.createElement('span');
      s.className = rise ? 'ds-rise' : 'ds-fall';
      s.textContent = emoji;
      s.style.left = (4 + Math.random() * 90) + '%';
      s.style.top = rise ? (62 + Math.random() * 30) + '%' : '-40px';
      s.style.animationDelay = (Math.random() * 0.5) + 's';
      fx.appendChild(s);
      (function (el) { setTimeout(function () { el.remove(); }, 3400); })(s);
    }
  }
  function renderQueue() {
    $('ds-queue-count').textContent = state.queue.length;
    $('ds-queue-chip').lastChild.textContent = state.queue.length === 1 ? ' driver waiting' : ' drivers waiting';
    var up = $('ds-upnext');
    if (!state.queue.length) {
      up.innerHTML = '<div class="ds-next-empty">No drivers waiting —<br>comment a confession!</div>';
      return;
    }
    up.innerHTML = state.queue.slice(0, 4).map(function (e, i) {
      var tag = e.golden ? ' ✨' : (e.priority >= 50 ? ' ⚡' : (e.priority > 0 ? ' ⏩' : ''));
      var prev = prevQueueOrder.indexOf(e.viewer.name);
      var jumped = prev > i ? ' ds-jumped' : '';
      var arrow = prev > i ? ' ▲' : '';
      return '<div class="ds-next-row' + jumped + '">' + (i + 1) + '. @' +
        esc(e.viewer.name) + tag + arrow + '</div>';
    }).join('');
    prevQueueOrder = state.queue.map(function (e) { return e.viewer.name; });
    var chip = $('ds-queue-chip');
    chip.classList.toggle('ds-queue-hot', state.queue.length >= 4);
  }
  function renderSession() {
    $('ds-session-text').textContent = '🪪 ' + state.verdicts + ' verdicts · ✅ ' + state.counts.approved +
      ' approved · 🚫 ' + state.counts.banned + ' banned · 🚗 ' + state.queue.length + ' waiting · ❤️ ' +
      TikLive.fmtNum(state.likes);
  }
  function renderPoster(pop) {
    var p = $('ds-poster');
    if (state.topDonator) {
      $('ds-poster-avatar').innerHTML = TikLive.avatarHTML({ name: state.topDonator.name }, 92);
      $('ds-poster-name').textContent = '@' + state.topDonator.name;
      $('ds-poster-coins').textContent = '🎁 ' + TikLive.fmtNum(state.topDonator.coins) + ' coins';
    } else {
      $('ds-poster-avatar').textContent = '?';
      $('ds-poster-name').textContent = 'Your name here!';
      $('ds-poster-coins').textContent = 'send a gift to take the frame';
    }
    if (pop) { p.classList.remove('takeover'); void p.offsetWidth; p.classList.add('takeover'); }
  }
  function renderTheme() {
    var stage = $('stage');
    stage.className = state.themeIndex === 0 ? '' : 'theme-' + state.themeIndex;
    $('ds-location').textContent = '📍 ' + theme().name;
    $('ds-tab-next').textContent = 'NEXT: ' + nextTheme().name + ' →';
  }

  // ------------------------------------------------------------ verdict engine
  function scoreComment(text) {
    var t = ' ' + String(text || '').toLowerCase() + ' ';
    var score = 0, hits = [];
    SAFE_WORDS.forEach(function (w) { if (t.indexOf(w[0]) !== -1) { score += w[1]; hits.push(w[0]); } });
    CHAOS_WORDS.forEach(function (w) { if (t.indexOf(w[0]) !== -1) { score += w[1]; hits.push(w[0].trim()); } });
    var speed = t.match(/(\d{2,3})\s*(mph|kmh|km\/h|kph)/);
    if (speed && Number(speed[1]) > 80) { score -= 4; hits.push(speed[0].trim()); }
    else if (/\b(1[5-9]\d|2\d\d)\b/.test(t)) { score -= 3; hits.push('big number'); }
    return { score: score, hits: hits };
  }
  function tierFor(score, name) {
    if (score >= 3) return 'approved';
    if (score >= 1) return 'learner';
    if (score === 0) { // neutral / off-topic / compliment: forced funny verdict
      var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
      return h % 2 === 0 ? 'learner' : 'retake';
    }
    if (score >= -2) return 'retake';
    if (score >= -4) return 'denied';
    return 'banned';
  }
  function licenceFields(entry) {
    var num = 'PW-' + String(100000 + Math.floor(rng() * 900000));
    var dobY = 1975 + Math.floor(rng() * 32);
    var dob = dobY + '-' + String(1 + Math.floor(rng() * 12)).padStart(2, '0') + '-' +
      String(1 + Math.floor(rng() * 28)).padStart(2, '0');
    var exp = (2027 + Math.floor(rng() * 5)) + '-' + dob.slice(5);
    return { no: num, cls: pick(SETTINGS.classes), dob: dob, exp: exp };
  }
  function buildVerdict(entry) {
    var scored = scoreComment(entry.text);
    var tierKey = tierFor(scored.score, entry.viewer.name);
    var tier = TIERS[tierKey];
    var reaction = pick(tier.reactions), joke = pick(tier.jokes);
    var cleanText = entry.text.length > 140 ? entry.text.slice(0, 137) + '…' : entry.text;
    var script = entry.viewer.name + ' says: “' + cleanText + '” ' + reaction + ' ' +
      tier.label + '! ' + joke;
    return { tierKey: tierKey, tier: tier, score: scored.score, hits: scored.hits,
      reaction: reaction, joke: joke, script: script, cleanText: cleanText,
      fields: licenceFields(entry) };
  }

  // ------------------------------------------------------------ queue
  function sortQueue() {
    state.queue.sort(function (a, b) { return (b.priority - a.priority) || (a.at - b.at); });
  }
  function flagFor(name) {
    if (!state.flags[name]) state.flags[name] = { priority: 0, golden: false };
    return state.flags[name];
  }
  function enqueue(viewer, text, opts) {
    opts = opts || {};
    var clean = String(text || '').trim();
    if (!clean) return null;
    var key = viewer.name.toLowerCase() + '|' + clean.toLowerCase();
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].key === key) { // dedupe spam repeats
        toast('🙀 @' + viewer.name + ', Mya already has that confession — position ' + (i + 1) + '!');
        return state.queue[i];
      }
    }
    if (state.queue.length >= SETTINGS.queueCap) {
      toast('🚧 The queue is full! Mya is judging as fast as her paws allow.');
      return null;
    }
    var flag = flagFor(viewer.name);
    var entry = { viewer: viewer, text: clean, key: key, at: now(),
      priority: (opts.priority || 0) + flag.priority,
      golden: !!(opts.golden || flag.golden) };
    flag.priority = 0; flag.golden = false;
    state.queue.push(entry);
    sortQueue();
    var pos = state.queue.indexOf(entry) + 1;
    if (!opts.quiet) toast('🚗 @' + viewer.name + ' joined the queue — position ' + pos +
      (entry.golden ? ' ✨ golden card!' : '') + '!');
    renderQueue(); renderSession();
    return entry;
  }
  function boostQueued(name, priority, golden) {
    var found = null;
    state.queue.forEach(function (e) {
      if (e.viewer.name === name) {
        e.priority = Math.max(e.priority, priority);
        if (golden) e.golden = true;
        found = e;
      }
    });
    if (found) { sortQueue(); renderQueue(); }
    else {
      var f = flagFor(name);
      f.priority = Math.max(f.priority, priority);
      if (golden) f.golden = true;
    }
    return found;
  }

  // ------------------------------------------------------------ verdict flow
  var phaseTimer = null;
  function effectiveInterval() {
    var backlog = Math.max(0, state.queue.length - 1);
    return Math.max(SETTINGS.verdictMinMs, SETTINGS.verdictEveryMs - backlog * SETTINGS.backlogSpeedupMs);
  }
  function maybeStartVerdict(force) {
    if (state.phase !== 'idle' || !state.queue.length) return false;
    if (!force && now() - state.lastVerdictStartAt < effectiveInterval()) return false;
    startVerdict();
    return true;
  }
  function startVerdict() {
    var entry = state.queue.shift();
    if (!entry) return;
    state.phase = 'reading';
    state.current = entry;
    state.lastVerdictStartAt = now();
    var v = buildVerdict(entry);
    state.currentVerdict = v;
    state.mood = v.tier.mood;
    banner('🚗 NEXT DRIVER: @' + entry.viewer.name.toUpperCase() + '…', false);
    $('ds-banner').classList.add('ds-reading');
    canvasFloat('🥁 …', 516, 240, '#fde68a', 56);
    bubble('🐱 <b>@' + esc(entry.viewer.name) + '</b> says: “' + esc(v.cleanText) + '”<br>' + esc(v.reaction));
    var readMs = Math.max(SETTINGS.readMsMin,
      Math.min(SETTINGS.readMsMax, 800 + v.script.length * 16));
    state.speakingUntil = now() + readMs;
    speak(v.script);
    renderQueue(); renderSession();
    clearTimeout(phaseTimer);
    phaseTimer = setTimeout(showCard, readMs);
  }
  function showCard() {
    var entry = state.current, v = state.currentVerdict;
    if (!entry || !v) return;
    state.phase = 'card';
    $('ds-banner').classList.remove('ds-reading');
    banner('⚖️ THE VERDICT', true);
    $('ds-card-photo').innerHTML = TikLive.avatarHTML(entry.viewer, 112);
    $('ds-card-name').textContent = entry.viewer.name.toUpperCase();
    $('ds-card-no').textContent = v.fields.no;
    $('ds-card-class').textContent = v.fields.cls;
    $('ds-card-dob').textContent = v.fields.dob;
    $('ds-card-exp').textContent = v.fields.exp;
    $('ds-card-quote').textContent = '“' + v.cleanText + '”';
    $('ds-card').classList.toggle('golden', !!entry.golden);
    var stamp = $('ds-stamp');
    stamp.textContent = v.tier.label;
    stamp.className = 'hidden tier-' + v.tierKey;
    var wrap = $('ds-card-wrap');
    wrap.classList.remove('hidden', 'slide-out');
    void wrap.offsetWidth;
    wrap.classList.add('slide-in');
    sfx('whoosh');
    bubble('🐱 <span class="ds-bubble-verdict">' + v.tier.emoji + ' ' + esc(v.tier.label) + '!</span> ' + esc(v.joke));
    setTimeout(function () { // stamp slam
      stamp.classList.remove('hidden', 'slam');
      void stamp.offsetWidth;
      stamp.classList.add('slam');
      var card = $('ds-card');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      sfx('stamp');
      setTimeout(function () { sfx(v.tier.sound); }, 160);
      addShake(v.tierKey === 'banned' ? 12 : 8, 480);
      canvasFloat(v.tier.emoji + ' ' + v.tier.label + '!', 516, 300,
        v.tierKey === 'approved' ? '#86efac' : v.tierKey === 'banned' ? '#fca5a5' : '#fde68a', 64);
      if (verdictStreak.tier === v.tierKey) verdictStreak.n++;
      else verdictStreak = { tier: v.tierKey, n: 1 };
      if (verdictStreak.n >= 3)
        canvasFloat('🔥 ' + verdictStreak.n + ' ' + v.tier.label + ' IN A ROW!',
          516, 170, '#fdba74', 48);
      if (v.tierKey === 'approved') fxBurst('🎉', 14, false);
      if (v.tierKey === 'banned') fxBurst('🚫', 8, false);
      if (entry.golden) fxBurst('✨', 16, true);
      state.verdicts++;
      state.counts[v.tierKey]++;
      state.verdictsSinceTheme++;
      state.lastVerdict = { name: entry.viewer.name, tier: v.tierKey, label: v.tier.label, score: v.score };
      feed.push({ viewer: entry.viewer, text: v.tier.emoji + ' ' + v.tier.label + ' — @' + entry.viewer.name });
      if (state.verdicts > 0 && state.verdicts % 10 === 0)
        toast('📊 ' + state.verdicts + ' verdicts! ✅ ' + state.counts.approved +
          ' approved · 🚫 ' + state.counts.banned + ' banned · ❤️ ' +
          TikLive.fmtNum(state.likes) + ' likes', 4200);
      persist(); renderSession();
    }, 750);
    clearTimeout(phaseTimer);
    phaseTimer = setTimeout(endVerdict, SETTINGS.cardHoldMs);
  }
  function endVerdict() {
    var wrap = $('ds-card-wrap');
    wrap.classList.remove('slide-in');
    wrap.classList.add('slide-out');
    setTimeout(function () { wrap.classList.add('hidden'); wrap.classList.remove('slide-out'); }, 480);
    state.phase = 'idle';
    state.current = null;
    state.currentVerdict = null;
    state.mood = 'pleased';
    $('ds-bubble').classList.add('hidden');
    if (state.verdictsSinceTheme >= SETTINGS.themeEveryVerdicts) rotateTheme('verdicts');
    else banner(state.queue.length ? '🚗 NEXT DRIVER, PLEASE…' : theme().flavour, false);
    renderQueue(); renderSession();
  }
  function rotateTheme(reason) {
    state.themeIndex = (state.themeIndex + 1) % SETTINGS.themes.length;
    state.verdictsSinceTheme = 0;
    state.themeChangedAt = now();
    themeFade = 1; // canvas crossfade overlay, decays in the render loop
    renderTheme();
    banner('📍 NOW REVIEWING AT: ' + theme().name, false);
    toast('📍 New location: ' + theme().name + '!');
    sfx('ding');
    fxBurst(theme().particle, 12, false);
    persist();
  }

  // ------------------------------------------------------------ events
  function touch() {
    state.lastEventAt = now();
    if (state.attract) {
      state.attract = false;
      $('ds-attract').classList.add('hidden');
    }
  }
  TikLive.on('comment', function (ev) {
    touch();
    enqueue(ev.viewer, ev.text);
    maybeStartVerdict(false);
  });
  TikLive.on('join', function () { touch(); });
  TikLive.on('follow', function (ev) {
    touch();
    state.follows++;
    boostQueued(ev.viewer.name, 20, false);
    toast('💗 Welcome to the Scoop— er, Driving Family, @' + ev.viewer.name + '! Queue priority boosted ⏩');
    fxBurst('💗', 8, true);
    sfx('pop');
    maybeStartVerdict(false);
  });
  TikLive.on('share', function (ev) {
    touch();
    state.shares++;
    var found = boostQueued(ev.viewer.name, 40, false);
    toast(found
      ? '⚡ Fast pass! @' + ev.viewer.name + ' shared and jumped the queue!'
      : '⚡ @' + ev.viewer.name + ' shared — fast pass saved for their confession!');
    fxBurst('⚡', 6, true);
    sfx('ding');
    maybeStartVerdict(false);
  });
  var likeMeter = TikLive.createLikeMeter(800, function (batch) {
    state.likes += batch;
    var milestones = Math.floor(state.likes / SETTINGS.likeMilestoneEvery);
    if (milestones > state.likeMilestones) {
      state.likeMilestones = milestones;
      toast('❤️ ' + TikLive.fmtNum(milestones * SETTINGS.likeMilestoneEvery) + ' likes! Honk honk! 📯');
      fxBurst('🎉', 16, false);
      fxBurst('❤️', 10, true);
      sfx('honk2');
    }
    renderSession();
  });
  TikLive.on('like', function (ev) { touch(); likeMeter.add(ev.count || 1); });
  TikLive.on('gift', function (ev) {
    touch();
    var coins = ev.coins || 0;
    state.donators[ev.viewer.name] = (state.donators[ev.viewer.name] || 0) + coins;
    var total = state.donators[ev.viewer.name];
    var tookPoster = !state.topDonator || total > state.topDonator.coins ||
      (state.topDonator.name === ev.viewer.name);
    if (tookPoster) {
      var isNew = !state.topDonator || state.topDonator.name !== ev.viewer.name;
      state.topDonator = { name: ev.viewer.name, coins: total };
      renderPoster(isNew);
      if (isNew) toast('★ @' + ev.viewer.name + ' takes the TOP DONATOR frame! ★');
    }
    if (ev.tier === 'small') {
      boostQueued(ev.viewer.name, 60, false);
      toast('🌹 @' + ev.viewer.name + ' sent a gift — priority next, driver!');
      fxBurst('🌹', 12, false);
      sfx('pop');
    } else if (ev.tier === 'medium') {
      boostQueued(ev.viewer.name, 60, true);
      toast('✨ @' + ev.viewer.name + ' — golden licence card unlocked for your verdict!');
      fxBurst('✨', 16, true);
      sfx('fanfare');
    } else { // large: instant next verdict + fireworks + poster takeover
      var found = boostQueued(ev.viewer.name, 100, true);
      if (!found) {
        enqueue(ev.viewer, 'I just sent the biggest gift in the school. Surely I can drive?', { priority: 100, golden: true, quiet: true });
      }
      toast('🎆 @' + ev.viewer.name + ' — INSTANT VERDICT! Front of the line!');
      fxBurst('🎆', 10, false);
      fxBurst('🎉', 18, false);
      sfx('fanfare');
      if (state.phase === 'idle') maybeStartVerdict(true);
    }
    persist();
    maybeStartVerdict(false);
  });

  // ------------------------------------------------------------ canvas scene
  var canvas = $('ds-canvas'), ctx = canvas.getContext('2d');
  // Pass-2 polish (presentation only).
  var shakeUntil = 0, shakeAmp = 0, canvasFloats = [];
  var verdictStreak = { tier: null, n: 0 }, prevQueueOrder = [];
  function addShake(amp, ms) { shakeAmp = Math.max(shakeAmp, amp); shakeUntil = now() + ms; }
  function canvasFloat(text, x, y, color, size) {
    canvasFloats.push({ text: text, x: Math.max(210, Math.min(822, x)), y: y,
      vy: -140, born: now(), life: 1700, color: color || '#fff', size: size || 52 });
    if (canvasFloats.length > 16) canvasFloats.shift();
  }
  var W = canvas.width, H = canvas.height;
  var themeFade = 0;
  var particles = [];
  for (var pi = 0; pi < 26; pi++) {
    particles.push({ x: Math.random() * W, y: Math.random() * H, s: 20 + Math.random() * 26,
      v: 0.25 + Math.random() * 0.6, ph: Math.random() * Math.PI * 2 });
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function ell(x, y, rx, ry, color) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
  }
  function circ(x, y, r, color) { ell(x, y, r, r, color); }
  function tri(x1, y1, x2, y2, x3, y3, color) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
  }
  function shadow(x, y, rx) { ell(x, y, rx, rx * 0.16, 'rgba(0,0,0,0.22)'); }

  function drawBackdrop(t) {
    var th = theme();
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, th.sky[0]); g.addColorStop(1, th.sky[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var drift = Math.sin(t / 9000) * 14; // slow parallax sway
    ctx.save(); ctx.translate(drift * 0.4, 0);
    ctx.fillStyle = th.far;
    var i, x;
    if (state.themeIndex === 0) { // Pawsville rooftops + sun
      circ(880, 130, 62, '#fde047'); circ(880, 130, 84, 'rgba(253,224,71,0.3)');
      var houseCols = ['#fde68a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#fed7aa', '#e9d5ff'];
      for (i = 0; i < 6; i++) { x = i * 185 - 40;
        ctx.fillStyle = houseCols[i];
        ctx.fillRect(x, 330 - (i % 3) * 46, 150, 300);
        tri(x - 12, 330 - (i % 3) * 46, x + 75, 258 - (i % 3) * 46, x + 162, 330 - (i % 3) * 46, '#b45309');
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fillRect(x + 22, 370 - (i % 3) * 46, 34, 42); ctx.fillRect(x + 92, 370 - (i % 3) * 46, 34, 42);
        ctx.fillStyle = '#92400e'; ctx.fillRect(x + 58, 520, 36, 110);
      }
      ctx.fillStyle = th.far;
    } else if (state.themeIndex === 1) { // manor towers + moon
      circ(150, 120, 52, '#e7e5e4'); circ(128, 106, 46, th.sky[0]);
      for (i = 0; i < 5; i++) { x = i * 225 - 30;
        ctx.fillRect(x, 250 + (i % 2) * 60, 130, 380);
        tri(x - 14, 250 + (i % 2) * 60, x + 65, 150 + (i % 2) * 60, x + 144, 250 + (i % 2) * 60, th.far);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(x + 26, 330 + (i % 2) * 60, 26, 40); ctx.fillRect(x + 76, 410 + (i % 2) * 60, 26, 40);
        ctx.fillStyle = th.far;
      }
    } else if (state.themeIndex === 2) { // reef ruins + coral
      for (i = 0; i < 6; i++) { x = i * 185 - 30;
        ctx.fillRect(x, 300 + (i % 3) * 40, 56, 330);
        ctx.fillRect(x - 14, 282 + (i % 3) * 40, 84, 24);
      }
      ctx.fillStyle = '#f472b6';
      for (i = 0; i < 8; i++) { x = 40 + i * 130; ell(x, 640, 34, 20, '#f472b6'); ell(x + 26, 622, 20, 30, '#fb7185'); }
    } else if (state.themeIndex === 3) { // volcano
      tri(180, 640, 516, 130, 852, 640, th.far);
      tri(430, 262, 516, 130, 602, 262, '#ea580c');
      ell(516, 150, 46, 15, '#fbbf24');
      ctx.strokeStyle = '#f97316'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(516, 160); ctx.quadraticCurveTo(470, 360, 540, 560); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(500, 170); ctx.quadraticCurveTo(420, 330, 400, 520); ctx.stroke();
      for (i = 0; i < 5; i++) { x = i * 240 - 60; tri(x, 640, x + 90, 470, x + 180, 640, th.mid); }
    } else if (state.themeIndex === 4) { // neon city
      for (i = 0; i < 7; i++) { x = i * 158 - 30;
        var bh = 300 + ((i * 67) % 190);
        ctx.fillRect(x, 640 - bh, 128, bh);
        for (var wy = 0; wy < 6; wy++) for (var wx = 0; wx < 3; wx++) {
          ctx.fillStyle = (i + wy + wx) % 3 === 0 ? '#22d3ee' : ((i + wy) % 2 ? '#f0abfc' : '#fde68a');
          ctx.fillRect(x + 16 + wx * 38, 660 - bh + wy * 44, 22, 26);
        }
        ctx.fillStyle = th.far;
      }
    } else { // snowy peaks
      for (i = 0; i < 5; i++) { x = i * 250 - 110;
        tri(x, 640, x + 170, 220 + (i % 2) * 70, x + 340, 640, th.far);
        tri(x + 118, 318 + (i % 2) * 70, x + 170, 220 + (i % 2) * 70, x + 222, 318 + (i % 2) * 70, '#ffffff');
      }
      circ(880, 120, 54, '#fef9c3');
    }
    ctx.restore();
    // mid band + floor with perspective
    ctx.fillStyle = th.mid; ctx.fillRect(0, 628, W, 26);
    ctx.fillStyle = th.floor; ctx.fillRect(0, 654, W, H - 654);
    ctx.strokeStyle = th.floorLine; ctx.lineWidth = 5; ctx.globalAlpha = 0.55;
    for (i = -4; i <= 4; i++) {
      ctx.beginPath(); ctx.moveTo(W / 2 + i * 66, 654); ctx.lineTo(W / 2 + i * 190, H); ctx.stroke();
    }
    [716, 800, 906].forEach(function (y) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    });
    ctx.globalAlpha = 1;
    // hanging sign
    ctx.strokeStyle = 'rgba(69,26,3,0.8)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(240, 0); ctx.lineTo(280, 66); ctx.moveTo(620, 0); ctx.lineTo(580, 66); ctx.stroke();
    rr(150, 62, 560, 86, 18); ctx.fillStyle = '#451a03'; ctx.fill();
    rr(162, 74, 536, 62, 12); ctx.fillStyle = '#fef3c7'; ctx.fill();
    ctx.fillStyle = '#7c2d12'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var signSize = 40;
    ctx.font = '900 ' + signSize + 'px system-ui, sans-serif';
    while (ctx.measureText(th.sign).width > 500 && signSize > 24) {
      signSize -= 2; ctx.font = '900 ' + signSize + 'px system-ui, sans-serif';
    }
    ctx.fillText(th.sign, W / 2 - 86, 106);
    // bunting
    var cols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'];
    for (i = 0; i < 12; i++) {
      var bx = 20 + i * 88, by = 168 + Math.sin(i / 11 * Math.PI) * 34;
      tri(bx, by, bx + 44, by + 4, bx + 22, by + 52, cols[i % 5]);
    }
  }

  function drawTurtle(t) {
    var x = 168, y = 690 + Math.sin(t / 480) * 5;
    shadow(x, 952, 118);
    // shell body
    ell(x, y + 120, 104, 118, '#15803d');
    ell(x, y + 112, 84, 98, '#22c55e');
    ctx.strokeStyle = '#14532d'; ctx.lineWidth = 5;
    [0, 1, 2].forEach(function (i) {
      ctx.beginPath(); ctx.ellipse(x, y + 112, 84 - i * 24, 98 - i * 26, 0, 0, Math.PI * 2); ctx.stroke();
    });
    ell(x, y + 150, 52, 66, '#fef9c3'); // belly
    // head
    var hy = y - 28 + Math.sin(t / 380) * 4;
    circ(x, hy, 62, '#4ade80');
    ell(x, hy + 22, 40, 30, '#bbf7d0');
    // nervous eyes looking sideways at Mya
    circ(x - 24, hy - 12, 13, '#fff'); circ(x + 26, hy - 12, 13, '#fff');
    circ(x - 18, hy - 12, 6.5, '#1c1917'); circ(x + 32, hy - 12, 6.5, '#1c1917');
    ctx.strokeStyle = '#14532d'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 38, hy - 34); ctx.lineTo(x - 12, hy - 26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 40, hy - 34); ctx.lineTo(x + 14, hy - 26); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 2, hy + 40, 14, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); // wobble mouth
    circ(x - 44, hy + 14, 11, 'rgba(244,114,182,0.55)'); circ(x + 48, hy + 14, 11, 'rgba(244,114,182,0.55)');
    // sweat drops
    var sw = (t / 620) % 1;
    ctx.fillStyle = 'rgba(56,189,248,0.9)';
    ell(x + 66, hy - 34 + sw * 44, 8, 12, 'rgba(56,189,248,' + (0.95 - sw * 0.7) + ')');
    ell(x - 68, hy - 20 + ((t / 620 + 0.5) % 1) * 40, 7, 10, 'rgba(56,189,248,0.75)');
    // learner cap + L plate
    ell(x, hy - 52, 58, 26, '#dc2626');
    rr(x - 30, hy - 92, 60, 44, 10); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 5; rr(x - 30, hy - 92, 60, 44, 10); ctx.stroke();
    ctx.fillStyle = '#dc2626'; ctx.font = '900 36px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('L', x, hy - 68);
    // arms gripping a steering wheel
    ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.moveTo(x - 78, y + 96); ctx.quadraticCurveTo(x - 40, y + 150, x - 34, y + 178); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 78, y + 96); ctx.quadraticCurveTo(x + 42, y + 150, x + 36, y + 178); ctx.stroke();
    ctx.strokeStyle = '#292524'; ctx.lineWidth = 15;
    ctx.beginPath(); ctx.ellipse(x, y + 196, 66, 52, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(x - 62, y + 196); ctx.lineTo(x + 62, y + 196); ctx.stroke();
    circ(x, y + 196, 15, '#dc2626');
    circ(x - 36, y + 180, 17, '#4ade80'); circ(x + 38, y + 180, 17, '#4ade80');
    // feet
    ell(x - 52, 946, 36, 16, '#16a34a'); ell(x + 54, 946, 36, 16, '#16a34a');
    ctx.fillStyle = 'rgba(69,26,3,0.9)'; ctx.font = '900 25px system-ui, sans-serif';
    ctx.fillText('TILLY · STUDENT', x, 992);
  }

  function drawFox(t) {
    var x = 868, y = 684 + Math.sin(t / 560 + 2) * 4;
    shadow(x, 952, 112);
    // tail
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 44; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 70, y + 210);
    ctx.quadraticCurveTo(x + 168, y + 170 + Math.sin(t / 700) * 16, x + 150, y + 60); ctx.stroke();
    circ(x + 150, y + 56 + Math.sin(t / 700) * 16, 30, '#fff7ed');
    // body: examiner vest
    ell(x, y + 138, 92, 112, '#f97316');
    rr(x - 78, y + 62, 156, 168, 42); ctx.fillStyle = '#1e3a8a'; ctx.fill();
    rr(x - 78, y + 118, 156, 26, 8); ctx.fillStyle = '#facc15'; ctx.fill(); // hi-vis stripe
    tri(x - 34, y + 62, x + 34, y + 62, x, y + 150, '#fff7ed'); // shirt V
    circ(x + 48, y + 92, 15, '#facc15'); // badge
    ctx.fillStyle = '#92400e'; ctx.font = '900 17px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', x + 48, y + 93);
    // head
    var hy = y - 34;
    tri(x - 78, hy - 38, x - 96, hy - 132, x - 22, hy - 78, '#ea580c'); // ears
    tri(x + 78, hy - 38, x + 96, hy - 132, x + 22, hy - 78, '#ea580c');
    tri(x - 72, hy - 56, x - 84, hy - 112, x - 38, hy - 74, '#7c2d12');
    tri(x + 72, hy - 56, x + 84, hy - 112, x + 38, hy - 74, '#7c2d12');
    ell(x, hy, 88, 78, '#fb923c');
    ell(x - 52, hy + 34, 40, 34, '#ffedd5'); ell(x + 52, hy + 34, 40, 34, '#ffedd5');
    ell(x, hy + 40, 42, 34, '#fff7ed'); // muzzle
    ell(x, hy + 22, 15, 11, '#1c1917'); // nose
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x + 8, hy + 44, 22, Math.PI * 0.15, Math.PI * 0.75); ctx.stroke(); // smirk
    // sunglasses
    rr(x - 76, hy - 40, 64, 40, 14); ctx.fillStyle = '#111827'; ctx.fill();
    rr(x + 12, hy - 40, 64, 40, 14); ctx.fill();
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(x - 12, hy - 26); ctx.lineTo(x + 12, hy - 26); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x - 62, hy - 32); ctx.lineTo(x - 38, hy - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 26, hy - 32); ctx.lineTo(x + 50, hy - 8); ctx.stroke();
    // arm + clipboard
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.moveTo(x - 74, y + 96); ctx.quadraticCurveTo(x - 118, y + 150, x - 104, y + 196); ctx.stroke();
    ctx.save(); ctx.translate(x - 104, y + 216); ctx.rotate(-0.1);
    rr(-52, -66, 104, 132, 10); ctx.fillStyle = '#92400e'; ctx.fill();
    rr(-42, -52, 84, 108, 6); ctx.fillStyle = '#fffbeb'; ctx.fill();
    ctx.strokeStyle = '#a8a29e'; ctx.lineWidth = 4;
    [-28, -6, 16, 38].forEach(function (ly) {
      ctx.beginPath(); ctx.moveTo(-30, ly); ctx.lineTo(30, ly); ctx.stroke();
    });
    ctx.fillStyle = '#dc2626'; ctx.font = '900 30px system-ui, sans-serif'; ctx.fillText('✗', 18, -34);
    ctx.fillStyle = '#16a34a'; ctx.fillText('✓', 18, 12);
    rr(-24, -76, 48, 22, 8); ctx.fillStyle = '#78716c'; ctx.fill();
    ctx.restore();
    circ(x - 104, y + 196, 17, '#fb923c');
    // other paw thumbs-up / down by mood
    ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 26;
    var pawY = state.mood === 'pleased' ? y + 108 : y + 168;
    ctx.beginPath(); ctx.moveTo(x + 74, y + 96); ctx.quadraticCurveTo(x + 122, y + 120, x + 118, pawY); ctx.stroke();
    circ(x + 118, pawY, 19, '#fb923c');
    ctx.fillStyle = '#fff7ed'; ctx.font = '34px system-ui, sans-serif';
    ctx.fillText(state.mood === 'pleased' ? '👍' : '👎', x + 118, pawY - 4);
    ell(x - 48, 946, 34, 15, '#7c2d12'); ell(x + 50, 946, 34, 15, '#7c2d12');
    ctx.fillStyle = 'rgba(69,26,3,0.9)'; ctx.font = '900 25px system-ui, sans-serif';
    ctx.fillText('FELIX · EXAMINER', x, 992);
  }

  function drawMya(t) {
    var x = W / 2, bob = Math.sin(t / 520) * 5;
    var speaking = now() < state.speakingUntil;
    // tail swaying behind desk
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 34; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 150, 800);
    ctx.quadraticCurveTo(x + 268, 760 + Math.sin(t / 640) * 22, x + 252, 620 + Math.sin(t / 640 + 1) * 18); ctx.stroke();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 34;
    ctx.beginPath(); ctx.moveTo(x + 262, 700 + Math.sin(t / 640 + 0.6) * 20);
    ctx.lineTo(x + 256, 664 + Math.sin(t / 640 + 0.9) * 18); ctx.stroke();
    circ(x + 252, 616 + Math.sin(t / 640 + 1) * 18, 21, '#fff7ed');
    // body: instructor blazer
    ell(x, 770 + bob, 168, 150, '#1e3a8a');
    tri(x - 74, 664 + bob, x + 74, 664 + bob, x, 836 + bob, '#f8fafc'); // shirt
    tri(x - 20, 676 + bob, x + 20, 676 + bob, x + 12, 800 + bob, '#dc2626'); // tie
    tri(x - 20, 676 + bob, x + 20, 676 + bob, x, 712 + bob, '#b91c1c');
    rr(x - 168, 700 + bob, 56, 120, 24); ctx.fillStyle = '#172554'; ctx.fill(); // lapels
    rr(x + 112, 700 + bob, 56, 120, 24); ctx.fill();
    circ(x - 96, 742 + bob, 17, '#facc15'); // badge
    ctx.fillStyle = '#92400e'; ctx.font = '900 19px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🐾', x - 96, 743 + bob);
    // left arm resting, right paw raised with stamp during card phase
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 46;
    ctx.beginPath(); ctx.moveTo(x - 150, 730 + bob);
    ctx.quadraticCurveTo(x - 226, 800, x - 196, 856); ctx.stroke();
    circ(x - 196, 860, 27, '#fbbf24');
    var raise = state.phase === 'card' ? 1 : (speaking ? 0.45 + Math.sin(t / 180) * 0.12 : 0.12);
    var pawX = x + 196 + raise * 30, pawY = 856 - raise * 196;
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 46;
    ctx.beginPath(); ctx.moveTo(x + 150, 730 + bob);
    ctx.quadraticCurveTo(x + 238, 790 - raise * 90, pawX, pawY); ctx.stroke();
    circ(pawX, pawY, 28, '#fbbf24');
    // rubber stamp in paw
    ctx.save(); ctx.translate(pawX, pawY - 16); ctx.rotate(-0.22 + raise * 0.1);
    rr(-13, -58, 26, 40, 10); ctx.fillStyle = '#92400e'; ctx.fill();
    circ(0, -62, 19, '#b45309');
    rr(-46, -20, 92, 30, 8); ctx.fillStyle = '#dc2626'; ctx.fill();
    rr(-46, 6, 92, 12, 5); ctx.fillStyle = '#7f1d1d'; ctx.fill();
    ctx.restore();
    // head
    var hy = 512 + bob;
    tri(x - 128, hy - 96, x - 152, hy - 218, x - 44, hy - 142, '#f59e0b'); // ears
    tri(x + 128, hy - 96, x + 152, hy - 218, x + 44, hy - 142, '#f59e0b');
    tri(x - 118, hy - 112, x - 134, hy - 192, x - 62, hy - 140, '#fda4af');
    tri(x + 118, hy - 112, x + 134, hy - 192, x + 62, hy - 140, '#fda4af');
    ell(x, hy, 158, 140, '#fbbf24');
    ell(x - 118, hy + 52, 52, 44, '#fde68a'); ell(x + 118, hy + 52, 52, 44, '#fde68a'); // cheek fluff
    ell(x, hy + 66, 84, 58, '#fff7ed'); // muzzle
    // forehead stripes
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    [-46, 0, 46].forEach(function (dx) {
      ctx.beginPath(); ctx.moveTo(x + dx, hy - 128); ctx.lineTo(x + dx * 0.8, hy - 92); ctx.stroke();
    });
    // instructor cap
    ell(x, hy - 118, 138, 52, '#1e3a8a');
    rr(x - 104, hy - 196, 208, 86, 34); ctx.fillStyle = '#1d4ed8'; ctx.fill();
    ell(x, hy - 104, 168, 30, '#172554'); // brim
    circ(x, hy - 152, 27, '#facc15');
    ctx.fillStyle = '#92400e'; ctx.font = '900 26px system-ui, sans-serif'; ctx.fillText('🚦', x, hy - 150);
    // eyes by mood (+ blink)
    var blink = (t % 3400) > 3260;
    var eyeY = hy - 18;
    if (blink || (state.mood === 'pleased' && state.phase === 'card')) {
      ctx.strokeStyle = '#451a03'; ctx.lineWidth = 8;
      [-58, 58].forEach(function (dx) {
        ctx.beginPath(); ctx.arc(x + dx, eyeY + 4, 24, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      });
    } else if (state.mood === 'horrified') {
      [-58, 58].forEach(function (dx) {
        circ(x + dx, eyeY, 30, '#fff');
        ctx.strokeStyle = '#451a03'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(x + dx, eyeY, 15, t / 160, t / 160 + Math.PI * 1.6); ctx.stroke();
        circ(x + dx, eyeY, 5, '#451a03');
      });
    } else {
      var wide = state.mood === 'shocked' ? 30 : 25;
      [-58, 58].forEach(function (dx) {
        circ(x + dx, eyeY, wide, '#fff');
        circ(x + dx, eyeY + 2, wide * 0.55, '#16a34a');
        circ(x + dx, eyeY + 2, wide * 0.3, '#1c1917');
        circ(x + dx - 6, eyeY - 7, 6, '#fff');
      });
    }
    // brows
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 8;
    var browTilt = state.mood === 'pleased' ? 4 : -12;
    ctx.beginPath(); ctx.moveTo(x - 88, eyeY - 44 + browTilt); ctx.lineTo(x - 30, eyeY - 52 - browTilt); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 88, eyeY - 44 + browTilt); ctx.lineTo(x + 30, eyeY - 52 - browTilt); ctx.stroke();
    // glasses
    ctx.strokeStyle = 'rgba(69,26,3,0.85)'; ctx.lineWidth = 6;
    [-58, 58].forEach(function (dx) {
      ctx.beginPath(); ctx.ellipse(x + dx, eyeY, 42, 38, 0, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.beginPath(); ctx.moveTo(x - 16, eyeY - 6); ctx.lineTo(x + 16, eyeY - 6); ctx.stroke();
    // nose + mouth (animates while speaking)
    tri(x - 15, hy + 44, x + 15, hy + 44, x, hy + 62, '#f472b6');
    ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 6;
    if (speaking) {
      var open = 12 + Math.abs(Math.sin(t / 95)) * 20;
      ell(x, hy + 84, 26, open, '#7f1d1d');
      ell(x, hy + 84 + open * 0.35, 16, open * 0.42, '#fda4af');
    } else if (state.mood === 'horrified') {
      ell(x, hy + 88, 20, 26, '#7f1d1d');
    } else if (state.mood === 'shocked') {
      circ(x, hy + 86, 15, '#7f1d1d');
    } else {
      ctx.beginPath(); ctx.arc(x, hy + 68, 30, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
      tri(x + 14, hy + 88, x + 28, hy + 88, x + 21, hy + 104, '#fff'); // fang
    }
    circ(x - 104, hy + 44, 17, 'rgba(244,114,182,0.5)');
    circ(x + 104, hy + 44, 17, 'rgba(244,114,182,0.5)');
    // whiskers
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 4;
    [-1, 1].forEach(function (s) {
      [-12, 4, 20].forEach(function (dy) {
        ctx.beginPath(); ctx.moveTo(x + s * 78, hy + 58 + dy);
        ctx.lineTo(x + s * 172, hy + 46 + dy * 1.7); ctx.stroke();
      });
    });
  }

  function drawDesk(t) {
    var x = W / 2;
    shadow(x, 962, 330);
    // desk body
    rr(x - 322, 838, 644, 124, 16); ctx.fillStyle = '#92400e'; ctx.fill();
    rr(x - 322, 838, 644, 30, 14); ctx.fillStyle = '#b45309'; ctx.fill();
    ctx.strokeStyle = 'rgba(69,26,3,0.55)'; ctx.lineWidth = 5;
    [-160, 0, 160].forEach(function (dx) {
      rr(x + dx - 66, 882, 132, 62, 10); ctx.stroke();
      circ(x + dx, 913, 8, '#facc15');
    });
    // nameplate
    rr(x - 236, 792, 472, 52, 12); ctx.fillStyle = '#451a03'; ctx.fill();
    rr(x - 226, 800, 452, 36, 9); ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.fillStyle = '#451a03'; ctx.font = '900 27px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(theme().plate, x, 819);
    // books stack (left)
    var bookCols = ['#dc2626', '#2563eb', '#16a34a'];
    bookCols.forEach(function (c, i) {
      rr(x - 336 + i * 7, 806 - i * 30, 118 - i * 12, 28, 6); ctx.fillStyle = c; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(x - 326 + i * 7, 816 - i * 30, 66 - i * 8, 7);
    });
    ctx.fillStyle = '#451a03'; ctx.font = '900 19px system-ui, sans-serif';
    ctx.fillText('RULES', x - 282, 750);
    // papers + pen (right)
    ctx.save(); ctx.translate(x + 292, 812); ctx.rotate(0.06);
    rr(-58, -34, 116, 68, 6); ctx.fillStyle = '#fffbeb'; ctx.fill();
    ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 4;
    [-16, 0, 16].forEach(function (ly) {
      ctx.beginPath(); ctx.moveTo(-42, ly); ctx.lineTo(42, ly); ctx.stroke();
    });
    ctx.restore();
    // big red stamp button on desk (pulses during card phase)
    var pulse = state.phase === 'card' ? 1 + Math.sin(t / 140) * 0.09 : 1;
    ell(x + 150, 842, 52 * pulse, 17 * pulse, '#7f1d1d');
    ell(x + 150, 832, 48 * pulse, 20 * pulse, '#dc2626');
    ell(x + 134, 824, 17 * pulse, 8 * pulse, 'rgba(255,255,255,0.55)');
    // mirror on a stand (left of desk)
    ctx.strokeStyle = '#78716c'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(84, 846); ctx.lineTo(84, 756); ctx.stroke();
    rr(36, 668, 96, 92, 16); ctx.fillStyle = '#292524'; ctx.fill();
    rr(46, 678, 76, 72, 12); ctx.fillStyle = '#bae6fd'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(58, 738); ctx.lineTo(92, 690); ctx.stroke();
    ctx.fillStyle = '#451a03'; ctx.font = '900 17px system-ui, sans-serif';
    ctx.fillText('MIRROR!', 84, 780);
    // traffic light prop (right)
    rr(940, 648, 62, 156, 16); ctx.fillStyle = '#1c1917'; ctx.fill();
    var lit = Math.floor(t / 1400) % 3;
    ['#ef4444', '#facc15', '#22c55e'].forEach(function (c, i) {
      if (i === lit) circ(971, 684 + i * 48, 27, 'rgba(255,255,255,0.22)');
      circ(971, 684 + i * 48, 19, i === lit ? c : 'rgba(255,255,255,0.16)');
    });
    ctx.strokeStyle = '#44403c'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(971, 804); ctx.lineTo(971, 880); ctx.stroke();
  }

  function drawParticles(t) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    particles.forEach(function (p) {
      var y = (p.y + t * 0.02 * p.v) % (H + 60) - 30;
      var x = p.x + Math.sin(t / 900 + p.ph) * 26;
      ctx.globalAlpha = 0.5;
      ctx.font = p.s + 'px system-ui, sans-serif';
      ctx.fillText(theme().particle, x, y);
    });
    ctx.globalAlpha = 1;
  }

  function render(t) {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (t < shakeUntil) {
      var shP = Math.min(1, (shakeUntil - t) / 480);
      ctx.translate((Math.random() - 0.5) * 2 * shakeAmp * shP,
        (Math.random() - 0.5) * 2 * shakeAmp * 0.6 * shP);
    } else shakeAmp = 0;
    drawBackdrop(t);
    drawTurtle(t);
    drawFox(t);
    drawMya(t);
    drawDesk(t);
    drawParticles(t);
    if (themeFade > 0.01) { // crossfade wash on location change
      ctx.fillStyle = 'rgba(255,251,235,' + (themeFade * 0.85) + ')';
      ctx.fillRect(0, 0, W, H);
      themeFade *= 0.92;
    }
    canvasFloats = canvasFloats.filter(function (f) { return t - f.born < f.life; });
    canvasFloats.forEach(function (f) {
      var age = (t - f.born) / 1000;
      var fy = f.y + f.vy * age + 130 * age * age;
      var pop = age < 0.14 ? 0.5 + (age / 0.14) * 0.65 : 1.15 - Math.min(0.15, (age - 0.14) * 0.24);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(age / (f.life / 1000), 2));
      ctx.translate(f.x, fy); ctx.scale(pop, pop);
      ctx.font = '900 ' + f.size + 'px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(30,10,40,.92)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    ctx.restore();
    requestAnimationFrame(render);
  }

  // ------------------------------------------------------------ attract + loop
  var ghost = { idx: 0, chars: 0, holdUntil: 0 };
  function attractTick() {
    var el = $('ds-attract');
    if (!state.attract) return;
    el.classList.remove('hidden');
    $('ds-attract-cta').textContent = ATTRACT_CTAS[state.attractIdx % ATTRACT_CTAS.length];
    var text = EXAMPLES[ghost.idx % EXAMPLES.length];
    if (now() < ghost.holdUntil) return;
    ghost.chars++;
    $('ds-attract-example').textContent = 'Try: ' + text.slice(0, ghost.chars) + '▌';
    if (ghost.chars >= text.length) {
      ghost.holdUntil = now() + 2400;
      ghost.chars = 0;
      ghost.idx++;
      state.attractIdx++;
    }
  }
  var bannerFlip = false;
  setInterval(function () {
    maybeStartVerdict(false);
    if (now() - state.themeChangedAt >= SETTINGS.themeEveryMs && state.phase === 'idle') {
      rotateTheme('time');
    }
    if (!state.attract && now() - state.lastEventAt >= SETTINGS.attractMs && state.phase === 'idle') {
      state.attract = true;
      ghost.chars = 0; ghost.holdUntil = 0;
    }
    attractTick();
    if (state.phase === 'idle' && !state.queue.length) {
      bannerFlip = !bannerFlip;
      banner(bannerFlip ? '🚗 NEXT DRIVER, PLEASE…' : theme().flavour, false);
    }
  }, 500);

  // ------------------------------------------------------------ controls
  $('ds-btn-next').addEventListener('click', function () {
    touch();
    if (!maybeStartVerdict(true)) toast(state.queue.length ? '⚖️ Mya is mid-verdict!' : '🚗 No drivers waiting — comment a confession!');
  });
  $('ds-btn-theme').addEventListener('click', function () { touch(); rotateTheme('manual'); });
  $('ds-btn-sound').addEventListener('click', function () {
    var m = !TikLive.audio.isMuted();
    TikLive.audio.setMuted(m);
    this.textContent = m ? '🔇 Sound off' : '🔊 Sound on';
    if (!m) sfx('ding');
  });
  $('ds-btn-voice').addEventListener('click', function () {
    state.voiceOn = !state.voiceOn;
    this.textContent = state.voiceOn ? '🗣 Voice on' : '🗣 Voice off';
    if (state.voiceOn) speak('Mya the driving instructor, at your service. Comment your driving confession!');
    else if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  });
  $('ds-btn-session').addEventListener('click', function () { $('ds-session').style.display = 'none'; });
  $('ds-btn-reset').addEventListener('click', function () { resetGame(); });

  function resetGame() {
    var voiceOn = state.voiceOn;
    state = freshState();
    state.voiceOn = voiceOn;
    store.clear();
    clearTimeout(phaseTimer);
    $('ds-card-wrap').classList.add('hidden');
    $('ds-bubble').classList.add('hidden');
    $('ds-attract').classList.add('hidden');
    renderTheme(); renderPoster(false); renderQueue(); renderSession();
    banner('🚗 NEXT DRIVER, PLEASE…', false);
    toast('↺ Fresh licence book opened!');
  }

  // ------------------------------------------------------------ register + demo
  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: resetGame,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        verdicts: state.verdicts, counts: state.counts,
        queueLength: state.queue.length,
        queue: state.queue.map(function (e) { return e.viewer.name; }),
        currentDriver: state.current ? state.current.viewer.name : null,
        lastVerdict: state.lastVerdict,
        likes: state.likes, likeMilestones: state.likeMilestones,
        shares: state.shares, follows: state.follows,
        theme: theme().name, themeIndex: state.themeIndex,
        topDonator: state.topDonator, attract: state.attract
      };
    }
  });
  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava' }, text: 'I always wear my seatbelt, check my mirrors and drive the speed limit safely' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam' }, text: 'I crashed sideways through a school zone at 200 mph while smoking' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya' }, text: 'you are the best instructor ever, love the show' }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Noah' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Noah' }, text: 'I texting and honk at every red light' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ruby' }, coins: 1 }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy' }, count: 1000 }, delayMs: 800 }
  ];

  // ------------------------------------------------------------ init
  if (TikLive.audio.isMuted()) $('ds-btn-sound').textContent = '🔇 Sound off';
  renderTheme();
  renderPoster(false);
  renderQueue();
  renderSession();
  banner('🚗 NEXT DRIVER, PLEASE…', false);
  requestAnimationFrame(render);
})();
