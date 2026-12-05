/* Crowd Race — viewers comment to join as runners on a vertical
   stadium track; gifts give boosts, jetpacks, karts and rockets.
   First three across the line take the podium. Bot runners fill
   the grid so a race always runs, even in an empty room. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '102-crowd-race',
    // Race structure (suggested defaults — not stated on the page).
    raceDistanceM: 100,           // metres to the finish banner
    baseSpeed: 14.2,              // TEST-SCALED m/s (real: ~1.2 for a
                                  // 60–120 s race over 100 m)
    skillSpread: 0.08,            // per-runner pace variance ±8% (seeded)
    maxRunners: 20,               // prompt suggested up to 20 visible
    botFill: 12,                  // bots pre-fill this many lanes;
                                  // viewers take over bot lanes
    joinWindowMs: 2400,           // TEST-SHORTENED (real: 30000 "type RUN")
    countdownMs: 1200,            // TEST-SHORTENED (real: 3000, 3-2-1-GO)
    ceremonyMs: 4200,             // TEST-SHORTENED (real: 15000 results)
    raceTimerMs: 16000,           // TEST-SHORTENED (real: 120000 = 2 min;
                                  // on expiry furthest runners podium)
    autoStart: true,              // unattended fallback: join window ->
                                  // countdown -> race -> results loops.
                                  // false = wait for streamer start.
    joinWord: '',                 // '' = any comment joins; set e.g.
                                  // 'run' to require that word
    podiumPlaces: 3,              // race ends when this many finish
    deadHeatMs: 100,              // finishes inside this window share
                                  // the place (shown as a dead heat)
    // Gift -> boost mapping (suggested defaults, not on the page).
    boostMult: 1.30,              // small gift: +30% speed burst
    jetpackMult: 1.45,            // medium gift: fly over the pack
    kartMult: 1.60,               // medium gift: +60% in a kart
    mediumGiftMode: 'alternate',  // prompt says "jetpack or kart":
                                  // default alternates per medium gift;
                                  // flip to 'jetpack' or 'kart' to fix it
    rocketMult: 2.00,             // large gift: +100% + trail
    boostMs: 2400,                // TEST-SHORTENED (real: 3000 small,
                                  // 5000 medium/large)
    maxActiveBoosts: 3,           // extras queue FIFO, never dropped
    giftGapMs: 200,               // gift bursts queued one per 200 ms
    // Likes / share / follow (suggested defaults).
    likesPerBoost: 50,            // 50 likes = +10% speed, batched
    likeBoostMult: 1.10,
    likeRatePerSec: 10,           // max likes counted per viewer per
                                  // second; excess trickles in, so a
                                  // like bot cannot teleport a runner
    followHeadStartM: 5,          // follow = join 5 m ahead
    rngSeed: 102,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var BOT_NAMES = ['Bot Dash', 'Bot Bolt', 'Bot Flo', 'Bot Jesse',
    'Bot Allyson', 'Bot Carl', 'Bot Shelly', 'Bot Noah', 'Bot Gail',
    'Bot Usain', 'Bot Marion', 'Bot Ato', 'Bot Yohan', 'Bot Tyson',
    'Bot Elaine', 'Bot Justin', 'Bot Shauna', 'Bot Andre',
    'Bot Veronica', 'Bot Donovan'];
  var KIT_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b',
    '#a855f7', '#ec4899', '#06b6d4', '#f97316', '#84cc16', '#eab308',
    '#6366f1', '#14b8a6', '#f43f5e', '#0ea5e9', '#65a30d', '#d946ef',
    '#0891b2', '#ea580c', '#4f46e5', '#059669'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'join',              // join -> countdown -> race -> ceremony
      raceNumber: 1,
      runners: [],
      queue: [],
      pendingByName: {},
      headStartByName: {},
      likeBank: {},               // raw likes waiting to be counted
      likeProgress: {},           // counted likes toward next boost
      sponsors: {},
      wins: {},
      viewers: {},
      giftQueue: [],
      lastGiftAt: 0,
      mediumFlip: false,
      finishers: [],              // {name, place, atMs, deadHeat}
      phaseEndsAt: 0,
      raceStartedAt: 0,
      raceEndsAt: 0,
      paused: false,
      winner: null,
      lastOrderKey: '',
      lastEvent: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      racesRun: 0,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var sponsorsBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var winsBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var distBar = TikLive.progressBar('📏 LEADER DISTANCE');
  var boostBar = TikLive.progressBar('🚀 LEADER BOOST');
  var $ = function (id) { return document.getElementById(id); };
  $('cr-feed').appendChild(feed.root);
  $('cr-sponsors').appendChild(sponsorsBoard.root);
  $('cr-wins').appendChild(winsBoard.root);
  $('cr-fuel-bar').appendChild(distBar.root);
  $('cr-boost-bar').appendChild(boostBar.root);
  var canvas = $('cr-canvas');
  var ctx = canvas.getContext('2d');
  var imgCache = {};

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('cr-moment').textContent = t; }
  function setStatus(t) { $('cr-status').textContent = t; }
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function burst(emoji) {
    var fx = $('cr-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'cr-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function runnerOf(name) {
    for (var i = 0; i < state.runners.length; i++) {
      if (state.runners[i].name === name && !state.runners[i].isBot) {
        return state.runners[i];
      }
    }
    return null;
  }
  function order() {
    return state.runners.slice().sort(function (a, b) {
      if (a.finishPlace && b.finishPlace) return a.finishPlace - b.finishPlace;
      if (a.finishPlace) return -1;
      if (b.finishPlace) return 1;
      return b.dist - a.dist;
    });
  }
  function boostMult(runner, t) {
    var m = 1;
    runner.boosts.forEach(function (b) { if (t < b.until) m *= b.mult; });
    return Math.min(3, m);
  }
  function activeKind(runner, t) {
    var kinds = ['rocket', 'kart', 'jetpack', 'boost', 'likes'];
    for (var i = 0; i < kinds.length; i++) {
      if (runner.boosts.some(function (b) {
        return t < b.until && b.kind === kinds[i];
      })) return kinds[i];
    }
    return null;
  }

  // ------------------------------------------------------------ race flow
  function makeRunner(name, isBot, slot) {
    return {
      name: name, isBot: !!isBot, slot: slot,
      color: KIT_COLORS[slot % KIT_COLORS.length],
      dist: 0,
      skill: 1 + (rng() * 2 - 1) * SETTINGS.skillSpread,
      boosts: [], pendingBoosts: [],
      finishPlace: 0, finishAtMs: 0, deadHeat: false,
      stride: rng() * Math.PI * 2
    };
  }
  function setupJoinWindow() {
    state.phase = 'join';
    state.winner = null;
    state.finishers = [];
    state.sponsors = {};
    state.lastOrderKey = '';
    var entrants = state.queue.splice(0, SETTINGS.maxRunners);
    Object.keys(state.pendingByName).forEach(function (n) {
      if (entrants.indexOf(n) === -1 && entrants.length < SETTINGS.maxRunners) {
        entrants.push(n);
      }
    });
    state.runners = [];
    var total = Math.min(SETTINGS.maxRunners,
      Math.max(SETTINGS.botFill, entrants.length));
    for (var s = 0; s < total; s++) {
      if (s < entrants.length) {
        var r = makeRunner(entrants[s], false, s);
        r.pendingBoosts = state.pendingByName[entrants[s]] || [];
        delete state.pendingByName[entrants[s]];
        if (state.headStartByName[entrants[s]]) {
          r.dist = SETTINGS.followHeadStartM;
          delete state.headStartByName[entrants[s]];
        }
        state.runners.push(r);
      } else {
        state.runners.push(makeRunner(BOT_NAMES[s % BOT_NAMES.length], true, s));
      }
    }
    state.phaseEndsAt = SETTINGS.autoStart ? now() + SETTINGS.joinWindowMs : Infinity;
    $('cr-ceremony').classList.add('hidden');
    $('cr-countdown').classList.add('hidden');
    feed.push({ viewer: null, text: '🏃 Race #' + state.raceNumber +
      ' join window open — comment to take a lane!' });
    setStatus('🏃 Join window open! Comment to join as a runner — ' +
      SETTINGS.raceDistanceM + ' m to the banner!');
    setMoment('💬 Comment = your runner on the track. Gifts make you fly!');
    renderAll();
  }
  function startCountdown() {
    if (state.phase !== 'join') return;
    state.phase = 'countdown';
    state.phaseEndsAt = now() + SETTINGS.countdownMs;
    $('cr-countdown').classList.remove('hidden');
    setStatus('🔫 On your marks… set…');
    TikLive.audio.beep(440, 160);
    renderAll();
  }
  function goRace() {
    if (state.phase !== 'countdown' && state.phase !== 'join') return;
    state.phase = 'race';
    state.raceStartedAt = now();
    state.raceEndsAt = now() + SETTINGS.raceTimerMs;
    var cd = $('cr-countdown');
    cd.textContent = 'GO!';
    setTimeout(function () { cd.classList.add('hidden'); }, 650);
    setStatus('🟢 GO! ' + SETTINGS.raceDistanceM +
      ' m — first ' + SETTINGS.podiumPlaces + ' take the podium!');
    setMoment('🏁 They\'re off! Small = boost · medium = jetpack/kart · large = rocket!');
    TikLive.audio.fanfare();
    burst('🟢');
    renderAll();
  }
  function recordFinish(runner, t) {
    var atMs = t - state.raceStartedAt;
    var earlier = state.finishers.filter(function (f) {
      return f.atMs < atMs - SETTINGS.deadHeatMs;
    }).length;
    var tied = state.finishers.some(function (f) {
      return Math.abs(f.atMs - atMs) <= SETTINGS.deadHeatMs;
    });
    runner.finishPlace = earlier + 1;
    runner.finishAtMs = atMs;
    runner.deadHeat = tied;
    if (tied) {
      state.finishers.forEach(function (f) {
        if (Math.abs(f.atMs - atMs) <= SETTINGS.deadHeatMs) f.deadHeat = true;
      });
    }
    state.finishers.push({ name: runner.name, place: runner.finishPlace,
      atMs: atMs, deadHeat: tied });
    feed.push({ viewer: state.viewers[runner.name] || null,
      text: '🏁 ' + runner.name + ' finishes P' + runner.finishPlace +
        (tied ? ' — DEAD HEAT!' : '') + ' (' + (atMs / 1000).toFixed(1) + 's)' });
    setMoment('🏁 ' + runner.name + ' P' + runner.finishPlace +
      (tied ? ' — dead heat!' : '!'));
    TikLive.audio.fanfare();
    burst('🏁');
  }
  function finishRace(reason) {
    if (state.phase !== 'race') return;
    var ord = order();
    var winner = ord[0];
    state.phase = 'ceremony';
    state.winner = winner.name;
    state.racesRun++;
    if (!winner.isBot) state.wins[winner.name] = (state.wins[winner.name] || 0) + 1;
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    var sponsors = Object.keys(state.sponsors).sort(function (a, b) {
      return state.sponsors[b] - state.sponsors[a];
    });
    var dnf = ord.slice(SETTINGS.podiumPlaces, SETTINGS.podiumPlaces + 3)
      .map(function (r) { return r.name; });
    $('cr-ceremony-title').textContent = '🏆 ' + winner.name + ' WINS!';
    $('cr-ceremony-face').innerHTML = state.viewers[winner.name]
      ? TikLive.avatarHTML(state.viewers[winner.name], 190) : '';
    $('cr-ceremony-sub').textContent =
      (reason === 'timer'
        ? '⏱️ Race timer expired — furthest runners take the podium. '
        : '🏁 Podium decided over ' + SETTINGS.raceDistanceM + ' m! ') +
      (state.finishers.some(function (f) { return f.deadHeat; })
        ? '📸 A dead heat shared a place! ' : '') +
      (sponsors.length ? 'Top sponsor: ' + sponsors[0] + ' (' +
        state.sponsors[sponsors[0]] + ' coins). ' : '') +
      (dnf.length ? 'Still on the results board: ' + dnf.join(', ') +
        ' — rejoin next race! ' : '') +
      'Race #' + (state.raceNumber + 1) + ' join window opens' +
      (state.queue.length ? ' — ' + state.queue.length + ' queued runner(s) in first!' : '!');
    var medals = ['🥇', '🥈', '🥉'];
    $('cr-ceremony-stand').innerHTML = ord.slice(0, 3).map(function (r, i) {
      var place = r.finishPlace || (i + 1);
      return '<div class="cr-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="cr-stand-medal">' + (medals[place - 1] || '🏅') + '</span>' +
        (state.viewers[r.name] ? TikLive.avatarHTML(state.viewers[r.name], 60) : '') +
        '<span class="cr-stand-name">' + TikLive.escapeHtml(r.name) + '</span>' +
        '<span class="cr-stand-val">P' + place +
        (r.deadHeat ? ' (dead heat)' : '') + ' · ' +
        (r.finishAtMs ? (r.finishAtMs / 1000).toFixed(1) + 's'
          : Math.floor(r.dist) + ' m') + '</span></div>';
    }).join('');
    $('cr-ceremony').classList.remove('hidden');
    $('cr-last').innerHTML = (state.viewers[winner.name]
      ? TikLive.avatarHTML(state.viewers[winner.name], 52) : '') +
      '<span>🏆 <b>' + TikLive.escapeHtml(winner.name) + '</b> wins race #' +
      state.raceNumber + '!</span>';
    setMoment('🏆 ' + winner.name + ' is crowned!');
    feed.push({ viewer: null, text: '🏆 ' + winner.name +
      ' crowned in race #' + state.raceNumber + '.' });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }

  // ------------------------------------------------------------ joining + boosts
  function claimRunner(viewer) {
    rememberViewer(viewer);
    var existing = runnerOf(viewer.name);
    if (existing) return existing;
    if (state.phase === 'ceremony') {
      if (state.queue.indexOf(viewer.name) === -1) state.queue.push(viewer.name);
      return null;
    }
    var bots = state.runners.filter(function (r) { return r.isBot && !r.finishPlace; });
    if (!bots.length) {
      if (state.runners.length < SETTINGS.maxRunners && state.phase !== 'race') {
        var fresh = makeRunner(viewer.name, false, state.runners.length);
        state.runners.push(fresh);
        return fresh;
      }
      if (state.queue.indexOf(viewer.name) === -1) state.queue.push(viewer.name);
      return null;
    }
    var target = state.phase === 'race'
      ? bots.sort(function (a, b) { return a.dist - b.dist; })[0]
      : bots[bots.length - 1];
    target.name = viewer.name;
    target.isBot = false;
    target.pendingBoosts = (state.pendingByName[viewer.name] || [])
      .concat(target.pendingBoosts);
    delete state.pendingByName[viewer.name];
    if (state.headStartByName[viewer.name] && state.phase !== 'race') {
      target.dist = Math.max(target.dist, SETTINGS.followHeadStartM);
      delete state.headStartByName[viewer.name];
    }
    var qi = state.queue.indexOf(viewer.name);
    if (qi !== -1) state.queue.splice(qi, 1);
    feed.push({ viewer: viewer, text: '🏃 joined the race in lane ' +
      (target.slot + 1) + '!' });
    setMoment('🏃 ' + viewer.name + ' is on the track!');
    TikLive.audio.pop();
    return target;
  }
  function queueBoost(name, kind) {
    var r = runnerOf(name);
    if (r) { r.pendingBoosts.push(kind); return; }
    if (!state.pendingByName[name]) state.pendingByName[name] = [];
    state.pendingByName[name].push(kind);
    if (state.queue.indexOf(name) === -1) state.queue.push(name);
  }
  function applyBoost(runner, kind, t) {
    var mult = kind === 'boost' ? SETTINGS.boostMult
      : kind === 'jetpack' ? SETTINGS.jetpackMult
      : kind === 'kart' ? SETTINGS.kartMult
      : kind === 'rocket' ? SETTINGS.rocketMult
      : SETTINGS.likeBoostMult;
    runner.boosts.push({ kind: kind, mult: mult, until: t + SETTINGS.boostMs });
    var label = { boost: '⚡ BOOST', jetpack: '🚀 JETPACK',
      kart: '🏎️ KART', rocket: '🚀 ROCKET', likes: '❤️ LIKE BOOST' }[kind];
    feed.push({ viewer: state.viewers[runner.name] || null,
      text: label + ' for ' + runner.name + ' (×' + mult.toFixed(2) + ')!' });
    if (kind === 'rocket') {
      setMoment('🚀 ' + runner.name + ' rockets up the track!');
      TikLive.audio.chaChing();
      burst('🚀');
    } else if (kind === 'jetpack') {
      setMoment('🚀 ' + runner.name + ' flies over the pack!');
      TikLive.audio.beep(880, 160);
    } else if (kind === 'kart') {
      setMoment('🏎️ ' + runner.name + ' hops in a kart!');
      TikLive.audio.beep(740, 160);
    } else {
      TikLive.audio.beep(660, 120);
    }
    state.lastEvent = { type: 'boost', kind: kind, name: runner.name };
  }
  function promoteBoosts(t) {
    state.runners.forEach(function (r) {
      r.boosts = r.boosts.filter(function (b) { return t < b.until; });
      while (r.pendingBoosts.length &&
             r.boosts.length < SETTINGS.maxActiveBoosts && !r.finishPlace) {
        applyBoost(r, r.pendingBoosts.shift(), t);
      }
    });
  }
  function mediumKind() {
    if (SETTINGS.mediumGiftMode === 'jetpack') return 'jetpack';
    if (SETTINGS.mediumGiftMode === 'kart') return 'kart';
    state.mediumFlip = !state.mediumFlip;
    return state.mediumFlip ? 'jetpack' : 'kart';
  }
  function processGiftQueue() {
    if (!state.giftQueue.length) return;
    var t = now();
    if (t - state.lastGiftAt < SETTINGS.giftGapMs) return;
    var ev = state.giftQueue.shift();
    state.lastGiftAt = t;
    var runner = claimRunner(ev.viewer);
    var kind = ev.tier === 'large' ? 'rocket'
      : ev.tier === 'medium' ? mediumKind() : 'boost';
    if (runner) runner.pendingBoosts.push(kind);
    else queueBoost(ev.viewer.name, kind);
    feed.push({ viewer: ev.viewer, text: '🎁 ' + ev.coins + ' coins → ' +
      kind.toUpperCase() + (runner ? '' : ' banked for next race') });
    TikLive.audio.chaChing();
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var ord = order();
    var leader = ord[0];
    $('cr-dist').textContent = leader
      ? Math.min(SETTINGS.raceDistanceM, Math.floor(leader.dist)) + ' / ' +
        SETTINGS.raceDistanceM + ' m' : '0 m';
    $('cr-leader').textContent = leader ? leader.name : '—';
    var secs = state.phase === 'race'
      ? Math.max(0, Math.floor((now() - state.raceStartedAt) / 1000)) : 0;
    $('cr-timer').textContent = Math.floor(secs / 60) + ':' +
      ('0' + (secs % 60)).slice(-2);
    var humans = state.runners.filter(function (r) { return !r.isBot; }).length;
    $('cr-grid-count').textContent = humans + ' + ' +
      (state.runners.length - humans) + ' bots';
    if (leader) {
      distBar.set(Math.min(SETTINGS.raceDistanceM, Math.floor(leader.dist)),
        SETTINGS.raceDistanceM);
      distBar.setLabel('📏 ' + leader.name + ' — ' +
        Math.max(0, SETTINGS.raceDistanceM - Math.floor(leader.dist)) +
        ' m to go');
      var t = now();
      var active = leader.boosts.filter(function (b) { return t < b.until; }).length;
      boostBar.set(active, SETTINGS.maxActiveBoosts);
      boostBar.setLabel('🚀 ' + leader.name + ' BOOST ×' +
        boostMult(leader, t).toFixed(2) +
        (leader.pendingBoosts.length
          ? ' (+' + leader.pendingBoosts.length + ' queued)' : ''));
    }
    var banner = $('cr-banner');
    banner.className = state.phase === 'race' ? 'race'
      : state.phase === 'ceremony' ? 'ceremony' : '';
    banner.textContent = state.paused ? '⏸️ PAUSED — streamer hold'
      : state.phase === 'join'
        ? '💬 COMMENT TO JOIN — race #' + state.raceNumber + '!'
      : state.phase === 'countdown' ? '🔫 ON YOUR MARKS…'
      : state.phase === 'race'
        ? '🏁 ' + (leader ? leader.name : '') + ' leads — ' +
          state.finishers.length + '/' + SETTINGS.podiumPlaces + ' finished!'
      : '🏆 ' + (state.winner || '') + ' WINS RACE #' + state.raceNumber + '!';
    var t2 = now();
    var icons = { rocket: ' 🚀', kart: ' 🏎️', jetpack: ' 🪽',
      boost: ' ⚡', likes: ' ❤️' };
    var html = '<div class="cr-tower-title">🏃 POSITIONS</div>';
    ord.slice(0, 10).forEach(function (r, i) {
      var kind = activeKind(r, t2);
      html += '<div class="cr-tower-row' + (i === 0 ? ' leader' : '') + '">' +
        '<span class="cr-tower-pos">P' + (i + 1) + '</span>' +
        TikLive.avatarHTML(state.viewers[r.name] ||
          { name: r.name, photoUrl: '' }, 34) +
        '<span class="cr-tower-name">' + TikLive.escapeHtml(r.name) +
        (kind ? icons[kind] : '') + '</span>' +
        '<span class="cr-tower-gap">' +
        (r.finishPlace ? '🏁 P' + r.finishPlace
          : Math.floor(r.dist) + 'm') + '</span></div>';
    });
    $('cr-tower').innerHTML = html;
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    sponsorsBoard.render(rows(state.sponsors));
    winsBoard.render(rows(state.wins));
  }
  function renderAll() { renderHud(); renderBoards(); draw(); }

  function draw() {
    var W = canvas.width, H = canvas.height;
    var trackL = 46, trackR = 700, finishY = 150, startY = 880;
    ctx.clearRect(0, 0, W, H);
    // Stadium sky + crowd stands.
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#0c4a6e');
    grad.addColorStop(0.35, '#7c2d12');
    grad.addColorStop(1, '#431407');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    for (var d = 0; d < 160; d++) {
      ctx.fillStyle = KIT_COLORS[d % KIT_COLORS.length];
      ctx.beginPath();
      ctx.arc(24 + (d % 40) * 26, 84 + Math.floor(d / 40) * 18, 5, 0, 7);
      ctx.fill();
    }
    // Track bed.
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.roundRect(trackL - 14, finishY - 46,
      trackR - trackL + 28, startY - finishY + 92, 26); ctx.fill();
    ctx.fillStyle = '#c2410c';
    ctx.beginPath(); ctx.roundRect(trackL, finishY - 32,
      trackR - trackL, startY - finishY + 64, 18); ctx.fill();
    var lanes = Math.max(1, Math.min(14, state.runners.length || 12));
    var laneW = (trackR - trackL) / lanes;
    // Lane lines + distance markers.
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 14]);
    for (var l = 1; l < lanes; l++) {
      ctx.beginPath();
      ctx.moveTo(trackL + l * laneW, finishY - 30);
      ctx.lineTo(trackL + l * laneW, startY + 30);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (var m = 0; m <= SETTINGS.raceDistanceM; m += 10) {
      var y = startY - (m / SETTINGS.raceDistanceM) * (startY - finishY);
      ctx.strokeStyle = 'rgba(255,255,255,.28)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(trackL, y); ctx.lineTo(trackR, y); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.fillText(m + 'm', trackL + 4, y - 5);
    }
    // Finish banner (chequered) + start line.
    for (var s = 0; s < 22; s++) {
      for (var r2 = 0; r2 < 2; r2++) {
        ctx.fillStyle = (s + r2) % 2 ? '#111827' : '#f8fafc';
        ctx.fillRect(trackL + s * (trackR - trackL) / 22,
          finishY - 30 + r2 * 15, (trackR - trackL) / 22, 15);
      }
    }
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏁 FINISH 🏁', (trackL + trackR) / 2, finishY - 48);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillRect(trackL, startY + 26, trackR - trackL, 8);
    // Runners, back of pack first.
    var t = now();
    order().slice().reverse().forEach(function (r) {
      var lane = r.slot % lanes;
      var wave = Math.floor(r.slot / lanes);
      var x = trackL + laneW * (lane + 0.5) + (wave ? 14 : 0);
      var frac = Math.max(0, Math.min(1, r.dist / SETTINGS.raceDistanceM));
      var y = startY - frac * (startY - finishY) + wave * 34;
      var kind = activeKind(r, t);
      var flying = kind === 'jetpack' || kind === 'rocket';
      var bob = state.phase === 'race' && !r.finishPlace
        ? Math.sin(t / 90 + r.stride) * 5 : 0;
      // Shadow + trail.
      ctx.beginPath();
      ctx.ellipse(x, y + 34, 24, 8, 0, 0, 7);
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.fill();
      if (kind === 'rocket' || kind === 'kart') {
        ctx.font = '40px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔥', x, y + 62);
      }
      if (kind === 'kart') {
        ctx.font = '52px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🏎️', x, y + 30);
      }
      // Body in kit colour.
      ctx.beginPath();
      ctx.arc(x, y + bob - (flying ? 16 : 0), 25, 0, 7);
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = r.isBot ? 'rgba(255,255,255,.5)' : '#fde68a';
      ctx.stroke();
      ctx.font = '34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(r.finishPlace ? '🙌' : '🏃', x, y + bob - (flying ? 16 : 0) + 12);
      if (kind === 'jetpack') {
        ctx.font = '36px system-ui, sans-serif';
        ctx.fillText('🚀', x + 30, y + bob + 6);
      }
      // Avatar head above.
      var viewer = state.viewers[r.name];
      var hy = y + bob - (flying ? 16 : 0) - 44;
      ctx.beginPath(); ctx.arc(x, hy, 17, 0, 7);
      ctx.fillStyle = '#f8fafc'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = r.color; ctx.stroke();
      var drewPhoto = false;
      if (viewer && viewer.photoUrl) {
        var img = imgCache[viewer.photoUrl];
        if (!img) {
          img = new Image();
          img.src = viewer.photoUrl;
          img.onerror = function () { imgCache[viewer.photoUrl] = null; };
          imgCache[viewer.photoUrl] = img;
        }
        if (img && img.complete && img.naturalWidth) {
          ctx.save();
          ctx.beginPath(); ctx.arc(x, hy, 15, 0, 7); ctx.clip();
          ctx.drawImage(img, x - 15, hy - 15, 30, 30);
          ctx.restore();
          drewPhoto = true;
        }
      }
      if (!drewPhoto) {
        ctx.fillStyle = '#111827';
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.fillText((r.name.trim().charAt(0) || '?').toUpperCase(), x, hy + 6);
      }
      // Name tag for humans and the top 3.
      var ord = order();
      if (!r.isBot || ord.indexOf(r) < 3) {
        ctx.font = '800 19px system-ui, sans-serif';
        var label = r.name + (r.finishPlace ? ' 🏁' : '');
        var wdt = ctx.measureText(label).width + 14;
        ctx.fillStyle = 'rgba(3,7,18,.72)';
        ctx.beginPath();
        ctx.roundRect(x - wdt / 2, hy - 40, wdt, 27, 8);
        ctx.fill();
        ctx.fillStyle = r.isBot ? '#d1d5db' : '#fde68a';
        ctx.fillText(label, x, hy - 20);
      }
    });
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ raceNumber: state.raceNumber, wins: state.wins,
      racesRun: state.racesRun });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.raceNumber = saved.raceNumber || 1;
    state.wins = saved.wins || {};
    state.racesRun = saved.racesRun || 0;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (SETTINGS.joinWord && words.indexOf(SETTINGS.joinWord) === -1) {
      if (state.cooldowns.check('hint:' + ev.viewer.name, 4000)) {
        feed.push({ viewer: ev.viewer, text: '🏃 comment ' +
          SETTINGS.joinWord.toUpperCase() + ' to join the race!' });
      }
      return;
    }
    var had = !!runnerOf(ev.viewer.name);
    var runner = claimRunner(ev.viewer);
    if (!runner && state.cooldowns.check('queue:' + ev.viewer.name, 4000)) {
      feed.push({ viewer: ev.viewer,
        text: '🏁 queued for race #' + (state.raceNumber + 1) + '!' });
    } else if (runner && had &&
        state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) {
      feed.push({ viewer: ev.viewer, text: '📣 "' + ev.text.slice(0, 40) + '"' });
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    var name = ev.viewer.name;
    state.likeBank[name] = (state.likeBank[name] || 0) + (ev.count || 1);
  });
  function releaseLikes(dt) {
    // Count at most likeRatePerSec per viewer; the rest trickles in.
    Object.keys(state.likeBank).forEach(function (name) {
      var allowed = SETTINGS.likeRatePerSec * dt / 1000;
      var take = Math.min(state.likeBank[name], allowed);
      if (take <= 0) return;
      state.likeBank[name] -= take;
      state.likeProgress[name] = (state.likeProgress[name] || 0) + take;
      while (state.likeProgress[name] >= SETTINGS.likesPerBoost) {
        state.likeProgress[name] -= SETTINGS.likesPerBoost;
        var r = runnerOf(name);
        if (r) r.pendingBoosts.push('likes');
        else queueBoost(name, 'likes');
        feed.push({ viewer: state.viewers[name] || null,
          text: '❤️ ' + SETTINGS.likesPerBoost + ' likes counted — speed boost!' });
      }
    });
  }
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    state.sponsors[ev.viewer.name] =
      (state.sponsors[ev.viewer.name] || 0) + (ev.coins || 0);
    state.giftQueue.push({ viewer: { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '' }, coins: ev.coins || 0,
      tier: TikLive.tier(ev.coins) });
    renderBoards();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var runner = claimRunner(ev.viewer);
    if (runner) runner.pendingBoosts.push('boost');
    else queueBoost(ev.viewer.name, 'boost');
    feed.push({ viewer: ev.viewer, text: '🔁 shared — free boost!' });
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var had = !!runnerOf(ev.viewer.name);
    var runner = claimRunner(ev.viewer);
    if (runner && !had && state.phase !== 'race') {
      runner.dist = Math.max(runner.dist, SETTINGS.followHeadStartM);
      feed.push({ viewer: ev.viewer,
        text: '➕ followed — joins with a ' + SETTINGS.followHeadStartM +
          ' m head start!' });
      setMoment('➕ ' + ev.viewer.name + ' starts ' +
        SETTINGS.followHeadStartM + ' m ahead!');
    } else if (runner) {
      runner.pendingBoosts.push('boost');
      feed.push({ viewer: ev.viewer,
        text: '➕ followed — head-start boost for their runner!' });
    } else {
      state.headStartByName[ev.viewer.name] = true;
      feed.push({ viewer: ev.viewer,
        text: '➕ followed — head start ready for next race!' });
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer,
      text: '✨ arrived — comment to join the race! 🏃' });
    burst('✨');
  });

  // ------------------------------------------------------------ streamer controls
  function streamerStart() {
    if (state.phase === 'join') startCountdown();
    else if (state.phase === 'countdown') goRace();
    else if (state.phase === 'ceremony') {
      state.raceNumber++;
      setupJoinWindow();
    }
  }
  function streamerNext() {
    if (state.phase === 'race') finishRace('streamer');
    else streamerStart();
  }
  $('cr-btn-start').addEventListener('click', streamerStart);
  $('cr-btn-next').addEventListener('click', streamerNext);
  $('cr-btn-pause').addEventListener('click', function () {
    state.paused = !state.paused;
    this.textContent = state.paused ? '▶️ Resume' : '⏸️ Pause';
    renderHud();
  });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); streamerStart(); }
  });

  // ------------------------------------------------------------ loop
  var lastTick = now();
  var lastHud = 0;
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected() || state.paused) {
      if (state.phaseEndsAt !== Infinity) state.phaseEndsAt += dt;
      if (state.raceEndsAt) state.raceEndsAt += dt;
      if (state.raceStartedAt) state.raceStartedAt += dt;
      state.runners.forEach(function (r) {
        r.boosts.forEach(function (b) { b.until += dt; });
      });
      return;
    }
    processGiftQueue();
    releaseLikes(dt);
    if (state.phase === 'join') {
      if (SETTINGS.autoStart && t >= state.phaseEndsAt) startCountdown();
    } else if (state.phase === 'countdown') {
      var remain = state.phaseEndsAt - t;
      var n = Math.max(1, Math.ceil(remain / (SETTINGS.countdownMs / 3)));
      var cd = $('cr-countdown');
      if (cd.textContent !== String(n)) {
        cd.textContent = String(n);
        TikLive.audio.beep(440 + (3 - n) * 110, 140);
      }
      if (t >= state.phaseEndsAt) goRace();
    } else if (state.phase === 'race') {
      promoteBoosts(t);
      state.runners.forEach(function (r) {
        if (r.finishPlace) return;
        r.dist += SETTINGS.baseSpeed * r.skill * boostMult(r, t) * dt / 1000;
        if (r.dist >= SETTINGS.raceDistanceM) {
          r.dist = SETTINGS.raceDistanceM;
          recordFinish(r, t);
        }
      });
      var ord = order();
      var key = ord.map(function (r) { return r.name; }).join('|');
      if (state.lastOrderKey && key !== state.lastOrderKey &&
          ord[0].name !== state.lastOrderKey.split('|')[0] &&
          !ord[0].finishPlace) {
        feed.push({ viewer: null, text: '👑 ' + ord[0].name +
          ' takes the lead!' });
        setMoment('👑 Lead change — ' + ord[0].name + ' P1!');
        TikLive.audio.beep(990, 140);
      }
      state.lastOrderKey = key;
      if (state.finishers.length >= SETTINGS.podiumPlaces) finishRace('podium');
      else if (t >= state.raceEndsAt) finishRace('timer');
    } else if (state.phase === 'ceremony' && t >= state.phaseEndsAt) {
      state.raceNumber++;
      setupJoinWindow();
    }
    draw();
    if (t - lastHud > 200) { lastHud = t; renderHud(); }
  }, 50);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  setupJoinWindow();
  feed.push({ viewer: null,
    text: '🏃 Welcome to Crowd Race! Comment to join — gifts = boosts, jetpacks, karts, rockets!' });

  var demo = [
    ['join', 'Ava', null, 200], ['comment', 'Ava', 'run!', 300],
    ['comment', 'Liam', 'me too', 300], ['comment', 'Maya', 'lets go', 300],
    ['comment', 'Zoe', 'lane please', 300], ['like', 'Ava', 50, 400],
    ['gift', 'Liam', 10, 500], ['share', 'Maya', null, 500],
    ['gift', 'Zoe', 199, 600], ['follow', 'Ethan', null, 500],
    ['gift', 'Ava', 999, 700], ['gift', 'Maya', 199, 600],
    ['like', 'Liam', 50, 500], ['comment', 'Ivy', 'late entry!', 500],
    ['gift', 'Ethan', 10, 600], ['share', 'Ava', null, 600],
    ['comment', 'Noah', 'next race!', 600], ['gift', 'Ivy', 999, 700],
    ['comment', 'Zoe', 'so close!', 800]
  ];
  window.__tikliveDemoSequence = demo.map(function (d) {
    var ev = { type: d[0], viewer: { name: d[1], photoUrl: '' } };
    if (d[0] === 'comment') ev.text = d[2];
    if (d[0] === 'like') ev.count = d[2];
    if (d[0] === 'gift') ev.coins = d[2];
    return { event: ev, delayMs: d[3] };
  });

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var ord = order();
      return {
        game: SETTINGS.gameId, phase: state.phase,
        raceNumber: state.raceNumber, racesRun: state.racesRun,
        raceDistanceM: SETTINGS.raceDistanceM,
        leader: ord.length ? ord[0].name : null,
        order: ord.map(function (r) {
          return { name: r.name, isBot: r.isBot,
            dist: Math.round(r.dist * 10) / 10,
            finishPlace: r.finishPlace, deadHeat: r.deadHeat,
            boosts: r.boosts.length, pendingBoosts: r.pendingBoosts.length };
        }),
        finishers: state.finishers.slice(),
        queue: state.queue.slice(),
        giftQueueLength: state.giftQueue.length,
        winner: state.winner,
        sponsors: Object.keys(state.sponsors).map(function (n) {
          return { name: n, value: state.sponsors[n] };
        }).sort(function (a, b) { return b.value - a.value; }),
        wins: state.wins, lastEvent: state.lastEvent, paused: state.paused,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('cr-ceremony').classList.add('hidden');
      $('cr-countdown').classList.add('hidden');
      $('cr-btn-pause').textContent = '⏸️ Pause';
      $('cr-last').textContent =
        '🏁 First three across the line take the podium — everyone else stays on the results board!';
      store.clear();
      setupJoinWindow();
    }
  });
})();
